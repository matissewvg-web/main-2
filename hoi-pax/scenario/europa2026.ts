// De overige Europese landen bij de start (januari 2026). Afgeronde schattingen rond eind 2025
// (IMF, Eurostat, SIPRI, kredietbeoordelaars), geen officiële cijfers. Eén gebiedssjabloon per land:
// de echte provincies erven daar terrein, infra en gewicht van.
// Grondstoffen zijn zo gezet dat elk land zijn eigen behoefte dekt (Noorwegen exporteert olie),
// zodat de toevoeging de wereldmarkt van de grote landen niet verstoort.

import type { GovType, Laws, Rating, Terrain } from "../engine/core/types.js";

export interface EuropaRij {
  id: string;
  naam: string;
  regering: GovType;
  munt: "eigen" | "euro";
  bbp: number;
  sectoren: [number, number, number, number];
  groei: number;
  schuld: number;
  tekort: number;
  uitgaven: number;
  defensie: number;
  inflatie: number;
  basisrente: number;
  schuldrente: number;
  rating: Rating;
  belasting: [number, number, number, number];
  stabiliteit: number;
  legitimiteit: number;
  oorlogssteun: number;
  pers: Laws["pers"];
  dienstplicht: Laws["dienstplicht"];
  handel: Laws["handel"];
  werkloos: number;
  vergrijzing: number;
  reputatie: number;
  vloot: number;
  divisies: number;
  milFab: number;
  openheid: number;
  verkiezing: [number, number] | null;
  eu: boolean;
  navo: boolean;
  hoofdstad: string;
  coord: [number, number];
  bevolking: number;
  terrein: Terrain;
  infra: number;
  isoNum: string;
  olieExtra?: number;
  /** Slapend land: rekent pas volledig mee als het in beeld komt. */
  slaper?: boolean;
}

type T = [
  id: string, naam: string, regering: GovType, munt: "eigen" | "euro", bbp: number, sectoren: [number, number, number, number], groei: number,
  schuld: number, tekort: number, uitgaven: number, defensie: number, inflatie: number, basisrente: number, schuldrente: number, rating: Rating,
  belasting: [number, number, number, number], stabiliteit: number, legitimiteit: number, oorlogssteun: number,
  pers: Laws["pers"], dienstplicht: Laws["dienstplicht"], handel: Laws["handel"],
  werkloos: number, vergrijzing: number, reputatie: number, vloot: number, divisies: number, milFab: number, openheid: number,
  verkiezing: [number, number] | null, eu: boolean, navo: boolean, hoofdstad: string, coord: [number, number], bevolking: number, terrein: Terrain, infra: number, isoNum: string, olieExtra?: number,
];

const D: GovType = "democratie";
const S = [0.02, 0.22, 0.74, 0.02] as [number, number, number, number];

