import { Stack, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { aaApi, progressOf, type EmiCandidate, type Loan } from '@/features/connect-bank/aa-api';
import { BankWebView } from '@/features/connect-bank/BankWebView';
import { ApiError } from '@/lib/api';
import { rupees } from '@/lib/format';
import { useUserSocket } from '@/lib/socket';
import { colors } from '@/lib/theme';

type Step =
    | { name: 'enter' }
    | { name: 'approve'; consentId: string; url: string }
    | { name: 'waiting'; consentId: string }
    | { name: 'emi'; consentId: string; isSample: boolean; candidates: EmiCandidate[]; index: number }
    | { name: 'none'; isSample: boolean }
    | { name: 'loan'; consentId: string; isSample: boolean; emi: EmiCandidate }
    | { name: 'done'; loan: Loan }
    | { name: 'error'; message: string };

/** Give up waiting after the backend's own poll window (~2 min) plus margin. */
const WAIT_LIMIT_MS = 150_000;

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');

export default function ConnectBank() {
    const [step, setStep] = useState<Step>({ name: 'enter' });
    const [busy, setBusy] = useState(false);
    const stepRef = useRef(step);
    stepRef.current = step;

    const consentId = step.name === 'approve' || step.name === 'waiting' ? step.consentId : null;

    const showEmi = useCallback((id: string, isSample: boolean, candidates: EmiCandidate[]) => {
        setStep(candidates.length ? { name: 'emi', consentId: id, isSample, candidates, index: 0 } : { name: 'none', isSample });
    }, []);

    // Reload status from the backend (on socket connect/reconnect, events, WebView close). Never trust events alone.
    const checking = useRef(false);
    const refresh = useCallback(async () => {
        const s = stepRef.current;
        if ((s.name !== 'approve' && s.name !== 'waiting') || checking.current) return;
        checking.current = true;
        try {
            const p = progressOf(await aaApi.getConsent(s.consentId));
            if (stepRef.current.name !== s.name) return;
            if (p.kind === 'failed') setStep({ name: 'error', message: p.message });
            if (p.kind === 'done') {
                const r = await aaApi.getEmi(s.consentId);
                showEmi(s.consentId, r.isSample, r.candidates);
            }
        } catch (e) {
            // Network blip while waiting: keep waiting; socket reconnect will retry.
            if (!(e instanceof ApiError && e.status === 0)) setStep({ name: 'error', message: messageOf(e) });
        } finally {
            checking.current = false;
        }
    }, [showEmi]);

    useUserSocket(consentId !== null, {
        onConnect: () => void refresh(),
        events: {
            'aa:consent': (p: { consentId: string }) => p.consentId === consentId && void refresh(),
            'aa:data': (p: { consentId: string }) => p.consentId === consentId && void refresh(),
        },
    });

    // Timeout while waiting.
    useEffect(() => {
        if (step.name !== 'waiting') return;
        const t = setTimeout(
            () => setStep({ name: 'error', message: 'Your bank is taking too long to respond.' }),
            WAIT_LIMIT_MS,
        );
        return () => clearTimeout(t);
    }, [step.name]);

    const run = async (fn: () => Promise<void>) => {
        setBusy(true);
        try {
            await fn();
        } catch (e) {
            setStep({ name: 'error', message: messageOf(e) });
        } finally {
            setBusy(false);
        }
    };

    const connect = (mobile: string) =>
        run(async () => {
            const c = await aaApi.createConsent(mobile);
            setStep({ name: 'approve', consentId: c.consentId, url: c.url });
        });

    const useSample = () =>
        run(async () => {
            const r = await aaApi.loadSample();
            showEmi(r.consentId, true, r.candidates);
        });

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: 'Connect bank' }} />
            {step.name === 'approve' ? (
                <View style={{ flex: 1 }}>
                    <BankWebView
                        url={step.url}
                        onDone={() => {
                            setStep({ name: 'waiting', consentId: step.consentId });
                            void refresh();
                        }}
                    />
                    <Pressable accessibilityRole="button" onPress={() => setStep({ name: 'enter' })} style={styles.cancel}>
                        <Text style={{ color: colors.danger }}>Cancel</Text>
                    </Pressable>
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                    {step.name === 'enter' && <EnterMobile busy={busy} onConnect={connect} onSample={useSample} />}

                    {step.name === 'waiting' && (
                        <View style={styles.center}>
                            <ActivityIndicator size="large" color={colors.primary} />
                            <Text style={styles.h2}>Fetching your bank data…</Text>
                            <Text style={styles.muted}>Usually under 20 seconds. You can keep this screen open.</Text>
                            <Button label="Cancel" kind="secondary" onPress={() => setStep({ name: 'enter' })} />
                        </View>
                    )}

                    {step.name === 'emi' && (
                        <EmiCard
                            emi={step.candidates[step.index]}
                            isSample={step.isSample}
                            onYes={() => setStep({ name: 'loan', consentId: step.consentId, isSample: step.isSample, emi: step.candidates[step.index] })}
                            onNo={() =>
                                setStep(
                                    step.index + 1 < step.candidates.length
                                        ? { ...step, index: step.index + 1 }
                                        : { name: 'none', isSample: step.isSample },
                                )
                            }
                        />
                    )}

                    {step.name === 'none' && (
                        <Card title="No EMI found">
                            <Text style={styles.muted}>
                                {step.isSample ? 'No loan EMI in the sample data.' : "We couldn't spot a regular loan payment in your bank data."}
                            </Text>
                            {!step.isSample && <Button label="Use sample data" onPress={useSample} busy={busy} />}
                            <Button label="Try again" kind="secondary" onPress={() => setStep({ name: 'enter' })} />
                        </Card>
                    )}

                    {step.name === 'loan' && (
                        <LoanForm
                            emi={step.emi}
                            busy={busy}
                            onSubmit={(outstanding, annualRate) =>
                                run(async () => {
                                    const { loan } = await aaApi.confirmLoan(step.consentId, { emiCandidateId: step.emi.id, outstanding, annualRate });
                                    setStep({ name: 'done', loan });
                                })
                            }
                        />
                    )}

                    {step.name === 'done' && (
                        <Card title="Loan added ✅">
                            <Text style={styles.big}>{step.loan.name}</Text>
                            <Text style={styles.muted}>
                                {rupees(step.loan.outstandingAmount)} at {step.loan.interestRate}% · EMI {rupees(step.loan.emiAmount)} ·{' '}
                                {step.loan.tenureMonths} months left
                            </Text>
                            {/* A2 "Cut my loan cost" screen plugs in here. */}
                            <Button label="Done" onPress={() => router.replace('/')} />
                        </Card>
                    )}

                    {step.name === 'error' && (
                        <Card title="Couldn't connect your bank">
                            <Text style={styles.muted}>{step.message}</Text>
                            <Button label="Try again" onPress={() => setStep({ name: 'enter' })} />
                            <Button label="Use sample data" kind="secondary" onPress={useSample} busy={busy} />
                        </Card>
                    )}
                </ScrollView>
            )}
        </View>
    );
}

