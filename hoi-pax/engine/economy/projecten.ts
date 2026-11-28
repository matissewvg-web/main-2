// Nationale projecten: meerjarenplannen die elke maand geld kosten en pas bij oplevering iets
// opleveren. Versnellen kost 50% meer per maand en haalt een kwart van de resterende tijd eraf.
// Stoppen kan altijd, maar wat betaald is, is weg.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import { SECTORS, type Country, type CountryId, type WorldState } from "../core/types.js";

export interface ProjectDef {
  naam: string;
  kostPctBbp: number; // totale kost, % van het bbp bij de start
  maanden: number;
  uitleg: string;
  oplevering: (tx: Tx, id: CountryId) => void;
  beschikbaar?: (c: Country) => string | null;
}

export const MAX_NATIONALE_PROJECTEN = 3;

export const PROJECTEN: Record<string, ProjectDef> = {
  hogesnelheidsnet: {
    naam: "Hogesnelheidsnet", kostPctBbp: 2, maanden: 60,
    uitleg: "Infrastructuur +1 in alle eigen regio's, structurele groei +0,2%-punt, bedrijfsleven +5",
    oplevering: (tx, id) => {
      for (const r of Object.values(tx.state.regios)) if (r.land === id && r.kern === id) r.infra = Math.min(5, r.infra + 1);
      for (const s of SECTORS) tx.add(id, `trend.${s}`, 0.2, "Hogesnelheidsnet opgeleverd", "project");
      tx.add(id, "factie.bedrijfsleven", 5, "Hogesnelheidsnet opgeleverd", "project");
    },
  },
  kerncentrales: {
    naam: "Kerncentrales", kostPctBbp: 1.5, maanden: 96,
    uitleg: "Olieverbruik -30%, industriegroei +0,2%-punt, minderheden (milieubeweging) -6",
    oplevering: (tx, id) => {
      tx.land(id).energieFactor *= 0.7;
      tx.add(id, "trend.industrie", 0.2, "Kerncentrales opgeleverd", "project");
      tx.add(id, "factie.minderheden", -6, "Kerncentrales opgeleverd", "project");
    },
  },
  energietransitie: {
    naam: "Energietransitie", kostPctBbp: 1.5, maanden: 72,
    uitleg: "Olieverbruik -25%, minderheden +6, boeren -3",
    oplevering: (tx, id) => {
      tx.land(id).energieFactor *= 0.75;
      tx.add(id, "factie.minderheden", 6, "Energietransitie voltooid", "project");
      tx.add(id, "factie.boeren", -3, "Energietransitie voltooid", "project");
    },
  },
  chipfabriek: {
    naam: "Nationale chipfabriek", kostPctBbp: 1, maanden: 48,
    uitleg: "Chipproductie +6 per maand in je hoofdstadregio, industrie-bbp +0,3%",
    oplevering: (tx, id) => {
      const hs = Object.values(tx.state.regios).find((r) => r.land === id && r.kern === id && r.hoofdstad);
      if (hs) hs.grondstoffen.chips += 6;
      tx.add(id, "bbp.industrie", bbpTotaal(tx.land(id)) * 0.003, "Chipfabriek opgeleverd", "project");
    },
  },
  woningbouw: {
    naam: "Woningbouwprogramma", kostPctBbp: 1, maanden: 36,
    uitleg: "Werknemers +8 (blijvend), stabiliteit blijvend 2 hoger",
    oplevering: (tx, id) => {
      const c = tx.land(id);
      c.basis.tevredenheid.werknemers = Math.min(100, c.basis.tevredenheid.werknemers + 8);
      c.basis.stabiliteit = Math.min(100, c.basis.stabiliteit + 2);
      tx.add(id, "factie.werknemers", 8, "Woningbouwprogramma voltooid", "project");
    },
  },
  digitale_overheid: {
    naam: "Digitale overheid", kostPctBbp: 0.5, maanden: 36,
    uitleg: "Ambtenarenkosten -0,5%-punt van het bbp, legitimiteit +3",
    oplevering: (tx, id) => {
      const c = tx.land(id);
      tx.add(id, "uitgave.ambtenaren", -Math.min(0.005, c.uitgave.ambtenaren), "Digitale overheid", "project");
      c.basis.uitgave.ambtenaren = Math.max(0, c.basis.uitgave.ambtenaren - 0.005);
      tx.add(id, "legitimiteit", 3, "Digitale overheid", "project");
    },
  },
  onderwijshervorming: {
    naam: "Onderwijshervorming", kostPctBbp: 1, maanden: 60,
    uitleg: "Structurele groei +0,3%-punt, minderheden +3",
    oplevering: (tx, id) => {
      for (const s of SECTORS) tx.add(id, `trend.${s}`, 0.3, "Onderwijshervorming voltooid", "project");
      tx.add(id, "factie.minderheden", 3, "Onderwijshervorming voltooid", "project");
    },
  },
};

export function projectKost(state: WorldState, id: CountryId, project: string): { totaal: number; perMaand: number } {
  const def = PROJECTEN[project]!;
  const totaal = (bbpTotaal(state.landen[id]!) * def.kostPctBbp) / 100;
  return { totaal, perMaand: totaal / def.maanden };
}

export function projectenfase(tx: Tx): void {
  const s = tx.state;
  for (const p of s.nationaleProjecten) {
    const def = PROJECTEN[p.project]!;
    tx.add(p.land, "kas", -p.kostPerMaand, `Project: ${def.naam}`, "project");
  }
  const klaar = s.nationaleProjecten.filter((p) => p.klaar <= s.beurt);
  s.nationaleProjecten = s.nationaleProjecten.filter((p) => p.klaar > s.beurt);
  for (const p of klaar) {
    const def = PROJECTEN[p.project]!;
    def.oplevering(tx, p.land);
    tx.event(p.land, `Opgeleverd: ${def.naam}. ${def.uitleg}.`);
  }
}
