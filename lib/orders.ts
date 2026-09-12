import { api } from "./api";

export type OrdersResponse = {
  orders: any[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  pageCount?: number;
  nextCursor?: string | null;
  mode?: "page" | "cursor";
  totalExact?: boolean;
};

export type OrderStatus =
  | "pending"
  | "assigned"
  | "pickup_in_progress"
  | "picked_up"
  | "at_warehouse"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "exception"
  | "return_in_progress"
  | "returned"
  | "cancelled"
  | string;

export type DriverOrder = {
  id: string;
  status: OrderStatus;
  orderNumber?: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  createdAt: string;
  senderName?: string | null;
  senderPhone?: string | null;
  senderPhone2?: string | null;
  senderPhone3?: string | null;
  receiverName?: string | null;
  receiverPhone?: string | null;
  receiverPhone2?: string | null;
  receiverPhone3?: string | null;
  destinationCity?: string | null;
  serviceType?: string | null;
  currency?: string | null;
  codAmount?: number | null;
  codPaidStatus?: string | null;
  serviceCharge?: number | null;
  serviceChargePaidStatus?: string | null;
  deliveryChargePaidBy?: string | null;
  customerEntity?: {
    name?: string | null;
    companyName?: string | null;
    phone?: string | null;
  } | null;
  customer?: { name?: string; email?: string };
  currentWarehouse?: {
    id: string;
    name: string;
    location: string;
    region?: string | null;
  } | null;
  cashCollections?: Array<{
    id?: string | null;
    kind?: "cod" | "service_charge" | string | null;
    status?: "expected" | "held" | "settled" | "cancelled" | string | null;
    expectedAmount?: number | null;
    collectedAmount?: number | null;
    currency?: string | null;
    currentHolderType?: string | null;
    currentHolderLabel?: string | null;
    collectedAt?: string | null;
    settledAt?: string | null;
  }> | null;
};

export type DriverCashCollection = NonNullable<DriverOrder["cashCollections"]>[number] & {
  _fallback?: boolean;
};

export type DriverStatusUpdateInput = {
  orderId: string;
  status: OrderStatus;
  reasonCode?: string;
  note?: string;
  region?: string;
};

export type DriverDeliveryProofInput = {
  orderId: string;
  stage?: "pickup" | "delivery";
  photoUri: string;
  signaturePaths: string[];
  signatureSvg: string;
  signedBy: string;
  savedAt?: string | null;
};

export type DriverCashStage = "pickup" | "delivery";

export type DriverCashSummary = {
  expectedAmount: number;
  heldAmount: number;
  heldCount: number;
  expectedCount: number;
};

export type DriverOrderCashStageSummary = {
  dueAmount: number;
  heldAmount: number;
  count: number;
};

function toUpper(value: unknown) {
  return String(value ?? "").trim().toUpperCase();
}

function toLower(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function toAmount(value: unknown) {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

function isPaidStatus(value: unknown) {
  return toUpper(value) === "PAID";
}

function isExpectedStatus(value: unknown) {
  return toLower(value) === "expected";
}

function isHeldByDriver(collection: DriverCashCollection) {
  return (
    toLower(collection?.status) === "held" &&
    toLower(collection?.currentHolderType) === "driver"
  );
}

function fallbackServiceStage(order: DriverOrder): DriverCashStage {
  const paidBy = toUpper(order?.deliveryChargePaidBy);
  if (paidBy === "SENDER") return "pickup";
  return "delivery";
}

function buildFallbackCollections(order: DriverOrder): DriverCashCollection[] {
  const rows: DriverCashCollection[] = [];

  const codAmount = toAmount(order?.codAmount);
  if (codAmount > 0 && !isPaidStatus(order?.codPaidStatus)) {
    rows.push({
      id: `fallback-cod-${order.id}`,
      kind: "cod",
      status: "expected",
      expectedAmount: codAmount,
      collectedAmount: null,
      currency: order?.currency ?? null,
      currentHolderType: null,
      currentHolderLabel: null,
      collectedAt: null,
      settledAt: null,
      _fallback: true,
    });
  }

  const serviceAmount = toAmount(order?.serviceCharge);
  if (serviceAmount > 0 && !isPaidStatus(order?.serviceChargePaidStatus)) {
    rows.push({
      id: `fallback-service-${order.id}`,
      kind: "service_charge",
      status: "expected",
      expectedAmount: serviceAmount,
      collectedAmount: null,
      currency: order?.currency ?? null,
      currentHolderType: null,
      currentHolderLabel: null,
      collectedAt: null,
      settledAt: null,
      _fallback: true,
    });
  }

  return rows;
}

export function getDriverOrderCashCollections(
  order: DriverOrder | null | undefined,
): DriverCashCollection[] {
  if (!order) return [];

  const rows = Array.isArray(order.cashCollections)
    ? order.cashCollections.filter(
        (item): item is DriverCashCollection =>
          item != null && toLower(item.status) !== "cancelled",
      )
    : [];

  if (rows.length > 0) return rows;
  return buildFallbackCollections(order);
}

export function getDriverCashCollectionStage(
  order: DriverOrder | null | undefined,
  collection: DriverCashCollection | null | undefined,
): DriverCashStage | null {
  const kind = toLower(collection?.kind);
  if (kind === "cod") return "delivery";

  if (kind === "service_charge") {
    if (!order) return null;
    return fallbackServiceStage(order);
  }

  return null;
}

export function canDriverCollectCashCollection(
  collection: DriverCashCollection | null | undefined,
) {
  return isExpectedStatus(collection?.status);
}

export function getDriverActiveCashStage(status: OrderStatus | null | undefined): DriverCashStage | null {
  const current = String(status ?? "");
  if (current === "assigned" || current === "pickup_in_progress") return "pickup";
  if (current === "at_warehouse" || current === "out_for_delivery") return "delivery";
  return null;
}

export function summarizeDriverCash(orders: DriverOrder[]): DriverCashSummary {
  return orders.reduce<DriverCashSummary>(
    (acc, order) => {
      const rows = getDriverOrderCashCollections(order);
      const activeStage = getDriverActiveCashStage(order?.status);

      for (const collection of rows) {
        const expectedAmount = toAmount(collection?.expectedAmount);
        const currentAmount = toAmount(
          collection?.collectedAmount ?? collection?.expectedAmount,
        );

        if (isExpectedStatus(collection?.status) && expectedAmount > 0) {
          const collectionStage = getDriverCashCollectionStage(order, collection);
          if (activeStage && collectionStage === activeStage) {
            acc.expectedAmount += expectedAmount;
            acc.expectedCount += 1;
          }
          continue;
        }

        if (isHeldByDriver(collection) && currentAmount > 0) {
          acc.heldAmount += currentAmount;
          acc.heldCount += 1;
        }
      }

      return acc;
    },
    {
      expectedAmount: 0,
      heldAmount: 0,
      heldCount: 0,
      expectedCount: 0,
    },
  );
}

export function summarizeDriverOrderCashStage(
  order: DriverOrder | null | undefined,
  stage: DriverCashStage,
): DriverOrderCashStageSummary {
  const rows = getDriverOrderCashCollections(order);

  let dueAmount = 0;
  let heldAmount = 0;
  let count = 0;

  for (const collection of rows) {
    if (getDriverCashCollectionStage(order, collection) !== stage) continue;

    const expectedAmount = toAmount(collection?.expectedAmount);
    const currentAmount = toAmount(
      collection?.collectedAmount ?? collection?.expectedAmount,
    );

    if (isExpectedStatus(collection?.status) && expectedAmount > 0) {
      dueAmount += expectedAmount;
      count += 1;
      continue;
    }

    if (isHeldByDriver(collection) && currentAmount > 0) {
      heldAmount += currentAmount;
    }
  }

  return { dueAmount, heldAmount, count };
}

export function getDriverOrderDueCollectionsByStage(
  order: DriverOrder | null | undefined,
  stage: DriverCashStage,
): DriverCashCollection[] {
  const rows = getDriverOrderCashCollections(order);
  return rows.filter(
    (collection) =>
      getDriverCashCollectionStage(order, collection) === stage &&
      isExpectedStatus(collection?.status) &&
      toAmount(collection?.expectedAmount) > 0,
  );
}

export function getDriverOrderActiveDueCollections(
  order: DriverOrder | null | undefined,
): DriverCashCollection[] {
  const stage = getDriverActiveCashStage(order?.status);
  if (!stage) return [];
  return getDriverOrderDueCollectionsByStage(order, stage);
}

export function getDriverStatusCashDueAmount(
  order: DriverOrder | null | undefined,
  nextStatus: OrderStatus,
) {
  if (nextStatus === "picked_up") {
    return summarizeDriverOrderCashStage(order, "pickup").dueAmount;
  }

  if (nextStatus === "delivered") {
    return summarizeDriverOrderCashStage(order, "delivery").dueAmount;
  }

  return 0;
}

export async function fetchDriverOrders(params?: {
  q?: string;
  page?: number;
  limit?: number;
  cursor?: string | null;
  mode?: "page" | "cursor";
}): Promise<OrdersResponse> {
  const res = await api.get("/api/orders", {
    params: {
      q: params?.q,
      page: params?.page ?? 1,
      limit: params?.limit ?? 20,
      cursor: params?.cursor ?? undefined,
      mode: params?.mode ?? "cursor",
    },
  });

  return res.data;
}

export async function fetchOrderById(id: string) {
  const res = await api.get(`/api/orders/${id}`);
  return res.data;
}

export async function updateDriverOrderStatus(payload: DriverStatusUpdateInput) {
  const res = await api.post("/api/orders/driver-status", payload);
  return res.data;
}

function inferPhotoMimeType(uri: string) {
  const clean = String(uri || "").toLowerCase();
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".heic") || clean.endsWith(".heif")) return "image/heic";
  return "image/jpeg";
}

function inferPhotoExtension(uri: string) {
  const clean = String(uri || "").toLowerCase();
  if (clean.endsWith(".png")) return "png";
  if (clean.endsWith(".webp")) return "webp";
  if (clean.endsWith(".heic")) return "heic";
  if (clean.endsWith(".heif")) return "heif";
  return "jpg";
}

export async function uploadDriverOrderProof(payload: DriverDeliveryProofInput) {
  const stage = payload.stage === "pickup" ? "pickup" : "delivery";
  const form = new FormData();
  form.append("stage", stage);
  form.append("signedBy", String(payload.signedBy ?? "").trim());
  form.append("savedAt", String(payload.savedAt ?? "").trim());
  form.append("signaturePaths", JSON.stringify(payload.signaturePaths ?? []));
  form.append("signatureSvg", payload.signatureSvg);

  const ext = inferPhotoExtension(payload.photoUri);
  form.append(
    "photo",
    {
      uri: payload.photoUri,
      name: `${stage}-proof-${payload.orderId}.${ext}`,
      type: inferPhotoMimeType(payload.photoUri),
    } as any,
  );

  const res = await api.post(`/api/orders/${payload.orderId}/proofs`, form, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });

  return res.data;
}

