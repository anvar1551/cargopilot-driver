import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";

const TOKEN_KEY = "cargopilot_token";
const REFRESH_TOKEN_KEY = "cargopilot_refresh_token";
const USER_KEY = "cargopilot_user";
const BIOMETRIC_UNLOCK_KEY = "cargopilot_biometric_unlock";

export async function setToken(token: string) {
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch (error) {
    console.warn("Failed to set token in secure store:", error);
  }
}

export async function getToken() {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch (error) {
    console.warn("Failed to get token from secure store:", error);
    return null;
  }
}

export async function clearToken() {
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch (error) {
    console.warn("Failed to clear token from secure store:", error);
  }
}

export async function setRefreshToken(token: string) {
  try {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  } catch (error) {
    console.warn("Failed to set refresh token in secure store:", error);
  }
}

export async function getRefreshToken() {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    console.warn("Failed to get refresh token from secure store:", error);
    return null;
  }
}

export async function clearRefreshToken() {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    console.warn("Failed to clear refresh token from secure store:", error);
  }
}

export async function setUser(user: any) {
  try {
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
  } catch (error) {
    console.warn("Failed to set user in secure store:", error);
  }
}

export async function getUser() {
  try {
    const raw = await SecureStore.getItemAsync(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn("Failed to get user from secure store:", error);
    return null;
  }
}

export async function clearUser() {
  try {
    await SecureStore.deleteItemAsync(USER_KEY);
  } catch (error) {
    console.warn("Failed to clear user from secure store:", error);
    return null;
  }
}

export async function logout() {
  await Promise.all([clearToken(), clearRefreshToken(), clearUser()]);
}

export async function setAuthSession(args: {
  token: string;
  refreshToken?: string | null;
  user?: any;
}) {
  await setToken(args.token);
  if (args.refreshToken) {
    await setRefreshToken(args.refreshToken);
  }
  if (args.user) {
    await setUser(args.user);
  }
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
