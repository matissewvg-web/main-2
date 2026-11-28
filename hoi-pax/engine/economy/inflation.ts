import type { Tx } from "../core/ledger.js";
import type { Country, CountryId, WorldState } from "../core/types.js";
import { monetairInflatie } from "./monetair.js";
import { lawShift } from "../policy.js";

export interface Ankerdeel {
  naam: string;
  waarde: number;
}

/** Waar de inflatie naartoe trekt. Boven 50% en met een tekort versterkt ze zichzelf. */
export function inflatieAnker(c: Country, tekortPct: number, state?: WorldState): Ankerdeel[] {
  const i = c.metrics.inflatie;
  if (i > 50 && tekortPct > 1) {
    return [{ naam: "Hyperinflatie: prijzen stijgen omdat iedereen verwacht dat ze stijgen", waarde: i * 1.04 + 2 }];
  }
  const delen: Ankerdeel[] = [{ naam: "Inflatiedoel van de centrale bank (2%)", waarde: 2 }];
  if (i > 8) delen.push({ naam: "Ingesleten inflatieverwachtingen", waarde: (i - 8) * 0.5 });
  const extraTekort = tekortPct - c.basis.tekort;
  if (Math.abs(extraTekort) > 0.01) {
    delen.push({ naam: extraTekort > 0 ? "Groter begrotingstekort jaagt de vraag aan" : "Kleiner tekort koelt de vraag af", waarde: extraTekort * 0.3 });
  }
  const tarief = (c.belasting.invoer - c.basis.belasting.invoer) * 100;
  if (Math.abs(tarief) > 0.01) delen.push({ naam: "Invoertarieven maken import duurder", waarde: tarief * 0.1 });
  const handel = lawShift(c, "handel");
  if (handel !== 0) delen.push({ naam: "Handelswet", waarde: handel * 1.5 });
  const eco = lawShift(c, "economie");
  if (eco !== 0) delen.push({ naam: "Economiewet (schaarste aan consumptiegoederen)", waarde: eco * 1 });
  if (state) delen.push(...monetairInflatie(state, c));
  return delen;
}

export function inflatiefase(tx: Tx, id: CountryId, tekortPct: number): void {
  const c = tx.land(id);
  const snelheid = 0.08;
  const delen = inflatieAnker(c, tekortPct, tx.state);
  // De eerste ankerpost (doel of hyperinflatie) en het uitdoven van de huidige inflatie zijn één beweging.
  const [eerste, ...rest] = delen;
  tx.add(id, "inflatie", ((eerste?.waarde ?? 0) - c.metrics.inflatie) * snelheid, eerste?.naam ?? "Inflatie", "inflatie");
  for (const d of rest) tx.add(id, "inflatie", d.waarde * snelheid, d.naam, "inflatie");
}
