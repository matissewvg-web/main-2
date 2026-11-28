// Inlichtingen. Je ziet de cijfers van een ander land als bandbreedte. Hoe beter je
// inlichtingen, hoe smaller de band. De afwijking is vast per kwartaal (een hash, geen
// dobbelsteen): hetzelfde rapport geeft dezelfde schatting tot er nieuwe informatie is.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { CountryId, WorldState } from "../core/types.js";
import { heeftVerdrag } from "../diplomacy/diplomacy.js";
import { rating } from "../economy/credit.js";
import { vulling } from "../military/army.js";

export function basisInlichtingen(state: WorldState, a: CountryId, b: CountryId): number {
  if (heeftVerdrag(state, a, b, "alliantie")) return 60;
  const buur = Object.values(state.regios).some((r) => r.land === a && r.buren.some((x) => state.regios[x]?.land === b));
  return buur ? 45 : 30;
}

export function niveau(state: WorldState, a: CountryId, b: CountryId): number {
  if (a === b) return 100;
  return state.inlichtingen[`${a}>${b}`] ?? basisInlichtingen(state, a, b);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 4294967295) * 2 - 1; // -1..1
}

export interface Schatting {
  laag: number;
  hoog: number;
  midden: number;
  marge: number; // relatief, bv. 0,3 = ±30%
}

export function schat(state: WorldState, a: CountryId, b: CountryId, sleutel: string, echt: number): Schatting {
  const n = niveau(state, a, b);
  const marge = ((100 - n) / 100) * 0.6;
  const afwijking = hash(`${a}>${b}:${sleutel}:${Math.floor(state.beurt / 3)}`) * marge * 0.5;
  const midden = echt * (1 + afwijking);
  return { laag: midden * (1 - marge), hoog: midden * (1 + marge), midden, marge };
}

export interface Dossier {
  land: CountryId;
  niveau: number;
  bbp: Schatting;
  divisies: Schatting;
  uitrusting: Schatting; // vullingsgraad
  stabiliteit: Schatting;
  oorlogssteun: Schatting;
  rating: string; // openbaar
  inflatie: Schatting;
}

export function dossier(state: WorldState, a: CountryId, b: CountryId): Dossier {
  const c = state.landen[b]!;
  return {
    land: b,
    niveau: niveau(state, a, b),
    bbp: schat(state, a, b, "bbp", bbpTotaal(c)),
    divisies: schat(state, a, b, "div", c.leger.divisies),
    uitrusting: schat(state, a, b, "vul", Math.min(1.5, vulling(c))),
    stabiliteit: schat(state, a, b, "stab", c.metrics.stabiliteit),
    oorlogssteun: schat(state, a, b, "ws", c.metrics.oorlogssteun),
    rating: rating(c),
    inflatie: schat(state, a, b, "infl", c.metrics.inflatie),
  };
}

/** Investeren in inlichtingen: elke mld (gerelateerd aan hun bbp) geeft punten; het zakt langzaam terug. */
export function investeer(tx: Tx, a: CountryId, b: CountryId, bedrag: number): number {
  const s = tx.state;
  const schaal = Math.max(5, bbpTotaal(s.landen[b]!) / 1000);
  const punten = Math.min(95 - niveau(s, a, b), (bedrag / schaal) * 10);
  s.inlichtingen[`${a}>${b}`] = niveau(s, a, b) + punten;
  tx.add(a, "kas", -bedrag, `Inlichtingen over ${s.landen[b]!.naam}`, "inlichtingen");
  return punten;
}

export function inlichtingenfase(state: WorldState): void {
  for (const k of Object.keys(state.inlichtingen).sort()) {
    const [a, b] = k.split(">") as [string, string];
    const basis = basisInlichtingen(state, a, b);
    const v = state.inlichtingen[k]!;
    const nieuw = v > basis ? Math.max(basis, v - 1) : basis;
    if (nieuw === basis) delete state.inlichtingen[k];
    else state.inlichtingen[k] = nieuw;
  }
}
