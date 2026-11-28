import { describe, expect, it } from "vitest";
import { losOp } from "../engine/orders/oplossen.js";
import { validate } from "../engine/orders/orders.js";
import { scenario2026 } from "../scenario/2026.js";

describe("auto-oplossing", () => {
  it("te grote belastingstap: zo ver als het politiek kapitaal toelaat", () => {
    const s = scenario2026("NL");
    const o = { type: "belasting" as const, soort: "btw" as const, tarief: 0.33 };
    expect(validate(s, "NL", o).ok).toBe(false);
    const op = losOp(s, "NL", o)!;
    expect(op.orders).toHaveLength(1);
    const v = op.orders[0]!;
    expect(validate(s, "NL", v).ok).toBe(true);
    expect(v.type === "belasting" && v.tarief > s.landen.NL!.belasting.btw).toBe(true);
  });

  it("handelsverdrag met embargo: eerst het embargo regelen", () => {
    const s = scenario2026("NL");
    const o = { type: "voorstel" as const, aan: "RU", clausules: [{ soort: "handelsverdrag" as const }] };
    const op = losOp(s, "NL", o)!;
    expect(op.orders[0]).toEqual({ type: "embargo", doel: "RU", aan: false });
  });

  it("alleen politiek kapitaal te kort zonder kleinere stap: uitstellen", () => {
    const s = scenario2026("NL");
    s.landen.NL!.metrics.politiekKapitaal = 0.5;
    const op = losOp(s, "NL", { type: "verklaring", soort: "neutraliteit", tekst: "neutraal" })!;
    expect(op.uitstellen).toBe(true);
    expect(op.orders).toHaveLength(0);
  });

  it("te veel divisies in een aanval: zoveel als er zijn", () => {
    const s = scenario2026("UA");
    const [van, naar] = (() => { for (const r of Object.values(s.regios)) if (r.land === "UA") { const b = r.buren.find((x) => s.regios[x]?.land === "RU"); if (b) return [r.id, b]; } return ["", ""]; })();
    const op = losOp(s, "UA", { type: "aanval", van, naar, divisies: 9999 })!;
    const v = op.orders[0]!;
    expect(v.type === "aanval" && v.divisies > 0 && v.divisies < 9999).toBe(true);
    expect(validate(s, "UA", v).ok).toBe(true);
  });

  it("een bevel dat al kan, hoeft niet opgelost te worden", () => {
    const s = scenario2026("NL");
    expect(losOp(s, "NL", { type: "belasting", soort: "btw", tarief: 0.22 })).toBeNull();
  });
});

import { stappenplannen } from "../engine/orders/oplossen.js";

describe("stappenplannen", () => {
  it("dure belastingstap: keuze uit nu-deels, gespreid plan en wachten", () => {
    const s = scenario2026("NL");
    const o = { type: "belasting" as const, soort: "btw" as const, tarief: 0.3 };
    const p = stappenplannen(s, "NL", o);
    const ids = p.map((x) => x.id);
    expect(ids).toContain("nu");
    expect(ids).toContain("gespreid");
    expect(ids).toContain("wachten");
    const g = p.find((x) => x.id === "gespreid")!;
    expect(g.stappen.length).toBeGreaterThanOrEqual(2);
    const laatste = g.stappen.at(-1)!.order;
    expect(laatste.type === "belasting" && Math.abs(laatste.tarief - 0.3) < 1e-6).toBe(true);
    // Stappen lopen op in de tijd.
    for (let i = 1; i < g.stappen.length; i++) expect(g.stappen[i]!.over).toBeGreaterThan(g.stappen[i - 1]!.over);
  });

  it("wet over meerdere niveaus: één niveau per keer", () => {
    const s = scenario2026("NL");
    s.landen.NL!.metrics.politiekKapitaal = 2;
    const p = stappenplannen(s, "NL", { type: "wet", wet: "dienstplicht", niveau: "algemeen" });
    const g = p.find((x) => x.id === "gespreid");
    expect(g?.stappen.map((x) => x.order.type === "wet" && x.order.niveau)).toEqual(["beperkt", "algemeen"]);
  });

  it("ruimte maken: andere bevelen schrappen", () => {
    const s = scenario2026("NL");
    const wachtrij = [{ type: "verklaring" as const, soort: "neutraliteit" as const, tekst: "x" }, { type: "embargo" as const, doel: "RU", aan: false }, { type: "embargo" as const, doel: "BY", aan: false }];
    const p = stappenplannen(s, "NL", { type: "embargo", doel: "IR", aan: false }, wachtrij);
    const r = p.find((x) => x.id === "ruimte");
    expect(r?.schrap?.length).toBeGreaterThan(0);
  });
});
