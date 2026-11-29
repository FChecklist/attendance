// Not a test file. The made-up, signed example of the counts file (docs/counts-file-v1.example.json) and the made-up key that signs it. The key is derived from a labelled
// text at run time, so the repository holds no private key; the PUBLIC key is in docs/OUTBOUND.md. It is a test key and signs nothing real.
import { canonical } from "../src/vendor/canonical";
import { b64url, publicKeyFromPrivate, sha256Hex, signMessage } from "../src/vendor/crypto";
import { COUNTS_DOMAIN, COUNTS_FORMAT, type CountsBody, type CountsFile } from "../src/outbound";

const PKCS8_ED25519_PREFIX = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
export async function exampleKey(): Promise<{ priv: string; pub: string }> {
  const seed = Uint8Array.from(Buffer.from(await sha256Hex("attendance counts-file example key (made up, test only)"), "hex"));
  const der = new Uint8Array(PKCS8_ED25519_PREFIX.length + 32); der.set(PKCS8_ED25519_PREFIX); der.set(seed, PKCS8_ED25519_PREFIX.length);
  const priv = b64url(der);
  return { priv, pub: await publicKeyFromPrivate(priv) };
}
export const EXAMPLE_BODY: CountsBody = {
  format: COUNTS_FORMAT, listSlug: "0123456789abcdef", sessionId: "att_0123456789abcdef01", issuedAt: 1796473800000 + 600_000, startsAt: "2026-12-05T18:00", startsAtMs: 1796473800000,
  mode: "online", status: "open", closedAt: null, counts: { eligible: 120, present: 87 },
};
export async function exampleFile(body: CountsBody = EXAMPLE_BODY): Promise<CountsFile> {
  const k = await exampleKey();
  return { body, signature: { alg: "Ed25519", sig: await signMessage(k.priv, COUNTS_DOMAIN + canonical(body)) } };
}
