// Regio's, relaties, verdragen en sancties bij de start (januari 2026). Afgeronde schattingen.
// Grondstoffen en fabrieken zijn abstracte eenheden, geijkt zodat landen zonder embargo geen tekort hebben.
// Bekende vereenvoudiging: geen zeegrenzen, dus de VS, het VK en Japan zijn (nog) niet over land aan te vallen.

import type { CountryId, Embargo, Persona, Relation, Terrain, Treaty, War } from "../engine/core/types.js";
import { eigenBehoefte } from "./europa2026.js";
import { EXTRA } from "./wereldrest2026.js";

type R = [id: string, naam: string, kern: CountryId, hoofdstad: boolean, bevolking: number, infra: number, terrein: Terrain, gewicht: number, grondstoffen: [number, number, number], fort?: number];

export const REGIO_RIJEN: R[] = [
  ["VS-OOST", "Oostkust", "VS", true, 130, 5, "stad", 0.45, [30, 10, 15]],
  ["VS-MW", "Midwesten", "VS", false, 70, 4, "vlak", 0.2, [80, 30, 5]],
  ["VS-TX", "Texas en het Zuiden", "VS", false, 60, 4, "woestijn", 0.15, [20, 180, 5]],
  ["VS-W", "Westkust", "VS", false, 75, 5, "berg", 0.2, [20, 40, 15]],
  ["CN-NOORD", "Noord-China", "CN", true, 400, 4, "vlak", 0.35, [200, 40, 10]],
  ["CN-OOST", "Oostkust", "CN", false, 450, 5, "stad", 0.5, [150, 10, 50]],
  ["CN-WEST", "West-China", "CN", false, 300, 2, "berg", 0.15, [50, 40, 0]],
  ["RU-MOS", "Moskou", "RU", true, 40, 4, "stad", 0.35, [10, 0, 2]],
  ["RU-WEST", "West-Rusland", "RU", false, 45, 3, "vlak", 0.25, [30, 20, 1]],
  ["RU-OERAL", "Wolga en Oeral", "RU", false, 40, 3, "bos", 0.25, [25, 150, 0]],
  ["RU-SIB", "Siberië", "RU", false, 20, 1, "bos", 0.15, [5, 50, 0]],
  ["UA-KYIV", "Kyiv en het centrum", "UA", true, 15, 3, "vlak", 0.45, [2, 1, 0], 1],
  ["UA-WEST", "West-Oekraïne", "UA", false, 10, 2, "bos", 0.2, [0, 0, 0]],
  ["UA-OOST", "Oost-Oekraïne", "UA", false, 8, 2, "vlak", 0.35, [6, 0, 0], 3],
  ["UA-BEZET", "Bezette gebieden (Donbas en Krim)", "UA", false, 5, 2, "vlak", 0, [0, 0, 0], 2],
  ["PL-WEST", "Warschau en het westen", "PL", true, 25, 4, "vlak", 0.7, [3, 0, 1]],
  ["PL-OOST", "Oost-Polen", "PL", false, 13, 3, "bos", 0.3, [1, 0, 0]],
  ["DE-NOORD", "Noord-Duitsland", "DE", false, 25, 5, "vlak", 0.25, [3, 0, 1]],
  ["DE-RUHR", "Ruhrgebied en Rijnland", "DE", false, 25, 5, "stad", 0.3, [12, 0, 2]],
  ["DE-ZUID", "Beieren en Baden-Württemberg", "DE", false, 24, 5, "berg", 0.3, [3, 0, 3]],
  ["DE-OOST", "Berlijn en het oosten", "DE", true, 10, 4, "vlak", 0.15, [2, 0, 0]],
  ["FR-NOORD", "Noord- en Oost-Frankrijk", "FR", false, 20, 4, "vlak", 0.25, [5, 0, 1]],
  ["FR-PARIJS", "Île-de-France", "FR", true, 12, 5, "stad", 0.35, [0, 0, 1]],
  ["FR-ZUID", "Zuid-Frankrijk", "FR", false, 36, 4, "berg", 0.4, [3, 0, 1]],
  ["NL-RANDSTAD", "Randstad", "NL", true, 9, 5, "stad", 0.65, [3, 2, 4]],
  ["NL-OOST", "Oost- en Noord-Nederland", "NL", false, 9, 5, "vlak", 0.35, [0, 0, 0]],
  ["BE-VL", "Vlaanderen en Brussel", "BE", true, 8, 5, "stad", 0.7, [2, 0, 0]],
  ["BE-WAL", "Wallonië", "BE", false, 3.7, 4, "bos", 0.3, [1, 0, 0]],
  ["VK-ZUID", "Londen en Zuid-Engeland", "VK", true, 35, 5, "stad", 0.6, [2, 0, 1]],
  ["VK-NOORD", "Noord-Engeland, Schotland en Wales", "VK", false, 33, 4, "berg", 0.4, [2, 30, 1]],
  ["JP-KANTO", "Kanto en Kansai", "JP", true, 80, 5, "stad", 0.75, [30, 0, 9]],
  ["JP-ZUID", "Kyushu en het westen", "JP", false, 44, 4, "berg", 0.25, [10, 0, 3]],
  ["IN-NOORD", "Noord-India", "IN", true, 700, 3, "vlak", 0.5, [35, 10, 1]],
  ["IN-ZUID", "Zuid-India", "IN", false, 750, 3, "bos", 0.5, [25, 10, 1]],
  ["TR-WEST", "Istanbul en het westen", "TR", false, 30, 4, "stad", 0.55, [10, 1, 1]],
  ["TR-ANAT", "Ankara en Anatolië", "TR", true, 56, 3, "berg", 0.45, [8, 1, 0]],
  ["IR-WEST", "Teheran en het westen", "IR", true, 55, 3, "berg", 0.6, [10, 10, 0]],
  ["IR-ZUID", "Khuzestan en de Golf", "IR", false, 35, 2, "woestijn", 0.4, [5, 70, 0]],
  // Overige Europese landen: één gebied per land, grondstoffen gelijk aan de eigen behoefte (+5%).
  ...EXTRA.map((e): R => [`${e.id}-LAND`, e.naam, e.id, true, e.bevolking, e.infra, e.terrein, 1, eigenBehoefte(e).map((x) => x * 1.05) as [number, number, number]]),
];

