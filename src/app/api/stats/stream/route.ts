import { limited } from "@/lib/rateLimit";
import { readResumeCount } from "@/lib/resumeCounter";

// Public live feed of the resumes-created count (Server-Sent Events). Each open page gets the number right away and a new one
// the moment it changes. The server checks the counter every 2 seconds and only sends when it moved.
// It is open to everyone, so it is kept cheap to hold open: every connection shares ONE read of the counter per tick (a thousand open
// pages cost the database the same as one), each address may open a limited number of connections, and the server holds a limited number.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHECK_MS = 2000;
const MAX_LIFETIME_MS = 10 * 60 * 1000; // the browser reconnects by itself, so connections never pile up
const MAX_OPEN = 200; // connections one server instance keeps open at the same time
let open = 0;

// one read of the counter, shared by every connection that asks within the same tick
let cached: { at: number; n: number } | null = null;
let inflight: Promise<number> | null = null;
function sharedCount(): Promise<number> {
  if (cached && Date.now() - cached.at < CHECK_MS - 250) return Promise.resolve(cached.n);
  inflight ??= readResumeCount()
    .then((n) => {
      cached = { at: Date.now(), n };
      return n;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function GET(req: Request) {
  const tooMany = limited(req, "stats-stream", 20, 60_000);
  if (tooMany) return tooMany;
  if (open >= MAX_OPEN) return new Response("Busy, try again in a moment.", { status: 503, headers: { "Retry-After": "10" } });

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let controller: ReadableStreamDefaultController | undefined;
  let closed = false;
  open++;

  // every way a connection ends (the page left, the time is up, an error) goes through here, once
  const close = () => {
    if (closed) return;
    closed = true;
    open--;
    clearInterval(timer);
    clearTimeout(closeTimer);
    try {
      controller?.close();
    } catch {
      /* already closed */
    }
  };

  const stream = new ReadableStream({
    async start(c) {
      controller = c;
      let last = -1;
      const tick = async () => {
        if (closed) return;
        try {
          const n = await sharedCount();
          if (closed) return;
          if (n !== last) {
            last = n;
            c.enqueue(encoder.encode(`data: ${JSON.stringify({ resumes: n })}\n\n`));
          } else {
            c.enqueue(encoder.encode(`: keep-alive\n\n`)); // keeps proxies from cutting a quiet connection
          }
        } catch {
          close();
        }
      };

      c.enqueue(encoder.encode("retry: 3000\n\n"));
      await tick();
      if (closed) return;
      timer = setInterval(tick, CHECK_MS);
      closeTimer = setTimeout(close, MAX_LIFETIME_MS);
      req.signal.addEventListener("abort", close);
    },
    cancel: close,
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
