"use client";

import { useRouter } from "expo-router";
import * as React from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { api, formatApiError } from "../../lib/api";
import { getToken, setAuthSession, authEpoch } from "../../lib/auth";
import { requestLogin, type MembershipChoice } from "../../lib/session-contract";
import { useI18n } from "../../components/i18n/I18nProvider";

function canUseDriverApp(user: any) {
  const permissionCodes = Array.isArray(user?.permissionCodes)
    ? user.permissionCodes.map((value: unknown) => String(value ?? ""))
    : [];

  return permissionCodes.includes("drivers.telemetry");
}

export default function LoginScreen() {
  const router = useRouter();
  const { t } = useI18n();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [choices, setChoices] = React.useState<MembershipChoice[]>([]);
  const [selected, setSelected] = React.useState("");
  const busy = React.useRef(false);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  React.useEffect(() => {
    (async () => {
      const token = await getToken();
      if (token) router.replace("/(tabs)");
    })();
  }, [router]);

  const onLogin = async () => {
    if (busy.current) return;
    setError(null);

    if (!email.trim() || !password.trim()) {
      setError(t("login.errors.required"));
      return;
    }
    if (choices.length && !selected) { setError("Choose your company membership."); return; }
    busy.current = true;
    const epoch = authEpoch();

    try {
      setLoading(true);

      const result = await requestLogin((path, body) => api.post(path, body), { email, password }, choices, selected || undefined);
      if (!mounted.current || epoch !== authEpoch()) return;
      if (result.choices) { setChoices(result.choices); setSelected(""); return; }
      const { token, refreshToken, user } = result.session!;

      if (!token || !refreshToken || !user) {
        throw new Error(t("login.errors.invalidResponse"));
      }

      if (!canUseDriverApp(user)) {
        throw new Error(t("login.errors.notDriver"));
      }

      await setAuthSession({ token, refreshToken, user, expectedEpoch: epoch });
      setPassword(""); setChoices([]);

      router.replace("/(tabs)");
    } catch (e: any) {
      if (mounted.current) { setPassword(""); setChoices([]); setSelected(""); setError(formatApiError(e)); }
    } finally {
      busy.current = false;
      if (mounted.current) setLoading(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.bgLayer}>
        <View style={styles.blobA} />
        <View style={styles.blobB} />
      </View>

      <KeyboardAvoidingView
        style={styles.center}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{t("login.badge")}</Text>
          </View>

          <Text style={styles.title}>{t("login.title")}</Text>
          <Text style={styles.subtitle}>{t("login.subtitle")}</Text>

          <Text style={styles.label}>{t("login.email")}</Text>
          <TextInput
            value={email}
            editable={!loading}
            onChangeText={value => { setEmail(value); setChoices([]); setSelected(""); }}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder={t("login.emailPlaceholder")}
            placeholderTextColor="#6B7280"
            style={styles.input}
          />

          <Text style={styles.label}>{t("login.password")}</Text>
          <TextInput
            value={password}
            editable={!loading}
            onChangeText={value => { setPassword(value); setChoices([]); setSelected(""); }}
            secureTextEntry
            placeholder={t("login.passwordPlaceholder")}
            placeholderTextColor="#6B7280"
            style={styles.input}
          />

          {choices.length > 0 && <View>
            <Text style={styles.label}>Choose tenant and company</Text>
            {choices.map(choice => <Pressable key={choice.companyMembershipId} disabled={loading} onPress={() => setSelected(choice.companyMembershipId)} accessibilityRole="radio" accessibilityState={{ checked: selected === choice.companyMembershipId }} style={styles.input}>
              <Text>{selected === choice.companyMembershipId ? "● " : "○ "}{choice.tenantName} / {choice.companyName}</Text>
            </Pressable>)}
            <Text>Changing context requires logout and a fresh login.</Text>
          </View>}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable
            onPress={onLogin}
            disabled={loading}
            style={[styles.button, loading ? styles.disabled : null]}
          >
            <Text style={styles.buttonText}>
              {loading ? t("login.submitting") : t("login.submit")}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#E2E8F0",
  },
  bgLayer: {
    ...StyleSheet.absoluteFillObject,
    overflow: "hidden",
  },
  blobA: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 200,
    backgroundColor: "rgba(14,165,233,0.22)",
    top: -80,
    left: -60,
  },
  blobB: {
    position: "absolute",
    width: 360,
    height: 360,
    borderRadius: 220,
    backgroundColor: "rgba(15,23,42,0.10)",
    right: -120,
    bottom: -120,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 430,
    backgroundColor: "rgba(255,255,255,0.94)",
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    shadowColor: "#0F172A",
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: "#E2E8F0",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 10,
  },
  badgeText: {
    color: "#334155",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  title: { color: "#0F172A", fontSize: 26, fontWeight: "800" },
  subtitle: {
    color: "#475569",
    marginTop: 4,
    marginBottom: 14,
    fontSize: 13,
  },
  label: {
    color: "#334155",
    fontSize: 12,
    marginTop: 10,
    marginBottom: 6,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: "#0F172A",
  },
  button: {
    marginTop: 16,
    backgroundColor: "#0F172A",
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: "center",
  },
  disabled: {
    opacity: 0.7,
  },
  buttonText: { color: "white", fontWeight: "700", fontSize: 15 },
  error: { color: "#B91C1C", marginTop: 10, fontWeight: "600" },
});
