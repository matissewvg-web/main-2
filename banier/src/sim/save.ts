import { MinHeap } from '../core/heap';
import { Rng } from '../core/rng';
import { decodeState, encodeState } from '../core/save';
import { GameMap } from '../world/map';
import { NameGen } from './names';
import { GameState } from './state';

export const SAVE_VERSION = 1;
const CLASSES = { Rng, GameMap, NameGen, MinHeap };

export interface SaveMeta {
  version: number;
  savedAt: number;
  tick: number;
  player: string;
  land: number;
}

export function serializeGame(s: GameState): string {
  return encodeState({ version: SAVE_VERSION, s: { ...s, dirtyList: [], terrainDirty: [] } }, CLASSES);
}

export function deserializeGame(text: string): GameState {
  const o = decodeState<{ version: number; s: GameState }>(text, CLASSES);
  if (o.version !== SAVE_VERSION) throw new Error(`save version ${o.version}`);
  const s = o.s;
  s.dirtyList = [];
  s.terrainDirty = [];
  return s;
}

export function saveMeta(s: GameState): SaveMeta {
  const f = s.factions[s.playerId];
  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    tick: s.tick,
    player: f?.name ?? '',
    land: f && s.totalLand ? (100 * f.landTiles) / s.totalLand : 0,
  };
}
