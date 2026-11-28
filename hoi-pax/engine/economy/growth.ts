import { buurlanden } from "../core/index.js";
import type { Tx } from "../core/ledger.js";
import { TEKORT_LABEL, TEKORT_STRAF } from "../industry/industry.js";
import { RESOURCES, SECTORS, type WorldState, type Country, type CountryId, type Modifier, type Sector } from "../core/types.js";
import { rating, SPREAD } from "./credit.js";
import { monetairGroei } from "./monetair.js";
import { ministerEffect } from "../politics/kabinet.js";
import { belastingdruk, lawGrowth, LAW_LABEL } from "../policy.js";

export interface Groeideel {
  naam: string;
  waarde: number; // %-punt per jaar
}

/** Alle redenen waarom een sector dit jaar groeit of krimpt, elk met een getal. */
export function groeidelen(c: Country, s: Sector, tekortPct: number, modifiers: Modifier[], oorlogOpEigenGrond = false, state?: WorldState): Groeideel[] {
  const d: Groeideel[] = [{ naam: "Structurele groei", waarde: c.trend[s] }];
  const stab = (c.metrics.stabiliteit - c.basis.stabiliteit) * 0.05;
  if (Math.abs(stab) > 1e-6) d.push({ naam: stab < 0 ? "Instabiliteit remt investeringen" : "Stabiliteit trekt investeringen aan", waarde: stab });
  const druk = (belastingdruk(c) - belastingdruk(c, true)) * 100;
  if (Math.abs(druk) > 1e-6) d.push({ naam: druk > 0 ? "Hogere belastingdruk" : "Lagere belastingdruk", waarde: -druk * 0.15 });
  const i = c.metrics.inflatie;
  const pijngrens = Math.max(4, c.basis.inflatie);
  if (i > pijngrens) d.push({ naam: "Inflatie vreet koopkracht", waarde: -Math.min(10, (i - pijngrens) * 0.06) });
  if (i > 50) d.push({ naam: "Hyperinflatie ontwricht de economie", waarde: -Math.min(15, (i - 50) * 0.05) });
  // Een slechtere rating maakt lenen duurder voor het hele land, niet alleen voor de staat.
  const extraOpslag = SPREAD[rating(c)] - c.basis.spread;
  if (Math.abs(extraOpslag) > 1e-6) d.push({ naam: extraOpslag > 0 ? "Hogere rente door slechtere rating" : "Lagere rente door betere rating", waarde: -extraOpslag * 0.2 });
  const infra = (c.uitgave.infrastructuur - c.basis.uitgave.infrastructuur) * 100;
  if (Math.abs(infra) > 1e-6) d.push({ naam: "Infrastructuuruitgaven", waarde: infra * 0.4 });
  if (s === "industrie" || s === "landbouw") {
    const sub = (c.uitgave.subsidies - c.basis.uitgave.subsidies) * 100;
    if (Math.abs(sub) > 1e-6) d.push({ naam: "Subsidies", waarde: sub * 0.5 });
  }
  const impuls = Math.max(-1.5, Math.min(1.5, (tekortPct - c.basis.tekort) * 0.1));
  if (Math.abs(impuls) > 1e-6) d.push({ naam: impuls > 0 ? "Extra overheidsbestedingen (kortetermijnimpuls)" : "Bezuinigingen drukken de vraag", waarde: impuls });
  if (s === "industrie" || s === "grondstoffen") {
    for (const g of RESOURCES) {
      const extra = c.tekorten[g] - c.basis.tekorten[g];
      if (Math.abs(extra) > 1e-4) d.push({ naam: extra > 0 ? `Tekort aan ${TEKORT_LABEL[g]} (${(c.tekorten[g] * 100).toFixed(0)}%)` : `Minder tekort aan ${TEKORT_LABEL[g]}`, waarde: -extra * TEKORT_STRAF[g] });
    }
  }
  if (oorlogOpEigenGrond && !c.basis.oorlog) d.push({ naam: "Oorlog op eigen grondgebied", waarde: -1.5 });
  else if (!oorlogOpEigenGrond && c.basis.oorlog) d.push({ naam: "Geen oorlog meer op eigen grondgebied", waarde: 1.5 });
  for (const l of lawGrowth(c, s)) d.push({ naam: `${LAW_LABEL[l.wet]}: ${c.wetten[l.wet].replace(/_/g, " ")}`, waarde: l.delta });
  const eco = ministerEffect(c, "economie");
  if (eco !== 0) d.push({ naam: `Minister van Economische Zaken (${eco > 0 ? "sterk" : "zwak"})`, waarde: eco * 0.15 });
  if (state) d.push(...monetairGroei(state, c, s));
  for (const m of modifiers) {
    const g = m.land === c.id ? m.groei?.[s] : undefined;
    if (g) d.push({ naam: m.naam, waarde: g });
  }
  return d;
}

/** Is er gevochten op (of aan de rand van) eigen grondgebied: een vijand grenst aan een eigen regio. */
export function oorlogOpEigenGrond(state: WorldState, id: CountryId): boolean {
  // Snel: wie met niemand in oorlog is, heeft geen front.
  const vijand = new Set<string>();
  for (const w of state.oorlogen) {
    if (w.aanvallers.includes(id)) w.verdedigers.forEach((x) => vijand.add(x));
    if (w.verdedigers.includes(id)) w.aanvallers.forEach((x) => vijand.add(x));
  }
  if (!vijand.size) return false;
  for (const v of buurlanden(state, id)) if (vijand.has(v)) return true;
  return false;
}

export const LANGE_TERMIJN_GROEI = 1.5;

export function groeifase(tx: Tx, id: CountryId, tekortPct: number): void {
  const c = tx.land(id);
  const voor = c.bbp.landbouw + c.bbp.industrie + c.bbp.diensten + c.bbp.grondstoffen;
  for (const s of SECTORS) {
    // Inhaalgroei en snelle groei vlakken over decennia af richting 1,5% per jaar.
    const conv = (LANGE_TERMIJN_GROEI - c.trend[s]) / 240;
    if (Math.abs(conv) > 1e-9) tx.add(id, `trend.${s}`, conv, conv < 0 ? "Inhaalgroei vlakt af" : "Achterstand wordt ingelopen", "groei");
    const y = c.bbp[s];
    for (const deel of groeidelen(c, s, tekortPct, tx.state.modifiers, oorlogOpEigenGrond(tx.state, id), tx.state)) {
      tx.add(id, `bbp.${s}`, (y * deel.waarde) / 1200, deel.naam, "groei");
    }
  }
  const na = c.bbp.landbouw + c.bbp.industrie + c.bbp.diensten + c.bbp.grondstoffen;
  tx.set(id, "groei", (Math.pow(na / voor, 12) - 1) * 100, "Groei van deze maand op jaarbasis", "groei");
}
