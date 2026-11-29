// Grootmacht 2026, browserversie. De engine draait hier; alleen AI-aanroepen gaan naar de
// lokale server (vite.config.ts). Zonder AI spelen alle computerlanden volgens regels.

import { computerOrders } from "../engine/ai/regels.js";
import type { Beurtuitkomst } from "../engine/ai/sessie.js";
import type { Vertaling } from "../engine/ai/vertaler.js";
import type { Gespreksantwoord } from "../engine/ai/leider.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import { naarSave, uitSave } from "../engine/core/save.js";
import type { CountryId, LedgerEntry, RegionId, StatKey, WorldState } from "../engine/core/types.js";
import { berekenBegroting } from "../engine/economy/budget.js";
import { rating } from "../engine/economy/credit.js";
import { quote } from "../engine/feedback/quote.js";
import { BOUW, vijanden } from "../engine/industry/industry.js";
import { dealwaarde, MAX_OVERTUIGING, type Clausule } from "../engine/diplomacy/diplomacy.js";
import { BESLUITEN, besluitStatus } from "../engine/events/situations.js";
import { adviseer, type Advies } from "../engine/gesprek/adviseur.js";
import { losOp, stappenplannen } from "../engine/orders/oplossen.js";
import { antwoordOffline, besluitUitTekst, bevestigKeuze, kiesUitTekst, situatieAfzender, vraagVerduidelijking } from "../engine/gesprek/chat.js";
import { dossier } from "../engine/intel/intel.js";
import { berekenGevecht, breedte, verdedigers } from "../engine/military/war.js";
import { kranten, type Krant } from "../engine/news/news.js";
import { COMMANDO_ORDERS, parseCommando } from "../engine/orders/commando.js";
import { validate, type Order } from "../engine/orders/orders.js";
import { gevaren } from "../engine/politics/stability.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";
import { grafiekSvg, koppelGrafieken, REEKSEN } from "./grafiek.js";
import { ICOON } from "./iconen.js";
import { tekenKaart, zoomNaar } from "./kaart.js";
import { vlag } from "./vlaggen.js";
import * as W from "./weergave.js";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const OPSLAG = "grootmacht-autosave";

let state: WorldState = scenario2026();
let speler: CountryId = "";
let pending: Order[] = [];
let ledger: LedgerEntry[] = [];
let vorig: WorldState | null = null;
let krant: Krant[] = [];
let menu: string | null = null;
let dossierLand: CountryId | null = null;
let gekozenRegio: RegionId | null = null;
let aiAan = false;
let bezig = false;
let snelheid = 0; // 0 = pauze, 1-3 = automatisch doorspelen
let klok: ReturnType<typeof setTimeout> | null = null;
const chat: Record<string, W.Chatregel[]> = {};
const sitChat: Record<string, W.Chatregel[]> = {};
const kabinetChat: W.Chatregel[] = [];
const SECRETARIS = "Secretaris van de ministerraad";
const actieLog: W.Actielog[] = [];
const DOCK_TITEL: Record<string, string> = { acties: "Acties", chats: "Gesprekken", adviseur: "Adviseur" };
let adviesInvoer = "";
/** Geplande bevelen (stappenplannen, uitgesteld): gaan op hun maand vanzelf in de wachtrij. */
let gepland: { beurt: number; order: Order }[] = [];

/** Keuzevenster met stappenplannen voor een bevel dat niet kan. Index = plek in de wachtrij (of geen). */
function kiesOplossing(o: Order, index?: number): Promise<void> {
  const voor = index === undefined ? pending : pending.slice(0, index);
  const plannen = stappenplannen(state, speler, o, voor);
  return new Promise((klaar) => {
    modal(W.htmlOplossingen(state, speler, o, plannen));
    $("#modal").querySelectorAll<HTMLElement>("[data-kiesplan]").forEach((b) => b.addEventListener("click", () => {
      const p = plannen[Number(b.dataset.kiesplan)]!;
      if (index !== undefined) pending.splice(index, 1);
      if (p.schrap?.length) {
        const weg = new Set(p.schrap.map((i) => voor[i]));
        pending = pending.filter((x) => !weg.has(x));
      }
      const r: ReturnType<typeof voegToe>[] = [];
      for (const s of p.stappen) {
        if (s.over === 0) r.push(voegToe(s.order));
        else { gepland.push({ beurt: state.beurt + s.over, order: s.order }); r.push({ status: "uitgesteld", tekst: `${validate(state, speler, s.order).omschrijving} (over ${s.over} mnd)` }); }
      }
      toonVerslag(`Gekozen: ${p.titel}`, r);
      klaar();
    }));
    $("#modal").querySelectorAll("[data-sluit]").forEach((b) => b.addEventListener("click", () => klaar()));
  });
}

/** Politiek kapitaal dat de wachtrij al gebruikt, in de volgorde van uitvoeren. */
function pkInWachtrij(tot = pending.length): number {
  let pk = 0;
  for (const o of pending.slice(0, tot)) { const v = validate(state, speler, o, pk); if (v.ok) pk += v.kostPK; }
  return pk;
}

/** Zet een bevel in de wachtrij; lukt het niet, dan de auto-oplossing; anders uitstellen. Geeft een regel uitleg terug. */
function voegToe(o: Order): { status: "ok" | "opgelost" | "uitgesteld" | "kan niet"; tekst: string } {
  const v = validate(state, speler, o, pkInWachtrij());
  if (v.ok) { pending.push(o); return { status: "ok", tekst: v.omschrijving }; }
  const op = losOp(state, speler, o, pkInWachtrij());
  if (op?.uitstellen) { gepland.push({ beurt: state.beurt + 1, order: o }); return { status: "uitgesteld", tekst: `${v.omschrijving}: ${op.uitleg}` }; }
  if (op?.orders.length) {
    for (const x of op.orders) pending.push(x);
    return { status: "opgelost", tekst: `${v.omschrijving}: ${op.uitleg}` };
  }
  return { status: "kan niet", tekst: `${v.omschrijving}: ${v.redenen.join(" ")}` };
}

function toonVerslag(titel: string, r: ReturnType<typeof voegToe>[]) {
  const kop: Record<string, string> = { ok: "In de wachtrij", opgelost: "Automatisch opgelost", uitgesteld: "Gepland voor later", "kan niet": "Kan niet" };
  modal(`<h2>${W.esc(titel)}</h2>${(["ok", "opgelost", "uitgesteld", "kan niet"] as const).map((s) => {
    const l = r.filter((x) => x.status === s);
    return l.length ? `<h3>${kop[s]} (${l.length})</h3><ul>${l.map((x) => `<li class="${s === "kan niet" ? "slecht" : ""}">${W.esc(x.tekst)}</li>`).join("")}</ul>` : "";
  }).join("")}<p class="zwak">Alles staat in ⚡ Acties; daar kun je nog schrappen voor je de maand speelt.</p><div class="knoprij"><button class="hoofd" data-sluit>Oké</button><button data-menu="acties">Naar acties</button></div>`);
  alles();
}

/** Auto-oplossing voor één bevel in de wachtrij (of allemaal). */
function losWachtrijOp(welk: string) {
  const r: ReturnType<typeof voegToe>[] = [];
  const indices = welk === "alles" ? pending.map((_, i) => i) : [Number(welk)];
  const oud = pending;
  pending = [];
  oud.forEach((o, i) => {
    if (!indices.includes(i)) { pending.push(o); return; }
    r.push(voegToe(o));
  });
  toonVerslag("Auto-oplossing", r.filter((x) => x.status !== "ok"));
}
let advies: Advies | null = null;
let adviesAi = false;

function adviseerNu(tekst: string) {
  adviesInvoer = tekst;
  advies = adviseer(state, speler, tekst);
  menu = "adviseur";
  alles();
}

