import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computerOrders } from "../engine/ai/regels.js";
import { bbpTotaal, getStat } from "../engine/core/ledger.js";
import { FACTIONS, METRICS, SECTORS, SPENDING, TAXES, type StatKey, type WorldState } from "../engine/core/types.js";
import { berekenBegroting } from "../engine/economy/budget.js";
import { rating } from "../engine/economy/credit.js";
import { quote, waarom } from "../engine/feedback/quote.js";
import { validate, type Order } from "../engine/orders/orders.js";
import { resolveTurn, type Orders } from "../engine/turn.js";
import { SCENARIO_RATINGS, scenario2026 } from "../scenario/2026.js";

function run(maanden: number, orders: (s: WorldState, t: number) => Orders = () => ({}), start = scenario2026()) {
  let s = start;
  for (let t = 0; t < maanden; t++) s = resolveTurn(s, orders(s, t)).state;
  return s;
}

const ALL_KEYS: StatKey[] = [
  ...METRICS,
  ...SECTORS.map((s) => `bbp.${s}` as const),
  ...SECTORS.map((s) => `trend.${s}` as const),
  ...FACTIONS.map((f) => `factie.${f}` as const),
  ...FACTIONS.map((f) => `invloed.${f}` as const),
  ...TAXES.map((t) => `belasting.${t}` as const),
  ...SPENDING.map((p) => `uitgave.${p}` as const),
  ...(["divisies", "uitrusting", "mankracht", "organisatie", "ervaring", "efficientie"] as const).map((k) => `leger.${k}` as const),
  ...["VS", "CN", "RU", "DE", "FR", "VK", "JP", "IN", "TR", "PL", "NL", "BE", "IR", "UA"].flatMap((x) => [`vertrouwen.${x}` as const, `angst.${x}` as const]),
];

describe("kern", () => {
  it("is deterministisch: zelfde staat en orders geven exact dezelfde wereld", () => {
    const a = run(120, (s) => computerOrders(s));
    const b = run(120, (s) => computerOrders(s));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("de engine gebruikt geen toeval en geen klok", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts")) files.push(p);
      }
    };
    walk(join(import.meta.dirname, "..", "engine"));
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/Math\.random|Date\.now|new Date\(/);
    }
  });

  it("het grootboek verklaart elke wijziging: start + som van alle regels = eindstand", () => {
    let s = scenario2026();
    const start = structuredClone(s);
    const som = new Map<string, number>();
    const spelerOrders: Order[] = [
      { type: "belasting", soort: "btw", tarief: 0.23 },
      { type: "uitgave", post: "onderwijs", pctBbp: 0.06 },
      { type: "bijdrukken", bedrag: 300 },
    ];
    for (let t = 0; t < 72; t++) {
      const r = resolveTurn(s, { ...computerOrders(s, "VK"), VK: t === 0 ? spelerOrders : [] });
      for (const e of r.ledger) som.set(`${e.land}|${e.key}`, (som.get(`${e.land}|${e.key}`) ?? 0) + e.delta);
      s = r.state;
    }
    for (const id of Object.keys(s.landen)) {
      for (const k of ALL_KEYS) {
        if ((k.startsWith("vertrouwen.") || k.startsWith("angst.")) && k.endsWith(`.${id}`)) continue;
        const voor = getStat(start.landen[id]!, k);
        const na = getStat(s.landen[id]!, k);
        expect(voor + (som.get(`${id}|${k}`) ?? 0), `${id} ${k}`).toBeCloseTo(na, 6);
      }
    }
  });
});

describe("scenario 2026", () => {
  it("start met de beoogde kredietrating en het echte tekort", () => {
    const s = scenario2026();
    for (const c of Object.values(s.landen)) {
      expect(rating(c), c.id).toBe(SCENARIO_RATINGS[c.id]);
      expect(berekenBegroting(c).tekortPct, c.id).toBeCloseTo(c.basis.tekort, 6);
    }
  });

  it("tien jaar zonder beleid: alles eindig en binnen bereik, groei redelijk", () => {
    const s = run(120);
    for (const c of Object.values(s.landen)) {
      for (const k of ALL_KEYS) expect(Number.isFinite(getStat(c, k)), `${c.id} ${k}`).toBe(true);
      expect(c.metrics.stabiliteit).toBeGreaterThanOrEqual(0);
      expect(c.metrics.stabiliteit).toBeLessThanOrEqual(100);
      if (c.id === "UA") continue; // land in oorlog: mag wegzakken
      const start = scenario2026().landen[c.id]!;
      const cagr = (Math.pow(bbpTotaal(c) / bbpTotaal(start), 1 / 10) - 1) * 100;
      expect(cagr, c.id).toBeGreaterThan(-2);
      expect(cagr, c.id).toBeLessThan(8);
    }
  });

  it("tien jaar met computerregels: geen enkel land in wanbetaling (behalve het land in oorlog)", () => {
    const s = run(120, (st) => computerOrders(st));
    // Landen die al in wanbetaling begonnen (Venezuela, Syrië, Jemen ...) tellen niet mee.
    for (const c of Object.values(s.landen)) if (c.id !== "UA" && SCENARIO_RATINGS[c.id] !== "D") expect(rating(c), c.id).not.toBe("D");
  });
});

