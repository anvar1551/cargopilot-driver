"use client";
import { authEpoch, authContext } from "@/lib/auth";

import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library";
import * as React from "react";
import {
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useI18n } from "@/components/i18n/I18nProvider";
import ProofPhotoRaster from "@/components/delivery/ProofPhotoRaster";
import { persistProofPng, proofPhotoMd5, proofQueue, readProofs } from "@/lib/proof-storage";
import { PROOF_MAX_BYTES } from "@/lib/proof-intent";
import SignaturePad from "@/components/delivery/SignaturePad";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import {
  type DeliveryConfirmationRecord,
  type DeliveryProofStage,
} from "@/lib/deliveryConfirmations";


type Props = {
  orderId: string;
  stage?: DeliveryProofStage;
  required?: boolean;
  onConfirmed?: () => void;
  autoOpenRequestToken?: number | null;
};

async function trySaveToPhoneGallery(uri: string) {
  if (Platform.OS === "web") return;
  try {
    const permission = await MediaLibrary.requestPermissionsAsync();
    if (!permission.granted) return;
    await MediaLibrary.saveToLibraryAsync(uri);
  } catch {
    // best-effort only
  }
}

export default function DeliveryConfirmationCard(props: Props) {
  return <ProofCard key={`${authEpoch()}:${props.orderId}:${props.stage ?? "delivery"}`} {...props} />;
}

