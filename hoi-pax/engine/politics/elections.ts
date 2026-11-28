// Verkiezingen zonder toeval: de uitslag volgt uit de peiling, en de peiling uit stabiliteit en
// tevredenheid van de facties. De speler ziet de peiling altijd; er zijn geen verrassingen.

import type { Tx } from "../core/ledger.js";
import type { Country, CountryId } from "../core/types.js";
import { gewogenTevredenheid } from "./factions.js";
import { coalitieZetels, MEERDERHEID, zetelverdeling } from "./parlement.js";

export function peiling(c: Country): { stand: number; delen: { naam: string; waarde: number }[] } {
  const delen = [
    { naam: `Stabiliteit (${c.metrics.stabiliteit.toFixed(0)})`, waarde: c.metrics.stabiliteit * 0.5 },
    { naam: `Tevredenheid van de facties (${gewogenTevredenheid(c).toFixed(0)})`, waarde: gewogenTevredenheid(c) * 0.5 },
    { naam: "Zittende regering", waarde: 3 },
  ];
  const wl = c.metrics.werkloosheid - c.basis.werkloosheid;
  if (Math.abs(wl) > 0.1) delen.push({ naam: wl > 0 ? "Stijgende werkloosheid" : "Dalende werkloosheid", waarde: -wl * 1.5 });
  if (c.metrics.inflatie > 5) delen.push({ naam: "Hoge inflatie", waarde: -Math.min(15, (c.metrics.inflatie - 5) * 0.5) });
  if (c.regering === "hybride") delen.push({ naam: "Controle over media en kiescommissie", waarde: 15 });
  return { stand: delen.reduce((s, d) => s + d.waarde, 0), delen };
}

export const WINGRENS = 50;

export function verkiezingsfase(tx: Tx, id: CountryId): void {
  const s = tx.state;
  const c = tx.land(id);
  if (c.verkiezing === null || c.verkiezing !== s.beurt) return;
  const { stand } = peiling(c);
  c.verkiezing = s.beurt + c.verkiezingsperiode;
  let gewonnen = stand >= WINGRENS;
  if (c.parlement.length) {
    // Nieuwe zetels; de coalitie blijft als ze een meerderheid heeft.
    const z = zetelverdeling(c);
    const voor = c.parlement.map((p) => `${p.naam} ${p.zetels}`).join(", ");
    for (const p of c.parlement) p.zetels = z[p.factie] ?? 0;
    // De zittende coalitie krijgt een bonus of straf naar de peiling: kiezers belonen of straffen de regering.
    const factor = Math.max(0.5, Math.min(1.5, (stand / WINGRENS) ** 3));
    let verschuiving = 0;
    for (const p of c.parlement) if (p.inRegering) { const n = Math.round(p.zetels * factor) - p.zetels; p.zetels += n; verschuiving += n; }
    const opp = c.parlement.filter((p) => !p.inRegering && p.zetels > 0);
    const oppTot = opp.reduce((a, p) => a + p.zetels, 0) || 1;
    let rest = -verschuiving;
    opp.forEach((p, i) => { const n = i === opp.length - 1 ? rest : Math.round((-verschuiving * p.zetels) / oppTot); p.zetels = Math.max(0, p.zetels + n); rest -= n; });
    const coal = coalitieZetels(c);
    gewonnen = coal >= MEERDERHEID;
    tx.event(id, `Verkiezingen. Was: ${voor}. Nu: ${c.parlement.map((p) => `${p.naam} ${p.zetels}${p.inRegering ? "*" : ""}`).join(", ")} (* = coalitie, ${coal} zetels).`);
  }
  if (gewonnen) {
    tx.add(id, "legitimiteit", 5, "Verkiezingen gewonnen", "verkiezing");
    tx.add(id, "politiekKapitaal", 5, "Verkiezingen gewonnen: nieuw mandaat", "verkiezing");
    tx.event(id, c.parlement.length ? `De coalitie behoudt haar meerderheid (${coalitieZetels(c)} van 150 zetels).` : `Verkiezingen gewonnen met ${stand.toFixed(0)} in de peiling (grens ${WINGRENS}).`);
  } else {
    tx.set(id, "politiekKapitaal", 0, "Verkiezingen verloren: coalitie opnieuw onderhandeld", "verkiezing");
    tx.add(id, "legitimiteit", -5, "Verkiezingen verloren", "verkiezing");
    s.modifiers.push({
      id: tx.nieuwId("minderheid"),
      land: id,
      naam: "Minderheidskabinet",
      oorzaak: `Verkiezingen verloren (${stand.toFixed(0)}, grens ${WINGRENS})`,
      kostfactorPK: 1.5,
      tot: { beurt: s.beurt + 24 },
    });
    tx.event(id, `Verkiezingen verloren (${c.parlement.length ? `coalitie ${coalitieZetels(c)} van 150 zetels, meerderheid is ${MEERDERHEID}` : `${stand.toFixed(0)} in de peiling, grens ${WINGRENS}`}). Je regeert door met een minderheidskabinet: twee jaar lang kost alles 50% meer politiek kapitaal.`);
  }
}
