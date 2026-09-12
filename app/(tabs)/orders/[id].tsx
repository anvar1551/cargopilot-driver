"use client";

import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as React from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useI18n } from "@/components/i18n/I18nProvider";
import DeliveryConfirmationCard from "@/components/delivery/DeliveryConfirmationCard";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import { formatApiError } from "@/lib/api";
import { getDeliveryConfirmation } from "@/lib/deliveryConfirmations";
import {
  getCashKindLabel,
  getCashStatusLabel,
  getNavigationAppLabel,
  getReasonLabel,
  getServiceTypeLabel,
  getStatusLabel,
} from "@/lib/i18n/labels";
import {
  getOrderNavigationTarget,
  getPreferredNavigationApp,
  type NavigationAppPreference,
  openOrderNavigation,
} from "@/lib/navigation";
import {
  canDriverCollectCashCollection,
  collectDriverOrderCash,
  fetchOrderById,
  getDriverActiveCashStage,
  getDriverCashCollectionStage,
  getDriverOrderActiveDueCollections,
  getDriverOrderCashCollections,
  getDriverStatusCashDueAmount,
  summarizeDriverOrderCashStage,
  type OrderStatus,
  updateDriverOrderStatus,
} from "@/lib/orders";
import { useAdaptiveRefetchInterval } from "@/lib/queryPolicy";

type ReasonKind = "pickup" | "delivery" | "return";

type DriverAction = {
  label: string;
  nextStatus: OrderStatus;
  tone?: "primary" | "neutral" | "danger";
  reasonKind?: ReasonKind;
};

type TranslateValues = Record<string, string | number>;
type Translator = (key: string, values?: TranslateValues) => string;
type DetailsTabKey = "overview" | "finance" | "proofs" | "contacts" | "tracking";

const REASON_OPTIONS: Record<ReasonKind, string[]> = {
  pickup: [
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
    "OTHER",
  ],
  delivery: [
    "BAD_RECIPIENT_ADDRESS",
    "RECIPIENT_NOT_AVAILABLE",
    "RECIPIENT_MOBILE_OFF",
    "RECIPIENT_MOBILE_WRONG",
    "RECIPIENT_MOBILE_NO_RESPONSE",
    "OUT_OF_DELIVERY_AREA",
    "UNABLE_TO_ACCESS_RECIPIENT_PREMISES",
    "DELIVERY_DELAY_LATE_BOOKING",
    "NO_TIME_FOR_DELIVERY",
    "NO_CAPACITY_DELIVERY",
    "COD_NOT_READY",
    "RECIPIENT_REFUSED",
    "RECIPIENT_WANTS_INSPECT",
    "BAD_WEATHER_DELIVERY",
    "OTHER",
  ],
  return: ["TO_BE_RETURNED", "RETURNED_TO_ORIGIN", "DRIVER_CANCELLED", "OTHER"],
};

const PICKUP_REASON_CODES = new Set(REASON_OPTIONS.pickup);

const ACTIONS_BY_STATUS: Partial<Record<string, DriverAction[]>> = {
  assigned: [{ label: "orderDetails.actions.startPickup", nextStatus: "pickup_in_progress", tone: "primary" }],
  pickup_in_progress: [
    { label: "orderDetails.actions.markPickedUp", nextStatus: "picked_up", tone: "primary" },
    {
      label: "orderDetails.actions.pickupIssue",
      nextStatus: "exception",
      reasonKind: "pickup",
      tone: "danger",
    },
  ],
  at_warehouse: [{ label: "orderDetails.actions.outForDelivery", nextStatus: "out_for_delivery", tone: "primary" }],
  out_for_delivery: [
    { label: "orderDetails.actions.delivered", nextStatus: "delivered", tone: "primary" },
    {
      label: "orderDetails.actions.deliveryFailed",
      nextStatus: "exception",
      reasonKind: "delivery",
      tone: "danger",
    },
    {
      label: "orderDetails.actions.returnStarted",
      nextStatus: "return_in_progress",
      reasonKind: "return",
      tone: "danger",
    },
  ],
};

const DETAILS_TABS: { key: DetailsTabKey; icon: keyof typeof Ionicons.glyphMap; labelKey: string }[] = [
  { key: "overview", icon: "sparkles-outline", labelKey: "orderDetails.currentStatus" },
  { key: "finance", icon: "cash-outline", labelKey: "orderDetails.cashCollection" },
  { key: "proofs", icon: "checkmark-done-circle-outline", labelKey: "orderDetails.confirmationsTab" },
  { key: "contacts", icon: "call-outline", labelKey: "orderDetails.contacts" },
  { key: "tracking", icon: "time-outline", labelKey: "orderDetails.tracking" },
];

function getExceptionRetryAction(reasonCode?: string | null): DriverAction {
  if (reasonCode && PICKUP_REASON_CODES.has(reasonCode)) {
    return {
      label: "orderDetails.actions.retryPickup",
      nextStatus: "pickup_in_progress",
      tone: "neutral",
    };
  }

  return {
    label: "orderDetails.actions.retryDelivery",
    nextStatus: "out_for_delivery",
    tone: "neutral",
  };
}

function isCompleteProof(record: {
  photoUri?: string | null;
  signaturePaths?: string[] | null;
  signedBy?: string | null;
} | null | undefined) {
  return Boolean(
    record?.photoUri &&
      Array.isArray(record?.signaturePaths) &&
      record.signaturePaths.length > 0 &&
      String(record?.signedBy ?? "").trim(),
  );
}

function formatDate(value?: string | null, locale?: string) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString(locale);
}

function formatMoney(value?: number | null, currency?: string | null, locale?: string) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "-";
  const code = String(currency ?? "").trim().toUpperCase() || "EUR";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

