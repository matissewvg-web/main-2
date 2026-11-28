// Auto-oplossing: als een bevel niet kan, zoekt de engine de dichtstbijzijnde variant die wel kan.
// Volgorde: (1) alleen politiek kapitaal te kort → uitstellen; (2) een getal (bedrag, tarief,
// divisies ...) zo ver schuiven als nu kan; (3) een voorwaarde eerst regelen (embargo opheffen,
// geld lenen); (4) het alternatief dat de engine zelf al noemde.

import { bbpTotaal } from "../core/ledger.js";
import type { CountryId, WorldState } from "../core/types.js";
import { TAX_LIMITS, SPEND_LIMIT_DEFENSIE, SPEND_LIMIT_OTHER } from "../policy.js";
import { LAWS } from "../core/types.js";
import { embargoTussen } from "../industry/industry.js";
import { COMMANDO_ORDERS, parseCommando } from "./commando.js";
import { validate, type Order } from "./orders.js";

export interface Oplossing {
  /** Vervangt het oorspronkelijke bevel (voorwaarden eerst). Leeg bij uitstellen. */
  orders: Order[];
  uitleg: string;
  /** Kan alleen niet door te weinig politiek kapitaal: volgende maand opnieuw proberen. */
  uitstellen: boolean;
}

const nl = (x: number, d = 1) => x.toFixed(d).replace(".", ",");

/** Kan dit bevel als politiek kapitaal geen rol speelt? */
function zonderPK(state: WorldState, id: CountryId, o: Order): boolean {
  return validate(state, id, o, -1e9).ok;
}

/** Zoekt de verste waarde tussen 'van' (huidig) en 'naar' (gevraagd) die wel kan. */
function zoek(test: (v: number) => boolean, van: number, naar: number, stappen = 24): number | null {
  // Eerst grof aftasten (ook kleine stappen, voor gehele getallen), dan verfijnen.
  const delen = [1e-6, 1e-4, 0.001, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1];
  let goedF = -1;
  for (const f of delen) if (test(van + (naar - van) * f)) goedF = f;
  if (goedF < 0) return null;
  let goed = van + (naar - van) * goedF;
  if (goedF === 1) return naar;
  let slecht = van + (naar - van) * (delen[delen.indexOf(goedF) + 1] ?? 1);
  for (let i = 0; i < stappen; i++) {
    const m = (goed + slecht) / 2;
    if (test(m)) goed = m;
    else slecht = m;
  }
  return goed;
}

