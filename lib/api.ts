import { cashContext, assertCashToken } from "./cash-intent";
import axios from "axios";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { getUser, getRefreshToken, getToken, logout, setAuthSession, authEpoch, authContext } from "./auth";

function isLocalhostHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function getExpoDevHostIp() {
  const constants = Constants as any;
  const hostUri =
    constants?.expoConfig?.hostUri ||
    constants?.manifest2?.extra?.expoClient?.hostUri ||
    constants?.manifest?.debuggerHost ||
    "";

  const host = String(hostUri).split(":")[0]?.trim();
  if (!host || isLocalhostHost(host)) return null;
  return host;
}

function resolveApiBaseUrl() {
  // Prefer local backend by default when env is missing.
  const envUrl = (process.env.EXPO_PUBLIC_API_URL?.trim() || "http://localhost:4000").replace(
    /\/+$/,
    "",
  );

  try {
    const parsed = new URL(envUrl);
    if (!isLocalhostHost(parsed.hostname)) return envUrl;

    // Keep localhost as-is for web dev in browser.
    if (Platform.OS === "web") {
      return envUrl;
    }

    const expoHostIp = getExpoDevHostIp();
    if (expoHostIp) {
      parsed.hostname = expoHostIp;
      return parsed.toString().replace(/\/+$/, "");
    }

    if (Platform.OS === "android") {
      parsed.hostname = "10.0.2.2";
      return parsed.toString().replace(/\/+$/, "");
    }

    return envUrl;
  } catch {
    return envUrl;
  }
}

export const BASE_URL = resolveApiBaseUrl();

export const api = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
});

const REFRESH_ENDPOINT = "/api/auth/refresh";
let refreshPromise: Promise<string | null> | null = null;
let refreshEpoch: string | null = null;

async function refreshAccessToken() {
  if (refreshPromise && refreshEpoch === authEpoch()) return refreshPromise;
  const started = authEpoch();
  refreshEpoch = started;

  refreshPromise = (async () => {
    const epoch = authEpoch();
    const refreshToken = await getRefreshToken();
    const context = authContext();
    if (!refreshToken || !context || epoch !== authEpoch()) return null;

    try {
      const response = await api.post(
        REFRESH_ENDPOINT,
        { refreshToken },
        {
          headers: {
            Authorization: undefined,
          },
        },
      );

      const nextToken = String(response?.data?.token ?? "").trim();
      const nextRefreshToken = String(response?.data?.refreshToken ?? "").trim();
      const user = response?.data?.user;

      if (epoch !== authEpoch()) return null;
      if (!nextToken || !nextRefreshToken || !user) throw new Error("Invalid refresh response");

      await setAuthSession({
        token: nextToken,
        refreshToken: nextRefreshToken,
        user, expectedEpoch: epoch, refreshContext: context,
      });

      return nextToken;
    } catch {
      if (epoch === authEpoch()) { await logout(); unauthorizedHandler?.(); }
      return null;
    }
  })().finally(() => { if (refreshEpoch === started) refreshPromise = null; });

  return refreshPromise;
}

export function formatApiError(error: any) {
  const status = Number(error?.response?.status ?? 0);
  const requestUrl = String(error?.config?.url ?? "");
  const rawData = error?.response?.data;
  const rawBody =
    typeof rawData === "string"
      ? rawData
      : rawData == null
        ? ""
        : JSON.stringify(rawData);
  const responseError = error?.response?.data?.error;
  if (responseError) return String(responseError);

  if (status === 404) {
    if (
      requestUrl.includes("/cash/collect") ||
      rawBody.includes("/cash/collect")
    ) {
      return "Cash collection endpoint is not available on this backend. Deploy the latest backend version.";
    }
    return `API route not found (${requestUrl || "unknown route"})`;
  }

  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "");

  if (code === "ECONNABORTED") {
    return `Request timeout while reaching ${BASE_URL}`;
  }

  if (
    code === "ERR_NETWORK" ||
    message.toLowerCase().includes("network error")
  ) {
    return `Cannot reach API at ${BASE_URL}`;
  }

  if (message) return message;

  return `Request failed for ${BASE_URL}`;
}

export async function checkApiHealth() {
  const response = await api.get("/api/health", {
    timeout: 8000,
    headers: {
      Authorization: undefined,
    },
  });

  return response.data;
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

api.interceptors.request.use(async (config) => {
  const url = String(config.url ?? "");
  if (url.includes("/api/auth/") || url === "/api/health") return config;
  const started = authEpoch();
  const token = await getToken();
  if ((config as any).cashContext && cashContext(await getUser()) !== (config as any).cashContext) throw new Error("Cash context changed; request denied.");
  if ((config as any).cashContext) assertCashToken(token, (config as any).cashContext);
  if ((config as any).proofContext && (config as any).proofContext !== authContext()) throw new Error("Proof context changed; request denied");
  if ((config as any).workContext && (config as any).workContext !== authContext()) throw new Error("Work context changed; request denied");
  const epoch = authEpoch();
  if (started !== epoch) throw new Error("Session changed; request denied");
  if ((config as any)._sessionEpoch != null && (config as any)._sessionEpoch !== epoch) throw new Error("Session changed; request denied");
  (config as any)._sessionEpoch = epoch;
  if (!token || !authContext()) throw new Error("Bound login required");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => {
    const epoch = (response.config as any)?._sessionEpoch;
    if (epoch != null && epoch !== authEpoch()) throw new Error("Session changed; late response discarded");
    return response;
  },
  async (error) => {
    const status = error?.response?.status;
    const config = error?.config ?? {};
    const reqUrl = String(config?.url ?? "");
    const isLoginCall = reqUrl.includes("/api/auth/login");
    const isRefreshCall = reqUrl.includes(REFRESH_ENDPOINT);
    const wasRetried = Boolean((config as any)?._retry);

    if (config._sessionEpoch != null && config._sessionEpoch !== authEpoch()) return Promise.reject(new Error("Session changed; late response discarded"));

    if (config.cashContext || config.proofContext || config.workContext) return Promise.reject(error);

    if (status === 401 && !isLoginCall && !isRefreshCall && !wasRetried) {
      const nextToken = await refreshAccessToken();
      if (config._sessionEpoch !== authEpoch()) return Promise.reject(new Error("Session changed; retry denied"));
      if (nextToken) {
        (config as any)._retry = true;
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${nextToken}`;
        return api.request(config);
      }
    }

    if (status === 401 && !isLoginCall && !isRefreshCall) {
      await logout();
      unauthorizedHandler?.();
    }

    return Promise.reject(error);
  },
);
