import { describe, expect, it } from "vitest";
import { computerOrders } from "../engine/ai/regels.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import type { WorldState } from "../engine/core/types.js";
import { dealwaarde } from "../engine/diplomacy/diplomacy.js";
import { BESLUITEN, besluitStatus } from "../engine/events/situations.js";
import { markt } from "../engine/industry/industry.js";
import { dossier } from "../engine/intel/intel.js";
import { fabrieken } from "../engine/military/army.js";
import { berekenGevecht } from "../engine/military/war.js";
import { kranten } from "../engine/news/news.js";
import { validate, type Order } from "../engine/orders/orders.js";
import { peiling } from "../engine/politics/elections.js";
import { resolveTurn, type Orders } from "../engine/turn.js";
import { grensPaar, HOOFDSTAD as HS } from "../scenario/provincies.js";
import { scenario2026 } from "../scenario/2026.js";

function run(s: WorldState, maanden: number, orders: (s: WorldState, t: number) => Orders = (st) => computerOrders(st, st.speler ?? undefined)) {
  let events: string[] = [];
  for (let t = 0; t < maanden; t++) {
    const r = resolveTurn(s, orders(s, t));
    s = r.state;
    events = events.concat(r.events.map((e) => `${e.land}: ${e.tekst}`));
  }
  return { s, events };
}

/** Zet een oorlog op tussen twee landen, buiten de diplomatie om (voor gevechtstests). */
function oorlog(s: WorldState, a: string, d: string): WorldState {
  s.oorlogen.push({ id: "test", aanvallers: [a], verdedigers: [d], start: 0 });
  return s;
}

describe("wereld 2026", () => {
  it("elk land heeft een hoofdstad, grenzen zijn wederzijds", () => {
    const s = scenario2026();
    for (const id of Object.keys(s.landen)) expect(Object.values(s.regios).some((r) => r.kern === id && r.hoofdstad), id).toBe(true);
    for (const r of Object.values(s.regios)) for (const b of r.buren) expect(s.regios[b]!.buren, `${r.id}-${b}`).toContain(r.id);
  });

  it("de oorlog tussen Rusland en Oekraïne loopt en het front staat na twee jaar nog", () => {
    const { s } = run(scenario2026(), 24);
    expect(s.oorlogen.some((w) => w.aanvallers.includes("RU") && w.verdedigers.includes("UA"))).toBe(true);
    expect(s.regios[HS.UA!]!.land).toBe("UA");
  });

  it("zonder embargo of oorlog hebben de EU-landen geen grondstoffentekort", () => {
    const m = markt(scenario2026());
    for (const id of ["DE", "FR", "NL", "BE", "PL"]) expect(Math.max(...Object.values(m.tekort[id]!)), id).toBe(0);
  });

  it("autarkie snijdt de import af: tekort en een zichtbare groeistraf", () => {
    let s = scenario2026();
    s.landen.DE!.wetten.handel = "autarkie";
    const r = resolveTurn(s);
    expect(r.state.landen.DE!.tekorten.chips).toBeGreaterThan(0.3);
    expect(r.ledger.some((e) => e.land === "DE" && e.oorzaak.startsWith("Tekort aan"))).toBe(true);
    s = r.state;
  });
});