// Landgrenzen komen nu uit de provinciekaart (gedeelde grenzen in Natural Earth).


/** Overtochten over zee: een landing kan, maar met een zware straf. Geen vloot in deze versie. */
export const ZEEGRENZEN: [string, string][] = [
  ["VK-ZUID", "FR-NOORD"], ["VK-ZUID", "BE-VL"], ["VK-ZUID", "NL-RANDSTAD"], ["VK-NOORD", "DE-NOORD"],
  ["VS-OOST", "VK-ZUID"], ["VS-OOST", "FR-NOORD"], ["VS-W", "JP-KANTO"], ["VS-W", "CN-OOST"],
  ["JP-ZUID", "CN-OOST"], ["JP-KANTO", "RU-SIB"], ["TR-ANAT", "UA-BEZET"], ["TR-WEST", "UA-OOST"], ["IN-ZUID", "IR-ZUID"],
];

export const COORD: Record<string, [number, number]> = {
  "VS-OOST": [-77, 39], "VS-MW": [-90, 42], "VS-TX": [-98, 31], "VS-W": [-120, 38],
  "CN-NOORD": [116, 40], "CN-OOST": [120, 30], "CN-WEST": [90, 35],
  "RU-MOS": [37.6, 55.7], "RU-WEST": [40, 51], "RU-OERAL": [55, 55], "RU-SIB": [95, 60],
  "UA-KYIV": [30.5, 50.4], "UA-WEST": [24, 49.5], "UA-OOST": [36, 48.8], "UA-BEZET": [35.5, 46.2],
  "PL-WEST": [19, 52.2], "PL-OOST": [22.5, 51], "DE-NOORD": [10, 53.5], "DE-RUHR": [7, 51], "DE-ZUID": [10, 48.5], "DE-OOST": [13.4, 52.5],
  "FR-NOORD": [4, 49.3], "FR-PARIJS": [2.35, 48.85], "FR-ZUID": [2.5, 44.5], "NL-RANDSTAD": [4.6, 52.1], "NL-OOST": [6.3, 52.6],
  "BE-VL": [4.2, 51], "BE-WAL": [5.3, 50.3], "VK-ZUID": [-0.5, 51.5], "VK-NOORD": [-3, 54.5], "JP-KANTO": [139, 35.7], "JP-ZUID": [131, 33.5],
  ...Object.fromEntries(EXTRA.map((e) => [`${e.id}-LAND`, e.coord])),
  "IN-NOORD": [77, 28.6], "IN-ZUID": [78, 13], "TR-WEST": [29, 41], "TR-ANAT": [33, 39], "IR-WEST": [51.4, 35.7], "IR-ZUID": [49, 31],
};

