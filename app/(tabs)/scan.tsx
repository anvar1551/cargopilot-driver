"use client";

import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import * as React from "react";
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { fetchOrderById, resolveDriverOrderFromToken } from "@/lib/orders";
import { useI18n } from "@/components/i18n/I18nProvider";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import { getStatusLabel } from "@/lib/i18n/labels";

function normalizeScannedToken(raw: string) {
  const clean = String(raw ?? "").trim();
  if (!clean) return "";

  if (/^https?:\/\//i.test(clean)) {
    try {
      const url = new URL(clean);
      const chunks = url.pathname.split("/").filter(Boolean);
      const orderIndex = chunks.findIndex((x) => x.toLowerCase() === "orders");
      if (orderIndex >= 0 && chunks[orderIndex + 1]) return chunks[orderIndex + 1];
    } catch {
      return clean;
    }
  }
  return clean;
}

export default function ScanScreen() {
  const { t } = useI18n();
  const { palette, resolvedTheme } = useAppTheme();
  const [permission, requestPermission] = useCameraPermissions();

  const [manualToken, setManualToken] = React.useState("");
  const [scanToken, setScanToken] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const scanLockRef = React.useRef(false);
  const scanAnim = React.useRef(new Animated.Value(0)).current;
  const fadeAnim = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanAnim, {
          toValue: 1,
          duration: 1350,
          useNativeDriver: true,
        }),
        Animated.timing(scanAnim, {
          toValue: 0,
          duration: 1350,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [scanAnim]);

  React.useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 360,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  const resolveQuery = useQuery({
    queryKey: ["scan-resolve", scanToken],
    queryFn: () => resolveDriverOrderFromToken(String(scanToken)),
    enabled: !!scanToken && modalOpen,
    retry: false,
  });

  const resolvedOrderId = (resolveQuery.data as any)?.id as string | undefined;

  const orderQuery = useQuery({
    queryKey: ["scan-order", resolvedOrderId],
    queryFn: () => fetchOrderById(String(resolvedOrderId)),
    enabled: !!resolvedOrderId && modalOpen,
    retry: false,
  });

  const order = (orderQuery.data as any)?.order ?? orderQuery.data;

  const openOrderModal = (token: string) => {
    const parsed = normalizeScannedToken(token);
    if (!parsed) return;
    setScanToken(parsed);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setScanToken(null);
    setManualToken("");
    scanLockRef.current = false;
  };

  const handleRefresh = React.useCallback(async () => {
    if (!modalOpen || !scanToken) return;
    setRefreshing(true);
    try {
      await resolveQuery.refetch();
      if (resolvedOrderId) await orderQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [modalOpen, orderQuery, resolveQuery, resolvedOrderId, scanToken]);

  const isDark = resolvedTheme === "dark";
  const heroBg = isDark ? "rgba(12, 26, 58, 0.86)" : "rgba(38, 98, 214, 0.94)";
  const cardBg = isDark ? "rgba(15, 26, 52, 0.7)" : "rgba(255,255,255,0.82)";
  const frameBg = isDark ? "#050B1A" : "#071021";

  if (!permission) {
    return (
      <View style={[styles.center, { backgroundColor: palette.background }]}>
        <Text style={[styles.title, { color: palette.text }]}>{t("tabs.scan")}</Text>
        <Text style={[styles.subtitle, { color: palette.textMuted }]}>{t("scan.loadingPermission")}</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: palette.background }]}>
        <Text style={[styles.title, { color: palette.text }]}>{t("scan.titleNoPermission")}</Text>
        <Text style={[styles.subtitle, { color: palette.textMuted }]}>{t("scan.subtitleNoPermission")}</Text>

        <Pressable style={[styles.primaryBtn, { backgroundColor: palette.primary }]} onPress={requestPermission}>
          <Text style={styles.primaryBtnText}>{t("scan.enableCamera")}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <Animated.View
        style={[
          styles.heroCard,
          { backgroundColor: heroBg, borderColor: palette.border, opacity: fadeAnim },
        ]}
      >
        <View style={[styles.heroOrbA, { backgroundColor: "rgba(255,255,255,0.16)" }]} />
        <View style={[styles.heroOrbB, { backgroundColor: "rgba(97, 242, 217, 0.14)" }]} />

        <View style={styles.heroTop}>
          <Text style={styles.heroLabel}>{t("scan.title")}</Text>
          <View style={styles.heroPill}>
            <Ionicons name="flash-outline" size={12} color="#FFFFFF" />
            <Text style={styles.heroPillText}>Live</Text>
          </View>
        </View>
        <Text style={styles.heroSubtitle}>{t("scan.subtitle")}</Text>
      </Animated.View>

      <View style={[styles.manualCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
        <View style={styles.manualHead}>
          <View style={[styles.manualIconWrap, { backgroundColor: palette.primarySoft }]}>
            <Ionicons name="keypad-outline" size={14} color={palette.primary} />
          </View>
          <Text style={[styles.manualTitle, { color: palette.text }]}>{t("scan.manualInput")}</Text>
        </View>

        <View style={styles.inputRow}>
          <Ionicons name="create-outline" size={16} color={palette.textMuted} />
          <TextInput
            value={manualToken}
            onChangeText={setManualToken}
            placeholder={t("scan.inputPlaceholder")}
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.text }]}
            autoCapitalize="none"
          />
          <Pressable style={[styles.openBtn, { backgroundColor: palette.primary }]} onPress={() => openOrderModal(manualToken)}>
            <Text style={styles.openBtnText}>{t("scan.open")}</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.cameraCard, { borderColor: "rgba(131,174,255,0.25)", backgroundColor: frameBg }]}>
        <View style={styles.cameraTopBar}>
          <View style={styles.cameraTopLeft}>
            <Ionicons name="scan-outline" size={14} color="rgba(255,255,255,0.92)" />
            <Text style={styles.cameraTopText}>Smart frame</Text>
          </View>
          <Ionicons name="sparkles-outline" size={14} color="rgba(255,255,255,0.92)" />
        </View>

        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{
            barcodeTypes: ["qr", "code128", "code39", "ean13", "ean8"],
          }}
          onBarcodeScanned={(result: { data?: string | null }) => {
            if (scanLockRef.current) return;
            scanLockRef.current = true;
            const raw = result?.data ?? "";
            openOrderModal(raw);
          }}
        />

        <View style={styles.overlay}>
          <View style={styles.scanFrame} />
          <View style={styles.frameCornerTopLeft} />
          <View style={styles.frameCornerTopRight} />
          <View style={styles.frameCornerBottomLeft} />
          <View style={styles.frameCornerBottomRight} />
          <Animated.View
            style={[
              styles.scanGuideLine,
              {
                transform: [
                  {
                    translateY: scanAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-56, 56],
                    }),
                  },
                ],
              },
            ]}
          />
          <Text style={styles.overlayText}>{t("scan.alignFrame")}</Text>
        </View>
      </View>

      <Modal transparent animationType="slide" visible={modalOpen} onRequestClose={closeModal}>
        <Pressable style={styles.backdrop} onPress={closeModal} />
        <View style={[styles.sheet, { backgroundColor: palette.backgroundSoft, borderColor: palette.border }]}>
          <View style={styles.sheetHandle} />
          <Text style={[styles.sheetTitle, { color: palette.text }]}>{t("scan.resultTitle")}</Text>
          <Text style={[styles.sheetSubtitle, { color: palette.textMuted }]}>
            {scanToken ? t("scan.token", { value: scanToken }) : ""}
          </Text>

          {resolveQuery.isLoading || (resolveQuery.data && orderQuery.isLoading) ? (
            <View style={{ paddingVertical: 20 }}>
              <ActivityIndicator />
              <Text style={[styles.sheetSubtitle, { marginTop: 10, color: palette.textMuted }]}>
                {t("scan.loadingOrder")}
              </Text>
            </View>
          ) : !resolveQuery.data ? (
            <View style={[styles.errorBox, { borderColor: "#F7A8C5" }]}>
              <Text style={styles.errorTitle}>{t("scan.orderNotFound")}</Text>
              <Text style={styles.errorText}>{t("scan.orderNotFoundBody")}</Text>
              <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                <Pressable style={[styles.secondaryBtnWide, { borderColor: palette.border }]} onPress={() => resolveQuery.refetch()}>
                  <Text style={[styles.secondaryBtnText, { color: palette.text }]}>{t("common.retry")}</Text>
                </Pressable>
                <Pressable style={styles.ghostBtnWide} onPress={closeModal}>
                  <Text style={styles.ghostBtnText}>{t("common.close")}</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <>
              <View style={[styles.summaryCard, { backgroundColor: cardBg, borderColor: palette.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>{t("scan.status")}</Text>
                  <View style={[styles.pill, { backgroundColor: palette.primary }]}>
                    <Text style={styles.pillText}>{getStatusLabel(order?.status, t)}</Text>
                  </View>
                </View>

                <Text style={[styles.routeText, { color: palette.text }]} numberOfLines={2}>
                  {order?.pickupAddress} {" -> "} {order?.dropoffAddress}
                </Text>
                <Text style={[styles.metaText, { color: palette.textMuted }]} numberOfLines={1}>
                  {t("scan.customer", { value: order?.customer?.email ?? t("common.none") })}
                </Text>
              </View>

              <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                <Pressable
                  style={[styles.secondaryBtnWide, { borderColor: palette.border }]}
                  onPress={() => {
                    const id = String(resolvedOrderId ?? "");
                    if (!id) return;
                    closeModal();
                    router.push({ pathname: "/orders/[id]", params: { id } });
                  }}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.text }]}>{t("common.openDetails")}</Text>
                </Pressable>

                <Pressable style={styles.ghostBtnWide} onPress={closeModal}>
                  <Text style={styles.ghostBtnText}>{t("common.close")}</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    padding: 16,
    justifyContent: "center",
  },
  content: {
    padding: 16,
    paddingBottom: 96,
    gap: 12,
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 16,
    overflow: "hidden",
    gap: 6,
  },
  heroOrbA: {
    position: "absolute",
    width: 130,
    height: 130,
    borderRadius: 999,
    right: -30,
    top: -40,
  },
  heroOrbB: {
    position: "absolute",
    width: 88,
    height: 88,
    borderRadius: 999,
    left: -18,
    bottom: -22,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heroLabel: {
    color: "#FFFFFF",
    fontWeight: "900",
    fontSize: 26,
  },
  heroPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    backgroundColor: "rgba(255,255,255,0.13)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  heroPillText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  heroSubtitle: {
    color: "rgba(233, 243, 255, 0.94)",
    fontSize: 13,
    lineHeight: 18,
  },
  title: {
    fontSize: 30,
    fontWeight: "900",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
  },
  manualCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
    gap: 10,
  },
  manualHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  manualIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  manualTitle: {
    fontWeight: "800",
    fontSize: 13,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
  },
  openBtn: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  openBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 12,
  },
  cameraCard: {
    marginTop: 4,
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 1,
    minHeight: 360,
  },
  cameraTopBar: {
    position: "absolute",
    zIndex: 4,
    top: 10,
    left: 10,
    right: 10,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.28)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cameraTopLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cameraTopText: {
    color: "rgba(255,255,255,0.95)",
    fontSize: 11,
    fontWeight: "800",
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  scanFrame: {
    width: "82%",
    maxWidth: 320,
    height: 170,
    borderRadius: 28,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.92)",
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  frameCornerTopLeft: {
    position: "absolute",
    width: 28,
    height: 28,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderColor: "#FFFFFF",
    left: "12.3%",
    top: "39.5%",
    borderTopLeftRadius: 12,
  },
  frameCornerTopRight: {
    position: "absolute",
    width: 28,
    height: 28,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderColor: "#FFFFFF",
    right: "12.3%",
    top: "39.5%",
    borderTopRightRadius: 12,
  },
  frameCornerBottomLeft: {
    position: "absolute",
    width: 28,
    height: 28,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderColor: "#FFFFFF",
    left: "12.3%",
    top: "57.8%",
    borderBottomLeftRadius: 12,
  },
  frameCornerBottomRight: {
    position: "absolute",
    width: 28,
    height: 28,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderColor: "#FFFFFF",
    right: "12.3%",
    top: "57.8%",
    borderBottomRightRadius: 12,
  },
  scanGuideLine: {
    position: "absolute",
    width: "64%",
    maxWidth: 240,
    height: 3,
    borderRadius: 999,
    backgroundColor: "rgba(64, 175, 255, 0.96)",
    shadowColor: "#40AFFF",
    shadowOpacity: 0.88,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  overlayText: {
    color: "rgba(255,255,255,0.92)",
    fontWeight: "700",
  },
  primaryBtn: {
    marginTop: 14,
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 16,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 48,
    height: 5,
    borderRadius: 999,
    backgroundColor: "#CBD5E1",
    marginBottom: 10,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: "900",
  },
  sheetSubtitle: {
    marginTop: 4,
    fontSize: 13,
  },
  summaryCard: {
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  kpiLabel: {
    fontWeight: "800",
  },
  pill: {
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  pillText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 12,
  },
  routeText: {
    fontWeight: "800",
  },
  metaText: {
    fontSize: 13,
  },
  secondaryBtnWide: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  secondaryBtnText: {
    fontWeight: "800",
  },
  ghostBtnWide: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#DCE7FF",
    alignItems: "center",
    justifyContent: "center",
  },
  ghostBtnText: {
    color: "#1E3A8A",
    fontWeight: "800",
  },
  errorBox: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    backgroundColor: "#FFFFFF",
  },
  errorTitle: {
    fontWeight: "900",
    color: "#B3235A",
  },
  errorText: {
    marginTop: 4,
    color: "#8A1F47",
    lineHeight: 18,
  },
});
