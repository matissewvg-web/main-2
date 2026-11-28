// Zet de compacte tabel van de rest van de wereld om in volledige landrijen. Wat de tabel niet
// geeft (groei, belastingen, uitgaven, sectoren ...) volgt uit het inkomen per hoofd.

import type { GovType, Rating } from "../engine/core/types.js";
import type { EuropaRij } from "./europa2026.js";
import data from "./provincies.json" with { type: "json" };
import { OLIELANDEN, REST } from "./wereldrest-data.js";

const HOOFDSTAD_DETAIL: Record<string, string> = {
  BR: "BR-DF", CA: "CA-ON", MX: "MX-DIF", AU: "AU-ACT", ID: "ID-JK", SA: "SA-01", AR: "AR-C", ZA: "ZA-GT", KR: "KR-11",
  EG: "EG-C", NG: "NG-FC", PK: "PK-IS", KZ: "KZ-AST", IQ: "IQ-BG", SY: "SY-DI", IL: "IL-JM",
};
const ALGEMENE_DIENSTPLICHT = new Set(["KR", "KP", "IL", "SG", "TW", "EG", "ER", "IR", "SY", "CU", "VN"]);
/** Grote werkloosheid waar het echt structureel is; anders 6%. */
const WERKLOOS: Record<string, number> = { ZA: 32, ES: 10.5, NA: 20, BW: 24, LS: 25, SZ: 33, AM: 13, GE: 14, JO: 21, IQ: 15, TN: 16, MA: 13, DZ: 12, EG: 7, BR: 6.5, CO: 9, AR: 7, SA: 7.5, IL: 3, KR: 2.8, JP: 2.5, TH: 1, MX: 2.8, CA: 6.8, AU: 4.2, NZ: 5.2 };

const PROV = data as { id: string; land: string; lon: number; lat: number }[];

function hash(t: string): number {
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return h;
}

const SCHULDRENTE: Record<string, number> = { AAA: 2.5, AA: 3, A: 3.5, BBB: 4.5, BB: 6, B: 8, CCC: 12, D: 15 };

export const REST_RIJEN: EuropaRij[] = REST.map(([, id, naam, bbp, bev, reg, rating, schuld, inflatie, defensie, detail, terrein]) => {
  const perHoofd = (bbp * 1000) / Math.max(0.01, bev); // USD per persoon
  const rijk = perHoofd > 20000;
  const arm = perHoofd < 5000;
  const olie = OLIELANDEN.has(id);
  const regering: GovType = reg === "d" ? "democratie" : reg === "h" ? "hybride" : "autocratie";
  const sectoren: [number, number, number, number] = olie ? [0.04, 0.22, 0.44, 0.3] : rijk ? [0.02, 0.25, 0.71, 0.02] : arm ? [0.22, 0.2, 0.48, 0.1] : [0.08, 0.28, 0.56, 0.08];
  const hoofdstad = HOOFDSTAD_DETAIL[id] ?? `${id}-0`;
  const p = PROV.find((x) => x.id === hoofdstad) ?? PROV.find((x) => x.land === id);
  const defBn = (bbp * defensie) / 100;
  const divisies = Math.round(Math.min(150, defBn * 0.6 + bev * 0.12, bev * 2));
  return {
    id, naam, regering, munt: "eigen", bbp, sectoren,
    groei: rijk ? 1.8 : arm ? 4.5 : 3.3,
    schuld, tekort: 3, uitgaven: rijk ? 38 : arm ? 20 : 28, defensie, inflatie, basisrente: 1, schuldrente: SCHULDRENTE[rating] ?? 6,
    rating: rating as Rating,
    belasting: rijk ? [0.33, 0.22, 0.18, 0.04] : arm ? [0.12, 0.25, 0.12, 0.12] : [0.2, 0.25, 0.15, 0.08],
    stabiliteit: reg === "d" ? 55 : reg === "h" ? 45 : 50,
    legitimiteit: reg === "d" ? 55 : reg === "h" ? 45 : 40,
    oorlogssteun: 35,
    pers: reg === "d" ? "vrij" : reg === "h" ? "beperkt" : "staatsmedia",
    dienstplicht: ALGEMENE_DIENSTPLICHT.has(id) ? "algemeen" : "vrijwillig",
    handel: rijk ? "vrijhandel" : "beschermd",
    werkloos: WERKLOOS[id] ?? 6,
    vergrijzing: rijk ? 0.6 : arm ? 0.15 : 0.4,
    reputatie: reg === "d" ? 60 : reg === "h" ? 50 : 40,
    vloot: Math.round(defBn * 0.3),
    divisies,
    milFab: Math.round(defBn / 8),
    openheid: 0.6,
    verkiezing: reg === "a" ? null : [6 + (hash(id) % 42), 48],
    eu: false,
    navo: id === "CA",
    hoofdstad,
    coord: [p?.lon ?? 0, p?.lat ?? 0],
    bevolking: bev,
    terrein,
    infra: rijk ? 5 : arm ? 2 : 3,
    isoNum: "",
    ...(olie ? { olieExtra: Math.round(bbp * 0.03) } : {}),
    slaper: true,
  } satisfies EuropaRij;
});

import { EUROPA } from "./europa2026.js";
/** Alle landen buiten de oorspronkelijke 14: Europa plus de rest van de wereld. */
export const EXTRA: EuropaRij[] = [...EUROPA, ...REST_RIJEN];
