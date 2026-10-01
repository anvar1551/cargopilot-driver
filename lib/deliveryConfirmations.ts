"use client";

import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { getUser, authContext, authEpoch } from "./auth";

const STORAGE_KEY = "cargopilot_driver_order_proofs_v2";
function storageKey(context: string) { return `${STORAGE_KEY}.${Array.from(context).map(c => c.charCodeAt(0).toString(16).padStart(4, "0")).join("")}`; }

export type DeliveryProofSyncState = "pending" | "syncing" | "synced" | "failed";
export type DeliveryProofStage = "pickup" | "delivery";

export type DeliveryConfirmationRecord = {
  orderId: string;
  stage: DeliveryProofStage;
  photoUri: string | null;
  signaturePaths: string[];
  signedBy: string;
  savedAt: string;
  syncState: DeliveryProofSyncState;
  syncAttempts: number;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  uploadedPhotoKey: string | null;
  uploadedSignatureKey: string | null;
};

type DeliveryConfirmationMap = Record<string, DeliveryConfirmationRecord>;

function toStage(value: unknown): DeliveryProofStage {
  return String(value ?? "").trim().toLowerCase() === "pickup" ? "pickup" : "delivery";
}

function makeCompositeKey(orderId: string, stage: DeliveryProofStage) {
  return `${orderId}::${stage}`;
}

function parseCompositeKey(value: string): { orderId: string; stage: DeliveryProofStage } | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const [orderIdRaw, stageRaw] = raw.split("::");
  const orderId = String(orderIdRaw ?? "").trim();
  if (!orderId) return null;
  return { orderId, stage: toStage(stageRaw) };
}

async function readRaw() {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      await getUser();
      const context = authContext();
      return context ? window.localStorage.getItem(`${STORAGE_KEY}:${context}`) : null;
    }
    await getUser();
    const context = authContext();
    return context ? await SecureStore.getItemAsync(storageKey(context)) : null;
  } catch {
    return null;
  }
}

async function writeRaw(value: string, expectedEpoch = authEpoch()) {
  await getUser();
  if (expectedEpoch !== authEpoch()) throw new Error("Session changed; local proof write discarded");
  const context = authContext();
  if (!context) throw new Error("Bound login required for local proof storage");
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.localStorage.setItem(`${STORAGE_KEY}:${context}`, value);
      return;
    }
    await SecureStore.setItemAsync(storageKey(context), value);
  } catch {
    throw new Error("Local proof storage unavailable");
  }
}

function toIsoOrNow(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return new Date().toISOString();
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString();
  return parsed.toISOString();
}

function normalizeRecord(
  orderId: string,
  stage: DeliveryProofStage,
  value: Partial<DeliveryConfirmationRecord>,
): DeliveryConfirmationRecord {
  const syncStateRaw = String(value.syncState ?? "").trim();
  const syncState: DeliveryProofSyncState =
    syncStateRaw === "syncing" || syncStateRaw === "synced" || syncStateRaw === "failed"
      ? syncStateRaw
      : "pending";

  const syncAttempts = Number(value.syncAttempts ?? 0);

  return {
    orderId,
    stage,
    photoUri: value.photoUri ?? null,
    signaturePaths: Array.isArray(value.signaturePaths)
      ? value.signaturePaths
          .map((path) => String(path ?? "").trim())
          .filter(Boolean)
      : [],
    signedBy: String(value.signedBy ?? "").trim(),
    savedAt: toIsoOrNow(value.savedAt),
    syncState,
    syncAttempts: Number.isFinite(syncAttempts) && syncAttempts >= 0 ? Math.floor(syncAttempts) : 0,
    lastSyncAt: value.lastSyncAt ? toIsoOrNow(value.lastSyncAt) : null,
    lastSyncError: value.lastSyncError ? String(value.lastSyncError) : null,
    uploadedPhotoKey: value.uploadedPhotoKey ? String(value.uploadedPhotoKey) : null,
    uploadedSignatureKey: value.uploadedSignatureKey ? String(value.uploadedSignatureKey) : null,
  };
}

function migrateLegacyMap(raw: Record<string, any>): DeliveryConfirmationMap {
  const next: DeliveryConfirmationMap = {};
  for (const [rawKey, rawValue] of Object.entries(raw ?? {})) {
    const parsed = parseCompositeKey(rawKey);
    if (parsed) {
      const key = makeCompositeKey(parsed.orderId, parsed.stage);
      next[key] = normalizeRecord(parsed.orderId, parsed.stage, rawValue ?? {});
      continue;
    }

    // Legacy shape used orderId-only key and delivery-only records.
    const legacyOrderId = String(rawKey ?? "").trim();
    if (!legacyOrderId) continue;
    const stage = toStage(rawValue?.stage);
    const key = makeCompositeKey(legacyOrderId, stage);
    next[key] = normalizeRecord(legacyOrderId, stage, rawValue ?? {});
  }
  return next;
}

async function readMap(): Promise<DeliveryConfirmationMap> {
  const epoch = authEpoch();
  const raw = await readRaw();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const migrated = migrateLegacyMap(parsed as Record<string, any>);
    const hadLegacy = Object.keys(migrated).length !== Object.keys(parsed).length ||
      Object.keys(parsed).some((key) => !key.includes("::"));
    if (hadLegacy) {
      await writeRaw(JSON.stringify(migrated), epoch);
    }
    return migrated;
  } catch {
    return {};
  }
}

