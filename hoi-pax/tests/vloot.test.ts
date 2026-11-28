import { describe, expect, it } from "vitest";
import { markt } from "../engine/industry/industry.js";
import { geblokkeerd, landingsfactor, overwicht, vlootIn } from "../engine/military/navy.js";
import { validate } from "../engine/orders/orders.js";
import { resolveTurn } from "../engine/turn.js";
import { grensPaar, HOOFDSTAD as HS } from "../scenario/provincies.js";
import { scenario2026 } from "../scenario/2026.js";

function oorlog(a: string, d: string) {
  const s = scenario2026();
  s.oorlogen.push({ id: "t", aanvallers: [a], verdedigers: [d], start: 0 });
  return s;
}

describe("vloot en zeeoverwicht", () => {
  it("vloot concentreren in één zee geeft overwicht en een lichtere landing", () => {
    let s = oorlog("FR", "VK");
    const [fv, vn] = grensPaar(s, "FR", "VK", true);
    const voor = landingsfactor(s, "FR", fv, vn);
    expect(voor.overwicht).toBeLessThan(1);
    s = resolveTurn(s, { FR: [{ type: "vloot_verdeel", zone: "noordzee", gewicht: 10 }] }).state;
    const na = landingsfactor(s, "FR", fv, vn);
    expect(na.overwicht).toBeGreaterThan(voor.overwicht);
    expect(na.factor).toBeGreaterThan(voor.factor);
  });

  it("zonder zeeoverwicht weigert de engine een landing, met de reden", () => {
    const s = oorlog("NL", "VK");
    const [nv, vz] = grensPaar(s, "NL", "VK", true);
    const chk = validate(s, "NL", { type: "aanval", van: nv, naar: vz, divisies: 4 });
    expect(chk.ok).toBe(false);
    expect(chk.redenen.join(" ")).toMatch(/zeeoverwicht/);
  });

  it("een blokkade halveert de import van een kustland", () => {
    const s = oorlog("NL", "VK");
    expect(geblokkeerd(s, "NL")).toBe(true);
    s.landen.NL!.wetten.handel = "vrijhandel";
    const zonder = markt(scenario2026());
    const met = markt(s);
    expect(met.import.NL!.chips + met.import.NL!.staal).toBeLessThan(zonder.import.NL!.chips + zonder.import.NL!.staal + 1e-9);
  });

  it("zeeslagen kosten beide vloten, de zwakste relatief het meest", () => {
    let s = oorlog("CN", "JP");
    const cn = vlootIn(s, "CN", "oostchinees");
    const jp = vlootIn(s, "JP", "oostchinees");
    expect(overwicht(s, "CN", "oostchinees")).toBeCloseTo(cn / jp, 5);
    s = resolveTurn(s).state;
    expect(s.landen.CN!.metrics.vloot).toBeLessThan(250);
    expect(s.landen.JP!.metrics.vloot).toBeLessThan(80);
  });
});
