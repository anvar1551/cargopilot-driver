"use client";

import { Linking, Platform } from "react-native";

export type NavigationAppPreference =
  | "system"
  | "google"
  | "apple"
  | "yandex"
  | "waze";

export type NavigationTarget = {
  label: string;
  address: string;
  kind: "pickup" | "delivery" | "warehouse";
};

type NavigationOrderLike = {
  status?: string | null;
  pickupAddress?: string | null;
  dropoffAddress?: string | null;
  lastExceptionReason?: string | null;
  currentWarehouse?: {
    name?: string | null;
    location?: string | null;
  } | null;
};

const PICKUP_REASON_CODES = new Set([
  "BAD_SENDER_ADDRESS",
  "SENDER_NOT_AVAILABLE",
  "SENDER_MOBILE_OFF",
  "SENDER_MOBILE_WRONG",
  "SENDER_MOBILE_NO_RESPONSE",
  "OUT_OF_PICKUP_AREA",
  "UNABLE_TO_ACCESS_SENDER_PREMISES",
  "NO_CAPACITY_PICKUP",
  "PROHIBITED_ITEMS",
  "INCORRECT_PACKING",
  "NO_AWB_PRINTED",
  "PICKUP_DELAY_LATE_BOOKING",
  "BAD_WEATHER_PICKUP",
  "SENDER_NAME_MISSING",
  "DOCUMENTS_MISSING",
]);

export const NAVIGATION_APP_OPTIONS: Array<{
  value: NavigationAppPreference;
}> = [
  { value: "system" },
  { value: "google" },
  { value: "apple" },
  { value: "yandex" },
  { value: "waze" },
];

export async function getPreferredNavigationApp(): Promise<NavigationAppPreference> {
  return "system";
}

export async function setPreferredNavigationApp(
  _value: NavigationAppPreference,
) {
  return;
}

function encodeAddress(value: string) {
  return encodeURIComponent(value.trim());
}

function isPickupException(order: NavigationOrderLike) {
  return !!order.lastExceptionReason && PICKUP_REASON_CODES.has(order.lastExceptionReason);
}

export function getOrderNavigationTarget(
  order: NavigationOrderLike | null | undefined,
): NavigationTarget | null {
  if (!order) return null;

  const pickup = String(order.pickupAddress ?? "").trim();
  const dropoff = String(order.dropoffAddress ?? "").trim();
  const warehouseLocation = String(order.currentWarehouse?.location ?? "").trim();
  const warehouseName = String(order.currentWarehouse?.name ?? "Warehouse").trim();
  const status = String(order.status ?? "").trim();

  if (status === "at_warehouse" && warehouseLocation) {
    return {
      kind: "warehouse",
      label: "warehouse",
      address: warehouseLocation,
    };
  }

  if (status === "picked_up" && warehouseLocation) {
    return {
      kind: "warehouse",
      label: "warehouse",
      address: warehouseLocation,
    };
  }

  if (status === "return_in_progress") {
    if (warehouseLocation) {
      return {
        kind: "warehouse",
        label: "warehouse",
        address: warehouseLocation,
      };
    }
    if (pickup) {
      return {
        kind: "pickup",
        label: "sender",
        address: pickup,
      };
    }
  }

  if (status === "assigned" || status === "pickup_in_progress") {
    if (!pickup) return null;
    return {
      kind: "pickup",
      label: "pickupPoint",
      address: pickup,
    };
  }

  if (status === "exception" && isPickupException(order)) {
    if (!pickup) return null;
    return {
      kind: "pickup",
      label: "pickupPoint",
      address: pickup,
    };
  }

  if (dropoff) {
    return {
      kind: "delivery",
      label: "deliveryPoint",
      address: dropoff,
    };
  }

  if (pickup) {
    return {
      kind: "pickup",
      label: "pickupPoint",
      address: pickup,
    };
  }

  return null;
}

function buildNavigationUrls(
  app: NavigationAppPreference,
  target: NavigationTarget,
) {
  const encoded = encodeAddress(target.address);
  const googleWeb = `https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`;
  const yandexWeb = `https://yandex.com/maps/?mode=routes&rtext=~${encoded}&rtt=auto`;
  const wazeWeb = `https://www.waze.com/ul?q=${encoded}&navigate=yes`;
  const appleWeb = `http://maps.apple.com/?daddr=${encoded}&dirflg=d`;

  switch (app) {
    case "google":
      return [`comgooglemaps://?daddr=${encoded}&directionsmode=driving`, googleWeb];
    case "apple":
      return [appleWeb];
    case "yandex":
      return [`yandexmaps://maps.yandex.com/?rtext=~${encoded}&rtt=auto`, yandexWeb];
    case "waze":
      return [`waze://?q=${encoded}&navigate=yes`, wazeWeb];
    case "system":
    default:
      if (Platform.OS === "ios") {
        return [appleWeb, googleWeb];
      }
      return [`geo:0,0?q=${encoded}`, googleWeb];
  }
}

export async function openNavigationTarget(
  target: NavigationTarget,
  preferredApp?: NavigationAppPreference,
) {
  const app = preferredApp ?? (await getPreferredNavigationApp());
  const urls = buildNavigationUrls(app, target);

  for (const url of urls) {
    try {
      await Linking.openURL(url);
      return { success: true as const, app };
    } catch {
      // Try next fallback URL.
    }
  }

  throw new Error("navigation.appOpenFailed");
}

export async function openOrderNavigation(
  order: NavigationOrderLike | null | undefined,
  preferredApp?: NavigationAppPreference,
) {
  const target = getOrderNavigationTarget(order);
  if (!target) {
    throw new Error("navigation.destinationMissing");
  }

  await openNavigationTarget(target, preferredApp);
  return target;
}