function EnterMobile({ busy, onConnect, onSample }: { busy: boolean; onConnect: (m: string) => void; onSample: () => void }) {
    const [mobile, setMobile] = useState('');
    const valid = /^[6-9]\d{9}$/.test(mobile);
    return (
        <Card title="Connect your bank">
            <Text style={styles.muted}>
                We use Setu Account Aggregator (RBI-regulated). You approve on the next screen; we only read transactions.
            </Text>
            <TextInput
                style={styles.input}
                placeholder="10-digit mobile linked to your bank"
                keyboardType="number-pad"
                maxLength={10}
                value={mobile}
                onChangeText={(t) => setMobile(t.replace(/\D/g, ''))}
            />
            {mobile.length === 10 && !valid && <Text style={styles.error}>Enter a valid Indian mobile number.</Text>}
            <Button label="Continue" onPress={() => onConnect(mobile)} disabled={!valid} busy={busy} />
            <Button label="Use sample data instead" kind="secondary" onPress={onSample} disabled={busy} />
        </Card>
    );
}

function EmiCard({ emi, isSample, onYes, onNo }: { emi: EmiCandidate; isSample: boolean; onYes: () => void; onNo: () => void }) {
    return (
        <Card title={`We found a ${rupees(emi.amount)} EMI`}>
            {isSample && <Text style={styles.badge}>SAMPLE DATA</Text>}
            <Text style={styles.muted}>Is this your home loan?</Text>
            {emi.reasons.map((r) => (
                <Text key={r} style={styles.reason}>• {r}</Text>
            ))}
            <Text style={styles.narration}>{emi.sampleNarration}</Text>
            <Button label="Yes, that's my loan" onPress={onYes} />
            <Button label="No" kind="secondary" onPress={onNo} />
        </Card>
    );
}

