// Not a test file. A small JSON Schema checker for the subset the files in docs/schema/ use (no dependency): type (one or a list), const, enum, pattern, minimum,
// required, properties, additionalProperties: false, items, oneOf and a local $ref ("#/$defs/name"). It returns the list of problems ([] = the value fits).
type S = Record<string, any>;
export function check(schema: S, value: unknown, root: S = schema, at = "$"): string[] {
  if (schema.$ref) { const name = String(schema.$ref).replace("#/$defs/", ""); const target = root.$defs?.[name]; return target ? check(target, value, root, at) : [`${at}: unknown $ref ${schema.$ref}`]; }
  if (schema.oneOf) { const ok = (schema.oneOf as S[]).filter((s) => check(s, value, root, at).length === 0).length; return ok === 1 ? [] : [`${at}: fits ${ok} of the oneOf branches, not exactly 1`]; }
  const out: string[] = [];
  const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
  if ("const" in schema && value !== schema.const) out.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !(schema.enum as unknown[]).includes(value)) out.push(`${at}: not one of ${JSON.stringify(schema.enum)}`);
  if (schema.type) {
    const types: string[] = Array.isArray(schema.type) ? schema.type : [schema.type];
    const k = kind(value);
    if (!types.includes(k) && !(k === "integer" && types.includes("number"))) { out.push(`${at}: is ${k}, expected ${types.join(" or ")}`); return out; }
  }
  if (typeof value === "string" && schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${at}: does not match ${schema.pattern}`);
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) out.push(`${at}: below ${schema.minimum}`);
  if (Array.isArray(value) && schema.items) value.forEach((v, i) => out.push(...check(schema.items, v, root, `${at}[${i}]`)));
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    for (const k of schema.required ?? []) if (!(k in o)) out.push(`${at}: missing ${k}`);
    for (const [k, v] of Object.entries(o)) {
      if (schema.properties?.[k]) out.push(...check(schema.properties[k], v, root, `${at}.${k}`));
      else if (schema.additionalProperties === false) out.push(`${at}: field ${k} is not allowed`);
    }
  }
  return out;
}