async function adviesActie(a: string) {
  if (!advies) return;
  if (a === "kopieer") {
    try { await navigator.clipboard.writeText(advies.verklaring); } catch { /* geen klembord: de tekst staat er om te selecteren */ }
  } else if (a === "ai") {
    adviesAi = true;
    venster();
    try {
      const r = await post<{ verklaring: string }>("/api/polijst", { state, speler, ruw: adviesInvoer, concept: advies.verklaring });
      advies = { ...advies, verklaring: r.verklaring, kern: r.verklaring.split("\n").filter((x) => x && !x.startsWith("Verklaring van") && !x.startsWith("Namens")).slice(1).join(" ") || advies.kern };
    } catch (e) {
      alert(`Zonder AI-server blijft de verklaring van de adviseur staan. (${(e as Error).message})`);
    }
    adviesAi = false;
    venster();
  } else if (a === "stuur") {
    const aan = $<HTMLSelectElement>("#adv-aan")?.value;
    if (!aan) return alert("Kies eerst een land.");
    await praatMet(aan, advies.kern);
  } else if (a === "uitvoeren" || a === "uitvoeren-alles") {
    const stappen = advies.plan.filter((x) => a === "uitvoeren-alles" || !x.optioneel);
    const r = stappen.map((p) => voegToe(p.order));
    toonVerslag(`Plan uitgevoerd: ${advies.herkend.join(", ") || "verklaring"}`, r);
  } else if (a === "alles") {
    for (const p of advies.plan.filter((x) => !x.optioneel && validate(state, speler, x.order).ok)) await toonQuote(p.order);
    menu = "acties";
    alles();
  }
}

/** Ideeën voor acties uit de toestand (de "brainstorm"-knop van Pax Historia, maar zonder AI). */
function ideeen(): { tekst: string; cmd: string }[] {
  const c = state.landen[speler]!;
  const uit: { tekst: string; cmd: string }[] = [];
  const b = berekenBegroting(c);
  const vijand = state.oorlogen.flatMap((w) => (w.aanvallers.includes(speler) ? w.verdedigers : w.verdedigers.includes(speler) ? w.aanvallers : []))[0];
  if (vijand && !(state.frontplannen ?? []).some((p) => p.land === speler && p.tegen === vijand)) uit.push({ tekst: `Offensief tegen ${state.landen[vijand]!.naam}`, cmd: `front ${vijand} ${Math.max(1, Math.floor(c.leger.divisies * 0.4))}` });
  if (b.tekortPct > c.basis.tekort + 1) uit.push({ tekst: "Btw één punt omhoog", cmd: `belasting btw ${Math.round(c.belasting.btw * 100 + 1)}` });
  if (b.tekortPct < c.basis.tekort - 1) uit.push({ tekst: "Inkomstenbelasting één punt omlaag", cmd: `belasting inkomen ${Math.round(c.belasting.inkomen * 100 - 1)}` });
  if (c.metrics.werkloosheid > 7) uit.push({ tekst: "Woningbouwprogramma (banen)", cmd: "project woningbouw" });
  if (c.metrics.stabiliteit < 40) uit.push({ tekst: "Sociale uitgaven +0,5% bbp", cmd: `uitgave sociaal ${(c.uitgave.sociaal * 100 + 0.5).toFixed(1).replace(".", ",")}` });
  if (c.uitgave.defensie < 0.02 && !vijand) uit.push({ tekst: "Defensie naar 2% (NAVO-norm)", cmd: "uitgave defensie 2" });
  if (!state.nationaleProjecten.some((p) => p.land === speler)) uit.push({ tekst: "Digitale overheid", cmd: "project digitale_overheid" });
  const rivaal = Object.entries(c.relaties).sort((x, y) => y[1].angst - x[1].angst)[0]?.[0];
  if (rivaal) uit.push({ tekst: `Inlichtingen over ${state.landen[rivaal]!.naam}`, cmd: `inlichtingen ${rivaal} 2` });
  return uit.slice(0, 6);
}

function dock() {
  const n = pending.length;
  const gesprekken = Object.keys(chat).length;
  $("#dock").innerHTML = `<button data-menu="acties" class="${menu === "acties" ? "actief" : ""}" title="Acties deze maand"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor"/></svg>${n ? `<span class="badge">${n}</span>` : ""}</button>
    <button data-menu="adviseur" class="${menu === "adviseur" ? "actief" : ""}" title="Adviseur: maak ideeën en berichten professioneel"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z M19 15l1 2.5 2.5 1-2.5 1L19 22l-1-2.5-2.5-1 2.5-1z" fill="currentColor"/></svg></button>
    <button data-menu="chats" class="${menu === "chats" ? "actief" : ""}" title="Gesprekken en groepschats"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 4h16v11H8l-4 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>${gesprekken ? `<span class="badge">${gesprekken}</span>` : ""}</button>`;
}

/** Eén bericht aan meerdere landen; elk antwoordt via de engine. */
async function groepsbericht(landen: CountryId[], tekst: string) {
  const sleutel = `groep:${[...landen].sort().join(",")}`;
  const regels = (chat[sleutel] ??= []);
  regels.push({ rol: "speler", tekst });
  const akkoorden: { land: CountryId; clausules: Clausule[] }[] = [];
  for (const land of landen) {
    const a = antwoordOffline(state, land, speler, tekst);
    regels.push({ rol: "leider", wie: state.landen[land]!.naam, tekst: a.antwoord });
    if (a.voorstel?.akkoord) akkoorden.push({ land, clausules: a.voorstel.clausules });
  }
  menu = "chats";
  alles();
  focusChat(`[data-groep="${[...landen].sort().join(",")}"]`);
  for (const k of akkoorden) await toonQuote({ type: "voorstel", aan: k.land, clausules: k.clausules });
}

function bewaar() {
  try { localStorage.setItem(OPSLAG, naarSave(state, new Date().toISOString())); } catch { /* geen opslag beschikbaar */ }
}
function haalOp(): WorldState | null {
  try { const s = localStorage.getItem(OPSLAG); return s ? uitSave(s) : null; } catch { return null; }
}

function tip(tekst: string | null, x = 0, y = 0) {
  const t = $("#tip");
  if (!tekst) { t.hidden = true; return; }
  t.hidden = false;
  t.textContent = tekst;
  t.style.left = `${Math.min(x + 14, innerWidth - 390)}px`;
  t.style.top = `${Math.min(y + 14, innerHeight - 160)}px`;
}

function modal(html: string | null) {
  const m = $("#modal");
  if (html === null) { m.hidden = true; m.replaceChildren(); return; }
  m.innerHTML = `<div class="vensterbox">${html}</div>`;
  m.hidden = false;
  m.querySelectorAll("[data-sluit]").forEach((b) => b.addEventListener("click", () => modal(null)));
}

async function post<T>(url: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("geen AI-server bereikbaar");
  }
  let j: { fout?: string };
  try {
    j = await r.json();
  } catch {
    throw new Error("geen AI-server bereikbaar (dit is de versie zonder server; start 'npm run web' met een API-sleutel voor AI)");
  }
  if (!r.ok) throw new Error(j.fout ?? `fout ${r.status}`);
  return j as T;
}

