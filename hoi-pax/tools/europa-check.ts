// Snelle wereldcheck: 30 jaar met computerregels voor iedereen; toont per land groei, schuld, inflatie, stabiliteit en rating.
import { computerOrders } from "../engine/ai/regels.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import { rating } from "../engine/economy/credit.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";

const jaren = Number(process.argv[2] ?? 30);
const start = scenario2026();
let s = start;
for (let t = 1; t <= jaren * 12; t++) s = resolveTurn(s, computerOrders(s)).state;
let ziek = 0;
for (const c of Object.values(s.landen)) {
  const y = bbpTotaal(c);
  const cagr = (Math.pow(y / bbpTotaal(start.landen[c.id]!), 1 / jaren) - 1) * 100;
  const r = rating(c);
  const slecht = ["CCC", "D"].includes(r) || c.metrics.stabiliteit < 25 || c.metrics.inflatie > 20 || cagr < -1;
  if (slecht) ziek++;
  console.log(`${c.id.padEnd(3)} ${c.naam.padEnd(24)} groei ${cagr.toFixed(1).padStart(5)} schuld ${((c.metrics.schuld / y) * 100).toFixed(0).padStart(4)}% infl ${c.metrics.inflatie.toFixed(1).padStart(5)} stab ${c.metrics.stabiliteit.toFixed(0).padStart(3)} ${r.padEnd(4)} ${c.wanbetaling ? "WANBETALING" : ""}${slecht ? " <-" : ""}${s.einde && s.einde.land === c.id ? " EINDE" : ""}`);
}
console.log(`\n${ziek} van ${Object.keys(s.landen).length} landen in slechte staat na ${jaren} jaar.`);
