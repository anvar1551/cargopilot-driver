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
  coordinates?: {
    lat: number;
    lng: number;
  } | null;
};

type NavigationOrderLike = {
  status?: string | null;
  pickupAddress?: string | null;
  dropoffAddress?: string | null;
  lastExceptionReason?: string | null;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  currentWarehouse?: {
    name?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    lat?: number | null;
    lng?: number | null;
  } | null;
  senderAddressObj?: {
    latitude?: number | null;
    longitude?: number | null;
    lat?: number | null;
    lng?: number | null;
  } | null;
  receiverAddressObj?: {
    latitude?: number | null;
    longitude?: number | null;
    lat?: number | null;
    lng?: number | null;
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

function toFiniteNumber(value: unknown) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeCoordinates(latRaw: unknown, lngRaw: unknown) {
  const lat = toFiniteNumber(latRaw);
  const lng = toFiniteNumber(lngRaw);
  if (lat == null || lng == null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function getPickupCoordinates(order: NavigationOrderLike) {
  return (
    normalizeCoordinates(order.pickupLat, order.pickupLng) ||
    normalizeCoordinates(order.senderAddressObj?.latitude, order.senderAddressObj?.longitude) ||
    normalizeCoordinates(order.senderAddressObj?.lat, order.senderAddressObj?.lng)
  );
}

function getDropoffCoordinates(order: NavigationOrderLike) {
  return (
    normalizeCoordinates(order.dropoffLat, order.dropoffLng) ||
    normalizeCoordinates(order.receiverAddressObj?.latitude, order.receiverAddressObj?.longitude) ||
    normalizeCoordinates(order.receiverAddressObj?.lat, order.receiverAddressObj?.lng)
  );
}

function getWarehouseCoordinates(order: NavigationOrderLike) {
  return (
    normalizeCoordinates(order.currentWarehouse?.latitude, order.currentWarehouse?.longitude) ||
    normalizeCoordinates(order.currentWarehouse?.lat, order.currentWarehouse?.lng)
  );
}

function formatCoordinates(coords: { lat: number; lng: number }) {
  return `${coords.lat},${coords.lng}`;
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
  const pickupCoordinates = getPickupCoordinates(order);
  const dropoffCoordinates = getDropoffCoordinates(order);
  const warehouseCoordinates = getWarehouseCoordinates(order);

  if (status === "at_warehouse" && (warehouseLocation || warehouseCoordinates)) {
    return {
      kind: "warehouse",
      label: "warehouse",
      address: warehouseLocation || warehouseName,
      coordinates: warehouseCoordinates,
    };
  }

  if (status === "picked_up" && (warehouseLocation || warehouseCoordinates)) {
    return {
      kind: "warehouse",
      label: "warehouse",
      address: warehouseLocation || warehouseName,
      coordinates: warehouseCoordinates,
    };
  }

  if (status === "return_in_progress") {
    if (warehouseLocation || warehouseCoordinates) {
      return {
        kind: "warehouse",
        label: "warehouse",
        address: warehouseLocation || warehouseName,
        coordinates: warehouseCoordinates,
      };
    }
    if (pickup) {
      return {
        kind: "pickup",
        label: "sender",
        address: pickup,
        coordinates: pickupCoordinates,
      };
    }
  }

  if (status === "assigned" || status === "pickup_in_progress") {
    if (!pickup && !pickupCoordinates) return null;
    return {
      kind: "pickup",
      label: "pickupPoint",
      address: pickup || tFallbackLabel("pickup"),
      coordinates: pickupCoordinates,
    };
  }

  if (status === "exception" && isPickupException(order)) {
    if (!pickup && !pickupCoordinates) return null;
    return {
      kind: "pickup",
      label: "pickupPoint",
      address: pickup || tFallbackLabel("pickup"),
      coordinates: pickupCoordinates,
    };
  }

  if (dropoff || dropoffCoordinates) {
    return {
      kind: "delivery",
      label: "deliveryPoint",
      address: dropoff || tFallbackLabel("delivery"),
      coordinates: dropoffCoordinates,
    };
  }

  if (pickup || pickupCoordinates) {
    return {
      kind: "pickup",
      label: "pickupPoint",
      address: pickup || tFallbackLabel("pickup"),
      coordinates: pickupCoordinates,
    };
  }

  return null;
}

function tFallbackLabel(kind: "pickup" | "delivery") {
  return kind === "pickup" ? "Pickup point" : "Dropoff point";
}

function buildNavigationUrls(
  app: NavigationAppPreference,
  target: NavigationTarget,
) {
  const encoded = encodeAddress(target.address);
  const coords = target.coordinates ? formatCoordinates(target.coordinates) : null;
  const encodedCoords = coords ? encodeURIComponent(coords) : null;

  const destination = encodedCoords ?? encoded;
  const googleWeb = `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
  const yandexWeb = coords
    ? `https://yandex.com/maps/?mode=routes&rtext=~${destination}&rtt=auto`
    : `https://yandex.com/maps/?mode=routes&rtext=~${encoded}&rtt=auto`;
  const wazeWeb = coords
    ? `https://www.waze.com/ul?ll=${destination}&navigate=yes`
    : `https://www.waze.com/ul?q=${encoded}&navigate=yes`;
  const appleWeb = coords
    ? `http://maps.apple.com/?daddr=${destination}&dirflg=d`
    : `http://maps.apple.com/?daddr=${encoded}&dirflg=d`;

  switch (app) {
    case "google":
      return [
        `comgooglemaps://?daddr=${destination}&directionsmode=driving`,
        googleWeb,
      ];
    case "apple":
      return [appleWeb];
    case "yandex":
      return [
        `yandexmaps://maps.yandex.com/?rtext=~${destination}&rtt=auto`,
        yandexWeb,
      ];
    case "waze":
      return [
        coords
          ? `waze://?ll=${destination}&navigate=yes`
          : `waze://?q=${encoded}&navigate=yes`,
        wazeWeb,
      ];
    case "system":
    default:
      if (Platform.OS === "ios") {
        return [appleWeb, googleWeb];
      }
      if (coords) {
        return [`geo:${coords}?q=${encoded}`, googleWeb];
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
