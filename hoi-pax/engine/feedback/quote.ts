// Interactieve feedback zonder dobbelsteen. Omdat de engine deterministisch is, kan ze een
// bevel vooraf écht doorrekenen: dezelfde wereld met en zonder het bevel, 1, 3 en 12 maanden
// vooruit. Het verschil is het gevolg, en het grootboek zegt waar het vandaan komt.
// De andere landen spelen in die vooruitblik hun regels; in het echte spel kunnen ze anders
// reageren (AI-leiders), dus de voorspelling geldt voor jouw land, niet als garantie.

import { computerOrders } from "../ai/regels.js";
import { bbpTotaal, getStat } from "../core/ledger.js";
import { FACTIONS, type Country, type CountryId, type FactionId, type LedgerEntry, type StatKey, type WorldState } from "../core/types.js";
import { rating } from "../economy/credit.js";
import { validate, type Check, type Order } from "../orders/orders.js";
import { FACTION_LABEL } from "../politics/factions.js";
import { gevaren, ONRUST_DREMPEL, ONRUST_MIN_INVLOED } from "../politics/stability.js";
import { resolveTurn } from "../turn.js";

export interface Snapshot {
  bbp: number;
  kas: number;
  schuld: number;
  schuldPct: number;
  inflatie: number;
  stabiliteit: number;
  legitimiteit: number;
  politiekKapitaal: number;
  rating: string;
  facties: Record<FactionId, number>;
}

export function snapshot(c: Country): Snapshot {
  const y = bbpTotaal(c);
  return {
    bbp: y,
    kas: c.metrics.kas,
    schuld: c.metrics.schuld,
    schuldPct: (c.metrics.schuld / y) * 100,
    inflatie: c.metrics.inflatie,
    stabiliteit: c.metrics.stabiliteit,
    legitimiteit: c.metrics.legitimiteit,
    politiekKapitaal: c.metrics.politiekKapitaal,
    rating: rating(c),
    facties: Object.fromEntries(FACTIONS.map((f) => [f, c.facties[f].tevredenheid])) as Record<FactionId, number>,
  };
}

export interface Projection {
  met: Snapshot[]; // index 0 = na 1 maand, 1 = na 3, 2 = na 12
  zonder: Snapshot[];
  ledgerMet: LedgerEntry[];
  ledgerZonder: LedgerEntry[];
  eventsMet: string[];
  eventsZonder: string[];
}

export const HORIZON = [1, 3, 12] as const;

/** Rekent de wereld vooruit met en zonder de nieuwe orders. */
export function project(state: WorldState, id: CountryId, bestaand: Order[], nieuw: Order[], maanden = 12): Projection {
  const run = (orders: Order[]) => {
    // In de vooruitblik is het land waarvoor we rekenen de speler: zijn keuzekaarten blijven open.
    let s: WorldState = { ...state, speler: id };
    const snaps: Snapshot[] = [];
    const ledger: LedgerEntry[] = [];
    const events: string[] = [];
    for (let m = 1; m <= maanden; m++) {
      const comp = computerOrders(s, id);
      const r = resolveTurn(s, { ...comp, [id]: m === 1 ? orders : [] });
      s = r.state;
      for (const e of r.ledger) if (e.land === id) ledger.push(e);
      for (const e of r.events) if (e.land === id) events.push(`maand ${m}: ${e.tekst}`);
      if ((HORIZON as readonly number[]).includes(m)) snaps.push(snapshot(s.landen[id]!));
    }
    return { snaps, ledger, events };
  };
  const met = run([...bestaand, ...nieuw]);
  const zonder = run(bestaand);
  return { met: met.snaps, zonder: zonder.snaps, ledgerMet: met.ledger, ledgerZonder: zonder.ledger, eventsMet: met.events, eventsZonder: zonder.events };
}

export interface Oorzaak {
  oorzaak: string;
  verschil: number;
}

/** Welke oorzaken in het grootboek het verschil maken voor een getal (of groep getallen). */
export function oorzaakVerschil(p: Projection, keys: (k: StatKey) => boolean, top = 4): Oorzaak[] {
  const som = new Map<string, number>();
  for (const e of p.ledgerMet) if (keys(e.key)) som.set(e.oorzaak, (som.get(e.oorzaak) ?? 0) + e.delta);
  for (const e of p.ledgerZonder) if (keys(e.key)) som.set(e.oorzaak, (som.get(e.oorzaak) ?? 0) - e.delta);
  return [...som.entries()]
    .map(([oorzaak, verschil]) => ({ oorzaak, verschil }))
    .filter((x) => Math.abs(x.verschil) > 1e-6)
    .sort((a, b) => Math.abs(b.verschil) - Math.abs(a.verschil))
    .slice(0, top);
}

