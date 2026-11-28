// Oorlog zonder dobbelsteen. Een aanval op een regio is een krachtverhouding:
// divisies (begrensd door de frontbreedte) × uitrusting × organisatie × aanvoer × ervaring,
// tegen een verdediger met terrein- en vestingbonus. Boven 1 schuift het front op, eronder niet.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import { SECTORS, type CountryId, type FrontOrder, type Region, type RegionId, type Terrain, type WorldState } from "../core/types.js";
import { MAN_PER_DIVISIE, UITRUSTING_PER_DIVISIE, vulling } from "./army.js";
import { vijanden } from "../industry/industry.js";
import { landingsfactor } from "./navy.js";

export const BREEDTE: Record<Terrain, number> = { vlak: 36, woestijn: 30, bos: 24, berg: 18, stad: 21 };
export const VERDEDIGING: Record<Terrain, number> = { vlak: 1, woestijn: 1.1, bos: 1.3, berg: 1.6, stad: 1.5 };
export const INGEGRAVEN = 1.2;
export const FORT_BONUS = 0.25;
export const LANDINGSBREEDTE = 12; // zoveel divisies kunnen tegelijk aan land

/** Aanvoer in een regio voor een land: infrastructuur en afstand tot de hoofdstad over eigen gebied. */
export function aanvoer(state: WorldState, regio: RegionId, id: CountryId): number {
  const r = state.regios[regio];
  if (!r) return 0;
  const hoofdstad = Object.values(state.regios).find((x) => x.land === id && x.hoofdstad && x.kern === id);
  let hops = 4;
  if (hoofdstad) {
    const gezien = new Map<string, number>([[hoofdstad.id, 0]]);
    const rij = [hoofdstad.id];
    while (rij.length) {
      const cur = rij.shift()!;
      const d = gezien.get(cur)!;
      if (cur === regio) break;
      for (const b of state.regios[cur]!.buren) {
        const br = state.regios[b];
        if (!br || gezien.has(b)) continue;
        if (br.land !== id && b !== regio) continue;
        gezien.set(b, d + 1);
        rij.push(b);
      }
    }
    hops = gezien.get(regio) ?? 4;
  }
  const olie = state.landen[id]?.tekorten.olie ?? 0;
  const basis = Math.max(0.25, Math.min(1, r.infra / 4 + 0.25 - 0.1 * hops));
  return basis * (1 - 0.5 * olie);
}

export function effectief(n: number, breedte: number): number {
  return Math.min(n, breedte) + 0.1 * Math.max(0, n - breedte);
}

export function frontRegios(state: WorldState, id: CountryId): Region[] {
  return Object.values(state.regios).filter((r) => r.land === id && [...r.buren, ...r.zee].some((b) => {
    const br = state.regios[b];
    return br && vijanden(state, id, br.land);
  }));
}

export interface Gevecht {
  aanvaller: CountryId;
  verdediger: CountryId;
  van: RegionId;
  naar: RegionId;
  aanvalDivisies: number;
  verdedigDivisies: number;
  aanvalKracht: number;
  verdedigKracht: number;
  verhouding: number;
  voortgangPerMaand: number;
  delenAanval: { naam: string; waarde: number }[];
  delenVerdediging: { naam: string; waarde: number }[];
}

/** Hoeveel divisies een land in een frontregio heeft om te verdedigen. */
export function verdedigers(state: WorldState, id: CountryId, orders: FrontOrder[]): number {
  const c = state.landen[id]!;
  const inAanval = orders.filter((o) => o.land === id).reduce((s, o) => s + o.divisies, 0);
  const vrij = Math.max(0, c.leger.divisies - inAanval);
  const fronten = frontRegios(state, id).length;
  return fronten > 0 ? vrij / fronten : vrij;
}

