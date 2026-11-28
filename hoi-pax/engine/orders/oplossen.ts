// Auto-oplossing: als een bevel niet kan, zoekt de engine de dichtstbijzijnde variant die wel kan.
// Volgorde: (1) alleen politiek kapitaal te kort → uitstellen; (2) een getal (bedrag, tarief,
// divisies ...) zo ver schuiven als nu kan; (3) een voorwaarde eerst regelen (embargo opheffen,
// geld lenen); (4) het alternatief dat de engine zelf al noemde.

import { bbpTotaal } from "../core/ledger.js";
import type { CountryId, WorldState } from "../core/types.js";
import { TAX_LIMITS, SPEND_LIMIT_DEFENSIE, SPEND_LIMIT_OTHER } from "../policy.js";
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
