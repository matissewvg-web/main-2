import { kleurVan } from "./kaart.js";
// Vlaggen van alle spellanden als inline SVG (verhouding 3:2, vereenvoudigd waar het embleem klein is).

let teller = 0;

function ster(cx: number, cy: number, r: number, rot = -90): string {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.382;
    const a = ((rot + i * 36) * Math.PI) / 180;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return `<polygon points="${p.join(" ")}"/>`;
}

const h3 = (a: string, b: string, c: string) => `<rect width="90" height="20" fill="${a}"/><rect y="20" width="90" height="20" fill="${b}"/><rect y="40" width="90" height="20" fill="${c}"/>`;
const v3 = (a: string, b: string, c: string) => `<rect width="30" height="60" fill="${a}"/><rect x="30" width="30" height="60" fill="${b}"/><rect x="60" width="30" height="60" fill="${c}"/>`;

const v2 = (a: string, b: string) => `<rect width="45" height="60" fill="${a}"/><rect x="45" width="45" height="60" fill="${b}"/>`;
/** Scandinavisch kruis, met optioneel een smaller binnenkruis. */
const kruis = (bg: string, k: string, binnen?: string) =>
  `<rect width="90" height="60" fill="${bg}"/><path d="M33,0v60M0,30h90" stroke="${k}" stroke-width="${binnen ? 15 : 11}"/>${binnen ? `<path d="M33,0v60M0,30h90" stroke="${binnen}" stroke-width="7"/>` : ""}`;
const schild = (x: number, y: number, kleur: string, rand = "#FFFFFF") => `<path d="M${x - 7},${y - 9}h14v9c0,6 -7,9 -7,9c0,0 -7,-3 -7,-9z" fill="${kleur}" stroke="${rand}" stroke-width="1.2"/>`;

