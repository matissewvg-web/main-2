// Grondstoffen, wereldmarkt en bouwprojecten.
// Elk land heeft een behoefte (fabrieken, leger) en een eigen productie. Het tekort wordt
// ingekocht bij landen met een overschot en bij de rest van de wereld, behalve bij wie een
// embargo heeft of met wie je in oorlog bent. Wat niet binnenkomt, is een tekort in procenten.

import { regiosVan } from "../core/index.js";
import type { Tx } from "../core/ledger.js";
import { RESOURCES, type CountryId, type Resource, type WorldState } from "../core/types.js";
import { fabrieken, inOorlog } from "../military/army.js";
import { geblokkeerd } from "../military/navy.js";

/** Aanbod van de rest van de wereld per maand (landen buiten het spel). */
export const RESTWERELD: Record<Resource, number> = { staal: 300, olie: 400, chips: 300 };

export const BOUW = {
  civiel: { kost: 40, maanden: 12, label: "civiele fabriek" },
  militair: { kost: 25, maanden: 15, label: "militaire fabriek" },
  infra: { kost: 20, maanden: 18, label: "infrastructuur" },
} as const;

export const BBP_PER_CIVIELE_FABRIEK = 15; // mld per jaar
export const MAX_PROJECTEN = 4;

export function behoefte(state: WorldState, id: CountryId): Record<Resource, number> {
  const f = fabrieken(state, id);
  const div = state.landen[id]!.leger.divisies;
  return {
    staal: f.civiel * 1 + f.militair * 2,
    olie: (f.civiel * 0.8 + f.militair * 1 + div * 0.3) * state.landen[id]!.energieFactor,
    chips: f.civiel * 0.5 + f.militair * 1,
  };
}

export function productie(state: WorldState, id: CountryId): Record<Resource, number> {
  const p: Record<Resource, number> = { staal: 0, olie: 0, chips: 0 };
  for (const r of regiosVan(state, id)) {
    const f = r.kern === id ? 1 : 0.5;
    for (const g of RESOURCES) p[g] += r.grondstoffen[g] * f;
  }
  return p;
}

export function embargoTussen(state: WorldState, a: CountryId, b: CountryId): boolean {
  return state.embargos.some((e) => (e.van === a && e.tegen === b) || (e.van === b && e.tegen === a));
}

export function vijanden(state: WorldState, a: CountryId, b: CountryId): boolean {
  return state.oorlogen.some((w) => (w.aanvallers.includes(a) && w.verdedigers.includes(b)) || (w.verdedigers.includes(a) && w.aanvallers.includes(b)));
}

export interface Markt {
  tekort: Record<CountryId, Record<Resource, number>>; // 0-1
  import: Record<CountryId, Record<Resource, number>>;
  overschot: Record<CountryId, Record<Resource, number>>;
}

