// Diplomatie. Een ander land zegt ja als de deal voor hém genoeg waard is. Die waarde is een
// som van delen die de speler vooraf allemaal ziet. Mooi praten (later, via de AI) kan de
// waarde hoogstens een beetje schuiven, nooit omdraaien.

import { buurlanden } from "../core/index.js";
import { bbpTotaal, relatie, type Tx } from "../core/ledger.js";
import type { CountryId, Region, RegionId, Treaty, TreatyType, WorldState } from "../core/types.js";
import { embargoTussen, vijanden } from "../industry/industry.js";
import { inOorlog, kracht } from "../military/army.js";
import { draagOver } from "../military/war.js";
import { ministerEffect } from "../politics/kabinet.js";

export const RESTWERELD_BBP = 40000;
export const MAX_GEHEUGEN = 40;
/** Hoeveel een gesprek een deal hoogstens kan verschuiven (in punten), hoe goed je ook praat. */
export const MAX_OVERTUIGING = 3;

/** Een land onthoudt wat een ander deed. Het geheugen verdwijnt niet na een paar beurten. */
export function onthoud(tx: Tx, wie: CountryId, over: CountryId, tekst: string, gewicht: number): void {
  const c = tx.state.landen[wie];
  if (!c || wie === over) return;
  c.geheugen.push({ beurt: tx.state.beurt, over, tekst, gewicht });
  if (c.geheugen.length > MAX_GEHEUGEN) {
    // Kleine dingen vergeten we eerst, grote dingen blijven.
    const i = c.geheugen.reduce((best, h, j, arr) => (Math.abs(h.gewicht) < Math.abs(arr[best]!.gewicht) ? j : best), 0);
    c.geheugen.splice(i, 1);
  }
}

export function handelsaandeel(state: WorldState, a: CountryId, b: CountryId): number {
  const A = state.landen[a]!;
  let totaal = RESTWERELD_BBP;
  for (const c of Object.values(state.landen)) if (c.id !== a) totaal += bbpTotaal(c);
  return (A.openheid * bbpTotaal(state.landen[b]!)) / totaal;
}

export function heeftVerdrag(state: WorldState, a: CountryId, b: CountryId, type: TreatyType): Treaty | undefined {
  return state.verdragen.find((t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a && type !== "garantie")));
}

export type Clausule =
  | { soort: "handelsverdrag" }
  | { soort: "nonagressie" }
  | { soort: "alliantie" }
  | { soort: "garantie_van_mij" } // ik bescherm hen
  | { soort: "garantie_voor_mij" } // zij beschermen mij
  | { soort: "geld"; bedrag: number } // ik betaal
  | { soort: "embargo_opheffen" } // zij heffen hun embargo tegen mij op
  | { soort: "vrede"; regios: RegionId[]; herstel: number }; // regio's die ik houd/krijg, herstelbetaling aan mij

export interface Dealwaarde {
  delen: { naam: string; waarde: number }[];
  waarde: number;
  drempel: number;
  akkoord: boolean;
  redenen: string[]; // waarom het voorstel ongeldig is
}

const maandBbp = (state: WorldState, id: CountryId) => bbpTotaal(state.landen[id]!) / 12;