describe("oorlog zonder dobbelsteen", () => {
  it("een slecht bevoorrade aanval verliest van een goed bevoorrade verdediging", () => {
    const s = oorlog(scenario2026(), "DE", "PL");
    const [dv, pn] = grensPaar(s, "DE", "PL");
    const order = { land: "DE", van: dv, naar: pn, divisies: 20 };
    const goed = berekenGevecht(s, order, [order])!;
    s.landen.DE!.tekorten.olie = 1; // geen brandstof: aanvoer halveert
    const slecht = berekenGevecht(s, order, [order])!;
    expect(slecht.verhouding).toBeLessThan(goed.verhouding * 0.6);
    expect(slecht.verhouding).toBeLessThan(1);
    expect(slecht.voortgangPerMaand).toBeLessThan(0);
  });

  it("een overmacht neemt een regio in; de economie verschuift mee", () => {
    let s = oorlog(scenario2026(), "DE", "PL");
    s.landen.DE!.leger.divisies = 80;
    s.landen.DE!.leger.uitrusting = 80000;
    s.landen.DE!.leger.organisatie = 100;
    const bbpPL = bbpTotaal(s.landen.PL!);
    const [dv, pn] = grensPaar(s, "DE", "PL");
    const order = { land: "DE", van: dv, naar: pn, divisies: 60 };
    s.frontorders.push(order);
    const g = berekenGevecht(s, order)!;
    expect(g.verhouding).toBeGreaterThan(1.5);
    const r = run(s, 6, () => ({}));
    expect(r.s.regios[pn]!.land).toBe("DE");
    expect(bbpTotaal(r.s.landen.PL!)).toBeLessThan(bbpPL);
    expect(r.events.some((e) => e.includes("Doorbraak"))).toBe(true);
  });

  it("een democratie zonder oorlogssteun mag oorlog beginnen, maar betaalt in legitimiteit en verliest de bondgenoot", () => {
    const s = scenario2026();
    const chk = validate(s, "NL", { type: "oorlog", doel: "BE" } as Order);
    expect(chk.ok).toBe(true);
    expect(chk.waarschuwingen.join(" ")).toMatch(/oorlogssteun/);
    expect(chk.waarschuwingen.join(" ")).toMatch(/bondgenoot/);
    s.landen.NL!.metrics.politiekKapitaal = 40;
    const r = resolveTurn(s, { NL: [{ type: "oorlog", doel: "BE" } as Order] }).state;
    expect(r.landen.NL!.metrics.legitimiteit).toBeLessThan(s.landen.NL!.metrics.legitimiteit - 10);
    expect(r.verdragen.some((t) => t.type === "alliantie" && [t.a, t.b].includes("NL") && [t.a, t.b].includes("BE"))).toBe(false);
  });

  it("wie een NAVO-land aanvalt, krijgt de hele alliantie tegen zich; de wereld reageert", () => {
    const s = scenario2026();
    s.landen.RU!.metrics.politiekKapitaal = 30;
    const r = resolveTurn(s, { RU: [{ type: "oorlog", doel: "PL" }] });
    const w = r.state.oorlogen.find((x) => x.aanvallers.includes("RU") && x.verdedigers.includes("PL"))!;
    expect(w.verdedigers).toEqual(expect.arrayContaining(["PL", "VS", "DE", "FR", "VK"]));
    expect(r.state.landen.RU!.metrics.reputatie).toBeLessThan(s.landen.RU!.metrics.reputatie - 10);
    expect(r.state.landen.IN!.relaties.RU!.vertrouwen).toBeLessThan(s.landen.IN!.relaties.RU!.vertrouwen);
  });
});

