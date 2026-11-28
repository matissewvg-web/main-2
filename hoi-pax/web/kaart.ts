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

// ── Tekenen op canvas ────────────────────────────────────────────────────
// Provincies, grenzen, kust en frontlijnen staan op een <canvas>: één tekenopdracht per vorm,
// elk beeldje opnieuw, zonder duizenden DOM-elementen. Labels, pijlen en tellers (weinig
// elementen) blijven als SVG erboven. Klikken en hover zoeken de provincie via een raster.

interface Bouw {
  svg: SVGSVGElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  b: number;
  h: number;
  dpr: number;
  proj: ReturnType<typeof geoNaturalEarth1>;
  pad: GeoPath;
  paden: Map<string, Path2D>;
  kaders: Map<string, [number, number, number, number]>;
  raster: Map<string, string[]>;
  achter: Path2D;
  provgrens: Path2D;
  kust: Path2D;
  zee: CanvasGradient;
  zoom: SVGGElement;
  laag: Record<string, SVGGElement>;
}

interface Teken {
  state: WorldState;
  speler: CountryId;
  gekozen: RegionId | null;
  vulling: Map<string, string | CanvasPattern>;
  patronen: CanvasPattern[];
  landgrens: Path2D;
  front: Path2D;
  eigen: Path2D;
}

let B: Bouw | null = null;
let T: Teken | null = null;
let handlers: KaartHandlers | null = null;
let hover: string | null = null;
let beweegt = false;
let stilTimer: ReturnType<typeof setTimeout> | null = null;
let frame = 0;
let vorigeTellerK = 0;
const CEL = 40;
const toets = document.createElement("canvas").getContext("2d")!;

const NIET_GETEKEND = new Set<string>();

/** De wereld vult altijd het scherm: niet verder uitzoomen dan de kaart, niet de oceaan in slepen. */
function begrens() {
  if (!B) return;
  zicht.k = Math.max(1, Math.min(40, zicht.k));
  zicht.x = Math.min(0, Math.max(B.b * (1 - zicht.k), zicht.x));
  zicht.y = Math.min(0, Math.max(B.h * (1 - zicht.k), zicht.y));
}

/** Tekenbuffer: de hele scène (zonder hover/selectie) op het zicht van het laatste stilstaan,
 *  met een rand rondom. Tijdens bewegen wordt alleen deze afbeelding verschoven en geschaald. */
const RAND = 0.35;
const buffer = { doek: document.createElement("canvas"), k: 0, x: 0, y: 0, m: 0, vuil: true };

function tekenScene(ctx: CanvasRenderingContext2D, k: number, x: number, y: number, x0: number, y0: number, x1: number, y1: number) {
  if (!B || !T) return;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const lw = 1 / k;
  ctx.strokeStyle = "rgba(63,107,134,.35)";
  ctx.lineWidth = 7 * lw;
  ctx.stroke(B.kust);
  ctx.fillStyle = "#3a3f42";
  ctx.fill(B.achter);
  for (const p of T.patronen) p.setTransform(new DOMMatrix().scale(1 / k));
  for (const [id, pad] of B.paden) {
    const kd = B.kaders.get(id)!;
    if (kd[2] < x0 || kd[0] > x1 || kd[3] < y0 || kd[1] > y1) continue;
    const v = T.vulling.get(id);
    if (!v) continue;
    ctx.fillStyle = v;
    ctx.fill(pad);
  }
  if (k >= 1.6) {
    ctx.strokeStyle = `rgba(0,0,0,${k < 2.2 ? 0.12 : 0.22})`;
    ctx.lineWidth = 0.5 * lw;
    ctx.stroke(B.provgrens);
  }
  ctx.strokeStyle = "rgba(20,24,28,.8)";
  ctx.lineWidth = 1.8 * lw;
  ctx.stroke(T.landgrens);
  ctx.strokeStyle = "rgba(255,224,138,.55)";
  ctx.lineWidth = 1.6 * lw;
  ctx.stroke(T.eigen);
  ctx.strokeStyle = "rgba(255,60,40,.35)";
  ctx.lineWidth = 9 * lw;
  ctx.stroke(T.front);
  ctx.strokeStyle = "#ff4a3d";
  ctx.lineWidth = 3 * lw;
  ctx.stroke(T.front);
  void x; void y;
}

