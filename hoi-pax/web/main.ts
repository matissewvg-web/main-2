// Browserversie van HoI4 x Pax. De engine draait hier; alleen AI-aanroepen gaan naar de
// lokale server (vite.config.ts). Zonder AI spelen alle computerlanden volgens regels.

import { computerOrders } from "../engine/ai/regels.js";
import type { Beurtuitkomst } from "../engine/ai/sessie.js";
import type { Vertaling } from "../engine/ai/vertaler.js";
import type { Gespreksantwoord } from "../engine/ai/leider.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import { naarSave, uitSave } from "../engine/core/save.js";
import type { CountryId, LedgerEntry, RegionId, StatKey, WorldState } from "../engine/core/types.js";
import { berekenBegroting } from "../engine/economy/budget.js";
import { nieuweRente, rating } from "../engine/economy/credit.js";
import { quote } from "../engine/feedback/quote.js";
import { vijanden } from "../engine/industry/industry.js";
import { kranten, type Krant } from "../engine/news/news.js";
import { COMMANDO_ORDERS, parseCommando } from "../engine/orders/commando.js";
import { validate, type Order } from "../engine/orders/orders.js";
import { resolveTurn } from "../engine/turn.js";
import { scenario2026 } from "../scenario/2026.js";
import { KLEUR, tekenKaart } from "./kaart.js";
import * as W from "./weergave.js";
import { grafiekSvg, koppelGrafieken, REEKSEN } from "./grafiek.js";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const OPSLAG = "hoi-pax-autosave";

let state: WorldState = scenario2026();
let speler: CountryId = "";
let pending: Order[] = [];
let ledger: LedgerEntry[] = [];
let vorig: WorldState | null = null;
let krant: Krant[] = [];
let tab = "land";
let gekozenRegio: RegionId | null = null;
let gekozenLand: CountryId | null = null;
let aiAan = false;
let bezig = false;
const chat: Record<string, { rol: "speler" | "leider"; tekst: string }[]> = {};

// ── opslag (per kijker, mag ontbreken) ─────────────────────────────────────
function bewaar() {
  try { localStorage.setItem(OPSLAG, naarSave(state, new Date().toISOString())); } catch { /* geen opslag beschikbaar */ }
}
function haalOp(): WorldState | null {
  try { const s = localStorage.getItem(OPSLAG); return s ? uitSave(s) : null; } catch { return null; }
}

// ── hulp ───────────────────────────────────────────────────────────────────
function tip(tekst: string | null, x = 0, y = 0) {
  const t = $("#tip");
  if (!tekst) { t.hidden = true; return; }
  t.hidden = false;
  t.style.whiteSpace = "pre";
  t.textContent = tekst;
  t.style.left = `${Math.min(x + 14, innerWidth - 380)}px`;
  t.style.top = `${Math.min(y + 14, innerHeight - 220)}px`;
}

function modal(html: string | null) {
  const m = $("#modal");
  if (html === null) { m.hidden = true; m.replaceChildren(); return; }
  m.innerHTML = `<div class="venster">${html}</div>`;
  m.hidden = false;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.fout ?? `fout ${r.status}`);
  return j as T;
}

