import { describe, expect, it } from "vitest";
import { computerOrders } from "../engine/ai/regels.js";
import type { WorldState } from "../engine/core/types.js";
import { berekenBegroting } from "../engine/economy/budget.js";
import { PROJECTEN } from "../engine/economy/projecten.js";
import { validate, type Order } from "../engine/orders/orders.js";
import { coalitieZetels, MEERDERHEID } from "../engine/politics/parlement.js";
import { kandidaten } from "../engine/politics/kabinet.js";
import { resolveTurn, type Orders } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";

function run(s: WorldState, n: number, orders: (s: WorldState, t: number) => Orders = () => ({})) {
  for (let t = 0; t < n; t++) s = resolveTurn(s, orders(s, t)).state;
  return s;
}

describe("parlement", () => {
  it("elke democratie start met een meerderheidscoalitie; autocratieën hebben geen parlement", () => {
    const s = scenario2026();
    for (const c of Object.values(s.landen)) {
      if (c.regering === "democratie") expect(coalitieZetels(c), c.id).toBeGreaterThanOrEqual(MEERDERHEID);
      else expect(c.parlement, c.id).toHaveLength(0);
    }
  });

  it("een bezuiniging zonder meerderheid kost extra politiek kapitaal, met de stemming erbij", () => {
    const s = scenario2026("FR");
    s.landen.FR!.metrics.politiekKapitaal = 50;
    const chk = validate(s, "FR", { type: "uitgave", post: "sociaal", pctBbp: s.landen.FR!.uitgave.sociaal - 0.03 });
    expect(chk.stemming).toBeDefined();
    const sd = chk.stemming!.partijen.find((p) => p.naam === "Sociaaldemocraten")!;
    expect(sd.voor).toBe(false);
    if (chk.stemming!.tekort > 0) expect(chk.kostPK).toBeGreaterThan(4.5 + chk.stemming!.extraPK - 0.1);
  });

  it("zonder genoeg politiek kapitaal om steun te kopen: het mag, met een waarschuwing en politieke schuld", () => {
    const s = scenario2026("FR");
    s.landen.FR!.metrics.politiekKapitaal = 5;
    const o = { type: "uitgave" as const, post: "sociaal" as const, pctBbp: s.landen.FR!.uitgave.sociaal - 0.05 };
    const chk = validate(s, "FR", o);
    expect(chk.ok).toBe(true);
    expect(chk.waarschuwingen.join(" ")).toMatch(/zetels|politiek kapitaal/);
    const na = resolveTurn(s, { FR: [o] }).state;
    expect(na.landen.FR!.metrics.politiekKapitaal).toBeLessThan(0);
  });

  it("politieke schuld kost elke maand legitimiteit en stabiliteit", () => {
    const s = scenario2026("NL");
    const schuld = structuredClone(s);
    schuld.landen.NL!.metrics.politiekKapitaal = -20;
    const a = resolveTurn(s, {}).state.landen.NL!;
    const b = resolveTurn(schuld, {}).state.landen.NL!;
    expect(b.metrics.legitimiteit).toBeLessThan(a.metrics.legitimiteit - 1);
    expect(b.metrics.stabiliteit).toBeLessThan(a.metrics.stabiliteit);
  });
});

describe("kabinet", () => {
  it("een competente minister van Financiën int meer belasting dan een zwakke", () => {
    const s = scenario2026("NL");
    const sterk = structuredClone(s);
    sterk.landen.NL!.kabinet.financien!.competentie = 5;
    const zwak = structuredClone(s);
    zwak.landen.NL!.kabinet.financien!.competentie = 1;
    expect(berekenBegroting(sterk.landen.NL!).saldo).toBeGreaterThan(berekenBegroting(zwak.landen.NL!).saldo);
  });

  it("benoemen kost politiek kapitaal; de factie van een ontslagen minister is boos", () => {
    const s = scenario2026("NL");
    const k = kandidaten(s, "NL", "economie");
    expect(k).toHaveLength(3);
    const oud = s.landen.NL!.kabinet.economie!;
    const r = resolveTurn(s, { NL: [{ type: "benoem", post: "economie", kandidaat: 0 }] });
    expect(r.state.landen.NL!.kabinet.economie!.naam).toBe(k[0]!.naam);
    expect(r.ledger.some((e) => e.key === `factie.${oud.factie}` && e.oorzaak.includes("ontslagen"))).toBe(true);
  });

  it("een minister wiens factie heel ontevreden is, stapt op", () => {
    const s = scenario2026("NL");
    const m = s.landen.NL!.kabinet.binnenland!;
    m.loyaliteit = 16;
    s.landen.NL!.facties[m.factie].tevredenheid = 0;
    s.landen.NL!.basis.tevredenheid[m.factie] = 0;
    const na = run(s, 12);
    expect(na.landen.NL!.kabinet.binnenland).toBeNull();
  });
});