function vulBuffer() {
  if (!B) return;
  const { dpr, b, h } = B;
  const m = Math.round(Math.max(b, h) * RAND);
  const d = buffer.doek;
  const bw = Math.round((b + 2 * m) * dpr);
  const bh = Math.round((h + 2 * m) * dpr);
  if (d.width !== bw || d.height !== bh) { d.width = bw; d.height = bh; }
  const ctx = d.getContext("2d", { alpha: false })!;
  const { k, x, y } = zicht;
  ctx.setTransform(dpr, 0, 0, dpr, dpr * m, dpr * m);
  ctx.fillStyle = B.zee;
  ctx.fillRect(-m, -m, b + 2 * m, h + 2 * m);
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (x + m), dpr * (y + m));
  tekenScene(ctx, k, x, y, (-x - m) / k, (-y - m) / k, (b + m - x) / k, (h + m - y) / k);
  Object.assign(buffer, { k, x, y, m, vuil: false });
}

/** Eén beeldje: buffer (zo nodig vernieuwd) op het scherm, daarover hover en selectie. */
function teken() {
  frame = 0;
  if (!B || !T) return;
  begrens();
  const { ctx, dpr, b, h } = B;
  const { k, x, y } = zicht;
  const s = buffer.k ? k / buffer.k : 1;
  // Buiten de rand geschoven of te ver gezoomd: ook tijdens bewegen even opnieuw.
  const dx = x - buffer.x * s, dy = y - buffer.y * s;
  const buiten = s < 0.7 || s > 1.6 || Math.abs((x - buffer.x * s)) > buffer.m * s || Math.abs(dy) > buffer.m * s;
  const scherp = !beweegt && (buffer.k !== k || buffer.x !== x || buffer.y !== y);
  if (buffer.vuil || scherp || buiten) vulBuffer();
  const s2 = k / buffer.k;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = B.zee;
  ctx.fillRect(0, 0, b * dpr, h * dpr);
  ctx.setTransform(s2, 0, 0, s2, dpr * (x - buffer.x * s2 - buffer.m * s2), dpr * (y - buffer.y * s2 - buffer.m * s2));
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(buffer.doek, 0, 0);
  void dx;
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
  const lw = 1 / k;
  if (hover && hover !== T.gekozen && B.paden.get(hover)) {
    ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.lineWidth = 1.4 * lw;
    ctx.stroke(B.paden.get(hover)!);
  }
  if (T.gekozen && B.paden.get(T.gekozen)) {
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 2.5 * lw;
    ctx.stroke(B.paden.get(T.gekozen)!);
  }
  // SVG-laag: één transform voor alles, tellers houden hun schermgrootte.
  B.zoom.setAttribute("transform", `translate(${x},${y}) scale(${k})`);
  if (k !== vorigeTellerK && !beweegt) {
    vorigeTellerK = k;
    B.svg.querySelectorAll<SVGElement>(".schaalvast").forEach((g) => g.setAttribute("transform", `translate(${g.dataset.x},${g.dataset.y}) scale(${1 / k})`));
  }
  const ver = k < 2.2;
  const dichtbij = k >= 5;
  if (B.svg.classList.contains("ver") !== ver) B.svg.classList.toggle("ver", ver);
  if (B.svg.classList.contains("dichtbij") !== dichtbij) B.svg.classList.toggle("dichtbij", dichtbij);
}

function vraagTekening() {
  if (!frame) frame = requestAnimationFrame(teken);
}

/** Tijdens slepen/zoomen: elk beeldje tekenen zonder fijne lijnen; na even stilstaan alles. */
function beweeg() {
  begrens();
  beweegt = true;
  if (stilTimer) clearTimeout(stilTimer);
  stilTimer = setTimeout(() => { beweegt = false; vraagTekening(); }, 120);
  vraagTekening();
}

/** Welke provincie ligt onder dit schermpunt. */
function provincieOp(px: number, py: number): string | null {
  if (!B) return null;
  const mx = (px - zicht.x) / zicht.k;
  const my = (py - zicht.y) / zicht.k;
  const kandidaten = B.raster.get(`${Math.floor(mx / CEL)},${Math.floor(my / CEL)}`) ?? [];
  for (const id of kandidaten) {
    const kd = B.kaders.get(id)!;
    if (mx < kd[0] || mx > kd[2] || my < kd[1] || my > kd[3]) continue;
    if (toets.isPointInPath(B.paden.get(id)!, mx, my)) return id;
  }
  return null;
}