const TABEL: T[] = [
  ["ES", "Spanje", D, "euro", 1850, [0.03, 0.2, 0.76, 0.01], 2.2, 101, 2.8, 45, 1.3, 2.7, 0.3, 2.2, "A", [0.38, 0.25, 0.21, 0.04], 50, 55, 25, "vrij", "vrijwillig", "vrijhandel", 10.5, 0.6, 65, 25, 10, 2, 0.65, [18, 48], true, true, "ES-M", [-3.7, 40.4], 48, "berg", 4, "724"],
  ["IT", "Italië", D, "euro", 2400, [0.02, 0.24, 0.73, 0.01], 0.6, 135, 3.0, 50, 1.5, 1.6, 0.8, 2.9, "BBB", [0.4, 0.24, 0.22, 0.04], 55, 55, 25, "vrij", "vrijwillig", "vrijhandel", 6.0, 0.9, 60, 45, 12, 3, 0.6, [20, 60], true, true, "IT-RM", [12.5, 41.9], 59, "berg", 4, "380"],
  ["PT", "Portugal", D, "euro", 320, [0.02, 0.2, 0.76, 0.02], 2.0, 92, -0.3, 43, 1.6, 2.3, 0.4, 2.3, "A", [0.35, 0.21, 0.23, 0.04], 55, 55, 25, "vrij", "vrijwillig", "vrijhandel", 6.4, 0.7, 65, 8, 3, 1, 0.9, [40, 48], true, true, "PT-11", [-9.1, 38.7], 10.6, "berg", 4, "620"],
  ["IE", "Ierland", D, "euro", 600, [0.01, 0.4, 0.58, 0.01], 3.0, 38, -1.0, 23, 0.3, 2.0, 0.3, 2.0, "AA", [0.4, 0.125, 0.23, 0.03], 60, 65, 15, "vrij", "vrijwillig", "vrijhandel", 4.5, 0.6, 70, 2, 1, 0, 1.8, [46, 60], true, false, "IE-D", [-6.3, 53.3], 5.4, "vlak", 5, "372"],
  ["IS", "IJsland", D, "eigen", 33, [0.05, 0.2, 0.73, 0.02], 1.5, 60, 1.5, 42, 0.1, 4.0, 3.5, 6.0, "A", [0.37, 0.2, 0.24, 0.03], 60, 65, 15, "vrij", "vrijwillig", "vrijhandel", 3.8, 0.5, 70, 0, 0, 0, 0.9, [34, 48], false, true, "IS-1", [-21.9, 64.1], 0.4, "berg", 4, "352"],
  ["NO", "Noorwegen", D, "eigen", 500, [0.02, 0.2, 0.58, 0.2], 1.5, 42, -12, 45, 2.2, 3.0, 1.0, 3.5, "AAA", [0.38, 0.22, 0.25, 0.03], 65, 70, 35, "vrij", "beperkt", "vrijhandel", 4.5, 0.6, 75, 12, 2, 1, 0.7, [44, 48], false, true, "NO-03", [10.75, 59.9], 5.6, "berg", 5, "578", 40],
  ["SE", "Zweden", D, "eigen", 620, [0.01, 0.22, 0.75, 0.02], 1.5, 34, 1.0, 48, 2.4, 0.8, 0.5, 2.0, "AAA", [0.52, 0.206, 0.25, 0.03], 60, 65, 40, "vrij", "beperkt", "vrijhandel", 8.7, 0.5, 75, 10, 3, 2, 0.9, [8, 48], true, true, "SE-AB", [18.1, 59.3], 10.6, "bos", 5, "752"],
  ["FI", "Finland", D, "euro", 300, [0.03, 0.25, 0.69, 0.03], 1.0, 83, 4.5, 57, 2.4, 0.5, 0.5, 2.2, "AA", [0.44, 0.2, 0.255, 0.03], 60, 65, 60, "vrij", "algemeen", "vrijhandel", 10.0, 0.7, 75, 4, 8, 1, 0.8, [15, 48], true, true, "FI-18", [24.9, 60.2], 5.6, "bos", 4, "246"],
  ["DK", "Denemarken", D, "eigen", 440, [0.01, 0.22, 0.76, 0.01], 2.5, 30, -2.5, 47, 3.2, 2.0, 0.5, 2.0, "AAA", [0.5, 0.22, 0.25, 0.03], 65, 70, 40, "vrij", "beperkt", "vrijhandel", 6.0, 0.5, 75, 6, 2, 1, 1.1, [9, 48], true, true, "DK-84", [12.6, 55.7], 6.0, "vlak", 5, "208"],
  ["EE", "Estland", D, "euro", 45, S, 1.0, 24, 4.0, 42, 3.4, 5.0, 0.3, 2.5, "A", [0.22, 0.22, 0.24, 0.03], 55, 60, 65, "vrij", "algemeen", "vrijhandel", 7.0, 0.6, 70, 1, 1, 0, 1.4, [14, 48], true, true, "EE-37", [24.75, 59.4], 1.4, "bos", 4, "233"],
  ["LV", "Letland", D, "euro", 46, S, 1.5, 47, 3.0, 40, 3.7, 3.5, 0.3, 2.7, "A", [0.25, 0.2, 0.21, 0.03], 50, 55, 60, "vrij", "algemeen", "vrijhandel", 6.9, 0.6, 65, 1, 1, 0, 1.2, [9, 48], true, true, "LV-Riga", [24.1, 56.95], 1.9, "bos", 3, "428"],
  ["LT", "Litouwen", D, "euro", 85, S, 2.5, 39, 2.5, 38, 4.0, 3.5, 0.3, 2.6, "A", [0.2, 0.17, 0.21, 0.03], 55, 60, 65, "vrij", "beperkt", "vrijhandel", 7.0, 0.6, 70, 1, 2, 0, 1.3, [33, 48], true, true, "LT-VL", [25.3, 54.7], 2.9, "vlak", 3, "440"],
  ["BY", "Wit-Rusland", "autocratie", "eigen", 75, [0.07, 0.3, 0.6, 0.03], 2.0, 40, 2.0, 38, 1.6, 6.5, 3.0, 7.0, "CCC", [0.13, 0.2, 0.2, 0.06], 50, 40, 30, "staatsmedia", "algemeen", "beschermd", 3.5, 0.5, 20, 0, 6, 1, 1.1, null, false, false, "BY-HM", [27.55, 53.9], 9.1, "bos", 3, "112"],
  ["MD", "Moldavië", D, "eigen", 19, [0.1, 0.15, 0.73, 0.02], 2.0, 37, 4.0, 40, 0.5, 7.0, 0.5, 6.0, "B", [0.12, 0.12, 0.2, 0.05], 40, 50, 30, "vrij", "beperkt", "vrijhandel", 4.5, 0.4, 55, 0, 1, 0, 1.0, [44, 48], false, false, "MD-CU", [28.85, 47.0], 2.4, "vlak", 2, "498"],
  ["RO", "Roemenië", D, "eigen", 400, [0.04, 0.26, 0.67, 0.03], 1.2, 59, 8.0, 39, 2.3, 8.0, 0.0, 6.5, "BBB", [0.1, 0.16, 0.21, 0.04], 45, 50, 40, "vrij", "vrijwillig", "vrijhandel", 6.0, 0.6, 55, 3, 5, 1, 0.8, [35, 48], true, true, "RO-B", [26.1, 44.4], 19, "berg", 3, "642"],
  ["BG", "Bulgarije", D, "euro", 115, [0.04, 0.25, 0.68, 0.03], 2.5, 26, 3.0, 40, 2.1, 4.0, 0.0, 3.0, "BBB", [0.1, 0.1, 0.2, 0.04], 35, 40, 35, "vrij", "vrijwillig", "vrijhandel", 3.8, 0.7, 55, 2, 2, 1, 1.2, [3, 48], true, true, "BG-22", [23.3, 42.7], 6.4, "berg", 3, "100"],
  ["GR", "Griekenland", D, "euro", 270, [0.04, 0.15, 0.8, 0.01], 2.0, 147, 0.5, 49, 3.1, 2.8, 1.0, 1.8, "BBB", [0.44, 0.22, 0.24, 0.04], 50, 55, 45, "vrij", "algemeen", "vrijhandel", 8.5, 0.8, 60, 20, 8, 1, 0.8, [17, 48], true, true, "GR-A1", [23.7, 38.0], 10.4, "berg", 4, "300"],
  ["RS", "Servië", "hybride", "eigen", 95, [0.06, 0.26, 0.65, 0.03], 2.5, 46, 2.5, 43, 2.2, 4.0, 1.0, 4.5, "BB", [0.1, 0.15, 0.2, 0.05], 35, 40, 40, "beperkt", "vrijwillig", "beschermd", 8.5, 0.6, 45, 0, 4, 1, 0.9, [15, 48], false, false, "RS-00", [20.45, 44.8], 6.6, "berg", 3, "688"],
  ["HR", "Kroatië", D, "euro", 95, [0.03, 0.2, 0.75, 0.02], 3.0, 57, 2.5, 47, 1.8, 4.0, 0.3, 2.5, "A", [0.3, 0.18, 0.25, 0.04], 55, 55, 35, "vrij", "vrijwillig", "vrijhandel", 5.0, 0.7, 60, 2, 2, 0, 1.0, [27, 48], true, true, "HR-21", [16.0, 45.8], 3.9, "berg", 3, "191"],
  ["BA", "Bosnië en Herzegovina", "hybride", "eigen", 30, [0.06, 0.24, 0.67, 0.03], 2.5, 28, 1.0, 40, 0.8, 3.0, 1.0, 3.0, "B", [0.1, 0.1, 0.17, 0.05], 30, 35, 25, "beperkt", "vrijwillig", "beschermd", 12, 0.5, 45, 0, 1, 0, 1.0, [9, 48], false, false, "BA-BIH-BIH2890", [18.4, 43.85], 3.2, "berg", 2, "070"],
  ["SI", "Slovenië", D, "euro", 75, [0.02, 0.28, 0.68, 0.02], 1.5, 67, 2.0, 44, 1.4, 2.5, 0.3, 2.3, "AA", [0.4, 0.22, 0.22, 0.04], 55, 60, 25, "vrij", "vrijwillig", "vrijhandel", 3.7, 0.7, 65, 0, 1, 0, 1.6, [2, 48], true, true, "SI-Osrednjesloven", [14.5, 46.05], 2.1, "berg", 4, "705"],
  ["MK", "Noord-Macedonië", D, "eigen", 17, [0.08, 0.22, 0.67, 0.03], 3.0, 53, 4.0, 36, 2.0, 4.0, 1.0, 4.0, "BB", [0.1, 0.1, 0.18, 0.05], 40, 45, 30, "vrij", "vrijwillig", "vrijhandel", 12.5, 0.6, 50, 0, 1, 0, 1.3, [27, 48], false, true, "MK-GreaterSkopje", [21.4, 42.0], 1.8, "berg", 2, "807"],
  ["AL", "Albanië", D, "eigen", 28, [0.18, 0.2, 0.6, 0.02], 3.5, 56, 1.5, 30, 2.0, 2.2, 1.0, 4.0, "BB", [0.23, 0.15, 0.2, 0.05], 45, 50, 30, "beperkt", "vrijwillig", "vrijhandel", 9.5, 0.4, 50, 0, 1, 0, 0.8, [40, 48], false, true, "AL-11", [19.8, 41.3], 2.4, "berg", 2, "008"],
  ["ME", "Montenegro", D, "euro", 9, [0.07, 0.15, 0.76, 0.02], 3.0, 60, 3.0, 44, 1.6, 3.5, 0.5, 4.0, "B", [0.15, 0.15, 0.21, 0.05], 40, 45, 30, "vrij", "vrijwillig", "vrijhandel", 11, 0.5, 50, 0, 0, 0, 1.3, [17, 48], false, true, "ME-16", [19.25, 42.45], 0.6, "berg", 2, "499"],
  ["XK", "Kosovo", D, "euro", 12, [0.07, 0.25, 0.65, 0.03], 4.0, 18, 1.0, 30, 1.2, 3.0, 1.0, 3.0, "B", [0.1, 0.1, 0.18, 0.05], 40, 50, 40, "vrij", "vrijwillig", "vrijhandel", 11, 0.2, 45, 0, 0, 0, 1.0, [47, 48], false, false, "XK-Pristina", [21.15, 42.65], 1.6, "berg", 2, "-99"],
  ["AT", "Oostenrijk", D, "euro", 540, [0.01, 0.26, 0.72, 0.01], 0.7, 82, 4.3, 56, 1.0, 3.5, 0.3, 2.0, "AA", [0.42, 0.23, 0.2, 0.04], 55, 55, 20, "vrij", "beperkt", "vrijhandel", 5.5, 0.8, 70, 0, 3, 1, 1.0, [44, 60], true, false, "AT-9", [16.37, 48.2], 9.2, "berg", 5, "040"],
  ["CH", "Zwitserland", D, "eigen", 940, [0.01, 0.25, 0.73, 0.01], 1.2, 37, 0.0, 32, 0.7, 0.2, 0.3, 0.8, "AAA", [0.25, 0.15, 0.081, 0.02], 70, 75, 20, "vrij", "algemeen", "vrijhandel", 2.8, 0.7, 80, 0, 4, 1, 0.9, [21, 48], false, false, "CH-BE", [7.45, 46.95], 9.0, "berg", 5, "756"],
  ["CZ", "Tsjechië", D, "eigen", 360, [0.02, 0.33, 0.63, 0.02], 2.0, 44, 2.2, 42, 2.0, 2.5, 0.8, 3.5, "AA", [0.23, 0.21, 0.21, 0.04], 50, 55, 35, "vrij", "vrijwillig", "vrijhandel", 2.8, 0.7, 65, 0, 3, 1, 1.3, [45, 48], true, true, "CZ-PR", [14.45, 50.08], 10.9, "berg", 4, "203"],
  ["SK", "Slowakije", D, "euro", 145, [0.03, 0.31, 0.64, 0.02], 1.0, 60, 4.9, 44, 2.0, 4.0, 0.3, 3.0, "A", [0.25, 0.21, 0.23, 0.04], 40, 45, 25, "vrij", "vrijwillig", "vrijhandel", 5.5, 0.8, 55, 0, 2, 1, 1.6, [20, 48], true, true, "SK-BL", [17.1, 48.15], 5.4, "berg", 3, "703"],
  ["HU", "Hongarije", "hybride", "eigen", 230, [0.04, 0.26, 0.68, 0.02], 0.8, 74, 5.0, 49, 2.1, 4.5, 1.5, 4.8, "BBB", [0.15, 0.09, 0.27, 0.04], 50, 50, 25, "beperkt", "vrijwillig", "vrijhandel", 4.4, 0.7, 45, 0, 3, 1, 1.4, [3, 48], true, true, "HU-BU", [19.05, 47.5], 9.6, "vlak", 4, "348"],
  ["LU", "Luxemburg", D, "euro", 95, [0.003, 0.1, 0.89, 0.007], 1.5, 26, 1.0, 45, 1.0, 2.5, 0.3, 1.5, "AAA", [0.42, 0.24, 0.17, 0.03], 70, 75, 20, "vrij", "vrijwillig", "vrijhandel", 6.3, 0.5, 75, 0, 0, 0, 2.0, [33, 60], true, true, "LU-L", [6.13, 49.6], 0.7, "bos", 5, "442"],
  ["MT", "Malta", D, "euro", 26, [0.01, 0.1, 0.88, 0.01], 4.0, 47, 3.0, 38, 0.5, 2.5, 0.3, 2.5, "A", [0.35, 0.35, 0.18, 0.03], 55, 55, 15, "vrij", "vrijwillig", "vrijhandel", 3.0, 0.5, 60, 0, 0, 0, 1.6, [16, 60], true, false, "MT-MaltaMajjistra", [14.5, 35.9], 0.55, "stad", 4, "470"],
  ["CY", "Cyprus", D, "euro", 37, [0.02, 0.1, 0.87, 0.01], 3.0, 62, -3.0, 40, 1.8, 1.5, 0.5, 2.0, "A", [0.35, 0.125, 0.19, 0.03], 55, 60, 30, "vrij", "algemeen", "vrijhandel", 4.5, 0.5, 60, 0, 1, 0, 1.4, [4, 60], true, false, "CY-01", [33.37, 35.17], 1.0, "berg", 4, "196"],
];