/** Hoe land T (doel) een voorstel van land P waardeert. */
export function dealwaarde(state: WorldState, P: CountryId, T: CountryId, clausules: Clausule[]): Dealwaarde {
  const p = state.landen[P]!;
  const t = state.landen[T]!;
  const rel = t.relaties[P] ?? { vertrouwen: 50, angst: 10 };
  const delen: { naam: string; waarde: number }[] = [];
  const redenen: string[] = [];
  delen.push({ naam: `Vertrouwen in ${p.naam} (${rel.vertrouwen.toFixed(0)})`, waarde: rel.vertrouwen / 5 - 10 });
  delen.push({ naam: `Reputatie van ${p.naam} (${p.metrics.reputatie.toFixed(0)})`, waarde: (p.metrics.reputatie - 50) / 10 });
  const gesprek = state.gesprekken[`${P}>${T}`];
  if (gesprek && gesprek.beurt === state.beurt && gesprek.overtuiging !== 0) {
    delen.push({ naam: "Indruk uit het gesprek met de leider", waarde: Math.max(-1, Math.min(1, gesprek.overtuiging)) * MAX_OVERTUIGING });
  }
  const herinnering = t.geheugen.filter((h) => h.over === P).reduce((sum, h) => sum + h.gewicht, 0);
  if (herinnering !== 0) delen.push({ naam: `Wat ${t.naam} zich herinnert van ${p.naam}`, waarde: Math.max(-15, Math.min(15, herinnering * 0.5)) });
  const bz = ministerEffect(p, "buitenland");
  if (bz !== 0) delen.push({ naam: `Diplomaten van ${p.naam} (${bz > 0 ? "sterk" : "zwak"})`, waarde: bz });
  const krachtP = kracht(p);
  const krachtT = Math.max(1, kracht(t));
  for (const c of clausules) {
    switch (c.soort) {
      case "handelsverdrag": {
        if (heeftVerdrag(state, P, T, "handelsverdrag")) redenen.push("Er is al een handelsverdrag.");
        if (embargoTussen(state, P, T)) redenen.push("Eerst moet het embargo weg.");
        delen.push({ naam: "Handelsvoordeel", waarde: handelsaandeel(state, T, P) * 100 * 0.8 });
        if (t.regering !== p.regering) delen.push({ naam: "Ander regeringstype", waarde: -2 });
        break;
      }
      case "nonagressie":
        if (heeftVerdrag(state, P, T, "nonagressie")) redenen.push("Er is al een niet-aanvalsverdrag.");
        delen.push({ naam: `Angst voor ${p.naam} (${rel.angst.toFixed(0)})`, waarde: rel.angst * 0.3 });
        delen.push({ naam: "Bindt de eigen handen", waarde: -3 });
        break;
      case "alliantie": {
        if (heeftVerdrag(state, P, T, "alliantie")) redenen.push("Jullie zijn al bondgenoten.");
        let gedeeld = 0;
        let wie = "";
        for (const x of Object.keys(state.landen)) {
          if (x === P || x === T) continue;
          const v = Math.min(t.relaties[x]?.angst ?? 0, p.relaties[x]?.angst ?? 0);
          if (v > gedeeld) { gedeeld = v; wie = state.landen[x]!.naam; }
        }
        if (gedeeld > 0) delen.push({ naam: `Gedeelde dreiging (${wie})`, waarde: gedeeld * 0.4 });
        delen.push({ naam: "Militaire waarde van de partner", waarde: Math.min(15, (krachtP / krachtT) * 5) });
        if (inOorlog(state, P)) delen.push({ naam: `${p.naam} is in oorlog: wordt meegesleurd`, waarde: -30 });
        if (t.regering !== p.regering) delen.push({ naam: "Ander regeringstype", waarde: -8 });
        delen.push({ naam: "Verplichting om te helpen", waarde: -10 });
        break;
      }
      case "garantie_van_mij": {
        const dreiging = Math.max(0, ...Object.values(t.relaties).map((r) => r.angst));
        delen.push({ naam: "Bescherming tegen de grootste dreiging", waarde: 5 + dreiging * 0.2 });
        break;
      }
      case "garantie_voor_mij":
        delen.push({ naam: "Risico om in een oorlog te belanden", waarde: -15 });
        if (inOorlog(state, P)) delen.push({ naam: `${p.naam} is nu al in oorlog`, waarde: -40 });
        break;
      case "geld":
        if (!(c.bedrag > 0)) redenen.push("Bedrag moet positief zijn.");
        if (c.bedrag > p.metrics.kas) redenen.push(`Je hebt maar ${p.metrics.kas.toFixed(1)} mld op de kas.`);
        delen.push({ naam: `Betaling van ${c.bedrag.toFixed(1)} mld`, waarde: Math.min(40, (c.bedrag / maandBbp(state, T)) * 30) });
        break;
      case "embargo_opheffen": {
        const e = state.embargos.find((x) => x.van === T && x.tegen === P);
        if (!e) redenen.push(`${t.naam} heeft geen embargo tegen jou.`);
        delen.push({ naam: "Handel herstellen", waarde: handelsaandeel(state, T, P) * 100 * 0.5 });
        delen.push({ naam: "Gezichtsverlies", waarde: -5 });
        break;
      }
      case "vrede": {
        if (!vijanden(state, P, T)) {
          redenen.push("Jullie zijn niet in oorlog.");
          break;
        }
        delen.push({ naam: `Oorlogsmoeheid (oorlogssteun ${t.metrics.oorlogssteun.toFixed(0)})`, waarde: (60 - t.metrics.oorlogssteun) * 0.5 });
        delen.push({ naam: "Militaire verhouding", waarde: Math.max(-25, Math.min(25, ((krachtP - krachtT) / Math.max(krachtP, krachtT)) * 25)) });
        const bezetDoorP = Object.values(state.regios).filter((r) => r.kern === T && r.land === P).length;
        const bezetDoorT = Object.values(state.regios).filter((r) => r.kern === P && r.land === T).length;
        if (bezetDoorP) delen.push({ naam: `Eigen gebied bezet door ${p.naam} (${bezetDoorP})`, waarde: bezetDoorP * 5 });
        if (bezetDoorT) delen.push({ naam: `Gebied van ${p.naam} in eigen handen (${bezetDoorT})`, waarde: -bezetDoorT * 5 });
        for (const rid of c.regios) {
          const r = state.regios[rid];
          if (!r || (r.land !== T && r.land !== P) || (r.land === P && r.kern === P)) {
            redenen.push(`${rid} kan geen deel van de vrede zijn.`);
            continue;
          }
          const kern = r.kern === T;
          const alBezet = r.land === P;
          delen.push({ naam: `${r.naam} afstaan${alBezet ? " (al bezet)" : ""}`, waarde: kern ? (alBezet ? -8 : -18) : -5 });
        }
        if (c.herstel > 0) delen.push({ naam: `Herstelbetaling van ${c.herstel.toFixed(0)} mld`, waarde: -Math.min(40, (c.herstel / maandBbp(state, T)) * 30) });
        break;
      }
    }
  }
  const drempel = t.regering === "autocratie" ? 5 : t.regering === "hybride" ? 3 : 2;
  const waarde = delen.reduce((s, d) => s + d.waarde, 0);
  return { delen, waarde, drempel, akkoord: redenen.length === 0 && waarde >= drempel, redenen };
}

