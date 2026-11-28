// Startscenario januari 2026. Cijfers zijn afgeronde schattingen op basis van publieke
// bronnen (IMF, OESO, SIPRI, kredietbeoordelaars) rond eind 2025, geen officiële cijfers.
// Belastingtarieven zijn kopcijfers; per land ijkt belastingbasis de start op het echte tekort.

import { bbpTotaal } from "../engine/core/ledger.js";
import {
  FACTIONS,
  SECTORS,
  type Country,
  type FactionId,
  type GovType,
  type Laws,
  type Rating,
  type Sector,
  type SpendKind,
  type TaxKind,
  type WorldState,
} from "../engine/core/types.js";
import { berekenBegroting, inningsgraad } from "../engine/economy/budget.js";
import { RATING_MID, ruweKredietscore, SPREAD } from "../engine/economy/credit.js";
import { TAX_BASE } from "../engine/policy.js";
import { markt } from "../engine/industry/industry.js";
import { taylor } from "../engine/economy/monetair.js";
import { kabinetFacties, startKabinet } from "../engine/politics/kabinet.js";
import { startParlement } from "../engine/politics/parlement.js";
import { MAN_PER_DIVISIE, mankrachtMax, UITRUSTING_PER_DIVISIE } from "../engine/military/army.js";
import { bouwProvincies } from "./provincies.js";
import { EXTRA } from "./wereldrest2026.js";
import { LEGERS, MILITAIRE_FABRIEKEN, OPENHEID, PERSONAS, startEmbargos, startOorlogen, startRelatie, startVerdragen, STEUN_UITRUSTING, VERKIEZINGEN } from "./wereld2026.js";

interface Rij {
  id: string;
  naam: string;
  niveau: 1 | 2 | 3;
  regering: GovType;
  munt: "eigen" | "euro";
  bbp: number; // mld USD
  sectoren: [number, number, number, number]; // landbouw, industrie, diensten, grondstoffen
  groei: number; // trendgroei %/jaar
  schuld: number; // % bbp
  tekort: number; // % bbp, na buitenlandse steun
  uitgaven: number; // totale overheidsuitgaven incl. rente, % bbp
  defensie: number; // % bbp
  inflatie: number;
  basisrente: number; // reële rente
  schuldrente: number; // gemiddelde rente op de bestaande schuld
  rating: Rating;
  belasting: [number, number, number, number]; // inkomen, vennootschap, btw, invoer
  stabiliteit: number;
  legitimiteit: number;
  oorlogssteun: number;
  wetten: Laws;
  steun?: number; // mld per maand
  slaper?: boolean;
  facties?: Partial<Record<FactionId, [number, number]>>; // [invloed, tevredenheid]
}

const vrede = (pers: Laws["pers"], dienstplicht: Laws["dienstplicht"], handel: Laws["handel"], economie: Laws["economie"] = "vrede"): Laws => ({ economie, pers, dienstplicht, handel , centralebank: "onafhankelijk" });