let gekoppeld = false;
function koppel(svg: SVGSVGElement) {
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
    beweeg();
  }, { passive: false });
  // Slepen alleen als je op de kaart zelf begint; vensters en knoppen erboven staan los van de kaart.
  let sleep: { x: number; y: number; bewogen: boolean } | null = null;
  svg.addEventListener("pointerdown", (e) => { if (e.button === 0) sleep = { x: e.clientX - zicht.x, y: e.clientY - zicht.y, bewogen: false }; });
  addEventListener("pointermove", (e) => {
    if (sleep && e.buttons) {
      const nx = e.clientX - sleep.x;
      const ny = e.clientY - sleep.y;
      if (Math.abs(nx - zicht.x) + Math.abs(ny - zicht.y) > 2) sleep.bewogen = true;
      zicht.x = nx;
      zicht.y = ny;
      if (sleep.bewogen) { handlers?.tip(null); beweeg(); }
      return;
    }
    if (e.target !== svg || beweegt) return;
    const r = svg.getBoundingClientRect();
    const id = provincieOp(e.clientX - r.left, e.clientY - r.top);
    if (id !== hover) { hover = id; vraagTekening(); }
    handlers?.tip(id, e.clientX, e.clientY);
    svg.style.cursor = id ? "pointer" : "grab";
  });
  svg.addEventListener("mouseleave", () => { if (hover) { hover = null; vraagTekening(); } handlers?.tip(null); });
  addEventListener("pointerup", () => { setTimeout(() => { sleep = null; }, 0); });
  addEventListener("pointercancel", () => { sleep = null; });
  addEventListener("blur", () => { sleep = null; });
  svg.addEventListener("click", (e) => {
    if (sleep?.bewogen) return;
    const r = svg.getBoundingClientRect();
    const id = provincieOp(e.clientX - r.left, e.clientY - r.top);
    if (id) handlers?.opRegio(id);
  });
}

/** Zoom naar een punt (lon/lat) op een zoomniveau. */
export function zoomNaar(lon: number, lat: number, k: number) {
  if (!B) return;
  const [x, y] = B.proj([lon, lat]) ?? [0, 0];
  zicht.k = k;
  zicht.x = B.b / 2 - x * k;
  zicht.y = B.h / 2 - y * k;
  begrens();
  vraagTekening();
}

function bouw(svg: SVGSVGElement) {
  const b = svg.clientWidth || 1200;
  const hg = svg.clientHeight || 700;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  // Passend op het land (zonder Antarctica), niet op de hele bol: minder lege oceaan.
  const proj = geoNaturalEarth1().fitExtent([[0, 0], [b, hg]], { type: "MultiPoint", coordinates: [[-168, 72], [190, 72], [-168, -50], [190, -50], [0, 80], [0, -55]] });
  const pad = geoPath(proj);
  let canvas = document.getElementById("kaartdoek") as HTMLCanvasElement | null;
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.id = "kaartdoek";
    svg.parentElement!.insertBefore(canvas, svg);
  }
  canvas.width = Math.round(b * dpr);
  canvas.height = Math.round(hg * dpr);
  canvas.style.width = `${b}px`;
  canvas.style.height = `${hg}px`;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const zee = ctx.createRadialGradient(b * 0.5, hg * 0.45, 0, b * 0.5, hg * 0.45, Math.max(b, hg) * 0.75);
  zee.addColorStop(0, "#24405a");
  zee.addColorStop(1, "#101c27");

  const paden = new Map<string, Path2D>();
  const kaders = new Map<string, [number, number, number, number]>();
  const raster = new Map<string, string[]>();
  for (const f of provincies.features) {
    const id = String(f.id);
    const d = pad(f as Feature);
    if (!d) continue;
    paden.set(id, new Path2D(d));
    const [[a0, b0], [a1, b1]] = pad.bounds(f as Feature);
    kaders.set(id, [a0, b0, a1, b1]);
    for (let cx = Math.floor(a0 / CEL); cx <= Math.floor(a1 / CEL); cx++) {
      for (let cy = Math.floor(b0 / CEL); cy <= Math.floor(b1 / CEL); cy++) {
        const s = `${cx},${cy}`;
        (raster.get(s) ?? raster.set(s, []).get(s)!).push(id);
      }
    }
  }
  // Kleine provincies eerst testen: een eiland binnen het kader van een groot land wint.
  for (const lijst of raster.values()) lijst.sort((p, q) => { const a = kaders.get(p)!; const c = kaders.get(q)!; return (a[2] - a[0]) * (a[3] - a[1]) - (c[2] - c[0]) * (c[3] - c[1]); });

  const achter = new Path2D();
  for (const f of achtergrond.features) {
    if (f.id === undefined || SPEL_ISO.has(String(f.id))) continue;
    const d = pad(f as Feature);
    if (d) achter.addPath(new Path2D(d));
  }
  const provgrens = new Path2D(pad(mesh(ptopo, pobj, (a, b2) => a !== b2)) ?? "");
  const kust = new Path2D(pad(mesh(wtopo, wtopo.objects.countries as GeometryCollection, (a, b2) => a === b2)) ?? "");
  kust.addPath(new Path2D(pad(mesh(ptopo, pobj, (a, b2) => a === b2)) ?? ""));

  svg.replaceChildren();
  svg.setAttribute("viewBox", `0 0 ${b} ${hg}`);
  const defs = el("defs");
  const marker = el("marker", { id: "pijlpunt", viewBox: "0 0 10 10", refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: "auto-start-reverse" });
  marker.appendChild(el("path", { d: "M0,0 L10,5 L0,10 z", fill: "#f2c94c" }));
  defs.appendChild(marker);
  svg.appendChild(defs);
  const zoom = el("g", { id: "zoomlaag" }) as SVGGElement;
  svg.appendChild(zoom);
  const laag: Record<string, SVGGElement> = {};
  for (const naam of ["pijl", "label", "teller"]) {
    laag[naam] = el("g", { class: `laag-${naam}` }) as SVGGElement;
    zoom.appendChild(laag[naam]!);
  }
  B = { svg, canvas, ctx, b, h: hg, dpr, proj, pad, paden, kaders, raster, achter, provgrens, kust, zee, zoom, laag };
  buffer.vuil = true;
  koppel(svg);
}

