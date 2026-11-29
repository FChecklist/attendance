// Pure tests of the vendored files. They import only src/vendor/*. Written new for A2: voter-list had no
// test that imported only vendored files (test/pure.test.ts uses them together with importer, csv and xlsx).
import { describe, expect, test } from "bun:test";
import { canonical } from "../src/vendor/canonical";
import { aesDecrypt, aesEncrypt, b64url, deriveKey32, fromB64url, generateSigningKey, hmacHex, publicKeyFromPrivate, sha256Hex, signMessage, timingSafeEqual, verifyMessage, randomInt } from "../src/vendor/crypto";
import { appendEntry, entryHash, genesisHash, signingMessage, verifyChain, type SignedEntry } from "../src/vendor/log";
import { maskEmail, maskName, maskPhone, scanPublic } from "../src/vendor/masking";
import { crc32, zipStored } from "../src/vendor/zip";

describe("canonical", () => {
  test("keys are sorted, so the same data always gives the same text", () => {
    expect(canonical({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
  });
});

describe("crypto", () => {
  test("sha256 and hmac known answers", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await hmacHex("key", "The quick brown fox jumps over the lazy dog")).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });
  test("signatures verify, and fail for another message or key", async () => {
    const k = await generateSigningKey(), other = await generateSigningKey();
    const sig = await signMessage(k.privateKeyPkcs8, "hello");
    expect(await publicKeyFromPrivate(k.privateKeyPkcs8)).toBe(k.publicKeyRaw);
    expect(await verifyMessage(k.publicKeyRaw, "hello", sig)).toBe(true);
    expect(await verifyMessage(k.publicKeyRaw, "hellp", sig)).toBe(false);
    expect(await verifyMessage(other.publicKeyRaw, "hello", sig)).toBe(false);
  });
  test("aes round trip, wrong key and wrong context are refused", async () => {
    const key = await deriveKey32("secret", "t"), wrong = await deriveKey32("secret", "u");
    const packed = await aesEncrypt(key, "plain", "ctx");
    expect(await aesDecrypt(key, packed, "ctx")).toBe("plain");
    await expect(aesDecrypt(wrong, packed, "ctx")).rejects.toThrow();
    await expect(aesDecrypt(key, packed, "other")).rejects.toThrow();
  });
  test("key labels carry the attendance domain, not voter-list", async () => {
    expect(Array.from(await deriveKey32("s", "x"))).toEqual(Array.from(Uint8Array.from((await hmacHex("s", "attendance/key/x")).match(/../g)!.map((h) => parseInt(h, 16)))));
  });
  test("base64url, constant-time compare, bounded random", () => {
    const b = new Uint8Array([251, 255, 0, 1]);
    expect(Array.from(fromB64url(b64url(b)))).toEqual(Array.from(b));
    expect(timingSafeEqual("ab", "ab")).toBe(true);
    expect(timingSafeEqual("ab", "ac")).toBe(false);
    expect(timingSafeEqual("ab", "abc")).toBe(false);
    for (let i = 0; i < 200; i++) expect(randomInt(7)).toBeLessThan(7);
  });
});

describe("masking", () => {
  test("e-mail, phone and name keep only the agreed tail", () => {
    expect(maskEmail("jane.example@example.com")).toBe("********mple@example.com");
    expect(maskEmail("not an address")).toBe("********@****");
    expect(maskPhone("9000000101")).not.toContain("9000000");
    expect(maskName("Asha Rao")).not.toBe("Asha Rao");
  });
  test("the scanner finds a complete e-mail or phone number and passes a masked one", () => {
    expect(scanPublic("write to asha@sample.example").map((f) => f.kind)).toContain("email");
    expect(scanPublic("call 9000000101").map((f) => f.kind)).toContain("phone");
    expect(scanPublic("write to " + maskEmail("asha@sample.example"))).toEqual([]);
  });
});

describe("log (attendance chain)", () => {
  async function chain(n: number) {
    const k = await generateSigningKey(); const out: SignedEntry[] = [];
    for (let i = 0; i < n; i++) out.push(await appendEntry({ eid: "list-1", prev: out[i - 1] ?? null, type: "attendance.marked", actor: { system: true }, payload: { n: i }, ts: 1000 + i, privateKey: k.privateKeyPkcs8 }));
    return { k, out };
  }
  test("domain strings are the attendance ones", async () => {
    expect(await genesisHash("e")).toBe(await sha256Hex("attendance/genesis/v1\ne"));
    expect(signingMessage("e", 3, "h")).toBe("attendance/sig/v1\ne\n3\nh");
    const { out } = await chain(1);
    expect(out[0]!.hash).toBe(await entryHash(out[0]!.entry));
    expect(await sha256Hex("attendance/entry/v1\n" + canonical(out[0]!.entry))).toBe(out[0]!.hash);
  });
  test("a good chain verifies; an edit, a gap, a wrong key and a cut are caught", async () => {
    const { k, out } = await chain(4);
    expect(await verifyChain(out, k.publicKeyRaw)).toMatchObject({ ok: true, count: 4 });
    const edited = structuredClone(out); edited[1]!.entry.payload = { n: 99 };
    expect((await verifyChain(edited, k.publicKeyRaw)).problems[0]!.reason).toBe("hash_mismatch");
    expect((await verifyChain([out[0]!, out[2]!], k.publicKeyRaw)).problems[0]!.reason).toBe("seq_gap");
    expect((await verifyChain(out, (await generateSigningKey()).publicKeyRaw)).problems[0]!.reason).toBe("bad_signature");
    expect((await verifyChain(out.slice(0, 2), k.publicKeyRaw, { seq: 4, hash: out[3]!.hash })).problems[0]!.reason).toBe("truncated");
  });
  test("a chain made with the old voter-list strings does not verify", async () => {
    const { k, out } = await chain(1);
    const e = out[0]!.entry, hash = await sha256Hex("voter-list/entry/v1\n" + canonical(e));
    expect((await verifyChain([{ entry: { ...e, prev: await sha256Hex("voter-list/genesis/v1\nlist-1") }, hash, sig: out[0]!.sig }], k.publicKeyRaw)).ok).toBe(false);
  });
  test("a payload with a complete e-mail address is refused", async () => {
    const k = await generateSigningKey();
    await expect(appendEntry({ eid: "e", prev: null, type: "t", actor: { system: true }, payload: { who: "asha@sample.example" }, ts: 1, privateKey: k.privateKeyPkcs8 })).rejects.toThrow(/not masked/);
  });
});

describe("zip", () => {
  test("a stored zip has the right shape, checksum and content", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const data = new TextEncoder().encode("hello zip");
    const z = zipStored([{ name: "a.txt", data }]), v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(v.getUint16(z.length - 12, true)).toBe(1);
    expect(new TextDecoder().decode(z.slice(30 + 5, 30 + 5 + data.length))).toBe("hello zip");
  });
});
