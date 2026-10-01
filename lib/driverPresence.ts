import * as SecureStore from "expo-secure-store";
import { api } from "./api";
import { getUser, authEpoch, authContext, subscribeAuth } from "./auth";
let cached: boolean | null = null;
const listeners = new Set<(enabled: boolean) => void>();
function emit(value: boolean) { listeners.forEach(listener => listener(value)); }
subscribeAuth(() => { cached = null; emit(false); });
function key(context: string) { return "cp_presence_v2." + Array.from(context).map(c => c.charCodeAt(0).toString(16).padStart(4,"0")).join(""); }
export async function getDriverLiveLocationEnabled() {
  await getUser(); const context = authContext(); if (!context) return false;
  if (cached != null) return cached;
  const epoch = authEpoch();
  try { const raw = await SecureStore.getItemAsync(key(context)); if (epoch !== authEpoch()) return false; cached = raw === "1"; return cached; }
  catch { return false; }
}
export async function setDriverLiveLocationEnabled(enabled: boolean) {
  await getUser(); const context = authContext(); const epoch = authEpoch();
  if (!context) throw new Error("Bound login required");
  await api.put("/api/drivers/presence", { enabled }, { timeout: 8000 });
  if (epoch !== authEpoch()) throw new Error("Session changed; presence result discarded");
  await SecureStore.setItemAsync(key(context), enabled ? "1" : "0");
  if (epoch !== authEpoch()) return;
  cached = enabled; emit(enabled);
}
export async function syncDriverLiveLocationEnabledWithServer() {
  await getUser(); const epoch = authEpoch(); if (!authContext()) return false;
  // Unbound legacy pending overrides are never replayed. GET remains authority.
  try {
    const response = await api.get("/api/drivers/presence", { timeout: 8000 });
    if (epoch !== authEpoch()) return false;
    const enabled = response?.data?.presence?.enabled;
    if (typeof enabled !== "boolean") throw new Error("Invalid presence response");
    cached = enabled; emit(enabled); return enabled;
  } catch { return false; }
}
export function subscribeDriverLiveLocationEnabled(listener: (enabled: boolean) => void) {
  listeners.add(listener); const epoch = authEpoch();
  void getDriverLiveLocationEnabled().then(enabled => { if (epoch === authEpoch()) listener(enabled); });
  return () => { listeners.delete(listener); };
}
