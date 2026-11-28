import { describe, expect, it } from "vitest";
import { computerOrders } from "../engine/ai/regels.js";
import { validate } from "../engine/orders/orders.js";
import { planAanvallen } from "../engine/military/war.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";
import { naarSave, uitSave } from "../engine/core/save.js";

describe("frontplannen (HoI4-stijl)", () => {
  it("een plan kiest aanvallen langs het front en blijft dat elke maand doen", () => {
    let s = scenario2026("UA");
    const o = { type: "frontplan" as const, tegen: "RU", divisies: 36 };
    expect(validate(s, "UA", o).ok).toBe(true);
    const a = planAanvallen(s, { land: "UA", tegen: "RU", divisies: 36 });
    expect(a.length).toBe(3);
    expect(a.reduce((x, y) => x + y.divisies, 0)).toBe(36);
    for (const x of a) expect(s.regios[x.naar]!.land).toBe("RU");
    s = resolveTurn(s, { ...computerOrders(s, "UA"), UA: [o] }).state;
    expect(s.frontplannen).toHaveLength(1);
    s = resolveTurn(s, computerOrders(s, "UA")).state;
    const plan = s.frontorders.filter((f) => f.land === "UA" && f.plan);
    expect(plan.length).toBeGreaterThan(0);
  });

  it("speerpunt trekt de aanvallen naar het doel", () => {
    const s = scenario2026("UA");
    const zonder = planAanvallen(s, { land: "UA", tegen: "RU", divisies: 12 });
    const met = planAanvallen(s, { land: "UA", tegen: "RU", divisies: 12, doel: "UA-43" });
    expect(met[0]!.naar).not.toBe("");
    const d = (id: string) => Math.hypot(s.regios[id]!.lon - s.regios["UA-43"]!.lon, s.regios[id]!.lat - s.regios["UA-43"]!.lat);
    expect(d(met[0]!.naar)).toBeLessThanOrEqual(d(zonder[0]!.naar));
  });

  it("geen plan tegen een land waarmee je geen oorlog hebt", () => {
    const s = scenario2026("PL");
    expect(validate(s, "PL", { type: "frontplan", tegen: "DE", divisies: 5 }).ok).toBe(false);
  });

  it("oude saves (versie 2) laden nog", () => {
    const s = scenario2026("NL");
    const save = JSON.parse(naarSave(s, "x"));
    save.versie = 2;
    delete save.state.frontplannen;
    expect(uitSave(JSON.stringify(save)).frontplannen).toEqual([]);
  });
});