describe("diplomatie: de engine beslist, niet de formulering", () => {
  it("een alliantie met een land in oorlog wordt geweigerd, hoe je het ook brengt", () => {
    const d = dealwaarde(scenario2026(), "UA", "IN", [{ soort: "alliantie" }]);
    expect(d.akkoord).toBe(false);
    expect(d.delen.some((x) => x.naam.includes("in oorlog"))).toBe(true);
  });

  it("geld kan een twijfelgeval over de streep trekken, en dat staat in de opsplitsing", () => {
    const s = scenario2026();
    const zonder = dealwaarde(s, "NL", "TR", [{ soort: "nonagressie" }]);
    const met = dealwaarde(s, "NL", "TR", [{ soort: "nonagressie" }, { soort: "geld", bedrag: 20 }]);
    expect(met.waarde).toBeGreaterThan(zonder.waarde);
    expect(met.delen.some((x) => x.naam.startsWith("Betaling"))).toBe(true);
  });

  it("een embargo kost beide economieën groei", () => {
    const s = scenario2026();
    s.landen.NL!.metrics.politiekKapitaal = 20;
    const met = run(s, 12, (st, t) => ({ ...computerOrders(st), NL: t === 0 ? [{ type: "embargo", doel: "DE", aan: true }] : [] })).s;
    const zonder = run(scenario2026(), 12).s;
    expect(bbpTotaal(met.landen.NL!)).toBeLessThan(bbpTotaal(zonder.landen.NL!));
    expect(bbpTotaal(met.landen.DE!)).toBeLessThan(bbpTotaal(zonder.landen.DE!));
    expect(met.landen.DE!.relaties.NL!.vertrouwen).toBeLessThan(zonder.landen.DE!.relaties.NL!.vertrouwen);
  });

  it("witte vrede geeft bezet gebied terug", () => {
    let s = oorlog(scenario2026(), "DE", "PL");
    const pw = grensPaar(s, "DE", "PL")[1];
    s.regios[pw]!.land = "DE";
    s.landen.PL!.metrics.oorlogssteun = 10;
    const d = dealwaarde(s, "DE", "PL", [{ soort: "vrede", regios: [], herstel: 0 }]);
    expect(d.akkoord).toBe(true);
    s = resolveTurn(s, { DE: [{ type: "voorstel", aan: "PL", clausules: [{ soort: "vrede", regios: [], herstel: 0 }] }] }).state;
    expect(s.regios[pw]!.land).toBe("PL");
    expect(s.oorlogen.some((w) => w.id === "test")).toBe(false);
  });
});

describe("binnenland", () => {
  it("verkiezingen volgen de peiling: verloren = minderheidskabinet en duurder politiek kapitaal", () => {
    const s = scenario2026("FR");
    expect(peiling(s.landen.FR!).stand).toBeLessThan(50);
    const { s: na } = run(s, 16, (st) => computerOrders(st, "FR"));
    expect(na.modifiers.some((m) => m.land === "FR" && m.naam === "Minderheidskabinet")).toBe(true);
    const chk = validate(na, "FR", { type: "belasting", soort: "btw", tarief: na.landen.FR!.belasting.btw + 0.01 });
    // 1,5 normaal (plus eventueel steun kopen in het parlement) × 1,5 minderheidskabinet
    expect(chk.kostPK).toBeGreaterThanOrEqual(1.5 * 1.5 - 0.05);
  });

  it("een kaart van de speler wacht op een keuze; zonder keuze valt na twee maanden de standaard", () => {
    const s = scenario2026("FR");
    s.landen.FR!.facties.werknemers.tevredenheid = 30;
    s.landen.FR!.basis.tevredenheid.werknemers = 30;
    const r1 = resolveTurn(s);
    const sit = r1.state.situaties.find((x) => x.land === "FR" && x.kaart === "staking");
    expect(sit).toBeDefined();
    const { s: na, events } = run(r1.state, 2, () => ({}));
    expect(na.situaties.some((x) => x.id === sit!.id)).toBe(false);
    expect(events.some((e) => e.includes('"Niets doen"'))).toBe(true);
  });

  it("besluiten verschijnen pas als de situatie erom vraagt", () => {
    const s = scenario2026();
    const nood = BESLUITEN.find((b) => b.id === "noodtoestand")!;
    expect(besluitStatus(s, "NL", nood)).toMatch(/onder 30/);
    s.landen.NL!.metrics.stabiliteit = 25;
    expect(besluitStatus(s, "NL", nood)).toBeNull();
    expect(besluitStatus(s, "NL", BESLUITEN.find((b) => b.id === "oorlogsobligaties")!)).toMatch(/oorlog/);
    expect(besluitStatus(s, "UA", BESLUITEN.find((b) => b.id === "oorlogsobligaties")!)).toBeNull();
  });
});

