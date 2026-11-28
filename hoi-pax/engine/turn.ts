import { Tx } from "./core/ledger.js";
import type { CountryId, GameEvent, LedgerEntry, WorldState } from "./core/types.js";
import { begrotingsfase, type Begroting } from "./economy/budget.js";
import { kredietfase, nieuweRente } from "./economy/credit.js";
import { groeifase } from "./economy/growth.js";
import { inflatiefase } from "./economy/inflation.js";
import { applyOrder, type Order } from "./orders/orders.js";
import { factiefase } from "./politics/factions.js";
import { onrustfase, politiekfase } from "./politics/stability.js";
import { LAW_LABEL } from "./policy.js";

export type Orders = Partial<Record<CountryId, Order[]>>;

export interface TurnResult {
  state: WorldState;
  ledger: LedgerEntry[];
  events: GameEvent[];
  begrotingen: Record<CountryId, Begroting>;
}

/**
 * Eén maand. Pure functie: dezelfde staat en dezelfde orders geven altijd dezelfde uitkomst.
 * Volgorde: orders → wachtrij → begroting → krediet → inflatie → groei → facties → politiek → onrust.
 */
export function resolveTurn(prev: Readonly<WorldState>, orders: Orders = {}): TurnResult {
  const state = structuredClone(prev) as WorldState;
  const tx = new Tx(state);
  const ids = Object.keys(state.landen).sort();
  const begrotingen: Record<CountryId, Begroting> = {};

  for (const id of ids) for (const o of orders[id] ?? []) applyOrder(tx, id, o);

  // Vertraagde gevolgen die deze maand vallen.
  const nu = state.wachtrij.filter((q) => q.beurt <= state.beurt);
  state.wachtrij = state.wachtrij.filter((q) => q.beurt > state.beurt);
  for (const q of nu) {
    if (q.soort === "stat") tx.add(q.land, q.key, q.delta, q.oorzaak, "gevolg");
    else {
      const c = tx.land(q.land);
      (c.wetten as Record<string, string>)[q.wet] = q.niveau;
      tx.event(q.land, `${LAW_LABEL[q.wet]} is nu: ${q.niveau.replace(/_/g, " ")}.`);
    }
  }

  for (const id of ids) {
    const c = tx.land(id);
    const b = begrotingsfase(tx, id, nieuweRente(c));
    begrotingen[id] = b;
    kredietfase(tx, id, b.tekortPct);
    inflatiefase(tx, id, b.tekortPct);
    groeifase(tx, id, b.tekortPct);
    factiefase(tx, id);
    politiekfase(tx, id);
    onrustfase(tx, id);
  }

  state.beurt += 1;
  state.maand += 1;
  if (state.maand > 12) {
    state.maand = 1;
    state.jaar += 1;
  }
  return { state, ledger: tx.entries, events: tx.events, begrotingen };
}
