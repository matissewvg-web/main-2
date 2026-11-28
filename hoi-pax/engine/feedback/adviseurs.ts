// De adviesraad. Ministers reageren op de vooruitblik van een bevel, elk vanuit hun eigen
// belang. Ze rekenen niets zelf uit: elk getal komt uit de projectie van de engine.
// Een minister die weinig loyaal is (een ontevreden factie achter zich), zwakt slecht nieuws af.

import type { Country, FactionId } from "../core/types.js";
import type { Quote } from "./quote.js";

export interface Advies {
  minister: string;
  tekst: string;
  toon: "voor" | "tegen" | "neutraal";
}

const nl = (x: number, d = 1) => x.toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });

export function adviesraad(c: Country, q: Quote): Advies[] {
  const p = q.projectie;
  if (!p) return [];
  const met = p.met[2]!;
  const zonder = p.zonder[2]!;
  const a: Advies[] = [];

  // Financiën: kijkt naar schuld, kas en rating.
  const netto = met.kas - met.schuld - (zonder.kas - zonder.schuld);
  if (Math.abs(netto) > 0.5) {
    a.push({
      minister: "Financiën",
      tekst: netto > 0
        ? `Dit levert over een jaar ${nl(netto, 0)} mld op voor de staatskas.${met.rating !== zonder.rating ? ` Rating ${met.rating} in plaats van ${zonder.rating}.` : ""}`
        : `Dit kost over een jaar ${nl(-netto, 0)} mld extra schuld.${met.rating !== zonder.rating ? ` Beleggers zakken ons naar ${met.rating}.` : " Dat moeten we lenen."}`,
      toon: netto > 0 ? "voor" : "tegen",
    });
  }
  // Economie: groei.
  const bbp = met.bbp - zonder.bbp;
  if (Math.abs(bbp) > 0.5) a.push({ minister: "Economische Zaken", tekst: `Het bbp ligt over een jaar ${nl(bbp, 0)} mld ${bbp > 0 ? "hoger" : "lager"} dan zonder dit bevel.`, toon: bbp > 0 ? "voor" : "tegen" });

  // Binnenlandse Zaken: stabiliteit en facties. Spreekt namens de factie die het hardst geraakt wordt.
  const ergste = q.factiereacties.filter((r) => r.verschil12 < 0)[0];
  const stab = met.stabiliteit - zonder.stabiliteit;
  if (ergste || Math.abs(stab) > 0.3) {
    const loyaal = ergste ? c.facties[ergste.factie as FactionId].tevredenheid >= 35 : true;
    const tekst = ergste
      ? loyaal
        ? `De ${ergste.factie} gaan er ${nl(-ergste.verschil12)} punten op achteruit (${ergste.reden ?? "beleid"}). Stabiliteit ${stab >= 0 ? "+" : ""}${nl(stab, 2)}.`
        : `Het valt wel mee met de ${ergste.factie}.` // weinig loyaal: houdt slecht nieuws achter
      : `Stabiliteit over een jaar ${stab >= 0 ? "+" : ""}${nl(stab, 2)}.`;
    a.push({ minister: "Binnenlandse Zaken", tekst: loyaal ? tekst : `${tekst} (deze minister staat dicht bij een ontevreden factie: neem het met een korrel zout)`, toon: stab >= 0 && !ergste ? "voor" : "tegen" });
  }
  // Defensie: alleen als het leger geraakt wordt.
  const leger = q.factiereacties.find((r) => r.factie === "leger");
  if (leger && Math.abs(leger.verschil12) >= 1) a.push({ minister: "Defensie", tekst: `De generaals: ${leger.verschil12 > 0 ? "eindelijk" : "onaanvaardbaar"} (${leger.verschil12 > 0 ? "+" : ""}${nl(leger.verschil12)}).`, toon: leger.verschil12 > 0 ? "voor" : "tegen" });
  for (const w of q.waarschuwingen.slice(0, 2)) a.push({ minister: "Kabinetschef", tekst: w, toon: "tegen" });
  return a;
}
