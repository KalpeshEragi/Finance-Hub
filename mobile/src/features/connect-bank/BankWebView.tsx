import { WebView } from 'react-native-webview';

import { SETU_REDIRECT_PREFIX } from './aa-api';

/** Setu approval page. Closes (onDone) when Setu redirects to our redirect URL. */
export function BankWebView({ url, onDone }: { url: string; onDone: () => void }) {
    const check = (next: string) => {
        if (next.startsWith(SETU_REDIRECT_PREFIX)) {
            onDone();
            return false;
        }
        return true;
    };
    return (
        <WebView
            source={{ uri: url }}
            onShouldStartLoadWithRequest={(req) => check(req.url)}
            onNavigationStateChange={(s) => void check(s.url)}
            startInLoadingState
        />
    );
}
