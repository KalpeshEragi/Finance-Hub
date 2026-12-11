import { Stack } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthContext';
import { colors } from '@/lib/theme';

// Home. Connect bank (T8) and Save money (A2) plug in here.
export default function Home() {
    const { user, signOut } = useAuth();
    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: 'Finance Hub' }} />
            <Text style={styles.hello}>Hi {user?.name?.split(' ')[0] ?? 'there'} 👋</Text>
            <Text style={styles.muted}>Connect your bank to find your home loan EMI and see how to pay less interest.</Text>

            <View style={[styles.card, styles.disabled]}>
                <Text style={styles.cardTitle}>Connect bank</Text>
                <Text style={styles.muted}>Coming next (T8)</Text>
            </View>

            <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.link}>
                <Text style={{ color: colors.danger }}>Sign out</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, padding: 20, gap: 16, backgroundColor: colors.bg },
    hello: { fontSize: 24, fontWeight: '700', color: colors.text },
    muted: { color: colors.muted, fontSize: 15, lineHeight: 21 },
    card: { backgroundColor: colors.card, borderRadius: 14, padding: 18, gap: 4, borderWidth: 1, borderColor: colors.border },
    cardTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
    disabled: { opacity: 0.6 },
    link: { alignSelf: 'center', padding: 12 },
});
