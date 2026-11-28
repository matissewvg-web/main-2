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

// ── Eenvoudige bouwstenen voor de rest van de wereld ─────────────────────
const hN = (...k: string[]) => k.map((c, i) => `<rect y="${(i * 60) / k.length}" width="90" height="${60 / k.length + 0.5}" fill="${c}"/>`).join("");
const vN = (...k: string[]) => k.map((c, i) => `<rect x="${(i * 90) / k.length}" width="${90 / k.length + 0.5}" height="60" fill="${c}"/>`).join("");
const schijf = (cx: number, cy: number, r: number, k: string) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${k}"/>`;
const sterK = (cx: number, cy: number, r: number, k: string, rot = -90) => `<g fill="${k}">${ster(cx, cy, r, rot)}</g>`;
const hoek = (k: string, diepte = 36) => `<polygon points="0,0 ${diepte},30 0,60" fill="${k}"/>`;
const maan = (cx: number, cy: number, r: number, k: string, bg: string) => `${schijf(cx, cy, r, k)}${schijf(cx + r * 0.35, cy, r * 0.82, bg)}`;
const kanton = (inhoud: string) => `<g transform="scale(.5)">${inhoud}</g>`;
const strepen = (n: number, a: string, b: string) => Array.from({ length: n }, (_, i) => `<rect y="${(i * 60) / n}" width="90" height="${60 / n + 0.3}" fill="${i % 2 ? b : a}"/>`).join("");
const zon = (cx: number, cy: number, r: number, k: string) => `${schijf(cx, cy, r, k)}<g stroke="${k}" stroke-width="1.6">${Array.from({ length: 12 }, (_, i) => { const a = (i * 30 * Math.PI) / 180; return `<line x1="${cx + r * 1.2 * Math.cos(a)}" y1="${cy + r * 1.2 * Math.sin(a)}" x2="${cx + r * 1.8 * Math.cos(a)}" y2="${cy + r * 1.8 * Math.sin(a)}"/>`; }).join("")}</g>`;

