import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import { validateSession, identityKey } from "./session-contract";
const SESSION_KEY = "cargopilot_bound_session_v1";
const BIOMETRIC_UNLOCK_KEY = "cargopilot_biometric_unlock";
let session: any = null;
let loaded = false;
let epoch = 0;
let writes: Promise<unknown> = Promise.resolve();
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
export function subscribeAuth(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function emitAuth() { listeners.forEach(listener => listener()); }
export function authEpoch() { return String(epoch); }
export function authContext() { return session ? identityKey(session.user) : null; }
async function hydrate() {
  if (loaded) return;
  if (!loading) {
    const started = epoch;
    loading = (async () => {
      let value: any = null;
      try { value = JSON.parse(await SecureStore.getItemAsync(SESSION_KEY) || "null"); if (value) validateSession(value); }
      catch { value = null; }
      if (started === epoch) { session = value; loaded = true; }
    })().finally(() => { loading = null; });
  }
  await loading;
}
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const pending = writes.then(work, work); writes = pending.catch(() => {}); return pending;
}
export async function getToken() { await hydrate(); return session?.token ?? null; }
export async function getRefreshToken() { await hydrate(); return session?.refreshToken ?? null; }
export async function getUser() { await hydrate(); return session?.user ?? null; }
export async function logout() {
  session = null; loaded = true; epoch++; emitAuth();
  await serialize(async () => {
    try { for (const key of [SESSION_KEY, "cargopilot_token", "cargopilot_refresh_token", "cargopilot_user"]) await SecureStore.deleteItemAsync(key); }
    catch { throw new Error("Unable to clear stored session; retry logout before leaving this device"); }
  });
}
export async function setAuthSession(args: { token: string; refreshToken?: string | null; user?: any; expectedEpoch?: string; refreshContext?: string }) {
  const started = args.expectedEpoch ?? authEpoch();
  const validated = validateSession(args, args.refreshContext);
  const raw = validated.user;
  const user = Object.fromEntries(["id", "name", "email", "phone", "role", "driverType", "warehouseId", "customerEntityId", "roleCodes", "permissionCodes", "scopes", "tenantId", "tenantMembershipId", "companyId", "companyMembershipId", "membershipId", "branchId"].map(key => [key, raw[key]]));
  return serialize(async () => {
    if (started !== authEpoch()) throw new Error("Session changed; response discarded");
    try { await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ ...validated, user })); }
    catch { session = null; loaded = true; epoch++; emitAuth(); throw new Error("Session storage unavailable; sign-in was not completed"); }
    if (started !== authEpoch()) throw new Error("Session changed; response discarded");
    session = { ...validated, user }; loaded = true;
    if (!args.refreshContext) { epoch++; emitAuth(); }
  });
}
export async function isBiometricUnlockEnabled() {
  try {
    const raw = await SecureStore.getItemAsync(BIOMETRIC_UNLOCK_KEY);
    return raw === "1";
  } catch (error) {
    console.warn("Failed to get biometric setting:", error);
    return false;
  }
}

export async function setBiometricUnlockEnabled(enabled: boolean) {
  try {
    await SecureStore.setItemAsync(BIOMETRIC_UNLOCK_KEY, enabled ? "1" : "0");
  } catch (error) {
    console.warn("Failed to set biometric setting:", error);
  }
}

export async function canUseBiometricUnlock() {
  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return Boolean(hasHardware && isEnrolled);
  } catch (error) {
    console.warn("Failed to check biometric capability:", error);
    return false;
  }
}

export async function authenticateWithBiometrics(promptMessage: string) {
  try {
    const capability = await canUseBiometricUnlock();
    if (!capability) {
      return { success: false, error: "not_available" as const };
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: "Cancel",
      disableDeviceFallback: false,
    });

    if (result.success) {
      return { success: true as const };
    }

    return {
      success: false as const,
      error: result.error ?? "failed",
    };
  } catch (error) {
    console.warn("Biometric authentication failed:", error);
    return { success: false as const, error: "failed" as const };
  }
}