export function losOp(state: WorldState, id: CountryId, o: Order, uitgegevenPK = 0): Oplossing | null {
  const chk = validate(state, id, o, uitgegevenPK);
  if (chk.ok) return null;
  const c = state.landen[id];
  if (!c) return null;
  const kan = (x: Order) => validate(state, id, x, uitgegevenPK).ok;

  // 1. Alleen politiek kapitaal te kort: dan is wachten de eerlijke oplossing (tenzij een kleinere stap ook helpt, zie 2).
  const alleenPK = zonderPK(state, id, o);

  // 2. Getallen schuiven.
  const rond = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
  if (o.type === "belasting") {
    const max = TAX_LIMITS[o.soort];
    const doel = Math.max(0, Math.min(max, o.tarief));
    const nu = c.belasting[o.soort];
    const v = zoek((t) => kan({ ...o, tarief: rond(t, 3) }), nu, doel);
    if (v !== null && Math.abs(rond(v, 3) - nu) > 1e-9) return { orders: [{ ...o, tarief: rond(v, 3) }], uitleg: `Zo ver als nu kan: ${o.soort} naar ${nl(rond(v, 3) * 100)}% in plaats van ${nl(o.tarief * 100)}%.${alleenPK ? " De rest kan volgende maand." : ""}`, uitstellen: false };
  }
  if (o.type === "uitgave") {
    const max = o.post === "defensie" ? SPEND_LIMIT_DEFENSIE : SPEND_LIMIT_OTHER;
    const doel = Math.max(0, Math.min(max, o.pctBbp));
    const nu = c.uitgave[o.post];
    const v = zoek((t) => kan({ ...o, pctBbp: rond(t, 4) }), nu, doel);
    if (v !== null && Math.abs(rond(v, 4) - nu) > 1e-9) return { orders: [{ ...o, pctBbp: rond(v, 4) }], uitleg: `Zo ver als nu kan: ${o.post} naar ${nl(rond(v, 4) * 100, 2)}% van het bbp in plaats van ${nl(o.pctBbp * 100, 2)}%.${alleenPK ? " De rest kan volgende maand." : ""}`, uitstellen: false };
  }
  for (const veld of ["bedrag", "divisies", "aantal"] as const) {
    if (!(veld in o)) continue;
    const gevraagd = (o as Record<string, unknown>)[veld] as number;
    if (!(gevraagd > 0)) continue;
    const geheel = veld !== "bedrag";
    const v = zoek((t) => kan({ ...o, [veld]: geheel ? Math.floor(t) : rond(t, 1) } as Order), 0, gevraagd);
    const w = v === null ? null : geheel ? Math.floor(v) : rond(v, 1);
    if (w !== null && w > 0 && w < gevraagd) return { orders: [{ ...o, [veld]: w } as Order], uitleg: `Wat nu kan: ${nl(w, geheel ? 0 : 1)} in plaats van ${nl(gevraagd, geheel ? 0 : 1)}.`, uitstellen: false };
  }

  // 3. Voorwaarden eerst regelen.
  if (o.type === "voorstel") {
    const handel = o.clausules.some((k) => k.soort === "handelsverdrag");
    if (handel && embargoTussen(state, id, o.aan)) {
      const eigen = state.embargos.some((e) => e.van === id && e.tegen === o.aan);
      const voor: Order[] = eigen ? [{ type: "embargo", doel: o.aan, aan: false }] : [];
      const clausules = eigen ? o.clausules : [...o.clausules, { soort: "embargo_opheffen" as const }];
      const nieuw: Order = { ...o, clausules };
      return { orders: [...voor, nieuw], uitleg: eigen ? "Eerst je eigen embargo opheffen, dan het handelsverdrag voorstellen." : "Vraag in hetzelfde voorstel dat zij hun embargo opheffen.", uitstellen: false };
    }
    const geld = o.clausules.find((k) => k.soort === "geld");
    if (geld && geld.soort === "geld" && geld.bedrag > c.metrics.kas) {
      const tekort = Math.ceil((geld.bedrag - c.metrics.kas) * 1.1);
      const leen: Order = { type: "obligaties", bedrag: tekort };
      if (kan(leen)) return { orders: [leen, o], uitleg: `Eerst ${tekort} mld lenen (obligaties), dan het voorstel met geld. Het voorstel zelf gaat pas door als de lening binnen is.`, uitstellen: false };
    }
  }
  if (chk.redenen.some((r) => /kas/i.test(r)) && !("bedrag" in o)) {
    // Bouwen, projecten, inlichtingen: tekort op de kas lenen.
    const kost = Number(/(\d+(?:[.,]\d+)?) mld/.exec(chk.redenen.join(" "))?.[1]?.replace(",", ".") ?? NaN);
    const tekort = Number.isFinite(kost) ? Math.ceil(Math.max(5, kost * 1.1)) : Math.ceil(bbpTotaal(c) * 0.01);
    const leen: Order = { type: "obligaties", bedrag: tekort };
    if (kan(leen)) return { orders: [leen, o], uitleg: `Te weinig op de kas: eerst ${tekort} mld lenen.`, uitstellen: false };
  }

  // 4. Het alternatief dat de engine zelf noemde, als het een bevel is.
  if (chk.alternatief) {
    const w = chk.alternatief.trim().split(/\s+/);
    const cmd = (w[0] ?? "").toLowerCase();
    if (COMMANDO_ORDERS.includes(cmd)) {
      const p = parseCommando(state, id, cmd, w.slice(1));
      if (typeof p !== "string" && kan(p)) return { orders: [p], uitleg: `In plaats daarvan: ${chk.alternatief}.`, uitstellen: false };
    }
  }

  if (alleenPK) {
    const duur = chk.kostPK > c.metrics.politiekKapitaal;
    return {
      orders: [],
      uitleg: duur
        ? `Dit bevel kost ${nl(chk.kostPK)} politiek kapitaal, meer dan je in totaal hebt (${nl(c.metrics.politiekKapitaal)}). Het wacht in de lijst tot je genoeg hebt gespaard; een kleinere stap kan sneller.`
        : `Alleen het politiek kapitaal is deze maand op (${chk.redenen[0] ?? ""}). Het bevel schuift door naar volgende maand en gaat dan automatisch in de wachtrij.`,
      uitstellen: true,
    };
  }
  return null;
}

