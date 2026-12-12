/**
 * Opslag van savegames in IndexedDB, gzip-gecomprimeerd.
 * Een spel op de standaardkaart is ongeveer 4 MB tekst, te groot voor localStorage.
 */
import { SaveMeta } from '../sim/save';

const DB = 'banier';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function gzip(text: string): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') return new Blob([text]);
  const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(cs).blob();
}

async function gunzip(b: Blob, zipped: boolean): Promise<string> {
  if (!zipped) return b.text();
  const ds = b.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(ds).text();
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export interface StoredSave {
  meta: SaveMeta;
  data: Blob;
  zipped: boolean;
}

export async function writeSave(slot: string, meta: SaveMeta, text: string): Promise<void> {
  const db = await open();
  const zipped = typeof CompressionStream !== 'undefined';
  const data = await gzip(text);
  const tx = db.transaction(STORE, 'readwrite');
  await req(tx.objectStore(STORE).put({ meta, data, zipped } satisfies StoredSave, slot));
  db.close();
}

export async function readSave(slot: string): Promise<string | null> {
  const db = await open();
  const v = (await req(db.transaction(STORE).objectStore(STORE).get(slot))) as StoredSave | undefined;
  db.close();
  return v ? gunzip(v.data, v.zipped) : null;
}

export async function listSaves(): Promise<{ slot: string; meta: SaveMeta }[]> {
  try {
    const db = await open();
    const st = db.transaction(STORE).objectStore(STORE);
    const keys = (await req(st.getAllKeys())) as string[];
    const vals = (await req(st.getAll())) as StoredSave[];
    db.close();
    return keys.map((k, i) => ({ slot: k, meta: vals[i].meta })).sort((a, b) => b.meta.savedAt - a.meta.savedAt);
  } catch {
    return [];
  }
}

export async function deleteSave(slot: string): Promise<void> {
  const db = await open();
  await req(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(slot));
  db.close();
}
