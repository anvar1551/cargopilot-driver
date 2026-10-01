import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { api } from "./api";
import { authContext, authEpoch, getUser } from "./auth";
import { createProofQueue, pngBounds, PROOF_MAX_BYTES, type ProofIntent } from "./proof-intent";

function key() {
  const context = authContext(); if (!context) throw Error("Bound login required");
  return "proof_v3." + Array.from(context).map(c => c.charCodeAt(0).toString(16).padStart(4,"0")).join("");
}
export async function readProofs(): Promise<ProofIntent[]> {
  await getUser(); const epoch = authEpoch(), ownedKey = key();
  const raw = await SecureStore.getItemAsync(ownedKey);
  if (epoch !== authEpoch()) throw Error("Proof context changed");
  const records = JSON.parse(raw || "[]");
  if (!Array.isArray(records) || records.length > 50 || records.some(r => r.version !== 3 || r.context !== authContext())) throw Error("Invalid local proof ownership");
  return records;
}
export async function verifyProofFile(uri: string, expectedMd5?: string) {
  const root = FileSystem.documentDirectory;
  if (!root || !uri.startsWith(`${root}proof-v3/`) || uri.includes("..") || !uri.endsWith(".png")) throw Error("Durable PNG file required");
  const info = await FileSystem.getInfoAsync(uri, { md5: true });
  if (!info.exists || info.isDirectory || info.size > PROOF_MAX_BYTES || !info.size) throw Error("Proof file unavailable or oversized");
  if (expectedMd5 && info.md5 !== expectedMd5) throw Error("Immutable proof file changed");
  pngBounds(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }));
}
export async function proofPhotoMd5(uri: string) {
  await verifyProofFile(uri);
  const info = await FileSystem.getInfoAsync(uri, { md5: true });
  if (!info.exists || !/^[a-f0-9]{32}$/.test(info.md5 ?? "")) throw Error("Proof file integrity unavailable");
  return info.md5!;
}
export async function persistProofPng(base64: string, epoch: string) {
  if (Platform.OS === "web") throw Error("Durable native proof capture is required; web capture is unavailable");
  pngBounds(base64);
  if (epoch !== authEpoch() || !authContext() || !FileSystem.documentDirectory) throw Error("Proof context changed or storage unavailable");
  const root = `${FileSystem.documentDirectory}proof-v3/`;
  await FileSystem.makeDirectoryAsync(root, { intermediates: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  const uri = `${root}${id}.png`;
  if ((await FileSystem.getInfoAsync(uri)).exists) throw Error("Proof file collision");
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  await verifyProofFile(uri);
  if (await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }) !== base64 || epoch !== authEpoch()) throw Error("Proof file persistence not confirmed");
  return uri;
}
export const proofQueue = createProofQueue({
  context: authContext, epoch: authEpoch, read: readProofs,
  write: async records => { const ownedKey = key(); await SecureStore.setItemAsync(ownedKey, JSON.stringify(records)); },
  verifyFile: verifyProofFile,
  authorize: async (record, epoch) => {
    const user = await getUser();
    if (!user?.permissionCodes?.includes("shipment.update") || epoch !== authEpoch()) throw Error("Proof permission required");
    const response = await api.get(`/api/orders/${encodeURIComponent(record.orderId)}`, { _sessionEpoch: epoch } as any);
    const order = response.data?.order ?? response.data;
    if (order?.id !== record.orderId || (order?.assignedDriver?.id ?? order?.assignedDriverId) !== user.id) throw Error("Assigned order required");
    const capability = await api.get(`/api/orders/${encodeURIComponent(record.orderId)}/proof-submission-capability`, { _sessionEpoch: epoch } as any);
    if (capability.data?.contract !== "proof-submission-v1") throw Error("Durable proof backend required");
    // Current parent read authorization is server-owned; POST rechecks update scope before reading multipart or storage effects.
  },
  upload: async (record, epoch) => {
    const form = new FormData();
    form.append("submissionId", record.submissionId!);
    form.append("stage", record.stage); form.append("signedBy", record.signedBy);
    form.append("signaturePaths", JSON.stringify(record.signaturePaths));
    form.append("clientCapturedAt", record.clientCapturedAt);
    form.append("photo", { uri: record.photoUri, name: "proof.png", type: "image/png" } as any);
    const response = await api.post(`/api/orders/${encodeURIComponent(record.orderId)}/proofs`, form, { _sessionEpoch: epoch, proofContext: record.context } as any);
    return response.data;
  },
});
