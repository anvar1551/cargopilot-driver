"use client";

import * as React from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { api } from "@/lib/api";
import { getUser, authContext, authEpoch, subscribeAuth } from "./auth";

export type DriverAlertType = "order" | "system" | "cash";

export type DriverAlert = {
  id: string;
  type: DriverAlertType;
  title: string;
  body: string;
  at: string;
  unread: boolean;
  orderId: string | null;
};

const STORAGE_KEY = "cargopilot_driver_notifications_v3";
function scopedKey() { const context = authContext(); if (!context) return null; return STORAGE_KEY + "." + Array.from(context).map(c => c.charCodeAt(0).toString(16).padStart(4, "0")).join(""); }
const MAX_NOTIFICATIONS = 200;
const DEFAULT_PAGE_SIZE = 30;

let _alerts: DriverAlert[] = [];
let _nextCursor: string | null = null;
let _hasMore = false;
let _loadingMore = false;
let _serverUnreadCount: number | null = null;

let _hydrated = false;
let _hydratePromise: Promise<void> | null = null;
let _writePromise: Promise<void> | null = null;
let _syncPromise: Promise<void> | null = null;
let _loadMorePromise: Promise<void> | null = null;

const listeners = new Set<() => void>();

type NotificationsSnapshot = {
  items: DriverAlert[];
  nextCursor: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  serverUnreadCount: number | null;
};

let _snapshot: NotificationsSnapshot = {
  items: _alerts,
  nextCursor: _nextCursor,
  hasMore: _hasMore,
  loadingMore: _loadingMore,
  serverUnreadCount: _serverUnreadCount,
};

function refreshSnapshot() {
  _snapshot = {
    items: _alerts,
    nextCursor: _nextCursor,
    hasMore: _hasMore,
    loadingMore: _loadingMore,
    serverUnreadCount: _serverUnreadCount,
  };
}

function emit() {
  refreshSnapshot();
  listeners.forEach((listener) => listener());
}

function getSnapshot() {
  return _snapshot;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function readRaw() {
  const key = scopedKey(); if (!key) return null;
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return window.localStorage.getItem(key);
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeRaw(value: string) {
  const key = scopedKey(); if (!key) return;
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.localStorage.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    // ignore storage write errors
  }
}

function queuePersist() {
  if (_writePromise) return;
  _writePromise = (async () => {
    await writeRaw(
      JSON.stringify({
        items: _alerts,
        nextCursor: _nextCursor,
        hasMore: _hasMore,
      }),
    );
    _writePromise = null;
  })();
}

function normalizeType(value: unknown): DriverAlertType {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "order" || raw === "cash" || raw === "system") return raw;
  return "system";
}

function normalizeAlert(input: Partial<DriverAlert>) {
  const id = String(input.id ?? "").trim();
  if (!id) return null;

  const atRaw = String(input.at ?? "").trim();
  const parsedAt = atRaw ? new Date(atRaw) : new Date();
  const at = Number.isNaN(parsedAt.getTime()) ? new Date().toISOString() : parsedAt.toISOString();

  return {
    id,
    type: normalizeType(input.type),
    title: String(input.title ?? "").trim(),
    body: String(input.body ?? "").trim(),
    at,
    unread: Boolean(input.unread),
    orderId: input.orderId ? String(input.orderId) : null,
  } satisfies DriverAlert;
}

function mergeNotifications(base: DriverAlert[], incoming: DriverAlert[]) {
  const map = new Map<string, DriverAlert>();
  for (const item of base) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values())
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, MAX_NOTIFICATIONS);
}

async function fetchNotificationsPage(cursor?: string | null) {
  const res = await api.get("/api/notifications", {
    params: {
      limit: DEFAULT_PAGE_SIZE,
      cursor: cursor || undefined,
    },
  });

  const itemsRaw = Array.isArray(res.data?.items) ? res.data.items : [];
  const items = itemsRaw
    .map((item: any) => normalizeAlert(item))
    .filter((item: DriverAlert | null): item is DriverAlert => item != null);

  return {
    items,
    nextCursor:
      typeof res.data?.nextCursor === "string" && res.data.nextCursor.trim()
        ? res.data.nextCursor.trim()
        : null,
    hasMore: Boolean(res.data?.hasMore),
  };
}

async function fetchUnreadCount() {
  const res = await api.get("/api/notifications/unread-count");
  const count = Number(res.data?.unreadCount ?? 0);
  return Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0;
}

export async function hydrateDriverNotifications() {
  await getUser();
  if (!authContext()) return;
  const epoch = authEpoch();
  if (_hydrated) return;
  if (_hydratePromise) return _hydratePromise;

  _hydratePromise = (async () => {
    const raw = await readRaw();
    if (epoch !== authEpoch()) return;
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as {
          items?: Partial<DriverAlert>[];
          nextCursor?: string | null;
          hasMore?: boolean;
        };
        _alerts = Array.isArray(parsed?.items)
          ? parsed.items
              .map((item) => normalizeAlert(item))
              .filter((item: DriverAlert | null): item is DriverAlert => item != null)
              .slice(0, MAX_NOTIFICATIONS)
          : [];
        _nextCursor =
          typeof parsed?.nextCursor === "string" && parsed.nextCursor.trim()
            ? parsed.nextCursor.trim()
            : null;
        _hasMore = Boolean(parsed?.hasMore);
      } catch {
        _alerts = [];
        _nextCursor = null;
        _hasMore = false;
      }
    }

    _hydrated = true;
    emit();
    await syncDriverNotificationsFromServer();
  })();

  return _hydratePromise;
}

