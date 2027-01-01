"use client";

export interface OfflineChildPayload {
  child_id?: string;
  age_months: number;
  gender: string;
  district: string;
  weight_kg: number;
  height_cm: number;
  muac_cm?: number | null;
  hemoglobin_g_dl?: number | null;
  lab_confirmed?: boolean;
  family_income: string;
  mother_education: string;
  household_size: number;
  vaccination_status: string;
  breastfeeding: string;
  poshan_abhiyaan: number;
  vitamin_a_deficiency: number;
  iron_deficiency: number;
  protein_deficiency: number;
  zinc_deficiency: number;
  underweight: number;
  wasting: number;
  stunting: number;
  high_risk_threshold?: number;
  medium_risk_threshold?: number;
  alert_email?: string;
}

export interface OfflineVisitPayload {
  child_id: string;
  district: string;
  age_months: number;
  weight_kg: number;
  height_cm: number;
  muac_cm?: number | null;
  hemoglobin_g_dl?: number | null;
  notes?: string;
  gender?: string;
  high_risk_threshold?: number;
  medium_risk_threshold?: number;
  alert_email?: string;
}

export type OfflineQueueItem =
  | {
      id: string;
      kind: "add_child";
      createdAt: string;
      attempts?: number;
      lastError?: string;
      payload: OfflineChildPayload;
    }
  | {
      id: string;
      kind: "growth_visit";
      createdAt: string;
      attempts?: number;
      lastError?: string;
      payload: OfflineVisitPayload;
    };

const DB_NAME = "cnit-offline-db";
const STORE_NAME = "pending_captures";
const DB_VERSION = 1;
export const OFFLINE_QUEUE_EVENT = "cnit-offline-queue-changed";

function notifyQueueChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

function openQueueDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listOfflineCaptures(): Promise<OfflineQueueItem[]> {
  const db = await openQueueDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as OfflineQueueItem[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getOfflineQueueCount(): Promise<number> {
  const items = await listOfflineCaptures();
  return items.length;
}

export async function enqueueOfflineCapture(
  item: Omit<OfflineQueueItem, "id" | "createdAt">
): Promise<string> {
  const id = `OFF-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const fullItem: OfflineQueueItem = {
    ...item,
    id,
    attempts: 0,
    createdAt: new Date().toISOString(),
  } as OfflineQueueItem;

  const db = await openQueueDB();
  if (!db) {
    throw new Error("Offline storage (IndexedDB) is unavailable in this browser mode.");
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(fullItem);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to write offline capture."));
    tx.onabort = () => reject(tx.error ?? new Error("Offline storage transaction aborted."));
  });
  notifyQueueChange();
  return id;
}

export async function updateOfflineCapture(item: OfflineQueueItem): Promise<void> {
  const db = await openQueueDB();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to update offline capture."));
  });
  notifyQueueChange();
}

export async function removeOfflineCapture(id: string): Promise<void> {
  const db = await openQueueDB();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to remove offline capture."));
  });
  notifyQueueChange();
}

export async function clearOfflineQueue(): Promise<void> {
  const db = await openQueueDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  notifyQueueChange();
}
