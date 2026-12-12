// src/lib/safeFetch.ts
// Fetches a link a person typed, without letting it reach an internal service. Two things are checked that a look at the address cannot see:
//  1. what the name RESOLVES to (a public-looking name can point at 127.0.0.1 or at the cloud metadata address), and
//  2. every redirect: a public page may answer "go to http://169.254.169.254/", so each hop is checked again and none is followed blindly.
// A name that changes its answer between this check and the connection (DNS rebinding) is not covered: that needs the connection itself
// pinned to the checked address, which the built-in fetch cannot do.
import { lookup } from "dns/promises";
import { isIP } from "net";
import { isPrivateHost, isSafePublicUrl } from "@/lib/safeUrl";

export type Resolver = (hostname: string) => Promise<string[]>;

const systemResolver: Resolver = async (hostname) => (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address);

export class BlockedUrlError extends Error {
  constructor(message = "That link can't be opened.") {
    super(message);
    this.name = "BlockedUrlError";
  }
}

/** True when the link is http(s) to a public host and every address its name resolves to is public too. */
export async function resolvesToPublicHost(url: string, resolve: Resolver = systemResolver): Promise<boolean> {
  if (!isSafePublicUrl(url)) return false;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return true; // an address written out was already judged by isSafePublicUrl
  try {
    const addresses = await resolve(host);
    return addresses.length > 0 && addresses.every((a) => !isPrivateHost(a));
  } catch {
    return false; // a name that does not resolve cannot be fetched anyway
  }
}

interface SafeFetchOptions {
  /** How many redirects are followed (each one checked). Default 3. */
  maxHops?: number;
  resolve?: Resolver;
}

/** `fetch` for a link that came from a person: refuses internal addresses, and follows redirects by hand, checking each one. */
export async function safeFetch(url: string, init: RequestInit = {}, { maxHops = 3, resolve = systemResolver }: SafeFetchOptions = {}): Promise<Response> {
  let current = url;
  for (let hop = 0; ; hop++) {
    if (!(await resolvesToPublicHost(current, resolve))) throw new BlockedUrlError();
    const res = await fetch(current, { ...init, redirect: "manual" });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) return res;
    if (hop >= maxHops) throw new BlockedUrlError("That link redirects too many times.");
    current = new URL(next, current).toString();
  }
}
