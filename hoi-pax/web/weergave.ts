// HTML voor panelen en de vooruitblik. Alle tekst wordt ge-escaped: berichten van AI-leiders
// en namen komen nooit als HTML in de pagina.

import { situatieAfzender, situatieOpening } from "../engine/gesprek/chat.js";
import { bbpTotaal } from "../engine/core/ledger.js";
import { FACTIONS, LAWS, SPENDING, TAXES, type CountryId, type LedgerEntry, type StatKey, type WorldState } from "../engine/core/types.js";
import { dealwaarde, type Clausule } from "../engine/diplomacy/diplomacy.js";
import { berekenBegroting, SPEND_LABEL, TAX_LABEL } from "../engine/economy/budget.js";
import { nieuweRente, rating, ruweKredietscore } from "../engine/economy/credit.js";
import { BESLUITEN, besluitStatus } from "../engine/events/situations.js";
import { adviesraad } from "../engine/feedback/adviseurs.js";
import { HORIZON, oorzaakVerschil, waarom, type Quote, type Snapshot } from "../engine/feedback/quote.js";
import { BOUW } from "../engine/industry/industry.js";
import { dossier } from "../engine/intel/intel.js";
import { fabrieken, legerbudget, mankrachtMax, vulling } from "../engine/military/army.js";
import { berekenGevecht, planAanvallen, vrijVoorPlan } from "../engine/military/war.js";
import { validate } from "../engine/orders/orders.js";
import { vlag } from "./vlaggen.js";
import { kustgebieden, overwicht, vlootIn, ZEEGEBIEDEN } from "../engine/military/navy.js";
import { gevaren } from "../engine/politics/stability.js";
import type { Krant } from "../engine/news/news.js";
import type { Order } from "../engine/orders/orders.js";
import { FACTION_LABEL, factieDoel } from "../engine/politics/factions.js";
import { peiling, WINGRENS } from "../engine/politics/elections.js";
import { ONRUST_DREMPEL } from "../engine/politics/stability.js";
import { POSTEN } from "../engine/core/types.js";
import { kandidaten, POST_EFFECT, POST_LABEL } from "../engine/politics/kabinet.js";
import { coalitieZetels, MEERDERHEID, zetelverdeling } from "../engine/politics/parlement.js";
import { taylor } from "../engine/economy/monetair.js";
import { projectKost, PROJECTEN } from "../engine/economy/projecten.js";
const W_mld = (x: number) => `${nl(x, Math.abs(x) >= 100 ? 0 : 1)} mld`;

export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const nl = (x: number, d = 1) => x.toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });
export const mld = (x: number) => `${nl(x, Math.abs(x) >= 100 ? 0 : 1)} mld`;
export const teken = (x: number, d = 1) => (x > 0 ? "+" : "") + nl(x, d);
const pct = (x: number) => `${nl(x * 100)}%`;
const kl = (x: number, s: string, goedIsHoog = true) => (Math.abs(x) < 1e-9 ? esc(s) : `<span class="${(x > 0) === goedIsHoog ? "goed" : "slecht"}">${esc(s)}</span>`);

/** Tooltip-tekst: waarom een getal vorige maand veranderde. */
export function waaromTekst(ledger: LedgerEntry[], id: CountryId, match: (k: StatKey) => boolean, eenheid: string): string {
  const o = waarom(ledger, id, match).filter((x) => Math.abs(x.verschil) >= 0.005);
  if (!o.length) return "Nog geen beurt gespeeld, of geen verandering.";
  const tot = o.reduce((s, x) => s + x.verschil, 0);
  return [`Vorige maand ${teken(tot, 2)} ${eenheid}:`, ...o.slice(0, 10).map((x) => `${teken(x.verschil, 2).padStart(8)}  ${x.oorzaak}`)].join("\n");
}

export function htmlLand(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  const y = bbpTotaal(c);
  const b = berekenBegroting(c);
  const p = c.verkiezing !== null ? peiling(c) : null;
  const gv = gevaren(c);
  return `<h2>${esc(c.naam)}</h2>
  ${gv.map((g) => `<p class="slecht">⚠ ${esc(g)}</p>`).join("")}
  <p class="zwak">${esc(c.regering)} · ${c.munt === "euro" ? "euro" : "eigen munt"} · reputatie ${nl(c.metrics.reputatie, 0)}</p>
  <table>
    <tr><td>Bbp</td><td class="n">${mld(y)}</td></tr>
    <tr><td>Schuld</td><td class="n">${nl((c.metrics.schuld / y) * 100, 0)}% bbp</td></tr>
    <tr><td>Tekort</td><td class="n">${nl(b.tekortPct)}% bbp</td></tr>
    <tr><td>Rating / nieuwe rente</td><td class="n">${rating(c)} / ${nl(nieuweRente(c))}%</td></tr>
    <tr><td>Stabiliteit · legitimiteit · oorlogssteun</td><td class="n">${nl(c.metrics.stabiliteit, 0)} · ${nl(c.metrics.legitimiteit, 0)} · ${nl(c.metrics.oorlogssteun, 0)}</td></tr>
  </table>
  ${p ? `<h3>Verkiezingen</h3><p>Peiling <b>${nl(p.stand)}</b> (winnen vanaf ${WINGRENS}) · over ${(c.verkiezing ?? 0) - state.beurt} maanden</p><table>${p.delen.map((d) => `<tr><td>${esc(d.naam)}</td><td class="n">${teken(d.waarde)}</td></tr>`).join("")}</table>` : ""}
  <h3>Beleid</h3>
  <table>${TAXES.map((t) => `<tr><td>${TAX_LABEL[t]}</td><td class="n">${pct(c.belasting[t])}</td><td class="n zwak">start ${pct(c.basis.belasting[t])}</td></tr>`).join("")}
  ${(Object.keys(LAWS) as (keyof typeof LAWS)[]).map((w) => `<tr><td>Wet: ${w}</td><td class="n">${esc(c.wetten[w].replace(/_/g, " "))}</td><td class="zwak" style="font-size:12px">${LAWS[w].join(" / ").replace(/_/g, " ")}</td></tr>`).join("")}</table>`;
}

export function htmlBegroting(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  const b = berekenBegroting(c);
  const { score, factoren } = ruweKredietscore(c, b.tekortPct);
  return `<h2>Begroting per maand</h2><table>
  ${TAXES.map((t) => `<tr><td>+ ${TAX_LABEL[t]}</td><td class="n">${mld(b.inkomsten[t] ?? 0)}</td><td class="n zwak">${pct(c.belasting[t])}</td></tr>`).join("")}
  ${b.inkomsten.steun ? `<tr><td>+ Buitenlandse steun</td><td class="n">${mld(b.inkomsten.steun)}</td><td></td></tr>` : ""}
  ${SPENDING.map((s) => `<tr><td>− ${SPEND_LABEL[s]}</td><td class="n">${mld(b.uitgaven[s] ?? 0)}</td><td class="n zwak">${pct(c.uitgave[s])} bbp</td></tr>`).join("")}
  <tr><td>− Rente op de schuld</td><td class="n">${mld(b.uitgaven.rente ?? 0)}</td><td class="n zwak">${nl(c.metrics.schuldrente)}%</td></tr>
  <tr><th>Saldo</th><th class="n">${kl(b.saldo, mld(b.saldo))}</th><th class="n zwak">${nl(-b.tekortPct)}% bbp</th></tr></table>
  <p class="zwak">Inning ${nl(b.inningsgraad * 100, 0)}% (hangt af van stabiliteit en inflatie).</p>
  <h3>Krediet: ${rating(c)} (score ${nl(c.metrics.kredietscore, 0)}, beleggers nu ${nl(score, 0)})</h3>
  <table>${factoren.map((f) => `<tr><td>${esc(f.naam)}</td><td class="n">${teken(f.waarde)}</td></tr>`).join("")}</table>`;
}

