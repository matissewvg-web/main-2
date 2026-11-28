// Beleidssignalen: hoeveel het beleid van een land afwijkt van zijn startbeleid.
// Effecten worden altijd ten opzichte van de start gemeten, zodat een land dat niets
// verandert in evenwicht blijft en elk verschil een aanwijsbare oorzaak heeft.

import { LAWS, type Country, type LawKind, type Sector, type TaxKind } from "./core/types.js";

/** Welk deel van het bbp de belastbare basis is (vóór ijking per land). */
export const TAX_BASE: Record<TaxKind, number> = {
  inkomen: 0.42,
  vennootschap: 0.12,
  btw: 0.4,
  invoer: 0.15,
};

export const TAX_LIMITS: Record<TaxKind, number> = { inkomen: 0.6, vennootschap: 0.5, btw: 0.35, invoer: 0.6 };
export const SPEND_LIMIT_DEFENSIE = 0.4;
export const SPEND_LIMIT_OTHER = 0.35;

export function belastingdruk(c: Country, basis = false): number {
  const rates = basis ? c.basis.belasting : c.belasting;
  let d = 0;
  for (const k of Object.keys(TAX_BASE) as TaxKind[]) d += rates[k] * TAX_BASE[k];
  return d;
}

export function lawIndex(kind: LawKind, level: string): number {
  return (LAWS[kind] as readonly string[]).indexOf(level);
}

/** Stappen tussen huidige wet en startwet (positief = strenger/meer oorlog/meer bescherming). */
export function lawShift(c: Country, kind: LawKind): number {
  return lawIndex(kind, c.wetten[kind]) - lawIndex(kind, c.basis.wetten[kind]);
}

/** Groei-effect van de economiewet per sector, %-punt per jaar (absoluut, per niveau). */
const ECONOMY_LAW_GROWTH: Record<string, Partial<Record<Sector, number>>> = {
  vrede: {},
  gedeeltelijke_mobilisatie: { industrie: 1, diensten: -0.8 },
  oorlogseconomie: { industrie: 2.5, diensten: -2, landbouw: -0.5 },
  totale_oorlog: { industrie: 4, diensten: -5, landbouw: -1.5 },
};

const TRADE_LAW_GROWTH: Record<string, number> = { vrijhandel: 0, beschermd: -0.6, autarkie: -2.5 };
const CONSCRIPTION_GROWTH: Record<string, number> = { vrijwillig: 0, beperkt: -0.2, algemeen: -0.7 };

export function lawGrowth(c: Country, s: Sector): { wet: LawKind; delta: number }[] {
  const out: { wet: LawKind; delta: number }[] = [];
  const eco = (ECONOMY_LAW_GROWTH[c.wetten.economie]?.[s] ?? 0) - (ECONOMY_LAW_GROWTH[c.basis.wetten.economie]?.[s] ?? 0);
  if (eco !== 0) out.push({ wet: "economie", delta: eco });
  const trade = (TRADE_LAW_GROWTH[c.wetten.handel] ?? 0) - (TRADE_LAW_GROWTH[c.basis.wetten.handel] ?? 0);
  if (trade !== 0) out.push({ wet: "handel", delta: trade });
  if (s === "diensten" || s === "industrie") {
    const dp = (CONSCRIPTION_GROWTH[c.wetten.dienstplicht] ?? 0) - (CONSCRIPTION_GROWTH[c.basis.wetten.dienstplicht] ?? 0);
    if (dp !== 0) out.push({ wet: "dienstplicht", delta: dp });
  }
  return out;
}

export const LAW_LABEL: Record<LawKind, string> = {
  economie: "economiewet",
  pers: "perswet",
  dienstplicht: "dienstplicht",
  handel: "handelswet",
  centralebank: "centralebankwet",
};