/** De wereldmarkt van deze maand: elke verkoper verdeelt zijn overschot over wie bij hem mag kopen. */
export function markt(state: WorldState): Markt {
  const ids = Object.keys(state.landen).sort();
  const nodig: Record<string, Record<Resource, number>> = {};
  const over: Record<string, Record<Resource, number>> = {};
  const beh: Record<string, Record<Resource, number>> = {};
  for (const id of ids) {
    const b = behoefte(state, id);
    const p = productie(state, id);
    beh[id] = b;
    nodig[id] = { staal: 0, olie: 0, chips: 0 };
    over[id] = { staal: 0, olie: 0, chips: 0 };
    for (const g of RESOURCES) {
      if (b[g] > p[g]) nodig[id]![g] = b[g] - p[g];
      else over[id]![g] = p[g] - b[g];
    }
  }
  // Eén keer per maand: handelsfactor per land en de paren die niet met elkaar handelen.
  const factor: Record<string, number> = {};
  for (const id of ids) {
    const w = state.landen[id]!.wetten.handel;
    const basis = w === "autarkie" ? 0 : w === "beschermd" ? 0.9 : 1;
    factor[id] = basis > 0 && geblokkeerd(state, id) ? basis * 0.5 : basis;
  }
  const handelsfactor = (id: string) => factor[id]!;
  const geenHandel = new Set<string>();
  for (const e of state.embargos) { geenHandel.add(`${e.van}|${e.tegen}`); geenHandel.add(`${e.tegen}|${e.van}`); }
  for (const w of state.oorlogen) for (const a of w.aanvallers) for (const d of w.verdedigers) { geenHandel.add(`${a}|${d}`); geenHandel.add(`${d}|${a}`); }
  const mag = (koper: string, verkoper: string) => koper !== verkoper && !geenHandel.has(`${koper}|${verkoper}`);

  const ontvangen: Record<string, Record<Resource, number>> = {};
  for (const id of ids) ontvangen[id] = { staal: 0, olie: 0, chips: 0 };
  const alleKopers = Object.fromEntries(RESOURCES.map((g) => [g, ids.filter((k) => nodig[k]![g] > 0)])) as Record<Resource, string[]>;
  for (const g of RESOURCES) {
    const verkopers: [string | null, number][] = [[null, RESTWERELD[g]], ...ids.map((v) => [v, over[v]![g]] as [string, number])];
    for (const [v, aanbod] of verkopers) {
      if (aanbod <= 0) continue;
      const kopers = alleKopers[g].filter((k) => v === null || mag(k, v));
      const vraag = kopers.reduce((s, k) => s + nodig[k]![g] * handelsfactor(k), 0);
      if (vraag <= 0) continue;
      const deel = Math.min(1, aanbod / vraag);
      for (const k of kopers) ontvangen[k]![g] += nodig[k]![g] * handelsfactor(k) * deel;
    }
  }
  const tekort: Markt["tekort"] = {};
  const imp: Markt["import"] = {};
  for (const id of ids) {
    tekort[id] = { staal: 0, olie: 0, chips: 0 };
    imp[id] = { staal: 0, olie: 0, chips: 0 };
    for (const g of RESOURCES) {
      const binnen = Math.min(nodig[id]![g], ontvangen[id]![g]);
      imp[id]![g] = binnen;
      const rest = nodig[id]![g] - binnen;
      tekort[id]![g] = beh[id]![g] > 0 ? Math.max(0, rest / beh[id]![g]) : 0;
    }
  }
  return { tekort, import: imp, overschot: over };
}

export const TEKORT_LABEL: Record<Resource, string> = { staal: "staal", olie: "olie en brandstof", chips: "chips" };
/** Groeistraf voor de industrie per 100% tekort, %-punt per jaar. */
export const TEKORT_STRAF: Record<Resource, number> = { staal: 4, olie: 6, chips: 5 };

export function industriefase(tx: Tx): void {
  const s = tx.state;
  const m = markt(s);
  for (const id of Object.keys(s.landen)) s.landen[id]!.tekorten = m.tekort[id]!;

  // Bouwprojecten: elke maand betalen, bij oplevering het effect.
  const klaar = s.projecten.filter((p) => p.klaar <= s.beurt);
  for (const p of s.projecten) {
    const r = s.regios[p.regio];
    if (!r) continue;
    if (r.land !== p.land) continue; // gebied verloren: bouw ligt stil, geld loopt niet door
    tx.add(p.land, "kas", -p.kostPerMaand, `Bouw: ${BOUW[p.soort].label} in ${r.naam}`, "bouw");
  }
  s.projecten = s.projecten.filter((p) => p.klaar > s.beurt && s.regios[p.regio]?.land === p.land);
  for (const p of klaar) {
    const r = s.regios[p.regio]!;
    if (r.land !== p.land) continue;
    if (p.soort === "civiel") {
      r.civiel += 1;
      tx.add(p.land, "bbp.industrie", BBP_PER_CIVIELE_FABRIEK, `Nieuwe civiele fabriek in ${r.naam}`, "bouw");
    } else if (p.soort === "militair") r.militair += 1;
    else r.infra = Math.min(5, r.infra + 1);
    tx.event(p.land, `Opgeleverd: ${BOUW[p.soort].label} in ${r.naam}.`);
  }
}

export function inOorlogMet(state: WorldState, id: CountryId): CountryId[] {
  if (!inOorlog(state, id)) return [];
  return Object.keys(state.landen).filter((b) => vijanden(state, id, b));
}
