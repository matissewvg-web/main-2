// Beleid voor landen zonder AI-leider (en voorlopig voor alle computerlanden).
// Puur regels: geen taalmodel, geen toeval. Ze sturen bij zoals een gemiddelde regering:
// traag, met politiek kapitaal als rem, en eerst de factie die het luidst roept.

import { bbpTotaal } from "../core/ledger.js";
import type { CountryId, FactionId, WorldState } from "../core/types.js";
import { berekenBegroting } from "../economy/budget.js";
import { validate, type Order } from "../orders/orders.js";
import { ONRUST_MIN_INVLOED } from "../politics/stability.js";
import { kandidaten } from "../politics/kabinet.js";
import { POSTEN } from "../core/types.js";
import { vijanden } from "../industry/industry.js";
import { inOorlog, MAN_PER_DIVISIE, vulling } from "../military/army.js";
import { berekenGevecht, frontRegios } from "../military/war.js";

const RESERVE_PK = 5;

function probeer(state: WorldState, id: CountryId, kandidaten: Order[], uitgegeven: number): { order: Order; kost: number } | null {
  for (const o of kandidaten) {
    const chk = validate(state, id, o, uitgegeven);
    const c = state.landen[id]!;
    if (chk.ok && c.metrics.politiekKapitaal - uitgegeven - chk.kostPK >= RESERVE_PK) return { order: o, kost: chk.kostPK };
  }
  return null;
}

/** Hoogstens één begrotingsingreep en één factiegebaar per maand. */
export function regelOrders(state: WorldState, id: CountryId): Order[] {
  const c = state.landen[id];
  if (!c) return [];
  const orders: Order[] = [];
  let uitgegeven = 0;
  const b = berekenBegroting(c);
  const schuldPct = (c.metrics.schuld / bbpTotaal(c)) * 100;

  // 1. Een factie die naar de onrustgrens zakt, krijgt een gebaar.
  const zorg = (Object.entries(c.facties) as [FactionId, { invloed: number; tevredenheid: number }][])
    .filter(([, f]) => f.invloed >= ONRUST_MIN_INVLOED && f.tevredenheid < 32)
    .sort((a, b) => a[1].tevredenheid - b[1].tevredenheid)[0];
  if (zorg) {
    const [f] = zorg;
    const gebaar: Partial<Record<FactionId, Order[]>> = {
      werknemers: [{ type: "uitgave", post: "sociaal", pctBbp: c.uitgave.sociaal + 0.002 }, { type: "belasting", soort: "btw", tarief: Math.max(0, c.belasting.btw - 0.005) }],
      bedrijfsleven: [{ type: "belasting", soort: "vennootschap", tarief: Math.max(0, c.belasting.vennootschap - 0.005) }, { type: "uitgave", post: "subsidies", pctBbp: c.uitgave.subsidies + 0.001 }],
      leger: [{ type: "uitgave", post: "defensie", pctBbp: c.uitgave.defensie + 0.001 }],
      boeren: [{ type: "uitgave", post: "subsidies", pctBbp: c.uitgave.subsidies + 0.001 }],
      minderheden: [{ type: "uitgave", post: "onderwijs", pctBbp: c.uitgave.onderwijs + 0.001 }],
      nationalisten: [{ type: "uitgave", post: "defensie", pctBbp: c.uitgave.defensie + 0.001 }],
    };
    const p = probeer(state, id, gebaar[f] ?? [], uitgegeven);
    if (p) {
      orders.push(p.order);
      uitgegeven += p.kost;
    }
  }

  // 1b. Een vacante ministerpost vullen met de meest competente kandidaat.
  for (const post of POSTEN) {
    if (c.kabinet[post]) continue;
    const k = kandidaten(state, id, post);
    const beste = k.map((x, i) => [x.competentie, i] as const).sort((a, b) => b[0] - a[0])[0]![1];
    const p = probeer(state, id, [{ type: "benoem", post, kandidaat: beste }], uitgegeven);
    if (p) { orders.push(p.order); uitgegeven += p.kost; }
    break;
  }

  // 2. Loopt het tekort uit de hand of stijgt de schuld te hard: bezuinigen of belasting omhoog.
  const teHoog = b.tekortPct > Math.max(3, c.basis.tekort) + 1 || (schuldPct > 90 && b.tekortPct > 3);
  if (teHoog) {
    const kandidaten: Order[] = [];
    if (c.uitgave.subsidies > 0.01) kandidaten.push({ type: "uitgave", post: "subsidies", pctBbp: c.uitgave.subsidies - 0.002 });
    if (c.uitgave.ambtenaren > 0.04) kandidaten.push({ type: "uitgave", post: "ambtenaren", pctBbp: c.uitgave.ambtenaren - 0.002 });
    kandidaten.push({ type: "belasting", soort: "btw", tarief: c.belasting.btw + 0.005 });
    kandidaten.push({ type: "belasting", soort: "inkomen", tarief: c.belasting.inkomen + 0.005 });
    const p = probeer(state, id, kandidaten, uitgegeven);
    if (p) {
      orders.push(p.order);
      uitgegeven += p.kost;
    }
  } else if (b.tekortPct < c.basis.tekort - 2 && schuldPct < 60) {
    // Ruimte over: geef iets terug aan de grootste factie.
    const p = probeer(state, id, [{ type: "uitgave", post: "sociaal", pctBbp: c.uitgave.sociaal + 0.002 }], uitgegeven);
    if (p) orders.push(p.order);
  }
  return [...orders, ...oorlogsOrders(state, id)];
}

