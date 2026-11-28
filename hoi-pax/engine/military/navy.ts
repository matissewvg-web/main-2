// Vloot en zeeoverwicht, zonder losse schepen. Elk land verdeelt zijn vlootsterkte over de
// zeegebieden waar het aan ligt. Wie in een zeegebied sterker is dan zijn vijanden, kan daar
// landen en de vijand blokkeren. Zeeslagen zijn een krachtverhouding, geen worp.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { CountryId, WorldState } from "../core/types.js";
import { vijanden } from "../industry/industry.js";

export const ZEEGEBIEDEN: Record<string, { naam: string; kust: CountryId[]; overtochten: [string, string][] }> = {
  noordzee: { naam: "Noordzee en Kanaal", kust: ["VK", "FR", "BE", "NL", "DE"], overtochten: [["VK-ZUID", "FR-NOORD"], ["VK-ZUID", "BE-VL"], ["VK-ZUID", "NL-RANDSTAD"], ["VK-NOORD", "DE-NOORD"]] },
  atlantisch: { naam: "Atlantische Oceaan", kust: ["VS", "VK", "FR"], overtochten: [["VS-OOST", "VK-ZUID"], ["VS-OOST", "FR-NOORD"]] },
  stille: { naam: "Stille Oceaan", kust: ["VS", "JP", "CN"], overtochten: [["VS-W", "JP-KANTO"], ["VS-W", "CN-OOST"]] },
  oostchinees: { naam: "Oost-Chinese Zee", kust: ["CN", "JP"], overtochten: [["JP-ZUID", "CN-OOST"]] },
  japans: { naam: "Japanse Zee", kust: ["JP", "RU"], overtochten: [["JP-KANTO", "RU-SIB"]] },
  zwarte: { naam: "Zwarte Zee", kust: ["TR", "RU", "UA"], overtochten: [["TR-ANAT", "UA-BEZET"], ["TR-WEST", "UA-OOST"]] },
  arabisch: { naam: "Arabische Zee", kust: ["IN", "IR"], overtochten: [["IN-ZUID", "IR-ZUID"]] },
};

export const VLOOT_KOST = 1.5; // mld per vlootpunt, gespreid over de bouwtijd
export const VLOOT_BOUWTIJD = 24; // maanden
export const VLOOT_ONDERHOUD = 0.004; // mld per vlootpunt per maand, uit het defensiebudget

/** Het zeegebied van een overtocht tussen twee provincies (via hun gebieden). */
export function zeegebiedVan(a: string, b: string, state?: WorldState): string | null {
  const ga = state?.regios[a]?.gebied ?? a;
  const gb = state?.regios[b]?.gebied ?? b;
  for (const [id, z] of Object.entries(ZEEGEBIEDEN)) if (z.overtochten.some(([x, y]) => (x === ga && y === gb) || (x === gb && y === ga))) return id;
  return null;
}

export function kustgebieden(id: CountryId): string[] {
  return Object.entries(ZEEGEBIEDEN).filter(([, z]) => z.kust.includes(id)).map(([k]) => k);
}

/** Hoeveel vlootsterkte een land in een zeegebied heeft (volgens zijn verdeling, anders gelijk verdeeld). */
export function vlootIn(state: WorldState, id: CountryId, zone: string): number {
  const c = state.landen[id];
  if (!c || !ZEEGEBIEDEN[zone]?.kust.includes(id)) return 0;
  const gebieden = kustgebieden(id);
  const v = c.vlootverdeling;
  const totaalGewicht = gebieden.reduce((s, g) => s + (v[g] ?? 1), 0);
  return totaalGewicht > 0 ? (c.metrics.vloot * (v[zone] ?? 1)) / totaalGewicht : 0;
}

/** Zeeoverwicht van een land (met bondgenoten in de oorlog) tegenover zijn vijanden in een zeegebied. */
export function overwicht(state: WorldState, id: CountryId, zone: string): number {
  let eigen = 0;
  let vijand = 0;
  for (const x of Object.keys(state.landen)) {
    const v = vlootIn(state, x, zone);
    if (v <= 0) continue;
    if (x === id || state.oorlogen.some((w) => (w.aanvallers.includes(id) && w.aanvallers.includes(x)) || (w.verdedigers.includes(id) && w.verdedigers.includes(x)))) eigen += v;
    else if (vijanden(state, id, x)) vijand += v;
  }
  if (vijand <= 0) return eigen > 0 ? 10 : 1;
  return eigen / vijand;
}

/** Landingsfactor: hoe zwaar een landing is, afhankelijk van het zeeoverwicht. 0 = onmogelijk. */
export function landingsfactor(state: WorldState, id: CountryId, van: string, naar: string): { factor: number; zone: string | null; overwicht: number } {
  const zone = zeegebiedVan(van, naar, state);
  if (!zone) return { factor: 0.5, zone: null, overwicht: 1 };
  const o = overwicht(state, id, zone);
  const factor = o < 0.5 ? 0 : o < 1 ? 0.25 : o < 2 ? 0.5 : 0.7;
  return { factor, zone, overwicht: o };
}

/** Een land is geblokkeerd als een vijand in al zijn kustgebieden overwicht 1,5+ heeft. */
export function geblokkeerd(state: WorldState, id: CountryId): boolean {
  const gebieden = kustgebieden(id);
  if (!gebieden.length) return false;
  if (!state.oorlogen.some((w) => w.aanvallers.includes(id) || w.verdedigers.includes(id))) return false;
  return gebieden.every((z) => overwicht(state, id, z) < 1 / 1.5);
}

/** Zeeslagen in elk zeegebied waar vijanden elkaar treffen; daarna onderhoud uit het defensiebudget. */
export function vlootfase(tx: Tx): void {
  const s = tx.state;
  const verlies: Record<string, number> = {};
  for (const [zone, z] of Object.entries(ZEEGEBIEDEN)) {
    for (const a of z.kust) {
      const va = vlootIn(s, a, zone);
      if (va <= 0) continue;
      let vijand = 0;
      for (const b of z.kust) if (vijanden(s, a, b)) vijand += vlootIn(s, b, zone);
      if (vijand <= 0) continue;
      // Elke maand verliest een vloot 3% van zijn sterkte in dat gebied, maal de verhouding (max 2x).
      verlies[a] = (verlies[a] ?? 0) + va * 0.03 * Math.min(2, vijand / va);
    }
  }
  for (const [id, v] of Object.entries(verlies)) {
    tx.add(id, "vloot", -v, "Verliezen in zeeslagen", "vloot");
    if (v >= 0.5) tx.event(id, `Zeeslagen: ${v.toFixed(1).replace(".", ",")} vlootpunten verloren.`);
  }
  for (const id of Object.keys(s.landen)) {
    const c = s.landen[id]!;
    const budget = (c.uitgave.defensie * bbpTotaal(c)) / 12 * 0.3;
    const onderhoud = c.metrics.vloot * VLOOT_ONDERHOUD;
    if (onderhoud > budget && c.metrics.vloot > 0) tx.add(id, "vloot", -c.metrics.vloot * 0.02 * (1 - budget / onderhoud), "Te weinig defensiebudget voor de vloot", "vloot");
    if (geblokkeerd(s, id)) tx.event(id, "Onze havens zijn geblokkeerd: de import halveert.");
  }
}
