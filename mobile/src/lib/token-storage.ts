import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'finance-hub.jwt';

// Secure store on phone (Keychain / Keystore). Web has no secure store, so dev-only fallback to localStorage.
const isWeb = Platform.OS === 'web';

export async function getToken(): Promise<string | null> {
    if (isWeb) return globalThis.localStorage?.getItem(KEY) ?? null;
    return SecureStore.getItemAsync(KEY);
}

export async function setToken(token: string): Promise<void> {
    if (isWeb) return void globalThis.localStorage?.setItem(KEY, token);
    await SecureStore.setItemAsync(KEY, token);
}

export async function clearToken(): Promise<void> {
    if (isWeb) return void globalThis.localStorage?.removeItem(KEY);
    await SecureStore.deleteItemAsync(KEY);
}
