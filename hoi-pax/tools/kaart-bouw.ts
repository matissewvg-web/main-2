// Bouwt de provinciekaart uit Natural Earth Admin-1 (10m, publiek domein).
// Gebruik: npx tsx tools/kaart-bouw.ts <pad/naar/ne_10m_admin_1_states_provinces.geojson>
// Uitvoer:
//   scenario/provincies.json   per provincie: id, naam, land, kern, lon/lat, oppervlakte, buren
//   web/provincies.topo.json   vereenvoudigde vormen voor de kaart (TopoJSON)

import { readFileSync, writeFileSync } from "node:fs";
import { geoArea, geoCentroid } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { topology } from "topojson-server";
import { feature, merge, neighbors } from "topojson-client";
import { presimplify, quantile, simplify } from "topojson-simplify";
import type { GeometryCollection, Topology } from "topojson-specification";
import { GEBIEDSDELEN, REST } from "../scenario/wereldrest-data.js";

const A3: Record<string, string> = {
  USA: "VS", CHN: "CN", RUS: "RU", DEU: "DE", FRA: "FR", GBR: "VK", JPN: "JP", IND: "IN", TUR: "TR", POL: "PL", NLD: "NL", BEL: "BE", IRN: "IR", UKR: "UA",
  ESP: "ES", PRT: "PT", ITA: "IT", IRL: "IE", ISL: "IS", NOR: "NO", SWE: "SE", FIN: "FI", DNK: "DK", EST: "EE", LVA: "LV", LTU: "LT", BLR: "BY",
  MDA: "MD", ROU: "RO", BGR: "BG", GRC: "GR", SRB: "RS", HRV: "HR", BIH: "BA", SVN: "SI", MKD: "MK", ALB: "AL", MNE: "ME", KOS: "XK",
  AUT: "AT", CHE: "CH", CZE: "CZ", SVK: "SK", HUN: "HU", LUX: "LU", MLT: "MT", CYP: "CY",
};
for (const r of REST) A3[r[0]] = r[1];
/** Landen met zeer veel kleine eenheden: samenvoegen tot hun (statistische) regio. */
const SAMENVOEGEN = new Set(["SI", "LV", "MK", "MT", "XK"]);
/** Slapende landen zonder detail: het hele land is één provincie. */
const HEEL = new Set(REST.filter((r) => r[4] && !r[10]).map((r) => r[1]));
const LANDNAAM = Object.fromEntries(REST.map((r) => [r[1], r[2]]));

const bron = process.argv[2];
if (!bron) throw new Error("Geef het pad naar ne_10m_admin_1_states_provinces.geojson");
const fc = JSON.parse(readFileSync(bron, "utf8")) as FeatureCollection<Geometry, Record<string, unknown>>;

const gekozen: Feature<Geometry, Record<string, unknown>>[] = [];
const gezien = new Set<string>();
for (const f of fc.features) {
  const p = f.properties;
  const a3 = String(p.adm0_a3);
  const deel = GEBIEDSDELEN[a3];
  const land = A3[a3] ?? deel;
  if (!land) continue;
  const lat = Number(p.latitude);
  // Overzeese gebieden van Frankrijk, Nederland, Spanje (Canarische Eilanden blijven) en Portugal vallen buiten het spel.
  if ((land === "FR" || land === "NL") && lat < 36) continue;
  if (land === "ES" && (String(p.name).includes("Ceuta") || String(p.name).includes("Melilla"))) continue;
  let id = String(p.iso_3166_2 || p.adm1_code).replace(/[^A-Za-z0-9-]/g, "");
  if (gezien.has(id)) id = `${id}-${String(p.adm1_code).replace(/[^A-Za-z0-9]/g, "")}`;
  gezien.add(id);
  // De Krim en Sevastopol staan bij Natural Earth onder Rusland (feitelijk), maar zijn Oekraïens kerngebied.
  const kern = id === "UA-43" || id === "UA-40" ? "UA" : land;
  const naam = String(p.name_nl || p.name || id);
  // Gebiedsdelen (Groenland, Hongkong ...) worden één provincie van het moederland.
  const groep = deel ? String(p.admin) : HEEL.has(land) ? "_" : SAMENVOEGEN.has(land) ? String(p.region || p.name) : null;
  gekozen.push({ type: "Feature", id, geometry: f.geometry, properties: { id, naam, land, kern, groep, opp: geoArea(f as Feature) * 6371 * 6371 } });
}

