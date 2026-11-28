// Wereldkaart: Natural Earth-landen (world-atlas 110m, publiek domein) via d3-geo.
// Spellanden krijgen de kleur van de eigenaar van het grootste deel van hun gebied; regio's
// zijn stippen in de kleur van hun eigenaar. Fronten zijn rood, overtochten over zee gestippeld.

import { Delaunay } from "d3-delaunay";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Topology } from "topojson-specification";
import wereld from "world-atlas/countries-110m.json";
import type { CountryId, RegionId, WorldState } from "../engine/core/types.js";
import { vijanden } from "../engine/industry/industry.js";
import { ISO_NUM } from "../scenario/wereld2026.js";

export const KLEUR: Record<CountryId, string> = {
  VS: "#3d6fb6", CN: "#c94040", RU: "#7a4a3a", DE: "#9aa3ad", FR: "#4f7fd1", VK: "#b5466b", JP: "#e38a8a", IN: "#e0913c",
  TR: "#2f9e8f", PL: "#c9506d", NL: "#ef7d1a", BE: "#d8b737", IR: "#4e9a4e", UA: "#e6c94a",
};

const NS = "http://www.w3.org/2000/svg";
const el = (tag: string, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

const landen = feature(wereld as unknown as Topology, (wereld as unknown as Topology).objects.countries!) as unknown as FeatureCollection<Geometry, { name: string }>;
const ISO_NAAR_ID = Object.fromEntries(Object.entries(ISO_NUM).map(([id, iso]) => [iso, id]));

export interface KaartHandlers {
  opLand: (id: CountryId) => void;
  opRegio: (id: RegionId) => void;
  tip: (tekst: string | null, x?: number, y?: number) => void;
}

/** Wie het grootste deel (naar gewicht) van een kernland in handen heeft. */
function hoofdeigenaar(state: WorldState, id: CountryId): CountryId {
  const w: Record<string, number> = {};
  for (const r of Object.values(state.regios)) if (r.kern === id) w[r.land] = (w[r.land] ?? 0) + Math.max(r.gewicht, 0.01);
  return Object.entries(w).sort((a, b) => b[1] - a[1])[0]?.[0] ?? id;
}

/** Zoom en verschuiving blijven bewaard tussen hertekeningen. */
export const zicht = { k: 0, x: 0, y: 0 };

function pasToe(svg: SVGSVGElement) {
  svg.querySelector("#zoomlaag")?.setAttribute("transform", `translate(${zicht.x},${zicht.y}) scale(${zicht.k})`);
  // Stippen en lijnen niet mee laten groeien.
  svg.querySelectorAll<SVGElement>("circle.regio").forEach((c) => c.setAttribute("transform", `translate(${c.getAttribute("cx")},${c.getAttribute("cy")}) scale(${1 / zicht.k}) translate(${-Number(c.getAttribute("cx"))},${-Number(c.getAttribute("cy"))})`));
  svg.querySelectorAll<SVGElement>("line, path.landvorm, path.regiovlak").forEach((l) => l.style.setProperty("vector-effect", "non-scaling-stroke"));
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
    const f = Math.exp(-e.deltaY * 0.0015);
    const k = Math.max(1, Math.min(12, zicht.k * f));
    zicht.x = px - ((px - zicht.x) * k) / zicht.k;
    zicht.y = py - ((py - zicht.y) * k) / zicht.k;
    zicht.k = k;
    pasToe(svg);
  }, { passive: false });
  let sleep: { x: number; y: number } | null = null;
  svg.addEventListener("pointerdown", (e) => { sleep = { x: e.clientX - zicht.x, y: e.clientY - zicht.y }; });
  addEventListener("pointermove", (e) => { if (sleep && e.buttons) { zicht.x = e.clientX - sleep.x; zicht.y = e.clientY - sleep.y; pasToe(svg); } });
  addEventListener("pointerup", () => { sleep = null; });
}

