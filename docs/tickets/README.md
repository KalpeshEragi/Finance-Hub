# Tickets — Setu mobile demo

Spec: `docs/specs/setu-aa-connect-bank.md`. Check-in 6 pm: unstarted Andrew tickets move to Omkar.
Status: ⬜ todo · 🟨 doing · ✅ done

## Shared
| ID | Owner | Title | Depends | Status |
|---|---|---|---|---|
| T0 | all | Revoke leaked Gemini key; add Jest to backend | — | ✅ |
| T1 | Omkar | Atlas M0 + public backend (laptop + Cloudflare tunnel, D8) | — | 🟨 tunnel + consent 201 + sample flow OK; Setu approval host down (`aa-staging.setu.co` no DNS) |

## Omkar — Setu
| ID | Title | Depends | Status |
|---|---|---|---|
| T2 | Setu client: token cache, consent/session calls | T0 | ✅ |
| T3 | `AaConsent` model + `POST/GET /aa/consents` | T2 | ✅ |
| T4 | Webhook `/aa/webhook/:secret` + verify + 15 s backup poll | T3 | ✅ |
| T5 | Auto session → import (map + dedupe `externalId`) | T4 | ✅ |
| T6 | EMI detector + `/emi`, `/confirm-loan`, `/sample` | T5 | ✅ (tenure via temp helper until K1) |
| T7 | Socket.IO with JWT rooms + events | T3 | ✅ |
| T8 | Expo Connect bank screen (WebView, socket, errors) | T7, A1 | 🟨 built; sample flow OK on web; real phone + Setu approval not yet tested |

## Kalpesh — loan engine
| ID | Title | Depends | Status |
|---|---|---|---|
| K1 | Correct amortisation: tenure, interest/principal split + tests | T0 | ⬜ |
| K2 | Prepay + lower-rate savings API + tests | K1 | ⬜ |
| K3 | Atomic payment + loan update (Mongo transaction) | K1, T1 | ⬜ |

## Andrew — app
| ID | Title | Depends | Status |
|---|---|---|---|
| A1 | Expo app shell: `mobile/`, expo-router, login, secure-store JWT, API client | — | ✅ (built by Omkar) |
| A2 | "Cut my loan cost" screen: sliders, ₹ + months saved, safe-to-prepay | A1, K2 | ⬜ |

## Final
| ID | Owner | Title | Status |
|---|---|---|---|
| F1 | all | Merge to `demo`, sandbox run end to end, fix README, backup video | ⬜ |

---

## T0 Setup
- Revoke key in Google console; remove from code; read from env.
- Add Jest + ts-jest; `npm test` runs.
- **Done:** `npm test` green; no key in code.

## T1 Deploy
- Atlas M0 cluster, IP allow-list for Render. Render web service, env vars from `.env` names, auto-deploy `demo`.
- Set Bridge webhook/notification URL to `https://<render>/aa/webhook/<secret>`.
- **Done:** `GET /health` on Render URL works; Atlas connected.
- **11 Dec:** Setu login 403 from Render (Oregon + Singapore) → moved to laptop + Cloudflare quick tunnel (D8). `node backend/scripts/setu-consent-check.mjs <tunnel-url>` → consent 201.
- **Run:** `cd backend && npm run build && node dist/main.js`, then `cloudflared tunnel --url http://localhost:3000`. Put new URL in Bridge callback + app.
- **11 Dec, later:** Bridge callback set to tunnel. Approval page redirects to `aa-staging.setu.co` (no DNS) → can't approve, no real webhook yet. Sample flow via tunnel OK: sample 201 → EMI ₹44,186 top → confirm loan 201, repeat 200 (no duplicate). SIP ₹10,000 also listed (fits D18; user picks).

## T2 Setu client (`backend/src/services/setu/`)
- Login, cache token, refresh on expiry/401 once.
- `createConsent`, `getConsent`, `createSession`, `getSession`. Typed responses.
- **Done:** unit tests with mocked fetch; one manual sandbox call.

## T3 Consents API
- Model per spec. `POST /aa/consents` validates 10-digit mobile.
- **Done:** returns url; status stored; tests.

## T4 Webhook
- Public route, secret in path (env `SETU_WEBHOOK_SECRET`), constant-time compare.
- Never trust body: re-fetch consent/session from Setu. Idempotent (same event twice = no harm). Always 200 fast.
- Backup: no update 15 s after a step → poll every 5 s up to 2 min.
- **Done:** tests: bad secret 401/404, duplicate webhook, poll fallback.

## T5 Import
- ACTIVE → create session. COMPLETED/PARTIAL → map txns (spec), upsert by (userId, externalId).
- Add `source`, `externalId` to Transaction + unique partial index.
- **Done:** importing twice = same count; mapper tests.

## T6 EMI + loan confirm
- Rule per D18; returns candidates with confidence + reasons.
- `/confirm-loan` creates Loan (uses K1 engine when ready). `/sample` loads labelled sample.
- **Done:** detector tests (match, no match, noise, ±2%).

## T7 Socket.IO
- JWT on handshake, join `user:<id>`, emit `aa:consent`, `aa:data`.
- **Done:** another user's socket gets nothing (test).

## T8 Connect bank screen
- Mobile input → WebView → close on `redirectUrl` → waiting state → EMI card (Yes/No) → balance + rate form → go to A2.
- Socket listen; on reconnect `GET /aa/consents/:id`. Errors + Try again. "Use sample data".
- **Done:** works on phone via Expo Go against Render.
- **11 Dec:** `mobile/src/app/(app)/connect.tsx`. Steps: mobile → Setu WebView (closes on `SETU_REDIRECT_PREFIX`) → waiting (socket `aa:consent`/`aa:data` + `GET` on every socket connect; events only trigger a re-check) → EMI card (Yes/No, next candidate) → balance + rate → loan saved. Errors and 2.5 min timeout → message + Try again + Use sample data. Web: no WebView, "Open Setu" link + "I've approved".
- **Checked (web, tunnel):** consent create → approve step → waiting (2 status checks: socket connect + close); sample → ₹44,186 card (SAMPLE badge) → ₹50L, 8.75% → loan 240 months.
- **Open:** real phone in Expo Go; real approval blocked by Setu outage (T1); A2 link from "Loan added".

## A1 App shell (done 11 Dec)
- `mobile/`: Expo SDK 58, expo-router (`src/app`), `Stack.Protected` auth guard. Sign in / create account, JWT in secure store (web: localStorage, dev only), `/auth/me` check on start, 401 → sign out.
- API client `src/lib/api.ts`: base URL from `EXPO_PUBLIC_API_URL` (`mobile/.env`, see `.env.example`), 20 s timeout, backend message shown on errors.
- **Run:** `cd mobile && npm install && npx expo start` (phone: Expo Go; web: press `w`).
- **Checked:** tsc, expo-doctor 20/20; on web via tunnel: wrong password message, sign up → Home, reload keeps session, sign out clears token. Not yet on a real phone.

## K1–K3, A1–A2
See acceptance criteria in spec + `docs/mobile-redesign-strategy.md` (team split). Test cases: ₹50L, 8.75%, 20y → 240 months, EMI ≈ ₹44,186.
