/** ₹44,186 (Indian grouping). */
export function rupees(n: number): string {
    return `₹${Math.round(n).toLocaleString('en-IN')}`;
}