// ── topbalk ────────────────────────────────────────────────────────────────
function topbalk() {
  const c = state.landen[speler]!;
  const y = bbpTotaal(c);
  const b = berekenBegroting(c);
  const v = vorig?.landen[speler];
  const d = (nu: number, toen: number | undefined, goed = true, dec = 1) => {
    if (toen === undefined || Math.abs(nu - toen) < 0.05) return "";
    return ` <span class="${(nu > toen) === goed ? "goed" : "slecht"}">(${W.teken(nu - toen, dec)})</span>`;
  };
  const m = (label: string, waarde: string, key: string) => `<span class="m" data-tip="${key}">${label} <b>${waarde}</b></span>`;
  $("#topbalk").innerHTML = `
    <span class="land" data-actie="eigenland"><i class="vlag" style="background:${KLEUR[speler]}"></i>${W.esc(c.naam)}</span>
    <span class="zwak">${MAANDEN[state.maand - 1]} ${state.jaar}</span>
    ${m("bbp", W.mld(y) + d(y, v ? bbpTotaal(v) : undefined, true, 0), "bbp")}
    ${m("kas", W.mld(c.metrics.kas), "kas")}
    ${m("schuld", `${W.nl((c.metrics.schuld / y) * 100, 0)}%`, "schuld")}
    ${m("tekort", `${W.nl(b.tekortPct)}%`, "tekort")}
    ${m("inflatie", `${W.nl(c.metrics.inflatie)}%` + d(c.metrics.inflatie, v?.metrics.inflatie, false), "inflatie")}
    ${m("rating", `${rating(c)} (${W.nl(nieuweRente(c))}%)`, "krediet")}
    ${m("stabiliteit", W.nl(c.metrics.stabiliteit, 0) + d(c.metrics.stabiliteit, v?.metrics.stabiliteit), "stabiliteit")}
    ${m("legitimiteit", W.nl(c.metrics.legitimiteit, 0), "legitimiteit")}
    ${m("oorlogssteun", W.nl(c.metrics.oorlogssteun, 0), "oorlogssteun")}
    ${m("PK", W.nl(c.metrics.politiekKapitaal), "pk")}
    <span class="knoppen">
      <button data-actie="ai" title="AI-leiders voor de grootmachten (vereist een API-sleutel op de server)">${aiAan ? "AI-leiders: aan" : "AI-leiders: uit"}</button>
      <button data-actie="opslaan">Opslaan</button><button data-actie="laden">Laden</button>
      <button data-actie="spring" ${bezig || state.einde ? "disabled" : ""} title="3 maanden vooruit met je huidige beleid; stopt bij iets belangrijks">+3 mnd ▸▸</button>
      <button class="hoofd" data-actie="volgende" ${bezig || state.einde ? "disabled" : ""}>${bezig ? "Bezig..." : "Volgende maand ▸"}</button>
    </span>`;
}

const TIP_KEYS: Record<string, [(k: StatKey) => boolean, string]> = {
  bbp: [(k) => k.startsWith("bbp."), "mld (jaarbedrag)"],
  kas: [(k) => k === "kas", "mld"],
  schuld: [(k) => k === "schuld", "mld"],
  inflatie: [(k) => k === "inflatie", "%-punt"],
  krediet: [(k) => k === "kredietscore", "punt kredietscore"],
  stabiliteit: [(k) => k === "stabiliteit", "punt"],
  legitimiteit: [(k) => k === "legitimiteit", "punt"],
  oorlogssteun: [(k) => k === "oorlogssteun", "punt"],
  pk: [(k) => k === "politiekKapitaal", "politiek kapitaal"],
};

// ── paneel ─────────────────────────────────────────────────────────────────
const TABS: [string, string][] = [["land", "Land"], ["bestuur", "Bestuur"], ["economie", "Economie"], ["begroting", "Begroting"], ["grafieken", "Grafieken"], ["facties", "Facties"], ["leger", "Leger"], ["diplomatie", "Diplomatie"], ["besluiten", "Besluiten"], ["krant", "Krant"], ["selectie", "Selectie"]];

function paneel() {
  const sits = state.situaties.filter((x) => x.land === speler).length;
  const brieven = state.berichten.filter((b) => b.aan === speler && b.beurt === state.beurt - 1).length;
  $("#tabs").innerHTML = TABS.filter(([id]) => id !== "selectie" || gekozenRegio || gekozenLand).map(([id, label]) =>
    `<button data-tab="${id}" class="${tab === id ? "actief" : ""}">${label}${id === "besluiten" && sits ? `<span class="teller">${sits}</span>` : ""}${id === "diplomatie" && brieven ? `<span class="teller">${brieven}</span>` : ""}</button>`).join("");
  const inhoud: Record<string, () => string> = {
    land: () => W.htmlLand(state, speler),
    begroting: () => W.htmlBegroting(state, speler),
    facties: () => W.htmlFacties(state, speler),
    leger: () => W.htmlLeger(state, speler),
    diplomatie: () => W.htmlDiplomatie(state, speler, chat),
    besluiten: () => W.htmlBesluiten(state, speler),
    krant: () => W.htmlKrant(krant),
    bestuur: () => W.htmlBestuur(state, speler),
    economie: () => W.htmlEconomie(state, speler),
    grafieken: () => (state.geschiedenis.length >= 2 ? REEKSEN.map((r) => grafiekSvg(state.geschiedenis.slice(-120), r)).join("") : `<p class="zwak">Speel eerst een paar maanden; dan verschijnen hier je cijfers door de tijd.</p>`),
    selectie: () => (gekozenRegio ? W.htmlRegio(state, speler, gekozenRegio) + aanvalKnoppen(gekozenRegio) : gekozenLand ? (gekozenLand === speler ? W.htmlLand(state, speler) : W.htmlDossier(state, speler, gekozenLand)) : ""),
  };
  $("#paneelinhoud").innerHTML = (inhoud[tab] ?? inhoud.land!)();
  if (tab === "grafieken" && state.geschiedenis.length >= 2) koppelGrafieken($("#paneelinhoud"), state.geschiedenis.slice(-120), tip);
}

