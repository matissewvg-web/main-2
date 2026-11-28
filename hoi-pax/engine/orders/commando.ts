// Korte commando's ("belasting btw 23", "aanval RU-WEST UA-KYIV 40") naar bevelen.
// Gedeeld door de terminal en de browser.

import { LAWS, SPENDING, TAXES, type CountryId, type LawKind, type SpendKind, type TaxKind, type WorldState } from "../core/types.js";
import type { Clausule } from "../diplomacy/diplomacy.js";
import { BOUW } from "../industry/industry.js";
import type { Order } from "./orders.js";

export const COMMANDO_ORDERS = ["belasting", "uitgave", "lenen", "bijdrukken", "wet", "bouw", "rekruteer", "demobiliseer", "oorlog", "aanval", "stopaanval", "embargo", "verbreek", "besluit", "inlichtingen", "kies", "voorstel", "vloot", "benoem", "ontsla", "rente", "project", "coalitie", "front"];

export function parseCommando(state: WorldState, speler: CountryId, cmd: string, args: string[]): Order | string {
  const getal = (s: string | undefined) => Number((s ?? "").replace("%", "").replace(",", "."));
  switch (cmd) {
    case "belasting": {
      const soort = args[0] as TaxKind;
      if (!TAXES.includes(soort)) return `Welke belasting? ${TAXES.join(", ")}`;
      const v = getal(args[1]);
      return Number.isFinite(v) ? { type: "belasting", soort, tarief: v / 100 } : "Tarief in procent, bv. belasting btw 23";
    }
    case "uitgave": {
      const post = args[0] as SpendKind;
      if (!SPENDING.includes(post)) return `Welke post? ${SPENDING.join(", ")}`;
      const v = getal(args[1]);
      return Number.isFinite(v) ? { type: "uitgave", post, pctBbp: v / 100 } : "Uitgave in procent van het bbp, bv. uitgave defensie 3,5";
    }
    case "lenen":
      return { type: "obligaties", bedrag: getal(args[0]) };
    case "bijdrukken":
      return { type: "bijdrukken", bedrag: getal(args[0]) };
    case "wet": {
      const wet = args[0] as LawKind;
      if (!(wet in LAWS)) return `Welke wet? ${Object.keys(LAWS).join(", ")}`;
      return { type: "wet", wet, niveau: args[1] ?? "" };
    }
    case "bouw": {
      const regio = (args[0] ?? "").toUpperCase();
      const soort = args[1] as "civiel" | "militair" | "infra";
      if (!(soort in BOUW)) return "bv. bouw NL-OOST civiel (civiel, militair of infra)";
      return { type: "bouw", regio, soort };
    }
    case "rekruteer": return { type: "rekruteer", aantal: Math.round(getal(args[0])) };
    case "demobiliseer": return { type: "demobiliseer", aantal: Math.round(getal(args[0])) };
    case "oorlog": return { type: "oorlog", doel: (args[0] ?? "").toUpperCase() };
    case "aanval": return { type: "aanval", van: (args[0] ?? "").toUpperCase(), naar: (args[1] ?? "").toUpperCase(), divisies: Math.round(getal(args[2])) };
    // front RU 40 [UA-14]  |  front RU stop
    case "front": {
      const tegen = (args[0] ?? "").toUpperCase();
      if (args[1] === "stop") return { type: "frontplan_stop", tegen };
      const doel = args[2]?.toUpperCase();
      return { type: "frontplan", tegen, divisies: Math.round(getal(args[1])), ...(doel ? { doel } : {}) };
    }
    case "stopaanval": return { type: "stop_aanval", naar: (args[0] ?? "").toUpperCase() };
    case "embargo": return { type: "embargo", doel: (args[0] ?? "").toUpperCase(), aan: args[1] !== "uit" };
    case "verbreek": return { type: "verbreek", met: (args[0] ?? "").toUpperCase(), verdrag: (args[1] ?? "") as never };
    case "besluit": return { type: "besluit", id: args[0] ?? "" };
    case "inlichtingen": return { type: "inlichtingen", doel: (args[0] ?? "").toUpperCase(), bedrag: getal(args[1]) };
    case "kies": {
      const eigen = state.situaties.filter((x) => x.land === speler);
      const sit = eigen[Number(args[0]) - 1];
      if (!sit) return "Welke situatie? Zie 'situaties'.";
      return { type: "kies", situatie: sit.id, optie: args[1] ?? "" };
    }
    case "benoem": return { type: "benoem", post: (args[0] ?? "") as never, kandidaat: Math.round(getal(args[1])) - 1 };
    case "ontsla": return { type: "ontsla", post: (args[0] ?? "") as never };
    case "rente": return args[0] === "regel" ? { type: "rente_regel" } : { type: "rente", niveau: getal(args[0]) };
    case "project": {
      if (args[0] === "versnel") return { type: "project_versnel", project: args[1] ?? "" };
      if (args[0] === "stop") return { type: "project_stop", project: args[1] ?? "" };
      return { type: "project", project: args[0] ?? "" };
    }
    case "coalitie": return { type: "coalitie", factie: (args[0] ?? "") as never, aan: args[1] !== "uit" };
    case "vloot": {
      if (args[0] === "bouw") return { type: "vloot_bouw", punten: Math.round(getal(args[1])) };
      return { type: "vloot_verdeel", zone: args[0] ?? "", gewicht: getal(args[1]) };
    }
    case "voorstel": {
      // voorstel DE handelsverdrag geld:5 vrede:PL-WEST,PL-OOST:herstel=10
      const aan = (args[0] ?? "").toUpperCase();
      const clausules: Clausule[] = [];
      for (const a of args.slice(1)) {
        const [k, v, extra] = a.split(":");
        if (k === "geld") clausules.push({ soort: "geld", bedrag: getal(v) });
        else if (k === "vrede") clausules.push({ soort: "vrede", regios: v ? v.toUpperCase().split(",").filter(Boolean) : [], herstel: extra?.startsWith("herstel=") ? getal(extra.slice(8)) : 0 });
        else if (["handelsverdrag", "nonagressie", "alliantie", "garantie_van_mij", "garantie_voor_mij", "embargo_opheffen"].includes(k ?? "")) clausules.push({ soort: k } as Clausule);
        else return `Onbekende clausule ${k}. Kies uit: handelsverdrag, nonagressie, alliantie, garantie_van_mij, garantie_voor_mij, geld:<mld>, embargo_opheffen, vrede[:REGIO,...][:herstel=<mld>]`;
      }
      return { type: "voorstel", aan, clausules };
    }
  }
  return "?";
}
