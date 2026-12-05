/**
 * File d'attente des actions hors ligne.
 *
 * Toute écriture vers Supabase passe par ici : elle est d'abord enregistrée (IndexedDB,
 * photos comprises), puis envoyée dans l'ordre. Sans réseau, elle reste en file et repart
 * automatiquement au retour de la connexion (événement `online`, ou à la prochaine ouverture).
 *
 * Les erreurs réseau laissent l'action en file ; une erreur « métier » (droits, contrainte…)
 * la retire et est signalée, sinon elle bloquerait toutes les suivantes.
 */

export interface QueuedOp {
  id?: number;
  kind: string;
  payload: Record<string, unknown>;
  /** Photos associées (stockées telles quelles dans IndexedDB). */
  blobs?: Record<string, Blob>;
  createdAt: number;
  attempts: number;
}

export type OpRunner = (op: QueuedOp) => Promise<void>;

const DB_NAME = "coloc-offline";
const STORE = "ops";

/** Erreur due au réseau (à réessayer plus tard) plutôt qu'à la requête elle-même. */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  return /Failed to fetch|NetworkError|Load failed|network|fetch failed|timeout/i.test(msg);
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class OfflineQueue {
  private db: Promise<IDBDatabase | null>;
  /** Repli en mémoire si IndexedDB est indisponible (navigation privée…). */
  private memory: QueuedOp[] = [];
  private seq = 0;
  private flushing: Promise<void> | null = null;
  private listeners = new Set<(n: number) => void>();

  constructor(
    private runner: OpRunner,
    private onDropped: (op: QueuedOp, err: unknown) => void = () => {},
  ) {
    this.db = openDb();
  }

  subscribe(fn: (n: number) => void) {
    this.listeners.add(fn);
    void this.count().then(fn);
    return () => void this.listeners.delete(fn);
  }

  private async notify() {
    const n = await this.count();
    this.listeners.forEach((l) => l(n));
  }

  async count(): Promise<number> {
    const db = await this.db;
    return db ? tx(db, "readonly", (s) => s.count()) : this.memory.length;
  }

  private async all(): Promise<QueuedOp[]> {
    const db = await this.db;
    return db ? tx<QueuedOp[]>(db, "readonly", (s) => s.getAll() as IDBRequest<QueuedOp[]>) : [...this.memory];
  }

  private async remove(id: number) {
    const db = await this.db;
    if (db) await tx(db, "readwrite", (s) => s.delete(id));
    else this.memory = this.memory.filter((o) => o.id !== id);
  }

  private async put(op: QueuedOp): Promise<number> {
    const db = await this.db;
    if (db) return (await tx(db, "readwrite", (s) => s.put(op))) as number;
    if (op.id === undefined) op.id = ++this.seq;
    this.memory = [...this.memory.filter((o) => o.id !== op.id), op];
    return op.id;
  }

  /** Ajoute une action et tente de l'envoyer tout de suite. */
  async enqueue(kind: string, payload: Record<string, unknown>, blobs?: Record<string, Blob>) {
    await this.put({ kind, payload, blobs, createdAt: Date.now(), attempts: 0 });
    await this.notify();
    return this.flush();
  }

  /** Envoie les actions en attente, dans l'ordre. Un seul envoi à la fois. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      try {
        const ops = (await this.all()).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
        for (const op of ops) {
          if (typeof navigator !== "undefined" && !navigator.onLine) break;
          try {
            await this.runner(op);
            await this.remove(op.id!);
          } catch (err) {
            if (isNetworkError(err)) {
              await this.put({ ...op, attempts: op.attempts + 1 });
              break; // on garde l'ordre : on réessaiera tout au retour du réseau
            }
            await this.remove(op.id!);
            this.onDropped(op, err);
          }
          await this.notify();
        }
      } finally {
        this.flushing = null;
        await this.notify();
      }
    })();
    return this.flushing;
  }
}
