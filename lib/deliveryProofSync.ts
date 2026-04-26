"use client";

import { formatApiError } from "@/lib/api";
import {
  type DeliveryProofStage,
  getDeliveryConfirmation,
  listDeliveryConfirmationsForSync,
  markDeliveryConfirmationSyncFailed,
  markDeliveryConfirmationSynced,
  markDeliveryConfirmationSyncing,
} from "@/lib/deliveryConfirmations";
import { uploadDriverOrderProof } from "@/lib/orders";

function parsePoints(pathValue: string) {
  return pathValue
    .split(";")
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => {
      const [xs, ys] = token.split(",");
      const x = Number(xs);
      const y = Number(ys);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x, y };
    })
    .filter((point): point is { x: number; y: number } => Boolean(point));
}

function toPathD(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.01).toFixed(2)} ${(p.y + 0.01).toFixed(2)}`;
  }
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
}

function buildSignatureSvg(paths: string[]) {
  const strokes = (paths || [])
    .map((path) => parsePoints(path))
    .filter((points) => points.length > 0);

  let maxX = 320;
  let maxY = 160;
  for (const stroke of strokes) {
    for (const point of stroke) {
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }

  const width = Math.ceil(maxX + 8);
  const height = Math.ceil(maxY + 8);
  const body = strokes
    .map(
      (stroke) =>
        `<path d="${toPathD(stroke)}" fill="none" stroke="#2E6BFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`,
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

function isLikelyNetworkError(error: unknown) {
  const message = String((error as any)?.message ?? "").toLowerCase();
  const code = String((error as any)?.code ?? "").toUpperCase();
  return (
    code === "ERR_NETWORK" ||
    code === "ECONNABORTED" ||
    message.includes("network error") ||
    message.includes("timeout")
  );
}

let activeSyncPromise: Promise<void> | null = null;

async function syncSingle(orderId: string, stage: DeliveryProofStage) {
  const record = await getDeliveryConfirmation(orderId, stage);
  if (!record) return;

  if (!record.photoUri || !record.signedBy.trim() || record.signaturePaths.length === 0) {
    await markDeliveryConfirmationSyncFailed(
      orderId,
      `${stage} proof is incomplete (photo, signature, and signed-by are required).`,
      stage,
    );
    return;
  }

  await markDeliveryConfirmationSyncing(orderId, stage);

  try {
    const response = await uploadDriverOrderProof({
      orderId: record.orderId,
      stage,
      photoUri: record.photoUri,
      signaturePaths: record.signaturePaths,
      signatureSvg: buildSignatureSvg(record.signaturePaths),
      signedBy: record.signedBy,
      savedAt: record.savedAt,
    });

    const photoKey = response?.proof?.photo?.key ?? null;
    const signatureKey = response?.proof?.signature?.key ?? null;
    await markDeliveryConfirmationSynced(
      orderId,
      { photoKey, signatureKey },
      stage,
    );
  } catch (error: any) {
    const msg = formatApiError(error);
    await markDeliveryConfirmationSyncFailed(orderId, msg, stage);
    if (!isLikelyNetworkError(error)) {
      console.warn(`[delivery-proof-sync] ${stage} sync failed:`, msg);
    }
  }
}

export async function syncDeliveryProofQueueOnce(limit = 10) {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const queue = await listDeliveryConfirmationsForSync(limit);
    for (const record of queue) {
      await syncSingle(record.orderId, record.stage);
    }
  })();

  try {
    await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}