function ProofCard({
  orderId,
  stage = "delivery",
  required = false,
  onConfirmed,
  autoOpenRequestToken = null,
}: Props) {
  const { t, locale } = useI18n();
  const { palette } = useAppTheme();

  const sessionEpoch = React.useRef(authEpoch());
  const busy = React.useRef(false);
  const cameraBusy = React.useRef(false);
  const alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [capture, setCapture] = React.useState<{ uri: string; width: number; height: number; capturedAt: string } | null>(null);
  const [capturedAt, setCapturedAt] = React.useState<string | null>(null);
  const [photoUri, setPhotoUri] = React.useState<string | null>(null);
  const [signaturePaths, setSignaturePaths] = React.useState<string[]>([]);
  const [signedBy, setSignedBy] = React.useState("");
  const [savedAt, setSavedAt] = React.useState<string | null>(null);
  const [syncState, setSyncState] = React.useState<"pending" | "syncing" | "synced" | "failed">("pending");
  const [lastSyncError, setLastSyncError] = React.useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [signatureModalOpen, setSignatureModalOpen] = React.useState(false);
  const [signatureDraftPaths, setSignatureDraftPaths] = React.useState<string[]>([]);

  const lastAutoOpenHandledRef = React.useRef<number | null>(null);

  const stageLabel =
    stage === "pickup"
      ? t("orderDetails.pickupConfirmation")
      : t("orderDetails.deliveryConfirmation");

  const applyRecord = React.useCallback((record: DeliveryConfirmationRecord | null) => {
    if (!record) return;
    setPhotoUri(record.photoUri ?? null);
    setSignaturePaths(record.signaturePaths ?? []);
    setSignedBy(record.signedBy ?? "");
    setSavedAt(record.savedAt ?? null);
    setSyncState(record.syncState ?? "pending");
    setLastSyncError(record.lastSyncError ?? null);
    setLastSyncAt(record.lastSyncAt ?? null);
  }, []);

  const refreshRecord = React.useCallback(async () => {
    const existing = (await readProofs()).find(r => r.orderId === orderId && r.stage === stage);
    if (!alive.current || sessionEpoch.current !== authEpoch()) return;
    if (existing) setCapturedAt(existing.clientCapturedAt);
    applyRecord(existing ? { ...existing, savedAt: existing.clientCapturedAt, syncState: existing.state === "confirmed" ? "synced" : existing.state === "pending" ? "pending" : "failed", syncAttempts: existing.state === "pending" ? 0 : 1, lastSyncAt: existing.serverReceivedAt ?? null, lastSyncError: existing.state === "attempted" ? "Outcome uncertain. Retry this exact submission only; never recapture or replace it. Incomplete server work requires support reconciliation." : existing.state === "rejected" ? "Rejected before upload. Review assignment and permission." : null, uploadedPhotoKey: null, uploadedSignatureKey: null } : null);
  }, [applyRecord, orderId, stage]);

  React.useEffect(() => {
    void refreshRecord().catch(() => { if (alive.current && sessionEpoch.current === authEpoch()) setLastSyncError("Local proof storage unavailable"); });
  }, [refreshRecord]);

  const openNativeCamera = React.useCallback(async () => {
    if (!alive.current || sessionEpoch.current !== authEpoch() || busy.current || cameraBusy.current || capture || savedAt) return;
    cameraBusy.current = true;
    try {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!alive.current || sessionEpoch.current !== authEpoch()) return;
    if (!permission.granted) {
      Alert.alert(stageLabel, t("orderDetails.cameraPermissionNeeded"));
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.65,
      allowsEditing: false,
      exif: false,
    });
    if (result.canceled || !alive.current || sessionEpoch.current !== authEpoch()) return;

    const asset = result.assets?.[0];
    if (!asset?.uri) return;

    const info = await FileSystem.getInfoAsync(asset.uri);
    if (!alive.current || sessionEpoch.current !== authEpoch()) return;
    if (!info.exists || info.isDirectory || info.size > PROOF_MAX_BYTES || !asset.width || !asset.height || asset.width > 4096 || asset.height > 4096 || asset.width * asset.height > 4_000_000 || Platform.OS === "web") {
      Alert.alert(stageLabel, "Capture a smaller raster photo (at most 4 million pixels and 6 MiB). Native capture is required."); return;
    }
    setCapture({ uri: asset.uri, width: asset.width, height: asset.height, capturedAt: new Date().toISOString() });
    } catch { if (alive.current && sessionEpoch.current === authEpoch()) Alert.alert(stageLabel, "Camera capture failed. Nothing queued."); }
    finally { cameraBusy.current = false; }
  }, [capture, savedAt, stageLabel, t]);

  const openSignatureModal = React.useCallback(() => {
    if (savedAt || busy.current || !alive.current || sessionEpoch.current !== authEpoch()) return;
    setSignatureDraftPaths(signaturePaths);
    setSignatureModalOpen(true);
  }, [savedAt, signaturePaths]);

  React.useEffect(() => {
    if (!autoOpenRequestToken) return;
    if (lastAutoOpenHandledRef.current === autoOpenRequestToken) return;
    lastAutoOpenHandledRef.current = autoOpenRequestToken;
    if (!photoUri) {
      void openNativeCamera();
      return;
    }
    openSignatureModal();
  }, [autoOpenRequestToken, openNativeCamera, openSignatureModal, photoUri]);

  const saveProof = async () => {
    if (!alive.current || sessionEpoch.current !== authEpoch() || busy.current) return;
    if (!photoUri || !capturedAt || !signedBy.trim() || !signaturePaths.length) { Alert.alert(stageLabel, t("orderDetails.signatureRequired")); return; }
    busy.current = true; setSaving(true);
    const epoch = sessionEpoch.current;
    try {
      const context = authContext(); if (!context) throw Error("Bound login required");
      const id = photoUri.split("/").pop()!.replace(/\.png$/, "");
      if (!savedAt) await proofQueue.enqueue({ version: 3, context, id, submissionId: id, photoMd5: await proofPhotoMd5(photoUri), orderId, stage, photoUri, signaturePaths: [...signaturePaths], signedBy: signedBy.trim(), clientCapturedAt: capturedAt, state: "pending" });
      if (!alive.current || epoch !== authEpoch()) return;
      Alert.alert(stageLabel, "Saved durably in this selected context. Upload is not yet confirmed.");
      const confirmed = await proofQueue.send(id);
      if (confirmed.state === "confirmed" && alive.current && epoch === authEpoch()) onConfirmed?.();
      if (alive.current && epoch === authEpoch()) await refreshRecord();
    } catch { if (alive.current && epoch === authEpoch()) Alert.alert(stageLabel, "Proof could not be queued or confirmed. Existing intent is retained. Retry only this exact submission; do not recapture after an uncertain upload."); }
    finally { busy.current = false; if (alive.current && epoch === authEpoch()) setSaving(false); }
  };

  const hasProof = Boolean(photoUri && signaturePaths.length > 0 && signedBy.trim());

  return (
    <View style={[styles.card, { backgroundColor: palette.cardGlass, borderColor: palette.border }]}>
      {capture && <ProofPhotoRaster key={capture.uri} uri={capture.uri} width={capture.width} height={capture.height} done={value => {
        if (!alive.current || sessionEpoch.current !== authEpoch()) return;
        const original = capture; setCapture(null);
        if (!value || !alive.current || sessionEpoch.current !== authEpoch()) { if (alive.current && sessionEpoch.current === authEpoch()) Alert.alert(stageLabel, "PNG conversion failed. Nothing queued."); return; }
        void persistProofPng(value, sessionEpoch.current).then(uri => {
          if (!alive.current || sessionEpoch.current !== authEpoch()) return;
          setPhotoUri(uri); setCapturedAt(original.capturedAt); void trySaveToPhoneGallery(uri);
        }).catch(() => { if (alive.current && sessionEpoch.current === authEpoch()) Alert.alert(stageLabel, "Durable photo persistence failed. Nothing queued."); });
      }} />}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: palette.text }]}>{stageLabel}</Text>
          <Text style={[styles.subtitle, { color: palette.textMuted }]}>
            {t("orderDetails.deliveryProofHint")}
          </Text>
        </View>

        <View
          style={[
            styles.stageBadge,
            {
              backgroundColor: required ? "rgba(239, 68, 68, 0.14)" : "rgba(14, 165, 233, 0.15)",
              borderColor: required ? "rgba(239,68,68,0.35)" : "rgba(14,165,233,0.35)",
            },
          ]}
        >
          <Text style={[styles.stageBadgeText, { color: required ? "#DC2626" : "#0369A1" }]}>
            {required ? t("orderDetails.required") : t("orderDetails.optional")}
          </Text>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <Pressable
          onPress={openNativeCamera}
          style={[styles.secondaryBtn, { backgroundColor: palette.primarySoft, borderColor: palette.border }]}
        >
          <Ionicons name="camera-outline" size={16} color={palette.primary} />
          <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>
            {photoUri ? t("orderDetails.retakePhoto") : t("orderDetails.addPhoto")}
          </Text>
        </Pressable>

        <Pressable
          onPress={openSignatureModal}
          style={[styles.secondaryBtn, { backgroundColor: palette.primarySoft, borderColor: palette.border }]}
        >
          <Ionicons name="create-outline" size={16} color={palette.primary} />
          <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>
            {signaturePaths.length > 0
              ? t("orderDetails.editSignature")
              : t("orderDetails.addSignature")}
          </Text>
        </Pressable>
      </View>

      {photoUri ? (
        <Image source={{ uri: photoUri }} style={styles.photoPreview} />
      ) : (
        <View style={[styles.placeholder, { borderColor: palette.border, backgroundColor: palette.backgroundSoft }]}>
          <Text style={[styles.placeholderText, { color: palette.textMuted }]}>{t("orderDetails.photoProof")}</Text>
        </View>
      )}

      <View style={[styles.signaturePreview, { borderColor: palette.border, backgroundColor: palette.backgroundSoft }]}>
        {signaturePaths.length > 0 ? (
          <View style={{ flex: 1, width: "100%" }} pointerEvents="none">
            <SignaturePad
              paths={signaturePaths}
              onChange={() => undefined}
              height={120}
              strokeColor={palette.primary}
              style={{ borderWidth: 0, backgroundColor: "transparent" }}
            />
          </View>
        ) : (
          <Text style={[styles.placeholderText, { color: palette.textMuted }]}>
            {t("orderDetails.signatureProof")}
          </Text>
        )}
      </View>

      <Text style={[styles.label, { color: palette.textMuted }]}>{t("orderDetails.signedBy")}</Text>
      <TextInput
        value={signedBy}
        onChangeText={setSignedBy}
        placeholder={t("orderDetails.signedByPlaceholder")}
        placeholderTextColor={palette.textMuted}
        style={[styles.input, { borderColor: palette.border, backgroundColor: palette.backgroundSoft, color: palette.text }]}
      />

      {savedAt ? (
        <View style={styles.savedRow}>
          <Text
            style={[
              styles.savedText,
              {
                color:
                  syncState === "synced"
                    ? palette.success
                    : syncState === "failed"
                      ? palette.danger
                      : palette.textMuted,
              },
            ]}
          >
            {syncState === "synced"
              ? t("orderDetails.savedSynced")
              : syncState === "syncing"
                ? t("orderDetails.savedSyncing")
                : syncState === "failed"
                  ? "Rejected or uncertain; keep the original intent"
                  : t("orderDetails.savedLocally")}
          </Text>
          <Text style={[styles.savedAt, { color: palette.textMuted }]}>
            Client capture time: {new Date(savedAt).toLocaleString(locale)}
          </Text>
          {lastSyncAt ? (
            <Text style={[styles.savedAt, { color: palette.textMuted }]}>
              Server receipt time: {new Date(lastSyncAt).toLocaleString(locale)}
            </Text>
          ) : null}
          {syncState === "failed" && lastSyncError ? (
            <Text style={[styles.savedAt, { color: palette.danger }]} numberOfLines={3}>
              {lastSyncError}
            </Text>
          ) : null}
        </View>
      ) : null}

      {!hasProof && required ? (
        <Text style={[styles.requiredHint, { color: palette.danger }]}>
          {t("orderDetails.deliveryProofRequiredBeforeComplete")}
        </Text>
      ) : null}

      <Pressable
        onPress={saveProof}
        disabled={saving || Boolean(savedAt && syncState === "synced")}
        style={[
          styles.saveBtn,
          { backgroundColor: palette.primary },
          saving && { opacity: 0.7 },
        ]}
      >
        <Text style={styles.saveBtnText}>
          {saving ? `${t("common.loading")}` : t("orderDetails.saveProof")}
        </Text>
      </Pressable>

      <Modal
        animationType="slide"
        visible={signatureModalOpen}
        onRequestClose={() => setSignatureModalOpen(false)}
      >
        <View style={[styles.signatureScreen, { backgroundColor: palette.background }]}>
          <View style={[styles.signatureHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.signatureTitle, { color: palette.text }]}>
              {t("orderDetails.signatureBoardTitle", { stage: stageLabel.toLowerCase() })}
            </Text>
            <View style={styles.signatureHeaderActions}>
              <Pressable
                onPress={() => setSignatureDraftPaths([])}
                style={[styles.signatureHeaderBtn, { borderColor: palette.border }]}
              >
                <Text style={[styles.signatureHeaderBtnText, { color: palette.textMuted }]}>
                  {t("orderDetails.clearSignature")}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setSignatureModalOpen(false)}
                style={[styles.signatureHeaderBtn, { borderColor: palette.border }]}
              >
                <Text style={[styles.signatureHeaderBtnText, { color: palette.textMuted }]}>
                  {t("common.cancel")}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setSignaturePaths(signatureDraftPaths);
                  setSignatureModalOpen(false);
                }}
                style={[styles.signaturePrimaryBtn, { backgroundColor: palette.primary }]}
              >
                <Text style={styles.signaturePrimaryBtnText}>{t("orderDetails.applySignature")}</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.signatureBoardWrap}>
            <SignaturePad
              paths={signatureDraftPaths}
              onChange={setSignatureDraftPaths}
              height={320}
              strokeColor={palette.primary}
              style={[styles.signatureBoard, { borderColor: palette.border, backgroundColor: palette.backgroundSoft }]}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 12,
    gap: 8,
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
  },
  title: {
    fontWeight: "900",
    fontSize: 15,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 18,
  },
  stageBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  stageBadgeText: {
    fontSize: 11,
    fontWeight: "900",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: "800",
  },
  photoPreview: {
    width: "100%",
    height: 180,
    borderRadius: 12,
    backgroundColor: "#DCE6F9",
  },
  placeholder: {
    width: "100%",
    height: 88,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  signaturePreview: {
    height: 126,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderText: {
    fontSize: 12,
    fontWeight: "700",
  },
  label: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: "700",
  },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontWeight: "700",
  },
  savedRow: {
    gap: 2,
  },
  savedText: {
    fontSize: 12,
    fontWeight: "800",
  },
  savedAt: {
    fontSize: 11,
  },
  requiredHint: {
    fontSize: 12,
    fontWeight: "700",
  },
  saveBtn: {
    marginTop: 6,
    borderRadius: 12,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontWeight: "900",
    fontSize: 14,
  },
  signatureScreen: {
    flex: 1,
  },
  signatureHeader: {
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  signatureTitle: {
    fontSize: 15,
    fontWeight: "900",
  },
  signatureHeaderActions: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  signatureHeaderBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  signatureHeaderBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  signaturePrimaryBtn: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  signaturePrimaryBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  signatureBoardWrap: {
    flex: 1,
    padding: 12,
  },
  signatureBoard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
  },
});
