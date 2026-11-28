import { describe, expect, it } from "vitest";
import { antwoordOffline, kiesUitTekst, voorstelUitTekst } from "../engine/gesprek/chat.js";
import { dealwaarde } from "../engine/diplomacy/diplomacy.js";
import { scenario2026 } from "../scenario/2026.js";

const staking = [
  { id: "toegeven", label: "Toegeven aan de looneisen", uitleg: "" },
  { id: "onderhandelen", label: "Onderhandelen", uitleg: "" },
  { id: "onderdrukken", label: "De staking verbieden", uitleg: "" },
  { id: "niets", label: "Niets doen", uitleg: "" },
];

describe("chat zonder vaste opties", () => {
  it("herkent een keuze in vrije tekst", () => {
    expect(kiesUitTekst(staking, "Nodig de vakbonden uit aan tafel, we zoeken een compromis").optie).toBe("onderhandelen");
    expect(kiesUitTekst(staking, "Verbied die staking, stuur de politie").optie).toBe("onderdrukken");
    expect(kiesUitTekst(staking, "Geef ze hun loonsverhoging maar").optie).toBe("toegeven");
    expect(kiesUitTekst(staking, "We wachten het af").optie).toBe("niets");
  });

  it("ontkenning telt niet als keuze", () => {
    const i = kiesUitTekst(staking, "We gaan de staking zeker niet verbieden, laten we overleggen");
    expect(i.optie).toBe("onderhandelen");
  });

  it("onzin geeft geen keuze", () => {
    expect(kiesUitTekst(staking, "Wat is het weer vandaag?").optie).toBeNull();
  });

  it("'ja' matcht niet in 'jaar'", () => {
    const o = [{ id: "tekenen", label: "Tekenen", uitleg: "" }, { id: "weigeren", label: "Weigeren", uitleg: "" }];
    expect(kiesUitTekst(o, "Over een jaar misschien").optie).toBeNull();
  });

  it("leest clausules uit een zin", () => {
    const s = scenario2026("NL");
    const c = voorstelUitTekst(s, "NL", "NO", "Zullen we een handelsverdrag sluiten? Ik leg er 2 miljard bij.");
    expect(c.map((x) => x.soort).sort()).toEqual(["geld", "handelsverdrag"]);
  });

  it("al bondgenoten: geen voorstel, wel uitleg", () => {
    const s = scenario2026("NL");
    const a = antwoordOffline(s, "NO", "NL", "Wij willen een alliantie");
    expect(a.voorstel).toBeNull();
    expect(a.antwoord).toContain("al bondgenoten");
  });

  it("het antwoord klopt met de dealwaarde (offline)", () => {
    const s = scenario2026("NL");
    for (const ander of ["IE", "CH", "BY", "RS", "CN", "AT"]) {
      const a = antwoordOffline(s, ander, "NL", "Wij willen een alliantie");
      expect(a.voorstel).not.toBeNull();
      const d = dealwaarde(s, "NL", ander, a.voorstel!.clausules);
      expect(a.voorstel!.akkoord).toBe(d.redenen.length === 0 && d.waarde >= d.drempel);
    }
  });

  it("elk Europees land bestaat en heeft een hoofdstad", () => {
    const s = scenario2026("NL");
    expect(Object.keys(s.landen).length).toBeGreaterThanOrEqual(47);
    for (const id of Object.keys(s.landen)) expect(Object.values(s.regios).some((r) => r.kern === id && r.hoofdstad)).toBe(true);
  });
});