describe("bevelen", () => {
  it("eurolanden kunnen geen geld bijdrukken, met uitleg en alternatief", () => {
    const chk = validate(scenario2026(), "DE", { type: "bijdrukken", bedrag: 50 });
    expect(chk.ok).toBe(false);
    expect(chk.redenen.join(" ")).toContain("ECB");
    expect(chk.alternatief).toBeDefined();
  });

  it("bijdrukken geeft nu geld en pas na 2 tot 3 maanden inflatie", () => {
    const s0 = scenario2026();
    const r1 = resolveTurn(s0, { VK: [{ type: "bijdrukken", bedrag: 200 }] });
    const zonder = resolveTurn(s0, {});
    expect(r1.state.landen.VK!.metrics.kas).toBeGreaterThan(zonder.state.landen.VK!.metrics.kas + 150);
    const na3 = run(3, () => ({}), r1.state);
    const zonder3 = run(3, () => ({}), zonder.state);
    expect(na3.landen.VK!.metrics.inflatie).toBeGreaterThan(zonder3.landen.VK!.metrics.inflatie + 10);
    const oorzaken = waarom(resolveTurn(run(1, () => ({}), r1.state)).ledger, "VK", (k) => k === "inflatie");
    expect(oorzaken.some((o) => o.oorzaak.startsWith("Bijgedrukt geld"))).toBe(true);
  });

  it("te weinig politiek kapitaal: het mag, met een waarschuwing over de gevolgen", () => {
    const chk = validate(scenario2026(), "FR", { type: "belasting", soort: "btw", tarief: 0.3 });
    expect(chk.ok).toBe(true);
    expect(chk.waarschuwingen.join(" ")).toMatch(/politiek kapitaal/);
  });

  it("echt onmogelijke dingen blijven geweigerd", () => {
    const s = scenario2026();
    expect(validate(s, "FR", { type: "belasting", soort: "btw", tarief: 1.2 }).ok).toBe(false);
    expect(validate(s, "FR", { type: "embargo", doel: "XX", aan: true }).ok).toBe(false);
    expect(validate(s, "DE", { type: "bijdrukken", bedrag: 1 }).ok).toBe(false); // euro: de ECB beslist
  });

  it("een economiewet gaat pas na 3 maanden in", () => {
    let s = scenario2026();
    s.landen.DE!.metrics.politiekKapitaal = 40;
    s = resolveTurn(s, { DE: [{ type: "wet", wet: "economie", niveau: "gedeeltelijke_mobilisatie" }] }).state;
    s = run(2, () => ({}), s);
    expect(s.landen.DE!.wetten.economie).toBe("vrede");
    s = run(1, () => ({}), s);
    expect(s.landen.DE!.wetten.economie).toBe("gedeeltelijke_mobilisatie");
  });
});

describe("feedback", () => {
  it("een btw-verhoging toont kost, kasvoordeel en de woede van de werknemers met reden", () => {
    const q = quote(scenario2026(), "FR", { type: "belasting", soort: "btw", tarief: 0.225 });
    expect(q.check.ok).toBe(true);
    expect(q.check.kostPK).toBeGreaterThan(0);
    const p = q.projectie!;
    expect(p.met[2]!.kas - p.met[2]!.schuld - (p.zonder[2]!.kas - p.zonder[2]!.schuld)).toBeGreaterThan(20);
    const wn = q.factiereacties.find((r) => r.factie === "werknemers");
    expect(wn).toBeDefined();
    expect(wn!.verschil12).toBeLessThan(0);
    expect(wn!.reden).toContain("btw");
  });

  it("waarschuwt vooraf als een factie door een bevel onder de onrustgrens zakt", () => {
    const s = scenario2026();
    s.landen.FR!.metrics.politiekKapitaal = 50;
    const q = quote(s, "FR", { type: "uitgave", post: "sociaal", pctBbp: s.landen.FR!.uitgave.sociaal - 0.03 });
    expect(q.waarschuwingen.some((w) => w.includes("Werknemers"))).toBe(true);
  });
});

describe("onrust zonder toeval", () => {
  it("een machtige factie onder 25 begint een staking die pas boven 35 stopt", () => {
    let s = scenario2026();
    s.landen.FR!.facties.werknemers.tevredenheid = 20;
    s.landen.FR!.basis.tevredenheid.werknemers = 20; // houd ze laag
    const r = resolveTurn(s);
    expect(r.state.modifiers.some((m) => m.id === "onrust.FR.werknemers")).toBe(true);
    expect(r.events.some((e) => e.tekst.includes("Algemene staking"))).toBe(true);
    s = r.state;
    s.landen.FR!.basis.tevredenheid.werknemers = 60;
    s = run(24, () => ({}), s);
    expect(s.modifiers.some((m) => m.id === "onrust.FR.werknemers")).toBe(false);
  });
});

describe("balans: beleid heeft een rekening", () => {
  it("elke maand bijdrukken leidt binnen 2 jaar tot hoge inflatie", () => {
    const s = run(24, (st) => ({ ...computerOrders(st, "VK"), VK: [{ type: "bijdrukken", bedrag: bbpTotaal(st.landen.VK!) * 0.01 }] }));
    expect(s.landen.VK!.metrics.inflatie).toBeGreaterThan(20);
  });

  it("elke maand extra lenen verslechtert de rating tegenover niets doen", () => {
    const lenen = run(60, (st) => ({ ...computerOrders(st, "PL"), PL: [{ type: "obligaties", bedrag: bbpTotaal(st.landen.PL!) * 0.01 }] }));
    const niets = run(60, (st) => computerOrders(st, "PL"));
    expect(lenen.landen.PL!.metrics.kredietscore).toBeLessThan(niets.landen.PL!.metrics.kredietscore - 5);
  });
});