export async function syncDriverNotificationsFromServer() {
  await getUser(); if (!authContext()) return;
  const epoch = authEpoch();
  if (_syncPromise) return _syncPromise;

  _syncPromise = (async () => {
    try {
      const [page, unread] = await Promise.all([
        fetchNotificationsPage(null),
        fetchUnreadCount(),
      ]);

      if (epoch !== authEpoch()) return;
      _alerts = page.items;
      _nextCursor = page.nextCursor;
      _hasMore = page.hasMore;
      if (epoch !== authEpoch()) return;
      _serverUnreadCount = unread;
      emit();
      queuePersist();
    } catch {
      // keep cached local state if network/server fails
    }
  })();

  try {
    await _syncPromise;
  } finally {
    if (epoch === authEpoch()) _syncPromise = null;
  }
}

export async function loadMoreDriverNotifications() {
  if (!authContext()) return;
  const epoch = authEpoch();
  if (_loadingMore || !_hasMore || !_nextCursor) return;
  if (_loadMorePromise) return _loadMorePromise;

  _loadingMore = true;
  emit();

  _loadMorePromise = (async () => {
    try {
      const page = await fetchNotificationsPage(_nextCursor);
      if (epoch !== authEpoch()) return;
      _alerts = mergeNotifications(_alerts, page.items);
      _nextCursor = page.nextCursor;
      _hasMore = page.hasMore;
      queuePersist();
    } catch {
      // keep existing state
    } finally {
      if (epoch !== authEpoch()) return;
      _loadingMore = false;
      emit();
    }
  })();

  try {
    await _loadMorePromise;
  } finally {
    if (epoch === authEpoch()) _loadMorePromise = null;
  }
}

export function setDriverNotificationsUnreadCount(unreadCount: number) {
  if (!authContext()) return;
  const value = Number(unreadCount ?? 0);
  _serverUnreadCount = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  emit();
}

export function addDriverNotification(alert: DriverAlert) {
  if (!authContext()) return;
  const normalized = normalizeAlert(alert);
  if (!normalized) return;

  _alerts = mergeNotifications([normalized], _alerts);
  if (normalized.unread) {
    _serverUnreadCount =
      _serverUnreadCount == null ? _alerts.filter((item) => item.unread).length : _serverUnreadCount + 1;
  }
  emit();
  queuePersist();
}

export function markDriverNotificationRead(id: string) {
  if (!authContext()) return;
  const epoch = authEpoch();
  const notificationId = String(id ?? "").trim();
  if (!notificationId) return;

  let changed = false;
  _alerts = _alerts.map((item) => {
    if (item.id !== notificationId || !item.unread) return item;
    changed = true;
    return { ...item, unread: false };
  });

  if (changed) {
    if (_serverUnreadCount != null && _serverUnreadCount > 0) {
      _serverUnreadCount -= 1;
    }
    emit();
    queuePersist();
  }

  void (async () => {
    try {
      await api.post(`/api/notifications/${notificationId}/read`);
      const unread = await fetchUnreadCount();
      _serverUnreadCount = unread;
      emit();
    } catch {
      if (epoch === authEpoch()) await syncDriverNotificationsFromServer();
    }
  })();
}

export function markAllDriverNotificationsRead() {
  if (!authContext()) return;
  const epoch = authEpoch();
  const hadUnread = _alerts.some((item) => item.unread);
  if (hadUnread) {
    _alerts = _alerts.map((item) => ({ ...item, unread: false }));
    _serverUnreadCount = 0;
    emit();
    queuePersist();
  }

  void (async () => {
    try {
      await api.post("/api/notifications/read-all");
      if (epoch !== authEpoch()) return;
      _serverUnreadCount = 0;
      emit();
    } catch {
      await syncDriverNotificationsFromServer();
    }
  })();
}

export function useDriverNotifications() {
  React.useEffect(() => {
    void hydrateDriverNotifications();
  }, []);

  const state = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const unreadCount = React.useMemo(() => {
    if (state.serverUnreadCount != null) return state.serverUnreadCount;
    return state.items.filter((item) => item.unread).length;
  }, [state.items, state.serverUnreadCount]);

  return {
    items: state.items,
    unreadCount,
    hasMore: state.hasMore,
    loadingMore: state.loadingMore,
    markOneRead: markDriverNotificationRead,
    markAllRead: markAllDriverNotificationsRead,
    refresh: syncDriverNotificationsFromServer,
    loadMore: loadMoreDriverNotifications,
  };
}

subscribeAuth(() => {
  _alerts = []; _nextCursor = null; _hasMore = false; _loadingMore = false; _serverUnreadCount = null;
  _hydrated = false; _hydratePromise = null; _syncPromise = null; _loadMorePromise = null; emit();
});
