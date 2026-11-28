// Slapende landen: de rest van de wereld kost bijna geen rekentijd. Een slapend land groeit alleen
// mee met zijn trend; begroting, politiek, leger en beleid staan stil (en blijven dus in evenwicht).
// Het wordt wakker zodra iemand er iets mee doet (praten, voorstel, embargo, oorlog, aanval,
// inlichtingen) of het in een oorlog belandt. Na twee jaar zonder contact valt het weer in slaap.

import { SECTORS, type CountryId, type WorldState } from "./types.js";
import type { Tx } from "./ledger.js";

export const WAKKER_MAANDEN = 24;
/** Rond een verkiezing komt een land even in beeld: campagne, uitslag, nieuwe regering. */
export const VERKIEZING_WAKKER = 6;
/** Zelfde lange-termijngroei als in groeifase: de trend schuift daar langzaam naartoe. */
const LANGE_TERMIJN = 1.5;

export function slaapt(state: WorldState, id: CountryId): boolean {
  return !!state.landen[id]?.slaapt;
}

/** Alle land-id's die in een order voorkomen (als waarde), plus eigenaars van genoemde provincies. */
function genoemdeLanden(state: WorldState, order: unknown, uit: Set<CountryId>): void {
  const bezoek = (v: unknown) => {
    if (typeof v === "string") {
      if (state.landen[v]) uit.add(v);
      else if (state.regios[v]) uit.add(state.regios[v]!.land);
    } else if (Array.isArray(v)) v.forEach(bezoek);
    else if (v && typeof v === "object") Object.values(v).forEach(bezoek);
  };
  bezoek(order);
}

/** Maakt landen wakker die deze maand in beeld komen. Geeft de gewekte id's terug. */
export function wekBetrokkenen(tx: Tx, orders: Partial<Record<CountryId, unknown[]>>): CountryId[] {
  const s = tx.state;
  const betrokken = new Set<CountryId>();
  for (const [van, lijst] of Object.entries(orders)) {
    if (!lijst?.length || slaapt(s, van)) continue;
    for (const o of lijst) genoemdeLanden(s, o, betrokken);
    betrokken.delete(van);
  }
  for (const w of s.oorlogen) for (const id of [...w.aanvallers, ...w.verdedigers]) betrokken.add(id);
  if (s.speler) betrokken.add(s.speler);
  // Slapende landen met verkiezingen deze maand worden kort wakker.
  const verkiezing = new Set<CountryId>();
  for (const c of Object.values(s.landen)) if (c.slaapt && c.verkiezing === s.beurt && !betrokken.has(c.id)) verkiezing.add(c.id);
  const gewekt: CountryId[] = [];
  for (const id of [...betrokken, ...verkiezing].sort()) {
    const c = s.landen[id];
    if (!c?.slaper) continue;
    c.wakkerTot = Math.max(c.wakkerTot ?? 0, s.beurt + (verkiezing.has(id) ? VERKIEZING_WAKKER : WAKKER_MAANDEN));
    if (!c.slaapt) continue;
    c.slaapt = false;
    // Een verkiezing die tijdens de slaap had moeten vallen, schuift naar de eerstvolgende termijn.
    if (c.verkiezing !== null && c.verkiezing < s.beurt) {
      const p = Math.max(1, c.verkiezingsperiode);
      c.verkiezing += Math.ceil((s.beurt + 1 - c.verkiezing) / p) * p;
    }
    gewekt.push(id);
    if (s.speler && id !== s.speler) tx.event(s.speler, verkiezing.has(id) ? `Verkiezingen in ${c.naam}: het land komt een half jaar in beeld.` : `${c.naam} komt in beeld en reageert vanaf nu volledig op wat er gebeurt.`);
  }
  return gewekt;
}

/** Een slapend land groeit alleen met zijn trend (via het grootboek, zodat alles blijft kloppen). */
export function rustfase(tx: Tx, id: CountryId): void {
  const c = tx.land(id);
  const voor = SECTORS.reduce((a, s) => a + c.bbp[s], 0);
  for (const s of SECTORS) {
    const d = (c.bbp[s] * c.trend[s]) / 100 / 12;
    if (Math.abs(d) > 1e-9) tx.add(id, `bbp.${s}`, d, "Trendgroei (land buiten beeld)", "economie");
    // Ook buiten beeld zakt hoge groei langzaam naar het lange-termijngemiddelde.
    const conv = (LANGE_TERMIJN - c.trend[s]) / 240;
    if (Math.abs(conv) > 1e-9) tx.add(id, `trend.${s}`, conv, "Inhaalgroei vlakt af (land buiten beeld)", "economie");
  }
  // Schuld en kas groeien mee met de economie: de verhoudingen blijven gelijk, het land wordt niet
  // gezonder of zieker door alleen maar te slapen.
  const na = SECTORS.reduce((a, s) => a + c.bbp[s], 0);
  const f = voor > 0 ? na / voor - 1 : 0;
  if (f !== 0) {
    tx.add(id, "schuld", c.metrics.schuld * f, "Schuld groeit mee met de economie (land buiten beeld)", "economie");
    tx.add(id, "kas", c.metrics.kas * f, "Kas groeit mee met de economie (land buiten beeld)", "economie");
  }
}

/** Landen zonder contact, oorlog of speler vallen weer in slaap. */
export function slaapfase(state: WorldState): void {
  for (const c of Object.values(state.landen)) {
    if (!c.slaper || c.slaapt || c.id === state.speler) continue;
    if ((c.wakkerTot ?? 0) > state.beurt) continue;
    if (state.oorlogen.some((w) => w.aanvallers.includes(c.id) || w.verdedigers.includes(c.id))) continue;
    if (state.situaties.some((x) => x.land === c.id)) continue;
    c.slaapt = true;
  }
}