export function berekenGevecht(state: WorldState, o: FrontOrder, orders: FrontOrder[] = state.frontorders): Gevecht | null {
  const van = state.regios[o.van];
  const naar = state.regios[o.naar];
  if (!van || !naar || van.land !== o.land) return null;
  const overZee = !van.buren.includes(o.naar);
  if (overZee && !van.zee.includes(o.naar)) return null;
  const A = state.landen[o.land]!;
  const verdediger = naar.land;
  const D = state.landen[verdediger];
  if (!D || !vijanden(state, o.land, verdediger)) return null;
  const nD = verdedigers(state, verdediger, orders);
  const breedte = overZee ? Math.min(LANDINGSBREEDTE, BREEDTE[naar.terrein]) : BREEDTE[naar.terrein];
  const supA = aanvoer(state, o.van, o.land);
  const supD = aanvoer(state, o.naar, verdediger);
  const delenAanval = [
    { naam: `Divisies (${o.divisies.toFixed(0)}, frontbreedte ${breedte})`, waarde: effectief(o.divisies, breedte) },
    { naam: "Uitrusting", waarde: Math.min(1, vulling(A)) },
    { naam: "Organisatie", waarde: A.leger.organisatie / 100 },
    { naam: "Aanvoer", waarde: supA },
    { naam: "Ervaring", waarde: 1 + A.leger.ervaring },
    ...(overZee ? [(() => { const l = landingsfactor(state, o.land, o.van, o.naar); return { naam: `Landing vanaf zee (zeeoverwicht ${l.overwicht >= 10 ? "volledig" : l.overwicht.toFixed(1).replace(".", ",")})`, waarde: Math.max(0.01, l.factor) }; })()] : []),
  ];
  const delenVerdediging = [
    { naam: `Divisies (${nD.toFixed(1)}, frontbreedte ${breedte})`, waarde: effectief(nD, breedte) },
    { naam: "Uitrusting", waarde: Math.min(1, vulling(D)) },
    { naam: "Organisatie", waarde: D.leger.organisatie / 100 },
    { naam: "Aanvoer", waarde: supD },
    { naam: "Ervaring", waarde: 1 + D.leger.ervaring },
    { naam: `Terrein (${naar.terrein})`, waarde: VERDEDIGING[naar.terrein] },
    { naam: "Ingegraven", waarde: INGEGRAVEN },
    { naam: `Vestingwerken (${naar.fort})`, waarde: 1 + FORT_BONUS * naar.fort },
  ];
  const aanvalKracht = delenAanval.reduce((p, d) => p * d.waarde, 1);
  const verdedigKracht = delenVerdediging.reduce((p, d) => p * d.waarde, 1);
  const verhouding = aanvalKracht / Math.max(0.01, verdedigKracht);
  return {
    aanvaller: o.land, verdediger, van: o.van, naar: o.naar, aanvalDivisies: o.divisies, verdedigDivisies: nD,
    aanvalKracht, verdedigKracht, verhouding, voortgangPerMaand: Math.max(-30, Math.min(50, (verhouding - 1) * 35)),
    delenAanval, delenVerdediging,
  };
}

/** Verplaatst een regio naar een nieuwe eigenaar, met de economie die erbij hoort. */
export function draagOver(tx: Tx, regio: RegionId, nieuw: CountryId, oorzaak: string): void {
  const s = tx.state;
  const r = s.regios[regio]!;
  const oud = r.land;
  const factor = (land: CountryId) => (land === r.kern ? 1 : 0.5);
  const verlies = r.waarde * factor(oud);
  const winst = r.waarde * factor(nieuw);
  const O = s.landen[oud];
  const N = s.landen[nieuw];
  if (O && verlies > 0) {
    const tot = bbpTotaal(O);
    for (const sec of SECTORS) tx.add(oud, `bbp.${sec}`, -Math.min(O.bbp[sec], (verlies * O.bbp[sec]) / tot), `${r.naam} verloren`, "oorlog");
  }
  if (N && winst > 0) {
    const tot = bbpTotaal(N);
    for (const sec of SECTORS) tx.add(nieuw, `bbp.${sec}`, (winst * N.bbp[sec]) / tot, `${r.naam} ${nieuw === r.kern ? "bevrijd" : "bezet"}`, "oorlog");
  }
  r.land = nieuw;
  r.voortgang = {};
  r.verzet = nieuw === r.kern ? 0 : 30;
  s.frontorders = s.frontorders.filter((o) => !(o.naar === regio) && !(o.van === regio && o.land !== nieuw));
  tx.event(nieuw, `${oorzaak}: ${r.naam} is nu in handen van ${N?.naam ?? nieuw}.`);
  if (O) tx.event(oud, `${oorzaak}: ${r.naam} verloren aan ${N?.naam ?? nieuw}.`);
}

/** Verlies aan uitrusting en mensen; mensen eerst uit de reserve, daarna krimpt het leger. */
function verlies(tx: Tx, id: CountryId, divisies: number, fractie: number, oorzaak: string): number {
  const c = tx.land(id);
  const eenheden = divisies * UITRUSTING_PER_DIVISIE * Math.min(1, vulling(c)) * fractie;
  tx.add(id, "leger.uitrusting", -eenheden, oorzaak, "oorlog");
  const mensen = divisies * MAN_PER_DIVISIE * fractie;
  const uitReserve = Math.min(c.leger.mankracht, mensen);
  tx.add(id, "leger.mankracht", -uitReserve, `${oorzaak} (aangevuld uit de reserve)`, "oorlog");
  if (mensen > uitReserve) tx.add(id, "leger.divisies", -(mensen - uitReserve) / MAN_PER_DIVISIE, `${oorzaak} (reserve op)`, "oorlog");
  c.verliezen += mensen;
  return mensen;
}