export function htmlFacties(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  return `<h2>Facties</h2><table><tr><th>Factie</th><th class="n">Invloed</th><th class="n">Tevreden</th><th>Waarom</th></tr>
  ${FACTIONS.map((f) => {
    const fx = c.facties[f];
    const doel = factieDoel(c, f).sort((a, b) => Math.abs(b.waarde) - Math.abs(a.waarde)).slice(0, 2);
    const gevaar = fx.tevredenheid < ONRUST_DREMPEL + 7 && fx.invloed >= 12;
    return `<tr><td>${FACTION_LABEL[f]}</td><td class="n">${nl(fx.invloed, 0)}</td><td class="n ${gevaar ? "slecht" : ""}">${nl(fx.tevredenheid, 0)}${gevaar ? " ⚠" : ""}</td><td class="zwak">${doel.map((d) => `${esc(d.naam)} ${teken(d.waarde)}`).join(", ")}</td></tr>`;
  }).join("")}</table>
  <p class="zwak">Een factie met invloed 12+ die onder ${ONRUST_DREMPEL} zakt, komt in actie (staking, kapitaalvlucht, onrust). Dat stopt pas boven 35.</p>
  ${state.modifiers.filter((m) => m.land === id).map((m) => `<div class="kaartje"><span class="titel">${esc(m.naam)}</span><br><span class="zwak">${esc(m.oorzaak)}</span></div>`).join("")}`;
}

export function htmlLeger(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  const a = c.leger;
  const b = legerbudget(state, c);
  const f = fabrieken(state, id);
  const aanvallen = state.frontorders.filter((o) => o.land === id).map((o) => {
    const g = berekenGevecht(state, o);
    return g ? `<tr><td>${esc(state.regios[o.van]!.naam)} → ${esc(state.regios[o.naar]!.naam)}</td><td class="n">${o.divisies}</td><td class="n">${kl(g.verhouding - 1, nl(g.verhouding, 2))}</td><td class="n">${nl(state.regios[o.naar]!.voortgang[id] ?? 0, 0)}/100</td><td><button data-cmd="stopaanval ${o.naar}">Stop</button></td></tr>` : "";
  }).join("");
  return `<h2>Leger</h2><table>
  <tr><td>Divisies</td><td class="n">${nl(a.divisies)}</td></tr>
  <tr><td>Uitrusting</td><td class="n">${nl(a.uitrusting, 0)} (${nl(vulling(c) * 100, 0)}%)</td></tr>
  <tr><td>Organisatie · ervaring</td><td class="n">${nl(a.organisatie, 0)} · ${nl(a.ervaring * 100, 0)}%</td></tr>
  <tr><td>Reserve (max bij ${esc(c.wetten.dienstplicht)})</td><td class="n">${nl(a.mankracht, 0)}k (${nl(mankrachtMax(state, id), 0)}k)</td></tr>
  <tr><td>Landmachtbudget / soldij</td><td class="n">${mld(b.landmacht)} / ${mld(b.onderhoud)} (${nl(b.dekking * 100, 0)}%)</td></tr>
  <tr><td>Productie</td><td class="n">${nl(b.productie, 0)} van max ${nl(b.capaciteit, 0)} per maand</td></tr>
  <tr><td>Fabrieken</td><td class="n">${nl(f.civiel, 0)} civiel · ${nl(f.militair, 0)} militair</td></tr>
  <tr><td>Tekorten</td><td class="n">${Object.entries(c.tekorten).map(([k, v]) => `${k} ${nl(v * 100, 0)}%`).join(" · ")}</td></tr></table>
  ${htmlFronten(state, id)}
  ${aanvallen ? `<h3>Aanvallen deze maand</h3><table><tr><th>Front</th><th class="n">Div</th><th class="n">Verh.</th><th class="n">Voortgang</th><th></th></tr>${aanvallen}</table>` : ""}
  ${kustgebieden(id).length ? `<h3>Vloot: ${nl(c.metrics.vloot, 0)} punten</h3><table><tr><th>Zeegebied</th><th class="n">Sterkte</th><th class="n">Overwicht</th><th class="n">Gewicht</th></tr>${kustgebieden(id).map((z) => `<tr><td>${esc(ZEEGEBIEDEN[z]!.naam)}</td><td class="n">${nl(vlootIn(state, id, z), 0)}</td><td class="n">${state.oorlogen.length ? nl(Math.min(10, overwicht(state, id, z)), 1) : "–"}</td><td class="n"><button data-cmd="vloot ${z} ${(c.vlootverdeling[z] ?? 1) + 1}">+</button> ${nl(c.vlootverdeling[z] ?? 1, 0)} <button data-cmd="vloot ${z} ${Math.max(0, (c.vlootverdeling[z] ?? 1) - 1)}">−</button></td></tr>`).join("")}</table><div class="knoprij"><button data-cmd="vloot bouw 10">10 vlootpunten bouwen (15 mld, 24 mnd)</button></div><p class="zwak">Landen over zee vraagt overwicht 0,5+; onder 0,67 in al je zeeën ben je geblokkeerd (import halveert).</p>` : ""}
  <div class="knoprij"><button data-cmd="rekruteer 5">5 divisies opleiden</button><button data-cmd="demobiliseer 5">5 demobiliseren</button></div>
  <p class="zwak">Losse aanval: klik een eigen provincie aan het front op de kaart, dan een vijandelijke buur.</p>`;
}