const RIJEN: Rij[] = [
  { id: "VS", naam: "Verenigde Staten", niveau: 1, regering: "democratie", munt: "eigen", bbp: 30300, sectoren: [0.01, 0.17, 0.79, 0.03], groei: 2.0, schuld: 122, tekort: 6.5, uitgaven: 37, defensie: 3.4, inflatie: 2.8, basisrente: 1.5, schuldrente: 3.4, rating: "AA", belasting: [0.3, 0.21, 0.07, 0.17], stabiliteit: 50, legitimiteit: 60, oorlogssteun: 40, wetten: vrede("vrij", "vrijwillig", "beschermd"), facties: { nationalisten: [18, 55], minderheden: [15, 40] } },
  { id: "CN", naam: "China", niveau: 1, regering: "autocratie", munt: "eigen", bbp: 19500, sectoren: [0.07, 0.36, 0.55, 0.02], groei: 4.5, schuld: 96, tekort: 7, uitgaven: 33, defensie: 1.7, inflatie: 0.2, basisrente: 0.8, schuldrente: 2.8, rating: "A", belasting: [0.18, 0.25, 0.13, 0.07], stabiliteit: 65, legitimiteit: 60, oorlogssteun: 50, wetten: vrede("staatsmedia", "beperkt", "beschermd") },
  { id: "RU", naam: "Rusland", niveau: 1, regering: "autocratie", munt: "eigen", bbp: 2150, sectoren: [0.04, 0.22, 0.56, 0.18], groei: 1.0, schuld: 20, tekort: 2.5, uitgaven: 38, defensie: 6.5, inflatie: 8.5, basisrente: 4, schuldrente: 8, rating: "B", belasting: [0.22, 0.25, 0.22, 0.07], stabiliteit: 55, legitimiteit: 50, oorlogssteun: 55, wetten: vrede("staatsmedia", "algemeen", "beschermd", "oorlogseconomie"), facties: { minderheden: [8, 40] } },
  { id: "DE", naam: "Duitsland", niveau: 1, regering: "democratie", munt: "euro", bbp: 4750, sectoren: [0.01, 0.27, 0.71, 0.01], groei: 0.8, schuld: 63, tekort: 2.5, uitgaven: 49, defensie: 2.4, inflatie: 2.2, basisrente: 0.5, schuldrente: 1.6, rating: "AAA", belasting: [0.4, 0.3, 0.19, 0.04], stabiliteit: 60, legitimiteit: 65, oorlogssteun: 30, wetten: vrede("vrij", "vrijwillig", "vrijhandel"), facties: { nationalisten: [15, 35] } },
  { id: "FR", naam: "Frankrijk", niveau: 1, regering: "democratie", munt: "euro", bbp: 3350, sectoren: [0.02, 0.18, 0.79, 0.01], groei: 0.8, schuld: 116, tekort: 5.4, uitgaven: 57, defensie: 2.1, inflatie: 1.0, basisrente: 1.6, schuldrente: 2.0, rating: "A", belasting: [0.45, 0.25, 0.2, 0.04], stabiliteit: 40, legitimiteit: 45, oorlogssteun: 35, wetten: vrede("vrij", "vrijwillig", "vrijhandel"), facties: { werknemers: [25, 38], nationalisten: [20, 40] } },
  { id: "VK", naam: "Verenigd Koninkrijk", niveau: 1, regering: "democratie", munt: "eigen", bbp: 3850, sectoren: [0.01, 0.17, 0.8, 0.02], groei: 1.2, schuld: 101, tekort: 4.5, uitgaven: 45, defensie: 2.4, inflatie: 3.4, basisrente: 1.0, schuldrente: 3.6, rating: "AA", belasting: [0.33, 0.25, 0.2, 0.04], stabiliteit: 50, legitimiteit: 55, oorlogssteun: 40, wetten: vrede("vrij", "vrijwillig", "vrijhandel") },
  { id: "JP", naam: "Japan", niveau: 1, regering: "democratie", munt: "eigen", bbp: 4200, sectoren: [0.01, 0.28, 0.7, 0.01], groei: 0.7, schuld: 235, tekort: 3, uitgaven: 42, defensie: 1.4, inflatie: 3.0, basisrente: -1.5, schuldrente: 0.8, rating: "A", belasting: [0.32, 0.3, 0.1, 0.04], stabiliteit: 65, legitimiteit: 60, oorlogssteun: 25, wetten: vrede("vrij", "vrijwillig", "vrijhandel") },
  { id: "IN", naam: "India", niveau: 1, regering: "democratie", munt: "eigen", bbp: 4200, sectoren: [0.16, 0.25, 0.56, 0.03], groei: 6.3, schuld: 82, tekort: 7.5, uitgaven: 28, defensie: 2.3, inflatie: 3.0, basisrente: 2.5, schuldrente: 7.2, rating: "BBB", belasting: [0.15, 0.25, 0.18, 0.12], stabiliteit: 55, legitimiteit: 60, oorlogssteun: 50, wetten: vrede("beperkt", "vrijwillig", "beschermd"), facties: { religieuzen: [16, 60], minderheden: [14, 35] } },
  { id: "TR", naam: "Turkije", niveau: 2, regering: "hybride", munt: "eigen", bbp: 1450, sectoren: [0.06, 0.28, 0.63, 0.03], groei: 3.2, schuld: 25, tekort: 3.5, uitgaven: 33, defensie: 1.5, inflatie: 33, basisrente: -2, schuldrente: 15, rating: "BB", belasting: [0.25, 0.25, 0.2, 0.06], stabiliteit: 45, legitimiteit: 45, oorlogssteun: 45, wetten: vrede("beperkt", "algemeen", "vrijhandel"), facties: { minderheden: [12, 30] } },
  { id: "PL", naam: "Polen", niveau: 2, regering: "democratie", munt: "eigen", bbp: 980, sectoren: [0.03, 0.29, 0.66, 0.02], groei: 3.2, schuld: 58, tekort: 6.5, uitgaven: 47, defensie: 4.5, inflatie: 3.5, basisrente: 1.0, schuldrente: 4.5, rating: "A", belasting: [0.33, 0.19, 0.23, 0.04], stabiliteit: 55, legitimiteit: 60, oorlogssteun: 55, wetten: vrede("vrij", "vrijwillig", "vrijhandel") },
  { id: "NL", naam: "Nederland", niveau: 3, regering: "democratie", munt: "euro", bbp: 1250, sectoren: [0.02, 0.17, 0.78, 0.03], groei: 1.2, schuld: 44, tekort: 2.0, uitgaven: 44, defensie: 2.0, inflatie: 3.0, basisrente: -0.2, schuldrente: 1.8, rating: "AAA", belasting: [0.4, 0.258, 0.21, 0.04], stabiliteit: 55, legitimiteit: 60, oorlogssteun: 30, wetten: vrede("vrij", "vrijwillig", "vrijhandel") },
  { id: "BE", naam: "België", niveau: 3, regering: "democratie", munt: "euro", bbp: 680, sectoren: [0.01, 0.19, 0.79, 0.01], groei: 1.0, schuld: 105, tekort: 4.5, uitgaven: 54, defensie: 1.3, inflatie: 3.0, basisrente: 0, schuldrente: 2.0, rating: "AA", belasting: [0.45, 0.25, 0.21, 0.04], stabiliteit: 50, legitimiteit: 55, oorlogssteun: 25, wetten: vrede("vrij", "vrijwillig", "vrijhandel"), facties: { minderheden: [18, 45] } },
  { id: "IR", naam: "Iran", niveau: 2, regering: "autocratie", munt: "eigen", bbp: 400, sectoren: [0.1, 0.2, 0.45, 0.25], groei: 0.5, schuld: 35, tekort: 4, uitgaven: 25, defensie: 2.5, inflatie: 40, basisrente: -15, schuldrente: 18, rating: "CCC", belasting: [0.12, 0.25, 0.1, 0.15], stabiliteit: 30, legitimiteit: 30, oorlogssteun: 40, wetten: vrede("staatsmedia", "algemeen", "autarkie"), facties: { religieuzen: [25, 60], werknemers: [15, 30] } },
  { id: "UA", naam: "Oekraïne", niveau: 2, regering: "democratie", munt: "eigen", bbp: 200, sectoren: [0.08, 0.2, 0.67, 0.05], groei: 2.0, schuld: 95, tekort: 3, uitgaven: 70, defensie: 26, inflatie: 12, basisrente: -6, schuldrente: 6, rating: "CCC", belasting: [0.25, 0.18, 0.2, 0.05], stabiliteit: 45, legitimiteit: 60, oorlogssteun: 70, steun: 3.5, wetten: vrede("beperkt", "algemeen", "vrijhandel", "totale_oorlog"), facties: { leger: [25, 60], nationalisten: [20, 70] } },
  ...EXTRA.map((e): Rij => ({
    id: e.id, naam: e.naam, niveau: e.bbp >= 400 ? 2 : 3, regering: e.regering, munt: e.munt, bbp: e.bbp, sectoren: e.sectoren, groei: e.groei,
    schuld: e.schuld, tekort: e.tekort, uitgaven: e.uitgaven, defensie: e.defensie, inflatie: e.inflatie, basisrente: e.basisrente,
    schuldrente: e.schuldrente, rating: e.rating, belasting: e.belasting, stabiliteit: e.stabiliteit, legitimiteit: e.legitimiteit,
    oorlogssteun: e.oorlogssteun, wetten: vrede(e.pers, e.dienstplicht, e.handel), ...(e.slaper ? { slaper: true } : {}),
  })),
];