const WERELD: Record<string, () => string> = {
  CA: () => `<rect width="90" height="60" fill="#fff"/><rect width="22.5" height="60" fill="#D52B1E"/><rect x="67.5" width="22.5" height="60" fill="#D52B1E"/><path d="M45,14 l3,7 5,-2 -2,9 6,-2 -2,5 5,3 -12,4 1,5 h-8 l1,-5 -12,-4 5,-3 -2,-5 6,2 -2,-9 5,2z" fill="#D52B1E"/>`,
  MX: () => `${v3("#006847", "#FFFFFF", "#CE1126")}${schijf(45, 30, 7, "#8C5A2B")}`,
  BR: () => `<rect width="90" height="60" fill="#009C3B"/><polygon points="45,7 83,30 45,53 7,30" fill="#FFDF00"/>${schijf(45, 30, 12, "#002776")}<path d="M34,28 q11,-4 22,3" stroke="#fff" stroke-width="2" fill="none"/>`,
  AR: () => `${h3("#74ACDF", "#FFFFFF", "#74ACDF")}${zon(45, 30, 5, "#F6B40E")}`,
  CO: () => `<rect width="90" height="30" fill="#FCD116"/><rect y="30" width="90" height="15" fill="#003893"/><rect y="45" width="90" height="15" fill="#CE1126"/>`,
  EC: () => `<rect width="90" height="30" fill="#FFDD00"/><rect y="30" width="90" height="15" fill="#034EA2"/><rect y="45" width="90" height="15" fill="#ED1C24"/>${schijf(45, 30, 7, "#7a5a2b")}`,
  VE: () => `${h3("#FFCC00", "#00247D", "#CF142B")}${Array.from({ length: 8 }, (_, i) => sterK(45 + 16 * Math.cos(Math.PI * (1.1 + i * 0.114)), 38 + 16 * Math.sin(Math.PI * (1.1 + i * 0.114)), 2.2, "#fff")).join("")}`,
  CL: () => `<rect width="90" height="30" fill="#fff"/><rect y="30" width="90" height="30" fill="#D52B1E"/><rect width="30" height="30" fill="#0039A6"/>${sterK(15, 15, 7, "#fff")}`,
  PE: () => v3("#D91023", "#FFFFFF", "#D91023"),
  BO: () => h3("#D52B1E", "#F9E300", "#007934"),
  PY: () => `${h3("#D52B1E", "#FFFFFF", "#0038A8")}${schijf(45, 30, 5, "#fff")}<circle cx="45" cy="30" r="5" fill="none" stroke="#0038A8"/>`,
  UY: () => `${strepen(9, "#fff", "#0038A8")}<rect width="33" height="33" fill="#fff"/>${zon(16.5, 16.5, 5, "#FCD116")}`,
  GY: () => `<rect width="90" height="60" fill="#009E49"/><polygon points="0,0 90,30 0,60" fill="#FCD116" stroke="#fff" stroke-width="3"/><polygon points="0,0 45,30 0,60" fill="#CE1126" stroke="#000" stroke-width="2"/>`,
  SR: () => `${hN("#377E3F", "#FFFFFF", "#B40A2D", "#B40A2D", "#FFFFFF", "#377E3F")}${sterK(45, 30, 8, "#ECC81D")}`,
  CU: () => `${strepen(5, "#002A8F", "#FFFFFF")}${hoek("#CF142B", 40)}${sterK(13, 30, 6, "#fff")}`,
  DO: () => `<rect width="90" height="60" fill="#fff"/><rect width="39" height="25" fill="#002D62"/><rect x="51" width="39" height="25" fill="#CE1126"/><rect y="35" width="39" height="25" fill="#CE1126"/><rect x="51" y="35" width="39" height="25" fill="#002D62"/>`,
  HT: () => `<rect width="90" height="30" fill="#00209F"/><rect y="30" width="90" height="30" fill="#D21034"/><rect x="35" y="22" width="20" height="16" fill="#fff"/>`,
  JM: () => `<rect width="90" height="60" fill="#009B3A"/><polygon points="0,0 45,30 0,60" fill="#000"/><polygon points="90,0 45,30 90,60" fill="#000"/><path d="M0,0 L90,60 M90,0 L0,60" stroke="#FED100" stroke-width="9"/>`,
  TT: () => `<rect width="90" height="60" fill="#CE1126"/><path d="M5,-5 L95,65" stroke="#fff" stroke-width="20"/><path d="M5,-5 L95,65" stroke="#000" stroke-width="14"/>`,
  BS: () => `${h3("#00778B", "#FFC72C", "#00778B")}${hoek("#000", 32)}`,
  GT: () => `${v3("#4997D0", "#FFFFFF", "#4997D0")}${schijf(45, 30, 5, "#6a9a4a")}`,
  HN: () => `${h3("#18C3DF", "#FFFFFF", "#18C3DF")}${[[45, 30], [36, 26], [36, 34], [54, 26], [54, 34]].map(([x, y]) => sterK(x!, y!, 2.4, "#18C3DF")).join("")}`,
  SV: () => `${h3("#0F47AF", "#FFFFFF", "#0F47AF")}${schijf(45, 30, 5, "#e0c060")}`,
  NI: () => `${h3("#0067C6", "#FFFFFF", "#0067C6")}<polygon points="45,24 51,35 39,35" fill="#4a9a4a"/>`,
  CR: () => hN("#002B7F", "#FFFFFF", "#CE1126", "#CE1126", "#FFFFFF", "#002B7F"),
  PA: () => `<rect width="90" height="60" fill="#fff"/><rect x="45" width="45" height="30" fill="#DA121A"/><rect y="30" width="45" height="30" fill="#072357"/>${sterK(22, 15, 6, "#072357")}${sterK(67, 45, 6, "#DA121A")}`,
  BZ: () => `<rect width="90" height="60" fill="#CE1126"/><rect y="5" width="90" height="50" fill="#003F87"/>${schijf(45, 30, 15, "#fff")}${schijf(45, 30, 10, "#4a8a3a")}`,
  BB: () => `${v3("#00267F", "#FFC726", "#00267F")}<path d="M45,18 v24 M38,22 q0,10 7,10 q7,0 7,-10" stroke="#000" stroke-width="2.4" fill="none"/>`,
  KR: () => `<rect width="90" height="60" fill="#fff"/><path d="M33,30 a12,12 0 0 1 24,0z" fill="#CD2E3A"/><path d="M33,30 a12,12 0 0 0 24,0z" fill="#0047A0"/><g stroke="#000" stroke-width="2"><path d="M14,12 l8,-6 M16,15 l8,-6 M18,18 l8,-6 M76,12 l-8,-6 M74,15 l-8,-6 M72,18 l-8,-6 M14,48 l8,6 M16,45 l8,6 M18,42 l8,6 M76,48 l-8,6 M74,45 l-8,6 M72,42 l-8,6"/></g>`,
  KP: () => `${hN("#024FA2", "#FFFFFF", "#ED1C27", "#ED1C27", "#ED1C27", "#FFFFFF", "#024FA2")}${schijf(30, 30, 9, "#fff")}${sterK(30, 30, 8, "#ED1C27")}`,
  TW: () => `<rect width="90" height="60" fill="#FE0000"/><rect width="45" height="30" fill="#000095"/>${zon(22.5, 15, 5, "#fff")}`,
  ID: () => `<rect width="90" height="30" fill="#CE1126"/><rect y="30" width="90" height="30" fill="#fff"/>`,
  PH: () => `<rect width="90" height="30" fill="#0038A8"/><rect y="30" width="90" height="30" fill="#CE1126"/><polygon points="0,0 52,30 0,60" fill="#fff"/>${zon(17, 30, 5, "#FCD116")}`,
  VN: () => `<rect width="90" height="60" fill="#DA251D"/>${sterK(45, 30, 14, "#FFFF00")}`,
  TH: () => hN("#A51931", "#F4F5F8", "#2D2A4A", "#2D2A4A", "#F4F5F8", "#A51931"),
  MY: () => `${strepen(14, "#CC0001", "#FFFFFF")}<rect width="45" height="34" fill="#010066"/>${maan(17, 17, 10, "#FC0", "#010066")}${sterK(32, 17, 6, "#FC0")}`,
  SG: () => `<rect width="90" height="30" fill="#EF3340"/><rect y="30" width="90" height="30" fill="#fff"/>${maan(16, 15, 9, "#fff", "#EF3340")}`,
  MM: () => `${h3("#FECB00", "#34B233", "#EA2839")}${sterK(45, 32, 18, "#fff")}`,
  KH: () => `${hN("#032EA1", "#E00025", "#E00025", "#032EA1")}<rect x="33" y="22" width="24" height="16" fill="#fff"/>`,
  LA: () => `${hN("#CE1126", "#002868", "#002868", "#CE1126")}${schijf(45, 30, 10, "#fff")}`,
  BD: () => `<rect width="90" height="60" fill="#006A4E"/>${schijf(40, 30, 15, "#F42A41")}`,
  PK: () => `<rect width="90" height="60" fill="#01411C"/><rect width="22" height="60" fill="#fff"/>${maan(55, 30, 14, "#fff", "#01411C")}${sterK(66, 22, 5, "#fff")}`,
  LK: () => `<rect width="90" height="60" fill="#FFB700"/><rect x="4" y="4" width="10" height="52" fill="#005F56"/><rect x="14" y="4" width="10" height="52" fill="#FF5B00"/><rect x="28" y="4" width="58" height="52" fill="#8D153A"/>`,
  NP: () => `<rect width="90" height="60" fill="#1b2026"/><path d="M28,2 L70,28 H40 L70,58 H28z" fill="#DC143C" stroke="#003893" stroke-width="3"/>`,
  BT: () => `<polygon points="0,0 90,0 0,60" fill="#FFD520"/><polygon points="90,0 90,60 0,60" fill="#FF4E12"/>${schijf(45, 30, 8, "#fff")}`,
  MV: () => `<rect width="90" height="60" fill="#D21034"/><rect x="18" y="12" width="54" height="36" fill="#007E3A"/>${maan(45, 30, 10, "#fff", "#007E3A")}`,
  AF: () => `<rect width="90" height="60" fill="#fff"/><rect x="15" y="24" width="60" height="6" fill="#000"/>`,
  MN: () => `${v3("#C4272F", "#015197", "#C4272F")}${schijf(15, 22, 4, "#F9CF02")}<rect x="11" y="28" width="8" height="18" fill="#F9CF02"/>`,
  KZ: () => `<rect width="90" height="60" fill="#00AFCA"/>${zon(45, 26, 8, "#FEC50C")}`,
  UZ: () => `${h3("#0099B5", "#FFFFFF", "#1EB53A")}<rect y="19" width="90" height="2" fill="#CE1126"/><rect y="39" width="90" height="2" fill="#CE1126"/>${maan(14, 10, 6, "#fff", "#0099B5")}`,
  TM: () => `<rect width="90" height="60" fill="#00843D"/><rect x="12" width="14" height="60" fill="#D22630"/>${maan(40, 15, 7, "#fff", "#00843D")}`,
  KG: () => `<rect width="90" height="60" fill="#E8112D"/>${zon(45, 30, 8, "#FFEF00")}`,
  TJ: () => `${hN("#CC0000", "#FFFFFF", "#FFFFFF", "#006600")}<path d="M38,32 h14 l-2,-6 -5,3 -5,-3z" fill="#F8C300"/>`,
  AZ: () => `${h3("#0092BC", "#E4002B", "#00AF66")}${maan(42, 30, 7, "#fff", "#E4002B")}${sterK(51, 30, 3.5, "#fff")}`,
  GE: () => `<rect width="90" height="60" fill="#fff"/><path d="M45,0v60M0,30h90" stroke="#FF0000" stroke-width="12"/>${[[20, 14], [70, 14], [20, 46], [70, 46]].map(([x, y]) => `<path d="M${x},${y! - 6}v12M${x! - 6},${y}h12" stroke="#FF0000" stroke-width="4"/>`).join("")}`,
  AM: () => h3("#D90012", "#0033A0", "#F2A800"),
  TL: () => `<rect width="90" height="60" fill="#DC241F"/><polygon points="0,0 45,30 0,60" fill="#FFC726"/><polygon points="0,0 30,30 0,60" fill="#000"/>${sterK(10, 30, 6, "#fff")}`,
  BN: () => `<rect width="90" height="60" fill="#F7E017"/><path d="M0,14 L90,40" stroke="#fff" stroke-width="10"/><path d="M0,24 L90,50" stroke="#000" stroke-width="8"/>${schijf(45, 30, 8, "#CF1126")}`,
  PG: () => `<polygon points="0,0 90,0 90,60" fill="#CE1126"/><polygon points="0,0 0,60 90,60" fill="#000"/>${[[18, 36], [26, 44], [14, 48], [22, 54]].map(([x, y]) => sterK(x!, y!, 2.5, "#fff")).join("")}<path d="M58,12 q12,4 18,14 q-10,-4 -18,-2z" fill="#FCD116"/>`,
  SA: () => `<rect width="90" height="60" fill="#006C35"/><rect x="22" y="20" width="46" height="8" rx="2" fill="#fff"/><path d="M22,40 h46" stroke="#fff" stroke-width="2.5"/>`,
  AE: () => `${h3("#00732F", "#FFFFFF", "#000000")}<rect width="24" height="60" fill="#FF0000"/>`,
  QA: () => `<rect width="90" height="60" fill="#8D1B3D"/><path d="M0,0 h30 l8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 8,3.3 -8,3.3 h-30z" fill="#fff"/>`,
  KW: () => `${h3("#007A3D", "#FFFFFF", "#CE1126")}<polygon points="0,0 22,20 22,40 0,60" fill="#000"/>`,
  BH: () => `<rect width="90" height="60" fill="#CE1126"/><path d="M0,0 h22 l10,6 -10,6 10,6 -10,6 10,6 -10,6 10,6 -10,6 10,6 -10,6 h-22z" fill="#fff"/>`,
  OM: () => `${h3("#FFFFFF", "#DB161B", "#008000")}<rect width="28" height="60" fill="#DB161B"/>`,
  YE: () => h3("#CE1126", "#FFFFFF", "#000000"),
  IQ: () => `${h3("#CE1126", "#FFFFFF", "#000000")}<path d="M30,33 h30" stroke="#007A3D" stroke-width="3"/>`,
  SY: () => `${h3("#007A3D", "#FFFFFF", "#000000")}${[30, 45, 60].map((x) => sterK(x, 30, 5, "#CE1126")).join("")}`,
  JO: () => `${h3("#000000", "#FFFFFF", "#007A3D")}${hoek("#CE1126", 40)}${sterK(14, 30, 4, "#fff")}`,
  LB: () => `${hN("#ED1C24", "#FFFFFF", "#FFFFFF", "#ED1C24")}<polygon points="45,17 58,42 32,42" fill="#00A651"/>`,
  IL: () => `<rect width="90" height="60" fill="#fff"/><rect y="7" width="90" height="8" fill="#0038B8"/><rect y="45" width="90" height="8" fill="#0038B8"/><g fill="none" stroke="#0038B8" stroke-width="2.2"><polygon points="45,19 54,35 36,35"/><polygon points="45,41 54,25 36,25"/></g>`,
  PS: () => `${h3("#000000", "#FFFFFF", "#007A3D")}${hoek("#CE1126", 36)}`,
  EG: () => `${h3("#CE1126", "#FFFFFF", "#000000")}<path d="M41,24 h8 l-1,12 h-6z" fill="#C09300"/>`,
  LY: () => `${hN("#E70013", "#000000", "#000000", "#239E46")}${maan(43, 30, 6, "#fff", "#000")}${sterK(50, 30, 3, "#fff")}`,
  TN: () => `<rect width="90" height="60" fill="#E70013"/>${schijf(45, 30, 15, "#fff")}${maan(43, 30, 10, "#E70013", "#fff")}${sterK(48, 30, 5, "#E70013")}`,
  DZ: () => `${v2("#006233", "#FFFFFF")}${maan(45, 30, 13, "#D21034", "#fff")}${sterK(52, 30, 5, "#D21034")}`,
  MA: () => `<rect width="90" height="60" fill="#C1272D"/><g fill="none" stroke="#006233" stroke-width="2.4">${ster(45, 31, 13)}</g>`,
  MR: () => `<rect width="90" height="60" fill="#00A95C"/><rect width="90" height="9" fill="#D01C1F"/><rect y="51" width="90" height="9" fill="#D01C1F"/><path d="M33,24 a12,12 0 0 0 24,0 a12,10 0 0 1 -24,0z" fill="#FFD700"/>${sterK(45, 20, 4, "#FFD700")}`,
  ML: () => v3("#14B53A", "#FCD116", "#CE1126"),
  NE: () => `${h3("#E05206", "#FFFFFF", "#0DB02B")}${schijf(45, 30, 6, "#E05206")}`,
  TD: () => v3("#002664", "#FECB00", "#C60C30"),
  SD: () => `${h3("#D21034", "#FFFFFF", "#000000")}${hoek("#007229", 32)}`,
  SS: () => `${h3("#000000", "#DA121A", "#078930")}<rect y="19" width="90" height="3" fill="#fff"/><rect y="38" width="90" height="3" fill="#fff"/>${hoek("#0F47AF", 36)}${sterK(12, 30, 5, "#FCDD09")}`,
  ET: () => `${h3("#078930", "#FCDD09", "#DA121A")}${schijf(45, 30, 12, "#0F47AF")}<g fill="none" stroke="#FCDD09" stroke-width="1.6">${ster(45, 30, 8)}</g>`,
  ER: () => `<polygon points="0,0 90,0 0,30" fill="#4AA02C"/><polygon points="0,60 90,60 0,30" fill="#418FDE"/><polygon points="0,0 90,30 0,60" fill="#EA0437"/>`,
  DJ: () => `<rect width="90" height="30" fill="#6AB2E7"/><rect y="30" width="90" height="30" fill="#12AD2B"/><polygon points="0,0 45,30 0,60" fill="#fff"/>${sterK(14, 30, 5, "#D7141A")}`,
  SO: () => `<rect width="90" height="60" fill="#4189DD"/>${sterK(45, 30, 12, "#fff")}`,
  KE: () => `${h3("#000000", "#BB0000", "#006600")}<rect y="19" width="90" height="3" fill="#fff"/><rect y="38" width="90" height="3" fill="#fff"/><ellipse cx="45" cy="30" rx="7" ry="14" fill="#BB0000" stroke="#000" stroke-width="1.5"/>`,
  UG: () => `${hN("#000", "#FCDC04", "#D90000", "#000", "#FCDC04", "#D90000")}${schijf(45, 30, 9, "#fff")}`,
  TZ: () => `<polygon points="0,0 90,0 0,60" fill="#1EB53A"/><polygon points="90,0 90,60 0,60" fill="#00A3DD"/><path d="M-5,63 L95,-3" stroke="#FCD116" stroke-width="18"/><path d="M-5,63 L95,-3" stroke="#000" stroke-width="12"/>`,
  RW: () => `<rect width="90" height="30" fill="#20603D"/><rect width="90" height="22" fill="#00A1DE"/><rect y="30" width="90" height="15" fill="#FAD201"/><rect y="45" width="90" height="15" fill="#20603D"/>${zon(74, 10, 3.5, "#FAD201")}`,
  BI: () => `<polygon points="0,0 90,0 45,30" fill="#CE1126"/><polygon points="0,60 90,60 45,30" fill="#CE1126"/><polygon points="0,0 45,30 0,60" fill="#1EB53A"/><polygon points="90,0 45,30 90,60" fill="#1EB53A"/><path d="M0,0 L90,60 M90,0 L0,60" stroke="#fff" stroke-width="7"/>${schijf(45, 30, 12, "#fff")}`,
  CD: () => `<rect width="90" height="60" fill="#007FFF"/><path d="M-5,65 L95,-5" stroke="#F7D618" stroke-width="20"/><path d="M-5,65 L95,-5" stroke="#CE1021" stroke-width="13"/>${sterK(15, 13, 7, "#F7D618")}`,
  CG: () => `<polygon points="0,0 60,0 0,60" fill="#009543"/><polygon points="90,0 90,60 30,60" fill="#DC241F"/><polygon points="60,0 90,0 30,60 0,60" fill="#FBDE4A"/>`,
  GA: () => h3("#009E60", "#FCD116", "#3A75C4"),
  GQ: () => `${h3("#3E9A00", "#FFFFFF", "#E32118")}${hoek("#0073CE", 24)}`,
  CM: () => `${v3("#007A5E", "#CE1126", "#FCD116")}${sterK(45, 30, 7, "#FCD116")}`,
  CF: () => `${hN("#003082", "#FFFFFF", "#289728", "#FFCE00")}<rect x="38" width="14" height="60" fill="#D21034"/>${sterK(12, 7, 4, "#FFCE00")}`,
  NG: () => v3("#008751", "#FFFFFF", "#008751"),
  GH: () => `${h3("#CE1126", "#FCD116", "#006B3F")}${sterK(45, 30, 8, "#000")}`,
  CI: () => v3("#F77F00", "#FFFFFF", "#009E60"),
  BF: () => `<rect width="90" height="30" fill="#EF2B2D"/><rect y="30" width="90" height="30" fill="#009E49"/>${sterK(45, 30, 8, "#FCD116")}`,
  TG: () => `${strepen(5, "#006A4E", "#FFCE00")}<rect width="36" height="36" fill="#D21034"/>${sterK(18, 18, 8, "#fff")}`,
  BJ: () => `<rect width="90" height="30" fill="#FCD116"/><rect y="30" width="90" height="30" fill="#E8112D"/><rect width="36" height="60" fill="#008751"/>`,
  SN: () => `${v3("#00853F", "#FDEF42", "#E31B23")}${sterK(45, 30, 7, "#00853F")}`,
  GM: () => `${h3("#CE1126", "#0C1C8C", "#3A7728")}<rect y="19" width="90" height="2.5" fill="#fff"/><rect y="38.5" width="90" height="2.5" fill="#fff"/>`,
  GW: () => `<rect width="90" height="30" fill="#FCD116"/><rect y="30" width="90" height="30" fill="#009E49"/><rect width="30" height="60" fill="#CE1126"/>${sterK(15, 30, 7, "#000")}`,
  GN: () => v3("#CE1126", "#FCD116", "#009460"),
  SL: () => h3("#1EB53A", "#FFFFFF", "#0072C6"),
  LR: () => `${strepen(11, "#BF0A30", "#FFFFFF")}<rect width="30" height="27" fill="#002868"/>${sterK(15, 13.5, 7, "#fff")}`,
  CV: () => `<rect width="90" height="60" fill="#003893"/><rect y="33" width="90" height="10" fill="#fff"/><rect y="36" width="90" height="4" fill="#CF2027"/>${Array.from({ length: 10 }, (_, i) => sterK(33 + 13 * Math.cos((i * 36 * Math.PI) / 180), 38 + 13 * Math.sin((i * 36 * Math.PI) / 180), 1.8, "#F7D116")).join("")}`,
  AO: () => `<rect width="90" height="30" fill="#CC092F"/><rect y="30" width="90" height="30" fill="#000"/><path d="M38,24 a9,9 0 1 0 14,8" stroke="#FFCB00" stroke-width="2.4" fill="none"/>${sterK(42, 26, 3, "#FFCB00")}`,
  ZM: () => `<rect width="90" height="60" fill="#198A00"/><rect x="60" y="24" width="10" height="36" fill="#DE2010"/><rect x="70" y="24" width="10" height="36" fill="#000"/><rect x="80" y="24" width="10" height="36" fill="#EF7D00"/>`,
  ZW: () => `${hN("#006400", "#FFD200", "#D40000", "#000000", "#D40000", "#FFD200", "#006400")}<polygon points="0,0 34,30 0,60" fill="#fff" stroke="#000"/>${sterK(11, 30, 5, "#D40000")}`,
  MW: () => `${h3("#000000", "#CE1126", "#339E35")}${zon(45, 16, 5, "#CE1126")}`,
  MZ: () => `${h3("#007168", "#000000", "#FCE100")}<rect y="19" width="90" height="2" fill="#fff"/><rect y="39" width="90" height="2" fill="#fff"/>${hoek("#D21034", 36)}${sterK(13, 30, 6, "#FCE100")}`,
  MG: () => `<rect width="90" height="30" fill="#FC3D32"/><rect y="30" width="90" height="30" fill="#007E3A"/><rect width="30" height="60" fill="#fff"/>`,
  NA: () => `<polygon points="0,0 90,0 0,60" fill="#003580"/><polygon points="90,0 90,60 0,60" fill="#009543"/><path d="M-5,63 L95,-3" stroke="#fff" stroke-width="20"/><path d="M-5,63 L95,-3" stroke="#D21034" stroke-width="14"/>${zon(16, 14, 4, "#FFCE00")}`,
  BW: () => `<rect width="90" height="60" fill="#75AADB"/><rect y="24" width="90" height="12" fill="#fff"/><rect y="26.5" width="90" height="7" fill="#000"/>`,
  ZA: () => `<rect width="90" height="30" fill="#E03C31"/><rect y="30" width="90" height="30" fill="#001489"/><path d="M0,0 L40,30 L0,60 M40,30 H90" stroke="#fff" stroke-width="20" fill="none"/><path d="M0,0 L40,30 L0,60 M40,30 H90" stroke="#007749" stroke-width="12" fill="none"/><polygon points="0,10 26,30 0,50" fill="#FFB81C"/><polygon points="0,16 18,30 0,44" fill="#000"/>`,
  LS: () => `${h3("#00209F", "#FFFFFF", "#009543")}<path d="M38,35 l7,-10 7,10z" fill="#000"/>`,
  SZ: () => `${hN("#3E5EB9", "#FFD900", "#B10C0C", "#B10C0C", "#FFD900", "#3E5EB9")}<ellipse cx="45" cy="30" rx="14" ry="7" fill="#fff" stroke="#000"/>`,
  MU: () => hN("#EA2839", "#1A206D", "#FFD500", "#00A551"),
  SC: () => `<polygon points="0,60 0,0 30,0" fill="#003F87"/><polygon points="0,60 30,0 60,0" fill="#FCD856"/><polygon points="0,60 60,0 90,0 90,20" fill="#D62828"/><polygon points="0,60 90,20 90,40" fill="#fff"/><polygon points="0,60 90,40 90,60" fill="#007A3D"/>`,
  KM: () => `${hN("#FFC61E", "#FFFFFF", "#CE1126", "#3A75C4")}${hoek("#3D8E33", 36)}`,
  ST: () => `${hN("#12AD2B", "#FFCE00", "#FFCE00", "#12AD2B")}${hoek("#D21034", 26)}${sterK(48, 30, 5, "#000")}${sterK(66, 30, 5, "#000")}`,
  AU: () => `<rect width="90" height="60" fill="#012169"/>${kanton(TEKEN.VK!())}${sterK(22, 45, 6, "#fff")}${[[68, 46], [58, 28], [68, 12], [78, 26], [72, 34]].map(([x, y]) => sterK(x!, y!, 3, "#fff")).join("")}`,
  NZ: () => `<rect width="90" height="60" fill="#012169"/>${kanton(TEKEN.VK!())}${[[68, 48], [60, 28], [68, 14], [78, 26]].map(([x, y]) => `<g fill="#C8102E" stroke="#fff" stroke-width=".8">${ster(x!, y!, 3.5)}</g>`).join("")}`,
  FJ: () => `<rect width="90" height="60" fill="#68BFE5"/>${kanton(TEKEN.VK!())}<path d="M60,18 h16 v14 c0,8 -8,12 -8,12 c0,0 -8,-4 -8,-12z" fill="#fff" stroke="#CE1126"/>`,
  WS: () => `<rect width="90" height="60" fill="#CE1126"/><rect width="45" height="30" fill="#002B7F"/>${[[22, 7], [14, 15], [30, 13], [22, 23]].map(([x, y]) => sterK(x!, y!, 3, "#fff")).join("")}`,
  TO: () => `<rect width="90" height="60" fill="#C10000"/><rect width="38" height="28" fill="#fff"/><path d="M19,6v16M11,14h16" stroke="#C10000" stroke-width="5"/>`,
  SB: () => `<polygon points="0,0 90,0 0,60" fill="#0051BA"/><polygon points="90,0 90,60 0,60" fill="#215B33"/><path d="M-5,63 L95,-3" stroke="#FCD116" stroke-width="6"/>`,
  VU: () => `<rect width="90" height="30" fill="#D21034"/><rect y="30" width="90" height="30" fill="#009543"/><path d="M0,30 H90" stroke="#000" stroke-width="10"/><path d="M0,30 H90" stroke="#FDCE12" stroke-width="5"/><polygon points="0,0 40,30 0,60" fill="#000" stroke="#FDCE12" stroke-width="3"/>`,
  AD: () => `${v3("#10069F", "#FEDF00", "#D50032")}${schijf(45, 30, 5, "#c09a3e")}`,
  MC: () => `<rect width="90" height="30" fill="#CE1126"/><rect y="30" width="90" height="30" fill="#fff"/>`,
  SM: () => `<rect width="90" height="30" fill="#fff"/><rect y="30" width="90" height="30" fill="#5EB6E4"/>${schijf(45, 30, 6, "#c09a3e")}`,
  LI: () => `<rect width="90" height="30" fill="#002B7F"/><rect y="30" width="90" height="30" fill="#CE1126"/><path d="M14,18 h14 l-2,-7 -5,4 -5,-4z" fill="#FFD83D"/>`,
  VA: () => `${v2("#FFE000", "#FFFFFF")}<path d="M62,22 l10,16 M72,22 l-10,16" stroke="#c09a3e" stroke-width="3"/>`,
  KI: () => `<rect width="90" height="30" fill="#CE1126"/>${zon(45, 22, 6, "#FCD116")}${strepen(6, "#003F87", "#FFFFFF").replace(/y="(\d+(?:\.\d+)?)"/g, (_, y) => `y="${30 + Number(y) / 2}"`).replace(/height="(\d+(?:\.\d+)?)"/g, (_, h) => `height="${Number(h) / 2}"`)}`,
  FM: () => `<rect width="90" height="60" fill="#75B2DD"/>${[[45, 14], [31, 30], [59, 30], [45, 46]].map(([x, y]) => sterK(x!, y!, 5, "#fff")).join("")}`,
  MH: () => `<rect width="90" height="60" fill="#003893"/><path d="M0,58 L90,8" stroke="#DD7500" stroke-width="5"/><path d="M0,64 L90,14" stroke="#fff" stroke-width="5"/>${sterK(18, 16, 9, "#fff")}`,
  PW: () => `<rect width="90" height="60" fill="#4AADD6"/>${schijf(40, 30, 14, "#FFDE00")}`,
  NR: () => `<rect width="90" height="60" fill="#002B7F"/><rect y="27" width="90" height="5" fill="#FFC61E"/>${sterK(22, 44, 7, "#fff")}`,
  TV: () => `<rect width="90" height="60" fill="#5B97B1"/>${kanton(TEKEN.VK!())}${[[60, 40], [70, 30], [78, 46], [66, 52], [82, 20]].map(([x, y]) => sterK(x!, y!, 3, "#FFCE00")).join("")}`,
  AG: () => `<rect width="90" height="60" fill="#CE1126"/><polygon points="0,0 90,0 45,60" fill="#000"/><polygon points="22,30 68,30 45,60" fill="#fff"/><polygon points="14,20 76,20 68,30 22,30" fill="#0072C6"/>${zon(45, 16, 4, "#FCD116")}`,
  GD: () => `<rect width="90" height="60" fill="#CE1126"/><rect x="8" y="8" width="74" height="44" fill="#FCD116"/><polygon points="8,8 82,8 45,30" fill="#007A5E"/><polygon points="8,52 82,52 45,30" fill="#007A5E"/>${schijf(45, 30, 6, "#CE1126")}`,
  LC: () => `<rect width="90" height="60" fill="#66CCFF"/><polygon points="45,10 64,52 26,52" fill="#fff"/><polygon points="45,16 60,52 30,52" fill="#000"/><polygon points="45,32 64,52 26,52" fill="#FCD116"/>`,
  KN: () => `<polygon points="0,0 90,0 0,60" fill="#009E49"/><polygon points="90,0 90,60 0,60" fill="#CE1126"/><path d="M-5,63 L95,-3" stroke="#FCD116" stroke-width="20"/><path d="M-5,63 L95,-3" stroke="#000" stroke-width="13"/>`,
  VC: () => `${vN("#002674", "#FCD022", "#FCD022", "#009E60")}`,
  DM: () => `<rect width="90" height="60" fill="#006B3F"/><path d="M40,0v60M0,30h90" stroke="#FCD116" stroke-width="9"/><path d="M40,0v60M0,30h90" stroke="#000" stroke-width="4"/>${schijf(40, 30, 10, "#D41C30")}`,
};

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
  const inhoud = (TEKEN[land] ?? WERELD[land])?.() ?? `<rect width="90" height="60" fill="${kleurVan(land)}"/><rect y="40" width="90" height="20" fill="#000" fill-opacity=".25"/><text x="45" y="36" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="24" fill="#fff" fill-opacity=".9">${land}</text>`;
  return `<svg class="${klasse}" viewBox="0 0 90 60" width="${breedte}" height="${(breedte * 2) / 3}" preserveAspectRatio="none" aria-label="vlag ${land}">${inhoud}</svg>`;
}
