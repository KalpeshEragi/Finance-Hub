// Live check: create a real Setu sandbox consent through the deployed API.
// Usage: node scripts/setu-consent-check.mjs [baseUrl]
// Creates a throwaway test user with a random password (never printed).
import { randomBytes } from 'crypto';

const base = process.argv[2] || 'https://finance-hub-wm9y.onrender.com';
const email = `setu-check-${Date.now()}@example.test`;
const password = `Aa1!${randomBytes(12).toString('hex')}`;

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const reg = await call('POST', '/auth/register', { name: 'Setu Check', email, password });
console.log('register:', reg.status, reg.json.message ?? '');
const token = reg.json?.data?.token;
if (!token) process.exit(1);

const created = await call('POST', '/aa/consents', { mobile: '9999999999' }, token);
console.log('create consent:', created.status, created.json?.data?.status ?? created.json.message);
const c = created.json?.data;
if (!c?.consentId) process.exit(1);
console.log('approval URL host:', new URL(c.url).host);
console.log('open to approve (sandbox):', c.url);

const got = await call('GET', `/aa/consents/${c.consentId}`, null, token);
console.log('get consent:', got.status, got.json?.data?.status);
console.log('test user:', email);
