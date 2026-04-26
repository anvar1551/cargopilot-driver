import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "cargopilot_token";
const USER_KEY = "cargopilot_user";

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
  await Promise.all([clearToken(), clearUser()]);
}
