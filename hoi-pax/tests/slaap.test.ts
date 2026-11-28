import { describe, expect, it } from "vitest";
import { computerOrders } from "../engine/ai/regels.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";

describe("hele wereld met slapende landen", () => {
  it("bijna 200 landen, de rest van de wereld slaapt bij de start", () => {
    const s = scenario2026("NL");
    expect(Object.keys(s.landen).length).toBeGreaterThan(190);
    expect(s.landen.BR!.slaapt).toBe(true);
    expect(s.landen.DE!.slaapt).toBeFalsy();
  });

  it("een slapend land groeit alleen met zijn trend en blijft verder stil", () => {
    let s = scenario2026("NL");
    const voor = s.landen.BR!;
    for (let i = 0; i < 3; i++) s = resolveTurn(s, computerOrders(s, "NL")).state;
    const na = s.landen.BR!;
    expect(na.slaapt).toBe(true);
    expect(bbpTotaal(na)).toBeGreaterThan(bbpTotaal(voor));
    expect(na.metrics.kas).toBe(voor.metrics.kas);
    expect(na.metrics.stabiliteit).toBe(voor.metrics.stabiliteit);
  });

  it("contact maakt wakker, en na twee jaar zonder contact slaapt het weer", () => {
    let s = scenario2026("NL");
    s = resolveTurn(s, { ...computerOrders(s, "NL"), NL: [{ type: "gesprek", met: "BR", overtuiging: 0, samenvatting: "kennismaking" }] }).state;
    expect(s.landen.BR!.slaapt).toBe(false);
    for (let i = 0; i < 25; i++) s = resolveTurn(s, computerOrders(s, "NL")).state;
    expect(s.landen.BR!.slaapt).toBe(true);
  });

  it("wie je speelt, slaapt nooit", () => {
    let s = scenario2026("BR");
    expect(s.landen.BR!.slaapt).toBe(false);
    s = resolveTurn(s, computerOrders(s, "BR")).state;
    expect(s.landen.BR!.slaapt).toBe(false);
  });
});
