/**
 * @jest-environment node
 */
import { isPrivateHost, isSafePublicUrl } from "@/lib/safeUrl";
import { BlockedUrlError, resolvesToPublicHost, safeFetch, type Resolver } from "@/lib/safeFetch";

describe("addresses that are not public, in every spelling", () => {
  it.each([
    "http://[::ffff:127.0.0.1]/", // IPv4-mapped loopback
    "http://[::ffff:169.254.169.254]/", // IPv4-mapped cloud metadata
    "http://[::ffff:10.0.0.5]/",
    "http://[::ffff:c0a8:0101]/", // 192.168.1.1 written in hex
    "http://[::127.0.0.1]/", // IPv4-compatible
    "http://[64:ff9b::7f00:1]/", // NAT64 to 127.0.0.1
    "http://[2002:7f00:1::]/", // 6to4 to 127.0.0.1
    "http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/", // Teredo
    "http://[fe80::1%25eth0]/",
    "http://[fd12:3456::1]/",
    "http://[ff02::1]/",
    "http://[::1]/",
    "http://[::]/",
    "http://localhost./", // trailing dot
    "http://LOCALHOST/",
    "http://app.localhost/",
    "http://metadata.google.internal/",
    "http://router.lan/",
    "http://intranet/", // no dot: an internal name
    "http://2130706433/", // 127.0.0.1 as one number
    "http://0x7f.1/",
    "http://127.1/",
    "http://0.0.0.0/",
    "http://100.64.0.1/",
    "http://192.0.0.8/",
    "http://198.18.0.1/",
    "http://224.0.0.1/",
    "http://255.255.255.255/",
  ])("rejects %s", (url) => {
    expect(isSafePublicUrl(url)).toBe(false);
  });

  it.each([
    "https://example.com/jobs/1",
    "https://boards.greenhouse.io/acme/jobs/123",
    "http://8.8.8.8/",
    "http://172.32.0.1/",
    "http://[2606:4700:4700::1111]/", // a public IPv6
    "http://[::ffff:8.8.8.8]/", // mapped, but a public address
    "http://[64:ff9b::808:808]/", // NAT64 to 8.8.8.8
  ])("accepts %s", (url) => {
    expect(isSafePublicUrl(url)).toBe(true);
  });

  it("judges a bare address the same way (what a DNS answer looks like)", () => {
    expect(isPrivateHost("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateHost("::ffff:7f00:1")).toBe(true);
    expect(isPrivateHost("93.184.216.34")).toBe(false);
  });
});

describe("resolvesToPublicHost", () => {
  const to = (...addresses: string[]): Resolver => async () => addresses;

  it("accepts a name that resolves to public addresses", async () => {
    expect(await resolvesToPublicHost("https://jobs.example.com/a", to("93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"))).toBe(true);
  });

  it("rejects a public-looking name that points inside", async () => {
    expect(await resolvesToPublicHost("https://evil.example.com/", to("127.0.0.1"))).toBe(false);
    expect(await resolvesToPublicHost("https://evil.example.com/", to("93.184.216.34", "10.0.0.7"))).toBe(false); // one bad answer is enough
    expect(await resolvesToPublicHost("https://evil.example.com/", to("::ffff:169.254.169.254"))).toBe(false);
  });

  it("rejects a name that does not resolve", async () => {
    const fails: Resolver = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await resolvesToPublicHost("https://nowhere.example.com/", fails)).toBe(false);
    expect(await resolvesToPublicHost("https://nowhere.example.com/", to())).toBe(false);
  });

  it("does not look up an address that is already written out", async () => {
    const never: Resolver = async () => {
      throw new Error("should not be called");
    };
    expect(await resolvesToPublicHost("http://8.8.8.8/", never)).toBe(true);
  });
});

describe("safeFetch", () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });
  const publicDns: Resolver = async (host) => (host === "internal.example.com" ? ["10.1.2.3"] : ["93.184.216.34"]);
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

  it("returns the page of a public link", async () => {
    global.fetch = jest.fn().mockResolvedValue(new Response("hello", { status: 200 }));
    const res = await safeFetch("https://jobs.example.com/a", {}, { resolve: publicDns });
    expect(await res.text()).toBe("hello");
    expect((global.fetch as jest.Mock).mock.calls[0][1].redirect).toBe("manual");
  });

  it("refuses a link whose name resolves inside, without fetching it", async () => {
    global.fetch = jest.fn();
    await expect(safeFetch("https://internal.example.com/", {}, { resolve: publicDns })).rejects.toBeInstanceOf(BlockedUrlError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("refuses a public page that redirects to an internal address", async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(redirect("http://169.254.169.254/latest/meta-data/"));
    await expect(safeFetch("https://jobs.example.com/a", {}, { resolve: publicDns })).rejects.toBeInstanceOf(BlockedUrlError);
    expect(global.fetch).toHaveBeenCalledTimes(1); // the second hop was never made
  });

  it("refuses a redirect to a name that resolves inside", async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(redirect("https://internal.example.com/admin"));
    await expect(safeFetch("https://jobs.example.com/a", {}, { resolve: publicDns })).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it("follows a normal redirect, including a relative one", async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(redirect("/jobs/real")).mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const res = await safeFetch("https://jobs.example.com/a", {}, { resolve: publicDns });
    expect(await res.text()).toBe("ok");
    expect((global.fetch as jest.Mock).mock.calls[1][0]).toBe("https://jobs.example.com/jobs/real");
  });

  it("stops after too many redirects", async () => {
    global.fetch = jest.fn().mockImplementation(async () => redirect("https://jobs.example.com/loop"));
    await expect(safeFetch("https://jobs.example.com/a", {}, { resolve: publicDns, maxHops: 2 })).rejects.toBeInstanceOf(BlockedUrlError);
    expect(global.fetch).toHaveBeenCalledTimes(3); // the first request and two redirects
  });
});
