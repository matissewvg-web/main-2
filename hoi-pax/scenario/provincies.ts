// Van gebieden naar provincies. De 38 gebieden uit wereld2026.ts zijn sjablonen (terrein, infra,
// bevolking, economisch gewicht, grondstoffen). Elke echte provincie (Natural Earth Admin-1) valt
// in het dichtstbijzijnde gebied van haar land en erft daar een deel van, naar oppervlakte
// (gedempt) met een bonus voor kleine stedelijke provincies (Berlijn, Moskou-stad, Tokio ...).

import type { Region, Resource } from "../engine/core/types.js";
import data from "./provincies.json" with { type: "json" };
import { COORD, REGIO_RIJEN, ZEEGRENZEN } from "./wereld2026.js";
import { EXTRA } from "./wereldrest2026.js";

interface Ruw {
  id: string;
  naam: string;
  land: string;
  kern: string;
  lon: number;
  lat: number;
  opp: number;
  buren: string[];
}

const PROVINCIES = data as Ruw[];

/** Afstand in km (equirectangulair, ruim genoeg voor toewijzing). */
export function afstand(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const x = (a.lon - b.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const y = a.lat - b.lat;
  return Math.sqrt(x * x + y * y) * 111;
}

/** De echte hoofdstad per land (provincie-id). */
export const HOOFDSTAD: Record<string, string> = {
  VS: "US-DC", CN: "CN-BJ", RU: "RU-MOW", UA: "UA-30", PL: "PL-MZ", DE: "DE-BE", FR: "FR-75", NL: "NL-NH",
  BE: "BE-BRU", VK: "GB-LND", JP: "JP-13", IN: "IN-DL", TR: "TR-06", IR: "IR-07",
  ...Object.fromEntries(EXTRA.map((e) => [e.id, e.hoofdstad])),
};

/** Gebieden die feitelijk bezet zijn (bij de start in Russische handen). */
const BEZET = new Set(["UA-43", "UA-40", "UA-14", "UA-09"]);

export function bouwProvincies(): Record<string, Region> {
  const gebieden = REGIO_RIJEN.map((r) => ({ id: r[0], naam: r[1], kern: r[2], hoofdstad: r[3], bevolking: r[4], infra: r[5], terrein: r[6], gewicht: r[7], g: r[8], fort: r[9] ?? 0, lon: COORD[r[0]]![0], lat: COORD[r[0]]![1] }));
  const gebiedVan = new Map<string, string>();
  for (const p of PROVINCIES) {
    if (BEZET.has(p.id)) { gebiedVan.set(p.id, "UA-BEZET"); continue; }
    const kandidaten = gebieden.filter((g) => g.kern === p.kern && g.id !== "UA-BEZET");
    let beste = kandidaten[0]!;
    for (const g of kandidaten) if (afstand(p, g) < afstand(p, beste)) beste = g;
    gebiedVan.set(p.id, beste.id);
  }
  // De hoofdstad hoort bij het hoofdstadgebied van haar land.
  for (const [land, pid] of Object.entries(HOOFDSTAD)) {
    const g = gebieden.find((x) => x.kern === land && x.hoofdstad);
    if (g && PROVINCIES.some((p) => p.id === pid)) gebiedVan.set(pid, g.id);
  }
  // Elk gebied krijgt minstens zijn dichtstbijzijnde provincie.
  for (const g of gebieden) {
    if ([...gebiedVan.values()].includes(g.id)) continue;
    const eigen = PROVINCIES.filter((p) => p.kern === g.kern);
    const dichtst = eigen.reduce((a, b) => (afstand(b, g) < afstand(a, g) ? b : a));
    gebiedVan.set(dichtst.id, g.id);
  }

  const gewicht = (p: Ruw) => Math.pow(Math.max(p.opp, 100), 0.35) * (p.opp > 0 && p.opp < 2500 ? 3 : 1);
  const regios: Record<string, Region> = {};
  for (const g of gebieden) {
    const leden = PROVINCIES.filter((p) => gebiedVan.get(p.id) === g.id);
    const som = leden.reduce((s, p) => s + gewicht(p), 0) || 1;
    const hoofdstad = leden.find((p) => HOOFDSTAD[p.kern] === p.id) ?? null;
    for (const p of leden) {
      const aandeel = gewicht(p) / som;
      const grondstoffen: Record<Resource, number> = { staal: g.g[0] * aandeel, olie: g.g[1] * aandeel, chips: g.g[2] * aandeel };
      regios[p.id] = {
        id: p.id, naam: p.naam, land: BEZET.has(p.id) ? "RU" : p.land, kern: p.kern, hoofdstad: hoofdstad?.id === p.id,
        bevolking: g.bevolking * aandeel, infra: g.infra, terrein: g.terrein, gewicht: g.gewicht * aandeel,
        bouwslots: 0, civiel: 0, militair: 0, grondstoffen, buren: [...p.buren], zee: [], lon: p.lon, lat: p.lat,
        waarde: 0, verzet: BEZET.has(p.id) ? 30 : 0, fort: g.fort, voortgang: {}, gebied: g.id, opp: p.opp,
      };
    }
  }
  // Eilanden zonder landgrens: verbonden met de dichtstbijzijnde provincie van hetzelfde land.
  for (const r of Object.values(regios)) {
    if (r.buren.length) continue;
    const eigen = Object.values(regios).filter((x) => x.kern === r.kern && x.id !== r.id && x.buren.length);
    // Eilandstaten zonder andere eigen provincie (Fiji, Malta ...) blijven alleen over zee bereikbaar.
    if (!eigen.length) continue;
    const d = eigen.reduce((a, b) => (afstand(b, r) < afstand(a, r) ? b : a));
    r.buren.push(d.id);
    d.buren.push(r.id);
  }
  // Bruggen en tunnels die in de grenskaart ontbreken: Krimbrug, Kanaaltunnel blijft zee-overtocht.
  for (const [a, b] of [["UA-43", "RU-KDA"]] as const) {
    if (regios[a] && regios[b] && !regios[a]!.buren.includes(b)) {
      regios[a]!.buren.push(b);
      regios[b]!.buren.push(a);
    }
  }
  // Overtochten over zee tussen gebieden: de twee dichtstbijzijnde provincies.
  for (const [ga, gb] of ZEEGRENZEN) {
    const A = Object.values(regios).filter((r) => r.gebied === ga);
    const B = Object.values(regios).filter((r) => r.gebied === gb);
    let paar: [Region, Region] | null = null;
    for (const a of A) for (const b of B) if (!paar || afstand(a, b) < afstand(paar[0], paar[1])) paar = [a, b];
    if (paar && !paar[0].zee.includes(paar[1].id)) {
      paar[0].zee.push(paar[1].id);
      paar[1].zee.push(paar[0].id);
    }
  }
  return regios;
}

/** Hulp voor tests en commando's: de belangrijkste provincie van een gebied (grootste gewicht). */
export function provincieVan(state: { regios: Record<string, Region> }, gebied: string): string {
  const leden = Object.values(state.regios).filter((r) => r.gebied === gebied);
  return leden.reduce((a, b) => (b.gewicht > a.gewicht ? b : a)).id;
}

/** Een paar aangrenzende provincies tussen twee landen (over land, of over zee als zee=true). */
export function grensPaar(state: { regios: Record<string, Region> }, landA: string, landB: string, zee = false): [string, string] {
  for (const r of Object.values(state.regios).sort((a, b) => a.id.localeCompare(b.id))) {
    if (r.land !== landA) continue;
    const lijst = zee ? r.zee : r.buren;
    const b = lijst.find((x) => state.regios[x]?.land === landB);
    if (b) return [r.id, b];
  }
  throw new Error(`Geen ${zee ? "zee" : "land"}grens tussen ${landA} en ${landB}`);
}