const FACTIE_SJABLOON: Record<GovType, Record<FactionId, [number, number]>> = {
  democratie: { leger: [10, 50], bedrijfsleven: [22, 55], werknemers: [25, 50], boeren: [6, 50], religieuzen: [8, 50], nationalisten: [14, 45], minderheden: [15, 50] },
  hybride: { leger: [18, 50], bedrijfsleven: [18, 50], werknemers: [18, 45], boeren: [8, 50], religieuzen: [14, 55], nationalisten: [16, 55], minderheden: [8, 40] },
  autocratie: { leger: [28, 60], bedrijfsleven: [15, 50], werknemers: [15, 45], boeren: [8, 50], religieuzen: [10, 50], nationalisten: [18, 60], minderheden: [6, 40] },
};

/** Verdeling van de primaire uitgaven (zonder rente en defensie). */
const UITGAVE_VERDELING: Record<Exclude<SpendKind, "defensie">, number> = {
  sociaal: 0.45,
  ambtenaren: 0.22,
  onderwijs: 0.13,
  infrastructuur: 0.08,
  subsidies: 0.12,
};

function maakLand(r: Rij): Country {
  const sectorTotaal = r.sectoren.reduce((a, b) => a + b, 0);
  const bbp = {} as Record<Sector, number>;
  const trend = {} as Record<Sector, number>;
  SECTORS.forEach((s, i) => {
    bbp[s] = (r.bbp * r.sectoren[i]!) / sectorTotaal;
    trend[s] = r.groei;
  });
  const belasting: Record<TaxKind, number> = { inkomen: r.belasting[0], vennootschap: r.belasting[1], btw: r.belasting[2], invoer: r.belasting[3] };
  const rentePct = (r.schuld * r.schuldrente) / 100;
  const primair = r.uitgaven - rentePct - r.defensie;
  const uitgave = { defensie: r.defensie / 100 } as Record<SpendKind, number>;
  for (const [k, w] of Object.entries(UITGAVE_VERDELING) as [Exclude<SpendKind, "defensie">, number][]) uitgave[k] = (primair * w) / 100;

  const facties = {} as Country["facties"];
  for (const f of FACTIONS) {
    const [inv, tev] = r.facties?.[f] ?? FACTIE_SJABLOON[r.regering][f];
    facties[f] = { invloed: inv, tevredenheid: tev };
  }
  const c: Country = {
    id: r.id,
    naam: r.naam,
    regering: r.regering,
    munt: r.munt,
    niveau: r.niveau,
    metrics: {
      kas: (r.bbp * 0.03),
      schuld: (r.bbp * r.schuld) / 100,
      inflatie: r.inflatie,
      stabiliteit: r.stabiliteit,
      oorlogssteun: r.oorlogssteun,
      legitimiteit: r.legitimiteit,
      politiekKapitaal: 10,
      schuldrente: r.schuldrente,
      kredietscore: RATING_MID[r.rating],
      reputatie: REPUTATIE[r.id] ?? 60,
      vloot: VLOOT[r.id] ?? 0,
      werkloosheid: WERKLOOS[r.id] ?? 5,
      groei: r.groei,
      beleidsrente: 0, // wordt hieronder gezet volgens de regel van de centrale bank
      wisselkoers: 100,
      vergrijzing: 0,
    },
    bbp,
    trend,
    belasting,
    uitgave,
    wetten: { ...r.wetten },
    facties,
    vast: { basisrente: r.basisrente, kredietbonus: 0, belastingbasis: 1, steunPerMaand: r.steun ?? 0, steunUitrusting: STEUN_UITRUSTING[r.id] ?? 0, vergrijzingTempo: VERGRIJZING[r.id] ?? 0.5 },
    basis: {
      belasting: { ...belasting },
      uitgave: { ...uitgave },
      wetten: { ...r.wetten },
      tevredenheid: Object.fromEntries(FACTIONS.map((f) => [f, facties[f].tevredenheid])) as Record<FactionId, number>,
      stabiliteit: r.stabiliteit,
      legitimiteit: r.legitimiteit,
      inflatie: r.inflatie,
      tekort: r.tekort,
      spread: SPREAD[r.rating],
      reputatie: REPUTATIE[r.id] ?? 60,
      oorlogssteun: r.oorlogssteun,
      oorlog: r.id === "RU" || r.id === "UA",
      tekorten: { staal: 0, olie: 0, chips: 0 },
      werkloosheid: WERKLOOS[r.id] ?? 5,
      groei: r.groei,
      kabinetFacties: {} as Record<FactionId, number>,
    },
    wanbetaling: false,
    leger: { divisies: 0, uitrusting: 0, mankracht: 0, organisatie: 0, ervaring: 0, efficientie: 0.8 },
    relaties: {},
    basisAngst: {},
    openheid: OPENHEID[r.id] ?? 0.5,
    verkiezing: VERKIEZINGEN[r.id]?.[0] ?? null,
    verkiezingsperiode: VERKIEZINGEN[r.id]?.[1] ?? 48,
    tekorten: { staal: 0, olie: 0, chips: 0 },
    wachttijd: {},
    verliezen: 0,
    vlootverdeling: {},
    kabinet: {} as Country["kabinet"],
    parlement: [],
    renteGestuurd: false,
    energieFactor: 1,
    persona: PERSONAS[r.id] ?? null,
    geheugen: [],
    ...(r.slaper ? { slaper: true, slaapt: true } : {}),
  };

  if (POLITIEKE_CB.includes(r.id)) {
    c.wetten.centralebank = "politiek";
    c.basis.wetten.centralebank = "politiek";
  }
  c.parlement = startParlement(c);
  const coalitie = c.parlement.filter((p) => p.inRegering).sort((a, b) => b.zetels - a.zetels).map((p) => p.factie);
  c.kabinet = startKabinet(c, coalitie);
  c.basis.kabinetFacties = kabinetFacties(c);

  // IJking 1: belastingbasis zodat inkomsten = uitgaven - tekort - steun.
  const y = bbpTotaal(c);
  const nodig = ((r.uitgaven - r.tekort) / 100) * y - (r.steun ?? 0) * 12;
  let bruto = 0;
  for (const t of Object.keys(TAX_BASE) as TaxKind[]) bruto += y * TAX_BASE[t] * belasting[t] * inningsgraad(c);
  c.vast.belastingbasis = nodig / bruto;
  // Bijstellen tot het tekort exact klopt (vaste posten tellen bij ministaten zwaar mee).
  for (let i = 0; i < 6; i++) {
    const t1 = berekenBegroting(c).tekortPct;
    if (Math.abs(t1 - r.tekort) < 1e-9) break;
    const bb = c.vast.belastingbasis;
    c.vast.belastingbasis = bb * 1.01;
    const t2 = berekenBegroting(c).tekortPct;
    const helling = (t2 - t1) / (bb * 0.01);
    c.vast.belastingbasis = helling !== 0 ? bb + (r.tekort - t1) / helling : bb;
  }

  // IJking 2: kredietbonus zodat de start-rating klopt.
  c.vast.kredietbonus = RATING_MID[r.rating] - ruweKredietscore(c, r.tekort, false).score;
  return c;
}

