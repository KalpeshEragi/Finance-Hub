/** Wait until `check` returns truthy (for work done after an HTTP reply). */
export async function waitFor(check: () => unknown | Promise<unknown>, timeoutMs = 3000, stepMs = 15): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
        if (await check()) return;
        if (Date.now() > end) throw new Error('waitFor timed out');
        await new Promise((r) => setTimeout(r, stepMs));
    }
}
