/** Backend base URL, set in .env as EXPO_PUBLIC_API_URL (public; never put secrets here). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
