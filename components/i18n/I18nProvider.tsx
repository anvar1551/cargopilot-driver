"use client";

import * as SecureStore from "expo-secure-store";
import * as React from "react";
import { Platform } from "react-native";

import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  localeLabels,
  messages,
  type Locale,
} from "@/lib/i18n/messages";

type TranslateValues = Record<string, string | number>;

type I18nContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, values?: TranslateValues) => string;
  localeLabels: Record<Locale, string>;
};

const I18nContext = React.createContext<I18nContextValue | null>(null);

function getNestedValue(
  source: Record<string, unknown>,
  key: string,
): string | null {
  const parts = key.split(".");
  let current: unknown = source;

  for (const part of parts) {
    if (!current || typeof current !== "object" || !(part in current)) {
      return null;
    }
    current = (current as Record<string, unknown>)[part];
  }

  return typeof current === "string" ? current : null;
}

function interpolate(template: string, values?: TranslateValues) {
  if (!values) return template;

  return Object.entries(values).reduce((result, [name, value]) => {
    return result.replaceAll(`{${name}}`, String(value));
  }, template);
}

function browserLocale(): string {
  if (typeof navigator !== "undefined" && navigator.language) {
    return navigator.language.toLowerCase();
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
  } catch {
    return DEFAULT_LOCALE;
  }
}

async function readStoredLocale() {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return window.localStorage.getItem(LOCALE_STORAGE_KEY);
    }
    return await SecureStore.getItemAsync(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

async function persistLocale(locale: Locale) {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      return;
    }
    await SecureStore.setItemAsync(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore persistence errors.
  }
}

function normalizeLocale(value: string | null | undefined): Locale {
  if (value === "en" || value === "ru" || value === "uz") return value;
  const lang = String(value ?? browserLocale()).toLowerCase();
  if (lang.startsWith("ru")) return "ru";
  if (lang.startsWith("uz")) return "uz";
  return DEFAULT_LOCALE;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = React.useState<Locale>(DEFAULT_LOCALE);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      const stored = await readStoredLocale();
      setLocale(normalizeLocale(stored));
      setReady(true);
    })();
  }, []);

  React.useEffect(() => {
    if (!ready) return;
    void persistLocale(locale);
  }, [locale, ready]);

  const value = React.useMemo<I18nContextValue>(() => {
    const dictionary =
      messages?.[locale] ??
      messages?.[DEFAULT_LOCALE] ??
      ({} as Record<string, unknown>);

    return {
      locale,
      setLocale,
      localeLabels,
      t: (key, values) => {
        const localized = getNestedValue(
          dictionary as Record<string, unknown>,
          key,
        );
        const fallback = getNestedValue(
          messages[DEFAULT_LOCALE] as Record<string, unknown>,
          key,
        );
        return interpolate(localized ?? fallback ?? key, values);
      },
    };
  }, [locale]);

  if (!ready) return null;

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = React.useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return context;
}
