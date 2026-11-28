// Leger in vredestijd: mankracht, onderhoud, productie van uitrusting, organisatie.
// Uitrusting wordt betaald uit het defensiebudget (geen aparte kaspost), dus wie het leger
// laat groeien zonder defensie te verhogen, ziet de organisatie zakken.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { Country, CountryId, WorldState } from "../core/types.js";
import { ministerEffect } from "../politics/kabinet.js";

export const MAN_PER_DIVISIE = 10; // duizend
export const UITRUSTING_PER_DIVISIE = 1000;
export const KOST_EENHEID = 0.005; // mld per uitrustingseenheid
export const OUTPUT_PER_FABRIEK = 30; // eenheden per maand bij efficiëntie 1
export const LANDMACHT_DEEL = 0.4; // deel van het defensiebudget voor de landmacht

const DIENSTPLICHT: Record<string, number> = { vrijwillig: 0.01, beperkt: 0.03, algemeen: 0.07 };

export function bevolking(state: WorldState, id: CountryId): number {
  let b = 0;
  for (const r of Object.values(state.regios)) if (r.land === id && r.kern === id) b += r.bevolking;
  return b;
}

export function mankrachtMax(state: WorldState, id: CountryId): number {
  const c = state.landen[id]!;
  return bevolking(state, id) * 1000 * (DIENSTPLICHT[c.wetten.dienstplicht] ?? 0.01);
}

export function fabrieken(state: WorldState, id: CountryId): { civiel: number; militair: number } {
  let civiel = 0;
  let militair = 0;
  for (const r of Object.values(state.regios)) {
    if (r.land !== id) continue;
    const f = r.kern === id ? 1 : 0.5; // bezet gebied werkt half
    civiel += r.civiel * f;
    militair += r.militair * f;
  }
  return { civiel, militair };
}

/** Soldij en onderhoud per divisie, mld per maand; schaalt met het loonpeil. */
export function onderhoudPerDivisie(state: WorldState, c: Country): number {
  const bev = Math.max(0.1, bevolking(state, c.id));
  const perHoofd = bbpTotaal(c) / bev; // mld / miljoen mensen = duizend dollar per hoofd
  return 0.04 * Math.min(1.2, perHoofd / 85);
}

export function vulling(c: Country): number {
  return c.leger.divisies > 0 ? c.leger.uitrusting / (c.leger.divisies * UITRUSTING_PER_DIVISIE) : 1;
}

export function kracht(c: Country): number {
  return c.leger.divisies * Math.min(1, vulling(c)) * (c.leger.organisatie / 100) * (1 + c.leger.ervaring);
}

export interface Legerbudget {
  landmacht: number;
  onderhoud: number;
  dekking: number; // 0-1
  capaciteit: number; // eenheden per maand
  productie: number;
}

export function legerbudget(state: WorldState, c: Country): Legerbudget {
  const landmacht = (c.uitgave.defensie * bbpTotaal(c)) / 12 * LANDMACHT_DEEL;
  const onderhoud = c.leger.divisies * onderhoudPerDivisie(state, c);
  const dekking = onderhoud > 0 ? Math.min(1, landmacht / onderhoud) : 1;
  const extra = (g: "staal" | "olie" | "chips") => Math.max(0, c.tekorten[g] - c.basis.tekorten[g]);
  const tekort = Math.min(1, Math.max(extra("staal"), extra("chips"), extra("olie") * 0.5));
  const capaciteit = fabrieken(state, c.id).militair * OUTPUT_PER_FABRIEK * c.leger.efficientie * (1 - tekort) * (1 + 0.03 * ministerEffect(c, "defensie"));
  const productie = Math.max(0, Math.min(capaciteit, Math.max(0, landmacht - onderhoud) / KOST_EENHEID));
  return { landmacht, onderhoud, dekking, capaciteit, productie };
}

export function inOorlog(state: WorldState, id: CountryId): boolean {
  return state.oorlogen.some((w) => w.aanvallers.includes(id) || w.verdedigers.includes(id));
}

export function legerfase(tx: Tx, id: CountryId): void {
  const s = tx.state;
  const c = tx.land(id);
  const a = c.leger;
  const b = legerbudget(s, c);

  const doelReserve = Math.max(0, mankrachtMax(s, id) - a.divisies * MAN_PER_DIVISIE);
  const dr = (doelReserve - a.mankracht) * 0.05;
  if (Math.abs(dr) > 1e-6) tx.add(id, "leger.mankracht", dr, dr > 0 ? "Nieuwe lichtingen (dienstplichtwet)" : "Reserve krimpt naar wat de dienstplicht toelaat", "leger");

  if (b.productie > 0) tx.add(id, "leger.uitrusting", b.productie, "Productie militaire fabrieken", "leger");
  if (c.vast.steunUitrusting > 0) tx.add(id, "leger.uitrusting", c.vast.steunUitrusting, "Militaire steun van bondgenoten", "leger");
  tx.add(id, "leger.uitrusting", -a.uitrusting * 0.004, "Slijtage", "leger");
  // Te veel uitrusting voor het leger wordt opgeslagen, maar veroudert sneller.
  const max = a.divisies * UITRUSTING_PER_DIVISIE * 1.5;
  if (a.uitrusting > max) tx.add(id, "leger.uitrusting", -(a.uitrusting - max) * 0.05, "Opgeslagen overschot veroudert", "leger");
  if (a.efficientie < 1) tx.add(id, "leger.efficientie", Math.min(0.01, 1 - a.efficientie), "Productielijnen draaien in", "leger");

  let plafond = 100 * b.dekking;
  for (const m of s.modifiers) if (m.land === id && m.organisatiePlafond !== undefined) plafond = Math.min(plafond, m.organisatiePlafond);
  if (a.organisatie < plafond) tx.add(id, "leger.organisatie", Math.min(8, plafond - a.organisatie), "Oefenen en herstellen", "leger");
  else if (a.organisatie > plafond) tx.add(id, "leger.organisatie", -(a.organisatie - plafond) * 0.2, b.dekking < 1 ? "Defensiebudget dekt de soldij niet" : "Organisatieplafond", "leger");

  if (!inOorlog(s, id) && a.ervaring > 0.02) tx.add(id, "leger.ervaring", -0.002, "Ervaring slijt in vredestijd", "leger");
}
