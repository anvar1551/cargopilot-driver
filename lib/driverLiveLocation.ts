import * as React from "react";
import * as Location from "expo-location";
import { AppState } from "react-native";

import { api } from "@/lib/api";
import { getUser, authEpoch } from "@/lib/auth";
import {
  syncDriverLiveLocationEnabledWithServer,
  subscribeDriverLiveLocationEnabled,
} from "@/lib/driverPresence";

type LiveLocationPayload = {
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  accuracyM: number | null;
  recordedAt: string;
  orderId: string | null;
};

type LastSentSnapshot = {
  lat: number;
  lng: number;
  sentAt: number;
};

const LIVE_MIN_INTERVAL_MS = Math.max(
  5_000,
  Number(process.env.EXPO_PUBLIC_DRIVER_LIVE_MIN_INTERVAL_MS || 15_000),
);
const LIVE_MIN_DISTANCE_M = Math.max(
  10,
  Number(process.env.EXPO_PUBLIC_DRIVER_LIVE_MIN_DISTANCE_M || 35),
);
const WATCH_TIME_INTERVAL_MS = Math.max(
  8_000,
  Number(process.env.EXPO_PUBLIC_DRIVER_LIVE_WATCH_INTERVAL_MS || 20_000),
);
const WATCH_DISTANCE_M = Math.max(
  15,
  Number(process.env.EXPO_PUBLIC_DRIVER_LIVE_WATCH_DISTANCE_M || 60),
);
const ACTIVE_ORDER_REFRESH_MS = Math.max(
  15_000,
  Number(process.env.EXPO_PUBLIC_DRIVER_LIVE_ORDER_REFRESH_MS || 45_000),
);
const PRESENCE_HEARTBEAT_MS = Math.max(
  15_000,
  Number(process.env.EXPO_PUBLIC_DRIVER_PRESENCE_HEARTBEAT_MS || 30_000),
);
const TELEMETRY_RETRY_BASE_MS = Math.max(
  1_000,
  Number(process.env.EXPO_PUBLIC_DRIVER_TELEMETRY_RETRY_BASE_MS || 2_000),
);
const TELEMETRY_RETRY_MAX_MS = Math.max(
  TELEMETRY_RETRY_BASE_MS,
  Number(process.env.EXPO_PUBLIC_DRIVER_TELEMETRY_RETRY_MAX_MS || 30_000),
);
const ACTIVE_ORDER_STATUSES = new Set([
  "out_for_delivery",
  "pickup_in_progress",
  "assigned",
  "in_transit",
]);

function canUseDriverLiveLocation(user: any) {
  const permissionCodes = Array.isArray(user?.permissionCodes)
    ? user.permissionCodes.map((value: unknown) => String(value ?? ""))
    : [];

  return permissionCodes.includes("drivers.telemetry");
}

function toKmh(speedMetersPerSec: number | null | undefined) {
  if (typeof speedMetersPerSec !== "number" || !Number.isFinite(speedMetersPerSec)) return 0;
  return Math.max(0, Number((speedMetersPerSec * 3.6).toFixed(1)));
}

function normalizeHeading(headingDeg: number | null | undefined) {
  if (typeof headingDeg !== "number" || !Number.isFinite(headingDeg)) return 0;
  const normalized = headingDeg % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusM = 6_371_000;

  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const arc =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const centralAngle = 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
  return earthRadiusM * centralAngle;
}

function locationToPayload(position: Location.LocationObject): LiveLocationPayload | null {
  const lat = position.coords.latitude;
  const lng = position.coords.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    lat,
    lng,
    speedKmh: toKmh(position.coords.speed),
    headingDeg: normalizeHeading(position.coords.heading),
    accuracyM:
      typeof position.coords.accuracy === "number" && Number.isFinite(position.coords.accuracy)
        ? Number(position.coords.accuracy.toFixed(1))
        : null,
    recordedAt: new Date(position.timestamp || Date.now()).toISOString(),
    orderId: null,
  };
}

function pickActiveOrderIdFromList(list: any[]) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const byPriority = list.find((order) =>
    ACTIVE_ORDER_STATUSES.has(String(order?.status ?? "").toLowerCase()),
  );
  return String((byPriority ?? list[0])?.id ?? "").trim() || null;
}

