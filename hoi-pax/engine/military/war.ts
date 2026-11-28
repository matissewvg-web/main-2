// Oorlog zonder dobbelsteen. Een aanval op een regio is een krachtverhouding:
// divisies (begrensd door de frontbreedte) × uitrusting × organisatie × aanvoer × ervaring,
// tegen een verdediger met terrein- en vestingbonus. Boven 1 schuift het front op, eronder niet.

import { wisIndex } from "../core/index.js";
import { bbpTotaal, type Tx } from "../core/ledger.js";
import { SECTORS, type CountryId, type FrontOrder, type Frontplan, type Region, type RegionId, type Terrain, type WorldState } from "../core/types.js";
import { regiosVan } from "../core/index.js";
import { MAN_PER_DIVISIE, UITRUSTING_PER_DIVISIE, vulling } from "./army.js";
import { vijanden } from "../industry/industry.js";
import { landingsfactor } from "./navy.js";

/** Hoeveel divisies tegelijk kunnen vechten: groeit met de grootte van de provincie, terrein knijpt af. */
export const TERREIN_BREEDTE: Record<Terrain, number> = { vlak: 1, woestijn: 0.9, bos: 0.75, berg: 0.55, stad: 0.65 };
export function breedte(r: Region): number {
  return Math.round(Math.max(4, Math.min(40, Math.sqrt(Math.max(r.opp, 500)) / 12)) * TERREIN_BREEDTE[r.terrein]) || 4;
}
export const VERDEDIGING: Record<Terrain, number> = { vlak: 1, woestijn: 1.1, bos: 1.3, berg: 1.6, stad: 1.5 };
export const INGEGRAVEN = 1.2;
export const FORT_BONUS = 0.25;
export const LANDINGSBREEDTE = 12; // zoveel divisies kunnen tegelijk aan land

/** Aanvoer in een provincie voor een land: infrastructuur, afstand tot de hoofdstad, en of er een
 *  verbinding over eigen grondgebied is (afgesneden = slechte aanvoer). */