function nieuwVerdrag(tx: Tx, type: TreatyType, a: CountryId, b: CountryId): void {
  tx.state.verdragen.push({ id: tx.nieuwId("verdrag"), type, a, b, sinds: tx.state.beurt });
}

export function handelsimpuls(tx: Tx, a: CountryId, b: CountryId, factor: number, naam: string, maanden: number): void {
  const s = tx.state;
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const g = handelsaandeel(s, x, y) * 100 * factor;
    s.modifiers.push({ id: tx.nieuwId("handel"), land: x, naam, oorzaak: naam, groei: { industrie: g, diensten: g }, tot: { beurt: s.beurt + maanden } });
  }
}

/** Voert een geaccepteerde deal uit. */
export function voerDealUit(tx: Tx, P: CountryId, T: CountryId, clausules: Clausule[]): void {
  const s = tx.state;
  for (const c of clausules) {
    switch (c.soort) {
      case "handelsverdrag":
        nieuwVerdrag(tx, "handelsverdrag", P, T);
        handelsimpuls(tx, P, T, 0.04, `Handelsverdrag ${s.landen[P]!.naam}-${s.landen[T]!.naam}`, 24);
        break;
      case "nonagressie": nieuwVerdrag(tx, "nonagressie", P, T); break;
      case "alliantie": nieuwVerdrag(tx, "alliantie", P, T); break;
      case "garantie_van_mij": nieuwVerdrag(tx, "garantie", P, T); break;
      case "garantie_voor_mij": nieuwVerdrag(tx, "garantie", T, P); break;
      case "geld":
        tx.add(P, "kas", -c.bedrag, `Betaling aan ${s.landen[T]!.naam}`, "diplomatie");
        tx.add(T, "kas", c.bedrag, `Betaling van ${s.landen[P]!.naam}`, "diplomatie");
        break;
      case "embargo_opheffen":
        heffEmbargoOp(tx, T, P);
        break;
      case "vrede":
        sluitVrede(tx, P, T, c.regios, c.herstel);
        break;
    }
  }
  tx.add(T, `vertrouwen.${P}`, 5, "Afspraak gemaakt", "diplomatie");
  tx.add(P, `vertrouwen.${T}`, 5, "Afspraak gemaakt", "diplomatie");
  const wat = clausules.map((c) => c.soort.replace(/_/g, " ")).join(" + ");
  onthoud(tx, T, P, `Afspraak gemaakt: ${wat}`, 2);
  onthoud(tx, P, T, `Afspraak gemaakt: ${wat}`, 2);
}