// ── HUD ───────────────────────────────────────────────────────────────────
const TIP_KEYS: Record<string, [(k: StatKey) => boolean, string, string]> = {
  pk: [(k) => k === "politiekKapitaal", "politiek kapitaal", "Politiek kapitaal: wat het land je gunt. Je mag erin het rood (tot −50), maar zolang het negatief is dalen legitimiteit en stabiliteit elke maand en morren je coalitiepartners."],
  stabiliteit: [(k) => k === "stabiliteit", "punt", "Stabiliteit: laag = stakingen, minder belastinginning, revolutiegevaar."],
  oorlogssteun: [(k) => k === "oorlogssteun", "punt", "Oorlogssteun: hoe bereid het volk is om te vechten."],
  legitimiteit: [(k) => k === "legitimiteit", "punt", "Legitimiteit: laag = coup- en revolutiegevaar."],
  kas: [(k) => k === "kas", "mld", "Kas van de staat."],
  schuld: [(k) => k === "schuld", "mld", "Staatsschuld."],
  inflatie: [(k) => k === "inflatie", "%-punt", "Inflatie per jaar."],
  werk: [(k) => k === "werkloosheid", "%-punt", "Werkloosheid."],
  rating: [(k) => k === "kredietscore", "punt kredietscore", "Kredietrating: bepaalt de rente op nieuwe leningen."],
  bbp: [(k) => k.startsWith("bbp."), "mld", "Bruto binnenlands product per jaar."],
  tekort: [(k) => k === "kas", "mld", "Begrotingstekort per jaar als % van het bbp. Hieronder: wat er vorige maand met de kas gebeurde."],
};

// ── vastgepinde middelen (zoals kolommen vastzetten in Excel) ──────────────
const PINS_SLEUTEL = "grootmacht-pins";
const STANDAARD_PINS = ["pk", "stabiliteit", "legitimiteit", "bbp", "kas", "schuld", "inflatie", "werk", "rating"];
let pins: string[] = (() => {
  try { const p = JSON.parse(localStorage.getItem(PINS_SLEUTEL) ?? "null"); return Array.isArray(p) ? p.map(String) : STANDAARD_PINS; } catch { return STANDAARD_PINS; }
})();
let pinlijstOpen = false;
function zetPin(key: string) {
  pins = pins.includes(key) ? pins.filter((x) => x !== key) : [...pins, key];
  try { localStorage.setItem(PINS_SLEUTEL, JSON.stringify(pins)); } catch { /* geen opslag */ }
  hud();
}

