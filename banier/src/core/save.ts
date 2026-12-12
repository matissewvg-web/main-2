/**
 * Algemene serializer voor de speltoestand.
 *
 * Kan Map, Set, typed arrays, Infinity/NaN, gedeelde verwijzingen (hetzelfde
 * object op twee plaatsen) en klasse-instanties (via een register) aan.
 * Formaat: JSON met kleine tags ($m, $s, $t, $r, $c, $n).
 */

type Ctor = { prototype: object; name: string };

const TYPED: Record<string, { new (b: ArrayBuffer): ArrayBufferView }> = {
  Uint8Array,
  Int8Array,
  Uint16Array,
  Int16Array,
  Uint32Array,
  Int32Array,
  Float32Array,
  Float64Array,
};

function toB64(u8: Uint8Array): string {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + CH)));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

export function encodeState(root: unknown, classes: Record<string, Ctor>): string {
  const protoName = new Map<object, string>();
  for (const [k, c] of Object.entries(classes)) protoName.set(c.prototype, k);
  const seen = new Map<object, number>();
  let nextRef = 0;
  const enc = (v: unknown): unknown => {
    if (typeof v === 'number') {
      if (Number.isFinite(v)) return v;
      return { $n: Number.isNaN(v) ? 'nan' : v > 0 ? 'inf' : '-inf' };
    }
    if (v === undefined) return { $n: 'u' };
    if (v === null || typeof v !== 'object') return typeof v === 'function' ? null : v;
    const o = v as object;
    const r = seen.get(o);
    if (r !== undefined) return { $r: r };
    const id = nextRef++;
    seen.set(o, id);
    if (ArrayBuffer.isView(o)) {
      const name = o.constructor.name;
      if (!TYPED[name]) throw new Error(`save: onbekend typed array ${name}`);
      const view = o as unknown as { buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      return { $i: id, $t: name, d: toB64(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)) };
    }
    if (Array.isArray(o)) return { $i: id, $a: o.map(enc) };
    if (o instanceof Map) return { $i: id, $m: [...o.entries()].map(([k, x]) => [enc(k), enc(x)]) };
    if (o instanceof Set) return { $i: id, $s: [...o].map(enc) };
    const proto = Object.getPrototypeOf(o);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) out[k] = enc((o as Record<string, unknown>)[k]);
    if (proto !== Object.prototype && proto !== null) {
      const cn = protoName.get(proto);
      if (!cn) throw new Error(`save: klasse niet geregistreerd: ${proto?.constructor?.name}`);
      return { $i: id, $c: cn, o: out };
    }
    return { $i: id, o: out };
  };
  return JSON.stringify(enc(root));
}

export function decodeState<T>(text: string, classes: Record<string, Ctor>): T {
  const refs: unknown[] = [];
  const dec = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    const t = v as Record<string, unknown>;
    if ('$n' in t) return t.$n === 'nan' ? NaN : t.$n === 'inf' ? Infinity : t.$n === '-inf' ? -Infinity : undefined;
    if ('$r' in t) return refs[t.$r as number];
    const id = t.$i as number;
    if ('$t' in t) {
      const bytes = fromB64(t.d as string);
      const C = TYPED[t.$t as string];
      const arr = new C(bytes.buffer as ArrayBuffer);
      refs[id] = arr;
      return arr;
    }
    if ('$a' in t) {
      const arr: unknown[] = [];
      refs[id] = arr;
      for (const x of t.$a as unknown[]) arr.push(dec(x));
      return arr;
    }
    if ('$m' in t) {
      const m = new Map();
      refs[id] = m;
      for (const [k, x] of t.$m as [unknown, unknown][]) m.set(dec(k), dec(x));
      return m;
    }
    if ('$s' in t) {
      const s = new Set();
      refs[id] = s;
      for (const x of t.$s as unknown[]) s.add(dec(x));
      return s;
    }
    const obj: Record<string, unknown> = t.$c ? Object.create(classes[t.$c as string].prototype) : {};
    refs[id] = obj;
    const src = t.o as Record<string, unknown>;
    for (const k of Object.keys(src)) obj[k] = dec(src[k]);
    return obj;
  };
  return dec(JSON.parse(text)) as T;
}