export function heffEmbargoOp(tx: Tx, van: CountryId, tegen: CountryId): void {
  const s = tx.state;
  const e = s.embargos.find((x) => x.van === van && x.tegen === tegen);
  if (!e) return;
  s.embargos = s.embargos.filter((x) => x !== e);
  if (e.basis) handelsimpuls(tx, van, tegen, 0.15, `Handel met ${s.landen[tegen]!.naam} herstelt`, 12);
  else s.modifiers = s.modifiers.filter((m) => !m.id.startsWith(`embargo.${van}.${tegen}`) && !m.id.startsWith(`embargo.${tegen}.${van}`));
  tx.event(van, `Embargo tegen ${s.landen[tegen]!.naam} opgeheven.`);
  tx.event(tegen, `${s.landen[van]!.naam} heft het embargo op.`);
}

export function stelEmbargoIn(tx: Tx, van: CountryId, tegen: CountryId, oorzaak: string): void {
  const s = tx.state;
  if (s.embargos.some((x) => x.van === van && x.tegen === tegen)) return;
  s.embargos.push({ van, tegen, sinds: s.beurt, basis: false });
  for (const [x, y] of [[van, tegen], [tegen, van]] as const) {
    const g = -handelsaandeel(s, x, y) * 100 * 0.15;
    s.modifiers.push({ id: `embargo.${x}.${y}.${s.beurt}`, land: x, naam: `Embargo ${s.landen[van]!.naam} tegen ${s.landen[tegen]!.naam}`, oorzaak, groei: { industrie: g, diensten: g }, tot: { beurt: s.beurt + 12 } });
  }
  for (const h of s.verdragen.filter((t) => t.type === "handelsverdrag" && ((t.a === van && t.b === tegen) || (t.a === tegen && t.b === van)))) {
    s.verdragen = s.verdragen.filter((t) => t !== h);
  }
  tx.add(tegen, `vertrouwen.${van}`, -20, `Embargo van ${s.landen[van]!.naam}`, "diplomatie");
  onthoud(tx, tegen, van, "Stelde een embargo tegen ons in", -6);
  tx.event(van, `Embargo ingesteld tegen ${s.landen[tegen]!.naam}.`);
  tx.event(tegen, `${s.landen[van]!.naam} stelt een embargo in tegen ons.`);
}

/** Oorlogsverklaring met alle gevolgen: bondgenoten en garanten van het doel doen mee, de wereld reageert. */
export function verklaarOorlog(tx: Tx, A: CountryId, D: CountryId): void {
  const s = tx.state;
  const a = s.landen[A]!;
  const verdedigers = [D];
  for (const t of s.verdragen) {
    let x: CountryId | null = null;
    if (t.type === "alliantie" && (t.a === D || t.b === D)) x = t.a === D ? t.b : t.a;
    if (t.type === "garantie" && t.b === D) x = t.a;
    if (x && x !== A && !verdedigers.includes(x)) verdedigers.push(x);
  }
  const pact = heeftVerdrag(s, A, D, "nonagressie");
  if (pact) {
    s.verdragen = s.verdragen.filter((t) => t !== pact);
    tx.add(A, "reputatie", -20, `Niet-aanvalsverdrag met ${s.landen[D]!.naam} gebroken`, "diplomatie");
    for (const x of Object.keys(s.landen)) onthoud(tx, x, A, `Brak een niet-aanvalsverdrag met ${s.landen[D]!.naam}`, x === D ? -20 : -4);
  }
  // Bondgenoten van de aanvaller die met een verdediger verbonden zijn, verbreken die band.
  s.verdragen = s.verdragen.filter((t) => !(t.type === "alliantie" && ((t.a === A && verdedigers.includes(t.b)) || (t.b === A && verdedigers.includes(t.a)))));
  s.oorlogen.push({ id: tx.nieuwId("oorlog"), aanvallers: [A], verdedigers, start: s.beurt });
  tx.add(A, "reputatie", -15, `Oorlog verklaard aan ${s.landen[D]!.naam}`, "diplomatie");
  if (a.regering === "democratie") tx.add(A, "legitimiteit", -5, "Oorlog zonder aanval op het eigen land", "diplomatie");
  for (const x of Object.keys(s.landen)) {
    if (x === A) continue;
    const buur = Object.values(s.regios).some((r) => r.land === x && r.buren.some((b) => s.regios[b]?.land === A));
    tx.add(x, `vertrouwen.${A}`, x === D ? -50 : -15, `${a.naam} begon een oorlog`, "diplomatie");
    tx.add(x, `angst.${A}`, buur ? 20 : 10, `${a.naam} begon een oorlog`, "diplomatie");
    const X = s.landen[x]!;
    if (X.regering === "democratie" && relatie(X, A).vertrouwen < 25 && !verdedigers.includes(x)) stelEmbargoIn(tx, x, A, `Sancties tegen ${a.naam}`);
  }
  onthoud(tx, D, A, "Viel ons aan", -25);
  for (const v of verdedigers) if (v !== D) onthoud(tx, v, A, `Viel onze bondgenoot ${s.landen[D]!.naam} aan`, -10);
  for (const v of verdedigers) tx.event(v, v === D ? `${a.naam} verklaart ons de oorlog!` : `We komen ${s.landen[D]!.naam} te hulp tegen ${a.naam} (verdrag).`);
  tx.event(A, `Oorlog met ${verdedigers.map((v) => s.landen[v]!.naam).join(", ")}.`);
}

