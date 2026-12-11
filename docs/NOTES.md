# Interview notes — FinanceHub "Cut my loan cost"

## One-line pitch
User connects their bank with consent, we find their home-loan EMI, and show how much interest they save by prepaying or switching rate.

## Key words
- **Account Aggregator (AA):** RBI system to share bank data with the user's consent. No passwords, no scraping.
- **FIU:** the app asking for data (us). **FIP:** the bank. **Setu:** our AA gateway.
- **Consent:** user approves what data, for how long, for what purpose.
- **Webhook:** Setu calls our server when something changes.
- **EMI:** fixed monthly loan payment.

## System at a glance
```mermaid
flowchart LR
  App[Expo app] -- REST + JWT --> API[Backend: laptop + tunnel]
  API -- Socket.IO events --> App
  API -- REST + token --> Setu[Setu AA sandbox]
  Setu -- webhook --> API
  API --> DB[(MongoDB Atlas)]
  Setu --> Bank[Bank / FIP]
```

## Full flow
```mermaid
sequenceDiagram
  participant U as User (app)
  participant B as Our backend
  participant S as Setu
  U->>B: Connect bank (mobile no.)
  B->>S: Create consent
  S-->>B: consentId + approval URL
  B-->>U: approval URL
  U->>S: Approve in WebView (OTP, pick account)
  S-->>U: redirect -> WebView closes
  S->>B: webhook: consent changed
  B->>S: get consent status (verify)
  B->>S: create data session
  S->>B: webhook: data ready
  B->>S: fetch transactions
  B->>B: save (dedupe by txnId) + detect EMI
  B-->>U: socket: "Found ₹X EMI"
  U->>B: Yes + balance + rate
  B-->>U: savings: rupees + months saved
```

## Consent states
```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> ACTIVE: user approves
  PENDING --> REJECTED: user declines
  ACTIVE --> EXPIRED
  ACTIVE --> REVOKED
  REJECTED --> [*]: show "Try again"
```

## Safety nets (say these!)
- **Keys only on backend.** App never sees Setu secrets.
- **Webhook = hint.** We re-check with Setu before trusting it; secret token in webhook URL.
- **15 s backup poll** if webhook is late.
- **Dedupe** by bank `txnId` → no double transactions.
- **Socket drops** → app reloads status once.
- **No EMI in test data** → "Use sample data" (clearly labelled).

## EMI detection (simple rule)
DEBIT, same amount (±2%), every 25–35 days, 3+ times. "EMI/LOAN/NACH" in narration = more confident. User confirms.

## Loan maths (why it matters)
- EMI = interest part + principal part. Early on, most is interest.
- Prepaying cuts principal → less interest every month after → fewer months.
- Example: ₹50L, 8.75%, 20 yrs → EMI ≈ ₹44,186; ₹2L prepay early saves lakhs, not thousands.

## Honest limits
- Setu **sandbox**, not live. Live needs a regulated FIU + KYC.
- Loans aren't an AA data type → user confirms balance and rate.
- Backend runs on my laptop via a Cloudflare tunnel: Setu sandbox refused Render's servers (403), likely non-Indian IPs. Production would use an Indian cloud region.

## If asked "what next?"
Live FIU onboarding, refinance offers from partner banks, push notifications, PDF statement import.

## How the backend is built (talking points)
- **One step function** `syncConsent`: GET, webhook and backup poll all call it. Idempotent → duplicate webhooks are harmless.
- **Per-consent lock** (in-memory): webhook + poll racing can't create two Setu sessions. Fine for one instance; multi-instance would need a DB lock.
- **Webhook:** secret in path, constant-time compare, wrong secret → 404. Reply 200 first, work after (Setu has no retries).
- **Backup poll:** 15 s wait, then every 5 s; 5 min window after consent create (OTP time), 2 min after other steps. Restart cancels old poll.
- **Dedupe:** unique partial index (userId, externalId); upsert with `$setOnInsert` → re-import adds 0.
- **EMI rule** = D18; confidence from count, keywords, amount spread; returns reasons the app can show.
- **Confirm loan:** atomic claim → double tap makes one loan. Tenure from EMI/balance/rate (temp helper until K1).
- **Sample data:** same flow as Setu, rows tagged `[Sample]`, `source: sample`.
- **Socket.IO:** JWT on handshake, room `user:<id>`; test proves other users get nothing.
- **Tests:** Jest + in-memory Mongo + supertest; Setu mocked. 70 tests.

## Setu webhook facts (docs, 11 Dec)
- Types: `CONSENT_STATUS_UPDATE`, `SESSION_STATUS_UPDATE`. Body has `consentId`, `dataSessionId`, `data.status`.
- No signature documented; no retries yet → our secret path + re-fetch + backup poll cover it.
- URL set on Bridge: `https://<tunnel>/aa/webhook/<SETU_WEBHOOK_SECRET>` (tunnel URL changes per restart).

## Setu integration: what we tried (story for interview)
1. **Built it properly:** Setu client (token cache, retry on 401), consent API, webhook with secret URL, backup poll, import with dedupe, EMI detection. 71 tests, Setu mocked.
2. **Deployed to Render (US, then Singapore):** health OK, but Setu login → 403. Same keys work from my laptop → Setu sandbox seems to block non-Indian servers.
3. **Moved backend to laptop + Cloudflare tunnel** (free public URL). Consent create via tunnel → 201. Setu reachable.
4. **Approval step failed on Setu's side:** approval page redirects to `aa-staging.setu.co`, which has no DNS record (11 Dec). So no consent can be approved → no real webhook/data.
5. **Fallback = sample data:** same pipeline (import → EMI detect → confirm loan), rows tagged `[Sample]`. Demo shows the real flow; Setu swaps in when their sandbox is back.
- **Lesson:** design for third-party failure — mock in tests, sample-data path, clear source labels.
