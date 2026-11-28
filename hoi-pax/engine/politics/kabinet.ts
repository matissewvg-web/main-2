// Het kabinet. Vijf ministers, elk met een factie achter zich, een competentie (1-5) en
// loyaliteit. Competentie werkt door in de mechaniek (zie ministerEffect), loyaliteit volgt de
// tevredenheid van hun factie. Namen zijn verzonnen; geen echte personen.

import type { Tx } from "../core/ledger.js";
import { FACTIONS, POSTEN, type Country, type CountryId, type FactionId, type Minister, type Post, type WorldState } from "../core/types.js";

export const POST_LABEL: Record<Post, string> = {
  financien: "Financiën",
  economie: "Economische Zaken",
  binnenland: "Binnenlandse Zaken",
  defensie: "Defensie",
  buitenland: "Buitenlandse Zaken",
};

/** Wat een minister doet per punt competentie boven of onder 3 (vacature telt als 1). */
export const POST_EFFECT: Record<Post, string> = {
  financien: "inning +2% en kredietscore +1 per punt boven 3",
  economie: "groei +0,15%-punt per jaar per punt boven 3",
  binnenland: "stabiliteit +1,5 per punt boven 3",
  defensie: "militaire productie +3% per punt boven 3",
  buitenland: "+1 op elk voorstel per punt boven 3",
};

const VOORNAMEN: Record<string, string[]> = {
  nl: ["Anouk", "Bram", "Femke", "Joris", "Lotte", "Ruben", "Sanne", "Thijs", "Eline", "Wouter"],
  de: ["Anna", "Jonas", "Katrin", "Lukas", "Miriam", "Stefan", "Ulrike", "Tobias", "Petra", "Felix"],
  fr: ["Camille", "Hugo", "Léa", "Mathieu", "Inès", "Julien", "Claire", "Antoine", "Sophie", "Nicolas"],
  en: ["Olivia", "James", "Hannah", "Daniel", "Grace", "Thomas", "Emily", "Samuel", "Ruth", "Oliver"],
  pl: ["Agnieszka", "Piotr", "Kasia", "Marek", "Ewa", "Tomasz", "Zofia", "Jakub", "Anna", "Paweł"],
  ru: ["Irina", "Dmitri", "Olga", "Sergej", "Natalja", "Andrej", "Jelena", "Pavel", "Tatjana", "Viktor"],
  uk: ["Oksana", "Taras", "Iryna", "Bohdan", "Olena", "Mykola", "Halyna", "Andrij", "Natalia", "Serhij"],
  zh: ["Li", "Wei", "Mei", "Jun", "Xiu", "Hao", "Lan", "Ming", "Yan", "Tao"],
  ja: ["Haruka", "Kenji", "Yui", "Takashi", "Aiko", "Daichi", "Emi", "Hiroshi", "Naoko", "Sho"],
  hi: ["Priya", "Arjun", "Ananya", "Rohan", "Kavya", "Vikram", "Meera", "Aditya", "Divya", "Rahul"],
  tr: ["Elif", "Mehmet", "Zeynep", "Emre", "Ayşe", "Can", "Deniz", "Burak", "Selin", "Kerem"],
  fa: ["Maryam", "Reza", "Shirin", "Ali", "Leila", "Hossein", "Nasrin", "Kian", "Parisa", "Dariush"],
};
const ACHTERNAMEN: Record<string, string[]> = {
  nl: ["de Vries", "Jansen", "Bakker", "Visser", "Smit", "Meijer", "Mulder", "de Boer", "Peeters", "Claes"],
  de: ["Becker", "Schmidt", "Wagner", "Hoffmann", "Schulz", "Keller", "Brandt", "Vogel", "Lorenz", "Krüger"],
  fr: ["Martin", "Bernard", "Dubois", "Moreau", "Laurent", "Lefèvre", "Girard", "Rousseau", "Fontaine", "Mercier"],
  en: ["Carter", "Hughes", "Bennett", "Morgan", "Hayes", "Collins", "Reed", "Foster", "Ward", "Palmer"],
  pl: ["Nowak", "Kowalski", "Wiśniewski", "Wójcik", "Kamiński", "Lewandowski", "Zieliński", "Szymański", "Dąbrowski", "Mazur"],
  ru: ["Ivanov", "Petrova", "Smirnov", "Volkova", "Kuznetsov", "Sokolova", "Popov", "Lebedeva", "Morozov", "Orlova"],
  uk: ["Shevchenko", "Bondarenko", "Kovalenko", "Tkachenko", "Kravchenko", "Melnyk", "Boyko", "Lysenko", "Rudenko", "Savchenko"],
  zh: ["Wang", "Zhang", "Liu", "Chen", "Yang", "Huang", "Zhao", "Zhou", "Wu", "Xu"],
  ja: ["Sato", "Suzuki", "Takahashi", "Tanaka", "Watanabe", "Ito", "Yamamoto", "Nakamura", "Kobayashi", "Kato"],
  hi: ["Sharma", "Verma", "Gupta", "Iyer", "Reddy", "Nair", "Mehta", "Rao", "Kapoor", "Joshi"],
  tr: ["Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Aydın", "Öztürk", "Arslan", "Doğan"],
  fa: ["Ahmadi", "Hosseini", "Karimi", "Rahimi", "Moradi", "Rezaei", "Jafari", "Ghasemi", "Sadeghi", "Kazemi"],
};
const TAAL: Record<CountryId, string> = { VS: "en", VK: "en", NL: "nl", BE: "nl", DE: "de", FR: "fr", PL: "pl", RU: "ru", UA: "uk", CN: "zh", JP: "ja", IN: "hi", TR: "tr", IR: "fa" };

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function naam(land: CountryId, sleutel: string): string {
  const t = TAAL[land] ?? "en";
  const v = VOORNAMEN[t]!;
  const a = ACHTERNAMEN[t]!;
  const h = hash(`${land}:${sleutel}`);
  return `${v[h % v.length]} ${a[Math.floor(h / v.length) % a.length]}`;
}

