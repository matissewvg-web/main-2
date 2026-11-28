// Provinciekaart in HoI4-stijl. Vormen: Natural Earth Admin-1 (spellanden) en world-atlas 50m
// (achtergrond), beide publiek domein. De vormen worden één keer geprojecteerd; daarna worden
// alleen kleuren, grenzen, frontlijnen, labels en tellers bijgewerkt.

import { verbinding } from "../engine/core/index.js";
import { geoArea, geoNaturalEarth1, geoPath, type GeoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import wereld from "world-atlas/countries-50m.json";
import provTopo from "./provincies.topo.json";
import type { CountryId, RegionId, WorldState } from "../engine/core/types.js";
import { vijanden } from "../engine/industry/industry.js";
import { verdedigers } from "../engine/military/war.js";
import { ISO_NUM } from "../scenario/wereld2026.js";

export const KLEUR: Record<CountryId, string> = {
  VS: "#3d6fb6", CN: "#b8403a", RU: "#6b4a3c", DE: "#8c96a0", FR: "#4f74c8", VK: "#a9436a", JP: "#d98282", IN: "#d98a3a",
  TR: "#2f9184", PL: "#c25269", NL: "#ee7a1c", BE: "#c9aa2f", IR: "#47904a", UA: "#d9bf45",
  ES: "#d4a03a", PT: "#3f8f5f", IT: "#5f9f6a", IE: "#6fbf73", IS: "#7fa7c9", NO: "#b85a5a", SE: "#4f8fbf", FI: "#e8e4dc",
  DK: "#c05a50", EE: "#5a86b8", LV: "#9a4a52", LT: "#c2a23a", BY: "#8a6f5a", MD: "#9b6fb0", RO: "#4a7fb5", BG: "#5aa07a",
  GR: "#6a9fd4", RS: "#8a5aa0", HR: "#c0606a", BA: "#d0b060", SI: "#7a9a5a", MK: "#e07040", AL: "#8a3a3a", ME: "#b07a40",
  XK: "#5a70b0", AT: "#d88080", CH: "#c04040", CZ: "#5a7ab0", SK: "#e0a060", HU: "#7a9a6a", LU: "#80b0d0", MT: "#d0d0d0", CY: "#c08a50",
};

/** Kleur per land: vast voor de bekende landen, anders afgeleid van de id (zonder toeval). */
const AUTOKLEUR = new Map<string, string>();
/** Gedempte kaartkleuren in de stijl van de rest; de keuze per land gebeurt op basis van de buren. */
const PALET = ["#b5654a", "#6f8f4e", "#4f7fa8", "#c49a3e", "#8a5f9e", "#3f8f86", "#a8566e", "#7a8a3a", "#5a6fb0", "#c07a3a", "#6a9a6a", "#9a7a5a", "#4a9ab0", "#b0884a", "#7a5aa0", "#5a8a5a"];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const afstandKleur = (a: string, b: string) => { const x = rgb(a); const y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

/** Kent elk land zonder vaste kleur een paletkleur toe die zo ver mogelijk van die van zijn buren ligt. */
function stelKleurenIn(state: WorldState) {
  if (AUTOKLEUR.size) return;
  const buren = new Map<string, Set<string>>();
  for (const r of Object.values(state.regios)) {
    for (const b of [...r.buren, ...r.zee]) {
      const o = state.regios[b]?.kern;
      if (!o || o === r.kern) continue;
      (buren.get(r.kern) ?? buren.set(r.kern, new Set()).get(r.kern)!).add(o);
    }
  }
  // Grootste landen eerst kiezen: die vallen het meest op.
  const ids = Object.keys(state.landen).filter((x) => !KLEUR[x]).sort((a, b) => (buren.get(b)?.size ?? 0) - (buren.get(a)?.size ?? 0) || a.localeCompare(b));
  for (const id of ids) {
    const bezet = [...(buren.get(id) ?? [])].map((b) => KLEUR[b] ?? AUTOKLEUR.get(b)).filter((x): x is string => !!x);
    let beste = PALET[0]!;
    let score = -1;
    PALET.forEach((p, i) => {
      // Kleinste afstand tot een buur telt; bij gelijkspel varieert de keuze per land.
      const s = (bezet.length ? Math.min(...bezet.map((b) => afstandKleur(p, b))) : 200) + ((i * 7 + id.charCodeAt(0) + id.charCodeAt(1)) % 16) * 0.5;
      if (s > score) { score = s; beste = p; }
    });
    AUTOKLEUR.set(id, beste);
  }
}

export function kleurVan(id: string): string {
  const k = KLEUR[id] ?? AUTOKLEUR.get(id);
  if (k) return k;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 131 + id.charCodeAt(i) * 7) >>> 0;
  const tint = h % 360;
  const verz = 32 + ((h >> 9) % 22);
  const licht = 42 + ((h >> 15) % 16);
  // HSL naar hex, zodat tint() ermee kan rekenen.
  const a = (verz / 100) * Math.min(licht / 100, 1 - licht / 100);
  const f = (n: number) => {
    const k2 = (n + tint / 30) % 12;
    const c = licht / 100 - a * Math.max(-1, Math.min(k2 - 3, 9 - k2, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const NS = "http://www.w3.org/2000/svg";
const el = (tag: string, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** Vereenvoudigen kan een klein deelvlak omklappen; een omgeklapt vlak vult de hele wereld. */
function herstelRingen(fc: FeatureCollection<Geometry>): FeatureCollection<Geometry> {
  const draai = (poly: number[][][]) => poly.map((r) => [...r].reverse());
  for (const f of fc.features) {
    const g = f.geometry;
    if (g.type === "Polygon" && geoArea({ type: "Polygon", coordinates: g.coordinates }) > 2 * Math.PI) g.coordinates = draai(g.coordinates);
    if (g.type === "MultiPolygon") g.coordinates = g.coordinates.map((p) => (geoArea({ type: "Polygon", coordinates: p }) > 2 * Math.PI ? draai(p) : p));
  }
  return fc;
}

const ptopo = provTopo as unknown as Topology;
const pobj = ptopo.objects.p as GeometryCollection;
const provincies = herstelRingen(feature(ptopo, pobj) as unknown as FeatureCollection<Geometry>);
const wtopo = wereld as unknown as Topology;
const achtergrond = feature(wtopo, wtopo.objects.countries!) as unknown as FeatureCollection<Geometry>;
const SPEL_ISO = new Set(Object.values(ISO_NUM));

export interface KaartHandlers {
  opRegio: (id: RegionId) => void;
  tip: (tekst: string | null, x?: number, y?: number) => void;
}

/** Kleine, vaste kleurvariatie per provincie (zoals HoI4), zonder toeval: een hash van de id. */
function tint(hex: string, id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const f = 0.92 + ((h % 1000) / 1000) * 0.16;
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export const zicht = { k: 0, x: 0, y: 0 };

let gebouwd: { svg: SVGSVGElement; b: number; h: number; pad: GeoPath; proj: ReturnType<typeof geoNaturalEarth1> } | null = null;
const provPaden = new Map<string, SVGPathElement>();
let laag: Record<string, SVGGElement> = {};

let frame = 0;
let stilTimer: ReturnType<typeof setTimeout> | null = null;
let vorigeTellerK = 0;
/** Het zicht waarmee de vectorkaart het laatst echt is getekend. */
const gerenderd = { k: 1, x: 0, y: 0 };

/** Tekent de vectorkaart scherp op het huidige zicht (duur: alle provincies opnieuw). */
function pasToeNu(svg: SVGSVGElement) {
  begrens();
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  svg.style.transform = "";
  gerenderd.k = zicht.k;
  gerenderd.x = zicht.x;
  gerenderd.y = zicht.y;
  svg.querySelector("#zoomlaag")?.setAttribute("transform", `translate(${zicht.x},${zicht.y}) scale(${zicht.k})`);
  const k = zicht.k || 1;
  if (k !== vorigeTellerK) {
    vorigeTellerK = k;
    svg.querySelectorAll<SVGElement>(".schaalvast").forEach((g) => {
      g.setAttribute("transform", `translate(${g.dataset.x},${g.dataset.y}) scale(${1 / k})`);
    });
  }
  // Klassen alleen wisselen als de drempel wordt gepasseerd: dat herstijlt alle 1471 paden.
  const ver = k < 2.2;
  const dichtbij = k >= 5;
  if (svg.classList.contains("ver") !== ver) svg.classList.toggle("ver", ver);
  if (svg.classList.contains("dichtbij") !== dichtbij) svg.classList.toggle("dichtbij", dichtbij);
}

/** De wereld vult altijd het scherm: niet verder uitzoomen dan de kaart, niet de oceaan in slepen. */
function begrens() {
  if (!gebouwd) return;
  zicht.k = Math.max(1, Math.min(40, zicht.k));
  zicht.x = Math.min(0, Math.max(gebouwd.b * (1 - zicht.k), zicht.x));
  zicht.y = Math.min(0, Math.max(gebouwd.h * (1 - zicht.k), zicht.y));
}

/** Tijdens slepen en zoomen schuift en schaalt de browser de al getekende kaart als één afbeelding
 *  (goedkoop, via de GPU). Zodra je even stilstaat, wordt hij scherp opnieuw getekend. */
function pasToe(svg: SVGSVGElement) {
  begrens();
  if (!svg.classList.contains("beweegt")) svg.classList.add("beweegt");
  if (stilTimer) clearTimeout(stilTimer);
  stilTimer = setTimeout(() => { svg.classList.remove("beweegt"); pasToeNu(svg); }, 140);
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const s = zicht.k / gerenderd.k;
    svg.style.transform = `translate(${zicht.x - gerenderd.x * s}px, ${zicht.y - gerenderd.y * s}px) scale(${s})`;
  });
}

let gekoppeld = false;
function koppelZoom(svg: SVGSVGElement) {
  if (gekoppeld) return;
  gekoppeld = true;
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const k = Math.max(1, Math.min(40, zicht.k * Math.exp(-e.deltaY * 0.0015)));
    zicht.x = px - ((px - zicht.x) * k) / zicht.k;
    zicht.y = py - ((py - zicht.y) * k) / zicht.k;
    zicht.k = k;
    pasToe(svg);
  }, { passive: false });
  let sleep: { x: number; y: number; bewogen: boolean } | null = null;
  // Alleen slepen als je op de kaart zelf begint; knoppen en vensters erboven blijven los van de kaart.
  svg.addEventListener("pointerdown", (e) => { if (e.button === 0) sleep = { x: e.clientX - zicht.x, y: e.clientY - zicht.y, bewogen: false }; });
  addEventListener("pointermove", (e) => {
    if (!sleep || !e.buttons) return;
    const nx = e.clientX - sleep.x;
    const ny = e.clientY - sleep.y;
    if (Math.abs(nx - zicht.x) + Math.abs(ny - zicht.y) > 2) sleep.bewogen = true;
    zicht.x = nx;
    zicht.y = ny;
    pasToe(svg);
  });
  addEventListener("pointerup", () => { setTimeout(() => { sleep = null; }, 0); });
  addEventListener("pointercancel", () => { sleep = null; });
  addEventListener("blur", () => { sleep = null; });
  svg.addEventListener("click", (e) => { if (sleep?.bewogen) e.stopPropagation(); }, true);
}

/** Zoom naar een punt (lon/lat) op een zoomniveau. */
export function zoomNaar(lon: number, lat: number, k: number) {
  if (!gebouwd) return;
  const [x, y] = gebouwd.proj([lon, lat]) ?? [0, 0];
  zicht.k = k;
  zicht.x = gebouwd.b / 2 - x * k;
  zicht.y = gebouwd.h / 2 - y * k;
  pasToeNu(gebouwd.svg);
}


function bouw(svg: SVGSVGElement, h: KaartHandlers) {
  const b = svg.clientWidth || 1200;
  const hg = svg.clientHeight || 700;
  // Passend op het land (zonder Antarctica), niet op de hele bol: minder lege oceaan.
  const proj = geoNaturalEarth1().fitExtent([[0, 0], [b, hg]], { type: "MultiPoint", coordinates: [[-168, 72], [190, 72], [-168, -50], [190, -50], [0, 80], [0, -55]] });
  const pad = geoPath(proj);
  svg.replaceChildren();
  svg.setAttribute("viewBox", `0 0 ${b} ${hg}`);
  const defs = el("defs");
  const marker = el("marker", { id: "pijlpunt", viewBox: "0 0 10 10", refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: "auto-start-reverse" });
  marker.appendChild(el("path", { d: "M0,0 L10,5 L0,10 z", fill: "#f2c94c" }));
  defs.appendChild(marker);
  // Oceaan met diepteverloop.
  const verloop = el("radialGradient", { id: "zeeverloop", cx: "50%", cy: "45%", r: "75%" });
  verloop.appendChild(el("stop", { offset: "0%", "stop-color": "#24405a" }));
  verloop.appendChild(el("stop", { offset: "100%", "stop-color": "#101c27" }));
  defs.appendChild(verloop);
  svg.appendChild(defs);
  svg.appendChild(el("rect", { x: -5000, y: -5000, width: 20000, height: 20000, class: "zee" }));
  const zoom = el("g", { id: "zoomlaag" }) as SVGGElement;
  svg.appendChild(zoom);
  laag = {};
  for (const naam of ["kust", "achter", "prov", "grens", "landgrens", "front", "pijl", "label", "teller"]) {
    laag[naam] = el("g", { class: `laag-${naam}` }) as SVGGElement;
    zoom.appendChild(laag[naam]!);
  }
  for (const f of achtergrond.features) {
    if (f.id === undefined || SPEL_ISO.has(String(f.id))) continue;
    const d = pad(f as Feature);
    if (d) laag.achter!.appendChild(el("path", { d, class: "achterland" }));
  }
  provPaden.clear();
  for (const f of provincies.features) {
    const id = String(f.id);
    const d = pad(f as Feature);
    if (!d) continue;
    const p = el("path", { d, class: "provincie" }) as SVGPathElement;
    p.dataset.id = id;
    p.addEventListener("click", () => h.opRegio(id));
    p.addEventListener("mousemove", (e) => h.tip(id, e.clientX, e.clientY));
    p.addEventListener("mouseleave", () => h.tip(null));
    laag.prov!.appendChild(p);
    provPaden.set(id, p);
  }
  laag.grens!.appendChild(el("path", { d: pad(mesh(ptopo, pobj, (a, b2) => a !== b2)) ?? "", class: "provgrens" }));
  // Ondiep water: een zachte rand langs alle kusten (buitengrenzen van land).
  laag.kust!.appendChild(el("path", { d: pad(mesh(wtopo, wtopo.objects.countries as GeometryCollection, (a, b2) => a === b2)) ?? "", class: "kust" }));
  laag.kust!.appendChild(el("path", { d: pad(mesh(ptopo, pobj, (a, b2) => a === b2)) ?? "", class: "kust" }));
  // Geen SVG-ruisfilter meer op de lagen: dat werd bij elk beeldje opnieuw berekend over alle
  // provincies. De papiertextuur komt nu van een vaste laag boven de kaart (#textuur).
  gebouwd = { svg, b, h: hg, pad, proj };
  koppelZoom(svg);
}

let getekend: { state: WorldState; speler: CountryId; gekozen: RegionId | null } | null = null;

export function tekenKaart(svg: SVGSVGElement, state: WorldState, speler: CountryId, gekozen: RegionId | null, h: KaartHandlers): void {
  const b = svg.clientWidth || 1200;
  const hg = svg.clientHeight || 700;
  const opnieuw = !gebouwd || gebouwd.svg !== svg || gebouwd.b !== b || gebouwd.h !== hg;
  // Dezelfde wereld: niets hertekenen (menu's en knoppen raken de kaart dan niet). Alleen de selectie.
  if (!opnieuw && getekend && getekend.state === state && getekend.speler === speler) {
    if (getekend.gekozen !== gekozen) {
      if (getekend.gekozen) provPaden.get(getekend.gekozen)?.classList.remove("gekozen");
      if (gekozen) provPaden.get(gekozen)?.classList.add("gekozen");
      getekend.gekozen = gekozen;
    }
    return;
  }
  getekend = { state, speler, gekozen };
  if (opnieuw) {
    bouw(svg, h);
    if (zicht.k === 0) {
      const hs = Object.values(state.regios).find((r) => r.kern === speler && r.hoofdstad);
      zoomNaar(hs?.lon ?? 10, hs?.lat ?? 50, 5);
    }
  }
  stelKleurenIn(state);
  const { pad, proj } = gebouwd!;
  const eigenaar = (id: string) => state.regios[id]?.land ?? "";

  for (const [id, p] of provPaden) {
    const r = state.regios[id];
    if (!r) continue;
    p.style.fill = r.land !== r.kern ? `url(#bezet-${r.land})` : tint(kleurVan(r.land), id);
    p.classList.toggle("eigen", r.land === speler);
    p.classList.toggle("gekozen", id === gekozen);
  }
  const defs = svg.querySelector("defs")!;
  defs.querySelectorAll("pattern").forEach((x) => x.remove());
  for (const bez of new Set(Object.values(state.regios).filter((r) => r.land !== r.kern).map((r) => r.land))) {
    const pat = el("pattern", { id: `bezet-${bez}`, width: 4, height: 4, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
    pat.appendChild(el("rect", { width: 4, height: 4, fill: kleurVan(bez) }));
    pat.appendChild(el("line", { x1: 0, y1: 0, x2: 0, y2: 4, stroke: "#000", "stroke-opacity": 0.35, "stroke-width": 1.6 }));
    defs.appendChild(pat);
  }

  laag.landgrens!.replaceChildren(el("path", { d: pad(mesh(ptopo, pobj, (a, b2) => a === b2 || eigenaar(String(a.id)) !== eigenaar(String(b2.id)))) ?? "", class: "landgrens" }));
  const frontD = pad(mesh(ptopo, pobj, (a, b2) => a !== b2 && vijanden(state, eigenaar(String(a.id)), eigenaar(String(b2.id))))) ?? "";
  laag.front!.replaceChildren(el("path", { d: frontD, class: "frontgloed" }), el("path", { d: frontD, class: "frontlijn" }));

  laag.pijl!.replaceChildren();
  const xy = (id: string): [number, number] => {
    const r = state.regios[id]!;
    return proj([r.lon, r.lat]) ?? [0, 0];
  };
  for (const o of state.frontorders) {
    const [x1, y1] = xy(o.van);
    const [x2, y2] = xy(o.naar);
    laag.pijl!.appendChild(el("path", { d: `M${x1},${y1} Q${(x1 + x2) / 2 + (y2 - y1) * 0.2},${(y1 + y2) / 2 - (x2 - x1) * 0.2} ${x1 + (x2 - x1) * 0.85},${y1 + (y2 - y1) * 0.85}`, class: `pijl ${o.land === speler ? "eigen" : "vijand"}` }));
  }

  laag.label!.replaceChildren();
  const groepen = new Map<string, { x: number; y: number; w: number; opp: number }>();
  // Label op het vasteland rond de hoofdstad: Groenland, Alaska of overzeese eilanden trekken de
  // naam anders de oceaan in. Landen die hun hoofdstad kwijt zijn: alle provincies.
  const kernland = new Set<string>();
  for (const land of Object.keys(state.landen)) {
    const v = verbinding(state, land);
    if (v.regios.size) v.regios.forEach((x) => kernland.add(x));
  }
  for (const r of Object.values(state.regios)) {
    if (!kernland.has(r.id) && verbinding(state, r.land).regios.size) continue;
    const [x, y] = proj([r.lon, r.lat]) ?? [0, 0];
    const w = Math.sqrt(Math.max(r.opp, 100));
    const g = groepen.get(r.land) ?? { x: 0, y: 0, w: 0, opp: 0 };
    g.x += x * w;
    g.y += y * w;
    g.w += w;
    g.opp += r.opp;
    groepen.set(r.land, g);
  }
  for (const [land, g] of groepen) {
    const c = state.landen[land];
    if (!c) continue;
    const grootte = Math.max(2, Math.min(16, Math.sqrt(g.opp) / 140));
    const t = el("text", { x: g.x / g.w, y: g.y / g.w, class: "landnaam", "font-size": grootte, "text-anchor": "middle", "dominant-baseline": "middle", "letter-spacing": grootte * 0.18 });
    t.textContent = c.naam.toUpperCase();
    laag.label!.appendChild(t);
  }

  laag.teller!.replaceChildren();
  for (const r of Object.values(state.regios)) {
    if (r.land !== speler) continue;
    if (![...r.buren, ...r.zee].some((x) => vijanden(state, speler, eigenaar(x)))) continue;
    const n = verdedigers(state, speler, state.frontorders, r.id);
    const [x, y] = proj([r.lon, r.lat]) ?? [0, 0];
    const g = el("g", { class: "schaalvast teller" }) as SVGGElement;
    g.dataset.x = String(x);
    g.dataset.y = String(y);
    g.appendChild(el("rect", { x: -15, y: -9, width: 30, height: 18, rx: 2, fill: "#1b2026" }));
    g.appendChild(el("rect", { x: -15, y: -9, width: 6, height: 18, rx: 1, fill: kleurVan(speler) }));
    const t = el("text", { x: 3, y: 4, "text-anchor": "middle" });
    t.textContent = n >= 10 ? n.toFixed(0) : n.toFixed(1).replace(".", ",");
    g.appendChild(t);
    laag.teller!.appendChild(g);
  }
  vorigeTellerK = 0;
  pasToeNu(svg);
}
