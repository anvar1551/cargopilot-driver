import * as SecureStore from "expo-secure-store";
import { api } from "./api";
import { authContext, authEpoch, getUser } from "./auth";
import { createWorkIntents, type WorkIntent } from "./work-intent";

export type WorkRow = { orderId: string; orderNumber: string; status: string; phase: string };
export type DriverPreflight = {
  orderId: string; orderNumber: string; status: string; updatedAt: string;
  driverActions: string[]; proofStages: ("pickup" | "delivery")[]; parcelIds: string[]; pickupTrackingId: string | null;
  custody: null | { id: string; phase: string; createdAt: string; warehouseId: string | null; destinationWarehouseId: string | null };
  warehouses: { id: string; name: string }[];
  parcels: { id: string; parcelCode: string; pieceNo: number; pieceTotal: number }[];
  operational: { senderName: string | null; senderPhone: string | null; pickupAddress: string; receiverName: string | null; receiverPhone: string | null; dropoffAddress: string };
};
function key(context: string) { return "driver_work_v1." + Array.from(context).map(c => c.charCodeAt(0).toString(16).padStart(4, "0")).join(""); }
export async function readWorkIntents(): Promise<WorkIntent[]> {
  await getUser(); const context = authContext(), epoch = authEpoch(); if (!context) throw Error("Selected login required");
  const rows = JSON.parse(await SecureStore.getItemAsync(key(context)) || "[]");
  if (context !== authContext() || epoch !== authEpoch()) throw Error("Selected session changed");
  if (!Array.isArray(rows) || rows.some(r => ![1, 2].includes(r.version) || r.context !== context || !["prepared", "attempted", "rejected", "confirmed"].includes(r.state))) throw Error("Saved work requires reconciliation");
  return rows;
}
export function newWorkId() {
  const native = (globalThis as typeof globalThis & { expo?: { uuidv4?: () => string } }).expo;
  const id = globalThis.crypto?.randomUUID?.() ?? native?.uuidv4?.();
  if (!id) throw Error("Secure operation identity unavailable; action disabled");
  return id;
}
export const workIntents = createWorkIntents({ context: authContext, epoch: authEpoch, read: readWorkIntents,
  archive: async record => {
    if (authContext() !== record.context) throw Error("Selected session changed");
    const archiveKey = key(record.context) + ".archive." + record.operationId;
    const original = JSON.stringify(record), saved = await SecureStore.getItemAsync(archiveKey);
    if (saved && saved !== original) throw Error("Archived identity conflict; sending disabled");
    if (!saved) await SecureStore.setItemAsync(archiveKey, original);
    if (await SecureStore.getItemAsync(archiveKey) !== original) throw Error("History archive not confirmed; sending disabled");
  },
  write: async rows => { const context = authContext(); if (!context) throw Error("Selected login required"); await SecureStore.setItemAsync(key(context), JSON.stringify(rows)); },
  send: async (record, epoch) => {
    const { data } = await api.post(record.mode === "custody" ? `/api/orders/${encodeURIComponent(record.orderId)}/custody` : "/api/orders/driver-status", record.body, { _sessionEpoch: epoch, workContext: record.context } as any);
    return record.mode === "status" && data?.success === true ? data.order : data;
  },
});
export async function listMyWork(search = "", cursor?: string) {
  const { data } = await api.get("/api/orders/custody-work", { params: { kind: "driver", limit: 20, ...(search.trim() ? { search: search.trim() } : {}), ...(cursor ? { cursor } : {}) } });
  return data as { items: WorkRow[]; nextCursor: string | null };
}
export async function driverPreflight(id: string): Promise<DriverPreflight> { return (await api.get(`/api/orders/${encodeURIComponent(id)}/driver-work`)).data; }
export async function pickupDestinations(id: string, cursor?: string) {
  return (await api.get(`/api/orders/${encodeURIComponent(id)}/pickup-destinations`, { params: { limit: 20, ...(cursor ? { cursor } : {}) } })).data as { items: { id: string; name: string; location: string }[]; nextCursor: string | null };
}
