// Snelle opzoektabellen per beurt. Sleutel is het regio-object van de staat: elke beurt kloont
// de staat, dus de index hoort altijd bij precies één wereld. Wie een regio van eigenaar laat
// wisselen, roept wisIndex aan.

import type { CountryId, Region, WorldState } from "./types.js";

interface Index {
  perLand: Map<CountryId, Region[]>;
  buurlanden: Map<CountryId, Set<CountryId>>;
  /** Per land: de eigen provincies die over eigen grond met de hoofdstad verbonden zijn. */
  verbonden: Map<CountryId, { hoofdstad: Region | null; regios: Set<string> }>;
}

const CACHE = new WeakMap<object, Index>();

function bouw(state: Pick<WorldState, "regios">): Index {
  const perLand = new Map<CountryId, Region[]>();
  const buurlanden = new Map<CountryId, Set<CountryId>>();
  for (const r of Object.values(state.regios)) {
    let l = perLand.get(r.land);
    if (!l) perLand.set(r.land, (l = []));
    l.push(r);
    let b = buurlanden.get(r.land);
    if (!b) buurlanden.set(r.land, (b = new Set()));
    for (const x of r.buren) {
      const o = state.regios[x]?.land;
      if (o && o !== r.land) b.add(o);
    }
  }
  return { perLand, buurlanden, verbonden: new Map() };
}

function index(state: Pick<WorldState, "regios">): Index {
  let i = CACHE.get(state.regios);
  if (!i) CACHE.set(state.regios, (i = bouw(state)));
  return i;
}

/** Alle regio's die een land nu in handen heeft. */
export function regiosVan(state: Pick<WorldState, "regios">, land: CountryId): readonly Region[] {
  return index(state).perLand.get(land) ?? [];
}

/** Landen die over land aan dit land grenzen (op basis van wie de regio's nu in handen heeft). */
export function buurlanden(state: Pick<WorldState, "regios">, land: CountryId): ReadonlySet<CountryId> {
  return index(state).buurlanden.get(land) ?? new Set();
}

/** Hoofdstad van een land (in eigen handen) en welke eigen provincies er over land mee verbonden zijn. */
export function verbinding(state: Pick<WorldState, "regios">, land: CountryId): { hoofdstad: Region | null; regios: Set<string> } {
  const i = index(state);
  let v = i.verbonden.get(land);
  if (v) return v;
  const eigen = i.perLand.get(land) ?? [];
  const hoofdstad = eigen.find((x) => x.hoofdstad && x.kern === land) ?? null;
  const regios = new Set<string>();
  if (hoofdstad) {
    regios.add(hoofdstad.id);
    const rij = [hoofdstad.id];
    while (rij.length) {
      const cur = rij.pop()!;
      for (const b of state.regios[cur]!.buren) {
        if (regios.has(b) || state.regios[b]?.land !== land) continue;
        regios.add(b);
        rij.push(b);
      }
    }
  }
  v = { hoofdstad, regios };
  i.verbonden.set(land, v);
  return v;
}

export function wisIndex(state: Pick<WorldState, "regios">): void {
  CACHE.delete(state.regios);
}
