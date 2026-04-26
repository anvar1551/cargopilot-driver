"use client";

import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import * as React from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { fetchDriverOrders, summarizeDriverCash } from "@/lib/orders";
import { openOrderNavigation } from "@/lib/navigation";
import { useI18n } from "@/components/i18n/I18nProvider";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import { getStatusLabel } from "@/lib/i18n/labels";
import { useDriverNotifications } from "@/lib/notifications";
import { useAdaptiveRefetchInterval } from "@/lib/queryPolicy";

function pickPriorityOrder(orders: any[]) {
  const priority = ["out_for_delivery", "in_transit", "pickup_in_progress", "assigned"];
  for (const status of priority) {
    const hit = orders.find((o) => o.status === status);
    if (hit) return hit;
  }
  return orders[0] ?? null;
}

function formatMoney(value: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export default function Home() {
  const { t, locale } = useI18n();
  const { palette, resolvedTheme } = useAppTheme();
  const [refreshing, setRefreshing] = React.useState(false);
  const { unreadCount } = useDriverNotifications();
  const refetchInterval = useAdaptiveRefetchInterval(90_000);

  const query = useQuery({
    queryKey: ["driver-home-orders"],
    queryFn: () => fetchDriverOrders({ q: "", limit: 120, mode: "cursor" }),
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

  const list = React.useMemo(
    () => (Array.isArray(query.data) ? query.data : (query.data?.orders ?? [])),
    [query.data],
  );
  const active = React.useMemo(
    () =>
      list.filter((o: any) =>
        ["assigned", "pickup_in_progress", "in_transit", "out_for_delivery"].includes(o.status),
      ),
    [list],
  );
  const delivered = React.useMemo(
    () => list.filter((o: any) => ["delivered", "returned", "cancelled"].includes(o.status)),
    [list],
  );
  const exceptions = React.useMemo(
    () => list.filter((o: any) => o.status === "exception"),
    [list],
  );
  const outForDelivery = React.useMemo(
    () => list.filter((o: any) => o.status === "out_for_delivery").length,
    [list],
  );
  const inTransit = React.useMemo(
    () => list.filter((o: any) => o.status === "in_transit").length,
    [list],
  );

  const nextOrder = React.useMemo(() => pickPriorityOrder(active), [active]);
  const cashSummary = React.useMemo(() => summarizeDriverCash(list), [list]);

  const progressTotal = active.length + delivered.length;
  const progressDone = delivered.length;
  const progressPct = progressTotal > 0 ? Math.round((progressDone / progressTotal) * 100) : 0;

  const navigatePriorityOrder = async () => {
    if (!nextOrder) return;
    try {
      await openOrderNavigation(nextOrder);
    } catch (error) {
      Alert.alert(
        t("navigation.unavailableTitle"),
        error instanceof Error ? t(error.message) : t("navigation.unavailableBody"),
      );
    }
  };

  const isDark = resolvedTheme === "dark";
  const heroBg = isDark ? "rgba(8, 21, 51, 0.78)" : "rgba(20, 67, 165, 0.92)";
  const cardBg = isDark ? "rgba(14, 27, 56, 0.66)" : "rgba(255, 255, 255, 0.74)";

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <View style={styles.headerRow}>
        <View style={styles.profileRow}>
          <View style={[styles.avatar, { backgroundColor: palette.primarySoft, borderColor: palette.border }]}>
            <Ionicons name="person" size={16} color={palette.primary} />
          </View>
          <View>
            <Text style={[styles.greeting, { color: palette.textMuted }]}>{t("home.subtitle")}</Text>
            <Text style={[styles.headerTitle, { color: palette.text }]}>{t("home.title")}</Text>
          </View>
        </View>

        <Pressable
          onPress={() => router.push("/alerts")}
          style={[
            styles.notifyButton,
            { backgroundColor: cardBg, borderColor: palette.border, shadowColor: palette.shadow },
          ]}
        >
          <Ionicons name="notifications-outline" size={19} color={palette.text} />
          {unreadCount > 0 ? (
            <View style={[styles.notifyBadge, { backgroundColor: palette.danger }]}>
              <Text style={styles.notifyBadgeText}>{unreadCount > 99 ? "99+" : String(unreadCount)}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={[styles.heroCard, { backgroundColor: heroBg, borderColor: palette.border }]}>
        <View style={[styles.blobA, { backgroundColor: palette.primarySoft }]} />
        <View style={[styles.blobB, { backgroundColor: "rgba(56, 189, 248, 0.12)" }]} />

        <View style={styles.heroTopRow}>
          <Text style={[styles.heroLabel, { color: isDark ? "#A9C2EF" : "#D6E6FF" }]}>{t("home.heroLabel")}</Text>
          <View style={[styles.heroBadge, { backgroundColor: "rgba(255,255,255,0.16)", borderColor: "rgba(255,255,255,0.22)" }]}>
            <Text style={styles.heroBadgeText}>{t("home.complete", { count: progressPct })}</Text>
          </View>
        </View>

        <View style={styles.heroStatsRow}>
          <View style={styles.heroStat}>
            <Text style={styles.heroValue}>{active.length}</Text>
            <Text style={[styles.heroHint, { color: isDark ? "#98B1DA" : "#D3E3FF" }]}>{t("home.activeShipments")}</Text>
          </View>
          <View style={styles.heroStat}>
            <Text style={styles.heroValue}>{delivered.length}</Text>
            <Text style={[styles.heroHint, { color: isDark ? "#98B1DA" : "#D3E3FF" }]}>{t("home.completed")}</Text>
          </View>
          <View style={styles.heroStat}>
            <Text style={styles.heroValue}>{exceptions.length}</Text>
            <Text style={[styles.heroHint, { color: isDark ? "#98B1DA" : "#D3E3FF" }]}>{t("home.exceptions")}</Text>
          </View>
        </View>

        <View style={[styles.progressTrack, { backgroundColor: "rgba(255,255,255,0.15)" }]}>
          <View style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: "#8ED7FF" }]} />
        </View>
      </View>

      <View style={styles.kpiRow}>
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
          <View style={styles.kpiHead}>
            <Ionicons name="car-outline" size={16} color={palette.primary} />
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>{t("home.outForDelivery")}</Text>
          </View>
          <Text style={[styles.kpiValue, { color: palette.text }]}>{outForDelivery}</Text>
          <Text style={[styles.kpiHint, { color: palette.textMuted }]}>{t("home.readyToComplete")}</Text>
        </View>

        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
          <View style={styles.kpiHead}>
            <Ionicons name="cube-outline" size={16} color={palette.primary} />
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>{t("home.inTransit")}</Text>
          </View>
          <Text style={[styles.kpiValue, { color: palette.text }]}>{inTransit}</Text>
          <Text style={[styles.kpiHint, { color: palette.textMuted }]}>{t("home.betweenHubs")}</Text>
        </View>
      </View>

      <View style={[styles.cashCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <View style={styles.cashCardHeader}>
          <Text style={[styles.cashTitle, { color: palette.text }]}>{t("home.cashTitle")}</Text>
          <View style={[styles.cashBadge, { backgroundColor: palette.primarySoft }]}>
            <Text style={[styles.cashBadgeText, { color: palette.primary }]}>{t("home.cashBadge")}</Text>
          </View>
        </View>

        <View style={styles.cashStatsRow}>
          <View style={[styles.cashStat, { backgroundColor: palette.backgroundSoft, borderColor: palette.border }]}>
            <Text style={[styles.cashStatLabel, { color: palette.textMuted }]}>{t("home.cashOnHand")}</Text>
            <Text style={[styles.cashStatValue, { color: palette.text }]}>{formatMoney(cashSummary.heldAmount, locale)}</Text>
            <Text style={[styles.cashStatHint, { color: palette.textMuted }]}>
              {t("home.cashOrdersCount", { count: cashSummary.heldCount })}
            </Text>
          </View>

          <View style={[styles.cashStat, { backgroundColor: palette.backgroundSoft, borderColor: palette.border }]}>
            <Text style={[styles.cashStatLabel, { color: palette.textMuted }]}>{t("home.cashToCollect")}</Text>
            <Text style={[styles.cashStatValue, { color: palette.text }]}>{formatMoney(cashSummary.expectedAmount, locale)}</Text>
            <Text style={[styles.cashStatHint, { color: palette.textMuted }]}>
              {t("home.cashOrdersCount", { count: cashSummary.expectedCount })}
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.queueCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <View style={styles.queueHeaderRow}>
          <Text style={[styles.queueTitle, { color: palette.text }]}>{t("home.priorityOrder")}</Text>
          {nextOrder ? (
            <View style={[styles.statusPill, { backgroundColor: palette.primary }]}>
              <Text style={styles.statusPillText}>{getStatusLabel(nextOrder.status, t)}</Text>
            </View>
          ) : (
            <View style={[styles.statusPill, { backgroundColor: palette.primarySoft }]}>
              <Text style={[styles.statusPillText, { color: palette.primary }]}>{t("home.noActive")}</Text>
            </View>
          )}
        </View>

        {query.isLoading ? (
          <Text style={[styles.muted, { color: palette.textMuted }]}>{t("home.loadingOrders")}</Text>
        ) : query.isError ? (
          <Text style={styles.errorText}>{t("home.loadFailed")}</Text>
        ) : !nextOrder ? (
          <View>
            <Text style={[styles.queueRoute, { color: palette.text }]}>{t("home.allCompleted")}</Text>
            <Text style={[styles.muted, { color: palette.textMuted }]}>{t("home.useScan")}</Text>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={[styles.queueRoute, { color: palette.text }]} numberOfLines={2}>
              {nextOrder.pickupAddress} {" -> "} {nextOrder.dropoffAddress}
            </Text>
            <Text style={[styles.muted, { color: palette.textMuted }]} numberOfLines={1}>
              {t("home.customer", { value: nextOrder.customer?.email ?? t("common.none") })}
            </Text>

            <Pressable
              style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
              onPress={() =>
                router.push({
                  pathname: "/orders/[id]",
                  params: { id: nextOrder.id },
                })
              }
            >
              <Text style={styles.primaryBtnText}>{t("home.openOrderDetails")}</Text>
            </Pressable>

            <Pressable
              style={[styles.secondaryBtn, { backgroundColor: palette.primarySoft, borderColor: palette.border }]}
              onPress={navigatePriorityOrder}
            >
              <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>{t("home.navigateNow")}</Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.quickRow}>
        <Pressable style={[styles.quickCard, { backgroundColor: cardBg, borderColor: palette.border }]} onPress={() => router.push("/scan")}>
          <View style={[styles.quickIconWrap, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="scan-outline" size={20} color={palette.primary} />
          </View>
          <Text style={[styles.quickTitle, { color: palette.text }]}>{t("home.quickScan")}</Text>
          <Text style={[styles.quickHint, { color: palette.textMuted }]}>{t("home.quickScanHint")}</Text>
        </Pressable>

        <Pressable style={[styles.quickCard, { backgroundColor: cardBg, borderColor: palette.border }]} onPress={() => router.push("/orders")}>
          <View style={[styles.quickIconWrap, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="list-outline" size={20} color={palette.primary} />
          </View>
          <Text style={[styles.quickTitle, { color: palette.text }]}>{t("home.quickOrders")}</Text>
          <Text style={[styles.quickHint, { color: palette.textMuted }]}>{t("home.quickOrdersHint")}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 96,
    gap: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  greeting: {
    fontSize: 12,
    fontWeight: "600",
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "900",
    marginTop: 1,
  },
  notifyButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  notifyBadge: {
    position: "absolute",
    top: -4,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  notifyBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
  },
  heroCard: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    gap: 12,
    overflow: "hidden",
  },
  blobA: {
    position: "absolute",
    width: 160,
    height: 160,
    borderRadius: 999,
    right: -35,
    top: -55,
  },
  blobB: {
    position: "absolute",
    width: 110,
    height: 110,
    borderRadius: 999,
    left: -35,
    bottom: -30,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  heroBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
  },
  heroBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
  heroStatsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  heroStat: {
    alignItems: "flex-start",
  },
  heroValue: {
    color: "#FFFFFF",
    fontSize: 30,
    fontWeight: "900",
    lineHeight: 34,
  },
  heroHint: {
    fontSize: 12,
    fontWeight: "600",
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  kpiRow: {
    flexDirection: "row",
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
  },
  kpiHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  kpiValue: {
    marginTop: 6,
    fontWeight: "900",
    fontSize: 28,
    lineHeight: 30,
  },
  kpiHint: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: "600",
  },
  cashCard: {
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    gap: 10,
  },
  cashCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  cashTitle: {
    fontWeight: "900",
    fontSize: 16,
  },
  cashBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  cashBadgeText: {
    fontSize: 11,
    fontWeight: "800",
  },
  cashStatsRow: {
    flexDirection: "row",
    gap: 10,
  },
  cashStat: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  cashStatLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  cashStatValue: {
    fontWeight: "900",
    fontSize: 24,
    lineHeight: 28,
  },
  cashStatHint: {
    fontSize: 12,
  },
  queueCard: {
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    gap: 10,
  },
  queueHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  queueTitle: {
    fontWeight: "900",
    fontSize: 16,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusPillText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 11,
  },
  queueRoute: {
    fontWeight: "800",
    fontSize: 15,
  },
  muted: {
    fontSize: 13,
  },
  errorText: {
    color: "#B91C1C",
    fontWeight: "700",
    fontSize: 13,
  },
  primaryBtn: {
    marginTop: 4,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
  secondaryBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: "800",
  },
  quickRow: {
    flexDirection: "row",
    gap: 10,
  },
  quickCard: {
    flex: 1,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    gap: 6,
  },
  quickIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  quickTitle: {
    fontWeight: "900",
    fontSize: 15,
  },
  quickHint: {
    fontSize: 12,
    fontWeight: "600",
  },
});