/** Natural Earth (world-atlas) numerieke landcode per spelland. */
export const ISO_NUM: Record<CountryId, string> = { VS: "840", CN: "156", RU: "643", DE: "276", FR: "250", VK: "826", JP: "392", IN: "356", TR: "792", PL: "616", NL: "528", BE: "056", IR: "364", UA: "804", ...Object.fromEntries(EXTRA.map((e) => [e.id, e.isoNum])) };

/** Leiders van de grootmachten: doelen en rode lijnen sturen hun AI. Geen echte personen bij naam. */
export const PERSONAS: Record<CountryId, Persona> = {
  VS: { leider: "de Amerikaanse president", doelen: ["Economische voorsprong behouden", "China indammen", "Oorlogen ver van huis houden", "Bondgenoten laten meebetalen"], rodeLijnen: ["Aanval op een NAVO-land", "Aanval op Japan"], stijl: "transactioneel, hard over handel, weinig geduld met bondgenoten die niet betalen" },
  CN: { leider: "de Chinese president", doelen: ["Groei vasthouden", "Invloed in Azië uitbreiden", "Westerse sancties ontwijken"], rodeLijnen: ["Militaire blokkade van China", "Aanval op Chinees grondgebied"], stijl: "geduldig, denkt in decennia, vermijdt gezichtsverlies" },
  RU: { leider: "de Russische president", doelen: ["Oekraïne onder controle krijgen", "De NAVO terugdringen", "Het regime behouden"], rodeLijnen: ["NAVO-troepen in Oekraïne", "Aanval op Russisch grondgebied"], stijl: "wantrouwig, test grenzen, bluft over kracht" },
  DE: { leider: "de Duitse bondskanselier", doelen: ["De economie weer laten groeien", "Europese eenheid", "Veiligheid zonder oorlog"], rodeLijnen: ["Aanval op een EU-land"], stijl: "voorzichtig, zoekt consensus, houdt van regels" },
  FR: { leider: "de Franse president", doelen: ["Europese strategische autonomie", "Binnenlandse rust", "Rol als kernmacht"], rodeLijnen: ["Aanval op een EU-land"], stijl: "trots, eigenzinnig, wil leiden" },
  VK: { leider: "de Britse premier", doelen: ["Steun aan Oekraïne", "Economisch herstel", "Band met de VS"], rodeLijnen: ["Aanval op een NAVO-land"], stijl: "pragmatisch, atlantisch, terughoudend met beloftes" },
  JP: { leider: "de Japanse premier", doelen: ["Veiligheid tegenover China", "Economische stabiliteit", "Band met de VS"], rodeLijnen: ["Aanval op Japans grondgebied"], stijl: "terughoudend, formeel, loyaal aan bondgenoten" },
  IN: { leider: "de Indiase premier", doelen: ["Snelle groei", "Strategische autonomie", "China op afstand houden"], rodeLijnen: ["Aanval over de Himalaya"], stijl: "onafhankelijk, speelt alle kanten tegen elkaar uit" },
};

/** Totaal militaire fabrieken per land. Civiele: industrie-bbp / 50 mld. */
export const MILITAIRE_FABRIEKEN: Record<CountryId, number> = { VS: 40, CN: 35, RU: 25, DE: 6, FR: 8, VK: 6, JP: 4, IN: 10, TR: 6, PL: 3, NL: 1, BE: 1, IR: 4, UA: 3, ...Object.fromEntries(EXTRA.map((e) => [e.id, e.milFab])) };

