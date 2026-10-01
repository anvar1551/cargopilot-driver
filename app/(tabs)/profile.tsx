"use client";

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import {
  Animated,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { useI18n } from "../../components/i18n/I18nProvider";
import { type AppThemeMode, useAppTheme } from "../../components/theme/ThemeProvider";
import {
  authenticateWithBiometrics,
  canUseBiometricUnlock,
  getUser,
  isBiometricUnlockEnabled,
  logout,
  setBiometricUnlockEnabled,
} from "../../lib/auth";
import {
  setDriverLiveLocationEnabled,
  syncDriverLiveLocationEnabledWithServer,
  subscribeDriverLiveLocationEnabled,
} from "../../lib/driverPresence";
import { getLocaleLabel } from "../../lib/i18n/labels";
import { fetchDriverOrders, summarizeDriverCash } from "../../lib/orders";
import { useAdaptiveRefetchInterval } from "../../lib/queryPolicy";

function initials(name?: string | null) {
  if (!name) return "U";
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatMoney(value: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export default function Profile() {
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const { palette, mode, resolvedTheme, setMode } = useAppTheme();
  const [user, setUser] = React.useState<any>(null);
  const [liveEnabled, setLiveEnabled] = React.useState(true);
  const [livePending, setLivePending] = React.useState(false);
  const [biometricEnabled, setBiometricEnabled] = React.useState(false);
  const [biometricAvailable, setBiometricAvailable] = React.useState(false);
  const [biometricPending, setBiometricPending] = React.useState(false);
  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const refetchInterval = useAdaptiveRefetchInterval(180_000);

  const cashQuery = useQuery({
    queryKey: ["driver-profile-cash"],
    queryFn: () => fetchDriverOrders({ q: "", limit: 120, mode: "cursor" }),
    refetchInterval,
  });

  React.useEffect(() => {
    (async () => {
      setUser(await getUser());
      const [enabled, available] = await Promise.all([
        isBiometricUnlockEnabled(),
        canUseBiometricUnlock(),
      ]);
      setBiometricEnabled(enabled);
      setBiometricAvailable(available);
    })();
  }, []);

  React.useEffect(() => {
    void syncDriverLiveLocationEnabledWithServer().then(setLiveEnabled);
    const unsubscribe = subscribeDriverLiveLocationEnabled(setLiveEnabled);
    return unsubscribe;
  }, []);

  React.useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 360,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  const onToggleLive = React.useCallback(async (nextEnabled: boolean) => {
    setLivePending(true);
    try {
      await setDriverLiveLocationEnabled(nextEnabled);
      setLiveEnabled(nextEnabled);
    } catch {
      Alert.alert("Presence update failed", "Refresh current state before trying again. The action was not queued.");
    } finally {
      setLivePending(false);
    }
  }, []);

  const onToggleBiometric = React.useCallback(
    async (nextEnabled: boolean) => {
      setBiometricPending(true);
      try {
        const available = await canUseBiometricUnlock();
        setBiometricAvailable(available);

        if (nextEnabled && !available) {
          setBiometricEnabled(false);
          return;
        }

        if (nextEnabled) {
          const auth = await authenticateWithBiometrics(t("profile.biometricUnlockPrompt"));
          if (!auth.success) {
            setBiometricEnabled(false);
            return;
          }
        }

        await setBiometricUnlockEnabled(nextEnabled);
        setBiometricEnabled(nextEnabled);
      } finally {
        setBiometricPending(false);
      }
    },
    [t],
  );

  const onLogout = async () => {
    await logout();
    router.replace("/(auth)/login");
  };

  const cashList = React.useMemo(
    () => (Array.isArray(cashQuery.data) ? cashQuery.data : (cashQuery.data?.orders ?? [])),
    [cashQuery.data],
  );
  const cashSummary = React.useMemo(() => summarizeDriverCash(cashList), [cashList]);
  const themeModes: { key: AppThemeMode; label: string }[] = [
    { key: "system", label: t("profile.themeSystem") },
    { key: "light", label: t("profile.themeLight") },
    { key: "dark", label: t("profile.themeDark") },
  ];

  const isDark = resolvedTheme === "dark";
  const heroBg = isDark ? "rgba(15, 29, 58, 0.9)" : "rgba(27, 82, 196, 0.93)";
  const cardBg = isDark ? "rgba(17, 28, 52, 0.72)" : "rgba(255,255,255,0.82)";

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
    >
      <Animated.View style={{ opacity: fadeAnim }}>
        <View style={[styles.heroCard, { backgroundColor: heroBg, borderColor: palette.border }]}>
          <View style={styles.heroRow}>
            <View style={[styles.avatar, { backgroundColor: "rgba(255,255,255,0.16)", borderColor: "rgba(255,255,255,0.28)" }]}>
              <Text style={styles.avatarText}>{initials(user?.name)}</Text>
            </View>

            <View style={{ flex: 1 }}>
              <Text style={styles.heroName}>{user?.name ?? t("common.none")}</Text>
              <Text style={styles.heroEmail}>{user?.email ?? t("common.none")}</Text>
              <View style={styles.rolePill}>
                <Text style={styles.roleText}>{String(user?.role ?? t("common.none")).toUpperCase()}</Text>
              </View>
            </View>

            <View style={styles.liveChipWrap}>
              <Text style={[styles.liveChip, liveEnabled ? styles.liveChipOn : styles.liveChipOff]}>
                {liveEnabled ? t("profile.liveOn") : t("profile.liveOff")}
              </Text>
            </View>
          </View>

          <View style={styles.heroStatsRow}>
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>{t("profile.cashOnHand")}</Text>
              <Text style={styles.heroStatValue}>{formatMoney(cashSummary.heldAmount, locale)}</Text>
            </View>
            <View style={styles.heroDivider} />
            <View style={styles.heroStat}>
              <Text style={styles.heroStatLabel}>{t("profile.cashToCollect")}</Text>
              <Text style={styles.heroStatValue}>{formatMoney(cashSummary.expectedAmount, locale)}</Text>
            </View>
          </View>
        </View>
      </Animated.View>

      <View style={[styles.section, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>{t("profile.account")}</Text>

        <View style={styles.rowItem}>
          <View style={[styles.rowIcon, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="shield-checkmark-outline" size={16} color={palette.primary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={[styles.rowLabel, { color: palette.textMuted }]}>{t("profile.status")}</Text>
            <Text style={[styles.rowValue, { color: palette.success }]}>{t("profile.active")}</Text>
          </View>
        </View>

        <View style={styles.rowItem}>
          <View style={[styles.rowIcon, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="key-outline" size={16} color={palette.primary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={[styles.rowLabel, { color: palette.textMuted }]}>{t("profile.session")}</Text>
            <Text style={[styles.rowValue, { color: palette.text }]}>{t("profile.authenticated")}</Text>
          </View>
        </View>
      </View>

      <View style={[styles.section, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>{t("profile.app")}</Text>

        <View style={styles.rowItem}>
          <View style={[styles.rowIcon, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="phone-portrait-outline" size={16} color={palette.primary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={[styles.rowLabel, { color: palette.textMuted }]}>{t("profile.version")}</Text>
            <Text style={[styles.rowValue, { color: palette.text }]}>v1.0.0</Text>
          </View>
        </View>

        <View style={styles.rowItem}>
          <View style={[styles.rowIcon, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="cloud-outline" size={16} color={palette.primary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={[styles.rowLabel, { color: palette.textMuted }]}>{t("profile.environment")}</Text>
            <Text style={[styles.rowValue, { color: palette.text }]}>{t("profile.production")}</Text>
          </View>
        </View>

        <View style={styles.liveRow}>
          <View style={styles.liveLeft}>
            <Text style={[styles.rowLabel, { color: palette.textMuted }]}>{t("profile.liveLocation")}</Text>
            <Text style={[styles.liveHint, { color: palette.textMuted }]}>{t("profile.liveLocationHint")}</Text>
          </View>
          <Switch value={liveEnabled} onValueChange={onToggleLive} disabled={livePending} />
        </View>

        <View style={styles.liveRow}>
          <View style={styles.liveLeft}>
            <Text style={[styles.rowLabel, { color: palette.textMuted }]}>{t("profile.biometricUnlock")}</Text>
            <Text style={[styles.liveHint, { color: palette.textMuted }]}>
              {biometricAvailable
                ? t("profile.biometricUnlockHint")
                : t("profile.biometricUnlockUnavailable")}
            </Text>
          </View>
          <Switch
            value={biometricEnabled}
            onValueChange={onToggleBiometric}
            disabled={biometricPending || !biometricAvailable}
          />
        </View>
      </View>

      <View style={[styles.section, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>{t("profile.theme")}</Text>
        <Text style={[styles.sectionHint, { color: palette.textMuted }]}>{t("profile.themeHint")}</Text>
        <View style={styles.chipRow}>
          {themeModes.map((option) => {
            const active = option.key === mode;
            return (
              <Pressable
                key={option.key}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? palette.primary : palette.border,
                    backgroundColor: active ? palette.primary : "transparent",
                  },
                ]}
                onPress={() => setMode(option.key)}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? "#FFFFFF" : palette.text },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.section, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>{t("profile.language")}</Text>
        <Text style={[styles.sectionHint, { color: palette.textMuted }]}>{t("profile.languageHint")}</Text>

        <View style={styles.chipRow}>
          {(["en", "ru", "uz"] as const).map((option) => {
            const active = option === locale;
            return (
              <Pressable
                key={option}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? palette.primary : palette.border,
                    backgroundColor: active ? palette.primary : "transparent",
                  },
                ]}
                onPress={() => setLocale(option)}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? "#FFFFFF" : palette.text },
                  ]}
                >
                  {getLocaleLabel(option, t)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.section, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>{t("profile.cashTitle")}</Text>
        <Text style={[styles.sectionHint, { color: palette.textMuted }]}>{t("profile.cashHint")}</Text>

        <View style={styles.cashRow}>
          <View style={[styles.cashCell, { backgroundColor: palette.backgroundSoft, borderColor: palette.border }]}>
            <Text style={[styles.cashLabel, { color: palette.textMuted }]}>{t("profile.cashOnHand")}</Text>
            <Text style={[styles.cashValue, { color: palette.text }]}>{formatMoney(cashSummary.heldAmount, locale)}</Text>
            <Text style={[styles.cashHint, { color: palette.textMuted }]}>{t("profile.cashItemsHeld")}: {cashSummary.heldCount}</Text>
          </View>

          <View style={[styles.cashCell, { backgroundColor: palette.backgroundSoft, borderColor: palette.border }]}>
            <Text style={[styles.cashLabel, { color: palette.textMuted }]}>{t("profile.cashToCollect")}</Text>
            <Text style={[styles.cashValue, { color: palette.text }]}>{formatMoney(cashSummary.expectedAmount, locale)}</Text>
            <Text style={[styles.cashHint, { color: palette.textMuted }]}>{t("profile.cashItemsExpected")}: {cashSummary.expectedCount}</Text>
          </View>
        </View>
      </View>

      <Pressable style={[styles.logoutBtn, { backgroundColor: palette.danger }]} onPress={onLogout}>
        <Ionicons name="log-out-outline" size={16} color="#FFFFFF" />
        <Text style={styles.logoutText}>{t("profile.logout")}</Text>
      </Pressable>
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
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    overflow: "hidden",
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 23,
    fontWeight: "900",
  },
  heroName: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "900",
  },
  heroEmail: {
    color: "rgba(229, 240, 255, 0.92)",
    marginTop: 2,
    fontSize: 12,
  },
  rolePill: {
    marginTop: 8,
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  roleText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  liveChipWrap: {
    alignSelf: "flex-start",
  },
  liveChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: "800",
    overflow: "hidden",
  },
  liveChipOn: {
    backgroundColor: "rgba(93, 250, 171, 0.18)",
    color: "#D0FFE8",
  },
  liveChipOff: {
    backgroundColor: "rgba(255, 140, 180, 0.16)",
    color: "#FFE0EB",
  },
  heroStatsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    backgroundColor: "rgba(255,255,255,0.09)",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  heroStat: {
    flex: 1,
    gap: 2,
  },
  heroStatLabel: {
    color: "rgba(227, 239, 255, 0.9)",
    fontSize: 11,
    fontWeight: "600",
  },
  heroStatValue: {
    color: "#FFFFFF",
    fontWeight: "900",
    fontSize: 17,
  },
  heroDivider: {
    width: 1,
    backgroundColor: "rgba(255,255,255,0.24)",
    marginHorizontal: 12,
  },
  section: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  sectionTitle: {
    fontWeight: "900",
    fontSize: 16,
  },
  sectionHint: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: -2,
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 4,
  },
  rowIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  rowValue: {
    marginTop: 1,
    fontSize: 14,
    fontWeight: "900",
  },
  liveRow: {
    marginTop: 2,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: "rgba(143,174,238,0.18)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  liveLeft: {
    flex: 1,
  },
  liveHint: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "800",
  },
  cashRow: {
    flexDirection: "row",
    gap: 10,
  },
  cashCell: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    gap: 2,
  },
  cashLabel: {
    fontSize: 11,
    fontWeight: "700",
  },
  cashValue: {
    fontSize: 18,
    fontWeight: "900",
  },
  cashHint: {
    fontSize: 11,
  },
  logoutBtn: {
    marginTop: 4,
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  logoutText: {
    color: "#FFFFFF",
    fontWeight: "900",
    fontSize: 16,
  },
});
