// Werkloosheid en vergrijzing.
// Werkloosheid volgt de groei (wet van Okun): groei boven het startniveau duwt haar omlaag,
// krimp omhoog. Uitkeringen lopen automatisch mee en werknemers voelen het.
// Vergrijzing maakt pensioen en zorg elk jaar duurder; alleen een hervorming remt dat af.

import type { Tx } from "../core/ledger.js";
import type { Country, CountryId } from "../core/types.js";

/** Extra uitkeringen per %-punt werkloosheid boven het startniveau, als % bbp per jaar. */
export const UITKERING_PER_PUNT = 0.15;

export function werkloosheidsDoel(c: Country): { naam: string; waarde: number }[] {
  const d = [{ naam: `Normaal niveau van dit land (${c.basis.werkloosheid.toFixed(1)}%)`, waarde: c.basis.werkloosheid }];
  const gat = c.metrics.groei - c.basis.groei;
  if (Math.abs(gat) > 0.05) d.push({ naam: gat > 0 ? "Groei boven normaal schept banen" : "Groei onder normaal kost banen", waarde: -gat * 0.5 });
  return d;
}

export function arbeidsfase(tx: Tx, id: CountryId): void {
  const c = tx.land(id);
  const doel = werkloosheidsDoel(c);
  const [eerste, ...rest] = doel;
  tx.add(id, "werkloosheid", (eerste!.waarde - c.metrics.werkloosheid) * 0.08, "Trekt naar het normale niveau", "arbeid");
  for (const x of rest) tx.add(id, "werkloosheid", x.waarde * 0.08, x.naam, "arbeid");
  if (c.vast.vergrijzingTempo > 0) tx.add(id, "vergrijzing", c.vast.vergrijzingTempo / 120, "Vergrijzing: meer gepensioneerden en zorg", "arbeid");
}

/** Extra uitgaven per maand door werkloosheid boven start (kan negatief zijn: besparing). */
export function extraUitkeringen(c: Country, maandBbp: number): number {
  return ((c.metrics.werkloosheid - c.basis.werkloosheid) * UITKERING_PER_PUNT * maandBbp) / 100;
}

export function vergrijzingskosten(c: Country, maandBbp: number): number {
  return (c.metrics.vergrijzing * maandBbp) / 100;
}