/** Vrede tussen P en T. Opgeëiste regio's gaan naar P; ander bezet gebied tussen hen gaat terug. */
export function sluitVrede(tx: Tx, P: CountryId, T: CountryId, regios: RegionId[], herstel: number): void {
  const s = tx.state;
  for (const r of Object.values(s.regios) as Region[]) {
    const tussen = (r.land === P && r.kern === T) || (r.land === T && r.kern === P);
    if (regios.includes(r.id)) {
      if (r.land !== P) draagOver(tx, r.id, P, "Vredesverdrag");
    } else if (tussen) draagOver(tx, r.id, r.kern, "Vredesverdrag");
  }
  if (herstel > 0) {
    tx.add(T, "kas", -herstel, `Herstelbetaling aan ${s.landen[P]!.naam}`, "diplomatie");
    tx.add(P, "kas", herstel, `Herstelbetaling van ${s.landen[T]!.naam}`, "diplomatie");
  }
  for (const w of s.oorlogen) {
    const pAanval = w.aanvallers.includes(P);
    const kantP = pAanval ? w.aanvallers : w.verdedigers;
    const kantT = pAanval ? w.verdedigers : w.aanvallers;
    if (!kantP.includes(P) || !kantT.includes(T)) continue;
    // Het kleinere land stapt uit de oorlog; als er dan één kant leeg is, is de oorlog voorbij.
    if (kantT.length === 1 || kantP.length > 1) kantT.splice(kantT.indexOf(T), 1);
    else kantP.splice(kantP.indexOf(P), 1);
  }
  s.oorlogen = s.oorlogen.filter((w) => w.aanvallers.length && w.verdedigers.length);
  s.frontorders = s.frontorders.filter((o) => !((o.land === P || o.land === T) && !vijanden(s, o.land, s.regios[o.naar]?.land ?? "")));
  tx.event(P, `Vrede met ${s.landen[T]!.naam}.`);
  tx.event(T, `Vrede met ${s.landen[P]!.naam}.`);
}

/** Relaties schuiven elke maand een klein beetje terug; angst volgt de dreiging van nu. */
export function relatiefase(tx: Tx, id: CountryId): void {
  const s = tx.state;
  const c = tx.land(id);
  // Alleen landen waar dit land een relatie mee heeft opgebouwd (schaalbaar met 200 landen).
  for (const ander of Object.keys(c.relaties).sort()) {
    if (ander === id || !s.landen[ander]) continue;
    const r = relatie(c, ander);
    const terug = (50 - r.vertrouwen) * 0.005;
    if (Math.abs(terug) > 1e-6) tx.add(id, `vertrouwen.${ander}`, terug, "Herinneringen vervagen langzaam", "diplomatie");
    let doel = c.basisAngst[ander] ?? 10;
    if (vijanden(s, id, ander)) doel = Math.max(doel, 85);
    else if (inOorlog(s, ander)) {
      const buur = buurlanden(s, id).has(ander);
      if (buur) doel = Math.min(100, doel + 20);
    }
    const d = (doel - r.angst) * 0.05;
    if (Math.abs(d) > 1e-6) tx.add(id, `angst.${ander}`, d, d > 0 ? `Dreiging van ${s.landen[ander]!.naam}` : "Dreiging neemt af", "diplomatie");
  }
  const rep = (c.basis.reputatie - c.metrics.reputatie) * 0.01;
  if (Math.abs(rep) > 1e-6) tx.add(id, "reputatie", rep, "Reputatie herstelt traag", "diplomatie");
}