export async function uploadDriverDeliveryProof(payload: DriverDeliveryProofInput) {
  return uploadDriverOrderProof({ ...payload, stage: "delivery" });
}

export async function collectDriverOrderCash(payload: {
  orderId: string;
  kind: "cod" | "service_charge";
  amount?: number | null;
  note?: string | null;
}) {
  const body = {
    kind: payload.kind,
    amount: payload.amount ?? null,
    note: payload.note ?? null,
  };

  try {
    const res = await api.post(`/api/orders/${payload.orderId}/cash/collect`, body);
    return res.data;
  } catch (error: any) {
    const status = Number(error?.response?.status ?? 0);

    if (status === 404) {
      // Legacy fallback for older environments that mounted this route differently.
      try {
        const legacy = await api.post("/api/orders/cash/collect", {
          orderId: payload.orderId,
          ...body,
        });
        return legacy.data;
      } catch {
        // Keep original not-found as the primary error for clearer debugging.
      }
    }

    throw error;
  }
}

/** Resolves scanned/typed token by searching order id, order number, or parcel code. */
export async function resolveDriverOrderFromToken(token: string) {
  const clean = String(token ?? "").trim();
  if (!clean) return null;

  const res = await api.get("/api/orders", {
    params: {
      q: clean,
      limit: 1,
      mode: "cursor",
    },
  });

  const orders = Array.isArray(res.data) ? res.data : (res.data?.orders ?? []);
  return orders[0] ?? null;
}
