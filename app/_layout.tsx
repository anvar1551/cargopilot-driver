"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as React from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { getToken } from "../lib/auth";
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

  // 1) Initial check
  React.useEffect(() => {
    (async () => {
      const token = await getToken();
      setAuthed(!!token);
      setReady(true);
    })();
  }, []);

  // 2) ✅ Refresh auth state when segments change (after login redirect)
  React.useEffect(() => {
    if (!ready) return;
    (async () => {
      const token = await getToken();
      setAuthed(!!token);
    })();
  }, [segments, ready]);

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
  }, [ready, authed, queryClient]);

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
            <Stack screenOptions={{ headerShown: false }} />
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
          </View>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
