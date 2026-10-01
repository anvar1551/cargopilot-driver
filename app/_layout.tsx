"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as React from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import {
  authenticateWithBiometrics,
  getToken,
  isBiometricUnlockEnabled,
  subscribeAuth,
  authEpoch,
  authContext,
} from "../lib/auth";
import { setUnauthorizedHandler } from "../lib/api";
import { syncDeliveryProofQueueOnce } from "../lib/deliveryProofSync";
import { startDriverRealtime, stopDriverRealtime } from "../lib/driverRealtime";
import { hydrateDriverNotifications } from "../lib/notifications";
import { I18nProvider } from "../components/i18n/I18nProvider";
import { ThemeProvider } from "../components/theme/ThemeProvider";
import { QUERY_DEFAULTS } from "../lib/queryPolicy";

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();

  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: QUERY_DEFAULTS,
          mutations: {
            retry: 0,
          },
        },
      }),
  );
  const [ready, setReady] = React.useState(false);
  const [authed, setAuthed] = React.useState(false);
  const [sessionEpoch, setSessionEpoch] = React.useState(authEpoch);
  const [biometricEnabled, setBiometricEnabled] = React.useState(false);
  const [unlockRequired, setUnlockRequired] = React.useState(false);
  const [unlocking, setUnlocking] = React.useState(false);
  const appStateRef = React.useRef(AppState.currentState);
  const unlockingRef = React.useRef(false);

  const promptBiometricUnlock = React.useCallback(async (force = false) => {
    if (!authed || (!force && !biometricEnabled) || unlockingRef.current) return false;
    unlockingRef.current = true;
    setUnlocking(true);
    try {
      const result = await authenticateWithBiometrics("Unlock CargoPilot Driver");
      if (result.success) {
        setUnlockRequired(false);
        return true;
      }
      setUnlockRequired(true);
      return false;
    } finally {
      unlockingRef.current = false;
      setUnlocking(false);
    }
  }, [authed, biometricEnabled]);

  // 1) Initial check
  React.useEffect(() => {
    const epoch = authEpoch();
    (async () => {
      const token = await getToken();
      if (epoch !== authEpoch()) return;
      const hasToken = !!token;
      setAuthed(hasToken);
      if (hasToken) {
        const enabled = await isBiometricUnlockEnabled();
        if (epoch !== authEpoch()) return;
        setBiometricEnabled(enabled);
        if (enabled) {
          setUnlockRequired(true);
          void promptBiometricUnlock(true);
        } else {
          setUnlockRequired(false);
        }
      } else {
        setBiometricEnabled(false);
        setUnlockRequired(false);
      }
      setReady(true);
    })();
  }, [promptBiometricUnlock]);

  // 2) ✅ Refresh auth state when segments change (after login redirect)
  React.useEffect(() => {
    if (!ready) return;
    const epoch = authEpoch();
    (async () => {
      const token = await getToken();
      if (epoch !== authEpoch()) return;
      const hasToken = !!token;
      setAuthed(hasToken);

      if (!hasToken) {
        setBiometricEnabled(false);
        setUnlockRequired(false);
        return;
      }

      // Avoid biometric prompt loop on every tab/route change.
      if (!authed && hasToken) {
        const enabled = await isBiometricUnlockEnabled();
        if (epoch !== authEpoch()) return;
        setBiometricEnabled(enabled);
        if (enabled) {
          setUnlockRequired(true);
          void promptBiometricUnlock(true);
        } else {
          setUnlockRequired(false);
        }
      }
    })();
  }, [segments, ready, authed, promptBiometricUnlock]);

  React.useEffect(() => {
    return subscribeAuth(() => {
      stopDriverRealtime();
      void queryClient.cancelQueries(); queryClient.clear();
      setSessionEpoch(authEpoch());
      setAuthed(Boolean(authContext()));
    });
  }, [queryClient]);

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthed(false);
      queryClient.clear();
    });

    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  React.useEffect(() => {
    if (!ready || !authed) return;

    void hydrateDriverNotifications();
    void startDriverRealtime(queryClient);

    const runSync = () => {
      void syncDeliveryProofQueueOnce(10);
    };

    runSync();
    const timer = setInterval(runSync, 45_000);
    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") runSync();
    });

    return () => {
      clearInterval(timer);
      appStateSub.remove();
      stopDriverRealtime();
    };
  }, [ready, authed, queryClient, sessionEpoch]);

  React.useEffect(() => {
    if (!ready || !authed || !biometricEnabled) return;

    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;

      if (prev === "active" && (nextState === "inactive" || nextState === "background")) {
        setUnlockRequired(true);
        return;
      }

      if (nextState === "active") {
        void promptBiometricUnlock();
      }
    });

    return () => sub.remove();
  }, [ready, authed, biometricEnabled, promptBiometricUnlock]);

  // 3) Route guarding
  React.useEffect(() => {
    if (!ready) return;

    const inAuthGroup = segments[0] === "(auth)";

    if (!authed && !inAuthGroup) {
      router.replace("/(auth)/login");
    }

    if (authed && inAuthGroup) {
      router.replace("/(tabs)");
    }
  }, [ready, authed, segments, router]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <View style={{ flex: 1 }}>
            <Stack key={sessionEpoch} screenOptions={{ headerShown: false }}>
              <Stack.Protected guard={ready && authed}><Stack.Screen name="(tabs)" /></Stack.Protected>
              <Stack.Protected guard={!ready || !authed}><Stack.Screen name="(auth)" /></Stack.Protected>
            </Stack>
            {!ready ? (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "rgba(255,255,255,0.92)",
                }}
              >
                <ActivityIndicator />
              </View>
            ) : null}
            {ready && authed && unlockRequired ? (
              <View style={styles.lockOverlay}>
                <View style={styles.lockCard}>
                  <Text style={styles.lockTitle}>Unlock required</Text>
                  <Text style={styles.lockBody}>
                    Use your fingerprint or device biometrics to continue.
                  </Text>
                  <Pressable
                    onPress={() => void promptBiometricUnlock()}
                    style={[styles.unlockBtn, unlocking && styles.unlockBtnDisabled]}
                    disabled={unlocking}
                  >
                    <Text style={styles.unlockBtnText}>
                      {unlocking ? "Checking..." : "Unlock app"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  lockOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(2, 6, 23, 0.55)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  lockCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.4)",
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    padding: 18,
    gap: 8,
    shadowColor: "#0F172A",
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  lockTitle: {
    color: "#0F172A",
    fontSize: 19,
    fontWeight: "900",
  },
  lockBody: {
    color: "#334155",
    fontSize: 13,
    lineHeight: 19,
  },
  unlockBtn: {
    marginTop: 8,
    backgroundColor: "#2563EB",
    borderRadius: 12,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  unlockBtnDisabled: {
    opacity: 0.7,
  },
  unlockBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
});
