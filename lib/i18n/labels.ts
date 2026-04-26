import type { NavigationAppPreference } from "@/lib/navigation";
import type { Locale } from "@/lib/i18n/messages";

type TranslateValues = Record<string, string | number>;
type Translator = (key: string, values?: TranslateValues) => string;

function prettify(code: string) {
  return String(code || "").replaceAll("_", " ");
}

export function getStatusLabel(status: string | null | undefined, t: Translator) {
  if (!status) return t("common.none");
  const key = `status.${status}`;
  const value = t(key);
  return value === key ? prettify(status) : value;
}

export function getReasonLabel(reason: string | null | undefined, t: Translator) {
  if (!reason) return t("common.none");
  const key = `reason.${reason}`;
  const value = t(key);
  return value === key ? prettify(reason) : value;
}

export function getCashKindLabel(kind: string | null | undefined, t: Translator) {
  if (!kind) return t("common.none");
  const key = `cash.kind.${kind}`;
  const value = t(key);
  return value === key ? prettify(kind) : value;
}

export function getCashStatusLabel(status: string | null | undefined, t: Translator) {
  if (!status) return t("common.none");
  const key = `cash.status.${status}`;
  const value = t(key);
  return value === key ? prettify(status) : value;
}

export function getServiceTypeLabel(serviceType: string | null | undefined, t: Translator) {
  if (!serviceType) return t("common.none");
  const normalized = String(serviceType).trim().toLowerCase();
  const key = `serviceType.${normalized}`;
  const value = t(key);
  return value === key ? prettify(serviceType) : value;
}

export function getNavigationAppLabel(app: NavigationAppPreference, t: Translator) {
  return t(`navigation.apps.${app}.label`);
}

export function getNavigationAppSubtitle(app: NavigationAppPreference, t: Translator) {
  return t(`navigation.apps.${app}.subtitle`);
}

export function getLocaleLabel(locale: Locale, t: Translator) {
  return t(`locale.${locale}`);
}
