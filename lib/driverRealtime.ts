"use client";

import type { QueryClient } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";

import { BASE_URL, formatApiError } from "@/lib/api";
import { getToken, authEpoch, authContext, subscribeAuth } from "@/lib/auth";
import {
  addDriverNotification,
  setDriverNotificationsUnreadCount,
  syncDriverNotificationsFromServer,
} from "@/lib/notifications";

type DriverRealtimeNotification = {
  id: string;
  type: "order" | "cash" | "system";
  title: string;
  body: string;
  at: string;
  orderId?: string | null;
};

type DriverOrderRealtimeUpdate = {
  orderId: string;
  orderNumber?: string | null;
  status: string;
  updatedAt: string;
};

type DriverUnreadCountUpdate = {
  unreadCount: number;
  at: string;
};

let socket: Socket | null = null;
let connectingPromise: Promise<void> | null = null;
let lastConnectWarnAt = 0;
let lastConnectWarnMessage = "";

function resolveSocketBaseUrl() {
  const raw = String(BASE_URL || "").trim().replace(/\/+$/, "");
  if (!raw) return raw;

  try {
    const parsed = new URL(raw);
    if (parsed.pathname === "/api" || parsed.pathname.endsWith("/api/")) {
      parsed.pathname = "/";
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return raw.replace(/\/api$/i, "");
  }
}

function invalidateDriverQueries(queryClient: QueryClient, orderId?: string | null) {
  void Promise.all([
    queryClient.invalidateQueries({ queryKey: ["driver-orders"] }),
    queryClient.invalidateQueries({ queryKey: ["driver-home-orders"] }),
    queryClient.invalidateQueries({ queryKey: ["driver-profile-cash"] }),
    ...(orderId ? [queryClient.invalidateQueries({ queryKey: ["driver-order", orderId] })] : []),
  ]);
}

export async function startDriverRealtime(queryClient: QueryClient) {
  await getToken();
  if (!authContext()) return;
  const epoch = authEpoch();
  if (socket) return;
  if (connectingPromise) return connectingPromise;

  connectingPromise = (async () => {
    const socketBaseUrl = resolveSocketBaseUrl();

    const next = io(socketBaseUrl, {
      path: process.env.EXPO_PUBLIC_SOCKET_IO_PATH?.trim() || "/socket.io",
      transports: ["polling", "websocket"],
      auth: async (cb) => {
        const token = await getToken();
        if (epoch !== authEpoch()) { next.disconnect(); return; }
        cb({ token: token ?? "" });
      },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });

    next.on("driver:notification", (payload: DriverRealtimeNotification) => {
      if (epoch !== authEpoch()) return;
      if (!payload?.id || !payload?.title) return;
      addDriverNotification({
        id: payload.id,
        type: payload.type ?? "system",
        title: payload.title,
        body: payload.body ?? "",
        at: payload.at ?? new Date().toISOString(),
        unread: true,
        orderId: payload.orderId ?? null,
      });
      invalidateDriverQueries(queryClient, payload.orderId ?? null);
    });

    next.on("driver:notifications:unread-count", (payload: DriverUnreadCountUpdate) => {
      if (epoch !== authEpoch()) return;
      const count = Number(payload?.unreadCount ?? 0);
      if (Number.isFinite(count) && count >= 0) {
        setDriverNotificationsUnreadCount(Math.floor(count));
        void syncDriverNotificationsFromServer();
      } else {
        void syncDriverNotificationsFromServer();
      }
    });

    next.on("driver:realtime:ready", () => {
      if (epoch !== authEpoch()) return;
      void syncDriverNotificationsFromServer();
    });

    next.on("driver:order-updated", (payload: DriverOrderRealtimeUpdate) => {
      if (epoch !== authEpoch()) return;
      if (!payload?.orderId) return;
      invalidateDriverQueries(queryClient, payload.orderId);
    });

    next.on("connect_error", (error: any) => {
      const message = formatApiError(error);
      if (String(message).toLowerCase().includes("unauthorized")) return;
      const now = Date.now();
      if (message === lastConnectWarnMessage && now - lastConnectWarnAt < 12_000) return;
      lastConnectWarnAt = now;
      lastConnectWarnMessage = message;
      console.warn("[driver-realtime] connect error:", message);
    });

    if (epoch !== authEpoch()) { next.disconnect(); return; }
    socket = next;
  })();

  try {
    await connectingPromise;
  } finally {
    connectingPromise = null;
  }
}

export function stopDriverRealtime() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}
subscribeAuth(stopDriverRealtime);