/** Oorlog volgens regels: val aan waar de verhouding het best is, alleen als die boven 1,1 ligt. */
export function oorlogsOrders(state: WorldState, id: CountryId): Order[] {
  const c = state.landen[id]!;
  if (!inOorlog(state, id)) return [];
  const inzet = Math.floor(c.leger.divisies * 0.5);
  let beste: { van: string; naar: string; verhouding: number } | null = null;
  const zonderEigen = state.frontorders.filter((f) => f.land !== id);
  for (const r of frontRegios(state, id).sort((a, b) => a.id.localeCompare(b.id))) {
    for (const b of r.buren) {
      const br = state.regios[b];
      if (!br || !vijanden(state, id, br.land)) continue;
      const o = { land: id, van: r.id, naar: b, divisies: inzet };
      const g = berekenGevecht(state, o, [...zonderEigen, o]);
      if (g && (!beste || g.verhouding > beste.verhouding)) beste = { van: r.id, naar: b, verhouding: g.verhouding };
    }
  }
  const huidig = state.frontorders.filter((f) => f.land === id);
  const orders: Order[] = [];
  if (beste && beste.verhouding > 1.1 && inzet > 0) {
    for (const h of huidig) if (h.naar !== beste.naar) orders.push({ type: "stop_aanval", naar: h.naar });
    if (!huidig.some((h) => h.naar === beste!.naar && h.divisies === inzet)) orders.push({ type: "aanval", van: beste.van, naar: beste.naar, divisies: inzet });
  } else {
    for (const h of huidig) orders.push({ type: "stop_aanval", naar: h.naar });
  }
  // Aanvullen: nieuwe divisies als er mensen en uitrusting zijn.
  const kan = Math.min(5, Math.floor(c.leger.mankracht / MAN_PER_DIVISIE));
  if (kan > 0 && vulling(c) > 0.95 && c.metrics.kas > kan) orders.push({ type: "rekruteer", aantal: kan });
  return orders;
}

/** Orders voor alle landen behalve de speler. */
export function computerOrders(state: WorldState, speler?: CountryId): Partial<Record<CountryId, Order[]>> {
  const out: Partial<Record<CountryId, Order[]>> = {};
  for (const id of Object.keys(state.landen)) if (id !== speler && !state.landen[id]!.slaapt) out[id] = regelOrders(state, id);
  return out;
}
