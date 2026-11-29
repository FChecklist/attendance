import { createHash } from "node:crypto";

/** Canonical JSON: keys sorted, no spaces, whole numbers only. Anything else throws. */
export function canonicalJson(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new Error("canonical JSON takes whole numbers only");
    return String(v);
  }
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o).sort();
    return "{" + keys.map((k) => {
      if (o[k] === undefined) throw new Error("canonical JSON cannot hold undefined");
      return JSON.stringify(k) + ":" + canonicalJson(o[k]);
    }).join(",") + "}";
  }
  throw new Error("canonical JSON cannot hold this value");
}

export const sha256Hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