export function tekenKaart(svg: SVGSVGElement, state: WorldState, speler: CountryId, gekozen: RegionId | null, h: KaartHandlers): void {
  const breedte = svg.clientWidth || 900;
  const hoogte = svg.clientHeight || 500;
  const projectie = geoNaturalEarth1().fitExtent([[8, 8], [breedte - 8, hoogte - 8]], { type: "Sphere" });
  const pad = geoPath(projectie);
  svg.replaceChildren();
  svg.setAttribute("viewBox", `0 0 ${breedte} ${hoogte}`);
  const defs = el("defs", {});
  const marker = el("marker", { id: "pijlpunt", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" });
  marker.appendChild(el("path", { d: "M0,0 L10,5 L0,10 z", fill: "var(--accent)" }));
  defs.appendChild(marker);
  svg.appendChild(defs);
  const wereldG = el("g", { id: "zoomlaag" });
  svg.appendChild(wereldG);

  const gLand = el("g", {});
  for (const f of landen.features as Feature<Geometry, { name: string }>[]) {
    const id = ISO_NAAR_ID[String(f.id)];
    const d = pad(f);
    if (!d) continue;
    const p = el("path", { d, class: id ? "landvorm speelbaar" : "landvorm" });
    if (id && state.landen[id]) {
      const eig = hoofdeigenaar(state, id);
      (p as SVGElement).style.fill = KLEUR[eig] ?? "#777";
      (p as SVGElement).style.fillOpacity = id === speler ? "0.9" : "0.55";
      if (id === speler) { (p as SVGElement).style.stroke = "var(--accent)"; (p as SVGElement).style.strokeWidth = "1.2"; }
      p.addEventListener("click", () => h.opLand(id));
      p.addEventListener("mousemove", (e) => h.tip(`${state.landen[id]!.naam}${eig !== id ? ` (grotendeels bezet door ${state.landen[eig]!.naam})` : ""}`, e.clientX, e.clientY));
      p.addEventListener("mouseleave", () => h.tip(null));
    }
    gLand.appendChild(p);
  }
  wereldG.appendChild(gLand);

  // Regiovlakken: elk spelland verdeeld rond zijn regio's, afgesneden op de landsgrens.
  const gVlak = el("g", {});
  for (const f of landen.features as Feature<Geometry, { name: string }>[]) {
    const id = ISO_NAAR_ID[String(f.id)];
    if (!id || !state.landen[id]) continue;
    const d = pad(f);
    if (!d) continue;
    const kern = Object.values(state.regios).filter((r) => r.kern === id);
    if (kern.length < 2) continue;
    const clip = el("clipPath", { id: `clip-${id}` });
    clip.appendChild(el("path", { d }));
    defs.appendChild(clip);
    const [[x0, y0], [x1, y1]] = pad.bounds(f);
    const punten = kern.map((r) => (projectie([r.lon, r.lat]) ?? [0, 0]) as [number, number]);
    const vor = Delaunay.from(punten).voronoi([x0 - 1, y0 - 1, x1 + 1, y1 + 1]);
    const g = el("g", { "clip-path": `url(#clip-${id})` });
    kern.forEach((r, i) => {
      const cel = vor.renderCell(i);
      if (!cel) return;
      const p = el("path", { d: cel, class: "regiovlak" }) as SVGElement;
      p.style.fill = KLEUR[r.land] ?? "#777";
      p.style.fillOpacity = r.land === speler ? "0.9" : "0.6";
      if (r.land !== r.kern) p.style.fill = `url(#bezet-${r.land})`;
      p.addEventListener("click", () => h.opRegio(r.id));
      p.addEventListener("mousemove", (e) => h.tip(`${r.naam} · ${state.landen[r.land]!.naam}${r.land !== r.kern ? " (bezet)" : ""}`, e.clientX, e.clientY));
      p.addEventListener("mouseleave", () => h.tip(null));
      g.appendChild(p);
    });
    gVlak.appendChild(g);
  }
  // Arcering voor bezet gebied, per bezetter.
  for (const bezetter of new Set(Object.values(state.regios).filter((r) => r.land !== r.kern).map((r) => r.land))) {
    const pat = el("pattern", { id: `bezet-${bezetter}`, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
    pat.appendChild(el("rect", { width: 6, height: 6, fill: KLEUR[bezetter] ?? "#777", "fill-opacity": 0.75 }));
    pat.appendChild(el("line", { x1: 0, y1: 0, x2: 0, y2: 6, stroke: "#000", "stroke-opacity": 0.35, "stroke-width": 3 }));
    defs.appendChild(pat);
  }
  wereldG.appendChild(gVlak);

  const xy = (rid: RegionId): [number, number] => {
    const r = state.regios[rid]!;
    return projectie([r.lon, r.lat]) ?? [0, 0];
  };
  const gGrens = el("g", {});
  const gezien = new Set<string>();
  for (const r of Object.values(state.regios)) {
    for (const [lijst, soort] of [[r.buren, "land"], [r.zee, "zee"]] as const) {
      for (const b of lijst) {
        const k = [r.id, b].sort().join("|");
        if (gezien.has(k)) continue;
        gezien.add(k);
        const br = state.regios[b]!;
        const front = vijanden(state, r.land, br.land);
        const [x1, y1] = xy(r.id);
        const [x2, y2] = xy(b);
        // Lange overtochten (Atlantische, Stille Oceaan) niet over de hele kaart trekken.
        if (soort === "zee" && Math.abs(x1 - x2) > breedte * 0.4) continue;
        gGrens.appendChild(el("line", { x1, y1, x2, y2, class: `grens ${soort === "zee" ? "zee" : ""} ${front ? "front" : ""}` }));
      }
    }
  }
  wereldG.appendChild(gGrens);

  const gPijl = el("g", {});
  for (const o of state.frontorders) {
    const [x1, y1] = xy(o.van);
    const [x2, y2] = xy(o.naar);
    gPijl.appendChild(el("line", { x1: x1 + (x2 - x1) * 0.15, y1: y1 + (y2 - y1) * 0.15, x2: x1 + (x2 - x1) * 0.8, y2: y1 + (y2 - y1) * 0.8, class: "pijl" }));
  }
  wereldG.appendChild(gPijl);

  const gRegio = el("g", {});
  for (const r of Object.values(state.regios)) {
    const [x, y] = xy(r.id);
    const straal = 4 + Math.sqrt(Math.max(r.gewicht, 0.05)) * 6;
    const c = el("circle", { cx: x, cy: y, r: straal * 0.6, fill: KLEUR[r.land] ?? "#999", class: `regio ${r.land !== r.kern ? "bezet" : ""} ${gekozen === r.id ? "gekozen" : ""}` });
    c.addEventListener("click", (e) => { e.stopPropagation(); h.opRegio(r.id); });
    c.addEventListener("mousemove", (e) => {
      const v = Object.entries(r.voortgang).filter(([, x]) => x > 0).map(([a, x]) => `aanval ${a} ${x.toFixed(0)}/100`);
      h.tip(`${r.naam} · ${state.landen[r.land]!.naam}${r.land !== r.kern ? ` (bezet, kern ${r.kern})` : ""}\ninfra ${r.infra} · ${r.terrein}${r.fort ? ` · fort ${r.fort}` : ""} · fabrieken ${r.civiel}c/${r.militair}m${v.length ? `\n${v.join(", ")}` : ""}`, e.clientX, e.clientY);
    });
    c.addEventListener("mouseleave", () => h.tip(null));
    gRegio.appendChild(c);
  }
  wereldG.appendChild(gRegio);

  if (zicht.k === 0) {
    // Eerste keer: inzoomen op de hoofdstad van de speler.
    const hs = Object.values(state.regios).find((r) => r.kern === speler && r.hoofdstad);
    const [cx, cy] = hs ? xy(hs.id) : [breedte / 2, hoogte / 2];
    zicht.k = 3;
    zicht.x = breedte / 2 - cx * zicht.k;
    zicht.y = hoogte / 2 - cy * zicht.k;
  }
  koppelZoom(svg);
  pasToe(svg);
}
