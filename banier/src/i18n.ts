/**
 * Taal: Nederlands (standaard) of Engels.
 * - `tr(nl, en)` voor losse teksten in de code.
 * - `setLang` past ook de namen in de speldata aan (gebouwen, eenheden, terrein,
 *   ...), zodat alle code die `.name` leest vanzelf vertaald is.
 */
import {
  BUILDINGS,
  BuildingType,
  CASTLE,
  EXPANSION,
  FACTION_STYLES,
  MAP_TYPES,
  RESOURCE_NAMES,
  RES_NAMES,
  ResKey,
  SETTLEMENT_TIERS,
  TERRAIN,
  UNITS,
  UnitId,
  WALLS,
} from './config/balance';

export type Lang = 'nl' | 'en';
let lang: Lang = 'nl';

export function getLang(): Lang {
  return lang;
}

/** Kies de tekst in de huidige taal. */
export function tr(nl: string, en: string): string {
  return lang === 'en' ? en : nl;
}

/** Rangtelwoord: 1e / 1st. */
export function ordinal(n: number): string {
  if (lang === 'nl') return `${n}e`;
  const t = n % 100;
  const suf = t >= 11 && t <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${suf}`;
}

const EN_BUILDINGS: Record<BuildingType, [string, string]> = {
  farm: ['Farm', 'Food. +60% on fertile land.'],
  lumber: ['Lumber camp', 'Wood, more with lots of forest nearby.'],
  quarry: ['Quarry', 'Stone. +80% on a stone field.'],
  ironmine: ['Iron mine', 'Iron. +100% on an iron vein.'],
  goldmine: ['Gold mine', 'Gold. Only on a gold vein.'],
  market: ['Market', 'Gold, more for every other market you own. Each market opens one trade route (caravan: food becomes gold).'],
  barracks: ['Barracks', 'Militia, spearmen, swordsmen.'],
  range: ['Archery range', 'Archers, crossbowmen.'],
  stable: ['Stable', 'Scouts, knights.'],
  smithy: ['Smithy', 'Weapon and armour upgrades.'],
  siegeworks: ['Siege workshop', 'Battering ram and trebuchet. Towns only.'],
  tower: ['Watchtower', 'Vision, a small defence bonus and influence.'],
  harbour: ['Harbour', 'On the sea. Your armies can embark and sail; build warships here. Some gold from fishing and trade (not while an enemy fleet blockades the harbour).'],
  granary: ['Granary', 'Supply point: extends supply towards the front, nearby armies recover faster.'],
  castle: ['Castle', 'Garrison, big defence bonus and influence. Can only be taken by siege.'],
};

const EN_UNITS: Record<UnitId, [string, string, string]> = {
  militia: ['Militia', 'MIL', 'Cheap, holds ground'],
  spear: ['Spearmen', 'SPR', 'Anti-cavalry, defensive'],
  sword: ['Swordsmen', 'SWD', 'Heavy infantry'],
  archer: ['Archers', 'ARC', 'Ranged, strong behind walls'],
  crossbow: ['Crossbowmen', 'XBW', 'Ranged, pierces armour'],
  scout: ['Scouts', 'SCT', 'Fast, vision, raiding'],
  knight: ['Knights', 'KNT', 'Shock cavalry, strong in open field'],
  ram: ['Battering ram', 'RAM', 'Breaks gates and walls'],
  trebuchet: ['Trebuchet', 'TRB', 'Knocks down walls from range'],
  levy: ['Levy', 'LVY', 'Called-up peasants: free but weak, and they do not work your land while under arms'],
};

const EN_TERRAIN: Record<number, string> = { 0: 'Plains', 1: 'Forest', 2: 'Hills', 3: 'Mountains', 4: 'Swamp', 5: 'River', 6: 'Water', 7: 'Heath' };
const EN_MAPS: Record<string, [string, string]> = {
  continent: ['Mainland', 'One large land with coasts, rivers and mountain ranges.'],
  rivierland: ['River country', 'Flat and wet: many rivers, swamps and lakes. Fords are worth gold.'],
  hooglanden: ['Highlands', 'Rugged mountain ranges with passes and valleys. Defenders have it easy.'],
  heide: ['Heath and forest', 'Dry heath and large forests: fast cavalry country next to slow woods.'],
  archipel: ['Island realm', 'Large and small islands. Without a harbour and a fleet you go nowhere: war is fought across the sea.'],
  binnenzee: ['Inland sea', 'Land around a great sea in the middle. Whoever rules the sea can land anywhere.'],
  zeestraat: ['Two realms', 'Two landmasses split by a strait with one narrow isthmus.'],
  noorden: ['The North', 'Cold and rugged: fjord coasts, snowy peaks, pine woods and many islands off the coast.'],
  steppe: ['Southern steppe', 'Dry and open: heath, little forest and long rivers. Riders rule here.'],
  willekeurig: ['Random', 'Every seed a different world: shape, climate, sea level, mountains, forests, rivers and lakes are rolled.'],
};
const EN_RES: Record<ResKey, string> = { food: 'Food', wood: 'Wood', stone: 'Stone', iron: 'Iron', gold: 'Gold' };
const EN_RESOURCE = ['', 'Fertile land', 'Stone field', 'Iron vein', 'Gold vein'];
const EN_TIERS = ['Hamlet', 'Village', 'Town'];
const EN_WALLS = ['No wall', 'Palisade', 'Stone wall'];
const EN_CASTLE = ['', 'Castle', 'Fortified castle', 'Stronghold'];

/** Snapshot van de Nederlandse teksten, om terug te kunnen schakelen. */
const NL = {
  buildings: Object.fromEntries(Object.entries(BUILDINGS).map(([k, v]) => [k, [v.name, v.description]])) as Record<string, [string, string]>,
  units: Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [k, [v.name, v.short, v.role]])) as Record<string, [string, string, string]>,
  terrain: Object.fromEntries(Object.entries(TERRAIN).map(([k, v]) => [k, v.name])) as Record<string, string>,
  maps: Object.fromEntries(Object.entries(MAP_TYPES).map(([k, v]) => [k, [v.name, v.description]])) as Record<string, [string, string]>,
  res: { ...RES_NAMES },
  resource: [...RESOURCE_NAMES],
  tiers: SETTLEMENT_TIERS.map((t) => t.name),
  walls: WALLS.map((w) => w.name),
  castle: [...CASTLE.names],
  factions: FACTION_STYLES.map((f) => f.name),
  expansion: EXPANSION.packages.map((p) => p.name),
};

export function setLang(l: Lang): void {
  lang = l;
  const en = l === 'en';
  for (const [k, v] of Object.entries(BUILDINGS)) [v.name, v.description] = en ? EN_BUILDINGS[k as BuildingType] : NL.buildings[k];
  for (const [k, v] of Object.entries(UNITS)) [v.name, v.short, v.role] = en ? EN_UNITS[k as UnitId] : NL.units[k];
  for (const [k, v] of Object.entries(TERRAIN)) v.name = en ? EN_TERRAIN[Number(k)] : NL.terrain[k];
  for (const [k, v] of Object.entries(MAP_TYPES)) [v.name, v.description] = en ? (EN_MAPS[k] ?? NL.maps[k]) : NL.maps[k];
  for (const k of Object.keys(RES_NAMES) as ResKey[]) RES_NAMES[k] = en ? EN_RES[k] : NL.res[k];
  RESOURCE_NAMES.splice(0, RESOURCE_NAMES.length, ...(en ? EN_RESOURCE : NL.resource));
  SETTLEMENT_TIERS.forEach((t, i) => (t.name = en ? EN_TIERS[i] : NL.tiers[i]));
  WALLS.forEach((w, i) => (w.name = en ? EN_WALLS[i] : NL.walls[i]));
  CASTLE.names.splice(0, CASTLE.names.length, ...(en ? EN_CASTLE : NL.castle));
  FACTION_STYLES.forEach((f, i) => (f.name = en ? NL.factions[i].replace(/^Huis /, 'House ') : NL.factions[i]));
  EXPANSION.packages.forEach((p, i) => (p.name = en ? 'Expand' : NL.expansion[i]));
}
