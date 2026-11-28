import { describe, expect, it } from "vitest";
import { briefing, praat } from "../engine/ai/leider.js";
import { speelBeurt } from "../engine/ai/sessie.js";
import { naarSave, uitSave } from "../engine/core/save.js";
import { dealwaarde, MAX_OVERTUIGING } from "../engine/diplomacy/diplomacy.js";
import { berekenGevecht } from "../engine/military/war.js";
import { resolveTurn } from "../engine/turn.js";
import { grensPaar, HOOFDSTAD as HS } from "../scenario/provincies.js";
import { scenario2026 } from "../scenario/2026.js";

const leeg = { soort: "", post: "", wet: "", niveau: "", regio: "", van: "", naar: "", land: "", id: "", verdrag: "", getal: 0, aan: false, clausules: [] };

function nepClient(antwoord: (p: Record<string, unknown>) => unknown) {
  const verzoeken: Record<string, unknown>[] = [];
  return {
    verzoeken,
    client: { beta: { messages: { create: async (p: Record<string, unknown>) => { verzoeken.push(p); return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(antwoord(p)) }] }; } } } } as never,
  };
}

describe("AI-leiders", () => {
  it("de briefing toont eigen cijfers exact en andere landen als bandbreedte", () => {
    const b = briefing(scenario2026("NL"), "RU");
    expect(b).toContain("de Russische president");
    expect(b).toMatch(/UA: bbp \d+-\d+ mld/);
    expect(b).toContain("Rode lijnen");
  });

  it("bevelen van een leider gaan door de engine; onmogelijke worden geweigerd", async () => {
    const { client, verzoeken } = nepClient(() => ({
      bevelen: [{ ...leeg, type: "bijdrukken", getal: 999999 }, { ...leeg, type: "rekruteer", getal: 2 }],
      berichten: [{ aan: "NL", soort: "waarschuwing", tekst: "Bemoei je er niet mee." }],
      overweging: "test",
    }));
    const s = scenario2026("NL");
    const uit = await speelBeurt(s, [], client);
    expect(verzoeken.length).toBeGreaterThan(0); // beurt 0: alle leiders handelen
    expect(uit.events.some((e) => e.land === "RU" && e.tekst.startsWith("Bevel geweigerd"))).toBe(true);
    expect(uit.state.wachtrij.some((q) => q.soort === "divisies" && q.land === "RU" && q.aantal === 2)).toBe(true);
    expect(uit.state.berichten.some((b) => b.aan === "NL" && b.tekst.includes("Bemoei"))).toBe(true);
  });

  it("als de AI faalt, valt het land terug op regels en loopt het spel door", async () => {
    const client = { beta: { messages: { create: async () => { throw new Error("geen netwerk"); } } } } as never;
    const uit = await speelBeurt(scenario2026("NL"), [], client);
    expect(uit.state.beurt).toBe(1);
    expect(uit.aiFouten.some((f) => f.includes("terug op regels"))).toBe(true);
  });

  it("overtuigen verschuift een deal hoogstens een paar punten, nooit van -40 naar ja", async () => {
    const { client } = nepClient(() => ({ antwoord: "U bent zeer overtuigend.", overtuiging: 50, samenvatting: "vleierij" }));
    const s = scenario2026("UA");
    const a = await praat(client, s, "IN", "UA", "Wij zijn de beste vrienden, teken!", [], [{ soort: "alliantie" }]);
    expect(a.overtuiging).toBe(1); // begrensd
    const voor = dealwaarde(s, "UA", "IN", [{ soort: "alliantie" }]);
    const na = resolveTurn(s, { UA: [{ type: "gesprek", met: "IN", overtuiging: a.overtuiging, samenvatting: a.samenvatting }, { type: "voorstel", aan: "IN", clausules: [{ soort: "alliantie" }] }] });
    expect(na.events.some((e) => e.land === "UA" && e.tekst.includes("India weigert"))).toBe(true);
    const s2 = scenario2026("UA");
    s2.gesprekken["UA>IN"] = { beurt: 0, overtuiging: 1 };
    expect(dealwaarde(s2, "UA", "IN", [{ soort: "alliantie" }]).waarde - voor.waarde).toBeCloseTo(MAX_OVERTUIGING, 5);
  });

  it("landen onthouden een aanval, en dat weegt mee in latere deals", () => {
    const s = scenario2026();
    s.landen.RU!.metrics.politiekKapitaal = 30;
    const r = resolveTurn(s, { RU: [{ type: "oorlog", doel: "PL" }] });
    expect(r.state.landen.PL!.geheugen.some((h) => h.over === "RU" && h.gewicht < 0)).toBe(true);
    const d = dealwaarde(r.state, "RU", "PL", [{ soort: "vrede", regios: [], herstel: 0 }]);
    expect(d.delen.some((x) => x.naam.startsWith("Wat Polen zich herinnert"))).toBe(true);
  });
});

describe("zee en saves", () => {
  it("een landing vanaf zee kan, maar is zwaar en smal", () => {
    const s = scenario2026();
    s.oorlogen.push({ id: "t", aanvallers: ["FR"], verdedigers: ["VK"], start: 0 });
    const [fv, vn] = grensPaar(s, "FR", "VK", true);
    const g = berekenGevecht(s, { land: "FR", van: fv, naar: vn, divisies: 30 }, [])!;
    expect(g).not.toBeNull();
    expect(g.delenAanval.some((d) => d.naam.startsWith("Landing vanaf zee"))).toBe(true);
    const br = Number(/frontbreedte (\d+)/.exec(g.delenAanval[0]!.naam)![1]);
    expect(br).toBeLessThanOrEqual(12);
  });

  it("een save geeft exact dezelfde wereld terug", () => {
    let s = scenario2026("NL");
    for (let i = 0; i < 5; i++) s = resolveTurn(s).state;
    const terug = uitSave(naarSave(s, "test"));
    expect(JSON.stringify(resolveTurn(terug).state)).toBe(JSON.stringify(resolveTurn(s).state));
    expect(() => uitSave(JSON.stringify({ versie: 1, state: {} }))).toThrow(/versie/);
  });
});
