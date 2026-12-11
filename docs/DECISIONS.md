# Decisions — Setu AA mobile demo

Grill session, 11 Dec 2026. Each entry: decision, why, other options.

## D1. Scope: backend + Connect bank screen (Omkar)
- **Decision:** Omkar builds the Setu backend and the Expo "Connect bank" screen. If Andrew's tickets aren't started by check-in, Omkar takes them.
- **Why:** one person owns the whole bank flow end to end; demo can't depend on hand-offs.
- **Other options:** backend only (screen waits on Andrew).

## D2. Approval result: webhook (+ redirect to close WebView)
- **Decision:** Setu webhook tells our backend when consent/data changes. Each consent request sets its own `redirectUrl` (e.g. `https://financehub.app/setu/done`); the WebView catches it and closes.
- **Why:** webhooks are how production AA integrations work; good interview talking point.
- **Other options:** poll Setu only (simpler, less realistic); ngrok redirect.

## D3. Only the backend talks to Setu
- **Decision:** app → our `/aa/*` API → Setu. Keys live only in backend env.
- **Why:** secrets never ship in the app; one place to validate.
- **Other options:** app calls Setu directly (leaks keys).

## D4. `AaConsent` model in Mongo
- **Decision:** store userId, consentId, status, sessionId, timestamps.
- **Why:** needed to link webhooks to users, fetch data, show status.
- **Other options:** keep in memory (lost on restart; Render restarts often).

## D5. Transactions get `source` + `externalId` (Omkar)
- **Decision:** `source: 'setu'`, `externalId` = bank `txnId`, unique index on (userId, externalId).
- **Why:** re-imports can't create duplicates; Kalpesh's dedupe builds on it.
- **Other options:** dedupe by amount+date+narration (fragile).

## D6. Setu token cached in memory
- **Decision:** cache access token; refresh on expiry or 401.
- **Why:** simple; a restart just logs in again.
- **Other options:** store in DB/Redis (overkill).

## D7. Specs and tickets as Markdown
- **Decision:** `docs/specs/`, `docs/tickets/`.
- **Why:** fast, versioned with code, readable offline.
- **Other options:** GitHub issues; both.

## D8. Hosting: laptop + Cloudflare quick tunnel (changed 11 Dec)
- **Decision:** run the backend on Omkar's laptop (India); expose it with `cloudflared tunnel --url http://localhost:3000`. DB stays Atlas.
- **Why:** Setu sandbox login returns 403 from Render (Oregon and Singapore), but works from the laptop. Likely Setu blocks non-Indian IPs (assumption, not confirmed by Setu).
- **Other options:** ngrok free static domain (needs account), Indian cloud region (e.g. AWS Mumbai, costs), ask Setu to allow Render.
- **Risk:** quick-tunnel URL changes on each restart → update Bridge callback + app base URL; laptop must stay on during demo.
- **Was:** Render free (`finance-hub-wm9y`, still up for `/health`, Setu calls fail there).

## D9. Database: MongoDB Atlas M0
- **Why:** deployed backend needs a reachable DB; Atlas is a replica set, which Kalpesh's atomic loan updates need.
- **Other options:** local Mongo (unreachable from Render).

## D10. Deploy backend only
- **Why:** EMI detection is in the backend (TS); AI engine not needed for this flow.
- **Other options:** deploy AI engine too (more work, broken startup).

## D11. Webhook is a hint, not truth
- **Decision:** on webhook, re-fetch status from Setu. Webhook path carries a secret token.
- **Why:** a public URL can be called by anyone.
- **Other options:** trust body; signature check (not confirmed available).

## D12. Backup polling after 15 s
- **Decision:** if no webhook within 15 s, backend polls Setu.
- **Why:** demo never gets stuck if a webhook is late or lost.

## D13. Realtime to app: Socket.IO
- **Decision:** backend pushes `aa:consent` / `aa:data` events over Socket.IO.
- **Why:** works in Expo Go; easy; app is open during the flow.
- **Other options:** app polls backend every 2 s (simpler), Expo push (needs dev build), SSE (needs extra lib).

## D14. Socket auth by JWT + user room
- **Why:** each user only gets their own events.

## D15. On reconnect, reload status once
- **Decision:** `GET /aa/consents/:id` after reconnect; no constant polling.

## D16. Auto data fetch
- **Decision:** consent ACTIVE → backend creates data session → session-ready webhook → import + EMI detect.
- **Why:** user does nothing after approving.

## D17. `demo` branch auto-deploys
- **Why:** one integration point; Render deploys on merge.

## D18. EMI detection rule
- **Decision:** DEBIT, same amount ±2%, every 25–35 days, ≥3 times. Narration EMI/LOAN/NACH/ACH raises confidence. User confirms top match.
- **Why:** explainable, testable, no ML needed.

## D19. No-EMI fallback: "Use sample data" (labelled)
- **Why:** sandbox data may have no EMI; demo can't dead-end; stays honest.

## D20. Keep real dates (no date shifting)
- **Why:** honest data; loan screen uses the confirmed loan, not last-3-months.

## D21. Confirm → `Loan` record
- **Decision:** user enters balance + rate; Loan created with detected EMI; Kalpesh's engine computes tenure/savings.

## D22. Errors: message + "Try again"
- For consent REJECTED/EXPIRED/FAILED or fetch failure.

## D23. Mobile stack
- Latest Expo SDK, `expo-router`, `expo-secure-store` (JWT), `react-native-webview`. App in `mobile/` in this repo.

## D24. Tests: Jest in backend
- Unit tests: mapper, EMI detector, webhook handler (Setu mocked). One manual sandbox run.
- **Test deps (11 Dec):** `jest` + `ts-jest` (TS tests), `supertest` (call routes in-process), `mongodb-memory-server` (real Mongo in memory, so unique-index dedupe is really tested). Dev-only; never shipped.
- Tests live in `backend/tests/`, config `jest.config.js` + `tsconfig.test.json`. Run: `cd backend && npm test`.
