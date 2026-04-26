"use client";

import { Ionicons } from "@expo/vector-icons";
import * as React from "react";
import {
  Animated,
  RefreshControl,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useI18n } from "@/components/i18n/I18nProvider";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import { useDriverNotifications } from "@/lib/notifications";

type AlertType = "order" | "system" | "cash";
type AlertsFilter = "all" | "unread" | AlertType;

function formatAlertTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) return "now";

  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m ago`;

  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function typeIcon(type: AlertType): keyof typeof Ionicons.glyphMap {
  if (type === "order") return "cube-outline";
  if (type === "cash") return "cash-outline";
  return "sparkles-outline";
}

function typeTone(type: AlertType) {
  if (type === "order") return { bg: "#DBEAFF", fg: "#1D4ED8", border: "#93C5FD" };
  if (type === "cash") return { bg: "#DCFCE7", fg: "#15803D", border: "#86EFAC" };
  return { bg: "#EDE9FE", fg: "#6D28D9", border: "#C4B5FD" };
}

export default function AlertsScreen() {
  const { t } = useI18n();
  const { palette, resolvedTheme } = useAppTheme();
  const { items, unreadCount, markOneRead, markAllRead, hasMore, loadingMore, refresh, loadMore } =
    useDriverNotifications();
  const [filter, setFilter] = React.useState<AlertsFilter>("all");
  const [refreshing, setRefreshing] = React.useState(false);
  const fade = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    Animated.timing(fade, {
      toValue: 1,
      duration: 380,
      useNativeDriver: true,
    }).start();
  }, [fade]);

  const visible = items.filter((item) => {
    if (filter === "all") return true;
    if (filter === "unread") return item.unread;
    return item.type === filter;
  });

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  const isDark = resolvedTheme === "dark";
  const heroBg = isDark ? "rgba(14, 28, 56, 0.86)" : "rgba(35, 94, 212, 0.94)";
  const cardBg = isDark ? "rgba(17,27,52,0.72)" : "rgba(255,255,255,0.82)";

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Animated.View
        style={[
          styles.hero,
          {
            backgroundColor: heroBg,
            borderColor: palette.border,
            opacity: fade,
            transform: [
              {
                translateY: fade.interpolate({
                  inputRange: [0, 1],
                  outputRange: [8, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.heroHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t("alerts.title")}</Text>
            <Text style={styles.subtitle}>{t("alerts.subtitle")}</Text>
          </View>
        </View>

        <View style={styles.heroStats}>
          <View style={styles.heroBadge}>
            <Text style={styles.heroBadgeText}>{t("alerts.unread", { count: unreadCount })}</Text>
          </View>
          <Pressable onPress={markAllRead} style={styles.heroAction}>
            <Ionicons name="checkmark-done-outline" size={14} color="#FFFFFF" />
            <Text style={styles.heroActionText}>{t("alerts.markRead")}</Text>
          </Pressable>
        </View>
      </Animated.View>

      <View style={styles.filterRow}>
        {(["all", "unread", "order", "cash", "system"] as const).map((item) => {
          const active = filter === item;
          return (
            <Pressable
              key={item}
              onPress={() => setFilter(item)}
              style={[
                styles.filterChip,
                {
                  borderColor: active ? palette.primary : palette.border,
                  backgroundColor: active ? palette.primarySoft : cardBg,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: active ? palette.primary : palette.textMuted },
                ]}
              >
                {t(`alerts.filter.${item}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.list}>
        {visible.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
            <View style={[styles.emptyIcon, { backgroundColor: palette.primarySoft }]}>
              <Ionicons name="notifications-off-outline" size={20} color={palette.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>{t("alerts.emptyTitle")}</Text>
            <Text style={[styles.emptyBody, { color: palette.textMuted }]}>{t("alerts.emptyBody")}</Text>
          </View>
        ) : (
          <>
            {visible.map((item) => {
              const tone = typeTone(item.type);
              return (
                <View
                  key={item.id}
                  style={[
                    styles.alertCard,
                    {
                      backgroundColor: cardBg,
                      borderColor: item.unread ? palette.primary : palette.border,
                      shadowColor: palette.shadow,
                    },
                  ]}
                >
                  <View style={styles.alertTop}>
                    <View style={[styles.alertIcon, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                      <Ionicons name={typeIcon(item.type)} size={16} color={tone.fg} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.alertTitleRow}>
                        <Text style={[styles.alertTitle, { color: palette.text }]}>{item.title}</Text>
                        {item.unread ? <View style={[styles.unreadDot, { backgroundColor: palette.primary }]} /> : null}
                      </View>
                      <Text style={[styles.alertBody, { color: palette.textMuted }]}>{item.body}</Text>
                    </View>
                  </View>

                  <View style={styles.alertBottom}>
                    <Text style={[styles.alertTime, { color: palette.textMuted }]}>{formatAlertTime(item.at)}</Text>
                    <Pressable
                      style={[styles.inlineBtn, { borderColor: palette.border }]}
                      onPress={() => markOneRead(item.id)}
                    >
                      <Text style={[styles.inlineBtnText, { color: palette.textMuted }]}>Seen</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
            {hasMore ? (
              <Pressable
                onPress={() => void loadMore()}
                disabled={loadingMore}
                style={[styles.loadMoreBtn, { borderColor: palette.border, backgroundColor: cardBg }]}
              >
                <Text style={[styles.loadMoreText, { color: palette.textMuted }]}>
                  {loadingMore ? t("common.loading") : t("alerts.loadMore")}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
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
    paddingBottom: 110,
    gap: 12,
  },
  hero: {
    borderRadius: 24,
    padding: 14,
    borderWidth: 1,
    gap: 12,
  },
  heroHeader: {
    gap: 6,
  },
  title: {
    fontSize: 26,
    fontWeight: "900",
    color: "#FFFFFF",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
    color: "rgba(229,240,255,0.94)",
  },
  heroAction: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  heroActionText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  heroStats: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  heroBadge: {
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  heroBadgeText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 11,
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "800",
  },
  list: {
    gap: 10,
  },
  alertCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 7,
    gap: 10,
  },
  alertTop: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
  },
  alertIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  alertTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  alertTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "900",
  },
  alertBody: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 18,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
  },
  alertBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  alertTime: {
    fontSize: 11,
    fontWeight: "700",
  },
  inlineBtn: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  inlineBtnText: {
    fontSize: 11,
    fontWeight: "800",
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    alignItems: "center",
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: "800",
  },
  emptyBody: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  loadMoreBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  loadMoreText: {
    fontSize: 12,
    fontWeight: "800",
  },
});