function hud() {
  const c = state.landen[speler]!;
  const y = bbpTotaal(c);
  const b = berekenBegroting(c);
  const v = vorig?.landen[speler];
  const d = (nu: number, toen: number | undefined, goed = true, dec = 1) =>
    toen === undefined || Math.abs(nu - toen) < 0.05 ? "" : `<span class="d ${(nu > toen) === goed ? "goed" : "slecht"}">${W.teken(nu - toen, dec)}</span>`;
  const m = (key: string, ico: string, label: string, waarde: string, delta = "") =>
    `<div class="middel" data-tip="${key}" data-label="${label}">${ICOON[ico]}<div><span class="l">${label}</span><span class="w">${waarde}</span> ${delta}</div></div>`;
  const alle: [string, string, string, string, string][] = [
    ["pk", "pk", "Politiek", c.metrics.politiekKapitaal < 0 ? `<span class="slecht">${W.nl(c.metrics.politiekKapitaal)}</span>` : W.nl(c.metrics.politiekKapitaal), d(c.metrics.politiekKapitaal, v?.metrics.politiekKapitaal)],
    ["stabiliteit", "stabiliteit", "Stabiliteit", `${W.nl(c.metrics.stabiliteit, 0)}%`, d(c.metrics.stabiliteit, v?.metrics.stabiliteit)],
    ["oorlogssteun", "oorlogssteun", "Oorlogssteun", `${W.nl(c.metrics.oorlogssteun, 0)}%`, d(c.metrics.oorlogssteun, v?.metrics.oorlogssteun)],
    ["legitimiteit", "legitimiteit", "Legitimiteit", `${W.nl(c.metrics.legitimiteit, 0)}%`, d(c.metrics.legitimiteit, v?.metrics.legitimiteit)],
    ["bbp", "bbp", "Bbp", W.mld(y), d(y, v ? bbpTotaal(v) : undefined, true, 0)],
    ["kas", "kas", "Kas", W.mld(c.metrics.kas), ""],
    ["schuld", "schuld", "Schuld", `${W.nl((c.metrics.schuld / y) * 100, 0)}%`, ""],
    ["tekort", "schuld", "Tekort", `${W.nl(b.tekortPct)}%`, ""],
    ["inflatie", "inflatie", "Inflatie", `${W.nl(c.metrics.inflatie)}%`, d(c.metrics.inflatie, v?.metrics.inflatie, false)],
    ["werk", "werk", "Werkloos", `${W.nl(c.metrics.werkloosheid)}%`, d(c.metrics.werkloosheid, v?.metrics.werkloosheid, false)],
    ["rating", "rating", "Rating", rating(c), ""],
    ["leger", "leger", "Divisies", W.nl(c.leger.divisies, 0), ""],
    ["vloot", "vloot", "Vloot", W.nl(c.metrics.vloot, 0), ""],
  ];
  // Vastgepinde middelen in de volgorde waarin je ze pinde; de rest zit achter de punaise.
  const vast = pins.map((k) => alle.find((x) => x[0] === k)).filter((x): x is (typeof alle)[number] => !!x);
  const pinIcoon = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="M14 3l7 7-3 1-4 4 1 5-2 1-4-5-5 5-1-1 5-5-5-4 1-2 5 1 4-4z" fill="currentColor"/></svg>`;
  $("#hud").innerHTML = `
    <button class="vlagknop" data-menu="overzicht" title="Overzicht van je land">
      <span class="vlagkader">${vlag(speler, 66)}</span>
      <span class="naamblok"><b>${W.esc(c.naam)}</b><span>${W.esc(c.regering)} · reputatie ${W.nl(c.metrics.reputatie, 0)}</span></span>
    </button>
    <div id="middelen">
      ${vast.map(([k, ico, label, waarde, delta]) => m(k, ico, label, waarde, delta)).join("")}
    </div>
    <button class="pinknop ${pinlijstOpen ? "actief" : ""}" data-actie="pins" title="Kies welke cijfers bovenaan vastgepind staan (rechtsklik op een cijfer maakt het los)">${pinIcoon}</button>
    ${pinlijstOpen ? `<div id="pinlijst"><div class="pinkop">Vastpinnen <span class="zwak">klik om bovenaan te zetten of weg te halen</span></div>
      ${alle.map(([k, ico, label, waarde]) => `<button class="pinrij ${pins.includes(k) ? "aan" : ""}" data-pin="${k}">${ICOON[ico]}<span>${label}</span><span class="w">${waarde}</span><span class="pinstatus">${pins.includes(k) ? pinIcoon : ""}</span></button>`).join("")}
      <button class="pinrij reset" data-pin="__standaard">Standaard herstellen</button></div>` : ""}
    <div class="tijd">
      <span class="datum">${MAANDEN[state.maand - 1]} ${state.jaar}</span>
      <span class="snelheid">
        <button data-snel="0" class="${snelheid === 0 ? "actief" : ""}" title="Pauze (spatie)">⏸</button>
        <button data-snel="1" class="${snelheid === 1 ? "actief" : ""}" title="Langzaam doorspelen">▶</button>
        <button data-snel="2" class="${snelheid === 2 ? "actief" : ""}" title="Sneller">▶▶</button>
        <button data-snel="3" class="${snelheid === 3 ? "actief" : ""}" title="Snelst">▶▶▶</button>
      </span>
      <button class="hoofd" data-actie="volgende" title="Volgende maand" ${bezig || state.einde ? "disabled" : ""}>${bezig ? "…" : "Maand ▸"}</button>
    </div>`;
}

// ── menubalk en vensters ─────────────────────────────────────────────────
const MENU: [string, string][] = [
  ["overzicht", "Overzicht"], ["politiek", "Politiek"], ["economie", "Economie"], ["begroting", "Begroting"], ["leger", "Leger"],
  ["diplomatie", "Diplomatie"], ["besluiten", "Ministerraad"], ["krant", "Krant"], ["grafieken", "Grafieken"],
];

function menubalk() {
  dock();
  const sits = state.situaties.filter((x) => x.land === speler).length;
  const post = state.berichten.filter((b) => b.aan === speler && b.beurt === state.beurt - 1).length;
  $("#menubalk").innerHTML = MENU.map(([id, label]) => {
    const badge = id === "besluiten" && sits ? sits : id === "diplomatie" && post ? post : 0;
    return `<button data-menu="${id}" class="${menu === id ? "actief" : ""}">${label}${badge ? `<span class="badge">${badge}</span>` : ""}</button>`;
  }).join("") + `<span class="rechts">
      <button data-actie="uitleg" title="Hoe speel je?">?</button>
      <button data-actie="ai" title="AI-leiders voor de 8 grootmachten (vereist een API-sleutel op de server)">${aiAan ? "AI-leiders aan" : "AI-leiders uit"}</button>
      <button data-actie="opslaan" title="Opslaan als bestand">Opslaan</button>
      <button data-actie="laden" title="Bestand laden">Laden</button></span>`;
}

function venster() {
  const v = $("#venster");
  if (!menu) { v.hidden = true; v.replaceChildren(); return; }
  const titel = menu === "dossier" && dossierLand ? state.landen[dossierLand]!.naam : (MENU.find(([id]) => id === menu)?.[1] ?? DOCK_TITEL[menu] ?? "");
  const vlagje = menu === "dossier" && dossierLand ? vlag(dossierLand, 30) : menu === "overzicht" ? vlag(speler, 30) : "";
  const inhoud: Record<string, () => string> = {
    overzicht: () => W.htmlLand(state, speler) + W.htmlFacties(state, speler),
    politiek: () => W.htmlBestuur(state, speler),
    economie: () => W.htmlEconomie(state, speler),
    begroting: () => W.htmlBegroting(state, speler),
    leger: () => W.htmlLeger(state, speler),
    diplomatie: () => W.htmlDiplomatie(state, speler, chat),
    besluiten: () => W.htmlBesluiten(state, speler, sitChat, kabinetChat),
    acties: () => W.htmlActies(state, speler, pending, actieLog, ideeen(), gepland),
    adviseur: () => W.htmlAdviseur(state, speler, adviesInvoer, advies, adviesAi),
    chats: () => W.htmlChats(state, speler, chat),
    krant: () => W.htmlKrant(krant),
    grafieken: () => (state.geschiedenis.length >= 2 ? REEKSEN.map((r) => grafiekSvg(state.geschiedenis.slice(-120), r)).join("") : `<p class="zwak">Speel eerst een paar maanden; dan verschijnen hier je cijfers door de tijd.</p>`),
    dossier: () => (dossierLand ? W.htmlDossier(state, speler, dossierLand, chat[dossierLand] ?? []) : ""),
  };
  v.innerHTML = `<div class="vensterkop"><h1>${vlagje}${W.esc(titel)}</h1><button data-menu="sluit">Sluiten ✕</button></div><div class="kolommen">${(inhoud[menu] ?? (() => ""))()}</div>`;
  v.hidden = false;
  v.querySelectorAll(".draad").forEach((d) => { d.scrollTop = d.scrollHeight; });
  if (menu === "grafieken" && state.geschiedenis.length >= 2) koppelGrafieken(v, state.geschiedenis.slice(-120), tip);
}

// ── provinciekaart ───────────────────────────────────────────────────────
function provinciekaart() {
  const p = $("#provinciekaart");
  if (!gekozenRegio) { p.hidden = true; return; }
  const r = state.regios[gekozenRegio]!;
  const eig = state.landen[r.land]!;
  const eigen = r.land === speler;
  const namen = (ids: string[]) => ids.map((x) => `${state.regios[x]?.naam ?? x}${state.regios[x]?.land !== r.land ? ` (${state.regios[x]?.land})` : ""}`).join(", ");
  const projecten = state.projecten.filter((x) => x.regio === r.id).map((x) => `${BOUW[x.soort].label} over ${x.klaar - state.beurt} mnd`);
  const voortgang = Object.entries(r.voortgang).filter(([, x]) => x > 0).map(([a, x]) => `aanval ${state.landen[a]?.naam ?? a}: ${W.nl(x, 0)}/100`);
  const inzet = Math.max(1, Math.floor(state.landen[speler]!.leger.divisies / 3));
  let acties = "";
  if (eigen) {
    acties += `<h3>Bouwen</h3><div class="knoprij"><button data-cmd="bouw ${r.id} civiel">Civiele fabriek · 40 mld</button><button data-cmd="bouw ${r.id} militair">Militaire fabriek · 25 mld</button><button data-cmd="bouw ${r.id} infra">Infrastructuur · 20 mld</button></div>`;
    const doelen = [...r.buren, ...r.zee].filter((b) => vijanden(state, speler, state.regios[b]?.land ?? ""));
    if (doelen.length) {
      acties += `<h3>Aanvallen vanuit hier (${inzet} div)</h3><div class="knoprij">${doelen.map((b) => `<button data-cmd="aanval ${r.id} ${b} ${inzet}">${W.esc(state.regios[b]!.naam)}${r.zee.includes(b) ? " (zee)" : ""}</button>`).join("")}</div>`;
      acties += `<p class="zwak">Verdedigers hier: ${W.nl(verdedigers(state, speler, state.frontorders, r.id))} divisies · frontbreedte ${breedte(r)}</p>`;
    }
  } else {
    acties += `<div class="knoprij"><button data-dossier="${r.land}">Dossier ${W.esc(eig.naam)}</button></div>`;
    const vanaf = Object.values(state.regios).find((x) => x.land === speler && [...x.buren, ...x.zee].includes(r.id));
    if (vanaf && vijanden(state, speler, r.land)) {
      const g = berekenGevecht(state, { land: speler, van: vanaf.id, naar: r.id, divisies: inzet });
      if (g) acties += `<p>Aanval vanuit ${W.esc(vanaf.naam)} met ${inzet} divisies: verhouding ${W.nl(g.verhouding, 2)}</p><div class="knoprij"><button data-cmd="aanval ${vanaf.id} ${r.id} ${inzet}">Aanval doorrekenen</button></div>`;
    }
  }
  const zicht = eigen || dossier(state, speler, r.land).niveau >= 60;
  p.innerHTML = `<h2>${vlag(r.land, 26)}${W.esc(r.naam)}<button class="sluit" data-actie="sluitprov">✕</button></h2>
    <p class="zwak">${W.esc(eig.naam)}${r.land !== r.kern ? ` · <span class="slecht">bezet (kern ${W.esc(state.landen[r.kern]!.naam)}, verzet ${W.nl(r.verzet, 0)})</span>` : ""}${r.hoofdstad ? " · hoofdstad" : ""}</p>
    <table>
      <tr><td>Bevolking</td><td class="n">${W.nl(r.bevolking)} mln</td></tr>
      <tr><td>Oppervlakte</td><td class="n">${W.nl(r.opp, 0)} km²</td></tr>
      <tr><td>Terrein · infra · fort</td><td class="n">${r.terrein} · ${r.infra} · ${r.fort}</td></tr>
      ${zicht ? `<tr><td>Fabrieken (slots)</td><td class="n">${r.civiel} civiel · ${r.militair} militair (${r.bouwslots})</td></tr>
      <tr><td>Grondstoffen / maand</td><td class="n">staal ${W.nl(r.grondstoffen.staal)} · olie ${W.nl(r.grondstoffen.olie)} · chips ${W.nl(r.grondstoffen.chips)}</td></tr>` : `<tr><td colspan="2" class="zwak">Fabrieken en grondstoffen: te weinig inlichtingen</td></tr>`}
    </table>
    <p class="zwak">Grenst aan: ${W.esc(namen(r.buren))}${r.zee.length ? `<br>Over zee: ${W.esc(namen(r.zee))}` : ""}</p>
    ${projecten.length ? `<p>Bouw: ${projecten.map(W.esc).join(", ")}</p>` : ""}
    ${voortgang.length ? `<p class="slecht">${voortgang.map(W.esc).join(" · ")}</p>` : ""}
    ${acties}`;
  p.hidden = false;
}

function meldingen() {
  const c = state.landen[speler]!;
  const items: string[] = [];
  for (const x of state.situaties.filter((s) => s.land === speler)) items.push(`<div class="melding gevaar" data-menu="besluiten"><b>${W.esc(x.titel)}</b><br><span class="zwak">beslis binnen ${x.deadline - state.beurt} mnd</span></div>`);
  for (const g of gevaren(c)) items.push(`<div class="melding gevaar" data-menu="overzicht">⚠ ${W.esc(g)}</div>`);
  for (const b of state.berichten.filter((x) => x.aan === speler && x.beurt === state.beurt - 1)) items.push(`<div class="melding" data-menu="diplomatie"><b>${W.esc(state.landen[b.van]!.naam)}</b>: ${W.esc(b.tekst.slice(0, 90))}</div>`);
  for (const w of state.oorlogen.filter((x) => x.aanvallers.includes(speler) || x.verdedigers.includes(speler))) {
    items.push(`<div class="melding gevaar" data-menu="leger">⚔ Oorlog met ${W.esc([...w.aanvallers, ...w.verdedigers].filter((x) => x !== speler && vijanden(state, speler, x)).map((x) => state.landen[x]!.naam).join(", "))}</div>`);
  }
  $("#meldingen").innerHTML = items.slice(0, 6).join("");
}

function wachtlijst() {
  $("#wachtlijst").innerHTML = pending.map((o, i) => `<span>${W.esc(validate(state, speler, o).omschrijving)}<button data-schrap="${i}" title="Schrappen">✕</button></span>`).join("");
}

function kaart() {
  tekenKaart($("#kaart") as unknown as SVGSVGElement, state, speler, gekozenRegio, {
    opRegio: (id) => { gekozenRegio = id; provinciekaart(); kaart(); },
    tip: (id, x, y) => {
      if (!id) return tip(null);
      const r = state.regios[id];
      if (!r) return tip(null);
      tip(`${r.naam} · ${state.landen[r.land]!.naam}${r.land !== r.kern ? " (bezet)" : ""}\n${r.terrein} · infra ${r.infra}${r.fort ? ` · fort ${r.fort}` : ""} · ${W.nl(r.bevolking)} mln`, x, y);
    },
  });
}

function alles() {
  hud();
  menubalk();
  venster();
  provinciekaart();
  meldingen();
  wachtlijst();
  kaart();
}

// ── bevelen ──────────────────────────────────────────────────────────────
function toonQuote(o: Order): Promise<void> {
  return new Promise((klaar) => {
    const q = quote(state, speler, o, pending);
    modal(W.htmlQuote(state, speler, o, q));
    const m = $("#modal");
    m.querySelector("[data-bevestig]")?.addEventListener("click", () => { pending.push(o); modal(null); alles(); klaar(); });
    m.querySelectorAll("[data-sluit]").forEach((b) => b.addEventListener("click", () => klaar()));
    m.querySelector("[data-oplosquote]")?.addEventListener("click", async () => {
      await kiesOplossing(o);
      klaar();
    });
    m.querySelector("[data-oudeoplos]")?.addEventListener("click", async () => {
      const op = losOp(state, speler, o, pkInWachtrij());
      if (!op) { modal(`<p class="slecht">Geen automatische oplossing gevonden. Probeer het met andere getallen of een ander doel.</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`); klaar(); return; }
      if (op.uitstellen) {
        gepland.push({ beurt: state.beurt + 1, order: o });
        modal(`<h2>Uitgesteld</h2><p>${W.esc(op.uitleg)}</p><div class="knoprij"><button class="hoofd" data-sluit>Oké</button></div>`);
        alles();
        klaar();
        return;
      }
      modal(`<h2>Auto-oplossing</h2><p>${W.esc(op.uitleg)}</p><p class="zwak">Hierna zie je de doorrekening van ${op.orders.length === 1 ? "het aangepaste bevel" : "elke stap"}.</p><div class="knoprij"><button class="hoofd" data-verder>Doorrekenen</button><button data-sluit>Annuleren</button></div>`);
      const verder = await new Promise<boolean>((ok) => {
        $("#modal [data-verder]")?.addEventListener("click", () => ok(true));
        $("#modal [data-sluit]")?.addEventListener("click", () => ok(false));
      });
      if (verder) for (const x of op.orders) await toonQuote(x);
      klaar();
    });
  });
}

async function bevel(tekst: string) {
  const woorden = tekst.trim().split(/\s+/);
  const cmd = (woorden[0] ?? "").toLowerCase();
  if (COMMANDO_ORDERS.includes(cmd)) {
    // Provincie- en landcodes behouden hun hoofdletters; de rest gaat naar kleine letters.
    const args = woorden.slice(1).map((a) => (/^[A-Z]{2}(-|$)/.test(a) ? a : a.toLowerCase()));
    const o = parseCommando(state, speler, cmd, args);
    if (typeof o === "string") return modal(`<p>${W.esc(o)}</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`);
    return toonQuote(o);
  }
  modal(`<p class="zwak">De vertaler leest je opdracht…</p>`);
  try {
    const v = await post<Vertaling>("/api/vertaal", { state, speler, tekst });
    const meldingen = [...v.fouten, ...v.onbegrepen.map((x) => `Niet in de catalogus: ${x}`), ...(v.vraag ? [`Vraag: ${v.vraag}`] : [])];
    if (!v.bevelen.length) return modal(`<p>${meldingen.map(W.esc).join("<br>") || "Geen bevelen gevonden."}</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`);
    for (const o of v.bevelen) await toonQuote(o);
  } catch (e) {
    // Zonder server: wat de engine zelf in gewone taal herkent, gaat toch door.
    const b = besluitUitTekst(tekst);
    if (b) return toonQuote({ type: "besluit", id: b });
    for (const sit of state.situaties.filter((x) => x.land === speler)) {
      const i = kiesUitTekst(sit.opties, tekst);
      if (i.zeker && i.optie) { modal(null); menu = "besluiten"; menubalk(); return antwoordSituatie(sit.id, tekst); }
    }
    modal(`<p class="slecht">De vertaler werkt niet: ${W.esc((e as Error).message)}</p><p class="zwak">Start de server met een API-sleutel (ANTHROPIC_API_KEY of 'ant auth login'). Korte commando's werken altijd, bv. <code>belasting btw 23</code> of <code>project woningbouw</code>.</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`);
  }
}