function statusBadgeStyle(status: string) {
  if (status === "delivered") return { bg: "#DCFCE7", fg: "#166534", border: "#86EFAC" };
  if (status === "exception" || status === "cancelled" || status === "returned") {
    return { bg: "#FEE2E2", fg: "#991B1B", border: "#FCA5A5" };
  }
  if (status === "out_for_delivery") {
    return { bg: "#DBEAFE", fg: "#1D4ED8", border: "#93C5FD" };
  }
  return { bg: "#EEF2FF", fg: "#3730A3", border: "#C7D2FE" };
}

function actionToneStyle(tone: DriverAction["tone"]) {
  if (tone === "danger") return { bg: "#7F1D1D", fg: "#FFFFFF", border: "#991B1B" };
  if (tone === "neutral") return { bg: "#111827", fg: "#FFFFFF", border: "#111827" };
  return { bg: "#2563EB", fg: "#FFFFFF", border: "#1D4ED8" };
}

function cleanPhone(value?: string | null) {
  return String(value ?? "").trim();
}

function prettyContactName(name?: string | null, fallback?: string) {
  const clean = String(name ?? "").trim();
  return clean || fallback || "-";
}

function getAssignmentCycleLabel(type: string | null | undefined, t: Translator) {
  const value = String(type ?? "").trim().toLowerCase();
  if (!value) return t("common.none");
  const key = `orderDetails.assignmentCycle.${value}`;
  const translated = t(key);
  return translated === key ? value : translated;
}

function getTrackingActorLabel(event: any, t: Translator) {
  const name = String(event?.actor?.name ?? "").trim();
  if (name) return name;
  const email = String(event?.actor?.email ?? "").trim();
  if (email) return email;
  return t("orderDetails.systemActor");
}

function getTrackingHeadline(event: any, order: any, t: Translator) {
  const note = String(event?.note ?? "").trim();
  const assignedMatch = /^Driver assigned \(([^)]+)\) to .+$/i.exec(note);

  if (assignedMatch) {
    return t("orderDetails.trackingAssignedDriver", {
      value: prettyContactName(order?.assignedDriver?.name, t("common.none")),
      cycle: getAssignmentCycleLabel(assignedMatch[1], t),
    });
  }

  if (event?.status) {
    return t("orderDetails.trackingStatusChanged", {
      status: getStatusLabel(event.status, t),
    });
  }

  return t("orderDetails.trackingUpdated");
}

function getTrackingNote(event: any, t: Translator) {
  if (event?.reasonCode) {
    return t("orderDetails.reasonLabel", {
      value: getReasonLabel(event.reasonCode, t),
    });
  }

  const note = String(event?.note ?? "").trim();
  if (!note) return null;
  if (/^Driver assigned \([^)]+\) to .+$/i.test(note)) return null;
  if (/^Updated from driver app:/i.test(note)) return null;
  return note;
}

