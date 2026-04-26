"use client";

import * as SecureStore from "expo-secure-store";
import * as React from "react";
import { Platform, useColorScheme } from "react-native";

export type AppThemeMode = "system" | "light" | "dark";
export type AppResolvedTheme = "light" | "dark";

type Palette = {
  background: string;
  backgroundSoft: string;
  card: string;
  cardGlass: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primarySoft: string;
  success: string;
  danger: string;
  shadow: string;
  tabBar: string;
  tabBarBorder: string;
};

const THEME_MODE_STORAGE_KEY = "cargopilot_driver_theme_mode";

const PALETTES: Record<AppResolvedTheme, Palette> = {
  light: {
    background: "#EEF3FF",
    backgroundSoft: "#F6F9FF",
    card: "#FFFFFF",
    cardGlass: "rgba(255,255,255,0.72)",
    border: "rgba(134, 159, 206, 0.28)",
    text: "#0D1A33",
    textMuted: "#5D6B88",
    primary: "#2E6BFF",
    primarySoft: "rgba(46,107,255,0.14)",
    success: "#1A9E6D",
    danger: "#DF2E6D",
    shadow: "rgba(14, 33, 73, 0.16)",
    tabBar: "rgba(255,255,255,0.82)",
    tabBarBorder: "rgba(122, 149, 199, 0.25)",
  },
  dark: {
    background: "#060A14",
    backgroundSoft: "#0E1528",
    card: "#111B34",
    cardGlass: "rgba(17,27,52,0.66)",
    border: "rgba(143, 174, 238, 0.21)",
    text: "#E7EEFF",
    textMuted: "#9FB0D2",
    primary: "#5D8FFF",
    primarySoft: "rgba(93,143,255,0.16)",
    success: "#3CD0A0",
    danger: "#FF5B9A",
    shadow: "rgba(2, 8, 23, 0.5)",
    tabBar: "rgba(14, 21, 40, 0.88)",
    tabBarBorder: "rgba(143, 174, 238, 0.2)",
  },
};

type ThemeContextValue = {
  mode: AppThemeMode;
  setMode: (mode: AppThemeMode) => void;
  resolvedTheme: AppResolvedTheme;
  palette: Palette;
};

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

async function readStoredThemeMode() {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const value = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
      return value === "light" || value === "dark" || value === "system"
        ? value
        : null;
    }
    const value = await SecureStore.getItemAsync(THEME_MODE_STORAGE_KEY);
    return value === "light" || value === "dark" || value === "system"
      ? value
      : null;
  } catch {
    return null;
  }
}

async function persistThemeMode(mode: AppThemeMode) {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
      return;
    }
    await SecureStore.setItemAsync(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [ready, setReady] = React.useState(false);
  const [mode, setMode] = React.useState<AppThemeMode>("system");

  React.useEffect(() => {
    (async () => {
      const stored = await readStoredThemeMode();
      if (stored) setMode(stored);
      setReady(true);
    })();
  }, []);

  React.useEffect(() => {
    if (!ready) return;
    void persistThemeMode(mode);
  }, [mode, ready]);

  const resolvedTheme: AppResolvedTheme =
    mode === "system" ? (systemScheme === "dark" ? "dark" : "light") : mode;

  const value = React.useMemo<ThemeContextValue>(
    () => ({
      mode,
      setMode,
      resolvedTheme,
      palette: PALETTES[resolvedTheme],
    }),
    [mode, resolvedTheme],
  );

  if (!ready) return null;

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const context = React.useContext(ThemeContext);
  if (!context) {
    throw new Error("useAppTheme must be used within ThemeProvider");
  }
  return context;
}