/** Divisies, vullingsgraad uitrusting, ervaring, organisatie. */
export const LEGERS: Record<CountryId, [number, number, number, number]> = {
  VS: [60, 1, 0.1, 85], CN: [120, 0.9, 0.02, 80], RU: [110, 0.75, 0.25, 60], DE: [25, 0.85, 0.02, 75], FR: [30, 0.9, 0.05, 80],
  VK: [20, 0.9, 0.08, 80], JP: [15, 0.95, 0.01, 85], IN: [90, 0.85, 0.05, 75], TR: [45, 0.85, 0.08, 75], PL: [18, 0.9, 0.03, 80],
  NL: [4, 0.9, 0.03, 80], BE: [3, 0.85, 0.02, 75], IR: [40, 0.7, 0.05, 65], UA: [80, 0.7, 0.3, 60],
  ...Object.fromEntries(EXTRA.map((e) => [e.id, [e.divisies, 0.85, 0.02, 75] as [number, number, number, number]])),
};

/** Wat een land elke maand aan uitrusting van bondgenoten krijgt. */
export const STEUN_UITRUSTING: Record<CountryId, number> = { UA: 400 };

export const OPENHEID: Record<CountryId, number> = { VS: 0.25, CN: 0.37, RU: 0.4, DE: 0.85, FR: 0.6, VK: 0.6, JP: 0.4, IN: 0.45, TR: 0.6, PL: 0.9, NL: 1.5, BE: 1.6, IR: 0.4, UA: 0.6, ...Object.fromEntries(EXTRA.map((e) => [e.id, e.openheid])) };

/** Beurt van de eerstvolgende verkiezing (0 = januari 2026) en de periode. Null = geen echte verkiezingen. */
export const VERKIEZINGEN: Record<CountryId, [number, number] | null> = {
  VS: [10, 24], FR: [15, 60], PL: [21, 48], TR: [28, 60], JP: [30, 36], DE: [37, 48], IN: [39, 60], BE: [41, 60], VK: [43, 60], NL: [45, 48],
  CN: null, RU: null, IR: null, UA: null,
  ...Object.fromEntries(EXTRA.map((e) => [e.id, e.verkiezing])),
};

/** Europese landen die zich bij het westen rekenen (EU, NAVO of beide; plus Zwitserland en Moldavië). */
const EUROPA_WEST = EXTRA.filter((e) => e.eu || e.navo || ["CH", "MD", "AU", "NZ"].includes(e.id)).map((e) => e.id);
export const WEST = ["VS", "DE", "FR", "VK", "JP", "PL", "NL", "BE", ...EUROPA_WEST];
export const EU = ["DE", "FR", "PL", "NL", "BE", ...EXTRA.filter((e) => e.eu).map((e) => e.id)];
export const NAVO = ["VS", "DE", "FR", "VK", "PL", "NL", "BE", "TR", ...EXTRA.filter((e) => e.navo).map((e) => e.id)];
/** Landen aan de grens met Rusland of Wit-Rusland: meer angst, meer steun voor Oekraïne. */
const FRONTLIJN = ["PL", "FI", "EE", "LV", "LT", "MD", "RO"];
/** Regeringen die de lijn naar Moskou openhouden. */
const RUSLANDVRIENDELIJK = ["HU", "SK", "RS"];