export default function DriverOrderDetails() {
  const { locale, t } = useI18n();
  const { palette, resolvedTheme } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pendingAction, setPendingAction] = React.useState<DriverAction | null>(null);
  const [reasonModalOpen, setReasonModalOpen] = React.useState(false);
  const [cashModalOpen, setCashModalOpen] = React.useState(false);
  const [pendingCashCollection, setPendingCashCollection] = React.useState<any | null>(null);
  const [cashAmountInput, setCashAmountInput] = React.useState("");
  const [cashNoteInput, setCashNoteInput] = React.useState("");
  const [refreshing, setRefreshing] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<DetailsTabKey>("overview");
  const [proofAutoOpenToken, setProofAutoOpenToken] = React.useState<{
    stage: "pickup" | "delivery";
    token: number;
  } | null>(null);
  const [preferredNavigationApp, setPreferredNavigationApp] =
    React.useState<NavigationAppPreference>("system");
  const refetchInterval = useAdaptiveRefetchInterval(120_000, { enabled: !!id });

  const isDark = resolvedTheme === "dark";
  const pageBg = palette.background;
  const cardBg = isDark ? "rgba(17, 28, 52, 0.72)" : "#FFFFFF";
  const cardSoftBg = isDark ? "rgba(10, 18, 37, 0.66)" : "#F8FAFC";
  const heroBg = isDark ? "rgba(10, 23, 53, 0.88)" : "#111827";
  const borderColor = palette.border;

  React.useEffect(() => {
    void getPreferredNavigationApp().then(setPreferredNavigationApp);
  }, []);

  const orderQuery = useQuery({
    queryKey: ["driver-order", id],
    queryFn: () => fetchOrderById(String(id)),
    enabled: !!id,
    refetchInterval,
    refetchIntervalInBackground: false,
  });

  useFocusEffect(
    React.useCallback(() => {
      if (id) {
        orderQuery.refetch();
      }
    }, [id, orderQuery]),
  );

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await orderQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [orderQuery]);

  const order = (orderQuery.data as any)?.order ?? orderQuery.data;
  const currentStatus = String(order?.status ?? "");
  const statusStyle = statusBadgeStyle(currentStatus);
  const navigationTarget = getOrderNavigationTarget(order);
  const actions =
    currentStatus === "exception"
      ? [getExceptionRetryAction(order?.lastExceptionReason)]
      : (ACTIONS_BY_STATUS[currentStatus] ?? []);
  const noActionMessage =
    currentStatus === "picked_up"
      ? t("orderDetails.pickupComplete")
      : t("orderDetails.noAction");

  const tracking = React.useMemo(() => {
    const list =
      (order?.trackingEvents as any[] | undefined) ??
      (order?.tracking as any[] | undefined) ??
      [];
    return [...list].sort((a, b) => {
      const ta = new Date(a?.timestamp ?? 0).getTime();
      const tb = new Date(b?.timestamp ?? 0).getTime();
      return tb - ta;
    });
  }, [order]);

  const cashCollections = React.useMemo(
    () => getDriverOrderCashCollections(order),
    [order],
  );
  const pickupCashSummary = React.useMemo(
    () => summarizeDriverOrderCashStage(order, "pickup"),
    [order],
  );
  const deliveryCashSummary = React.useMemo(
    () => summarizeDriverOrderCashStage(order, "delivery"),
    [order],
  );
  const activeCashStage = React.useMemo(
    () => getDriverActiveCashStage(currentStatus),
    [currentStatus],
  );
  const activeCashSummary = React.useMemo(
    () =>
      activeCashStage === "pickup"
        ? pickupCashSummary
        : activeCashStage === "delivery"
          ? deliveryCashSummary
          : null,
    [activeCashStage, pickupCashSummary, deliveryCashSummary],
  );
  const activeDueCollections = React.useMemo(
    () => getDriverOrderActiveDueCollections(order),
    [order],
  );
  const showPickupProofSection = React.useMemo(() => {
    if (currentStatus === "assigned" || currentStatus === "pickup_in_progress" || currentStatus === "picked_up") {
      return true;
    }
    if (currentStatus === "exception") {
      return PICKUP_REASON_CODES.has(String(order?.lastExceptionReason ?? ""));
    }
    return false;
  }, [currentStatus, order?.lastExceptionReason]);

  const statusMutation = useMutation({
    mutationFn: ({ action, reasonCode }: { action: DriverAction; reasonCode?: string }) =>
      updateDriverOrderStatus({
        orderId: String(order?.id ?? id ?? ""),
        status: action.nextStatus,
        reasonCode,
        note: reasonCode
          ? `Updated from driver app: ${action.nextStatus} (${reasonCode})`
          : `Updated from driver app: ${action.nextStatus}`,
      }),
    onSuccess: async (_data, variables) => {
      setPendingAction(null);
      setReasonModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["driver-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["driver-home-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["driver-profile-cash"] }),
        queryClient.invalidateQueries({ queryKey: ["driver-order", id] }),
      ]);
      if (variables.action.nextStatus === "at_warehouse") {
        router.replace("/orders");
        return;
      }
      orderQuery.refetch();
    },
  });

  const cashMutation = useMutation({
    mutationFn: async (payload: {
      kind: "cod" | "service_charge";
      amount?: number | null;
      note?: string | null;
    }) =>
      collectDriverOrderCash({
        orderId: String(order?.id ?? id ?? ""),
        kind: payload.kind,
        amount: payload.amount ?? null,
        note: payload.note ?? null,
      }),
    onSuccess: async (_data, variables) => {
      const kindLabel = getCashKindLabel(variables.kind, t);
      setCashModalOpen(false);
      setPendingCashCollection(null);
      setCashAmountInput("");
      setCashNoteInput("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["driver-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["driver-home-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["driver-profile-cash"] }),
        queryClient.invalidateQueries({ queryKey: ["driver-order", id] }),
      ]);
      await orderQuery.refetch();
      Alert.alert(t("common.open"), t("orderDetails.cashCollected", { kind: kindLabel }));
    },
    onError: (error: any) => {
      Alert.alert(
        t("orderDetails.collectCash"),
        formatApiError(error) || t("orderDetails.cashCollectFailed"),
      );
    },
  });

  const confirmAction = (action: DriverAction, reasonCode?: string) => {
    const baseBody = reasonCode
      ? t("orderDetails.confirmBodyReason", {
        status: getStatusLabel(action.nextStatus, t),
        reason: getReasonLabel(reasonCode, t).toLowerCase(),
      })
      : t("orderDetails.confirmBody", {
        status: getStatusLabel(action.nextStatus, t),
      });

    const pickupWarning =
      action.nextStatus === "picked_up" && pickupCashSummary.dueAmount > 0
        ? t("orderDetails.confirmCashWarning", {
          amount: formatMoney(pickupCashSummary.dueAmount, order?.currency, locale),
        })
        : null;
    const deliveryWarning =
      (action.nextStatus === "out_for_delivery" || action.nextStatus === "delivered") &&
        deliveryCashSummary.dueAmount > 0
        ? t("orderDetails.confirmCashWarning", {
          amount: formatMoney(deliveryCashSummary.dueAmount, order?.currency, locale),
        })
        : null;
    const cashWarning = pickupWarning ?? deliveryWarning;

    Alert.alert(
      t("orderDetails.confirmTitle"),
      cashWarning ? `${baseBody}\n\n${cashWarning}` : baseBody,
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("orderDetails.update"),
          style: "default",
          onPress: () => statusMutation.mutate({ action, reasonCode }),
        },
      ],
    );
  };

  const runAction = async (action: DriverAction) => {
    if (statusMutation.isPending) return;

    const targetOrderId = String(order?.id ?? id ?? "").trim();
    if (!targetOrderId) return;

    const dueBeforeTransition = getDriverStatusCashDueAmount(order, action.nextStatus);
    if (dueBeforeTransition > 0) {
      Alert.alert(
        t("orderDetails.collectCash"),
        t("orderDetails.mustCollectBeforeStatus", {
          amount: formatMoney(dueBeforeTransition, order?.currency, locale),
          status: getStatusLabel(action.nextStatus, t),
        }),
      );
      return;
    }

    if (action.nextStatus === "picked_up") {
      Alert.alert(
        t("orderDetails.pickupConfirmationPromptTitle"),
        t("orderDetails.pickupConfirmationPromptBody"),
        [
          { text: t("orderDetails.skipNow"), style: "cancel", onPress: () => confirmAction(action) },
          {
            text: t("orderDetails.captureNow"),
            onPress: () => {
              setActiveTab("proofs");
              setProofAutoOpenToken({ stage: "pickup", token: Date.now() });
            },
          },
        ],
      );
      return;
    }

    if (action.nextStatus === "delivered") {
      const deliveryProof = await getDeliveryConfirmation(targetOrderId, "delivery");
      if (!isCompleteProof(deliveryProof)) {
        Alert.alert(
          t("orderDetails.deliveryProof"),
          t("orderDetails.deliveryProofRequiredBeforeComplete"),
          [
            { text: t("common.cancel"), style: "cancel" },
            {
              text: t("orderDetails.captureNow"),
              onPress: () => {
                setActiveTab("proofs");
                setProofAutoOpenToken({ stage: "delivery", token: Date.now() });
              },
            },
          ],
        );
        return;
      }
    }
    if (action.reasonKind) {
      setPendingAction(action);
      setReasonModalOpen(true);
      return;
    }
    confirmAction(action);
  };

  const handleReasonSelect = (reasonCode: string) => {
    if (!pendingAction) return;
    setReasonModalOpen(false);
    confirmAction(pendingAction, reasonCode);
  };

  const openCashModal = (collection: any) => {
    setPendingCashCollection(collection);
    setCashAmountInput(String(collection?.collectedAmount ?? collection?.expectedAmount ?? ""));
    setCashNoteInput("");
    setCashModalOpen(true);
  };

  const submitCashCollection = () => {
    if (cashMutation.isPending) return;
    const kind = String(pendingCashCollection?.kind ?? "").toLowerCase();
    if (kind !== "cod" && kind !== "service_charge") return;
    const normalizedKind = kind as "cod" | "service_charge";

    const raw = cashAmountInput.replace(",", ".").trim();
    const parsedAmount = raw ? Number(raw) : pendingCashCollection?.expectedAmount ?? null;
    if (parsedAmount != null && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      Alert.alert(t("orderDetails.collectCash"), t("orderDetails.amountInputPlaceholder"));
      return;
    }

    cashMutation.mutate({
      kind: normalizedKind,
      amount: parsedAmount,
      note: cashNoteInput.trim() || null,
    });
  };

  const callPhone = async (rawPhone?: string | null, label?: string) => {
    const phone = cleanPhone(rawPhone);
    if (!phone) {
      Alert.alert(
        t("orderDetails.phoneUnavailableTitle"),
        t("orderDetails.phoneUnavailableBody", { label: label ?? t("common.none") }),
      );
      return;
    }

    try {
      await Linking.openURL(`tel:${phone}`);
    } catch {
      Alert.alert(
        t("orderDetails.callFailedTitle"),
        t("orderDetails.callFailedBody", { phone }),
      );
    }
  };

  const navigateOrder = async () => {
    try {
      const target = await openOrderNavigation(order, preferredNavigationApp);
      Alert.alert(
        t("navigation.openedTitle"),
        `${getNavigationAppLabel(preferredNavigationApp, t)}: ${t(`navigation.target.${target.label}`)}.`,
      );
    } catch (error) {
      Alert.alert(
        t("navigation.unavailableTitle"),
        error instanceof Error
          ? t(error.message)
          : t("navigation.unavailableBody"),
      );
    }
  };

  if (orderQuery.isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: pageBg }]}>
        <ActivityIndicator />
        <Text style={[styles.loadingText, { color: palette.textMuted }]}>{t("orderDetails.loading")}</Text>
      </View>
    );
  }

  if (!order) {
    return (
      <View style={[styles.container, { backgroundColor: pageBg }]}>
        <Pressable onPress={() => router.back()} style={[styles.iconButton, { backgroundColor: cardBg, borderColor }]}>
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </Pressable>

        <View style={[styles.errorCard, { backgroundColor: cardBg, borderColor: "#FCA5A5" }]}>
          <Text style={styles.errorTitle}>{t("orderDetails.notFound")}</Text>
          <Text style={[styles.errorSub, { color: isDark ? "#FECACA" : "#7F1D1D" }]}>{t("orderDetails.notFoundBody")}</Text>
        </View>
      </View>
    );
  }

  const orderLabel = order.orderNumber
    ? t("orderDetails.orderNumber", { value: order.orderNumber })
    : t("orderDetails.shipmentDetails");
  const senderPhone = cleanPhone(order.senderPhone);
  const receiverPhone = cleanPhone(order.receiverPhone);
  const customerPhone = cleanPhone(
    order.customerEntity?.phone ?? order.customer?.phone ?? null,
  );
  const reasonOptions = pendingAction?.reasonKind
    ? REASON_OPTIONS[pendingAction.reasonKind]
    : [];

  return (
    <View style={[styles.container, { backgroundColor: pageBg }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={[styles.iconButton, { backgroundColor: cardBg, borderColor }]}>
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </Pressable>

        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: palette.text }]}>{t("orderDetails.title")}</Text>
          <Text style={[styles.subTitle, { color: palette.textMuted }]}>{orderLabel}</Text>
        </View>

        <Pressable
          onPress={handleRefresh}
          style={[styles.iconButton, { backgroundColor: cardBg, borderColor }]}
          disabled={refreshing}
        >
          <Ionicons
            name="refresh"
            size={20}
            color={refreshing ? "#9CA3AF" : palette.text}
          />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 110, gap: 12 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      >
        <View style={[styles.heroCard, { backgroundColor: heroBg, borderColor }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.heroTitle, { color: "#E5E7EB" }]}>{t("orderDetails.currentStatus")}</Text>
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: statusStyle.bg,
                  borderColor: statusStyle.border,
                },
              ]}
            >
              <Text style={[styles.statusPillText, { color: statusStyle.fg }]}>
                {getStatusLabel(order.status, t)}
              </Text>
            </View>
          </View>

          <Text style={styles.route} numberOfLines={2}>
            {order.pickupAddress}
            {" -> "}
            {order.dropoffAddress}
          </Text>
          <Text style={[styles.heroMeta, { color: "#D1D5DB" }]}>
            {t("orderDetails.orderNumber", { value: order.orderNumber ?? t("common.none") })}
          </Text>
          <Text style={[styles.heroMeta, { color: "#D1D5DB" }]}>
            {t("orderDetails.customer", { value: order.customer?.email ?? t("common.none") })}
          </Text>

          {navigationTarget ? (
            <Pressable style={styles.navigateHeroBtn} onPress={navigateOrder}>
              <Ionicons name="navigate" size={16} color="#0F172A" />
              <View style={{ flex: 1 }}>
                <Text style={styles.navigateHeroTitle}>
                  {t("orderDetails.navigateTo", {
                    value: t(`navigation.target.${navigationTarget.label}`),
                  })}
                </Text>
                <Text style={styles.navigateHeroSubtitle} numberOfLines={1}>
                  {navigationTarget.address}
                </Text>
              </View>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.tabsRow}>
          {DETAILS_TABS.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={[
                  styles.tabChip,
                  {
                    backgroundColor: active ? palette.primarySoft : cardBg,
                    borderColor: active ? palette.primary : borderColor,
                  },
                ]}
              >
                <Ionicons name={tab.icon} size={14} color={active ? palette.primary : palette.textMuted} />
                <Text
                  style={[
                    styles.tabChipText,
                    { color: active ? palette.primary : palette.textMuted },
                  ]}
                >
                  {t(tab.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {activeTab === "overview" ? (
          <>
            <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
              <Text style={[styles.cardTitle, { color: palette.text }]}>{t("orderDetails.driverActions")}</Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>{t("orderDetails.driverActionsHint")}</Text>

              {activeCashSummary &&
              (activeCashSummary.dueAmount > 0 || activeCashSummary.heldAmount > 0) ? (
                <View style={styles.cashDueCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cashDueTitle}>{t("orderDetails.cashDueNowTitle")}</Text>
                    <View style={styles.cashDueBadge}>
                      <Text style={styles.cashDueBadgeText}>
                        {currentStatus === "assigned" || currentStatus === "pickup_in_progress"
                          ? t("orderDetails.cashStagePickup")
                          : t("orderDetails.cashStageDelivery")}
                      </Text>
                    </View>
                  </View>

                  {activeCashSummary.dueAmount > 0 ? (
                    <>
                      <Text style={styles.cashDueSummary}>
                        {t("orderDetails.cashDueSummary", {
                          amount: formatMoney(activeCashSummary.dueAmount, order?.currency, locale),
                          count: activeCashSummary.count,
                        })}
                      </Text>
                      <Text style={styles.cashDueHint}>
                        {currentStatus === "assigned" || currentStatus === "pickup_in_progress"
                          ? t("orderDetails.cashDueNowPickupHint")
                          : t("orderDetails.cashDueNowDeliveryHint")}
                      </Text>
                      <View style={styles.cashDueActionsWrap}>
                        {activeDueCollections.map((collection: any, idx: number) => (
                          <Pressable
                            key={collection?.id ?? `${collection?.kind}-due-${idx}`}
                            style={styles.cashDueCollectBtn}
                            onPress={() => openCashModal(collection)}
                          >
                            <Ionicons name="cash-outline" size={15} color="#FFFFFF" />
                            <Text style={styles.cashDueCollectText}>
                              {t("orderDetails.collectCashFor", {
                                kind: getCashKindLabel(collection?.kind, t),
                              })}
                            </Text>
                            <Text style={styles.cashDueCollectAmount}>
                              {formatMoney(collection?.expectedAmount, collection?.currency, locale)}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </>
                  ) : null}

                  {activeCashSummary.heldAmount > 0 ? (
                    <Text style={styles.cashHeldInfo}>
                      {t("orderDetails.cashCollectedOnDriver", {
                        amount: formatMoney(activeCashSummary.heldAmount, order?.currency, locale),
                      })}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {actions.length === 0 ? (
                <Text style={[styles.meta, { color: palette.textMuted }]}>{noActionMessage}</Text>
              ) : (
                <View style={styles.actionsWrap}>
                  {actions.map((action) => {
                    const tone = actionToneStyle(action.tone);
                    return (
                      <Pressable
                        key={`${action.nextStatus}-${action.label}`}
                        onPress={() => {
                          void runAction(action);
                        }}
                        disabled={statusMutation.isPending}
                        style={[
                          styles.actionBtn,
                          {
                            backgroundColor: tone.bg,
                            borderColor: tone.border,
                            opacity: statusMutation.isPending ? 0.7 : 1,
                          },
                        ]}
                      >
                        <Text style={[styles.actionText, { color: tone.fg }]}>
                          {t(action.label)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {statusMutation.isError ? (
                <Text style={styles.errorInline}>
                  {formatApiError(statusMutation.error)}
                </Text>
              ) : null}
              {statusMutation.isSuccess ? (
                <Text style={styles.successInline}>{t("orderDetails.updated")}</Text>
              ) : null}
            </View>

            <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
              <Text style={[styles.cardTitle, { color: palette.text }]}>{t("orderDetails.operationalInfo")}</Text>

              <View style={styles.block}>
                <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.warehouse")}</Text>
                <Text style={[styles.value, { color: palette.text }]}>{order.currentWarehouse?.name ?? t("common.none")}</Text>
              </View>

              <View style={styles.block}>
                <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.serviceType")}</Text>
                <Text style={[styles.value, { color: palette.text }]}>{getServiceTypeLabel(order.serviceType, t)}</Text>
              </View>

              <View style={styles.block}>
                <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.destinationCity")}</Text>
                <Text style={[styles.value, { color: palette.text }]}>{order.destinationCity ?? t("common.none")}</Text>
              </View>

              <View style={styles.block}>
                <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.createdAt")}</Text>
                <Text style={[styles.value, { color: palette.text }]}>{formatDate(order.createdAt, locale)}</Text>
              </View>
            </View>
          </>
        ) : null}

        {activeTab === "finance" ? (
          <>
            <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
              <Text style={[styles.cardTitle, { color: palette.text }]}>{t("orderDetails.cashCollection")}</Text>
              <Text style={[styles.helper, { color: palette.textMuted }]}>{t("orderDetails.cashCollectionHint")}</Text>

              {cashCollections.length === 0 ? (
                <Text style={[styles.meta, { color: palette.textMuted }]}>{t("orderDetails.noCashCollection")}</Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {cashCollections.map((collection: any, idx: number) => {
                    const collectionStage = getDriverCashCollectionStage(order, collection);
                    const isCurrentStageCollection =
                      collectionStage != null && collectionStage === activeCashStage;
                    const canCollect =
                      isCurrentStageCollection &&
                      canDriverCollectCashCollection(collection);
                    const heldByDriver =
                      String(collection?.status ?? "").toLowerCase() === "held" &&
                      String(collection?.currentHolderType ?? "").toLowerCase() === "driver";
                    const stageLabel =
                      collectionStage === "pickup"
                        ? t("orderDetails.cashStagePickup")
                        : collectionStage === "delivery"
                          ? t("orderDetails.cashStageDelivery")
                          : null;

                    return (
                      <View
                        key={collection?.id ?? `${collection?.kind}-${idx}`}
                        style={[styles.cashCard, { backgroundColor: cardSoftBg, borderColor }]}
                      >
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.cashTitle, { color: palette.text }]}>
                              {getCashKindLabel(collection?.kind, t)}
                            </Text>
                            <Text style={[styles.cashStatus, { color: palette.textMuted }]}>
                              {getCashStatusLabel(collection?.status, t)}
                            </Text>
                          </View>

                          <View style={styles.cashBadge}>
                            <Text style={styles.cashBadgeText}>
                              {formatMoney(
                                collection?.collectedAmount ?? collection?.expectedAmount,
                                collection?.currency,
                                locale,
                              )}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.cashMetaGrid}>
                          <View style={styles.cashMetaItem}>
                            <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.amountExpected")}</Text>
                            <Text style={[styles.value, { color: palette.text }]}>
                              {formatMoney(collection?.expectedAmount, collection?.currency, locale)}
                            </Text>
                          </View>
                          <View style={styles.cashMetaItem}>
                            <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.amountCurrent")}</Text>
                            <Text style={[styles.value, { color: palette.text }]}>
                              {formatMoney(collection?.collectedAmount, collection?.currency, locale)}
                            </Text>
                          </View>
                        </View>

                        {canCollect ? (
                          <Pressable
                            style={[
                              styles.cashActionBtn,
                              cashMutation.isPending &&
                              pendingCashCollection?.kind === collection?.kind &&
                              styles.cashActionBtnDisabled,
                            ]}
                            disabled={
                              cashMutation.isPending &&
                              pendingCashCollection?.kind === collection?.kind
                            }
                            onPress={() => openCashModal(collection)}
                          >
                            <Ionicons name="cash-outline" size={16} color="#FFFFFF" />
                            <Text style={styles.cashActionText}>
                              {t("orderDetails.collectCashFor", {
                                kind: getCashKindLabel(collection?.kind, t),
                              })}
                            </Text>
                          </Pressable>
                        ) : (
                          <Text style={[styles.cashHintText, { color: palette.textMuted }]}>
                            {heldByDriver
                              ? t("orderDetails.cashHeldByDriver")
                              : stageLabel &&
                                  String(collection?.status ?? "").toLowerCase() === "expected"
                                ? t("orderDetails.cashCollectLaterOn", { stage: stageLabel })
                                : t("orderDetails.cashHeldElsewhere")}
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

          </>
        ) : null}

        {activeTab === "proofs" ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>{t("orderDetails.confirmationsTab")}</Text>
            <Text style={[styles.helper, { color: palette.textMuted }]}>
              {t("orderDetails.confirmationsHint")}
            </Text>

            {showPickupProofSection ? (
              <DeliveryConfirmationCard
                orderId={String(order?.id ?? id ?? "")}
                stage="pickup"
                required={false}
                autoOpenRequestToken={
                  proofAutoOpenToken?.stage === "pickup" ? proofAutoOpenToken.token : null
                }
              />
            ) : (
              <DeliveryConfirmationCard
                orderId={String(order?.id ?? id ?? "")}
                stage="delivery"
                required
                autoOpenRequestToken={
                  proofAutoOpenToken?.stage === "delivery" ? proofAutoOpenToken.token : null
                }
              />
            )}
          </View>
        ) : null}

        {activeTab === "contacts" ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>{t("orderDetails.contacts")}</Text>

            <View style={[styles.contactCard, { backgroundColor: cardSoftBg, borderColor }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.contactLabel, { color: palette.textMuted }]}>{t("orderDetails.sender")}</Text>
                <Text style={[styles.contactName, { color: palette.text }]}>
                  {prettyContactName(order.senderName, t("orderDetails.sender"))}
                </Text>
                <Text style={[styles.contactPhone, { color: palette.textMuted }]}>{senderPhone || t("common.none")}</Text>
              </View>
              <Pressable
                style={[styles.callBtn, !senderPhone && styles.callBtnDisabled]}
                disabled={!senderPhone}
                onPress={() => callPhone(senderPhone, t("orderDetails.sender"))}
              >
                <Ionicons name="call-outline" size={16} color="#FFFFFF" />
                <Text style={styles.callBtnText}>{t("orderDetails.call")}</Text>
              </Pressable>
            </View>

            <View style={[styles.contactCard, { backgroundColor: cardSoftBg, borderColor }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.contactLabel, { color: palette.textMuted }]}>{t("orderDetails.receiver")}</Text>
                <Text style={[styles.contactName, { color: palette.text }]}>
                  {prettyContactName(order.receiverName, t("orderDetails.receiver"))}
                </Text>
                <Text style={[styles.contactPhone, { color: palette.textMuted }]}>{receiverPhone || t("common.none")}</Text>
              </View>
              <Pressable
                style={[styles.callBtn, !receiverPhone && styles.callBtnDisabled]}
                disabled={!receiverPhone}
                onPress={() => callPhone(receiverPhone, t("orderDetails.receiver"))}
              >
                <Ionicons name="call-outline" size={16} color="#FFFFFF" />
                <Text style={styles.callBtnText}>{t("orderDetails.call")}</Text>
              </Pressable>
            </View>

            <View style={[styles.contactCard, { backgroundColor: cardSoftBg, borderColor }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.contactLabel, { color: palette.textMuted }]}>{t("orderDetails.customerLabel")}</Text>
                <Text style={[styles.contactName, { color: palette.text }]}>
                  {prettyContactName(
                    order.customerEntity?.companyName ??
                    order.customerEntity?.name ??
                    order.customer?.name,
                    t("orderDetails.customerLabel"),
                  )}
                </Text>
                <Text style={[styles.contactPhone, { color: palette.textMuted }]}>{customerPhone || t("common.none")}</Text>
              </View>
              <Pressable
                style={[styles.callBtn, !customerPhone && styles.callBtnDisabled]}
                disabled={!customerPhone}
                onPress={() => callPhone(customerPhone, t("orderDetails.customerLabel"))}
              >
                <Ionicons name="call-outline" size={16} color="#FFFFFF" />
                <Text style={styles.callBtnText}>{t("orderDetails.call")}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {activeTab === "tracking" ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
            <Text style={[styles.cardTitle, { color: palette.text }]}>{t("orderDetails.tracking")}</Text>

            {tracking.length === 0 ? (
              <Text style={[styles.meta, { color: palette.textMuted }]}>{t("orderDetails.noTracking")}</Text>
            ) : (
              <View style={{ gap: 10 }}>
                {tracking.slice(0, 20).map((event: any, idx: number) => (
                  <View key={event?.id ?? `t-${idx}`} style={styles.timelineItem}>
                    <View style={[styles.timelineDot, { backgroundColor: palette.primary }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.timelineStatus, { color: palette.text }]}>
                        {getTrackingHeadline(event, order, t)}
                      </Text>
                      <Text style={[styles.timelineMeta, { color: palette.textMuted }]}>{formatDate(event?.timestamp, locale)}</Text>
                      <Text style={[styles.timelineMeta, { color: palette.textMuted }]}>
                        {t("orderDetails.changedBy", {
                          value: getTrackingActorLabel(event, t),
                        })}
                      </Text>
                      {getTrackingNote(event, t) ? (
                        <Text style={[styles.timelineNote, { color: palette.text }]}>
                          {getTrackingNote(event, t)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : null}
      </ScrollView>

      <Modal
        animationType="slide"
        transparent
        visible={reasonModalOpen}
        onRequestClose={() => {
          setReasonModalOpen(false);
          setPendingAction(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{t("orderDetails.chooseReason")}</Text>
                <Text style={styles.modalSubtitle}>
                  {pendingAction
                    ? t("orderDetails.chooseReasonHint", { action: t(pendingAction.label).toLowerCase() })
                    : t("orderDetails.chooseReasonBody")}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setReasonModalOpen(false);
                  setPendingAction(null);
                }}
                style={styles.modalClose}
              >
                <Ionicons name="close" size={18} color="#111827" />
              </Pressable>
            </View>

            <ScrollView style={styles.reasonList} contentContainerStyle={{ gap: 8 }}>
              {reasonOptions.map((reasonCode) => (
                <Pressable
                  key={reasonCode}
                  onPress={() => handleReasonSelect(reasonCode)}
                  style={styles.reasonOption}
                >
                  <Text style={styles.reasonTitle}>{getReasonLabel(reasonCode, t)}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="slide"
        transparent
        visible={cashModalOpen}
        onRequestClose={() => {
          setCashModalOpen(false);
          setPendingCashCollection(null);
          setCashAmountInput("");
          setCashNoteInput("");
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {t("orderDetails.collectCashTitle", {
                    kind: getCashKindLabel(pendingCashCollection?.kind, t),
                  })}
                </Text>
                <Text style={styles.modalSubtitle}>{t("orderDetails.collectCashBody")}</Text>
              </View>
              <Pressable
                onPress={() => {
                  setCashModalOpen(false);
                  setPendingCashCollection(null);
                  setCashAmountInput("");
                  setCashNoteInput("");
                }}
                style={styles.modalClose}
              >
                <Ionicons name="close" size={18} color="#111827" />
              </Pressable>
            </View>

            <View style={styles.formField}>
              <Text style={styles.label}>{t("orderDetails.amountInputLabel")}</Text>
              <TextInput
                value={cashAmountInput}
                onChangeText={setCashAmountInput}
                keyboardType="decimal-pad"
                placeholder={t("orderDetails.amountInputPlaceholder")}
                placeholderTextColor="#94A3B8"
                style={styles.input}
              />
            </View>

            <View style={styles.formField}>
              <Text style={styles.label}>{t("orderDetails.noteInputLabel")}</Text>
              <TextInput
                value={cashNoteInput}
                onChangeText={setCashNoteInput}
                placeholder={t("orderDetails.noteInputPlaceholder")}
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={3}
                style={[styles.input, styles.textArea]}
              />
            </View>

            <Pressable
              style={[styles.submitBtn, cashMutation.isPending && styles.submitBtnDisabled]}
              onPress={submitCashCollection}
              disabled={cashMutation.isPending}
            >
              <Text style={styles.submitBtnText}>
                {cashMutation.isPending
                  ? t("orderDetails.collectingCash")
                  : t("orderDetails.submitCash")}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: "#F3F4F6",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    padding: 16,
  },
  loadingText: { marginTop: 10, color: "#6B7280", fontWeight: "700" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 6,
    marginBottom: 12,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: "white",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  title: { fontSize: 20, fontWeight: "900", color: "#111827" },
  subTitle: { marginTop: 2, color: "#6B7280" },
  heroCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
    gap: 8,
  },
  heroTitle: { color: "#E5E7EB", fontWeight: "800" },
  heroMeta: { color: "#D1D5DB" },
  navigateHeroBtn: {
    marginTop: 8,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  navigateHeroTitle: { color: "#0F172A", fontWeight: "900" },
  navigateHeroSubtitle: { color: "#64748B", fontSize: 12 },
  statusPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusPillText: { fontWeight: "900", fontSize: 12, textTransform: "capitalize" },
  route: { fontWeight: "900", color: "white", fontSize: 15 },
  tabsRow: {
    marginBottom: 2,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tabChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tabChipText: {
    fontSize: 12,
    fontWeight: "800",
  },
  card: {
    backgroundColor: "white",
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 12,
    gap: 10,
  },
  cardTitle: { fontWeight: "900", color: "#111827" },
  helper: { color: "#6B7280", fontSize: 12 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  actionsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  actionBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  actionText: { fontWeight: "800", fontSize: 12 },
  errorInline: { color: "#B91C1C", fontWeight: "700", fontSize: 12 },
  successInline: { color: "#166534", fontWeight: "700", fontSize: 12 },
  block: { gap: 4 },
  label: { color: "#6B7280", fontWeight: "800", fontSize: 12 },
  value: { color: "#111827", fontWeight: "800" },
  meta: { color: "#6B7280" },
  cashCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    padding: 12,
    gap: 10,
  },
  cashTitle: { color: "#111827", fontWeight: "900" },
  cashStatus: { marginTop: 2, color: "#64748B", fontSize: 12, fontWeight: "700" },
  cashBadge: {
    borderRadius: 999,
    backgroundColor: "#E0E7FF",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  cashBadgeText: { color: "#312E81", fontWeight: "900", fontSize: 12 },
  cashMetaGrid: {
    flexDirection: "row",
    gap: 10,
  },
  cashMetaItem: {
    flex: 1,
    gap: 4,
  },
  cashActionBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: "#0F172A",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  cashActionBtnDisabled: {
    opacity: 0.7,
  },
  cashActionText: { color: "#FFFFFF", fontWeight: "800", fontSize: 12 },
  cashHintText: { color: "#64748B", fontSize: 12, fontWeight: "700" },
  cashDueCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#FDE68A",
    backgroundColor: "#FFF7D6",
    padding: 12,
    gap: 6,
  },
  cashDueTitle: {
    color: "#92400E",
    fontWeight: "900",
  },
  cashDueBadge: {
    borderRadius: 999,
    backgroundColor: "#F59E0B",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  cashDueBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  cashDueSummary: {
    color: "#111827",
    fontWeight: "900",
    fontSize: 16,
  },
  cashDueHint: {
    color: "#92400E",
    fontSize: 12,
    fontWeight: "700",
  },
  cashDueActionsWrap: {
    marginTop: 10,
    gap: 8,
  },
  cashDueCollectBtn: {
    borderRadius: 12,
    backgroundColor: "#0F172A",
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cashDueCollectText: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  cashDueCollectAmount: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "900",
  },
  cashHeldInfo: {
    color: "#166534",
    fontSize: 12,
    fontWeight: "800",
  },
  contactCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F9FAFB",
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  contactLabel: {
    color: "#6B7280",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  contactName: { color: "#111827", fontWeight: "900", marginTop: 4 },
  contactPhone: { color: "#475569", fontSize: 13, marginTop: 2 },
  callBtn: {
    minWidth: 84,
    borderRadius: 12,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  callBtnDisabled: {
    backgroundColor: "#CBD5E1",
  },
  callBtnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 12 },
  timelineItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  timelineDot: {
    marginTop: 6,
    width: 8,
    height: 8,
    borderRadius: 99,
    backgroundColor: "#111827",
  },
  timelineStatus: { color: "#111827", fontWeight: "800" },
  timelineMeta: { marginTop: 2, color: "#6B7280", fontSize: 12 },
  timelineNote: { marginTop: 3, color: "#374151", fontSize: 12 },
  errorCard: {
    marginTop: 12,
    backgroundColor: "white",
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: "#FCA5A5",
  },
  errorTitle: { fontWeight: "900", color: "#991B1B" },
  errorSub: { marginTop: 6, color: "#7F1D1D" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.5)",
    justifyContent: "flex-end",
    padding: 16,
  },
  modalCard: {
    maxHeight: "72%",
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    padding: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    gap: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: "900", color: "#111827" },
  modalSubtitle: { marginTop: 4, color: "#6B7280" },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F3F4F6",
  },
  formField: {
    gap: 6,
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: "#111827",
    fontWeight: "700",
  },
  textArea: {
    minHeight: 90,
    textAlignVertical: "top",
  },
  submitBtn: {
    borderRadius: 14,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  submitBtnDisabled: {
    opacity: 0.7,
  },
  submitBtnText: { color: "#FFFFFF", fontWeight: "900" },
  reasonList: {
    maxHeight: 420,
  },
  reasonOption: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F9FAFB",
    padding: 12,
    gap: 4,
  },
  reasonTitle: {
    color: "#111827",
    fontWeight: "800",
    textTransform: "capitalize",
  },
});
