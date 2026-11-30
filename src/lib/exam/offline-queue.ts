"use client";

/**
 * Client-side IndexedDB pending-write queue for exam answers (Spec §11.3).
 * Stores ONLY non-secret answer selection payloads (never answer keys or credentials).
 */

export interface PendingAnswerWrite {
  key: string; // `${sessionId}:${sessionItemId}`
  sessionId: string;
  sessionItemId: string;
  selectedOptionIds: string[];
  isFlagged: boolean;
  answerRevision: number;
  queuedAt: number;
}

const DB_NAME = "aws_saa_exam_autosave_v1";
const STORE_NAME = "pending_answers";
const memoryFallback = new Map<string, PendingAnswerWrite>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function enqueuePendingAnswer(
  entry: Omit<PendingAnswerWrite, "key" | "queuedAt">
): Promise<void> {
  const key = `${entry.sessionId}:${entry.sessionItemId}`;
  const record: PendingAnswerWrite = {
    ...entry,
    key,
    queuedAt: Date.now(),
  };

  memoryFallback.set(key, record);

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function removePendingAnswer(
  sessionId: string,
  sessionItemId: string
): Promise<void> {
  const key = `${sessionId}:${sessionItemId}`;
  memoryFallback.delete(key);

  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listPendingAnswers(
  sessionId: string
): Promise<PendingAnswerWrite[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryFallback.values()).filter(
      (item) => item.sessionId === sessionId
    );
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as PendingAnswerWrite[]).filter(
          (item) => item.sessionId === sessionId
        );
        resolve(rows);
      };
      req.onerror = () => {
        resolve(
          Array.from(memoryFallback.values()).filter(
            (item) => item.sessionId === sessionId
          )
        );
      };
    } catch {
      resolve(
        Array.from(memoryFallback.values()).filter(
          (item) => item.sessionId === sessionId
        )
      );
    }
  });
}