async function volgende(stil = false) {
  if (bezig || state.einde) return;
  bezig = true;
  hud();
  const oud = state;
  try {
    let r: Beurtuitkomst | ReturnType<typeof resolveTurn>;
    if (aiAan) {
      try {
        r = await post<Beurtuitkomst>("/api/beurt", { state, orders: pending });
        const f = (r as Beurtuitkomst).aiFouten;
        if (f.length && !(r as Beurtuitkomst).leiders.length) { aiAan = false; alert(`AI-leiders niet bereikbaar, ze staan nu uit: ${f[0]}`); }
      } catch (e) {
        aiAan = false;
        alert(`AI-leiders niet bereikbaar (${(e as Error).message}). Deze maand volgen alle landen regels.`);
        r = resolveTurn(state, { ...computerOrders(state, speler), [speler]: pending });
      }
    } else r = resolveTurn(state, { ...computerOrders(state, speler), [speler]: pending });
    actieLog.push({ beurt: oud.beurt, jaar: oud.jaar, maand: oud.maand, acties: pending.map((o) => validate(oud, speler, o).omschrijving), gevolgen: r.events.filter((e) => e.land === speler).map((e) => e.tekst) });
    vorig = oud;
    state = r.state;
    ledger = r.ledger;
    pending = [];
    // Geplande bevelen die nu aan de beurt zijn: in de wachtrij als het kan, anders een maand later.
    const nu = gepland.filter((g) => g.beurt <= state.beurt).sort((a, b) => a.beurt - b.beurt);
    gepland = gepland.filter((g) => g.beurt > state.beurt);
    for (const g of nu) {
      if (validate(state, speler, g.order, pkInWachtrij()).ok) pending.push(g.order);
      else gepland.push({ beurt: state.beurt + 1, order: g.order });
    }
    krant = kranten(oud, state, speler, r.events, r.ledger);
    bewaar();
    const eigen = r.events.filter((e) => e.land === speler).map((e) => e.tekst);
    const nieuweSituatie = state.situaties.some((x) => x.land === speler && !oud.situaties.some((y) => y.id === x.id));
    const oorlogVeranderd = state.oorlogen.length !== oud.oorlogen.length;
    if (state.einde) {
      stopKlok();
      modal(`<h2 class="slecht">${W.esc(state.einde.reden)}</h2><p>Je regering is gevallen in ${MAANDEN[state.maand - 1]} ${state.jaar}. Het spel is voorbij.</p><div class="knoprij"><button data-actie="laden">Save laden</button><button data-herstart>Opnieuw beginnen</button></div>`);
      $("#modal [data-herstart]")?.addEventListener("click", () => { try { localStorage.removeItem(OPSLAG); } catch { /* niets */ } location.reload(); });
    } else if (nieuweSituatie || oorlogVeranderd) {
      stopKlok();
      if (nieuweSituatie) menu = "besluiten";
    } else if (!stil && snelheid === 0 && (eigen.length || krant[0]?.koppen.length)) {
      modal(`<h2>${MAANDEN[state.maand - 1]} ${state.jaar}</h2>${eigen.map((x) => `<p>• ${W.esc(x)}</p>`).join("")}
        ${krant[0]?.koppen.length ? `<h3>${W.esc(krant[0].naam)}</h3><ul>${krant[0].koppen.map((k) => `<li>${W.esc(k)}</li>`).join("")}</ul>` : ""}
        <div class="knoprij"><button class="hoofd" data-sluit>Verder</button></div>`);
    }
  } finally {
    bezig = false;
    alles();
  }
}