/** Drie kandidaten per post; de lijst ververst elk jaar. Deterministisch (geen dobbelsteen). */
export function kandidaten(state: WorldState, id: CountryId, post: Post): Minister[] {
  const c = state.landen[id]!;
  const facties = FACTIONS.filter((f) => c.facties[f].invloed >= 8);
  const jaar = Math.floor(state.beurt / 12);
  const uit: Minister[] = [];
  for (let i = 0; i < 3; i++) {
    const h = hash(`${id}:${post}:${jaar}:${i}`);
    const factie = facties[(h + i * 3) % facties.length] ?? "bedrijfsleven";
    uit.push({
      naam: naam(id, `${post}:${jaar}:${i}`),
      factie,
      competentie: 1 + ((h >>> 4) % 5),
      loyaliteit: Math.round(Math.max(10, Math.min(90, 40 + (c.facties[factie].tevredenheid - 50)))),
    });
  }
  return uit;
}

export function startKabinet(c: Country, coalitieFacties: FactionId[]): Record<Post, Minister> {
  const pool = coalitieFacties.length ? coalitieFacties : (["bedrijfsleven", "leger", "werknemers"] as FactionId[]);
  const k = {} as Record<Post, Minister>;
  POSTEN.forEach((p, i) => {
    const factie = p === "defensie" && c.regering !== "democratie" ? "leger" : pool[i % pool.length]!;
    k[p] = { naam: naam(c.id, `start:${p}`), factie, competentie: 3, loyaliteit: 60 };
  });
  return k;
}

/** Punten boven of onder gemiddeld (3). Een lege post telt als 1. */
export function ministerEffect(c: Country, post: Post): number {
  const m = c.kabinet?.[post];
  return m ? m.competentie - 3 : -2;
}

/** Hoeveel ministers een factie levert. */
export function kabinetFacties(c: Country): Record<FactionId, number> {
  const n = Object.fromEntries(FACTIONS.map((f) => [f, 0])) as Record<FactionId, number>;
  for (const p of POSTEN) {
    const m = c.kabinet?.[p];
    if (m) n[m.factie] += 1;
  }
  return n;
}

/** Loyaliteit volgt de tevredenheid van de eigen factie; onder 15 stapt een minister op. */
export function kabinetfase(tx: Tx, id: CountryId): void {
  const c = tx.land(id);
  for (const p of POSTEN) {
    const m = c.kabinet[p];
    if (!m) continue;
    const doel = Math.max(0, Math.min(100, c.facties[m.factie].tevredenheid + 10));
    m.loyaliteit += (doel - m.loyaliteit) * 0.05;
    if (m.loyaliteit < 30) tx.add(id, "legitimiteit", -0.3, `Minister ${m.naam} (${POST_LABEL[p]}) lekt naar de pers`, "kabinet");
    if (m.loyaliteit < 15) {
      c.kabinet[p] = null;
      tx.add(id, "stabiliteit", -2, `Minister ${m.naam} stapt op`, "kabinet");
      tx.event(id, `${m.naam}, minister van ${POST_LABEL[p]}, stapt op uit onvrede (loyaliteit ${m.loyaliteit.toFixed(0)}). De post is vacant.`);
    }
  }
}