/** Hoe land a land b ziet. Standaard 50 vertrouwen, 10 angst. */
export function startRelatie(a: CountryId, b: CountryId): Relation {
  const set = (vertrouwen: number, angst: number): Relation => ({ vertrouwen, angst });
  const w = (x: CountryId) => WEST.includes(x);
  if (a === "UA" && b === "RU") return set(0, 95);
  // Bekende conflicten en bondgenoten buiten Europa.
  const tweezijdig = (x: string, y: string) => (a === x && b === y) || (a === y && b === x);
  if (tweezijdig("IL", "IR")) return set(0, 70);
  if (tweezijdig("KP", "KR")) return set(5, 70);
  if (tweezijdig("KP", "JP") || tweezijdig("KP", "VS")) return set(5, a === "KP" ? 40 : 45);
  if (tweezijdig("CN", "TW")) return a === "TW" ? set(10, 85) : set(10, 15);
  if (tweezijdig("IN", "PK")) return set(10, 60);
  if (tweezijdig("AZ", "AM")) return set(15, 50);
  if (tweezijdig("SA", "IR")) return set(25, 45);
  if (tweezijdig("RU", "KP") || tweezijdig("CN", "KP")) return set(60, 10);
  if (tweezijdig("VE", "VS") || tweezijdig("CU", "VS")) return set(15, a === "VS" ? 10 : 45);
  if (["KR", "TW", "IL", "PH"].includes(a) && b === "VS") return set(70, 5);
  if (a === "VS" && ["KR", "TW", "IL", "PH"].includes(b)) return set(65, 5);
  // Wit-Rusland is Ruslands bondgenoot en kijkt mee door Moskous bril.
  if ((a === "BY" && b === "RU") || (a === "RU" && b === "BY")) return set(80, 5);
  if (a === "BY") return startRelatie("RU", b).vertrouwen < 30 ? set(15, 35) : set(45, 10);
  if (b === "BY") return w(a) ? set(10, FRONTLIJN.includes(a) ? 60 : 25) : set(50, 10);
  // Bekende regionale spanningen.
  const paar = (x: string, y: string) => (a === x && b === y) || (a === y && b === x);
  if (paar("RS", "XK")) return set(10, 40);
  if (paar("GR", "TR") || paar("CY", "TR")) return set(25, 35);
  if (paar("RS", "RU")) return set(60, 10);
  if (RUSLANDVRIENDELIJK.includes(a) && b === "RU") return set(35, 25);
  if (a === "RU" && RUSLANDVRIENDELIJK.includes(b)) return set(40, 10);
  if (a === "RS" && w(b)) return set(40, 10);
  if (w(a) && b === "RS") return set(40, 10);
  if (a === "RU" && b === "UA") return set(5, 30);
  if (a === "UA" && w(b)) return set(75, 5);
  if (w(a) && b === "UA") return set(65, 5);
  if (w(a) && b === "RU") return set(10, FRONTLIJN.includes(a) ? 80 : 60);
  if (a === "RU" && w(b)) return set(10, 40);
  if (w(a) && w(b)) return set(a === "VS" || b === "VS" ? 60 : 70, 5);
  if (w(a) && b === "CN") return set(30, a === "JP" ? 55 : 35);
  if (a === "CN" && w(b)) return set(30, 25);
  if ((a === "CN" && b === "RU") || (a === "RU" && b === "CN")) return set(60, 15);
  if ((a === "IR" && b === "RU") || (a === "RU" && b === "IR")) return set(60, 10);
  if (a === "IR" && w(b)) return set(5, b === "VS" ? 60 : 25);
  if (w(a) && b === "IR") return set(10, 30);
  if (a === "IN" && b === "CN") return set(30, 50);
  if (a === "CN" && b === "IN") return set(40, 20);
  return set(50, 10);
}

export function startVerdragen(): Treaty[] {
  const t: Treaty[] = [];
  let n = 0;
  const pairs = (lijst: string[], type: Treaty["type"]) => {
    for (let i = 0; i < lijst.length; i++) for (let j = i + 1; j < lijst.length; j++) t.push({ id: `start${++n}`, type, a: lijst[i]!, b: lijst[j]!, sinds: 0 });
  };
  pairs(NAVO, "alliantie");
  t.push({ id: `start${++n}`, type: "alliantie", a: "VS", b: "JP", sinds: 0 });
  pairs(EU, "handelsverdrag");
  t.push({ id: `start${++n}`, type: "alliantie", a: "RU", b: "BY", sinds: 0 });
  for (const b of ["KR", "AU", "PH"]) t.push({ id: `start${++n}`, type: "alliantie", a: "VS", b, sinds: 0 });
  return t;
}

export function startEmbargos(): Embargo[] {
  const e: Embargo[] = [];
  for (const w of WEST) if (!["MD", "RS"].includes(w)) e.push({ van: w, tegen: "RU", sinds: 0, basis: true });
  for (const w of EU) e.push({ van: w, tegen: "BY", sinds: 0, basis: true });
  for (const w of WEST) e.push({ van: w, tegen: "KP", sinds: 0, basis: true });
  for (const t of ["CU", "VE", "SY"]) e.push({ van: "VS", tegen: t, sinds: 0, basis: true });
  for (const w of ["VS", "VK", "DE", "FR", "NL", "BE", "PL"]) e.push({ van: w, tegen: "IR", sinds: 0, basis: true });
  return e;
}

export function startOorlogen(): War[] {
  return [{ id: "oorlog-ru-ua", aanvallers: ["RU"], verdedigers: ["UA"], start: 0 }];
}
