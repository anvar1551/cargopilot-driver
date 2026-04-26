"use client";

import { Ionicons } from "@expo/vector-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import * as React from "react";
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  fetchDriverOrders,
  getDriverActiveCashStage,
  summarizeDriverOrderCashStage,
} from "@/lib/orders";
import { openOrderNavigation } from "@/lib/navigation";
import { useI18n } from "@/components/i18n/I18nProvider";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import { getStatusLabel } from "@/lib/i18n/labels";
import { useAdaptiveRefetchInterval } from "@/lib/queryPolicy";

const LIMIT = 20;

const ACTIVE_STATUSES = [
  "assigned",
  "pickup_in_progress",
  "picked_up",
  "at_warehouse",
  "in_transit",
  "out_for_delivery",
  "exception",
  "return_in_progress",
] as const;

const HISTORY_STATUS_TABS = [
  { key: "all", labelKey: "ordersList.allHistory" },
  { key: "delivered", labelKey: "ordersList.delivered" },
  { key: "returned", labelKey: "ordersList.returned" },
  { key: "cancelled", labelKey: "ordersList.cancelled" },
] as const;

const SCOPE_TABS = [
  { key: "active", labelKey: "ordersList.scopeActive" },
  { key: "today", labelKey: "ordersList.scopeToday" },
  { key: "exception", labelKey: "ordersList.scopeException" },
  { key: "history", labelKey: "ordersList.scopeHistory" },
] as const;

type ScopeTab = (typeof SCOPE_TABS)[number]["key"];
type HistoryTab = (typeof HISTORY_STATUS_TABS)[number]["key"];

function useDebouncedValue<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function statusColor(status: string) {
  if (status === "delivered") return { bg: "#D7F9E9", fg: "#0D8E5B", border: "#8BE3C0" };
  if (status === "exception") return { bg: "#FDE4EA", fg: "#B3235A", border: "#F7A8C5" };
  if (status === "out_for_delivery") return { bg: "#DBEAFF", fg: "#1D5BCE", border: "#9DC2FF" };
  if (status === "at_warehouse") return { bg: "#FEF4D2", fg: "#9A6400", border: "#F8D889" };
  return { bg: "#E9EDFF", fg: "#4046A9", border: "#C6CDFD" };
}

function isToday(value?: string | null) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;

  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function statusRank(status: string) {
  const order = [
    "out_for_delivery",
    "pickup_in_progress",
    "assigned",
    "picked_up",
    "at_warehouse",
    "in_transit",
    "exception",
    "return_in_progress",
    "delivered",
    "returned",
    "cancelled",
  ];

  const index = order.indexOf(status);
  return index === -1 ? order.length : index;
}

function sortOrders(rows: any[]) {
  return [...rows].sort((a, b) => {
    const aStatus = String(a?.status ?? "");
    const bStatus = String(b?.status ?? "");
    const rank = statusRank(aStatus) - statusRank(bStatus);
    if (rank !== 0) return rank;

    const aTime = new Date(a?.createdAt ?? 0).getTime();
    const bTime = new Date(b?.createdAt ?? 0).getTime();
    return bTime - aTime;
  });
}