/** Streeppatroon voor bezet gebied, in de kleur van de bezetter. */
function streep(ctx: CanvasRenderingContext2D, kleur: string): CanvasPattern {
  const c = document.createElement("canvas");
  c.width = c.height = 6;
  const g = c.getContext("2d")!;
  g.fillStyle = kleur;
  g.fillRect(0, 0, 6, 6);
  g.strokeStyle = "rgba(0,0,0,.35)";
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(-1, 7); g.lineTo(7, -1);
  g.stroke();
  return ctx.createPattern(c, "repeat")!;
}

export function tekenKaart(svg: SVGSVGElement, state: WorldState, speler: CountryId, gekozen: RegionId | null, h: KaartHandlers): void {
  handlers = h;
  const b = svg.clientWidth || 1200;
  const hg = svg.clientHeight || 700;
  const opnieuw = !B || B.svg !== svg || B.b !== b || B.h !== hg;
  // Dezelfde wereld: alleen de selectie (menu's en knoppen raken de kaart dan niet).
  if (!opnieuw && T && T.state === state && T.speler === speler) {
    if (T.gekozen !== gekozen) { T.gekozen = gekozen; vraagTekening(); }
    return;
  }
  if (opnieuw) {
    bouw(svg);
    if (zicht.k === 0) {
      const hs = Object.values(state.regios).find((r) => r.kern === speler && r.hoofdstad);
      zoomNaar(hs?.lon ?? 10, hs?.lat ?? 50, 5);
    }
  }
  stelKleurenIn(state);
  const { pad, proj, ctx, laag } = B!;
  const eigenaar = (id: string) => state.regios[id]?.land ?? "";

  const vulling = new Map<string, string | CanvasPattern>();
  const patronen = new Map<string, CanvasPattern>();
  for (const id of B!.paden.keys()) {
    const r = state.regios[id];
    if (!r) { NIET_GETEKEND.add(id); continue; }
    if (r.land !== r.kern) {
      let p = patronen.get(r.land);
      if (!p) { p = streep(ctx, kleurVan(r.land)); patronen.set(r.land, p); }
      vulling.set(id, p);
    } else vulling.set(id, tint(kleurVan(r.land), id));
  }
  const landgrens = new Path2D(pad(mesh(ptopo, pobj, (a, b2) => a === b2 || eigenaar(String(a.id)) !== eigenaar(String(b2.id)))) ?? "");
  const front = new Path2D(pad(mesh(ptopo, pobj, (a, b2) => a !== b2 && vijanden(state, eigenaar(String(a.id)), eigenaar(String(b2.id))))) ?? "");
  // Rand van het eigen land: zachte gouden lijn, zodat je jezelf altijd terugvindt.
  const eigen = new Path2D(pad(mesh(ptopo, pobj, (a, b2) => (eigenaar(String(a.id)) === speler) !== (eigenaar(String(b2.id)) === speler) || (a === b2 && eigenaar(String(a.id)) === speler))) ?? "");
  T = { state, speler, gekozen, vulling, patronen: [...patronen.values()], landgrens, front, eigen };
  buffer.vuil = true;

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
  vraagTekening();
}