export function aanvoer(state: WorldState, regio: RegionId, id: CountryId): number {
  const r = state.regios[regio];
  if (!r) return 0;
  const hoofdstad = Object.values(state.regios).find((x) => x.land === id && x.hoofdstad && x.kern === id);
  let verbonden = false;
  if (hoofdstad) {
    const gezien = new Set<string>([hoofdstad.id]);
    const rij = [hoofdstad.id];
    while (rij.length && !verbonden) {
      const cur = rij.shift()!;
      if (cur === regio) { verbonden = true; break; }
      for (const b of state.regios[cur]!.buren) {
        const br = state.regios[b];
        if (!br || gezien.has(b) || (br.land !== id && b !== regio)) continue;
        gezien.add(b);
        rij.push(b);
      }
    }
  }
  const km = hoofdstad ? Math.sqrt(((r.lon - hoofdstad.lon) * Math.cos(((r.lat + hoofdstad.lat) / 2) * (Math.PI / 180))) ** 2 + (r.lat - hoofdstad.lat) ** 2) * 111 : 3000;
  const olie = state.landen[id]?.tekorten.olie ?? 0;
  const afstand = Math.min(0.5, (km / 500) * 0.06);
  const basis = Math.max(0.25, Math.min(1, r.infra / 4 + 0.25 - afstand - (verbonden ? 0 : 0.3)));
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

/** Hoeveel divisies een land in een frontprovincie heeft: 70% gespreid over het front,
 *  30% als reserve verdeeld over de provincies die nu worden aangevallen. */
export function verdedigers(state: WorldState, id: CountryId, orders: FrontOrder[], regio?: RegionId): number {
  const c = state.landen[id]!;
  const inAanval = orders.filter((o) => o.land === id).reduce((s, o) => s + o.divisies, 0);
  const vrij = Math.max(0, c.leger.divisies - inAanval);
  const fronten = frontRegios(state, id).length;
  if (fronten === 0) return vrij;
  const aangevallen = new Set(orders.filter((o) => state.regios[o.naar]?.land === id).map((o) => o.naar));
  const reserve = regio && aangevallen.has(regio) ? (0.3 * vrij) / aangevallen.size : 0;
  return (0.7 * vrij) / fronten + reserve;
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
  const nD = verdedigers(state, verdediger, orders, o.naar);
  const br = overZee ? Math.min(LANDINGSBREEDTE, breedte(naar)) : breedte(naar);
  const supA = aanvoer(state, o.van, o.land);
  const supD = aanvoer(state, o.naar, verdediger);
  const delenAanval = [
    { naam: `Divisies (${o.divisies.toFixed(0)}, frontbreedte ${br})`, waarde: effectief(o.divisies, br) },
    { naam: "Uitrusting", waarde: Math.min(1, vulling(A)) },
    { naam: "Organisatie", waarde: A.leger.organisatie / 100 },
    { naam: "Aanvoer", waarde: supA },
    { naam: "Ervaring", waarde: 1 + A.leger.ervaring },
    ...(overZee ? [(() => { const l = landingsfactor(state, o.land, o.van, o.naar); return { naam: `Landing vanaf zee (zeeoverwicht ${l.overwicht >= 10 ? "volledig" : l.overwicht.toFixed(1).replace(".", ",")})`, waarde: Math.max(0.01, l.factor) }; })()] : []),
  ];
  const delenVerdediging = [
    { naam: `Divisies (${nD.toFixed(1)}, frontbreedte ${br})`, waarde: effectief(nD, br) },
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
  wisIndex(s);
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

/** Afstand in km (equirectangulair). */
function km(a: Region, b: Region): number {
  const x = (a.lon - b.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.sqrt(x * x + (a.lat - b.lat) ** 2) * 111;
}

/** Hoeveel divisies een land nog vrij heeft naast losse aanvallen en andere plannen. */
export function vrijVoorPlan(state: WorldState, id: CountryId, behalve?: CountryId): number {
  const los = state.frontorders.filter((o) => o.land === id && !o.plan).reduce((s, o) => s + o.divisies, 0);
  const plannen = (state.frontplannen ?? []).filter((p) => p.land === id && p.tegen !== behalve).reduce((s, p) => s + p.divisies, 0);
  return Math.max(0, state.landen[id]!.leger.divisies - los - plannen);
}

export interface Planaanval { van: RegionId; naar: RegionId; divisies: number; verhouding: number }

/** Kiest de aanvallen van een frontplan: de zwakste punten van het front (beste verhouding),
 *  met voorrang voor wat dichter bij het speerpunt ligt. Deterministisch. */
export function planAanvallen(state: WorldState, p: Frontplan): Planaanval[] {
  const anderen = state.frontorders.filter((o) => !(o.land === p.land && o.plan));
  const doel = p.doel ? state.regios[p.doel] : undefined;
  const kandidaten = new Map<RegionId, { van: RegionId; score: number; verhouding: number }>();
  for (const r of [...regiosVan(state, p.land)].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const b of r.buren) {
      const br = state.regios[b];
      if (!br || br.land !== p.tegen) continue;
      const proef = { land: p.land, van: r.id, naar: b, divisies: Math.min(p.divisies, breedte(br)) };
      const g = berekenGevecht(state, proef, [...anderen, proef]);
      if (!g) continue;
      const score = g.verhouding - (doel ? km(br, doel) / 1500 : 0) + (br.land !== br.kern || br.kern === p.land ? 0.3 : 0);
      const oud = kandidaten.get(b);
      if (!oud || score > oud.score) kandidaten.set(b, { van: r.id, score, verhouding: g.verhouding });
    }
  }
  const lijst = [...kandidaten.entries()].sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]));
  if (!lijst.length || p.divisies < 1) return [];
  // Niet versnipperen: ongeveer één aanval per 12 divisies, hoogstens 6 tegelijk.
  const n = Math.max(1, Math.min(6, lijst.length, Math.floor(p.divisies / 12)));
  const gekozen = lijst.slice(0, n);
  const per = Math.floor(p.divisies / n);
  let rest = p.divisies - per * n;
  return gekozen.map(([naar, k]) => {
    const d = per + (rest-- > 0 ? 1 : 0);
    return { van: k.van, naar, divisies: d, verhouding: k.verhouding };
  });
}

/** Zet de frontplannen om in aanvallen voor deze maand. */
export function voerPlannenUit(state: WorldState): void {
  state.frontplannen = (state.frontplannen ?? []).filter((p) => state.landen[p.land] && vijanden(state, p.land, p.tegen));
  state.frontorders = state.frontorders.filter((o) => !o.plan);
  for (const p of [...state.frontplannen].sort((a, b) => (a.land + a.tegen).localeCompare(b.land + b.tegen))) {
    const max = vrijVoorPlan(state, p.land, p.tegen);
    const plan = { ...p, divisies: Math.min(p.divisies, max) };
    for (const a of planAanvallen(state, plan)) {
      if (a.divisies < 1) continue;
      state.frontorders = state.frontorders.filter((o) => !(o.land === p.land && o.naar === a.naar));
      state.frontorders.push({ land: p.land, van: a.van, naar: a.naar, divisies: a.divisies, plan: true });
    }
  }
}

export function oorlogsfase(tx: Tx): void {
  const s = tx.state;
  voerPlannenUit(s);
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