/** HoI4-achtige fronten: per vijand een front, divisies toewijzen, offensief met speerpunt. */
export function htmlFronten(state: WorldState, id: CountryId): string {
  const vijanden = [...new Set(state.oorlogen.flatMap((w) => (w.aanvallers.includes(id) ? w.verdedigers : w.verdedigers.includes(id) ? w.aanvallers : [])))];
  if (!vijanden.length) return "";
  const kaarten = vijanden.map((v) => {
    const eigen = Object.values(state.regios).filter((r) => r.land === id && r.buren.some((b) => state.regios[b]?.land === v));
    const hunne = new Set(eigen.flatMap((r) => r.buren.filter((b) => state.regios[b]?.land === v)));
    const plan = (state.frontplannen ?? []).find((p) => p.land === id && p.tegen === v);
    const vrij = vrijVoorPlan(state, id, v);
    const voorstel = plan?.divisies ?? Math.max(1, Math.floor(vrij * 0.6));
    const hoofdstad = Object.values(state.regios).find((r) => r.kern === v && r.hoofdstad && r.land === v);
    const doelen = [...(hoofdstad ? [hoofdstad.id] : []), ...[...hunne].slice(0, 12)].filter((x, i, a) => a.indexOf(x) === i);
    const aanvallen = plan ? planAanvallen(state, plan) : [];
    return `<div class="kaartje front"><span class="titel">${vlag(v, 22)} Front tegen ${esc(state.landen[v]!.naam)}</span>
      <p class="zwak">${eigen.length} eigen frontprovincies · ${hunne.size} vijandelijke · ${plan ? `<span class="goed">offensief: ${plan.divisies} divisies${plan.doel ? `, speerpunt ${esc(state.regios[plan.doel]?.naam ?? plan.doel)}` : ""}</span>` : "geen plan: je troepen verdedigen"}</p>
      ${aanvallen.length ? `<table><tr><th>Doel</th><th class="n">Div</th><th class="n">Verh.</th></tr>${aanvallen.map((a) => `<tr><td>${esc(state.regios[a.naar]!.naam)}</td><td class="n">${a.divisies}</td><td class="n">${kl(a.verhouding - 1, nl(a.verhouding, 2))}</td></tr>`).join("")}</table>` : ""}
      <form class="frontform knoprij" data-front="${v}">
        <label>Divisies <input name="div" type="number" min="1" max="${Math.floor(vrij)}" value="${Math.min(voorstel, Math.floor(vrij))}" style="width:70px"></label>
        <label>Speerpunt <select name="doel"><option value="">zwakste punten</option>${doelen.map((d) => `<option value="${d}" ${plan?.doel === d ? "selected" : ""}>${esc(state.regios[d]!.naam)}${state.regios[d]!.hoofdstad ? " (hoofdstad)" : ""}</option>`).join("")}</select></label>
        <button>${plan ? "Plan aanpassen" : "Offensief plannen"}</button>
        ${plan ? `<button type="button" data-cmd="front ${v} stop">Stop offensief</button>` : ""}
      </form>
      <p class="zwak">${nl(vrij, 0)} divisies vrij voor dit front. Het plan kiest elke maand opnieuw de zwakste punten (of duwt naar het speerpunt) en schuift mee met het front.</p></div>`;
  }).join("");
  return `<h2>Fronten</h2>${kaarten}`;
}

/** De adviseur: ruw idee → professionele verklaring + plan met acties en diplomatie. */
export function htmlAdviseur(state: WorldState, speler: CountryId, invoer: string, advies: import("../engine/gesprek/adviseur.js").Advies | null, bezigMetAi: boolean): string {
  const voorbeeld = [
    "ik verklaar absolute neutraliteit en heb niks te maken met oorlog of sancties",
    "wij steunen Oekraïne en veroordelen Rusland",
    "we willen vrede en bieden bemiddeling aan",
    "open voor handel met China en Brazilië",
  ];
  const stap = (p: import("../engine/gesprek/adviseur.js").Planstap, i: number) => {
    const v = validate(state, speler, p.order);
    return `<div class="actie"><span class="nr">${i + 1}</span><div><b>${esc(v.omschrijving.charAt(0).toUpperCase() + v.omschrijving.slice(1))}</b>${p.optioneel ? ` <span class="label-optie">optioneel</span>` : ""}<br><span class="zwak">${esc(p.waarom)} · ${nl(v.kostPK)} PK${v.ok ? "" : ` · <span class="slecht">${esc(v.redenen.join(" "))}</span>`}</span></div>${v.ok ? `<button data-planstap="${i}">Doorrekenen</button>` : `<button data-planoplos="${i}">✦ Oplossingen</button>`}</div>`;
  };
  const kern = advies?.plan.map((p, i) => [p, i] as const).filter(([p]) => !p.optioneel) ?? [];
  const optie = advies?.plan.map((p, i) => [p, i] as const).filter(([p]) => p.optioneel) ?? [];
  const pkKern = kern.reduce((s, [p]) => s + validate(state, speler, p.order).kostPK, 0);
  const pkNu = state.landen[speler]!.metrics.politiekKapitaal;
  const plan = kern.map(([p, i]) => stap(p, i)).join("")
    + (pkKern > pkNu ? `<p class="let">⚠ Het hele plan kost ${nl(pkKern)} politiek kapitaal; je hebt er ${nl(pkNu)}. Het mag: je gaat naar ${nl(pkNu - pkKern)} (politieke schuld). Zolang dat negatief is, dalen legitimiteit en stabiliteit elke maand.</p>` : kern.length ? `<p class="zwak">Totaal ${nl(pkKern)} van ${nl(pkNu)} politiek kapitaal.</p>` : "")
    + (optie.length ? `<details class="kaartje"><summary>${optie.length} optionele stap${optie.length === 1 ? "" : "pen"} (hoge prijs, niet nodig voor de verklaring)</summary>${optie.map(([p, i]) => stap(p, i)).join("")}</details>` : "");
  return `<div class="breed"><p class="zwak">Schrijf in je eigen woorden wat je wilt. De adviseur maakt er een nette regeringsverklaring van, en zet de acties en diplomatie klaar die erbij horen. Alles wordt eerst doorgerekend.</p>
    <form data-adviseur class="chatinvoer"><input name="tekst" value="${esc(invoer)}" placeholder="Bv. 'ik verklaar absolute neutraliteit en heb niks te maken met oorlog of sancties'" autocomplete="off"><button>✦ Adviseer</button></form>
    ${!advies ? `<div class="knoprij">${voorbeeld.map((v) => `<button class="idee" data-voorbeeld="${esc(v)}">✦ ${esc(v)}</button>`).join("")}</div>` : ""}
    ${advies ? `
      ${advies.herkend.length ? `<p>Herkend: ${advies.herkend.map((h) => `<span class="chip">${esc(h)}</span>`).join(" ")}</p>` : `<p class="zwak">Geen bekend thema herkend: alleen de tekst is netjes gemaakt. Probeer woorden als neutraliteit, steun, veroordeel, vrede, handel of sancties.</p>`}
      <h3>Verklaring</h3>
      <div class="verklaring">${esc(advies.verklaring).replace(/\n/g, "<br>")}</div>
      <div class="knoprij">
        <button data-adv="kopieer">Kopiëren</button>
        <button data-adv="ai" ${bezigMetAi ? "disabled" : ""}>${bezigMetAi ? "Bezig…" : "✦ Mooier met AI"}</button>
        <select id="adv-aan"><option value="">Stuur als bericht aan…</option>${Object.values(state.landen).filter((l) => l.id !== speler).sort((a, b) => a.naam.localeCompare(b.naam, "nl")).map((l) => `<option value="${l.id}">${esc(l.naam)}</option>`).join("")}</select>
        <button data-adv="stuur">Stuur</button>
      </div>
      ${advies.let_op.map((w) => `<p class="slecht">⚠ ${esc(w)}</p>`).join("")}
      <h3>Plan</h3>${plan || `<p class="zwak">Geen acties nodig: dit is alleen een tekst.</p>`}
      ${advies.plan.length ? `<div class="knoprij"><button class="hoofd" data-adv="uitvoeren" title="Alles in één keer in de wachtrij; wat niet past, wordt opgelost of naar volgende maand geschoven">▶ Volledig uitvoeren</button><button data-adv="uitvoeren-alles" title="Ook de optionele stappen (hoge prijs)">▶ Uitvoeren incl. optioneel</button><button data-adv="alles">Stap voor stap doorrekenen</button></div>` : ""}` : ""}</div>`;
}