// ── Stappenplannen: meerdere oplossingen om uit te kiezen ─────────────────

export interface Stap {
  /** Maanden vanaf nu (0 = deze maand). */
  over: number;
  order: Order;
  /** Omschrijving en kost van deze stap zelf (bij gespreide plannen: vanaf de vorige stap). */
  label?: string;
  kost?: number;
}

export interface Stappenplan {
  id: string;
  titel: string;
  uitleg: string;
  stappen: Stap[];
  /** Indices in de wachtrij die geschrapt worden om ruimte te maken. */
  schrap?: number[];
}

/** Hoeveel politiek kapitaal er per maand bijkomt (zelfde formule als de politieke fase). */
export function pkPerMaand(state: WorldState, id: CountryId): number {
  const c = state.landen[id]!;
  const factor = c.regering === "democratie" ? 1 : c.regering === "hybride" ? 1.2 : 1.4;
  return (0.4 + c.metrics.legitimiteit / 100) * factor;
}

const kostVan = (state: WorldState, id: CountryId, o: Order) => validate(state, id, o, -1e9).kostPK;

/** Alle zinvolle manieren om een bevel dat nu niet kan toch (deels) te doen. */
export function stappenplannen(state: WorldState, id: CountryId, o: Order, wachtrij: Order[] = []): Stappenplan[] {
  const c = state.landen[id];
  if (!c) return [];
  let uitgegeven = 0;
  for (const x of wachtrij) { const v = validate(state, id, x, uitgegeven); if (v.ok) uitgegeven += v.kostPK; }
  const chk = validate(state, id, o, uitgegeven);
  if (chk.ok) return [];
  const plannen: Stappenplan[] = [];
  const aanwas = Math.max(0.3, pkPerMaand(state, id));
  const vrij = c.metrics.politiekKapitaal - uitgegeven;
  const alleenPK = zonderPK(state, id, o);
  const kost = kostVan(state, id, o);

  // A. Zo ver als het nu kan (getal schuiven, voorwaarde eerst, of het alternatief).
  const nu = losOp(state, id, o, uitgegeven);
  if (nu && !nu.uitstellen && nu.orders.length) {
    plannen.push({ id: "nu", titel: nu.orders.length > 1 ? "Eerst de voorwaarde, dan het bevel" : "Nu zo ver als het kan", uitleg: nu.uitleg, stappen: nu.orders.map((order) => ({ over: 0, order })) });
  }

  // B. Stappenplan over meerdere maanden: belasting, uitgave of wet in kleinere stappen.
  if (alleenPK && (o.type === "belasting" || o.type === "uitgave")) {
    const huidig = o.type === "belasting" ? c.belasting[o.soort] : c.uitgave[o.post];
    const doel = o.type === "belasting" ? o.tarief : o.pctBbp;
    // Aantal stappen: zo dat elke stap ongeveer past in wat je hebt of in een paar maanden spaart, hoogstens 6.
    const n = Math.max(2, Math.min(6, Math.ceil(kost / Math.max(1, Math.max(vrij, aanwas * 3)))));
    const stap = (doel - huidig) / n;
    const perStap = kost / n;
    const tussen = Math.max(1, Math.ceil(perStap / aanwas));
    const start = perStap <= vrij ? 0 : Math.ceil((perStap - vrij) / aanwas);
    const stappen: Stap[] = [];
    for (let i = 1; i <= n; i++) {
      const waarde = Math.round((huidig + stap * i) * 1e4) / 1e4;
      const vorige = Math.round((huidig + stap * (i - 1)) * 1e4) / 1e4;
      const label = o.type === "belasting" ? `${o.soort}: ${nl(vorige * 100)}% → ${nl(waarde * 100)}%` : `${o.post}: ${nl(vorige * 100, 2)}% → ${nl(waarde * 100, 2)}% van het bbp`;
      stappen.push({ over: start + (i - 1) * tussen, order: o.type === "belasting" ? { ...o, tarief: waarde } : { ...o, pctBbp: waarde }, label, kost: perStap });
    }
    plannen.push({
      id: "gespreid",
      titel: `Stappenplan in ${n} stappen (${stappen.at(-1)!.over + 1} maanden)`,
      uitleg: `Elke stap kost ongeveer ${nl(perStap)} politiek kapitaal; je krijgt er zo'n ${nl(aanwas)} per maand bij. Het parlement stemt per stap; lukt een stap niet, dan schuift hij een maand op.`,
      stappen,
    });
  }
  if (alleenPK && o.type === "wet") {
    const niveaus = LAWS[o.wet] as readonly string[];
    const van = niveaus.indexOf(c.wetten[o.wet]);
    const naar = niveaus.indexOf(o.niveau);
    if (Math.abs(naar - van) >= 2) {
      const richting = Math.sign(naar - van);
      const stappen: Stap[] = [];
      let over = 0;
      for (let i = van + richting; i !== naar + richting; i += richting) {
        const order: Order = { type: "wet", wet: o.wet, niveau: niveaus[i]! };
        stappen.push({ over, order, label: `${o.wet}: ${niveaus[i - richting]} → ${niveaus[i]}`.replace(/_/g, " "), kost: kost / Math.abs(naar - van) });
        over += Math.max(2, Math.ceil(kost / Math.abs(naar - van) / aanwas));
      }
      plannen.push({ id: "gespreid", titel: `Stap voor stap, één niveau per keer (${stappen.length} stappen)`, uitleg: "Een grote wetswijziging in kleinere stappen kost per keer minder politiek kapitaal en geeft facties tijd om te wennen.", stappen });
    }
  }

  // C. Ruimte maken in de wachtrij: andere bevelen van deze maand schrappen.
  if (alleenPK && wachtrij.length && kost <= c.metrics.politiekKapitaal) {
    const schrap: number[] = [];
    let ruimte = vrij;
    const kosten = wachtrij.map((x, i) => [i, kostVan(state, id, x)] as const).sort((a, b) => b[1] - a[1]);
    for (const [i, k] of kosten) {
      if (ruimte >= kost) break;
      schrap.push(i);
      ruimte += k;
    }
    if (ruimte >= kost) plannen.push({ id: "ruimte", titel: `Ruimte maken: ${schrap.length} ander${schrap.length === 1 ? "" : "e"} bevel${schrap.length === 1 ? "" : "en"} schrappen`, uitleg: `Dit bevel krijgt voorrang deze maand. Geschrapt: ${schrap.map((i) => validate(state, id, wachtrij[i]!).omschrijving).join(", ")}.`, stappen: [{ over: 0, order: o }], schrap });
  }

  // D. Wachten tot er genoeg politiek kapitaal is.
  if (alleenPK) {
    const maanden = Math.max(1, Math.ceil((kost - vrij) / aanwas));
    plannen.push({ id: "wachten", titel: `Wachten en in één keer doen (over ± ${maanden} maand${maanden === 1 ? "" : "en"})`, uitleg: `Je spaart ${nl(kost)} politiek kapitaal; bij ${nl(aanwas)} per maand duurt dat ongeveer ${maanden} maand${maanden === 1 ? "" : "en"}. Het bevel staat gepland en gaat vanzelf in de wachtrij.`, stappen: [{ over: maanden, order: o }] });
  }
  return plannen;
}