/** Vanuit een eigen regio aan het front: één knop per vijandelijke buur. */
function aanvalKnoppen(rid: RegionId): string {
  const r = state.regios[rid]!;
  if (r.land !== speler) return "";
  const doelen = [...r.buren, ...r.zee].filter((b) => vijanden(state, speler, state.regios[b]!.land));
  if (!doelen.length) return "";
  const half = Math.max(1, Math.floor(state.landen[speler]!.leger.divisies / 2));
  return `<h3>Aanvallen vanuit ${W.esc(r.naam)}</h3><div class="knoprij">${doelen.map((b) => `<button data-cmd="aanval ${rid} ${b} ${half}">${W.esc(state.regios[b]!.naam)}${r.zee.includes(b) ? " (over zee)" : ""} · ${half} div</button>`).join("")}</div>`;
}

function wachtlijst() {
  $("#wachtlijst").innerHTML = pending.map((o, i) => `<span>${W.esc(validate(state, speler, o).omschrijving)}<button data-schrap="${i}" title="Schrappen">✕</button></span>`).join("");
}

function kaart() {
  tekenKaart($<SVGSVGElement & HTMLElement>("#kaart") as unknown as SVGSVGElement, state, speler, gekozenRegio, {
    opLand: (id) => { gekozenLand = id; gekozenRegio = null; tab = "selectie"; alles(); },
    opRegio: (id) => { gekozenRegio = id; gekozenLand = null; tab = "selectie"; alles(); },
    tip,
  });
  const oorlogen = state.oorlogen.map((w) => `${w.aanvallers.join("+")} tegen ${w.verdedigers.join("+")}`).join(" · ");
  $("#legenda").innerHTML = `Vlakken = regio's in de kleur van de eigenaar · gearceerd = bezet · rode lijn = front · gestippeld = over zee · scrollen = zoomen${oorlogen ? ` · <span class="slecht">Oorlog: ${W.esc(oorlogen)}</span>` : ""}`;
}

function alles() {
  topbalk();
  paneel();
  wachtlijst();
  kaart();
}

// ── bevelen ────────────────────────────────────────────────────────────────
function toonQuote(o: Order) {
  const q = quote(state, speler, o, pending);
  modal(W.htmlQuote(state, speler, o, q));
  const m = $("#modal");
  m.querySelector("[data-bevestig]")?.addEventListener("click", () => { pending.push(o); modal(null); alles(); });
  m.querySelectorAll("[data-sluit]").forEach((b) => b.addEventListener("click", () => modal(null)));
}