/** Keuzevenster: meerdere stappenplannen voor een bevel dat nu niet kan. */
export function htmlOplossingen(state: WorldState, speler: CountryId, o: Order, plannen: import("../engine/orders/oplossen.js").Stappenplan[]): string {
  const v = validate(state, speler, o);
  const wanneer = (n: number) => (n === 0 ? "deze maand" : n === 1 ? "volgende maand" : `over ${n} maanden`);
  const kaarten = plannen.map((p, i) => `<div class="kaartje plan"><span class="titel">${String.fromCharCode(65 + i)}. ${esc(p.titel)}</span><p class="zwak">${esc(p.uitleg)}</p>
    <table>${p.stappen.map((s) => `<tr><td class="zwak">${wanneer(s.over)}</td><td>${esc(s.label ?? validate(state, speler, s.order).omschrijving)}</td><td class="n zwak">${s.kost !== undefined ? "± " : ""}${nl(s.kost ?? validate(state, speler, s.order, -1e9).kostPK)} PK</td></tr>`).join("")}</table>
    <div class="knoprij"><button class="hoofd" data-kiesplan="${i}">Kies ${String.fromCharCode(65 + i)}</button></div></div>`).join("");
  return `<h2>${esc(v.omschrijving.charAt(0).toUpperCase() + v.omschrijving.slice(1))}</h2><p class="slecht">Kan nu niet: ${esc(v.redenen.join(" "))}</p>
    ${plannen.length ? `<h3>Kies een stappenplan</h3><div class="plannen">${kaarten}</div>` : `<p>Er is geen automatische weg: het bevel kan in deze situatie niet. Kijk of een ander doel of een kleiner getal wel kan.</p>`}
    <div class="knoprij"><button data-sluit>Annuleren</button></div>`;
}

export interface Actielog { beurt: number; jaar: number; maand: number; acties: string[]; gevolgen: string[] }

