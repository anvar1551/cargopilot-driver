import axios from "axios";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { getToken, logout } from "./auth";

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
  const envUrl = (process.env.EXPO_PUBLIC_API_URL?.trim() || "https://api.cargopilot-app.com").replace(
    /\/+$/,
    "",
  );

  try {
    const parsed = new URL(envUrl);
    if (!isLocalhostHost(parsed.hostname)) return envUrl;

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
  const token = await getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url ?? "");
    const isLoginCall = reqUrl.includes("/api/auth/login");

    if (status === 401 && !isLoginCall) {
      await logout();
      unauthorizedHandler?.();
    }

    return Promise.reject(error);
  },
);
