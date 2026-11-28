import { describe, expect, it } from "vitest";
import { context, naarOrder, SCHEMA, vertaal, verwerkJson, type Vlak } from "../engine/ai/vertaler.js";
import { validate } from "../engine/orders/orders.js";
import { scenario2026 } from "../scenario/2026.js";

const leeg: Vlak = { type: "belasting", soort: "", post: "", wet: "", niveau: "", regio: "", van: "", naar: "", land: "", id: "", verdrag: "", getal: 0, aan: false, clausules: [] };

describe("vertaler", () => {
  it("zet vlakke bevelen om naar engine-orders", () => {
    expect(naarOrder({ ...leeg, type: "belasting", soort: "btw", getal: 23 })).toEqual({ type: "belasting", soort: "btw", tarief: 0.23 });
    expect(naarOrder({ ...leeg, type: "aanval", van: "RU-WEST", naar: "UA-KYIV", getal: 40 })).toEqual({ type: "aanval", van: "RU-WEST", naar: "UA-KYIV", divisies: 40 });
    expect(naarOrder({ ...leeg, type: "voorstel", land: "TR", clausules: [{ soort: "nonagressie", bedrag: 0, regios: [] }, { soort: "geld", bedrag: 5, regios: [] }] }))
      .toEqual({ type: "voorstel", aan: "TR", clausules: [{ soort: "nonagressie" }, { soort: "geld", bedrag: 5 }] });
    expect(typeof naarOrder({ ...leeg, type: "belasting", soort: "zielenbelasting", getal: 5 })).toBe("string");
  });

  it("de engine blijft rechter: een vertaald maar onmogelijk bevel wordt geweigerd", () => {
    const v = verwerkJson({ bevelen: [{ ...leeg, type: "bijdrukken", getal: 5000 }], onbegrepen: ["kernfusie uitvinden: geen bevel in de catalogus"], vraag: "" });
    expect(v.onbegrepen).toHaveLength(1);
    const chk = validate(scenario2026(), "DE", v.bevelen[0]!);
    expect(chk.ok).toBe(false);
  });

  it("stuurt een strikt schema en de context mee, en verwerkt het antwoord", async () => {
    let verzoek: Record<string, unknown> = {};
    const nep = {
      beta: {
        messages: {
          create: async (p: Record<string, unknown>) => {
            verzoek = p;
            return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ bevelen: [{ ...leeg, type: "belasting", soort: "btw", getal: 23 }], onbegrepen: [], vraag: "" }) }] };
          },
        },
      },
    };
    const v = await vertaal(nep as never, scenario2026(), "NL", "btw 2 punt omhoog");
    expect(v.bevelen).toEqual([{ type: "belasting", soort: "btw", tarief: 0.23 }]);
    const cfg = verzoek.output_config as { format: { type: string; schema: unknown } };
    expect(cfg.format.type).toBe("json_schema");
    expect(cfg.format.schema).toBe(SCHEMA);
    expect(JSON.stringify(verzoek.messages)).toContain("NL-RANDSTAD");
  });

  it("de context noemt geen verborgen cijfers van andere landen", () => {
    const c = context(scenario2026(), "NL");
    expect(c).not.toMatch(/divisies/);
    expect(c).toContain("btw 21.0");
  });
});