function stopKlok() {
  snelheid = 0;
  if (klok) clearTimeout(klok);
  klok = null;
}

function zetSnelheid(n: number) {
  if (klok) clearTimeout(klok);
  klok = null;
  snelheid = n;
  hud();
  const tik = async () => {
    if (snelheid === 0) return;
    await volgende(true);
    if (snelheid > 0) klok = setTimeout(tik, [0, 2500, 1200, 400][snelheid]);
  };
  if (n > 0) klok = setTimeout(tik, 200);
}

/** Zet de cursor terug in het invoerveld van een chat na het hertekenen. */
function focusChat(selector: string) {
  $<HTMLInputElement>(`${selector} input[name=tekst]`)?.focus();
}

/** Praten met elk land. De engine bepaalt wat ze tekenen; met AI-leider schrijft die het antwoord. */
async function praatMet(land: CountryId, tekst: string) {
  const c = state.landen[land]!;
  const regels = (chat[land] ??= []);
  const eerder = regels.map((r) => ({ rol: r.rol, tekst: r.tekst }));
  regels.push({ rol: "speler", tekst });
  const offline = antwoordOffline(state, land, speler, tekst);
  let { antwoord, overtuiging, samenvatting } = offline;
  menu = "dossier";
  dossierLand = land;
  if (aiAan && c.persona) {
    regels.push({ rol: "leider", tekst: "…" });
    venster();
    try {
      const a = await post<Gespreksantwoord>("/api/praat", { state, leider: land, speler, tekst, geschiedenis: eerder, voorstel: offline.voorstel?.clausules });
      ({ antwoord, overtuiging, samenvatting } = a);
    } catch { /* geen server: het antwoord van de engine blijft staan */ }
    regels.pop();
  }
  regels.push({ rol: "leider", tekst: antwoord });
  pending = pending.filter((o) => !(o.type === "gesprek" && o.met === land));
  // Altijd een gesprek vastleggen: zo wordt een slapend land wakker zodra je met het praat.
  pending.unshift({ type: "gesprek", met: land, overtuiging, samenvatting });
  alles();
  focusChat(`[data-praat="${land}"]`);
  if (offline.voorstel) {
    const d = dealwaarde(state, speler, land, offline.voorstel.clausules);
    const akkoord = d.redenen.length === 0 && d.waarde + overtuiging * MAX_OVERTUIGING >= d.drempel;
    if (akkoord) {
      regels.push({ rol: "leider", wie: "Jouw ministerie van Buitenlandse Zaken", tekst: "Er ligt een akkoord op tafel. We rekenen het door; bevestig om het formeel in te dienen." });
      venster();
      await toonQuote({ type: "voorstel", aan: land, clausules: offline.voorstel.clausules });
    }
  }
}

/** Antwoord op een situatie in eigen woorden. */
function antwoordSituatie(id: string, tekst: string) {
  const sit = state.situaties.find((x) => x.id === id);
  if (!sit) return;
  const regels = (sitChat[id] ??= []);
  const wie = situatieAfzender(sit);
  regels.push({ rol: "speler", tekst });
  const i = kiesUitTekst(sit.opties, tekst);
  const o = i.zeker ? sit.opties.find((x) => x.id === i.optie) : undefined;
  if (!o) {
    regels.push({ rol: "leider", wie, tekst: vraagVerduidelijking(sit, i) });
    venster();
    focusChat(`[data-situatie="${id}"]`);
    return;
  }
  regels.push({ rol: "leider", wie, tekst: bevestigKeuze(sit, o) });
  venster();
  void toonQuote({ type: "kies", situatie: id, optie: o.id });
}

/** De ministerraad: besluiten, open situaties en (met AI) alle andere opdrachten in eigen woorden. */
async function kabinetZeg(tekst: string) {
  kabinetChat.push({ rol: "speler", tekst });
  const zeg = (t: string) => { kabinetChat.push({ rol: "leider", wie: SECRETARIS, tekst: t }); venster(); focusChat("[data-kabinet]"); };
  const woorden = tekst.trim().split(/\s+/);
  if (COMMANDO_ORDERS.includes((woorden[0] ?? "").toLowerCase())) { zeg("Komt eraan, we rekenen het door."); return bevel(tekst); }
  const b = besluitUitTekst(tekst);
  if (b) {
    const besluit = BESLUITEN.find((x) => x.id === b)!;
    const reden = besluitStatus(state, speler, besluit);
    if (reden) return zeg(`${besluit.naam}: dat kan nu niet. ${reden}`);
    zeg(`${besluit.naam}: het kabinet bereidt het voor. Dit kost ${besluit.kostPK} politiek kapitaal. Hier is de doorrekening.`);
    return toonQuote({ type: "besluit", id: b });
  }
  for (const sit of state.situaties.filter((x) => x.land === speler)) {
    const i = kiesUitTekst(sit.opties, tekst);
    if (i.zeker && i.optie) { zeg(`Dat gaat over "${sit.titel}". Ik geef het door.`); return antwoordSituatie(sit.id, tekst); }
  }
  if (aiAan) { zeg("Ik laat de juristen het omzetten in concrete maatregelen."); return bevel(tekst); }
  zeg("Dat kan ik zonder AI-vertaler niet omzetten in een maatregel. Noem een besluit (pensioenen, privatisering, investeringsplan, mobilisatie, noodtoestand, rantsoenering, oorlogsobligaties) of geef een kort bevel, zoals 'belasting btw 19' of 'project woningbouw'. Praten met andere landen kan altijd: klik op een land.");
}

