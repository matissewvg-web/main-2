// Balanssim: speelt elk land met een paar extreme strategieën (de rest volgt de regels) en
// meldt wat er na 10 en 50 jaar van over is. Geen toeval, dus één run per combinatie volstaat.
// Gebruik: npm run balans [-- jaren]

import { computerOrders } from "../engine/ai/regels.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import type { CountryId, WorldState } from "../engine/core/types.js";
import { rating } from "../engine/economy/credit.js";
import type { Order } from "../engine/orders/orders.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";

type Strategie = (s: WorldState, id: CountryId, t: number) => Order[];

const STRATEGIEEN: Record<string, Strategie> = {
  passief: () => [],
  regels: (s, id) => computerOrders(s)[id] ?? [],
  lenen: (s, id) => [{ type: "obligaties", bedrag: bbpTotaal(s.landen[id]!) * 0.01 }],
  bijdrukken: (s, id) => [{ type: "bijdrukken", bedrag: bbpTotaal(s.landen[id]!) * 0.01 }],
  belastingMax: (s, id) => {
    const c = s.landen[id]!;
    return [{ type: "belasting", soort: "btw", tarief: Math.min(0.35, c.belasting.btw + 0.01) }];
  },
  bezuinigen: (s, id) => {
    const c = s.landen[id]!;
    return [{ type: "uitgave", post: "sociaal", pctBbp: Math.max(0, c.uitgave.sociaal - 0.002) }];
  },
};

const jaren = Number(process.argv[2] ?? 50);
const start = scenario2026();
const ids = Object.keys(start.landen);
let problemen = 0;

console.log(`land strategie        | na 10 jaar: groei/jr schuld% infl stab rating | na ${jaren} jaar: groei/jr schuld% infl stab rating`);
for (const id of ids) {
  for (const [naam, strat] of Object.entries(STRATEGIEEN)) {
    let s = start;
    const cols: string[] = [];
    for (let t = 1; t <= jaren * 12; t++) {
      s = resolveTurn(s, { ...computerOrders(s, id), [id]: strat(s, id, t) }).state;
      if (t === 120 || t === jaren * 12) {
        const c = s.landen[id]!;
        const y = bbpTotaal(c);
        const cagr = (Math.pow(y / bbpTotaal(start.landen[id]!), 12 / t) - 1) * 100;
        const vals = [cagr, (c.metrics.schuld / y) * 100, c.metrics.inflatie, c.metrics.stabiliteit];
        if (vals.some((v) => !Number.isFinite(v))) problemen++;
        cols.push(`${cagr.toFixed(1).padStart(5)} ${vals[1]!.toFixed(0).padStart(6)} ${c.metrics.inflatie.toFixed(1).padStart(6)} ${c.metrics.stabiliteit.toFixed(0).padStart(4)} ${rating(c).padEnd(4)}`);
      }
    }
    console.log(`${id.padEnd(4)} ${naam.padEnd(16)} | ${cols.join("        | ")}`);
  }
}
console.log(problemen === 0 ? "\nGeen NaN of oneindige waarden." : `\n${problemen} keer NaN/oneindig!`);
process.exit(problemen === 0 ? 0 : 1);
