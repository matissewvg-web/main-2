// Kleine lijngrafieken, één maatstaf per grafiek (nooit twee schalen in één grafiek).
// Eén reeks: geen legenda, de titel noemt de maatstaf. Hover: verticale lijn + waarde.

import type { Meting } from "../engine/core/types.js";

const KORT = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const nl = (x: number, d = 1) => x.toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });

export interface Reeks {
  sleutel: keyof Meting;
  titel: string;
  eenheid: (x: number) => string;
  minSpan: number;
  drempel?: { waarde: number; label: string };
}

export const REEKSEN: Reeks[] = [
  { sleutel: "bbp", titel: "Bbp (mld per jaar)", eenheid: (x) => nl(x, 0), minSpan: 0 },
  { sleutel: "groei", titel: "Groei (% per jaar)", eenheid: (x) => `${nl(x)}%`, minSpan: 2 },
  { sleutel: "schuldPct", titel: "Staatsschuld (% bbp)", eenheid: (x) => `${nl(x, 0)}%`, minSpan: 10 },
  { sleutel: "tekort", titel: "Begrotingstekort (% bbp)", eenheid: (x) => `${nl(x)}%`, minSpan: 2 },
  { sleutel: "inflatie", titel: "Inflatie (%)", eenheid: (x) => `${nl(x)}%`, minSpan: 2 },
  { sleutel: "werkloosheid", titel: "Werkloosheid (%)", eenheid: (x) => `${nl(x)}%`, minSpan: 2 },
  { sleutel: "stabiliteit", titel: "Stabiliteit", eenheid: (x) => nl(x, 0), minSpan: 10 },
  { sleutel: "peiling", titel: "Peiling", eenheid: (x) => nl(x, 0), minSpan: 10, drempel: { waarde: 50, label: "winnen" } },
];

function maand(beurt: number): string {
  return `${KORT[beurt % 12]} ${2026 + Math.floor(beurt / 12)}`;
}

/** SVG-markup voor één grafiek; interactie wordt gekoppeld door koppelGrafieken. */
export function grafiekSvg(data: Meting[], r: Reeks, breedte = 380, hoogte = 120): string {
  const w = breedte;
  const h = hoogte;
  const m = { l: 44, r: 52, t: 8, b: 20 };
  const vals = data.map((d) => d[r.sleutel] as number);
  let lo = Math.min(...vals, r.drempel?.waarde ?? Infinity);
  let hi = Math.max(...vals, r.drempel?.waarde ?? -Infinity);
  const mid = (lo + hi) / 2;
  const span = Math.max(hi - lo, r.minSpan || Math.abs(mid) * 0.05 || 1);
  lo = mid - span / 2 - span * 0.08;
  hi = mid + span / 2 + span * 0.08;
  const x = (i: number) => m.l + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (w - m.l - m.r));
  const y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * (h - m.t - m.b);
  const pad = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const laatste = vals[vals.length - 1]!;
  const drempel = r.drempel ? `<line x1="${m.l}" x2="${w - m.r}" y1="${y(r.drempel.waarde)}" y2="${y(r.drempel.waarde)}" class="g-drempel"/><text x="${w - m.r + 4}" y="${y(r.drempel.waarde) + 4}" class="g-as">${r.drempel.label}</text>` : "";
  return `<figure class="grafiek"><figcaption>${r.titel}</figcaption>
  <svg viewBox="0 0 ${w} ${h}" width="100%" data-reeks="${r.sleutel}" role="img" aria-label="${r.titel}">
    <line x1="${m.l}" x2="${w - m.r}" y1="${h - m.b}" y2="${h - m.b}" class="g-basis"/>
    <text x="${m.l - 6}" y="${y(hi) + 10}" class="g-as" text-anchor="end">${r.eenheid(hi)}</text>
    <text x="${m.l - 6}" y="${y(lo)}" class="g-as" text-anchor="end">${r.eenheid(lo)}</text>
    <text x="${m.l}" y="${h - 4}" class="g-as">${maand(data[0]!.beurt)}</text>
    <text x="${w - m.r}" y="${h - 4}" class="g-as" text-anchor="end">${maand(data[data.length - 1]!.beurt)}</text>
    ${drempel}
    <path d="${pad}" class="g-lijn"/>
    <circle cx="${x(vals.length - 1)}" cy="${y(laatste)}" r="4" class="g-punt"/>
    <text x="${x(vals.length - 1) + 8}" y="${y(laatste) + 4}" class="g-waarde">${r.eenheid(laatste)}</text>
    <line class="g-kruis" x1="0" x2="0" y1="${m.t}" y2="${h - m.b}" visibility="hidden"/>
    <circle class="g-kruispunt" r="4" visibility="hidden"/>
    <rect x="${m.l}" y="0" width="${w - m.l - m.r}" height="${h}" fill="transparent" class="g-vang"/>
  </svg></figure>`;
}

/** Hover: dichtstbijzijnde maand, verticale lijn en een tooltip met de waarde. */
export function koppelGrafieken(root: HTMLElement, data: Meting[], tip: (t: string | null, x?: number, y?: number) => void): void {
  root.querySelectorAll<SVGSVGElement>("svg[data-reeks]").forEach((svg) => {
    const r = REEKSEN.find((x) => x.sleutel === svg.dataset.reeks)!;
    const vang = svg.querySelector<SVGRectElement>(".g-vang")!;
    const kruis = svg.querySelector<SVGLineElement>(".g-kruis")!;
    const punt = svg.querySelector<SVGCircleElement>(".g-kruispunt")!;
    const lijn = svg.querySelector<SVGPathElement>(".g-lijn")!;
    const punten = (lijn.getAttribute("d") ?? "").split(/[ML]/).filter(Boolean).map((p) => p.split(",").map(Number) as [number, number]);
    vang.addEventListener("mousemove", (e) => {
      const box = svg.getBoundingClientRect();
      const vbx = ((e.clientX - box.left) / box.width) * svg.viewBox.baseVal.width;
      let i = 0;
      for (let j = 1; j < punten.length; j++) if (Math.abs(punten[j]![0] - vbx) < Math.abs(punten[i]![0] - vbx)) i = j;
      const [px, py] = punten[i]!;
      kruis.setAttribute("x1", String(px));
      kruis.setAttribute("x2", String(px));
      kruis.setAttribute("visibility", "visible");
      punt.setAttribute("cx", String(px));
      punt.setAttribute("cy", String(py));
      punt.setAttribute("visibility", "visible");
      tip(`${maand(data[i]!.beurt)}\n${r.titel}: ${r.eenheid(data[i]![r.sleutel] as number)}`, e.clientX, e.clientY);
    });
    vang.addEventListener("mouseleave", () => {
      kruis.setAttribute("visibility", "hidden");
      punt.setAttribute("visibility", "hidden");
      tip(null);
    });
  });
}
