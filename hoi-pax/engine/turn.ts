import { Tx } from "./core/ledger.js";
import type { CountryId, GameEvent, LedgerEntry, WorldState } from "./core/types.js";
import { begrotingsfase, type Begroting } from "./economy/budget.js";
import { kredietfase, nieuweRente } from "./economy/credit.js";
import { groeifase } from "./economy/growth.js";
import { inflatiefase } from "./economy/inflation.js";
import { applyOrder, type Order } from "./orders/orders.js";
import { factiefase } from "./politics/factions.js";
import { onrustfase, politiekfase, regimefase } from "./politics/stability.js";
import { LAW_LABEL } from "./policy.js";
import { industriefase } from "./industry/industry.js";
import { legerfase } from "./military/army.js";
import { oorlogsfase } from "./military/war.js";
import { vlootfase } from "./military/navy.js";
import { relatiefase } from "./diplomacy/diplomacy.js";
import { verkiezingsfase } from "./politics/elections.js";
import { situatiefase } from "./events/situations.js";
import { inlichtingenfase } from "./intel/intel.js";
import { centraleBankfase } from "./economy/monetair.js";
import { arbeidsfase } from "./economy/arbeid.js";
import { projectenfase } from "./economy/projecten.js";
import { kabinetfase } from "./politics/kabinet.js";
import { peiling } from "./politics/elections.js";
import { rustfase, slaapfase, wekBetrokkenen } from "./core/slaap.js";

export type Orders = Partial<Record<CountryId, Order[]>>;

export interface TurnResult {
  state: WorldState;
  ledger: LedgerEntry[];
  events: GameEvent[];
  begrotingen: Record<CountryId, Begroting>;
}

/**
 * Eén maand. Pure functie: dezelfde staat en dezelfde orders geven altijd dezelfde uitkomst.
 * Volgorde: orders → wachtrij → industrie en wereldmarkt → per land begroting, krediet, inflatie,
 * groei, leger → alle gevechten → per land relaties, facties, politiek, onrust, verkiezingen →
 * situatiekaarten → inlichtingen.
 */
export function resolveTurn(prev: Readonly<WorldState>, orders: Orders = {}): TurnResult {
  const state = structuredClone(prev) as WorldState;
  const tx = new Tx(state);
  const ids = Object.keys(state.landen).sort();
  const begrotingen: Record<CountryId, Begroting> = {};

  // Wie deze maand in beeld komt, wordt eerst wakker; slapende landen geven zelf geen orders.
  wekBetrokkenen(tx, orders);
  for (const id of ids) if (!state.landen[id]!.slaapt) for (const o of orders[id] ?? []) applyOrder(tx, id, o);

  // Vertraagde gevolgen die deze maand vallen.
  const nu = state.wachtrij.filter((q) => q.beurt <= state.beurt);
  state.wachtrij = state.wachtrij.filter((q) => q.beurt > state.beurt);
  for (const q of nu) {
    if (q.soort === "stat") tx.add(q.land, q.key, q.delta, q.oorzaak, "gevolg");
    else if (q.soort === "divisies") {
      tx.add(q.land, "leger.divisies", q.aantal, q.oorzaak, "leger");
      tx.event(q.land, `${q.aantal} nieuwe divisies klaar.`);
    } else {
      const c = tx.land(q.land);
      (c.wetten as Record<string, string>)[q.wet] = q.niveau;
      tx.event(q.land, `${LAW_LABEL[q.wet]} is nu: ${q.niveau.replace(/_/g, " ")}.`);
    }
  }

  industriefase(tx);
  projectenfase(tx);
  for (const id of ids) {
    const c = tx.land(id);
    if (c.slaapt) { rustfase(tx, id); continue; }
    centraleBankfase(tx, id);
    const b = begrotingsfase(tx, id, nieuweRente(c));
    begrotingen[id] = b;
    kredietfase(tx, id, b.tekortPct);
    inflatiefase(tx, id, b.tekortPct);
    groeifase(tx, id, b.tekortPct);
    arbeidsfase(tx, id);
    legerfase(tx, id);
  }
  oorlogsfase(tx);
  vlootfase(tx);
  // Nieuwe oorlogen of verdragen deze maand: betrokkenen worden meteen wakker.
  wekBetrokkenen(tx, {});
  for (const id of ids) {
    if (state.landen[id]!.slaapt) continue;
    relatiefase(tx, id);
    factiefase(tx, id);
    politiekfase(tx, id);
    onrustfase(tx, id);
    kabinetfase(tx, id);
    verkiezingsfase(tx, id);
    regimefase(tx, id);
  }
  situatiefase(tx);
  inlichtingenfase(state);
  slaapfase(state);

  if (state.speler && state.landen[state.speler]) {
    const c = state.landen[state.speler]!;
    const y = c.bbp.landbouw + c.bbp.industrie + c.bbp.diensten + c.bbp.grondstoffen;
    state.geschiedenis.push({
      beurt: state.beurt, bbp: y, groei: c.metrics.groei, schuldPct: (c.metrics.schuld / y) * 100, tekort: begrotingen[state.speler]?.tekortPct ?? 0,
      inflatie: c.metrics.inflatie, werkloosheid: c.metrics.werkloosheid, stabiliteit: c.metrics.stabiliteit, legitimiteit: c.metrics.legitimiteit, peiling: peiling(c).stand,
    });
    if (state.geschiedenis.length > 600) state.geschiedenis.shift();
  }
  state.beurt += 1;
  state.maand += 1;
  if (state.maand > 12) {
    state.maand = 1;
    state.jaar += 1;
  }
  return { state, ledger: tx.entries, events: tx.events, begrotingen };
}