/** Pax Historia-achtig overzicht van al je acties: deze maand en wat er eerder van terechtkwam. */
export function htmlActies(state: WorldState, speler: CountryId, pending: Order[], log: Actielog[], suggesties: { tekst: string; cmd: string }[], gepland: { beurt: number; order: Order }[] = []): string {
  const c = state.landen[speler]!;
  let pk = 0;
  // Gecontroleerd in volgorde, zoals de engine ze uitvoert: elk bevel ziet het kapitaal dat overblijft.
  const kaarten = pending.map((o, i) => {
    const v = validate(state, speler, o, pk);
    if (v.ok) pk += v.kostPK;
    return `<div class="actie ${v.ok ? "" : "fout"}"><span class="nr">${i + 1}</span><div><b>${esc(v.omschrijving.charAt(0).toUpperCase() + v.omschrijving.slice(1))}</b><br><span class="zwak">${nl(v.kostPK)} PK · ${v.vertraging === 0 ? "werkt deze maand" : `werkt na ${v.vertraging} mnd`}${v.ok ? "" : ` · <span class="slecht">kan niet: ${esc(v.redenen.join(" "))}</span>`}${v.ok && v.waarschuwingen.length ? `<br><span class="let">⚠ ${esc(v.waarschuwingen.join(" "))}</span>` : ""}</span></div><span class="knoppen">${v.ok ? "" : `<button class="hoofd" data-oplos="${i}" title="Kies uit stappenplannen die wel kunnen">✦ Oplossingen</button>`}<button data-schrap="${i}" title="Schrappen">✕</button></span></div>`;
  }).join("");
  const later = gepland.map((g, i) => [g, i] as const).sort((a, b) => a[0].beurt - b[0].beurt).map(([g, i]) => { const n = g.beurt - state.beurt; return `<div class="actie later"><span class="nr">⏳</span><div><b>${esc(validate(state, speler, g.order).omschrijving)}</b><br><span class="zwak">${n <= 1 ? "volgende maand" : `over ${n} maanden`} automatisch in de wachtrij (als het dan kan; anders een maand later)</span></div><button data-uitgesteld="${i}" title="Schrappen">✕</button></div>`; }).join("");
  const eerder = log.slice(-12).reverse().map((l) => `<details class="kaartje"><summary><b>${l.maand}/${l.jaar}</b> · ${l.acties.length} acties · ${l.gevolgen.length} gebeurtenissen</summary>
    ${l.acties.length ? `<p class="zwak">Je deed:</p><ul>${l.acties.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    ${l.gevolgen.length ? `<p class="zwak">Wat er gebeurde:</p><ul>${l.gevolgen.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}</details>`).join("");
  return `<h2>Deze maand</h2>
    ${kaarten || `<p class="zwak">Nog geen acties. Schrijf hieronder wat je wilt doen, of kies een idee.</p>`}
    <p>${pending.length} acties · <span class="${pk > c.metrics.politiekKapitaal ? "slecht" : ""}">${nl(pk)} van ${nl(c.metrics.politiekKapitaal)} politiek kapitaal</span>${pending.some((o, i) => !validate(state, speler, o, pending.slice(0, i).reduce((s, x) => s + validate(state, speler, x).kostPK, 0)).ok) ? ` · <button data-oplos="alles">✦ Alles automatisch oplossen</button>` : ""}</p>
    ${later ? `<h3>Gepland</h3>${later}` : ""}
    <form data-nieuweactie class="chatinvoer"><input name="tekst" placeholder="Nieuwe actie, bv. 'verlaag de btw naar 19' of 'project woningbouw'" autocomplete="off"><button>Doorrekenen</button></form>
    ${suggesties.length ? `<div class="breed"><h3>Ideeën</h3><div class="knoprij">${suggesties.map((s) => `<button class="idee" data-cmd="${esc(s.cmd)}" title="${esc(s.cmd)}">✦ ${esc(s.tekst)}</button>`).join("")}</div></div>` : ""}
    <h2>Eerder</h2>${eerder || `<p class="zwak">Nog niets gespeeld.</p>`}`;
}

/** Alle gesprekken op één plek, plus een groepschat met meerdere landen tegelijk. */
export function htmlChats(state: WorldState, speler: CountryId, chat: Record<string, Chatregel[]>): string {
  const lijst = Object.entries(chat).filter(([k]) => !k.startsWith("groep:")).map(([land, h]) => {
    const laatst = h.at(-1);
    return `<a href="#" class="chatrij" data-land="${land}">${vlag(land, 26)}<span><b>${esc(state.landen[land]?.naam ?? land)}</b><br><span class="zwak">${esc((laatst?.tekst ?? "").slice(0, 70))}</span></span></a>`;
  }).join("");
  const groepen = Object.entries(chat).filter(([k]) => k.startsWith("groep:")).map(([k, h]) => `<div class="kaartje chat"><span class="titel">Groep: ${k.slice(6).split(",").map((x) => esc(state.landen[x]?.naam ?? x)).join(", ")}</span>${htmlDraad(h, `data-groep="${k.slice(6)}"`, "Bericht aan de hele groep…", "")}</div>`).join("");
  const landen = Object.values(state.landen).filter((l) => l.id !== speler).sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
  return `<h2>Gesprekken</h2>${lijst || `<p class="zwak">Nog geen gesprekken.</p>`}
    <form data-nieuwgesprek class="chatinvoer"><select name="land">${landen.map((l) => `<option value="${l.id}">${esc(l.naam)}</option>`).join("")}</select><button>Gesprek openen</button></form>
    <h2>Groepschat</h2>${groepen}
    <form data-nieuwegroep class="kaartje"><p class="zwak">Kies landen en stuur één bericht; elk land antwoordt voor zichzelf, volgens zijn eigen belang.</p>
      <div class="vinkjes">${landen.map((l) => `<label>${vlag(l.id, 18)}<input type="checkbox" name="land" value="${l.id}"> ${esc(l.naam)}</label>`).join("")}</div>
      <div class="chatinvoer"><input name="tekst" placeholder="Bv. 'laten we samen een handelsverdrag sluiten'" autocomplete="off"><button>Stuur naar groep</button></div></form>`;
}

export function htmlRegio(state: WorldState, speler: CountryId, rid: string): string {
  const r = state.regios[rid]!;
  const eigen = r.land === speler;
  const projecten = state.projecten.filter((p) => p.regio === rid).map((p) => `${BOUW[p.soort].label} (klaar over ${p.klaar - state.beurt} mnd)`);
  return `<h2>${esc(r.naam)}</h2><p class="zwak">${esc(state.landen[r.land]!.naam)}${r.land !== r.kern ? ` · bezet (kern ${esc(state.landen[r.kern]!.naam)}, verzet ${nl(r.verzet, 0)})` : ""}</p>
  <table><tr><td>Bevolking</td><td class="n">${nl(r.bevolking)} mln</td></tr><tr><td>Terrein · infra · fort</td><td class="n">${r.terrein} · ${r.infra} · ${r.fort}</td></tr>
  <tr><td>Fabrieken (slots)</td><td class="n">${r.civiel} civiel · ${r.militair} militair (${r.bouwslots})</td></tr>
  <tr><td>Grondstoffen / maand</td><td class="n">staal ${r.grondstoffen.staal} · olie ${r.grondstoffen.olie} · chips ${r.grondstoffen.chips}</td></tr>
  <tr><td>Grenst aan</td><td class="n">${r.buren.join(", ")}${r.zee.length ? ` · zee: ${r.zee.join(", ")}` : ""}</td></tr></table>
  ${projecten.length ? `<p>Bouw: ${projecten.map(esc).join(", ")}</p>` : ""}
  ${eigen ? `<div class="knoprij"><button data-cmd="bouw ${rid} civiel">Civiele fabriek (40 mld)</button><button data-cmd="bouw ${rid} militair">Militaire fabriek (25 mld)</button><button data-cmd="bouw ${rid} infra">Infrastructuur (20 mld)</button></div>` : ""}`;
}

export function htmlBestuur(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  const kab = POSTEN.map((p) => {
    const m = c.kabinet[p];
    const kand = kandidaten(state, id, p).map((k, i) => `<button data-cmd="benoem ${p} ${i + 1}" title="${esc(k.factie)}, competentie ${k.competentie}">${esc(k.naam)} · ${esc(k.factie)} · ${"★".repeat(k.competentie)}</button>`).join("");
    return `<div class="kaartje"><span class="titel">${POST_LABEL[p]}</span> <span class="zwak">${esc(POST_EFFECT[p])}</span><br>
      ${m ? `${esc(m.naam)} · ${esc(m.factie)} · competentie ${"★".repeat(m.competentie)}${"☆".repeat(5 - m.competentie)} · loyaliteit ${nl(m.loyaliteit, 0)}${m.loyaliteit < 30 ? ` <span class="slecht">lekt naar de pers</span>` : ""} <button data-cmd="ontsla ${p}">Ontslaan</button>` : `<span class="slecht">Vacant (telt als competentie 1)</span>`}
      <details><summary class="zwak">Kandidaten</summary><div class="knoprij">${kand}</div></details></div>`;
  }).join("");
  let parl = `<p class="zwak">${esc(c.naam)} heeft geen parlement dat er echt toe doet (${esc(c.regering)}).</p>`;
  if (c.parlement.length) {
    const z = zetelverdeling(c);
    const coal = coalitieZetels(c);
    const balk = [...c.parlement].sort((a, b) => Number(b.inRegering) - Number(a.inRegering) || b.zetels - a.zetels).map((p) => `<i title="${esc(p.naam)} ${p.zetels}" style="width:${(p.zetels / 1.5).toFixed(1)}%;background:${p.inRegering ? "var(--goud)" : "var(--zwak)"};opacity:${p.inRegering ? 1 : 0.45}"></i>`).join("");
    parl = `<p>Coalitie <b>${coal}</b> van 150 zetels (meerderheid ${MEERDERHEID})${coal < MEERDERHEID ? ` <span class="slecht">minderheid</span>` : ""}</p>
    <div class="zetelbalk">${balk}<span class="meerderheidlijn"></span></div>
    <table><tr><th>Partij</th><th class="n">Zetels</th><th class="n">Peiling</th><th>Achterban</th><th></th></tr>
    ${[...c.parlement].sort((a, b) => b.zetels - a.zetels).map((p) => `<tr><td>${p.inRegering ? "● " : "○ "}${esc(p.naam)}</td><td class="n">${p.zetels}</td><td class="n">${z[p.factie]}</td><td class="zwak">${esc(p.factie)} ${nl(c.facties[p.factie].tevredenheid, 0)}</td><td>${p.inRegering ? `<button data-cmd="coalitie ${p.factie} uit">Eruit</button>` : `<button data-cmd="coalitie ${p.factie}">Erbij</button>`}</td></tr>`).join("")}</table>
    <p class="zwak">Belastingen, uitgaven en wetten hebben een meerderheid nodig. Coalitiepartners slikken kleine pijn (tot -4); ontbrekende zetels koop je met politiek kapitaal. "Peiling" = zetels als er nu verkiezingen waren.</p>`;
  }
  return `<h2>Kabinet</h2>${kab}<h2>Parlement</h2>${parl}`;
}

export function htmlEconomie(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  const b = berekenBegroting(c);
  const t = taylor(state, c);
  const lopend = state.nationaleProjecten.filter((p) => p.land === id);
  const projecten = Object.entries(PROJECTEN).map(([k, d]) => {
    const kost = projectKost(state, id, k);
    const loopt = lopend.find((p) => p.project === k);
    return `<div class="kaartje"><span class="titel">${esc(d.naam)}</span> <span class="zwak">${W_mld(kost.totaal)} over ${d.maanden} maanden</span><br>${esc(d.uitleg)}<div class="knoprij">${loopt ? `<span>Klaar over ${loopt.klaar - state.beurt} maanden${loopt.versneld ? " (versneld)" : ""}</span><div class="balk" style="flex:1;align-self:center"><i style="width:${(((state.beurt - loopt.start) / (loopt.klaar - loopt.start)) * 100).toFixed(0)}%"></i></div>${loopt.versneld ? "" : `<button data-cmd="project versnel ${k}">Versnellen</button>`}<button data-cmd="project stop ${k}">Stoppen</button>` : `<button data-cmd="project ${k}">Starten</button>`}</div></div>`;
  }).join("");
  return `<h2>Economie</h2><table>
  <tr><td>Groei</td><td class="n">${nl(c.metrics.groei)}% per jaar (start ${nl(c.basis.groei)}%)</td></tr>
  <tr><td>Werkloosheid</td><td class="n">${nl(c.metrics.werkloosheid)}% (start ${nl(c.basis.werkloosheid)}%)</td></tr>
  ${b.uitgaven.uitkeringen ? `<tr><td>Uitkeringen t.o.v. start</td><td class="n">${W_mld(b.uitgaven.uitkeringen)} per maand</td></tr>` : ""}
  <tr><td>Vergrijzing</td><td class="n">${nl(c.metrics.vergrijzing, 2)}% bbp extra (+${nl(c.vast.vergrijzingTempo)}% per 10 jaar)</td></tr>
  <tr><td>Centrale bank</td><td class="n">${c.munt === "euro" ? "ECB (euro)" : esc(c.wetten.centralebank)}${c.renteGestuurd ? ` <span class="slecht">politiek gestuurd</span>` : ""}</td></tr>
  <tr><td>Beleidsrente / regel</td><td class="n">${nl(c.metrics.beleidsrente)}% / ${nl(t)}%</td></tr>
  ${c.munt !== "euro" ? `<tr><td>Wisselkoers (100 = start)</td><td class="n">${nl(c.metrics.wisselkoers)}</td></tr>` : ""}
  </table>
  ${c.munt !== "euro" ? (c.wetten.centralebank === "politiek" ? `<div class="knoprij"><button data-cmd="rente ${nl(Math.max(0, t - 2), 1).replace(",", ".")}">Rente 2 punt onder de regel</button><button data-cmd="rente ${nl(t + 2, 1).replace(",", ".")}">Rente 2 punt boven de regel</button>${c.renteGestuurd ? `<button data-cmd="rente regel">Terug naar de regel</button>` : ""}</div>` : `<p class="zwak">De centrale bank is onafhankelijk. Zelf de rente zetten vraagt de wet <i>centralebank politiek</i> (kost kredietscore).</p><div class="knoprij"><button data-cmd="wet centralebank politiek">Centrale bank politiek maken</button></div>`) : ""}
  <h2>Nationale projecten <span class="zwak">(max 3 tegelijk)</span></h2>${projecten}`;
}

export function htmlDiplomatie(state: WorldState, speler: CountryId, chat: Record<string, { rol: string; tekst: string }[]>): string {
  const ik = state.landen[speler]!;
  const rijen = Object.values(state.landen).filter((c) => c.id !== speler).map((c) => {
    const r = ik.relaties[c.id] ?? { vertrouwen: 50, angst: 10 };
    const zij = c.relaties[speler] ?? { vertrouwen: 50, angst: 10 };
    const verdragen = state.verdragen.filter((t) => (t.a === speler && t.b === c.id) || (t.a === c.id && t.b === speler)).map((t) => t.type);
    const emb = state.embargos.some((e) => (e.van === speler && e.tegen === c.id) || (e.van === c.id && e.tegen === speler));
    return `<tr><td><a href="#" data-land="${c.id}">${esc(c.naam)}</a>${c.slaapt ? ` <span class="zwak" title="Buiten beeld: rekent pas volledig mee als je contact maakt">💤</span>` : ""}</td><td class="n">${nl(zij.vertrouwen, 0)}</td><td class="n">${nl(zij.angst, 0)}</td><td class="n">${nl(r.vertrouwen, 0)}</td><td class="zwak">${esc([...verdragen, ...(emb ? ["embargo"] : [])].join(", "))}</td></tr>`;
  }).join("");
  const inbox = state.berichten.filter((b) => b.aan === speler).slice(-10).reverse().map((b) => `<div class="bericht"><b>${esc(state.landen[b.van]!.naam)}</b> <span class="zwak">(${esc(b.soort)}, maand ${b.beurt + 1})</span><br>${esc(b.tekst)}</div>`).join("");
  const gesprekken = Object.entries(chat).map(([land, h]) => `<div class="kaartje chat"><span class="titel"><a href="#" data-land="${land}">Gesprek met ${esc(state.landen[land]!.naam)}</a></span><div class="draad">${h.slice(-2).map((g) => `<div class="ballon ${g.rol === "speler" ? "ik" : "zij"}">${esc(g.tekst)}</div>`).join("")}</div></div>`).join("");
  return `<h2>Diplomatie</h2>
  <table><tr><th>Land</th><th class="n" title="Hoe zij jou vertrouwen">Zij: vertr.</th><th class="n">angst</th><th class="n">Jij: vertr.</th><th>Verdragen</th></tr>${rijen}</table>
  <p class="zwak">Reputatie ${nl(ik.metrics.reputatie, 0)}. Klik een land om met de regering te praten: vraag wat je wilt, zij antwoorden volgens hun eigen belang.</p>
  <h3>Inbox</h3>${inbox || `<p class="zwak">Geen berichten. Zet de AI-leiders aan om de grootmachten zelf te laten handelen en schrijven.</p>`}
  ${gesprekken ? `<h3>Gesprekken</h3>${gesprekken}` : ""}`;
}

export function htmlDossier(state: WorldState, speler: CountryId, id: CountryId, gesprek: Chatregel[] = []): string {
  const c = state.landen[id]!;
  const d = dossier(state, speler, id);
  const band = (x: { laag: number; hoog: number }, k = 0) => (x.hoog - x.laag < 1e-9 ? nl(x.laag, k) : `${nl(x.laag, k)}–${nl(x.hoog, k)}`);
  const oorlog = state.oorlogen.some((w) => (w.aanvallers.includes(speler) && w.verdedigers.includes(id)) || (w.verdedigers.includes(speler) && w.aanvallers.includes(id)));
  return `<h2>${esc(c.naam)}</h2><p class="zwak">${esc(c.regering)} · inlichtingen ${nl(d.niveau, 0)}/100 (±${nl(d.bbp.marge * 100, 0)}%)${c.persona ? ` · AI-leider: ${esc(c.persona.leider)}` : ""}</p>
  <table><tr><td>Bbp</td><td class="n">${band(d.bbp)} mld</td></tr><tr><td>Inflatie</td><td class="n">${band(d.inflatie, 1)}%</td></tr><tr><td>Rating (openbaar)</td><td class="n">${d.rating}</td></tr>
  <tr><td>Divisies</td><td class="n">${band(d.divisies)}</td></tr><tr><td>Uitrusting</td><td class="n">${band({ laag: d.uitrusting.laag * 100, hoog: d.uitrusting.hoog * 100 })}%</td></tr>
  <tr><td>Stabiliteit · oorlogssteun</td><td class="n">${band(d.stabiliteit)} · ${band(d.oorlogssteun)}</td></tr></table>
  ${c.persona ? `<h3>Doelen en rode lijnen (publiek bekend)</h3><p>${esc(c.persona.doelen.join(" · "))}</p><p class="slecht">${esc(c.persona.rodeLijnen.join(" · "))}</p>` : ""}
  ${c.slaapt ? `<p class="zwak">💤 ${esc(c.naam)} is nu buiten beeld: het land groeit alleen mee met zijn trend. Zodra je iets doet (een voorstel, embargo, inlichtingen, oorlog) of het in een conflict belandt, rekent het weer volledig mee.</p>` : ""}
  <h3>Gesprek met ${esc(c.persona?.leider ?? `de regering van ${c.naam}`)}</h3>
  ${htmlDraad([{ rol: "leider", tekst: oorlog ? `We zijn in oorlog. Als u over vrede wilt praten, zeg het.` : `U spreekt met ${c.persona?.leider ?? `de regering van ${c.naam}`}. Waar wilt u het over hebben? Handel, veiligheid, geld, sancties: zeg het gewoon.` }, ...gesprek], `data-praat="${id}"`, "Bv. 'zullen we een handelsverdrag sluiten?' of 'wij betalen 5 miljard voor een alliantie'", c.persona?.leider ?? c.naam)}
  <p class="zwak">Wat ze toezeggen, volgt uit hun eigen berekening (vertrouwen, belang, angst). Een akkoord wordt meteen doorgerekend; toon helpt een beetje, dreigen kost.</p>
  <h3>Harde maatregelen</h3>
  <div class="knoprij">
    ${oorlog ? "" : `<button data-cmd="oorlog ${id}">Oorlog verklaren</button>`}
    <button data-cmd="embargo ${id}">Embargo</button><button data-cmd="embargo ${id} uit">Embargo opheffen</button>
    <button data-cmd="inlichtingen ${id} 2">Inlichtingen (2 mld)</button>
  </div>`;
}

export type Chatregel = { rol: "speler" | "leider"; tekst: string; wie?: string };

/** Een chatdraad met tekstballonnen en een invoerveld. */
export function htmlDraad(regels: Chatregel[], form: string, placeholder: string, ander: string): string {
  const ballonnen = regels.map((g) => `<div class="ballon ${g.rol === "speler" ? "ik" : "zij"}"><span class="wie">${esc(g.rol === "speler" ? "Jij" : g.wie ?? ander)}</span>${esc(g.tekst)}</div>`).join("");
  return `<div class="draad">${ballonnen}</div><form ${form} class="chatinvoer"><input name="tekst" placeholder="${esc(placeholder)}" autocomplete="off"><button type="button" data-polijst title="Maak je bericht professioneel">✦</button><button>Stuur</button></form>`;
}

export function htmlBesluiten(state: WorldState, speler: CountryId, sitChat: Record<string, Chatregel[]>, kabinet: Chatregel[]): string {
  const sits = state.situaties.filter((x) => x.land === speler).map((x) => {
    const wie = situatieAfzender(x);
    const regels: Chatregel[] = [{ rol: "leider", wie, tekst: situatieOpening(x) }, ...(sitChat[x.id] ?? [])];
    return `<div class="kaartje chat"><span class="titel">${esc(x.titel)}</span> <span class="zwak">· nog ${x.deadline - state.beurt} mnd, zonder antwoord: ${esc(x.opties.find((o) => o.id === x.standaard)?.label.toLowerCase() ?? x.standaard)}</span>
      ${htmlDraad(regels, `data-situatie="${x.id}"`, "Antwoord in je eigen woorden…", wie)}</div>`;
  }).join("");
  const beschikbaar = BESLUITEN.filter((b) => !besluitStatus(state, speler, b));
  const kab = htmlDraad(
    [{ rol: "leider", wie: "Secretaris van de ministerraad", tekst: `Het kabinet luistert. Zeg wat u wilt, bijvoorbeeld een besluit of een maatregel.${beschikbaar.length ? ` Op dit moment kan het kabinet onder meer: ${beschikbaar.map((b) => `${b.naam.toLowerCase()} (${b.kostPK} PK)`).join(", ")}.` : ""}` }, ...kabinet],
    `data-kabinet="1"`, "Bv. 'we verhogen de pensioenleeftijd' of 'verlaag de btw naar 19'", "Secretaris van de ministerraad");
  return `<h2>Situaties</h2>${sits || `<p class="zwak">Geen open situaties.</p>`}<h2>Ministerraad</h2><div class="kaartje chat">${kab}</div>`;
}

export function htmlKrant(kranten: Krant[]): string {
  if (!kranten.length) return `<p class="zwak">Speel eerst een maand.</p>`;
  return kranten.map((k) => `<h3>${esc(k.naam)} <span class="zwak">(${k.kleur})</span></h3>${k.koppen.length ? `<ul>${k.koppen.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="zwak">Niets over jouw land.</p>`}`).join("");
}

export function htmlQuote(state: WorldState, speler: CountryId, o: Order, q: Quote): string {
  if (!q.check.ok) {
    return `<h2>${esc(q.check.omschrijving)}</h2><p class="slecht">Kan niet: ${esc(q.check.redenen.join(" "))}</p>${q.check.alternatief ? `<p>Wel mogelijk: ${esc(q.check.alternatief)}</p>` : ""}<div class="knoprij"><button class="hoofd" data-oplosquote>✦ Oplossingen kiezen</button><button data-sluit>Sluiten</button></div>`;
  }
  const p = q.projectie!;
  let extra = "";
  if (o.type === "aanval") {
    const g = berekenGevecht(state, { land: speler, van: o.van, naar: o.naar, divisies: o.divisies }, [...state.frontorders.filter((f) => !(f.land === speler && f.naar === o.naar)), { land: speler, van: o.van, naar: o.naar, divisies: o.divisies }]);
    if (g) extra = `<h3>Gevecht (zonder toeval)</h3><table><tr><th>Aanval</th><th class="n"></th><th>Verdediging</th><th class="n"></th></tr>${Array.from({ length: Math.max(g.delenAanval.length, g.delenVerdediging.length) }, (_, i) => `<tr><td>${esc(g.delenAanval[i]?.naam ?? "")}</td><td class="n">${g.delenAanval[i] ? nl(g.delenAanval[i]!.waarde, 2) : ""}</td><td>${esc(g.delenVerdediging[i]?.naam ?? "")}</td><td class="n">${g.delenVerdediging[i] ? nl(g.delenVerdediging[i]!.waarde, 2) : ""}</td></tr>`).join("")}<tr><th>Kracht</th><th class="n">${nl(g.aanvalKracht)}</th><th>Kracht</th><th class="n">${nl(g.verdedigKracht)}</th></tr></table><p>Verhouding ${kl(g.verhouding - 1, nl(g.verhouding, 2))}: ${g.voortgangPerMaand > 0 ? `+${nl(g.voortgangPerMaand, 0)} voortgang per maand (100 = ingenomen)` : "het front komt niet vooruit"}.</p>`;
  }
  if (o.type === "frontplan") {
    const a = planAanvallen(state, { land: speler, tegen: o.tegen, divisies: o.divisies, ...(o.doel ? { doel: o.doel } : {}) });
    extra = `<h3>Wat het plan deze maand doet</h3>${a.length ? `<table><tr><th>Van</th><th>Naar</th><th class="n">Div</th><th class="n">Verh.</th></tr>${a.map((x) => `<tr><td>${esc(state.regios[x.van]!.naam)}</td><td>${esc(state.regios[x.naar]!.naam)}</td><td class="n">${x.divisies}</td><td class="n">${kl(x.verhouding - 1, nl(x.verhouding, 2))}</td></tr>`).join("")}</table><p class="zwak">Boven 1 schuift het front op; daaronder kost het alleen mensen. Elke maand kiest het plan opnieuw.</p>` : `<p class="slecht">Geen geschikt doel langs het front.</p>`}`;
  }
  if (o.type === "verklaring") {
    const bond = state.verdragen.filter((t) => (t.type === "alliantie" || t.type === "garantie") && (t.a === speler || t.b === speler)).length;
    const regels: string[] = {
      neutraliteit: [`Alle landen die je kennen: angst voor jou −5`, `Bondgenoten (${bond}): vertrouwen −8`, `Landen waartegen jij een embargo hebt: vertrouwen +4`, "Bedrijfsleven +2, nationalisten −2"],
      steun: [`${state.landen[o.doel ?? ""]?.naam ?? "?"}: vertrouwen +6 en onthoudt het`, "Wie met hen in oorlog is: vertrouwen −6"],
      veroordeling: [`${state.landen[o.doel ?? ""]?.naam ?? "?"}: vertrouwen −10 en onthoudt het`, "Hun tegenstanders in oorlog: vertrouwen +4"],
      vrede: ["Landen in oorlog: vertrouwen +1", "Reputatie +1"],
      handel: ["Landen zonder embargo van jou: vertrouwen +1", "Bedrijfsleven +2"],
    }[o.soort] ?? [];
    extra = `<h3>Diplomatieke gevolgen</h3><ul>${regels.map((r) => `<li>${esc(r)}</li>`).join("")}</ul><div class="verklaring">${esc(o.tekst)}</div>`;
  }
  if (o.type === "voorstel") {
    const d = dealwaarde(state, speler, o.aan, o.clausules as Clausule[]);
    extra = `<h3>Wat ${esc(state.landen[o.aan]!.naam)} ervan vindt</h3><table>${d.delen.map((x) => `<tr><td>${esc(x.naam)}</td><td class="n">${kl(x.waarde, teken(x.waarde))}</td></tr>`).join("")}<tr><th>Totaal (drempel ${d.drempel})</th><th class="n">${kl(d.waarde - d.drempel, teken(d.waarde))}</th></tr></table><p>${d.akkoord ? `<span class="goed">Ze gaan akkoord.</span>` : `<span class="slecht">Ze weigeren.</span>`}</p>`;
  }
  const rij = (label: string, k: keyof Snapshot, goed: boolean, fmt: (x: number) => string, abs: (x: number) => string = fmt) => `<tr><td>${label}</td>${HORIZON.map((_, i) => {
    const x = (p.met[i]![k] as number) - (p.zonder[i]![k] as number);
    return `<td class="n">${kl(x, fmt(x), goed)}</td>`;
  }).join("")}<td class="n zwak">${esc(abs(p.met[2]![k] as number))}</td></tr>`;
  const oorzaken = ([["Kas", (k: StatKey) => k === "kas"], ["Bbp", (k: StatKey) => k.startsWith("bbp.")], ["Stabiliteit", (k: StatKey) => k === "stabiliteit"]] as const)
    .map(([n, m]) => [n, oorzaakVerschil(p, m, 3)] as const).filter(([, t]) => t.length)
    .map(([n, t]) => `<tr><td>${n}</td><td>${t.map((x) => `${esc(x.oorzaak)} ${teken(x.verschil)}`).join(" · ")}</td></tr>`).join("");
  const raad = adviesraad(state.landen[speler]!, q);
  const st = q.check.stemming;
  const stem = st ? `<h3>Parlement</h3><p>${st.voor} van 150 zetels voor${st.tekort > 0 ? ` · <span class="slecht">${st.tekort} zetels tekort: steun kopen kost ${nl(st.extraPK)} extra PK (zit in de kost)</span>` : ` · <span class="goed">meerderheid</span>`}</p><p class="zwak">${st.partijen.map((p) => `${esc(p.naam)}${p.inRegering ? "*" : ""} ${p.zetels} <span class="${p.voor ? "goed" : "slecht"}">${p.voor ? "voor" : "tegen"}</span>`).join(" · ")}</p>` : "";
  return `<h2>${esc(q.check.omschrijving)}</h2>
  <p>Kost ${nl(q.check.kostPK)} politiek kapitaal (je hebt ${nl(state.landen[speler]!.metrics.politiekKapitaal)}) · effect ${q.check.vertraging === 0 ? "deze maand" : `na ${q.check.vertraging} maanden`}</p>
  ${q.check.waarschuwingen.length ? `<div class="gevolgen"><b>Het mag, maar het heeft een prijs:</b><ul>${q.check.waarschuwingen.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
  ${stem}${extra}
  <h3>Verschil met niets doen</h3>
  <table><tr><th></th><th class="n">1 mnd</th><th class="n">3 mnd</th><th class="n">12 mnd</th><th class="n">over een jaar</th></tr>
  ${rij("Schuld", "schuld", false, mld)}${rij("Kas", "kas", true, mld)}${rij("Bbp", "bbp", true, mld)}${rij("Inflatie", "inflatie", false, (x) => teken(x, 2), (x) => `${nl(x)}%`)}${rij("Stabiliteit", "stabiliteit", true, (x) => teken(x, 2), (x) => nl(x, 0))}${rij("Legitimiteit", "legitimiteit", true, (x) => teken(x, 2), (x) => nl(x, 0))}</table>
  ${p.met[2]!.rating !== p.zonder[2]!.rating ? `<p>Rating over een jaar ${p.met[2]!.rating} in plaats van ${p.zonder[2]!.rating}.</p>` : ""}
  ${oorzaken ? `<h3>Waar het verschil vandaan komt</h3><table>${oorzaken}</table>` : ""}
  ${q.factiereacties.length ? `<h3>Facties na een jaar</h3><table>${q.factiereacties.map((r) => `<tr><td>${FACTION_LABEL[r.factie]}</td><td class="n">${kl(r.verschil12, teken(r.verschil12))}</td><td class="zwak">${esc(r.reden ?? "")}</td></tr>`).join("")}</table>` : ""}
  ${q.waarschuwingen.map((w) => `<p class="slecht">⚠ ${esc(w)}</p>`).join("")}
  ${raad.length ? `<h3>Adviesraad</h3>${raad.map((a) => `<p><span class="${a.toon === "voor" ? "goed" : a.toon === "tegen" ? "slecht" : ""}">${a.toon === "voor" ? "+" : a.toon === "tegen" ? "−" : "·"}</span> <b>${esc(a.minister)}</b>: ${esc(a.tekst)}</p>`).join("")}` : ""}
  <p class="zwak">De vooruitblik rekent met jouw land en de regels van de andere landen; wat AI-leiders echt doen kan afwijken.</p>
  <div class="knoprij"><button class="hoofd" data-bevestig>Bevestigen</button><button data-sluit>Annuleren</button></div>`;
}
