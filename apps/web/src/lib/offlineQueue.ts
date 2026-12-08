export interface OfflineScorePayload {
  id: string;
  clientId: string;
  matchId: string;
  tournamentId: string;
  status: "live" | "finished" | "walkover" | "cancelled";
  resultType: "normal" | "walkover" | "retired" | "disqualified";
  winnerRegistrationId: string | null;
  sets: Array<{ set_number: number; home_points: number; away_points: number }>;
  reason: string | null;
  queuedAt: string;
  expectedUpdatedAt?: string | null;
}

const DB_NAME = "cancha_offline_v1";
const STORE_NAME = "score_queue";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function getClientId(): string {
  const key = "cancha_client_id";
  let existing = localStorage.getItem(key);
  if (!existing) {
    existing = crypto.randomUUID();
    localStorage.setItem(key, existing);
  }
  return existing;
}

export async function enqueueOfflineScore(item: Omit<OfflineScorePayload, "id" | "clientId" | "queuedAt">): Promise<OfflineScorePayload> {
  const payload: OfflineScorePayload = {
    ...item,
    id: crypto.randomUUID(),
    clientId: getClientId(),
    queuedAt: new Date().toISOString(),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(payload);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return payload;
}

export async function listOfflineScores(tournamentId?: string): Promise<OfflineScorePayload[]> {
  const db = await openDb();
  const items = await new Promise<OfflineScorePayload[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result ?? []) as OfflineScorePayload[]);
    req.onerror = () => reject(req.error);
  });
  const filtered = tournamentId ? items.filter((item) => item.tournamentId === tournamentId) : items;
  return filtered.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

export async function removeOfflineScore(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
