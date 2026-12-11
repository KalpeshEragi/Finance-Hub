import { useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import { ApiError } from '@/lib/api';
import { colors } from '@/lib/theme';

export default function SignIn() {
    const { signIn, signUp } = useAuth();
    const [mode, setMode] = useState<'in' | 'up'>('in');
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const canSubmit = email.trim() && password.length >= 6 && (mode === 'in' || name.trim()) && !busy;

    async function submit() {
        if (!canSubmit) return;
        setBusy(true);
        setError(null);
        try {
            if (mode === 'in') await signIn(email.trim(), password);
            else await signUp(name.trim(), email.trim(), password);
        } catch (e) {
            setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <SafeAreaView style={styles.screen}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.form}>
                <Text style={styles.title}>Finance Hub</Text>
                <Text style={styles.muted}>{mode === 'in' ? 'Sign in to continue' : 'Create your account'}</Text>

                {mode === 'up' && (
                    <TextInput style={styles.input} placeholder="Name" value={name} onChangeText={setName} autoComplete="name" />
                )}
                <TextInput
                    style={styles.input}
                    placeholder="Email"
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                />
                <TextInput
                    style={styles.input}
                    placeholder="Password (min 6)"
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                    onSubmitEditing={() => void submit()}
                />

                {error && <Text style={styles.error}>{error}</Text>}

                <Pressable
                    accessibilityRole="button"
                    disabled={!canSubmit}
                    onPress={() => void submit()}
                    style={[styles.button, !canSubmit && { opacity: 0.5 }]}
                >
                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{mode === 'in' ? 'Sign in' : 'Create account'}</Text>}
                </Pressable>

                <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                        setMode(mode === 'in' ? 'up' : 'in');
                        setError(null);
                    }}
                    style={styles.switch}
                >
                    <Text style={{ color: colors.primary }}>
                        {mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
                    </Text>
                </Pressable>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    form: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
    title: { fontSize: 28, fontWeight: '700', color: colors.text },
    muted: { color: colors.muted, marginBottom: 8 },
    input: {
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 16,
    },
    error: { color: colors.danger },
    button: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
    buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
    switch: { alignSelf: 'center', padding: 8 },
});