export interface Quote {
  check: Check;
  projectie?: Projection;
  waarschuwingen: string[];
  factiereacties: { factie: FactionId; verschil12: number; reden?: string }[];
}

/** Wat een bevel kost, of het kan, en wat het over een jaar heeft gedaan. */
export function quote(state: WorldState, id: CountryId, order: Order, bestaand: Order[] = []): Quote {
  // PK die al vastligt in eerder bevestigde orders van deze beurt.
  let gereserveerd = 0;
  for (const o of bestaand) gereserveerd += validate(state, id, o).kostPK;
  const check = validate(state, id, order, gereserveerd);
  if (!check.ok) return { check, waarschuwingen: [], factiereacties: [] };

  const p = project(state, id, bestaand, [order]);
  const met = p.met[2]!;
  const zonder = p.zonder[2]!;
  const w: string[] = [];

  if (met.rating !== zonder.rating) w.push(`Kredietrating over een jaar ${met.rating} in plaats van ${zonder.rating}.`);
  const c = state.landen[id]!;
  for (const f of FACTIONS) {
    if (c.facties[f].invloed < ONRUST_MIN_INVLOED) continue;
    const laagste = Math.min(...p.met.map((s) => s.facties[f]));
    const laagsteZonder = Math.min(...p.zonder.map((s) => s.facties[f]));
    if (laagste < ONRUST_DREMPEL && laagsteZonder >= ONRUST_DREMPEL) {
      w.push(`${FACTION_LABEL[f]} zakken onder ${ONRUST_DREMPEL}: dan volgt onrust (${laagste.toFixed(0)} op het laagst).`);
    } else if (laagste < ONRUST_DREMPEL + 7 && laagste < laagsteZonder - 1) {
      w.push(`${FACTION_LABEL[f]} komen dicht bij de onrustgrens van ${ONRUST_DREMPEL} (${laagste.toFixed(0)} op het laagst).`);
    }
  }
  if (met.inflatie > 50 && zonder.inflatie <= 50) w.push("Inflatie boven 50%: hyperinflatie die zichzelf versterkt zolang er een tekort is.");
  else if (met.inflatie > zonder.inflatie + 3) w.push(`Inflatie over een jaar ${met.inflatie.toFixed(1)}% in plaats van ${zonder.inflatie.toFixed(1)}%.`);
  if (met.stabiliteit < 30 && zonder.stabiliteit >= 30) w.push("Stabiliteit zakt onder 30.");
  for (const g of gevaren(state.landen[id]!)) w.push(g);
  if (p.eventsMet.some((e) => e.includes("spel is voorbij")) && !p.eventsZonder.some((e) => e.includes("spel is voorbij"))) w.unshift("Met dit bevel valt je regering binnen een jaar.");
  const nieuweEvents = p.eventsMet.filter((e) => !p.eventsZonder.includes(e) && !e.includes("Bevel:") && !e.includes("gaat in over"));
  for (const e of nieuweEvents.slice(0, 3)) w.push(`Gebeurt alleen met dit bevel: ${e}`);

  const factiereacties = FACTIONS.map((f) => {
    const verschil12 = met.facties[f] - zonder.facties[f];
    const top = oorzaakVerschil(p, (k) => k === `factie.${f}`, 1)[0];
    return { factie: f, verschil12, ...(top ? { reden: top.oorzaak } : {}) };
  })
    .filter((r) => Math.abs(r.verschil12) >= 0.5)
    .sort((a, b) => Math.abs(b.verschil12) - Math.abs(a.verschil12));

  return { check, projectie: p, waarschuwingen: w, factiereacties };
}

/** "Waarom?": het grootboek van één beurt gegroepeerd per oorzaak. */
export function waarom(ledger: LedgerEntry[], id: CountryId, key: (k: StatKey) => boolean): Oorzaak[] {
  const som = new Map<string, number>();
  for (const e of ledger) if (e.land === id && key(e.key)) som.set(e.oorzaak, (som.get(e.oorzaak) ?? 0) + e.delta);
  return [...som.entries()]
    .map(([oorzaak, verschil]) => ({ oorzaak, verschil }))
    .filter((x) => Math.abs(x.verschil) > 1e-9)
    .sort((a, b) => Math.abs(b.verschil) - Math.abs(a.verschil));
}

export { getStat };
