import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { Country, CountryId, Rating } from "../core/types.js";
import { ministerEffect } from "../politics/kabinet.js";

/** Ondergrens van de kredietscore per rating. */
export const RATING_FLOOR: [Rating, number][] = [
  ["AAA", 88],
  ["AA", 78],
  ["A", 68],
  ["BBB", 58],
  ["BB", 48],
  ["B", 38],
  ["CCC", 22],
  ["D", -Infinity],
];

/** Midden van de band, gebruikt om het scenario te ijken. */
export const RATING_MID: Record<Rating, number> = { AAA: 94, AA: 83, A: 73, BBB: 63, BB: 53, B: 43, CCC: 30, D: 10 };

export const SPREAD: Record<Rating, number> = { AAA: 0, AA: 0.3, A: 0.8, BBB: 1.6, BB: 3.2, B: 5.5, CCC: 10, D: 20 };

export function ratingVan(score: number): Rating {
  for (const [r, min] of RATING_FLOOR) if (score >= min) return r;
  return "D";
}

export function rating(c: Country): Rating {
  return c.wanbetaling ? "D" : ratingVan(c.metrics.kredietscore);
}

/** De rente die het land nu op nieuwe obligaties betaalt. */
export function nieuweRente(c: Country): number {
  // Reële rente van het land + verwachte inflatie + risico-opslag van de rating,
  // plus de helft van een politiek gestuurde afwijking van de centrale-bankregel.
  const afwijking = c.renteGestuurd && c.munt !== "euro" ? c.metrics.beleidsrente - Math.max(0, c.vast.basisrente + 2 + 1.5 * (c.metrics.inflatie - 2)) : 0;
  return Math.max(0.5, c.vast.basisrente + c.metrics.inflatie + afwijking * 0.5) + SPREAD[rating(c)];
}

export interface Factor {
  naam: string;
  waarde: number;
}

/** Wat beleggers vandaag van het land vinden, zonder vertraging. */
export function ruweKredietscore(c: Country, tekortPct: number, metBonus = true): { score: number; factoren: Factor[] } {
  const schuldPct = (c.metrics.schuld / bbpTotaal(c)) * 100;
  const f: Factor[] = [{ naam: "Basis", waarde: 85 }];
  if (schuldPct > 60) f.push({ naam: `Schuld ${schuldPct.toFixed(0)}% van het bbp (boven 60%)`, waarde: -(schuldPct - 60) * 0.3 });
  if (tekortPct > 3) f.push({ naam: `Tekort ${tekortPct.toFixed(1).replace(".", ",")}% van het bbp (boven 3%)`, waarde: -(tekortPct - 3) * 2 });
  if (c.metrics.stabiliteit < 60) f.push({ naam: "Lage stabiliteit", waarde: -(60 - c.metrics.stabiliteit) * 0.5 });
  if (c.metrics.inflatie > 6) f.push({ naam: "Hoge inflatie", waarde: -Math.min(40, (c.metrics.inflatie - 6) * 0.6) });
  if (c.metrics.legitimiteit < 40) f.push({ naam: "Lage legitimiteit", waarde: -(40 - c.metrics.legitimiteit) * 0.3 });
  if (c.wetten.economie === "oorlogseconomie") f.push({ naam: "Oorlogseconomie", waarde: -5 });
  if (c.wetten.economie === "totale_oorlog") f.push({ naam: "Totale oorlog", waarde: -10 });
  if (c.wanbetaling) f.push({ naam: "Wanbetaling in het verleden", waarde: -40 });
  const fin = ministerEffect(c, "financien");
  if (fin !== 0) f.push({ naam: `Minister van Financiën (${fin > 0 ? "sterk" : "zwak"})`, waarde: fin });
  if (c.wetten.centralebank === "politiek" && c.basis.wetten.centralebank !== "politiek") f.push({ naam: "Centrale bank onder politieke controle", waarde: -6 });
  if (metBonus && c.vast.kredietbonus !== 0) f.push({ naam: "Vertrouwen in munt en instellingen", waarde: c.vast.kredietbonus });
  const score = Math.max(0, Math.min(100, f.reduce((s, x) => s + x.waarde, 0)));
  return { score, factoren: f };
}

/** Beleggers passen hun oordeel elke maand voor 15% aan; de rente op de schuld volgt langzaam. */
export function kredietfase(tx: Tx, id: CountryId, tekortPct: number): void {
  const c = tx.land(id);
  const { score } = ruweKredietscore(c, tekortPct);
  const verschil = score - c.metrics.kredietscore;
  if (Math.abs(verschil) > 1e-9) {
    const label = verschil < 0 ? "Beleggers worden voorzichtiger" : "Beleggers krijgen meer vertrouwen";
    tx.add(id, "kredietscore", verschil * 0.15, label, "krediet");
  }
  // Herfinanciering: elke maand loopt ongeveer 1/72 van de schuld af en wordt tegen de nieuwe rente verlengd.
  const doel = nieuweRente(c);
  const d = (doel - c.metrics.schuldrente) / 72;
  if (Math.abs(d) > 1e-9) tx.add(id, "schuldrente", d, `Herfinanciering tegen ${doel.toFixed(1).replace(".", ",")}%`, "krediet");
}
