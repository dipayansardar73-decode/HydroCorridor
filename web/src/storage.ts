import type { Session } from "./types";
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("hydrocorridor-v1", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("session");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function readSession(): Promise<Session | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("session", "readonly"),
      r = tx.objectStore("session").get("active");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    tx.oncomplete = () => d.close();
  });
}
export async function saveSession(s: Session): Promise<void> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("session", "readwrite");
    tx.objectStore("session").put(s, "active");
    tx.oncomplete = () => {
      d.close();
      resolve();
    };
    tx.onerror = () => {
      d.close();
      reject(tx.error);
    };
  });
}