describe("centrale bank en wisselkoers", () => {
  it("eurolanden en landen met een onafhankelijke bank kunnen de rente niet zetten", () => {
    const s = scenario2026();
    expect(validate(s, "NL", { type: "rente", niveau: 1 }).redenen.join(" ")).toMatch(/ECB/);
    const vk = validate(s, "VK", { type: "rente", niveau: 1 });
    expect(vk.ok).toBe(false);
    expect(vk.alternatief).toMatch(/centralebank/);
  });

  it("een politiek verlaagde rente geeft eerst groei, daarna inflatie en een zwakkere munt", () => {
    const s = scenario2026("TR");
    const met = run(s, 12, (st, t) => ({ ...computerOrders(st, "TR"), TR: t === 0 ? [{ type: "rente", niveau: 0 }] : [] }));
    const zonder = run(scenario2026("TR"), 12, (st) => computerOrders(st, "TR"));
    expect(met.landen.TR!.metrics.inflatie).toBeGreaterThan(zonder.landen.TR!.metrics.inflatie + 2);
    expect(met.landen.TR!.metrics.wisselkoers).toBeLessThan(zonder.landen.TR!.metrics.wisselkoers);
  });
});

describe("werk, vergrijzing en projecten", () => {
  it("een krimpende economie jaagt de werkloosheid en de uitkeringen op", () => {
    const s = scenario2026("NL");
    s.landen.NL!.metrics.politiekKapitaal = 50;
    const orders: Order[] = [{ type: "belasting", soort: "btw", tarief: 0.3 }, { type: "belasting", soort: "inkomen", tarief: 0.5 }];
    const na = run(s, 18, (st, t) => ({ NL: t === 0 ? orders : [] }));
    expect(na.landen.NL!.metrics.werkloosheid).toBeGreaterThan(s.landen.NL!.metrics.werkloosheid + 0.3);
    expect(berekenBegroting(na.landen.NL!).uitgaven.uitkeringen).toBeGreaterThan(0);
  });

  it("vergrijzing loopt op en komt als eigen post in de begroting", () => {
    const na = run(scenario2026("JP"), 120, (st) => computerOrders(st, "JP"));
    expect(na.landen.JP!.metrics.vergrijzing).toBeCloseTo(1.0, 1);
    expect(berekenBegroting(na.landen.JP!).uitgaven.vergrijzing).toBeGreaterThan(0);
  });

  it("een nationaal project kost elke maand geld en levert pas aan het eind op; versnellen kort het in", () => {
    const s = scenario2026("NL");
    s.landen.NL!.metrics.politiekKapitaal = 20;
    let st = resolveTurn(s, { NL: [{ type: "project", project: "woningbouw" }] }).state;
    const p = st.nationaleProjecten.find((x) => x.land === "NL")!;
    expect(p.klaar).toBe(PROJECTEN.woningbouw!.maanden);
    st = resolveTurn(st, { NL: [{ type: "project_versnel", project: "woningbouw" }] }).state;
    const v = st.nationaleProjecten.find((x) => x.land === "NL")!;
    expect(v.klaar).toBeLessThan(p.klaar);
    const basisVoor = st.landen.NL!.basis.tevredenheid.werknemers;
    st = run(st, v.klaar - st.beurt + 1);
    expect(st.nationaleProjecten.some((x) => x.land === "NL")).toBe(false);
    expect(st.landen.NL!.basis.tevredenheid.werknemers).toBe(basisVoor + 8);
  });

  it("de speler krijgt elke maand een meting voor grafieken", () => {
    const na = run(scenario2026("PL"), 6);
    expect(na.geschiedenis).toHaveLength(6);
    expect(na.geschiedenis[5]!.bbp).toBeGreaterThan(0);
  });
});