// ── gebeurtenissen ───────────────────────────────────────────────────────
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const knop = t.closest<HTMLElement>("[data-cmd],[data-menu],[data-actie],[data-schrap],[data-kies],[data-land],[data-dossier],[data-snel],[data-pin],[data-adv],[data-planstap],[data-voorbeeld],[data-polijst],[data-oplos],[data-planoplos],[data-uitgesteld]");
  if (!knop) {
    if (pinlijstOpen && !t.closest("#pinlijst")) { pinlijstOpen = false; hud(); }
    return;
  }
  if (knop.dataset.adv) { e.preventDefault(); void adviesActie(knop.dataset.adv); return; }
  if (knop.dataset.oplos) {
    e.preventDefault();
    if (knop.dataset.oplos === "alles") losWachtrijOp("alles");
    else { const i = Number(knop.dataset.oplos); const o = pending[i]; if (o) void kiesOplossing(o, i); }
    return;
  }
  if (knop.dataset.uitgesteld !== undefined) { e.preventDefault(); gepland.splice(Number(knop.dataset.uitgesteld), 1); venster(); return; }
  if (knop.dataset.planoplos !== undefined) {
    e.preventDefault();
    const p = advies?.plan[Number(knop.dataset.planoplos)];
    if (p) void kiesOplossing(p.order);
    return;
  }
  if (knop.dataset.planstap !== undefined) { e.preventDefault(); const p = advies?.plan[Number(knop.dataset.planstap)]; if (p) void toonQuote(p.order); return; }
  if (knop.dataset.voorbeeld) { e.preventDefault(); adviseerNu(knop.dataset.voorbeeld); return; }
  if (knop.dataset.polijst !== undefined) {
    // ✦ in een chat: het bericht professioneel maken, ter plekke in het invoerveld.
    e.preventDefault();
    const inp = knop.closest("form")?.querySelector<HTMLInputElement>("input[name=tekst]");
    if (inp?.value.trim()) { inp.value = adviseer(state, speler, inp.value).kern; inp.focus(); }
    return;
  }
  if (knop.dataset.pin) {
    e.preventDefault();
    if (knop.dataset.pin === "__standaard") { pins = [...STANDAARD_PINS]; try { localStorage.setItem(PINS_SLEUTEL, JSON.stringify(pins)); } catch { /* geen opslag */ } hud(); }
    else zetPin(knop.dataset.pin);
    return;
  }
  e.preventDefault();
  if (knop.dataset.cmd) void bevel(knop.dataset.cmd);
  else if (knop.dataset.snel) zetSnelheid(Number(knop.dataset.snel));
  else if (knop.dataset.menu) {
    const m = knop.dataset.menu;
    if (knop.closest("#modal")) { modal(null); menu = null; }
    menu = m === "sluit" || menu === m ? null : m;
    menubalk();
    venster();
  } else if (knop.dataset.schrap) { pending.splice(Number(knop.dataset.schrap), 1); alles(); }
  else if (knop.dataset.land || knop.dataset.dossier) {
    dossierLand = (knop.dataset.land ?? knop.dataset.dossier)!;
    menu = "dossier";
    menubalk();
    venster();
  } else if (knop.dataset.kies) {
    const [sit, optie] = knop.dataset.kies.split("|") as [string, string];
    void toonQuote({ type: "kies", situatie: sit, optie });
  } else if (knop.dataset.actie) {
    const a = knop.dataset.actie;
    if (a === "volgende") void volgende();
    if (a === "pins") { pinlijstOpen = !pinlijstOpen; hud(); }
    if (a === "uitleg") uitleg();
    if (a === "sluitprov") { gekozenRegio = null; provinciekaart(); kaart(); }
    if (a === "ai") { aiAan = !aiAan; menubalk(); }
    if (a === "opslaan") {
      const blob = new Blob([naarSave(state, new Date().toISOString())], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `grootmacht-${speler}-${state.jaar}-${String(state.maand).padStart(2, "0")}.json`;
      link.click();
    }
    if (a === "laden") {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = "application/json";
      inp.onchange = async () => {
        const f = inp.files?.[0];
        if (!f) return;
        try { state = uitSave(await f.text()); speler = state.speler ?? speler; pending = []; ledger = []; vorig = null; modal(null); alles(); } catch (err) { alert((err as Error).message); }
      };
      inp.click();
    }
  }
});

document.addEventListener("submit", (e) => {
  const f = e.target as HTMLFormElement;
  e.preventDefault();
  if (f.id === "bevelform") {
    const inp = $<HTMLInputElement>("#bevel");
    const tekst = inp.value.trim();
    if (tekst) { inp.value = ""; void bevel(tekst); }
  } else if (f.dataset.adviseur !== undefined) {
    const tekst = (new FormData(f).get("tekst") ?? "").toString().trim();
    if (tekst) adviseerNu(tekst);
  } else if (f.dataset.front) {
    const d = new FormData(f);
    const doel = (d.get("doel") ?? "").toString();
    void toonQuote({ type: "frontplan", tegen: f.dataset.front, divisies: Math.round(Number(d.get("div"))), ...(doel ? { doel } : {}) });
  } else if (f.dataset.nieuwgesprek !== undefined) {
    dossierLand = (new FormData(f).get("land") ?? "").toString();
    menu = "dossier";
    alles();
    focusChat(`[data-praat="${dossierLand}"]`);
  } else if (f.dataset.nieuwegroep !== undefined) {
    const d = new FormData(f);
    const landen = d.getAll("land").map(String);
    const tekst = (d.get("tekst") ?? "").toString().trim();
    if (landen.length >= 2 && tekst) void groepsbericht(landen, tekst);
    else alert("Kies minstens twee landen en schrijf een bericht.");
  } else if (f.dataset.nieuweactie !== undefined) {
    const tekst = (new FormData(f).get("tekst") ?? "").toString().trim();
    if (tekst) void bevel(tekst);
  } else {
    const tekst = (new FormData(f).get("tekst") ?? "").toString().trim();
    if (!tekst) return;
    if (f.dataset.praat) void praatMet(f.dataset.praat, tekst);
    else if (f.dataset.situatie) antwoordSituatie(f.dataset.situatie, tekst);
    else if (f.dataset.kabinet) void kabinetZeg(tekst);
    else if (f.dataset.groep) void groepsbericht(f.dataset.groep.split(","), tekst);
  }
});

$("#hud").addEventListener("mousemove", (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
  if (!m) return tip(null);
  const k = TIP_KEYS[m.dataset.tip!];
  if (!k) return tip(m.dataset.label ?? null, e.clientX, e.clientY);
  tip(`${m.dataset.label}\n${k[2]}\n\n${W.waaromTekst(ledger, speler, k[0], k[1])}`, e.clientX, e.clientY);
});
$("#hud").addEventListener("mouseleave", () => tip(null));
// Rechtsklik op een cijfer bovenaan: losmaken (zoals een kolom loszetten).
$("#hud").addEventListener("contextmenu", (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>(".middel[data-tip]");
  if (!m) return;
  e.preventDefault();
  tip(null);
  zetPin(m.dataset.tip!);
});
addEventListener("resize", () => kaart());
addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  if (e.key === "Escape") { modal(null); menu = null; venster(); menubalk(); }
  if (e.key === " " && speler) { e.preventDefault(); zetSnelheid(snelheid ? 0 : 1); }
});