async function postDriverTelemetry(payload: LiveLocationPayload | null, epoch: string) {
  if (epoch !== authEpoch()) return false;
  const body = payload
    ? payload
    : {
        recordedAt: new Date().toISOString(),
      };
  try {
    await api.post("/api/drivers/telemetry", body, { timeout: 8_000, _sessionEpoch: epoch } as any);
    return true;
  } catch {
    console.warn("[driver-live-location] telemetry send failed");
    return false;
  }
}

export function useDriverLiveLocationHeartbeat() {
  const sessionEpoch = React.useRef(authEpoch());
  const watchRef = React.useRef<Location.LocationSubscription | null>(null);
  const heartbeatTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = React.useRef(0);
  const startedRef = React.useRef(false);
  const startingRef = React.useRef(false);
  const inFlightRef = React.useRef(false);
  const heartbeatInFlightRef = React.useRef(false);
  const pendingPayloadRef = React.useRef<LiveLocationPayload | null>(null);
  const lastSentRef = React.useRef<LastSentSnapshot | null>(null);
  const activeOrderCacheRef = React.useRef<{ id: string | null; expiresAt: number }>({
    id: null,
    expiresAt: 0,
  });
  const enabledRef = React.useRef(true);
  const appStateRef = React.useRef(AppState.currentState);
  const [enabled, setEnabled] = React.useState(true);

  React.useEffect(() => {
    const unsubscribe = subscribeDriverLiveLocationEnabled((nextEnabled) => {
      enabledRef.current = nextEnabled;
      setEnabled(nextEnabled);
    });
    return unsubscribe;
  }, []);

  const clearRetryTimer = React.useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const mergePendingPayload = React.useCallback(
    (next: LiveLocationPayload | null) => {
      const current = pendingPayloadRef.current;
      if (next) {
        pendingPayloadRef.current = next;
        return;
      }
      if (!current) {
        pendingPayloadRef.current = null;
      }
    },
    [],
  );

  const scheduleRetry = React.useCallback((payload: LiveLocationPayload | null) => {
    if (sessionEpoch.current !== authEpoch()) return;
    mergePendingPayload(payload);
    if (retryTimerRef.current) return;

    const attempt = retryAttemptRef.current + 1;
    retryAttemptRef.current = attempt;
    const backoff = Math.min(
      TELEMETRY_RETRY_MAX_MS,
      TELEMETRY_RETRY_BASE_MS * 2 ** Math.min(attempt - 1, 6),
    );
    const jitter = Math.floor(Math.random() * Math.max(100, Math.floor(backoff * 0.2)));
    const delay = Math.min(TELEMETRY_RETRY_MAX_MS, backoff + jitter);

    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      if (!enabledRef.current) return;
      const pending = pendingPayloadRef.current;
      pendingPayloadRef.current = null;
      void flushTelemetry(pending);
    }, delay);
  }, [mergePendingPayload]);

  const flushTelemetry = React.useCallback(async (payload: LiveLocationPayload | null) => {
    if (sessionEpoch.current !== authEpoch()) return;
    if (inFlightRef.current) {
      mergePendingPayload(payload);
      return;
    }

    inFlightRef.current = true;
    try {
      const sent = await postDriverTelemetry(payload, sessionEpoch.current);
      if (sent) {
        retryAttemptRef.current = 0;
        clearRetryTimer();
        if (payload) {
          lastSentRef.current = {
            lat: payload.lat,
            lng: payload.lng,
            sentAt: Date.now(),
          };
        }
      } else {
        scheduleRetry(payload);
      }
    } finally {
      inFlightRef.current = false;
      const pending = pendingPayloadRef.current;
      pendingPayloadRef.current = null;
      if (pending) {
        void flushTelemetry(pending);
      }
    }
  }, [clearRetryTimer, mergePendingPayload, scheduleRetry]);

  const shouldSendNow = React.useCallback((payload: LiveLocationPayload) => {
    const prev = lastSentRef.current;
    if (!prev) return true;

    const elapsed = Date.now() - prev.sentAt;
    const moved = distanceMeters(
      { lat: prev.lat, lng: prev.lng },
      { lat: payload.lat, lng: payload.lng },
    );

    return elapsed >= LIVE_MIN_INTERVAL_MS || moved >= LIVE_MIN_DISTANCE_M;
  }, []);

  const resolveActiveOrderId = React.useCallback(async () => {
    const cached = activeOrderCacheRef.current;
    if (Date.now() < cached.expiresAt) return cached.id;

    try {
      const res = await api.get("/api/orders", {
        ...({ _sessionEpoch: sessionEpoch.current } as any),
        params: { mode: "cursor", limit: 40 },
        timeout: 8000,
      });
      const rows = Array.isArray(res.data) ? res.data : (res.data?.orders ?? []);
      const nextId = pickActiveOrderIdFromList(rows);
      activeOrderCacheRef.current = {
        id: nextId,
        expiresAt: Date.now() + ACTIVE_ORDER_REFRESH_MS,
      };
      return nextId;
    } catch {
      activeOrderCacheRef.current = {
        id: cached.id ?? null,
        expiresAt: Date.now() + 10_000,
      };
      return cached.id ?? null;
    }
  }, []);

  const handlePosition = React.useCallback(
    (position: Location.LocationObject) => {
      if (!enabledRef.current) return;
      const payload = locationToPayload(position);
      if (!payload) return;
      if (!shouldSendNow(payload)) return;
      void (async () => {
        const orderId = await resolveActiveOrderId();
        await flushTelemetry({
          ...payload,
          orderId,
        });
      })();
    },
    [flushTelemetry, resolveActiveOrderId, shouldSendNow],
  );

  const flushPresenceHeartbeat = React.useCallback(async () => {
    if (!enabledRef.current) return;
    if (heartbeatInFlightRef.current) return;

    heartbeatInFlightRef.current = true;
    try {
      await flushTelemetry(null);
    } finally {
      heartbeatInFlightRef.current = false;
    }
  }, [flushTelemetry]);

  const stopWatching = React.useCallback(() => {
    if (watchRef.current) {
      watchRef.current.remove();
      watchRef.current = null;
    }
    startedRef.current = false;
  }, []);

  const stopHeartbeat = React.useCallback(() => {
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    clearRetryTimer();
  }, [clearRetryTimer]);

  const startWatching = React.useCallback(async () => {
    if (!enabledRef.current) return;
    if (startedRef.current || startingRef.current) return;

    startingRef.current = true;
    try {
      const user = await getUser();
      if (!user || !canUseDriverLiveLocation(user)) return;

      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (permission.status !== "granted") {
        console.warn("[driver-live-location] foreground permission not granted");
        return;
      }

      if (sessionEpoch.current !== authEpoch()) return;
      watchRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: WATCH_TIME_INTERVAL_MS,
          distanceInterval: WATCH_DISTANCE_M,
          mayShowUserSettingsDialog: true,
        },
        handlePosition,
      );
      if (sessionEpoch.current !== authEpoch()) { watchRef.current.remove(); watchRef.current = null; return; }
      startedRef.current = true;

      void Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      })
        .then(handlePosition)
        .catch((error) => {
          console.warn("[driver-live-location] initial position unavailable:", error);
        });
    } catch (error) {
      console.warn("[driver-live-location] watch start failed:", error);
    } finally {
      startingRef.current = false;
    }
  }, [handlePosition]);

  const startHeartbeat = React.useCallback(() => {
    if (!enabledRef.current) return;
    if (heartbeatTimerRef.current) return;

    heartbeatTimerRef.current = setInterval(() => {
      if (!startedRef.current) void startWatching();
      void flushPresenceHeartbeat();
    }, PRESENCE_HEARTBEAT_MS);
    if (!startedRef.current) void startWatching();
    void flushPresenceHeartbeat();
  }, [flushPresenceHeartbeat, startWatching]);

  React.useEffect(() => {
    if (enabled) {
      void startWatching();
      startHeartbeat();
    } else {
      stopWatching();
      stopHeartbeat();
    }
  }, [enabled, startHeartbeat, startWatching, stopHeartbeat, stopWatching]);

  React.useEffect(() => {
    void syncDriverLiveLocationEnabledWithServer().then((value) => {
      enabledRef.current = value;
      setEnabled(value);
    });

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (prevState !== "active" && nextState === "active") {
        void startWatching();
        startHeartbeat();
      } else if (nextState !== "active") {
        stopWatching();
        stopHeartbeat();
      }
    });

    return () => {
      appStateSub.remove();
      stopWatching();
      stopHeartbeat();
    };
  }, [startHeartbeat, startWatching, stopHeartbeat, stopWatching]);
}