export const EUROPA: EuropaRij[] = TABEL.map((t) => ({
  id: t[0], naam: t[1], regering: t[2], munt: t[3], bbp: t[4], sectoren: t[5], groei: t[6], schuld: t[7], tekort: t[8], uitgaven: t[9],
  defensie: t[10], inflatie: t[11], basisrente: t[12], schuldrente: t[13], rating: t[14], belasting: t[15], stabiliteit: t[16], legitimiteit: t[17],
  oorlogssteun: t[18], pers: t[19], dienstplicht: t[20], handel: t[21], werkloos: t[22], vergrijzing: t[23], reputatie: t[24], vloot: t[25],
  divisies: t[26], milFab: t[27], openheid: t[28], verkiezing: t[29], eu: t[30], navo: t[31], hoofdstad: t[32], coord: t[33], bevolking: t[34],
  terrein: t[35], infra: t[36], isoNum: t[37], olieExtra: t[38],
}));

export const EUROPA_IDS = EUROPA.map((r) => r.id);

/** Wat een Europees land per maand nodig heeft aan grondstoffen (zelfde formule als de markt). */
export function eigenBehoefte(r: EuropaRij): [number, number, number] {
  const civ = Math.round((r.bbp * r.sectoren[1]) / 50);
  const mil = r.milFab;
  return [civ + 2 * mil, civ * 0.8 + mil + r.divisies * 0.3 + (r.olieExtra ?? 0), civ * 0.5 + mil];
}