// ── uitleg ───────────────────────────────────────────────────────────────
const UITLEG_GEZIEN = "grootmacht-uitleg-gezien";
function uitleg() {
  modal(`<h2>Hoe speel je</h2>
    <ol class="uitleg">
      <li><b>Bovenaan staat je land.</b> Beweeg over een getal: je ziet waarom het vorige maand veranderde, per oorzaak.</li>
      <li><b>De menubalk opent vensters</b> over de kaart: Politiek (kabinet, parlement), Economie (projecten, centrale bank), Begroting, Leger, Diplomatie, Ministerraad (crises en besluiten).</li>
      <li><b>Alles gaat via gesprekken.</b> Crises verschijnen in de <b>Ministerraad</b> als bericht: antwoord in je eigen woorden ("geef ze hun loonsverhoging", "stuur de politie"). Klik een land en praat met de regering ("handelsverdrag?", "wij betalen 5 miljard voor een alliantie"): zij antwoorden volgens hun eigen belang, en een akkoord wordt meteen doorgerekend.</li>
      <li><b>De adviseur</b> (✦ linksonder) maakt van een ruw idee ("ik verklaar absolute neutraliteit") een nette regeringsverklaring en zet de acties en diplomatie klaar die erbij horen. In elke chat maakt de ✦-knop je bericht professioneel.</li>
      <li><b>Korte bevelen</b> typ je onderaan: <code>belasting btw 23</code>, <code>project woningbouw</code>, <code>benoem financien 2</code>. Met een API-sleutel kun je daar ook gewoon schrijven wat je wilt.</li>
      <li><b>Je bent vrij.</b> Bijna niets is verboden: te weinig politiek kapitaal, geen meerderheid, geen geld op de kas of een oorlog zonder mandaat mag allemaal. De doorrekening toont de prijs (oranje), en die prijs wordt echt betaald: politieke schuld, minder legitimiteit, duurdere leningen, boze bondgenoten. Alleen wat echt onmogelijk is, wordt geweigerd.</li>
      <li><b>Elk bevel wordt eerst doorgerekend.</b> Je ziet de kost, de stemming in het parlement, en wat het na 1, 3 en 12 maanden doet tegenover niets doen. Pas na Bevestigen gaat het door.</li>
      <li><b>Geen dobbelsteen.</b> Alles volgt uit de toestand. Wat je niet kent, is wat andere landen van plan zijn en hun echte cijfers (je ziet ze als bandbreedte).</li>
      <li><b>De tijd:</b> Maand ▸ speelt één maand; ▶ ▶▶ ▶▶▶ spelen door en stoppen vanzelf bij een beslissing of oorlog. Spatie = pauze, Esc sluit vensters.</li>
      <li><b>Je verliest</b> bij een coup of revolutie. Houd stabiliteit, legitimiteit en het leger in de gaten; meldingen rechtsboven waarschuwen vooraf.</li>
    </ol>
    <div class="knoprij"><button class="hoofd" data-sluit>Spelen</button></div>`);
  try { localStorage.setItem(UITLEG_GEZIEN, "1"); } catch { /* niets */ }
}
function eersteKeer(): boolean {
  try { return localStorage.getItem(UITLEG_GEZIEN) !== "1"; } catch { return false; }
}

// ── start ────────────────────────────────────────────────────────────────
function kiesLand() {
  const opgeslagen = haalOp();
  const landknop = (c: WorldState["landen"][string]) => `<button data-start="${c.id}" data-naam="${W.esc(c.naam.toLowerCase())}">${vlag(c.id, 36)}<span><b>${W.esc(c.naam)}</b><br><span class="zwak">${W.esc(c.regering)} · bbp ${W.mld(bbpTotaal(c))}</span></span><span class="favoriet ${favorieten.includes(c.id) ? "aan" : ""}" data-favoriet="${c.id}" title="${favorieten.includes(c.id) ? "Losmaken" : "Vastpinnen bovenaan"}">📌</span></button>`;
  modal(`<h2>Grootmacht · januari 2026</h2>
    <p>De engine rekent, zonder dobbelsteen. Elk bevel wordt vooraf doorgerekend: je ziet wat het na 1, 3 en 12 maanden doet en waarom.</p>
    ${opgeslagen ? `<p><button class="hoofd" data-start="verder">Verder met ${W.esc(opgeslagen.landen[opgeslagen.speler ?? ""]?.naam ?? "opgeslagen spel")} (${MAANDEN[opgeslagen.maand - 1]} ${opgeslagen.jaar})</button></p>` : ""}
    <h3>Kies een land</h3><input id="landzoek" placeholder="Zoek een land…" autocomplete="off" style="width:100%;margin-bottom:8px">
    ${favorieten.length ? `<h3 class="zwak">📌 Vastgepind</h3><div class="landkeuze">${favorieten.filter((id) => state.landen[id]).map((id) => landknop(state.landen[id]!)).join("")}</div>` : ""}
    ${[["Uitgewerkte landen", false], ["Rest van de wereld (slapen tot je contact maakt; spelen kan ook)", true]].map(([kop, slaper]) => `<h3 class="zwak">${kop}</h3><div class="landkeuze">${Object.values(state.landen).filter((c) => !!c.slaper === slaper && !favorieten.includes(c.id)).sort((a, b) => bbpTotaal(b) - bbpTotaal(a)).map(landknop).join("")}</div>`).join("")}`);
  // Punaise op een landkaart: vastpinnen of losmaken, zonder het spel te starten.
  $("#modal").querySelectorAll<HTMLElement>("[data-favoriet]").forEach((x) => x.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    const id = x.dataset.favoriet!;
    favorieten = favorieten.includes(id) ? favorieten.filter((f) => f !== id) : [...favorieten, id];
    try { localStorage.setItem(FAVORIETEN, JSON.stringify(favorieten)); } catch { /* geen opslag */ }
    const zoek = $<HTMLInputElement>("#landzoek")?.value ?? "";
    kiesLand();
    const z = $<HTMLInputElement>("#landzoek");
    if (z && zoek) { z.value = zoek; z.dispatchEvent(new Event("input")); }
  }));
  $<HTMLInputElement>("#landzoek")?.addEventListener("input", (e) => {
    const q = (e.target as HTMLInputElement).value.trim().toLowerCase();
    $("#modal").querySelectorAll<HTMLElement>("[data-naam]").forEach((b) => { b.hidden = !!q && !b.dataset.naam!.includes(q); });
  });
  $("#modal").querySelectorAll<HTMLElement>("[data-start]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.start!;
    state = k === "verder" && opgeslagen ? opgeslagen : scenario2026(k);
    speler = state.speler ?? k;
    state.speler = speler;
    modal(null);
    alles();
    const hs = Object.values(state.regios).find((r) => r.kern === speler && r.hoofdstad);
    if (hs) zoomNaar(hs.lon, hs.lat, 5);
    if (eersteKeer()) uitleg();
  }));
}

// Vastgepinde landen in het startscherm (standaard België).
const FAVORIETEN = "grootmacht-favorieten";
let favorieten: string[] = (() => {
  try { const f = JSON.parse(localStorage.getItem(FAVORIETEN) ?? "null"); return Array.isArray(f) ? f.map(String) : ["BE"]; } catch { return ["BE"]; }
})();

// De kaart staat al achter het startscherm.
kaart();
zoomNaar(30, 45, 1.6);
kiesLand();
