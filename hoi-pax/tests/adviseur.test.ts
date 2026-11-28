import { describe, expect, it } from "vitest";
import { computerOrders } from "../engine/ai/regels.js";
import { adviseer, netjes } from "../engine/gesprek/adviseur.js";
import { validate } from "../engine/orders/orders.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";

describe("adviseur", () => {
  it("neutraliteit: nette verklaring en een plan met acties", () => {
    const s = scenario2026("NL");
    const a = adviseer(s, "NL", "ik verklaar absolute neutrality en verklaar dat ik niks te maken heb met oorlog of sancties");
    expect(a.herkend).toContain("neutraliteit");
    expect(a.verklaring).toContain("De regering van Nederland verklaart");
    expect(a.verklaring).toContain("neutraliteit");
    const soorten = a.plan.map((p) => p.order.type);
    expect(soorten).toContain("verklaring");
    expect(soorten).toContain("embargo"); // eigen sancties opheffen
    // Allianties verbreken is optioneel (kost reputatie) en er staat een waarschuwing bij.
    expect(a.plan.filter((p) => p.order.type === "verbreek").every((p) => p.optioneel)).toBe(true);
    expect(a.let_op.length).toBeGreaterThan(0);
    for (const p of a.plan) expect(validate(s, "NL", p.order).ok, JSON.stringify(p.order)).toBe(true);
  });

  it("de verklaring heeft een diplomatieke rekening", () => {
    let s = scenario2026("NL");
    const voorDE = s.landen.DE!.relaties.NL!.vertrouwen;
    const voorRU = s.landen.RU!.relaties.NL!.angst;
    const a = adviseer(s, "NL", "wij zijn neutraal");
    const o = a.plan.find((p) => p.order.type === "verklaring")!.order;
    s = resolveTurn(s, { ...computerOrders(s, "NL"), NL: [o] }).state;
    expect(s.landen.DE!.relaties.NL!.vertrouwen).toBeLessThan(voorDE); // bondgenoot teleurgesteld
    expect(s.landen.RU!.relaties.NL!.angst).toBeLessThan(voorRU); // minder dreiging
  });

  it("steun en veroordeling met landnamen", () => {
    const s = scenario2026("NL");
    const a = adviseer(s, "NL", "wij steunen Oekraïne");
    expect(a.plan.some((p) => p.order.type === "verklaring" && "doel" in p.order && p.order.doel === "UA")).toBe(true);
    const b = adviseer(s, "NL", "ik veroordeel de russische agressie");
    expect(b.plan.some((p) => p.order.type === "verklaring" && "doel" in p.order && p.order.doel === "RU")).toBe(true);
  });

  it("onbekende tekst: alleen netjes gemaakt", () => {
    const s = scenario2026("NL");
    const a = adviseer(s, "NL", "gwn een mooie dag voor ons land");
    expect(a.plan).toHaveLength(0);
    expect(netjes("gwn een mooie dag")).toBe("Gewoon een mooie dag.");
  });
});