export async function getDeliveryConfirmation(
  orderId: string,
  stage: DeliveryProofStage = "delivery",
) {
  const keyOrderId = String(orderId ?? "").trim();
  if (!keyOrderId) return null;
  const epoch = authEpoch();
  const map = await readMap();
  if (epoch !== authEpoch()) throw new Error("Session changed; local proof operation discarded");
  const existing = map[makeCompositeKey(keyOrderId, stage)];
  if (!existing) return null;
  return normalizeRecord(keyOrderId, stage, existing);
}

export async function saveDeliveryConfirmation(
  record: {
    orderId: string;
    stage?: DeliveryProofStage;
    photoUri: string | null;
    signaturePaths: string[];
    signedBy: string;
    savedAt?: string;
  },
) {
  const keyOrderId = String(record.orderId ?? "").trim();
  if (!keyOrderId) throw new Error("orderId is required");
  const stage = toStage(record.stage);
  const key = makeCompositeKey(keyOrderId, stage);

  const epoch = authEpoch();
  const map = await readMap();
  if (epoch !== authEpoch()) throw new Error("Session changed; local proof operation discarded");
  const existing = map[key] ? normalizeRecord(keyOrderId, stage, map[key]) : null;
  map[key] = {
    ...normalizeRecord(keyOrderId, stage, {
      ...existing,
      ...record,
      stage,
      savedAt: record.savedAt ?? existing?.savedAt ?? new Date().toISOString(),
    }),
    syncState: "pending",
    syncAttempts: 0,
    lastSyncAt: null,
    lastSyncError: null,
    uploadedPhotoKey: null,
    uploadedSignatureKey: null,
  };
  await writeRaw(JSON.stringify(map), epoch);
  return map[key];
}

export async function listDeliveryConfirmationsForSync(
  limit = 20,
  stage?: DeliveryProofStage,
) {
  const epoch = authEpoch();
  const map = await readMap();
  if (epoch !== authEpoch()) throw new Error("Session changed; local proof operation discarded");
  const all = Object.values(map)
    .map((record) => normalizeRecord(record.orderId, toStage(record.stage), record))
    .filter((record) => stage ? record.stage === stage : true)
    .filter((record) => record.syncState === "pending" || record.syncState === "failed")
    .sort((a, b) => new Date(a.savedAt).getTime() - new Date(b.savedAt).getTime());

  return all.slice(0, Math.max(1, limit));
}

export async function markDeliveryConfirmationSyncing(
  orderId: string,
  stage: DeliveryProofStage = "delivery",
) {
  const keyOrderId = String(orderId ?? "").trim();
  if (!keyOrderId) return null;
  const key = makeCompositeKey(keyOrderId, stage);
  const epoch = authEpoch();
  const map = await readMap();
  if (epoch !== authEpoch()) throw new Error("Session changed; local proof operation discarded");
  const existing = map[key];
  if (!existing) return null;
  const normalized = normalizeRecord(keyOrderId, stage, existing);
  const next: DeliveryConfirmationRecord = {
    ...normalized,
    syncState: "syncing",
    syncAttempts: normalized.syncAttempts + 1,
    lastSyncError: null,
  };
  map[key] = next;
  await writeRaw(JSON.stringify(map));
  return next;
}

export async function markDeliveryConfirmationSynced(
  orderId: string,
  remote: { photoKey?: string | null; signatureKey?: string | null } = {},
  stage: DeliveryProofStage = "delivery",
) {
  const keyOrderId = String(orderId ?? "").trim();
  if (!keyOrderId) return null;
  const key = makeCompositeKey(keyOrderId, stage);
  const epoch = authEpoch();
  const map = await readMap();
  if (epoch !== authEpoch()) throw new Error("Session changed; local proof operation discarded");
  const existing = map[key];
  if (!existing) return null;
  const normalized = normalizeRecord(keyOrderId, stage, existing);
  const next: DeliveryConfirmationRecord = {
    ...normalized,
    syncState: "synced",
    lastSyncAt: new Date().toISOString(),
    lastSyncError: null,
    uploadedPhotoKey: remote.photoKey ?? normalized.uploadedPhotoKey ?? null,
    uploadedSignatureKey: remote.signatureKey ?? normalized.uploadedSignatureKey ?? null,
  };
  map[key] = next;
  await writeRaw(JSON.stringify(map));
  return next;
}

export async function markDeliveryConfirmationSyncFailed(
  orderId: string,
  error: string,
  stage: DeliveryProofStage = "delivery",
) {
  const keyOrderId = String(orderId ?? "").trim();
  if (!keyOrderId) return null;
  const key = makeCompositeKey(keyOrderId, stage);
  const epoch = authEpoch();
  const map = await readMap();
  if (epoch !== authEpoch()) throw new Error("Session changed; local proof operation discarded");
  const existing = map[key];
  if (!existing) return null;
  const normalized = normalizeRecord(keyOrderId, stage, existing);
  const next: DeliveryConfirmationRecord = {
    ...normalized,
    syncState: "failed",
    lastSyncError: String(error || "Sync failed"),
  };
  map[key] = next;
  await writeRaw(JSON.stringify(map));
  return next;
}
