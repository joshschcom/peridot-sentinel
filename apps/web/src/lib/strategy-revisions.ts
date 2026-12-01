import { parseStrategy, type CheckedStrategy } from "./strategy.ts";

export interface StrategyRevision {
  series: string;
  version: number;
  canonical: string;
  hash: string;
  parentHash: string;
  savedAt: string;
}

export function checkedRevision(value: unknown): StrategyRevision | null {
  if (!value || typeof value !== "object") return null;
  const row = value as StrategyRevision;
  if (typeof row.series !== "string" || !/^[a-f0-9-]{36}$/i.test(row.series) ||
      !Number.isSafeInteger(row.version) || row.version < 1 ||
      typeof row.canonical !== "string" || !/^0x[\da-f]{64}$/i.test(row.parentHash) ||
      typeof row.savedAt !== "string" || !Number.isFinite(Date.parse(row.savedAt))) return null;
  const parsed = parseStrategy(row.canonical);
  if (!parsed.ok || parsed.strategy.hash !== row.hash || parsed.strategy.canonical !== row.canonical) return null;
  return row;
}

export function nextRevision(strategy: CheckedStrategy, series: string, expected: number, parentHash: string, latest: StrategyRevision | null, now: string): StrategyRevision {
  if (latest && latest.series !== series || (latest?.version ?? 0) !== expected) {
    throw Error("Another tab saved a newer version. Open that version or fork your edits into a new strategy.");
  }
  if (latest?.hash === strategy.hash) return latest;
  const result = checkedRevision({series,version:expected + 1,canonical:strategy.canonical,hash:strategy.hash,parentHash:latest?.hash ?? parentHash,savedAt:now});
  if (!result) throw Error("The strategy failed validation. Export your edits and check the template.");
  return result;
}

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open("peridot-strategy-library", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("versions", {keyPath:["series","version"]});
    req.onerror = () => reject(Error("Local strategy storage is unavailable in this browser."));
    req.onsuccess = () => resolve(req.result);
  });
}

export async function listRevisions(): Promise<StrategyRevision[]> {
  const db = await openLibrary();
  try {
    return await new Promise((resolve,reject) => {
      const req = db.transaction("versions").objectStore("versions").getAll();
      req.onsuccess = () => resolve(req.result.map(checkedRevision).filter((row): row is StrategyRevision => row !== null).sort((a,b) => b.savedAt.localeCompare(a.savedAt)));
      req.onerror = () => reject(Error("The saved strategy library could not be read."));
    });
  } finally { db.close(); }
}

export async function saveRevision(strategy: CheckedStrategy, series: string, expected: number, parentHash: string): Promise<StrategyRevision> {
  const db = await openLibrary();
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction("versions","readwrite");
      const store = tx.objectStore("versions");
      const cursor = store.openCursor(IDBKeyRange.bound([series,1],[series,Number.MAX_SAFE_INTEGER]),"prev");
      let revision: StrategyRevision;
      let error: unknown;
      cursor.onsuccess = () => {
        try {
          const latest = cursor.result ? checkedRevision(cursor.result.value) : null;
          if (cursor.result && !latest) throw Error("The latest local revision failed validation.");
          revision = nextRevision(strategy,series,expected,parentHash,latest,new Date().toISOString());
          if (revision !== latest) store.add(revision);
        } catch (issue) { error = issue; tx.abort(); }
      };
      tx.oncomplete = () => resolve(revision);
      tx.onabort = () => reject(error ?? Error("This browser could not save the new version."));
    });
  } finally { db.close(); }
}