/** Vlootsterkte bij de start (abstract: een vliegdekschipgroep is ongeveer 25 punten). */
const VLOOT: Record<string, number> = { VS: 300, CN: 250, RU: 90, VK: 70, FR: 60, JP: 80, IN: 60, DE: 25, TR: 40, IR: 20, NL: 12, BE: 3, PL: 8, UA: 2, ...Object.fromEntries(EXTRA.map((e) => [e.id, e.vloot])) };

/** Werkloosheid eind 2025 (afgeronde schattingen, nationale definities kunnen afwijken). */
const WERKLOOS: Record<string, number> = { VS: 4.3, CN: 5.2, RU: 2.3, DE: 3.6, FR: 7.5, VK: 4.8, JP: 2.5, IN: 7.5, TR: 8.5, PL: 3.0, NL: 3.9, BE: 6.0, IR: 9.0, UA: 11, ...Object.fromEntries(EXTRA.map((e) => [e.id, e.werkloos])) };
/** Extra pensioen- en zorgkosten door vergrijzing, % bbp per tien jaar (ruwe schatting). */
const VERGRIJZING: Record<string, number> = { VS: 0.4, CN: 0.9, RU: 0.5, DE: 0.8, FR: 0.5, VK: 0.4, JP: 1.0, IN: 0.2, TR: 0.4, PL: 0.8, NL: 0.6, BE: 0.6, IR: 0.3, UA: 0.5, ...Object.fromEntries(EXTRA.map((e) => [e.id, e.vergrijzing])) };
/** Landen waar de regering de centrale bank in de praktijk stuurt. */
const POLITIEKE_CB = ["CN", "RU", "IR", "TR", "BY"];