function LoanForm({ emi, busy, onSubmit }: { emi: EmiCandidate; busy: boolean; onSubmit: (o: number, r: number) => void }) {
    const [outstanding, setOutstanding] = useState('');
    const [rate, setRate] = useState('');
    const o = Number(outstanding);
    const r = Number(rate);
    const valid = o > 0 && o <= 1e9 && r > 0 && r <= 30;
    return (
        <Card title="A few loan details">
            <Text style={styles.muted}>Banks don't share loan balances via AA. Check your loan statement or bank app.</Text>
            <Text style={styles.label}>Outstanding balance (₹)</Text>
            <TextInput style={styles.input} keyboardType="number-pad" placeholder="e.g. 5000000" value={outstanding} onChangeText={(t) => setOutstanding(t.replace(/\D/g, ''))} />
            <Text style={styles.label}>Interest rate (% per year)</Text>
            <TextInput style={styles.input} keyboardType="decimal-pad" placeholder="e.g. 8.75" value={rate} onChangeText={(t) => setRate(t.replace(/[^\d.]/g, ''))} />
            <Text style={styles.muted}>EMI: {rupees(emi.amount)}</Text>
            <Button label="Save loan" onPress={() => onSubmit(o, r)} disabled={!valid} busy={busy} />
        </Card>
    );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <View style={styles.card}>
            <Text style={styles.h2}>{title}</Text>
            {children}
        </View>
    );
}

function Button({ label, onPress, kind = 'primary', disabled, busy }: { label: string; onPress: () => void; kind?: 'primary' | 'secondary'; disabled?: boolean; busy?: boolean }) {
    const off = disabled || busy;
    const primary = kind === 'primary';
    return (
        <Pressable
            accessibilityRole="button"
            disabled={off}
            onPress={onPress}
            style={[styles.button, primary ? styles.primary : styles.secondary, off && { opacity: 0.5 }]}
        >
            {busy && primary ? <ActivityIndicator color="#fff" /> : <Text style={primary ? styles.primaryText : styles.secondaryText}>{label}</Text>}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    body: { padding: 20, gap: 16 },
    center: { alignItems: 'center', gap: 12, paddingTop: 80 },
    card: { backgroundColor: colors.card, borderRadius: 14, padding: 18, gap: 12, borderWidth: 1, borderColor: colors.border },
    h2: { fontSize: 20, fontWeight: '700', color: colors.text },
    big: { fontSize: 17, fontWeight: '600', color: colors.text },
    muted: { color: colors.muted, fontSize: 15, lineHeight: 21 },
    label: { color: colors.text, fontWeight: '600' },
    reason: { color: colors.text, fontSize: 14 },
    narration: { color: colors.muted, fontSize: 12, fontFamily: 'monospace' },
    badge: { alignSelf: 'flex-start', backgroundColor: '#FEF3C7', color: '#92400E', fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    input: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
    error: { color: colors.danger },
    button: { borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
    primary: { backgroundColor: colors.primary },
    secondary: { backgroundColor: 'transparent' },
    primaryText: { color: '#fff', fontSize: 16, fontWeight: '600' },
    secondaryText: { color: colors.primary, fontSize: 15, fontWeight: '600' },
    cancel: { alignItems: 'center', padding: 14, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
});
