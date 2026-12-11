import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, setUnauthorizedHandler } from '@/lib/api';
import { clearToken, getToken, setToken } from '@/lib/token-storage';

export type User = { id?: string; _id?: string; name: string; email: string };
type AuthResult = { token: string; user: User };

type AuthState = {
    user: User | null;
    /** True until the saved token has been checked. */
    loading: boolean;
    signIn: (email: string, password: string) => Promise<void>;
    signUp: (name: string, email: string, password: string) => Promise<void>;
    signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    const signOut = useCallback(async () => {
        await clearToken();
        setUser(null);
    }, []);

    // Restore session: saved token is only trusted after /auth/me accepts it.
    useEffect(() => {
        setUnauthorizedHandler(() => void signOut());
        (async () => {
            try {
                if (await getToken()) setUser(await api<User>('GET', '/auth/me'));
            } catch {
                await clearToken();
            } finally {
                setLoading(false);
            }
        })();
        return () => setUnauthorizedHandler(null);
    }, [signOut]);

    const finish = useCallback(async (result: AuthResult) => {
        await setToken(result.token);
        setUser(result.user);
    }, []);

    const signIn = useCallback(
        async (email: string, password: string) => finish(await api<AuthResult>('POST', '/auth/login', { email, password })),
        [finish],
    );
    const signUp = useCallback(
        async (name: string, email: string, password: string) =>
            finish(await api<AuthResult>('POST', '/auth/register', { name, email, password })),
        [finish],
    );

    const value = useMemo(() => ({ user, loading, signIn, signUp, signOut }), [user, loading, signIn, signUp, signOut]);
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
    return ctx;
}
