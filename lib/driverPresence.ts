import * as SecureStore from "expo-secure-store";

import { api } from "./api";

const DRIVER_LIVE_ENABLED_KEY = "cargopilot_driver.live_location_enabled";
const DRIVER_LIVE_PENDING_KEY = "cargopilot_driver.live_location_pending";

let cachedLiveEnabled: boolean | null = null;
let syncPromise: Promise<boolean> | null = null;
const listeners = new Set<(enabled: boolean) => void>();

function emit(enabled: boolean) {
  for (const listener of listeners) {
    listener(enabled);
  }
}

async function persistLocalEnabled(enabled: boolean) {
  try {
    await SecureStore.setItemAsync(DRIVER_LIVE_ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore persistence failure, keep in-memory value.
  }
}

async function readPendingOverride() {
  try {
    const raw = await SecureStore.getItemAsync(DRIVER_LIVE_PENDING_KEY);
    if (raw == null) return null;
    if (raw === "1") return true;
    if (raw === "0") return false;
    return null;
  } catch {
    return null;
  }
}

async function writePendingOverride(value: boolean | null) {
  try {
    if (value == null) {
      await SecureStore.deleteItemAsync(DRIVER_LIVE_PENDING_KEY);
      return;
    }
    await SecureStore.setItemAsync(DRIVER_LIVE_PENDING_KEY, value ? "1" : "0");
  } catch {
    // Ignore pending persistence failures.
  }
}

async function fetchServerEnabled() {
  const response = await api.get("/api/drivers/presence", { timeout: 8_000 });
  const enabled = response?.data?.presence?.enabled;
  if (typeof enabled !== "boolean") {
    throw new Error("Invalid presence response");
  }
  return enabled;
}

async function pushServerEnabled(enabled: boolean) {
  await api.put(
    "/api/drivers/presence",
    { enabled },
    { timeout: 8_000 },
  );
}

export async function getDriverLiveLocationEnabled() {
  if (cachedLiveEnabled != null) return cachedLiveEnabled;

  try {
    const stored = await SecureStore.getItemAsync(DRIVER_LIVE_ENABLED_KEY);
    if (stored == null) {
      cachedLiveEnabled = true;
      return true;
    }
    cachedLiveEnabled = stored === "1";
    return cachedLiveEnabled;
  } catch {
    cachedLiveEnabled = true;
    return true;
  }
}

export async function setDriverLiveLocationEnabled(enabled: boolean) {
  cachedLiveEnabled = enabled;
  emit(enabled);
  await persistLocalEnabled(enabled);

  try {
    await pushServerEnabled(enabled);
    await writePendingOverride(null);
  } catch {
    await writePendingOverride(enabled);
  }
}

export async function syncDriverLiveLocationEnabledWithServer() {
  if (syncPromise) return syncPromise;

  syncPromise = (async () => {
    const localEnabled = await getDriverLiveLocationEnabled();
    const pending = await readPendingOverride();

    if (pending != null) {
      try {
        await pushServerEnabled(pending);
        await writePendingOverride(null);
        cachedLiveEnabled = pending;
        await persistLocalEnabled(pending);
        emit(pending);
      } catch {
        return pending;
      }
    }

    try {
      const remoteEnabled = await fetchServerEnabled();
      cachedLiveEnabled = remoteEnabled;
      await persistLocalEnabled(remoteEnabled);
      emit(remoteEnabled);
      return remoteEnabled;
    } catch {
      return localEnabled;
    }
  })();

  try {
    return await syncPromise;
  } finally {
    syncPromise = null;
  }
}

export function subscribeDriverLiveLocationEnabled(listener: (enabled: boolean) => void) {
  listeners.add(listener);
  void getDriverLiveLocationEnabled().then((enabled) => listener(enabled));
  return () => {
    listeners.delete(listener);
  };
}