async function bevel(tekst: string) {
  const [cmd = "", ...args] = tekst.trim().toLowerCase().split(/\s+/);
  if (COMMANDO_ORDERS.includes(cmd)) {
    const o = parseCommando(state, speler, cmd, args);
    if (typeof o === "string") return modal(`<p>${W.esc(o)}</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`), $("#modal [data-sluit]").addEventListener("click", () => modal(null));
    return toonQuote(o);
  }
  modal(`<p class="zwak">De vertaler leest je opdracht...</p>`);
  try {
    const v = await post<Vertaling>("/api/vertaal", { state, speler, tekst });
    const meldingen = [...v.fouten, ...v.onbegrepen.map((x) => `Niet in de catalogus: ${x}`), ...(v.vraag ? [`Vraag: ${v.vraag}`] : [])];
    if (!v.bevelen.length) {
      modal(`<p>${meldingen.map(W.esc).join("<br>") || "Geen bevelen gevonden."}</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`);
      return $("#modal [data-sluit]").addEventListener("click", () => modal(null));
    }
    if (meldingen.length) alert(meldingen.join("\n"));
    for (const o of v.bevelen) {
      toonQuote(o);
      await new Promise<void>((res) => {
        const obs = new MutationObserver(() => { if ($("#modal").hidden) { obs.disconnect(); res(); } });
        obs.observe($("#modal"), { attributes: true });
      });
    }
  } catch (e) {
    modal(`<p class="slecht">De vertaler werkt niet: ${W.esc((e as Error).message)}</p><p class="zwak">Start de server met een API-sleutel (ANTHROPIC_API_KEY of 'ant auth login'). Korte commando's werken altijd, bv. <code>belasting btw 23</code>, <code>bouw NL-OOST civiel</code>, <code>voorstel TR nonagressie geld:5</code>.</p><div class="knoprij"><button data-sluit>Sluiten</button></div>`);
    $("#modal [data-sluit]").addEventListener("click", () => modal(null));
  }
}

async function spring(n: number) {
  for (let i = 0; i < n; i++) {
    const sit = state.situaties.filter((x) => x.land === speler).length;
    const oorlogen = state.oorlogen.length;
    await volgende(i < n - 1);
    if (state.einde || state.situaties.filter((x) => x.land === speler).length > sit || state.oorlogen.length !== oorlogen) break;
  }
}

async function volgende(stil = false) {
  if (bezig || state.einde) return;
  bezig = true;
  topbalk();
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
    vorig = oud;
    state = r.state;
    ledger = r.ledger;
    pending = [];
    krant = kranten(oud, state, speler, r.events, r.ledger);
    const eigen = r.events.filter((e) => e.land === speler).map((e) => e.tekst);
    const brieven = state.berichten.filter((b) => b.aan === speler && b.beurt === oud.beurt);
    bewaar();
    if (state.einde) {
      modal(`<h2 class="slecht">${W.esc(state.einde.reden)}</h2><p>Je regering is gevallen in ${MAANDEN[state.maand - 1]} ${state.jaar}. Het spel is voorbij.</p><div class="knoprij"><button data-actie="laden">Save laden</button><button data-herstart>Opnieuw beginnen</button></div>`);
      $("#modal [data-herstart]").addEventListener("click", () => { try { localStorage.removeItem(OPSLAG); } catch { /* niets */ } location.reload(); });
    } else if (!stil && (eigen.length || brieven.length || krant[0]?.koppen.length)) {
      modal(`<h2>${MAANDEN[state.maand - 1]} ${state.jaar}</h2>${eigen.map((x) => `<p>• ${W.esc(x)}</p>`).join("")}
        ${brieven.map((b) => `<div class="bericht"><b>${W.esc(state.landen[b.van]!.naam)}</b> (${W.esc(b.soort)}): ${W.esc(b.tekst)}</div>`).join("")}
        ${krant[0]?.koppen.length ? `<h3>${W.esc(krant[0].naam)}</h3><ul>${krant[0].koppen.map((k) => `<li>${W.esc(k)}</li>`).join("")}</ul>` : ""}
        <div class="knoprij"><button class="hoofd" data-sluit>Verder</button></div>`);
      $("#modal [data-sluit]").addEventListener("click", () => modal(null));
    }
  } finally {
    bezig = false;
    alles();
  }
}

async function praatMet(land: CountryId, tekst: string) {
  const voorstel = pending.find((o) => o.type === "voorstel" && o.aan === land);
  try {
    const a = await post<Gespreksantwoord>("/api/praat", { state, leider: land, speler, tekst, geschiedenis: chat[land] ?? [], voorstel: voorstel?.type === "voorstel" ? voorstel.clausules : undefined });
    (chat[land] ??= []).push({ rol: "speler", tekst }, { rol: "leider", tekst: a.antwoord });
    pending = pending.filter((o) => !(o.type === "gesprek" && o.met === land));
    pending.unshift({ type: "gesprek", met: land, overtuiging: a.overtuiging, samenvatting: a.samenvatting });
    tab = "diplomatie";
  } catch (e) {
    alert(`Gesprek lukt niet: ${(e as Error).message}`);
  }
  alles();
}

