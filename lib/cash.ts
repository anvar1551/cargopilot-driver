import * as SecureStore from "expo-secure-store";
import { Alert, Platform } from "react-native";
import { api } from "./api";
import { getUser } from "./auth";
import { cashContext, executeCashIntent } from "./cash-intent";

const KEY = "cargopilot_cash_intent_v1";
let busy = false;
function confirm(message: string): Promise<boolean> {
  return new Promise(resolve => Alert.alert("Cash retry", message, [
    { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
    { text: "Confirm", onPress: () => resolve(true) },
  ], { cancelable: false }));
}

export async function collectCash(payload: { orderId: string; kind: "cod" | "service_charge"; note?: string | null }) {
  if (Platform.OS === "web") throw new Error("Driver cash actions require native durable storage. Use the supported mobile app.");
  if (busy) throw new Error("Another cash action is in progress.");
  busy = true;
  const intent = { orderId: payload.orderId, kind: payload.kind, note: payload.note ?? null };
  try {
    return await executeCashIntent(JSON.stringify(intent), {
      context: async () => cashContext(await getUser()),
      read: () => SecureStore.getItemAsync(KEY),
      write: value => value === null ? SecureStore.deleteItemAsync(KEY) : SecureStore.setItemAsync(KEY, value),
      confirm,
      prepare: async () => {
        // The installed Expo core exposes Android UUID.randomUUID / iOS UUID.
        // No new/transitive package import or weak randomness fallback.
        const native = (globalThis as typeof globalThis & { expo?: { uuidv4?: () => string } }).expo;
        const uuid = globalThis.crypto?.randomUUID?.() ?? native?.uuidv4?.();
        if (!uuid) throw new Error("Secure operation ID generation is unavailable. Cash collection is disabled on this device.");
        return { path: `/api/orders/${intent.orderId}/cash/collect`, body: { kind: intent.kind, note: intent.note, operationId: uuid } };
      },
      send: async record => (await api.post(record.path, record.body, { cashContext: record.context } as any)).data,
    });
  } finally { busy = false; }
}
