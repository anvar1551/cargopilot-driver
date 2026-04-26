import { useIsFocused } from "@react-navigation/native";
import * as React from "react";
import { AppState, type AppStateStatus } from "react-native";

export const QUERY_DEFAULTS = {
  staleTime: 45_000,
  gcTime: 10 * 60_000,
  refetchOnWindowFocus: false as const,
  refetchOnReconnect: true as const,
  refetchOnMount: false as const,
  retry: 1,
};

export function useAdaptiveRefetchInterval(
  intervalMs: number,
  options?: { enabled?: boolean },
): number | false {
  const isFocused = useIsFocused();
  const [appState, setAppState] = React.useState<AppStateStatus>(AppState.currentState);
  const enabled = options?.enabled ?? true;

  React.useEffect(() => {
    const sub = AppState.addEventListener("change", setAppState);
    return () => sub.remove();
  }, []);

  if (!enabled) return false;
  if (!isFocused) return false;
  if (appState !== "active") return false;
  return intervalMs;
}