// Samenvoegen per groep met topojson-merge (gedeelde binnengrenzen verdwijnen).
{
  const samen = gekozen.filter((f) => f.properties.groep);
  const rest = gekozen.filter((f) => !f.properties.groep);
  const t = topology({ s: { type: "FeatureCollection", features: samen } as FeatureCollection }, 1e6) as unknown as Topology;
  const geos = (t.objects.s as GeometryCollection).geometries;
  const groepen = new Map<string, number[]>();
  samen.forEach((f, i) => {
    const k = `${f.properties.land}|${f.properties.groep}`;
    groepen.set(k, [...(groepen.get(k) ?? []), i]);
  });
  for (const [k, idx] of groepen) {
    const [land, groep] = k.split("|") as [string, string];
    const geometry = merge(t as never, idx.map((i) => geos[i]) as never) as unknown as Geometry;
    const id = groep === "_" ? `${land}-0` : `${land}-${groep.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").slice(0, 14)}`;
    const naam = groep === "_" ? LANDNAAM[land] ?? land : ({ Greenland: "Groenland", "Faroe Islands": "Faeröer", Aland: "Åland", "Hong Kong S.A.R.": "Hongkong", "Macau S.A.R": "Macau", "Puerto Rico": "Puerto Rico", "Northern Cyprus": "Noord-Cyprus", Somaliland: "Somaliland", "Siachen Glacier": "Siachengletsjer", "Baykonur Cosmodrome": "Bajkonoer" } as Record<string, string>)[groep] ?? groep;
    rest.push({ type: "Feature", id, geometry, properties: { id, naam, land, kern: land, opp: geoArea({ type: "Feature", geometry, properties: {} } as Feature) * 6371 * 6371 } });
  }
  gekozen.length = 0;
  gekozen.push(...rest);
}

// d3-geo verwacht ringen met de klok mee; een omgekeerde ring vult de hele wereld. Draai ze om.
function draaiOm(g: Geometry): Geometry {
  if (g.type === "Polygon") return { ...g, coordinates: g.coordinates.map((r) => [...r].reverse()) };
  if (g.type === "MultiPolygon") return { ...g, coordinates: g.coordinates.map((p) => p.map((r) => [...r].reverse())) };
  return g;
}
for (const f of gekozen) {
  if (geoArea(f as Feature) > 2 * Math.PI) {
    console.log("omgedraaid:", f.id);
    f.geometry = draaiOm(f.geometry);
    f.properties.opp = geoArea(f as Feature) * 6371 * 6371;
  }
}

const ruw = topology({ p: { type: "FeatureCollection", features: gekozen } as FeatureCollection }, 1e6) as unknown as Topology;
const geos = (ruw.objects.p as GeometryCollection).geometries;
const buren = neighbors(geos as never);

const provincies = gekozen.map((f, i) => {
  const [lon, lat] = geoCentroid(f as Feature);
  return {
    id: String(f.properties.id),
    naam: String(f.properties.naam),
    land: String(f.properties.land),
    kern: String(f.properties.kern),
    lon: Math.round(lon * 100) / 100,
    lat: Math.round(lat * 100) / 100,
    opp: Math.round(Number(f.properties.opp)),
    buren: buren[i]!.map((j) => String(gekozen[j]!.properties.id)).sort(),
  };
});

// Vereenvoudigen voor de browser: houd genoeg detail voor een strategiekaart.
const pre = presimplify(ruw as never);
const vereenvoudigd = simplify(pre, quantile(pre, 0.12));
for (const g of (vereenvoudigd.objects.p as GeometryCollection).geometries) {
  const props = (g as { properties?: Record<string, unknown> }).properties ?? {};
  (g as { properties?: Record<string, unknown> }).properties = { land: props.land, kern: props.kern };
}

for (const f of (feature(vereenvoudigd as never, vereenvoudigd.objects.p as never) as unknown as FeatureCollection).features) {
  if (geoArea(f) > 2 * Math.PI) console.log("LET OP: na vereenvoudigen binnenstebuiten:", f.id);
}
writeFileSync("scenario/provincies.json", JSON.stringify(provincies));
writeFileSync("web/provincies.topo.json", JSON.stringify(vereenvoudigd));
const perLand: Record<string, number> = {};
for (const p of provincies) perLand[p.land] = (perLand[p.land] ?? 0) + 1;
console.log(`${provincies.length} provincies`, perLand);
console.log("Zonder buren:", provincies.filter((p) => p.buren.length === 0).map((p) => `${p.id} ${p.naam}`).join(", "));
