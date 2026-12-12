// src/lib/safeUrl.ts
// Guards server-side fetches of user-supplied links so they can't be pointed at internal services.

/** True when an IPv4 address (four numbers) is loopback, private, link-local, shared, reserved or multicast: never a public site. */
function privateV4(o: number[]): boolean {
  const [a, b, c] = o;
  return (
    a === 0 || // "this network"
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast and reserved
  );
}

/** The 16 bytes of an IPv6 address ("::ffff:127.0.0.1", "fe80::1%eth0", "2001:db8::1"), or null when it is not one. */
function ipv6Bytes(input: string): number[] | null {
  let h = input.split("%")[0];
  if (!h.includes(":")) return null;
  const tail = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); // an IPv4 written at the end
  if (tail) {
    const o = tail.slice(1).map(Number);
    if (o.some((n) => n > 255)) return null;
    h = `${h.slice(0, tail.index)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = h.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array<string>(missing).fill("0"), ...rest];
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 255);
  }
  return bytes;
}

/** True when an IPv6 address is, or carries inside it, an address that is not public. */
function privateV6(b: number[]): boolean {
  const zeros = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  const v4 = (at: number) => privateV4(b.slice(at, at + 4));
  if (zeros(0, 15) && (b[15] === 0 || b[15] === 1)) return true; // :: and ::1
  if (zeros(0, 10) && b[10] === 0xff && b[11] === 0xff) return v4(12); // IPv4-mapped (::ffff:127.0.0.1)
  if (zeros(0, 12)) return v4(12); // IPv4-compatible (::127.0.0.1)
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) {
    // NAT64: 64:ff9b::/96 carries an IPv4 address; 64:ff9b:1::/48 is local use
    if (zeros(4, 12)) return v4(12);
    if (b[4] === 0x00 && b[5] === 0x01) return true;
  }
  if (b[0] === 0x20 && b[1] === 0x02) return v4(2); // 6to4 (2002::/16) carries an IPv4 address
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true; // Teredo
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // documentation
  if ((b[0] & 0xfe) === 0xfc) return true; // unique local fc00::/7
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // link-local fe80::/10
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return true; // old site-local fec0::/10
  if (b[0] === 0xff) return true; // multicast
  return false;
}

/** True for localhost, internal names, and any address (IPv4 or IPv6, in any spelling) that is not a public one. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, ""); // "localhost." is localhost
  if (!h) return true;
  if (h === "localhost" || /\.(localhost|local|internal|localdomain|lan|home\.arpa)$/.test(h)) return true;

  const v6 = ipv6Bytes(h);
  if (v6) return privateV6(v6);

  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const o = m.slice(1).map(Number);
    return o.some((n) => n > 255) || privateV4(o);
  }
  return !h.includes("."); // a name with no dot ("intranet", a bare number) is resolved on the internal network
}

/** Only plain http(s) links to public hosts are allowed. */
export function isSafePublicUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    return !isPrivateHost(u.hostname);
  } catch {
    return false;
  }
}
