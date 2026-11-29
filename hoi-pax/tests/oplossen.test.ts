import { describe, expect, it } from "vitest";
import { losOp } from "../engine/orders/oplossen.js";
import { validate } from "../engine/orders/orders.js";
import { scenario2026 } from "../scenario/2026.js";

describe("auto-oplossing", () => {

  it("handelsverdrag met embargo: eerst het embargo regelen", () => {
    const s = scenario2026("NL");
    const o = { type: "voorstel" as const, aan: "RU", clausules: [{ soort: "handelsverdrag" as const }] };
    const op = losOp(s, "NL", o)!;
    expect(op.orders[0]).toEqual({ type: "embargo", doel: "RU", aan: false });
  });


  it("te veel divisies in een aanval: zoveel als er zijn", () => {
    const s = scenario2026("UA");
    const [van, naar] = (() => { for (const r of Object.values(s.regios)) if (r.land === "UA") { const b = r.buren.find((x) => s.regios[x]?.land === "RU"); if (b) return [r.id, b]; } return ["", ""]; })();
    const op = losOp(s, "UA", { type: "aanval", van, naar, divisies: 9999 })!;
    const v = op.orders[0]!;
    expect(v.type === "aanval" && v.divisies > 0 && v.divisies < 9999).toBe(true);
    expect(validate(s, "UA", v).ok).toBe(true);
  });

  it("te weinig politiek kapitaal is geen blokkade meer: niets op te lossen", () => {
    const s2 = scenario2026("NL");
    expect(losOp(s2, "NL", { type: "belasting", soort: "btw", tarief: 0.3 })).toBeNull();
    expect(stappenplannen(s2, "NL", { type: "belasting", soort: "btw", tarief: 0.3 })).toEqual([]);
  });

  it("een bevel dat al kan, hoeft niet opgelost te worden", () => {
    const s = scenario2026("NL");
    expect(losOp(s, "NL", { type: "belasting", soort: "btw", tarief: 0.22 })).toBeNull();
  });
});

import { stappenplannen } from "../engine/orders/oplossen.js";