// ── gebeurtenissen ─────────────────────────────────────────────────────────
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const knop = t.closest<HTMLElement>("[data-cmd],[data-tab],[data-actie],[data-schrap],[data-kies],[data-land]");
  if (!knop) return;
  e.preventDefault();
  if (knop.dataset.cmd) void bevel(knop.dataset.cmd);
  else if (knop.dataset.tab) { tab = knop.dataset.tab; paneel(); }
  else if (knop.dataset.schrap) { pending.splice(Number(knop.dataset.schrap), 1); alles(); }
  else if (knop.dataset.land) { gekozenLand = knop.dataset.land; gekozenRegio = null; tab = "selectie"; alles(); }
  else if (knop.dataset.kies) {
    const [sit, optie] = knop.dataset.kies.split("|") as [string, string];
    toonQuote({ type: "kies", situatie: sit, optie });
  } else if (knop.dataset.actie) {
    const a = knop.dataset.actie;
    if (a === "volgende") void volgende();
    if (a === "spring") void spring(3);
    if (a === "eigenland") { gekozenLand = speler; gekozenRegio = null; tab = "land"; alles(); }
    if (a === "ai") { aiAan = !aiAan; topbalk(); }
    if (a === "opslaan") {
      const blob = new Blob([naarSave(state, new Date().toISOString())], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `hoi-pax-${speler}-${state.jaar}-${String(state.maand).padStart(2, "0")}.json`;
      link.click();
    }
    if (a === "laden") {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.accept = "application/json";
      inp.onchange = async () => {
        const f = inp.files?.[0];
        if (!f) return;
        try { state = uitSave(await f.text()); speler = state.speler ?? speler; pending = []; ledger = []; vorig = null; alles(); } catch (err) { alert((err as Error).message); }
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
  } else if (f.dataset.praat) {
    const tekst = (new FormData(f).get("tekst") ?? "").toString().trim();
    if (tekst) void praatMet(f.dataset.praat, tekst);
  }
});

$("#topbalk").addEventListener("mousemove", (e) => {
  const m = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
  if (!m) return tip(null);
  const k = TIP_KEYS[m.dataset.tip!];
  if (!k) return tip(m.dataset.tip === "tekort" ? "Tekort = uitgaven + rente - inkomsten, als % van het bbp per jaar. Zie het tabblad Begroting." : null);
  tip(W.waaromTekst(ledger, speler, k[0], k[1]), e.clientX, e.clientY);
});
$("#topbalk").addEventListener("mouseleave", () => tip(null));
addEventListener("resize", () => kaart());
addEventListener("keydown", (e) => { if (e.key === "Escape") modal(null); });

// ── start ──────────────────────────────────────────────────────────────────
function kiesLand() {
  const opgeslagen = haalOp();
  modal(`<h2>HoI4 x Pax · januari 2026</h2>
    <p>De engine rekent, zonder dobbelsteen. Elk bevel wordt vooraf doorgerekend: je ziet wat het na 1, 3 en 12 maanden doet en waarom.</p>
    ${opgeslagen ? `<p><button class="hoofd" data-start="verder">Verder met ${W.esc(opgeslagen.landen[opgeslagen.speler ?? ""]?.naam ?? "opgeslagen spel")} (${MAANDEN[opgeslagen.maand - 1]} ${opgeslagen.jaar})</button></p>` : ""}
    <h3>Kies een land</h3><div class="landkeuze">${Object.values(state.landen).map((c) => `<button data-start="${c.id}"><i class="vlag" style="display:inline-block;width:14px;height:10px;background:${KLEUR[c.id]};margin-right:6px"></i>${W.esc(c.naam)}</button>`).join("")}</div>`);
  $("#modal").querySelectorAll<HTMLElement>("[data-start]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.start!;
    if (k === "verder" && opgeslagen) state = opgeslagen;
    else { state = scenario2026(k); }
    speler = state.speler ?? k;
    state.speler = speler;
    modal(null);
    alles();
  }));
}

kiesLand();
