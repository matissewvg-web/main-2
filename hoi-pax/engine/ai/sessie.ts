// Eén beurt van het hele spel: regels voor landen zonder leider, AI-leiders voor de
// grootmachten (als er een client is), de speler, en daarna de engine. AI-bevelen zijn gewone
// invoer: de engine beslist wat ervan terechtkomt.

import type Anthropic from "@anthropic-ai/sdk";
import type { CountryId, WorldState } from "../core/types.js";
import type { Order } from "../orders/orders.js";
import { resolveTurn, type Orders, type TurnResult } from "../turn.js";
import { heeftIetsTeDoen, heeftLeider, leiderBeurt, type Leiderbeurt } from "./leider.js";
import { computerOrders } from "./regels.js";

export interface Beurtuitkomst extends TurnResult {
  leiders: Leiderbeurt[];
  aiFouten: string[];
}

export const MAX_BERICHTEN = 60;

export async function speelBeurt(state: WorldState, spelerOrders: Order[], client: Pick<Anthropic, "beta"> | null): Promise<Beurtuitkomst> {
  const speler = state.speler ?? undefined;
  const orders: Orders = computerOrders(state, speler);
  if (speler) orders[speler] = spelerOrders;
  const leiders: Leiderbeurt[] = [];
  const aiFouten: string[] = [];
  if (client) {
    const ids = Object.keys(state.landen).filter((id) => heeftLeider(state, id) && heeftIetsTeDoen(state, id));
    const res = await Promise.allSettled(ids.map((id) => leiderBeurt(client, state, id)));
    res.forEach((r, i) => {
      const id = ids[i]!;
      if (r.status === "fulfilled") {
        leiders.push(r.value);
        orders[id] = [...(orders[id] ?? []), ...r.value.bevelen];
        aiFouten.push(...r.value.fouten.map((f) => `${id}: ${f}`));
      } else aiFouten.push(`${id}: leider viel terug op regels (${(r.reason as Error)?.message ?? r.reason})`);
    });
  }
  const uit = resolveTurn(state, orders);
  for (const l of leiders) for (const b of l.berichten) uit.state.berichten.push({ beurt: state.beurt, van: l.land, aan: b.aan as CountryId, soort: b.soort, tekst: b.tekst });
  if (uit.state.berichten.length > MAX_BERICHTEN) uit.state.berichten.splice(0, uit.state.berichten.length - MAX_BERICHTEN);
  return { ...uit, leiders, aiFouten };
}