describe("industrie en leger", () => {
  it("een civiele fabriek kost 40 mld over 12 maanden en levert daarna bbp", () => {
    const s = scenario2026();
    const regio = Object.values(s.regios).find((r) => r.land === "NL" && r.civiel + r.militair < r.bouwslots)!.id;
    const order: Order = { type: "bouw", regio, soort: "civiel" };
    expect(validate(s, "NL", order).ok).toBe(true);
    const met = run(s, 13, (st, t) => ({ NL: t === 0 ? [order] : [] }));
    const zonder = run(scenario2026(), 13, () => ({}));
    expect(fabrieken(met.s, "NL").civiel).toBe(fabrieken(zonder.s, "NL").civiel + 1);
    expect(met.events.some((e) => e.includes("Opgeleverd"))).toBe(true);
  });

  it("rekruteren kost mankracht nu en levert divisies na drie maanden", () => {
    const s = scenario2026();
    const start = s.landen.TR!.leger.divisies;
    const r3 = run(s, 3, (st, t) => ({ TR: t === 0 ? [{ type: "rekruteer", aantal: 5 }] : [] }));
    expect(r3.s.landen.TR!.leger.divisies).toBeCloseTo(start, 5);
    const r = run(r3.s, 1, () => ({}));
    expect(r.s.landen.TR!.leger.divisies).toBeCloseTo(start + 5, 5);
  });
});

describe("inlichtingen en kranten", () => {
  it("de schatting bevat de echte waarde en wordt scherper met meer inlichtingen", () => {
    const s = scenario2026();
    const laag = dossier(s, "NL", "CN");
    expect(laag.divisies.laag).toBeLessThanOrEqual(120);
    expect(laag.divisies.hoog).toBeGreaterThanOrEqual(120);
    s.inlichtingen["NL>CN"] = 90;
    const hoog = dossier(s, "NL", "CN");
    expect(hoog.divisies.hoog - hoog.divisies.laag).toBeLessThan(laag.divisies.hoog - laag.divisies.laag);
    expect(dossier(s, "NL", "CN")).toEqual(hoog); // geen toeval
  });

  it("staatsmedia laten slecht nieuws weg dat een vrije pers wel brengt", () => {
    const s = scenario2026();
    const r = resolveTurn(s);
    const ev = [{ beurt: 0, land: "NL", tekst: "Algemene staking! Werknemers zijn op 24 tevredenheid gezakt." }];
    const vrij = kranten(s, r.state, "NL", ev, r.ledger)[0]!;
    r.state.landen.NL!.wetten.pers = "staatsmedia";
    const staat = kranten(s, r.state, "NL", ev, r.ledger)[0]!;
    expect(vrij.koppen.some((k) => k.includes("staking"))).toBe(true);
    expect(staat.koppen.some((k) => k.includes("staking"))).toBe(false);
  });
});

describe("eindes en nieuwe situaties", () => {
  it("een coup bij de speler beëindigt het spel; bij een computerland komt er een nieuw regime", () => {
    const s = scenario2026("FR");
    for (const id of ["FR", "TR"]) {
      s.landen[id]!.facties.leger.tevredenheid = 5;
      s.landen[id]!.basis.tevredenheid.leger = 5;
      s.landen[id]!.facties.leger.invloed = 20;
      s.landen[id]!.metrics.legitimiteit = 20;
      s.landen[id]!.basis.legitimiteit = 20;
    }
    const r = resolveTurn(s);
    expect(r.state.einde?.land).toBe("FR");
    expect(r.state.landen.TR!.regering).toBe("autocratie");
    expect(r.events.some((e) => e.land === "TR" && e.tekst.includes("Nieuw regime"))).toBe(true);
  });

  it("buren van een land in oorlog krijgen een vluchtelingenkaart", () => {
    const s = scenario2026("PL");
    const { s: na } = run(s, 1, () => ({}));
    expect(na.situaties.some((x) => x.land === "PL" && x.kaart === "vluchtelingen")).toBe(true);
  });
});
