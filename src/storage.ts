import type { CloudReceiverState, NetworkProfileId, OutboxOp, SessionState, SyncMode } from "./types";

export interface PersistedWorkspaceSnapshot {
  version: 1;
  savedAt: string;
  learnerKey: "RutGin" | "MatLeo";
  syncMode: SyncMode;
  networkProfileId: NetworkProfileId;
  session: SessionState;
  outbox: OutboxOp[];
  nextSeq: number;
  cloud: CloudReceiverState;
}

export interface PersistenceAdapter {
  load(key: string): Promise<PersistedWorkspaceSnapshot | null>;
  save(key: string, snapshot: PersistedWorkspaceSnapshot): Promise<{ bytes: number }>;
  clear(key: string): Promise<void>;
  backendName: "IndexedDB" | "Memory";
}

const DB_NAME = "orbit-sync-lab-v1";
const STORE_NAME = "workspaces";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class IndexedDbPersistence implements PersistenceAdapter {
  readonly backendName = "IndexedDB" as const;

  async load(key: string): Promise<PersistedWorkspaceSnapshot | null> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as PersistedWorkspaceSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async save(key: string, snapshot: PersistedWorkspaceSnapshot): Promise<{ bytes: number }> {
    const serialized = JSON.stringify(snapshot);
    const bytes = new Blob([serialized]).size;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(snapshot, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return { bytes };
  }

  async clear(key: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }
}

export class MemoryPersistence implements PersistenceAdapter {
  readonly backendName = "Memory" as const;
  private map = new Map<string, string>();

  async load(key: string): Promise<PersistedWorkspaceSnapshot | null> {
    const raw = this.map.get(key);
    return raw ? (JSON.parse(raw) as PersistedWorkspaceSnapshot) : null;
  }

  async save(key: string, snapshot: PersistedWorkspaceSnapshot): Promise<{ bytes: number }> {
    const raw = JSON.stringify(snapshot);
    this.map.set(key, raw);
    return { bytes: raw.length };
  }

  async clear(key: string): Promise<void> {
    this.map.delete(key);
  }
}

export function createDefaultPersistence(): PersistenceAdapter {
  if (typeof indexedDB !== "undefined") {
    return new IndexedDbPersistence();
  }
  return new MemoryPersistence();
}
