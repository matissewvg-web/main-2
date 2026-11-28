// Centrale bank en wisselkoers. Een onafhankelijke centrale bank volgt een vaste regel
// (Taylor-regel): rente omhoog als de inflatie boven 2% ligt. Daar zit het evenwicht van het
// spel al in. Alleen als de regering de bank politiek stuurt en de rente afwijkt van de regel,
// heeft dat effect: lagere rente = meer groei nu, meer inflatie en een zwakkere munt later.
// Eurolanden delen de ECB-rente, op basis van de gemiddelde inflatie in de eurozone.

import type { Tx } from "../core/ledger.js";
import type { Country, CountryId, WorldState } from "../core/types.js";
import { belastingdruk } from "../policy.js";

/** Hoeveel het tekort door beleid groter is dan bij de start (% bbp): extra uitgaven min extra belasting. */
function extraBeleidstekort(c: Country): number {
  const uit = Object.values(c.uitgave).reduce((x, y) => x + y, 0) - Object.values(c.basis.uitgave).reduce((x, y) => x + y, 0);
  const belasting = (belastingdruk(c) - belastingdruk(c, true)) * c.vast.belastingbasis;
  return Math.max(0, (uit - belasting) * 100);
}

export function eurozoneInflatie(state: WorldState): number {
  const euro = Object.values(state.landen).filter((c) => c.munt === "euro");
  // Gewogen naar bbp, zoals de ECB naar het HICP van de hele eurozone kijkt.
  const w = euro.map((c) => Object.values(c.bbp).reduce((a, b) => a + b, 0));
  const som = w.reduce((a, b) => a + b, 0);
  return som ? euro.reduce((s, c, i) => s + c.metrics.inflatie * w[i]!, 0) / som : 2;
}

/** De rente die de regel voorschrijft. */
export function taylor(state: WorldState, c: Country): number {
  if (c.munt === "euro") return Math.max(0, 0.5 + 2 + 1.5 * (eurozoneInflatie(state) - 2));
  return Math.max(0, c.vast.basisrente + 2 + 1.5 * (c.metrics.inflatie - 2));
}

/** Hoeveel de rente onder (negatief) of boven de regel ligt. Alleen politiek gestuurde rente wijkt af. */
export function renteAfwijking(state: WorldState, c: Country): number {
  if (c.munt === "euro" || !c.renteGestuurd) return 0;
  return c.metrics.beleidsrente - taylor(state, c);
}

export function centraleBankfase(tx: Tx, id: CountryId): void {
  const s = tx.state;
  const c = tx.land(id);
  if (c.munt === "euro" || !c.renteGestuurd || c.wetten.centralebank !== "politiek") {
    c.renteGestuurd = false;
    const doel = taylor(s, c);
    const d = (doel - c.metrics.beleidsrente) * 0.3;
    if (Math.abs(d) > 1e-6) tx.add(id, "beleidsrente", d, c.munt === "euro" ? "ECB volgt de inflatie in de eurozone" : "Centrale bank volgt de inflatie", "monetair");
  }
  // Wisselkoers (eigen munt): inflatie, rentebeleid en tekorten bewegen de munt; op termijn trekt hij terug.
  if (c.munt === "euro") return;
  const afw = renteAfwijking(s, c);
  // Alleen beleid beweegt de munt (de startinflatie zit al in de startkoers).
  const extraTekort = extraBeleidstekort(c);
  const delen: [string, number][] = [
    ["Rentebeleid", afw * 0.15],
    ["Beleggers wantrouwen het grotere begrotingstekort", -extraTekort * 0.05],
    ["Markten trekken de munt terug naar evenwicht", (100 - c.metrics.wisselkoers) * 0.02],
  ];
  for (const [naam, pct] of delen) {
    if (Math.abs(pct) > 1e-6) tx.add(id, "wisselkoers", (c.metrics.wisselkoers * pct) / 100, naam, "monetair");
  }
}

/** Bijdrage van munt en rente aan het inflatieanker. */
export function monetairInflatie(state: WorldState, c: Country): { naam: string; waarde: number }[] {
  const d: { naam: string; waarde: number }[] = [];
  const afw = renteAfwijking(state, c);
  if (Math.abs(afw) > 1e-6) d.push({ naam: afw < 0 ? "Rente lager dan de regel voorschrijft" : "Rente hoger dan de regel voorschrijft", waarde: -afw * 0.5 });
  const munt = (100 - c.metrics.wisselkoers) / 100;
  if (Math.abs(munt) > 1e-4) d.push({ naam: munt > 0 ? "Zwakkere munt maakt import duurder" : "Sterkere munt maakt import goedkoper", waarde: munt * 20 * Math.min(1, c.openheid) });
  return d;
}

/** Bijdrage van munt en rente aan de groei. */
export function monetairGroei(state: WorldState, c: Country, sector: string): { naam: string; waarde: number }[] {
  const d: { naam: string; waarde: number }[] = [];
  const afw = renteAfwijking(state, c);
  if (Math.abs(afw) > 1e-6) d.push({ naam: afw < 0 ? "Goedkoop krediet" : "Duur krediet", waarde: -afw * 0.3 });
  if (sector === "industrie") {
    const munt = (100 - c.metrics.wisselkoers) / 100;
    if (Math.abs(munt) > 1e-4) d.push({ naam: munt > 0 ? "Zwakkere munt helpt de export" : "Sterkere munt remt de export", waarde: munt * 8 * Math.min(1, c.openheid) });
  }
  return d;
}