const TEKEN: Record<string, () => string> = {
  NL: () => h3("#AE1C28", "#FFFFFF", "#21468B"),
  DE: () => h3("#000000", "#DD0000", "#FFCE00"),
  RU: () => h3("#FFFFFF", "#0039A6", "#D52B1E"),
  BE: () => v3("#000000", "#FDDA24", "#EF3340"),
  FR: () => v3("#0055A4", "#FFFFFF", "#EF4135"),
  PL: () => `<rect width="90" height="30" fill="#FFFFFF"/><rect y="30" width="90" height="30" fill="#DC143C"/>`,
  UA: () => `<rect width="90" height="30" fill="#0057B7"/><rect y="30" width="90" height="30" fill="#FFD700"/>`,
  JP: () => `<rect width="90" height="60" fill="#FFFFFF"/><circle cx="45" cy="30" r="18" fill="#BC002D"/>`,
  CN: () => `<rect width="90" height="60" fill="#EE1C25"/><g fill="#FFFF00">${ster(15, 15, 9)}${ster(30, 6, 3, -60)}${ster(36, 12, 3, -40)}${ster(36, 21, 3, -90)}${ster(30, 27, 3, -110)}</g>`,
  TR: () => `<rect width="90" height="60" fill="#E30A17"/><circle cx="33" cy="30" r="15" fill="#FFFFFF"/><circle cx="37" cy="30" r="12" fill="#E30A17"/><g fill="#FFFFFF">${ster(52, 30, 7.5, 180)}</g>`,
  IN: () => {
    const spaken = Array.from({ length: 24 }, (_, i) => {
      const a = (i * 15 * Math.PI) / 180;
      return `<line x1="45" y1="30" x2="${(45 + 7.5 * Math.cos(a)).toFixed(2)}" y2="${(30 + 7.5 * Math.sin(a)).toFixed(2)}"/>`;
    }).join("");
    return `${h3("#FF9933", "#FFFFFF", "#138808")}<circle cx="45" cy="30" r="8" fill="none" stroke="#000080" stroke-width="1.2"/><g stroke="#000080" stroke-width="0.6">${spaken}</g>`;
  },
  IR: () => `${h3("#239F40", "#FFFFFF", "#DA0000")}<g fill="#DA0000"><path d="M45 22c-3 3-3 9 0 13c3-4 3-10 0-13z"/><path d="M40 25c-2 4-1 8 3 10c-3-2-4-6-3-10z"/><path d="M50 25c2 4 1 8-3 10c3-2 4-6 3-10z"/></g>`,
  VS: () => {
    const strepen = Array.from({ length: 13 }, (_, i) => `<rect y="${(i * 60) / 13}" width="90" height="${60 / 13}" fill="${i % 2 ? "#FFFFFF" : "#B22234"}"/>`).join("");
    let sterren = "";
    for (let r = 0; r < 9; r++) {
      const n = r % 2 === 0 ? 6 : 5;
      for (let k = 0; k < n; k++) sterren += ster(3 + (r % 2 ? 3 : 0) + k * 6, 2.6 + r * 3.6, 1.3);
    }
    return `${strepen}<rect width="36" height="${(60 / 13) * 7}" fill="#3C3B6E"/><g fill="#FFFFFF">${sterren}</g>`;
  },
  ES: () => `<rect width="90" height="60" fill="#AA151B"/><rect y="15" width="90" height="30" fill="#F1BF00"/>${schild(28, 30, "#AA151B", "#AA151B")}`,
  PT: () => `<rect width="90" height="60" fill="#DA291C"/><rect width="36" height="60" fill="#046A38"/><circle cx="36" cy="30" r="11" fill="none" stroke="#FFE900" stroke-width="2.5"/>${schild(36, 30, "#DA291C", "#FFFFFF")}`,
  IT: () => v3("#009246", "#FFFFFF", "#CE2B37"),
  IE: () => v3("#169B62", "#FFFFFF", "#FF883E"),
  IS: () => kruis("#02529C", "#FFFFFF", "#DC1E35"),
  NO: () => kruis("#BA0C2F", "#FFFFFF", "#00205B"),
  SE: () => kruis("#006AA7", "#FECC02"),
  FI: () => kruis("#FFFFFF", "#002F6C"),
  DK: () => kruis("#C8102E", "#FFFFFF"),
  EE: () => h3("#0072CE", "#000000", "#FFFFFF"),
  LV: () => `<rect width="90" height="60" fill="#9E3039"/><rect y="24" width="90" height="12" fill="#FFFFFF"/>`,
  LT: () => h3("#FDB913", "#006A44", "#C1272D"),
  BY: () => `<rect width="90" height="40" fill="#C8313E"/><rect y="40" width="90" height="20" fill="#4AA657"/><rect width="10" height="60" fill="#FFFFFF"/><path d="M5,0 l4,5 -4,5 -4,-5z M5,15 l4,5 -4,5 -4,-5z M5,30 l4,5 -4,5 -4,-5z M5,45 l4,5 -4,5 -4,-5z" fill="#C8313E"/>`,
  MD: () => `${v3("#0046AE", "#FFD200", "#CC092F")}${schild(45, 30, "#8B5A2B", "#8B5A2B")}`,
  RO: () => v3("#002B7F", "#FCD116", "#CE1126"),
  BG: () => h3("#FFFFFF", "#00966E", "#D62612"),
  GR: () => {
    const strepen = Array.from({ length: 9 }, (_, i) => `<rect y="${(i * 60) / 9}" width="90" height="${60 / 9}" fill="${i % 2 ? "#FFFFFF" : "#0D5EAF"}"/>`).join("");
    const c = (60 / 9) * 5;
    return `${strepen}<rect width="${c}" height="${c}" fill="#0D5EAF"/><path d="M${c / 2},0v${c}M0,${c / 2}h${c}" stroke="#FFFFFF" stroke-width="${60 / 9}"/>`;
  },
  RS: () => `${h3("#C6363C", "#0C4076", "#FFFFFF")}${schild(30, 28, "#C6363C", "#D4AF37")}`,
  HR: () => {
    let ruit = "";
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) ruit += `<rect x="${37 + k * 4}" y="${20 + r * 4}" width="4" height="4" fill="${(r + k) % 2 ? "#FFFFFF" : "#FF0000"}"/>`;
    return `${h3("#FF0000", "#FFFFFF", "#171796")}${ruit}<path d="M37,36h16c0,6 -8,9 -8,9c0,0 -8,-3 -8,-9z" fill="#FF0000"/>`;
  },
  BA: () => {
    let st = "";
    for (let i = 0; i < 8; i++) st += ster(26 + i * 6.5, 4 + i * 7, 2.6);
    return `<rect width="90" height="60" fill="#002395"/><polygon points="30,0 78,0 78,60" fill="#FECB00"/><g fill="#FFFFFF">${st}</g>`;
  },
  SI: () => `${h3("#FFFFFF", "#0000FF", "#FF0000")}${schild(24, 22, "#0000FF", "#FF0000")}`,
  MK: () => {
    const stralen = Array.from({ length: 8 }, (_, i) => {
      const a = (i * 45 * Math.PI) / 180;
      const x = 45 + 60 * Math.cos(a);
      const y = 30 + 60 * Math.sin(a);
      const b = a + 0.18;
      const x2 = 45 + 60 * Math.cos(b);
      const y2 = 30 + 60 * Math.sin(b);
      return `<polygon points="45,30 ${x.toFixed(1)},${y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}"/>`;
    }).join("");
    return `<rect width="90" height="60" fill="#D20000"/><g fill="#FFE600">${stralen}</g><circle cx="45" cy="30" r="8" fill="#FFE600" stroke="#D20000" stroke-width="1.5"/>`;
  },
  AL: () => `<rect width="90" height="60" fill="#E41E20"/><path d="M45,14 l4,6 9,-4 -3,8 8,2 -8,4 4,7 -9,-2 -1,9 -4,-6 -4,6 -1,-9 -9,2 4,-7 -8,-4 8,-2 -3,-8 9,4z" fill="#000000"/>`,
  ME: () => `<rect width="90" height="60" fill="#D4AF37"/><rect x="3" y="3" width="84" height="54" fill="#C40308"/>${schild(45, 30, "#D4AF37", "#D4AF37")}`,
  XK: () => {
    let st = "";
    for (let i = 0; i < 6; i++) st += ster(27 + i * 7.2, 12 - Math.sin((i / 5) * Math.PI) * 5, 2.6);
    return `<rect width="90" height="60" fill="#244AA5"/><g fill="#FFFFFF">${st}</g><path d="M34,24 l10,-3 12,4 4,10 -6,10 -10,3 -8,-6 -4,-9z" fill="#D0A650"/>`;
  },
  AT: () => h3("#C8102E", "#FFFFFF", "#C8102E"),
  CH: () => `<rect width="90" height="60" fill="#DA291C"/><path d="M45,16v28M31,30h28" stroke="#FFFFFF" stroke-width="9"/>`,
  CZ: () => `<rect width="90" height="30" fill="#FFFFFF"/><rect y="30" width="90" height="30" fill="#D7141A"/><polygon points="0,0 45,30 0,60" fill="#11457E"/>`,
  SK: () => `${h3("#FFFFFF", "#0B4EA2", "#EE1C25")}${schild(30, 30, "#EE1C25", "#FFFFFF")}<path d="M30,23v13M26,27h8M27,31h6" stroke="#FFFFFF" stroke-width="1.6"/>`,
  HU: () => h3("#CD2A3E", "#FFFFFF", "#436F4D"),
  LU: () => h3("#EF3340", "#FFFFFF", "#00A3E0"),
  MT: () => `${v2("#FFFFFF", "#CF142B")}<path d="M12,5v10M7,10h10" stroke="#A0A0A0" stroke-width="3"/>`,
  CY: () => `<rect width="90" height="60" fill="#FFFFFF"/><path d="M28,26 l14,-6 16,-2 10,-6 -4,8 -10,6 -12,8 -12,0z" fill="#D57800"/><path d="M34,42 q11,8 22,0" stroke="#4E5B31" stroke-width="2.5" fill="none"/>`,
  VK: () => {
    const id = `uj${++teller}`;
    return `<clipPath id="${id}"><path d="M45,30 h45 v30 z v30 h-45 z h-45 v-30 z v-30 h45 z"/></clipPath>
      <rect width="90" height="60" fill="#012169"/>
      <path d="M0,0 L90,60 M90,0 L0,60" stroke="#FFFFFF" stroke-width="12"/>
      <path d="M0,0 L90,60 M90,0 L0,60" clip-path="url(#${id})" stroke="#C8102E" stroke-width="7"/>
      <path d="M45,0 v60 M0,30 h90" stroke="#FFFFFF" stroke-width="18"/>
      <path d="M45,0 v60 M0,30 h90" stroke="#C8102E" stroke-width="11"/>`;
  },
};

/** SVG-markup van een vlag. Breedte in px; hoogte volgt 3:2. */
export function vlag(land: string, breedte = 48, klasse = "vlag"): string {
  // Landen zonder eigen tekening: een eenvoudige banier in de kaartkleur met de landcode.
  const inhoud = TEKEN[land]?.() ?? `<rect width="90" height="60" fill="${kleurVan(land)}"/><rect y="40" width="90" height="20" fill="#000" fill-opacity=".25"/><text x="45" y="36" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="24" fill="#fff" fill-opacity=".9">${land}</text>`;
  return `<svg class="${klasse}" viewBox="0 0 90 60" width="${breedte}" height="${(breedte * 2) / 3}" preserveAspectRatio="none" aria-label="vlag ${land}">${inhoud}</svg>`;
}
