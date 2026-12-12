/**
 * @jest-environment node
 */

// each test starts from a clean copy of the route (its counters and limits live in the module)
async function load() {
  jest.resetModules();
  jest.doMock("@/lib/resumeCounter", () => ({ readResumeCount: jest.fn().mockResolvedValue(42) }));
  const { readResumeCount } = await import("@/lib/resumeCounter");
  const { GET } = await import("@/app/api/stats/stream/route");
  return { GET, read: readResumeCount as jest.Mock };
}

const request = (ip: string, signal?: AbortSignal) => new Request("http://localhost/api/stats/stream", { headers: { "x-forwarded-for": ip }, signal });

/** The first two chunks of a stream ("retry: ..." and the number), then the connection is closed. */
async function firstChunks(res: Response, ac: AbortController): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (let i = 0; i < 2; i++) out += dec.decode((await reader.read()).value);
  ac.abort();
  await reader.cancel().catch(() => {});
  return out;
}

describe("/api/stats/stream", () => {
  it("sends the number, and many open pages share one read of the counter", async () => {
    const { GET, read } = await load();
    const acs = [new AbortController(), new AbortController(), new AbortController(), new AbortController()];
    const responses = await Promise.all(acs.map((ac, i) => GET(request(`10.0.0.${i + 1}`, ac.signal))));
    const texts = await Promise.all(responses.map((r, i) => firstChunks(r, acs[i])));
    for (const t of texts) expect(t).toContain('data: {"resumes":42}');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("limits how many connections one address can open", async () => {
    const { GET } = await load();
    const acs: AbortController[] = [];
    const statuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      const ac = new AbortController();
      acs.push(ac);
      const res = await GET(request("203.0.113.9", ac.signal));
      statuses.push(res.status);
      if (res.status === 200) void res.body!.cancel().catch(() => {});
    }
    acs.forEach((ac) => ac.abort());
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429).length).toBe(5);
  });

  it("does not count another address against the limit", async () => {
    const { GET } = await load();
    for (let i = 0; i < 20; i++) void (await GET(request("198.51.100.1"))).body!.cancel().catch(() => {});
    const other = await GET(request("198.51.100.2"));
    expect(other.status).toBe(200);
    void other.body!.cancel().catch(() => {});
  });
});