function formatMoney(value?: number | null, currency?: string | null) {
  const amount = Number(value ?? 0);
  const code = String(currency ?? "").trim().toUpperCase() || "EUR";

  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

export default function OrdersScreen() {
  const { t } = useI18n();
  const { palette, resolvedTheme } = useAppTheme();
  const router = useRouter();
  const [refreshing, setRefreshing] = React.useState(false);
  const [q, setQ] = React.useState("");
  const debouncedQ = useDebouncedValue(q, 400);
  const [scope, setScope] = React.useState<ScopeTab>("active");
  const [historyStatus, setHistoryStatus] = React.useState<HistoryTab>("all");
  const refetchInterval = useAdaptiveRefetchInterval(90_000);

  const query = useInfiniteQuery({
    queryKey: ["driver-orders", { q: debouncedQ }],
    queryFn: ({ pageParam }) =>
      fetchDriverOrders({
        q: debouncedQ,
        limit: LIMIT,
        mode: "cursor",
        cursor: typeof pageParam === "string" ? pageParam : null,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
    refetchInterval,
    refetchIntervalInBackground: false,
  });

  useFocusEffect(
    React.useCallback(() => {
      query.refetch();
    }, [query]),
  );

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [query]);

  const allItems = React.useMemo(() => {
    const rows = query.data?.pages.flatMap((page: any) => page.orders) ?? [];
    const seen = new Set<string>();

    const unique = rows.filter((row: any) => {
      const id = String(row?.id ?? "");
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return sortOrders(unique);
  }, [query.data]);

  const activeItems = React.useMemo(
    () => allItems.filter((row: any) => ACTIVE_STATUSES.includes(String(row?.status ?? "") as any)),
    [allItems],
  );
  const todayItems = React.useMemo(
    () => allItems.filter((row: any) => isToday(row?.createdAt)),
    [allItems],
  );
  const exceptionItems = React.useMemo(
    () => allItems.filter((row: any) => String(row?.status ?? "") === "exception"),
    [allItems],
  );

  const historyItems = React.useMemo(() => {
    const rows = allItems.filter((row: any) =>
      ["delivered", "returned", "cancelled"].includes(String(row?.status ?? "")),
    );
    if (historyStatus === "all") return rows;
    return rows.filter((row: any) => String(row?.status ?? "") === historyStatus);
  }, [allItems, historyStatus]);

  const scopeCounts = React.useMemo(
    () => ({
      active: activeItems.length,
      today: todayItems.length,
      exception: exceptionItems.length,
      history: allItems.filter((row: any) =>
        ["delivered", "returned", "cancelled"].includes(String(row?.status ?? "")),
      ).length,
    }),
    [activeItems.length, todayItems.length, exceptionItems.length, allItems],
  );

  const historyCounts = React.useMemo(
    () => ({
      all: historyItems.length,
      delivered: allItems.filter((row: any) => String(row?.status ?? "") === "delivered").length,
      returned: allItems.filter((row: any) => String(row?.status ?? "") === "returned").length,
      cancelled: allItems.filter((row: any) => String(row?.status ?? "") === "cancelled").length,
    }),
    [allItems, historyItems.length],
  );

  const items = React.useMemo(() => {
    if (scope === "today") return sortOrders(todayItems);
    if (scope === "exception") return sortOrders(exceptionItems);
    if (scope === "history") return sortOrders(historyItems);
    return sortOrders(activeItems);
  }, [scope, todayItems, exceptionItems, historyItems, activeItems]);

  const loadMore = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) {
      query.fetchNextPage();
    }
  };

  const openOrder = (id: unknown) => {
    const orderId = String(id ?? "").trim();
    if (!orderId) return;
    router.push({ pathname: "/orders/[id]", params: { id: orderId } });
  };

  const navigateOrder = async (order: any) => {
    try {
      await openOrderNavigation(order);
    } catch (error) {
      Alert.alert(
        t("navigation.unavailableTitle"),
        error instanceof Error ? t(error.message) : t("navigation.unavailableBody"),
      );
    }
  };

  const isDark = resolvedTheme === "dark";
  const heroBg = isDark ? "rgba(17, 44, 100, 0.78)" : "rgba(25, 86, 201, 0.92)";
  const cardBg = isDark ? "rgba(14, 27, 56, 0.66)" : "rgba(255,255,255,0.74)";

  const renderItem = ({ item }: { item: any }) => {
    const tone = statusColor(String(item?.status ?? ""));
    const currentStatus = String(item?.status ?? "");
    const orderLabel = item.orderNumber ? `#${item.orderNumber}` : t("ordersList.orderFallback");
    const activeCashStage = getDriverActiveCashStage(currentStatus);
    const pickupCash = summarizeDriverOrderCashStage(item, "pickup");
    const deliveryCash = summarizeDriverOrderCashStage(item, "delivery");
    const activeCash =
      activeCashStage === "pickup" ? pickupCash : activeCashStage === "delivery" ? deliveryCash : null;
    const heldAmount = pickupCash.heldAmount + deliveryCash.heldAmount;
    const showDueBadge = !!activeCash && activeCash.dueAmount > 0;
    const showHeldBadge = !showDueBadge && heldAmount > 0;

    return (
      <Pressable onPress={() => openOrder(item.id)} style={({ pressed }) => [{ opacity: pressed ? 0.94 : 1 }]}>
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: palette.border }]}>
          <View style={styles.rowBetween}>
            <View style={[styles.statusPill, { backgroundColor: tone.bg, borderColor: tone.border }]}>
              <Text style={[styles.statusPillText, { color: tone.fg }]}>{getStatusLabel(item.status, t)}</Text>
            </View>
            <Text style={[styles.idText, { color: palette.textMuted }]}>{orderLabel}</Text>
          </View>

          <Text style={[styles.route, { color: palette.text }]} numberOfLines={2}>
            {item.pickupAddress} {" -> "} {item.dropoffAddress}
          </Text>

          <View style={styles.metaRow}>
            <Text style={[styles.meta, { color: palette.textMuted }]} numberOfLines={1}>
              {t("ordersList.customer", { value: item.customer?.email ?? t("common.none") })}
            </Text>
            <Text style={[styles.metaStrong, { color: palette.text }]}>{t("ordersList.assignedToYou")}</Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={[styles.meta, { color: palette.textMuted }]}>
              {t("ordersList.createdAt", {
                value: item?.createdAt ? new Date(item.createdAt).toLocaleString() : t("common.none"),
              })}
            </Text>
            {isToday(item?.createdAt) ? (
              <View style={styles.todayPill}>
                <Text style={styles.todayPillText}>{t("ordersList.todayShort")}</Text>
              </View>
            ) : null}
          </View>

          {showDueBadge ? (
            <View style={styles.cashBannerDue}>
              <Text style={styles.cashBannerLabel}>
                {t("ordersList.cashDue", {
                  stage: activeCashStage === "pickup" ? t("ordersList.pickupStage") : t("ordersList.deliveryStage"),
                })}
              </Text>
              <Text style={styles.cashBannerValue}>{formatMoney(activeCash?.dueAmount ?? 0, item?.currency)}</Text>
            </View>
          ) : null}

          {showHeldBadge ? (
            <View style={styles.cashBannerHeld}>
              <Text style={styles.cashBannerLabelHeld}>{t("ordersList.cashHeld")}</Text>
              <Text style={styles.cashBannerValueHeld}>{formatMoney(heldAmount, item?.currency)}</Text>
            </View>
          ) : null}

          <View style={styles.cardActionsRow}>
            <Pressable style={[styles.secondaryBtn, { backgroundColor: palette.primarySoft, borderColor: palette.border }]} onPress={() => navigateOrder(item)}>
              <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>{t("common.navigate")}</Text>
            </Pressable>
            <Pressable style={[styles.primaryInlineBtn, { backgroundColor: palette.primary }]} onPress={() => openOrder(item.id)}>
              <Text style={styles.primaryInlineBtnText}>{t("common.openDetails")}</Text>
            </Pressable>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <View style={[styles.hero, { backgroundColor: heroBg, borderColor: palette.border }]}>
        <View>
          <Text style={styles.heroTitle}>{t("ordersList.title")}</Text>
          <Text style={styles.heroSubtitle}>{t("ordersList.subtitle")}</Text>
        </View>
        <View style={styles.heroValueWrap}>
          <Text style={styles.heroValue}>{activeItems.length}</Text>
        </View>
      </View>

      <View style={[styles.searchWrap, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <Ionicons name="search-outline" size={16} color={palette.textMuted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={t("ordersList.searchPlaceholder")}
          placeholderTextColor={palette.textMuted}
          style={[styles.search, { color: palette.text }]}
          autoCapitalize="none"
        />
      </View>

      <View style={styles.chipsRow}>
        {SCOPE_TABS.map((tab) => {
          const activeTab = scope === tab.key;
          const count = scopeCounts[tab.key];
          return (
            <Pressable
              key={tab.key}
              onPress={() => setScope(tab.key)}
              style={[
                styles.chip,
                {
                  borderColor: activeTab ? palette.primary : palette.border,
                  backgroundColor: activeTab ? palette.primarySoft : cardBg,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: activeTab ? palette.primary : palette.textMuted }]}>
                {t(tab.labelKey)} {count}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {scope === "history" ? (
        <View style={styles.historyFilterRow}>
          {HISTORY_STATUS_TABS.map((tab) => {
            const activeTab = historyStatus === tab.key;
            const count = historyCounts[tab.key];
            return (
              <Pressable
                key={tab.key}
                onPress={() => setHistoryStatus(tab.key)}
                style={[
                  styles.historyChip,
                  {
                    borderColor: activeTab ? palette.primary : palette.border,
                    backgroundColor: activeTab ? palette.primarySoft : cardBg,
                  },
                ]}
              >
                <Text style={[styles.historyChipText, { color: activeTab ? palette.primary : palette.textMuted }]}>
                  {t(tab.labelKey)} {count}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.listWrap}>
        {query.isLoading ? (
          <Text style={[styles.muted, { color: palette.textMuted }]}>{t("ordersList.loadingOrders")}</Text>
        ) : query.isError ? (
          <Text style={styles.errorText}>{t("ordersList.loadFailed")}</Text>
        ) : items.length === 0 ? (
          <View style={[styles.emptyCard, { borderColor: palette.border, backgroundColor: cardBg }]}>
            <View style={[styles.emptyIcon, { backgroundColor: palette.primarySoft }]}>
              <Ionicons name="cube-outline" size={24} color={palette.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>{t("ordersList.noOrders")}</Text>
            <Text style={[styles.emptyBody, { color: palette.textMuted }]}>{t("ordersList.scopeHistoryBody")}</Text>
          </View>
        ) : (
          <FlatList
            style={{ flex: 1, backgroundColor: palette.background }}
            data={items}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderItem}
            onEndReached={loadMore}
            onEndReachedThreshold={0.4}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
            contentContainerStyle={{ paddingBottom: 86, flexGrow: 1 }}
            ListFooterComponent={
              query.isFetchingNextPage ? (
                <Text style={[styles.footer, { color: palette.textMuted }]}>{t("ordersList.loadingMore")}</Text>
              ) : null
            }
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
  hero: {
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: "900",
    color: "#FFFFFF",
  },
  heroSubtitle: {
    marginTop: 4,
    color: "rgba(235,244,255,0.9)",
    fontSize: 12,
  },
  heroValueWrap: {
    minWidth: 56,
    alignItems: "center",
  },
  heroValue: {
    color: "#FFFFFF",
    fontSize: 38,
    fontWeight: "900",
    lineHeight: 40,
  },
  searchWrap: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 14,
    height: 46,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  search: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
  },
  chipsRow: {
    marginTop: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "800",
  },
  historyFilterRow: {
    marginTop: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  historyChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  historyChipText: {
    fontSize: 11,
    fontWeight: "700",
  },
  listWrap: {
    marginTop: 10,
    flex: 1,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
    gap: 8,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  statusPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  statusPillText: {
    fontWeight: "900",
    fontSize: 12,
    textTransform: "capitalize",
  },
  idText: {
    fontWeight: "700",
  },
  route: {
    fontWeight: "900",
    fontSize: 14,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  meta: {
    fontSize: 12,
    flex: 1,
  },
  metaStrong: {
    fontWeight: "800",
    fontSize: 12,
  },
  cashBannerDue: {
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#C7D2FE",
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cashBannerHeld: {
    marginTop: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#BBF7D0",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cashBannerLabel: {
    color: "#312E81",
    fontSize: 12,
    fontWeight: "800",
  },
  cashBannerValue: {
    color: "#111827",
    fontSize: 13,
    fontWeight: "900",
  },
  cashBannerLabelHeld: {
    color: "#166534",
    fontSize: 12,
    fontWeight: "800",
  },
  cashBannerValueHeld: {
    color: "#111827",
    fontSize: 13,
    fontWeight: "900",
  },
  todayPill: {
    borderRadius: 999,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FCD34D",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  todayPillText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "800",
  },
  cardActionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 3,
  },
  secondaryBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
  },
  secondaryBtnText: {
    fontWeight: "800",
    fontSize: 12,
  },
  primaryInlineBtn: {
    flex: 1,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
  },
  primaryInlineBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 12,
  },
  muted: {
    fontSize: 13,
  },
  errorText: {
    color: "#B91C1C",
    fontWeight: "700",
  },
  footer: {
    textAlign: "center",
    padding: 12,
  },
  emptyCard: {
    marginTop: 18,
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    alignItems: "center",
    gap: 8,
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontWeight: "900",
    fontSize: 16,
  },
  emptyBody: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
});