export function oorlogsfase(tx: Tx): void {
  const s = tx.state;
  // Ongeldige orders vallen weg (regio verloren, geen oorlog meer).
  s.frontorders = s.frontorders.filter((o) => berekenGevecht(s, o) !== null);
  const gevechten = s.frontorders.map((o) => berekenGevecht(s, o)!).filter(Boolean);
  const mensenVerloren: Record<string, number> = {};
  const inzet: Record<string, number> = {};
  for (const g of gevechten) {
    const r = s.regios[g.naar]!;
    const oud = r.voortgang[g.aanvaller] ?? 0;
    const nieuw = Math.max(0, oud + g.voortgangPerMaand);
    r.voortgang[g.aanvaller] = nieuw;
    const la = 0.03 * Math.min(2, 1 / Math.max(0.5, g.verhouding));
    const ld = 0.03 * Math.min(2, Math.max(0.5, g.verhouding));
    mensenVerloren[g.aanvaller] = (mensenVerloren[g.aanvaller] ?? 0) + verlies(tx, g.aanvaller, g.aanvalDivisies, la, `Verliezen bij de aanval op ${r.naam}`);
    mensenVerloren[g.verdediger] = (mensenVerloren[g.verdediger] ?? 0) + verlies(tx, g.verdediger, g.verdedigDivisies, ld, `Verliezen bij de verdediging van ${r.naam}`);
    inzet[g.aanvaller] = (inzet[g.aanvaller] ?? 0) + g.aanvalDivisies;
    inzet[g.verdediger] = (inzet[g.verdediger] ?? 0) + g.verdedigDivisies;
    if (nieuw >= 100) draagOver(tx, g.naar, g.aanvaller, "Doorbraak");
  }
  for (const [id, n] of Object.entries(inzet)) {
    const c = tx.land(id);
    const deel = c.leger.divisies > 0 ? Math.min(1, n / c.leger.divisies) : 0;
    tx.add(id, "leger.organisatie", -12 * deel, "Gevechten aan het front", "oorlog");
    tx.add(id, "leger.ervaring", 0.01 * deel, "Gevechtservaring", "oorlog");
  }
  for (const [id, mensen] of Object.entries(mensenVerloren)) {
    const bev = Object.values(s.regios).filter((r) => r.kern === id).reduce((a, r) => a + r.bevolking, 0) || 1;
    tx.add(id, "oorlogssteun", -Math.min(5, (mensen / bev) * 0.8), "Verliezen aan het front", "oorlog");
  }
  for (const w of s.oorlogen) for (const id of [...w.aanvallers, ...w.verdedigers]) tx.add(id, "oorlogssteun", -0.3, "Oorlogsmoeheid", "oorlog");

  // Verzet dooft langzaam uit; capitulatie als de hoofdstad en de helft van het land weg zijn.
  for (const r of Object.values(s.regios)) if (r.verzet > 0 && r.land !== r.kern) r.verzet = Math.max(5, r.verzet - 0.5);
  for (const w of [...s.oorlogen]) {
    for (const kant of [w.aanvallers, w.verdedigers]) {
      for (const id of [...kant]) {
        if (gecapituleerd(s, id)) {
          kant.splice(kant.indexOf(id), 1);
          s.frontorders = s.frontorders.filter((o) => o.land !== id);
          tx.event(id, `${s.landen[id]!.naam} capituleert: de hoofdstad is gevallen en het grootste deel van het land is bezet.`);
          tx.add(id, "stabiliteit", -20, "Capitulatie", "oorlog");
          tx.add(id, "legitimiteit", -25, "Capitulatie", "oorlog");
        }
      }
    }
  }
  s.oorlogen = s.oorlogen.filter((w) => {
    const klaar = w.aanvallers.length === 0 || w.verdedigers.length === 0;
    if (klaar) for (const id of [...w.aanvallers, ...w.verdedigers]) tx.event(id, "De oorlog is voorbij.");
    return !klaar;
  });
}

export function gecapituleerd(state: WorldState, id: CountryId): boolean {
  const kern = Object.values(state.regios).filter((r) => r.kern === id);
  const hoofdstad = kern.find((r) => r.hoofdstad);
  if (!hoofdstad || hoofdstad.land === id) return false;
  const gehouden = kern.filter((r) => r.land === id).reduce((a, r) => a + r.gewicht, 0);
  return gehouden < 0.5;
}