const REPUTATIE: Record<string, number> = { VS: 55, CN: 45, RU: 25, DE: 70, FR: 65, VK: 65, JP: 70, IN: 60, TR: 45, PL: 65, NL: 70, BE: 70, IR: 20, UA: 65, ...Object.fromEntries(EXTRA.map((e) => [e.id, e.reputatie])) };

/** Verdeelt een geheel aantal over regio's naar gewicht (grootste rest). */
function verdeel(totaal: number, gewichten: number[]): number[] {
  const som = gewichten.reduce((a, b) => a + b, 0) || 1;
  const ruw = gewichten.map((g) => (totaal * g) / som);
  const uit = ruw.map(Math.floor);
  let rest = totaal - uit.reduce((a, b) => a + b, 0);
  const volgorde = ruw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of volgorde) if (rest-- > 0) uit[i]! += 1;
  return uit;
}

export function scenario2026(speler: string | null = null): WorldState {
  const landen: WorldState["landen"] = {};
  for (const r of RIJEN) landen[r.id] = maakLand(r);

  // Wie je speelt, slaapt nooit.
  if (speler && landen[speler]) landen[speler]!.slaapt = false;
  const regios: WorldState["regios"] = bouwProvincies();

  for (const c of Object.values(landen)) {
    const eigen = Object.values(regios).filter((x) => x.kern === c.id && x.land === c.id);
    const w = eigen.map((x) => x.gewicht);
    const civ = verdeel(Math.round(c.bbp.industrie / 50), w);
    const mil = verdeel(MILITAIRE_FABRIEKEN[c.id] ?? 0, w);
    eigen.forEach((x, i) => {
      x.civiel = civ[i]!;
      x.militair = mil[i]!;
      x.bouwslots = Math.ceil((x.civiel + x.militair) * 1.2) + 1 + Math.min(4, Math.round(x.bevolking / 4));
      x.waarde = x.gewicht * bbpTotaal(c);
    });
    const [div, vul, erv, org] = LEGERS[c.id] ?? [10, 0.8, 0, 70];
    c.leger.divisies = div;
    c.leger.uitrusting = div * UITRUSTING_PER_DIVISIE * vul;
    c.leger.ervaring = erv;
    c.leger.organisatie = org;
    for (const x of Object.keys(landen)) {
      if (x === c.id) continue;
      const r = startRelatie(c.id, x);
      // Schaalbaar: tussen slapers alleen bijzondere relaties opslaan; de rest is standaard (50/10).
      const standaard = r.vertrouwen === 50 && r.angst === 10;
      if (standaard && (c.slaper || landen[x]!.slaper)) continue;
      c.relaties[x] = r;
      c.basisAngst[x] = r.angst;
    }
  }
  for (const c of Object.values(landen)) c.metrics.beleidsrente = 0;
  const state: WorldState = {
    beurt: 0, jaar: 2026, maand: 1, landen, wachtrij: [], modifiers: [], regios,
    oorlogen: startOorlogen(), frontorders: [], frontplannen: [], verdragen: startVerdragen(), embargos: startEmbargos(),
    projecten: [], situaties: [], inlichtingen: {}, teller: 0, gesprekken: {}, berichten: [], nationaleProjecten: [], geschiedenis: [], einde: null, speler,
  };
  for (const c of Object.values(landen)) c.leger.mankracht = Math.max(0, mankrachtMax(state, c.id) - c.leger.divisies * MAN_PER_DIVISIE);
  for (const c of Object.values(landen)) c.metrics.beleidsrente = taylor(state, c);
  const m = markt(state);
  for (const c of Object.values(landen)) {
    c.tekorten = { ...m.tekort[c.id]! };
    c.basis.tekorten = { ...m.tekort[c.id]! };
  }
  return state;
}

export const SCENARIO_RATINGS: Record<string, Rating> = Object.fromEntries(RIJEN.map((r) => [r.id, r.rating]));
