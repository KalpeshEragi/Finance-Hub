import { Pressable, Text, View } from 'react-native';

import { colors } from '@/lib/theme';

/** Web (dev only): no WebView. Open Setu in a new tab from a click (popup blockers), then come back. */
export function BankWebView({ url, onDone }: { url: string; onDone: () => void }) {
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
            <Pressable accessibilityRole="button" onPress={() => window.open(url, '_blank', 'noopener')} style={{ padding: 12 }}>
                <Text style={{ color: colors.primary, fontWeight: '600' }}>Open Setu to approve</Text>
            </Pressable>
            <Text style={{ color: colors.muted, textAlign: 'center' }}>Approve in the Setu tab, then come back.</Text>
            <Pressable accessibilityRole="button" onPress={onDone} style={{ padding: 12 }}>
                <Text style={{ color: colors.primary, fontWeight: '600' }}>I've approved</Text>
            </Pressable>
        </View>
    );
}
