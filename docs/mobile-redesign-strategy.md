# Mobile Redesign Strategy (Sure interview, 12 Dec 2026)

Status as of 11 Dec 2026. Source of truth for the mobile demo; update as decisions change.

## Goal
Show Sure (sure.financial, a home-loan savings app in India) one working mobile flow before the interview:
**Connect bank → find loan EMI → show how to pay less interest.**
Don't convert the whole web app. Fit: Sure's Full Stack JD asks for loan calculators, financial data APIs and mobile app work.

## Audit findings (README vs code)
- **Security:** a Gemini API key is hardcoded in `ai-engine/app/services/agent_explanation_service.py` and the GitHub repo is public. Revoke the key; it stays in git history.
- Connect bank is fake: waits 2s, imports sample transactions (`frontend/app/dashboard/connect-bank/page.tsx`).
- PDF statement parser exists in the AI engine but no backend route or UI uses it.
- Digital Twin runs a browser mock (`frontend/lib/api/ai-engine.ts`), not the AI engine.
- README claims HTTP-only cookies and role-based access: neither exists (token cookie is readable by JS; no roles).
- README lists `/api/...` endpoints: there is no `/api` prefix and some listed routes don't exist.
- AI engine doesn't start: `google-generativeai` missing from `requirements.txt`. With it stubbed, 7 tests fail (e.g. "Rs. 1000" parsed as 0.1).
- `backend/.env.example` sets `AI_ENGINE_URL` to port 5000 (the backend's own port; engine is 8000).
- **Loan maths is wrong** (`backend/src/services/loan-advisor.service.ts`, `backend/src/controllers/loans.controller.ts`):
  - tenure = outstanding / EMI, ignoring interest (₹50L, 8.75%, 20y: app says 114 months, correct is 240)
  - prepayment saving formula: ₹2L prepay → app ₹2,917, correct ≈ ₹8.5L
  - recording an EMI subtracts the full EMI from principal (no interest split)
  - priority = biggest monthly interest, so a home loan can outrank a 36% credit card

## Feature scope
- Keep: login, transactions, loans, emergency fund, SMS text parsing
- Later: budget, goals, recurrings, PDF import, tax (slabs are FY 2024-25)
- Remove from mobile: Explore, Categories, Autopay, Security page, Virtual Twin, simulated credit score, stocks/investment advice

## Mobile approach
- Expo (React Native): team already knows React + TypeScript; backend already accepts `Authorization: Bearer` tokens.
- 4 screens only: Login → Connect bank → My loan → Save money.

## Team split
| Who | Feature |
|---|---|
| Omkar | Setu AA sandbox: consent → fetch transactions → detect EMI. Branch `setu-api-integration`. |
| Kalpesh | Correct loan engine (amortisation, interest/principal split, tests); dedupe imports by bank `txnId`; atomic payment + loan update (Mongo transactions need a replica set, e.g. Atlas). |
| Andrew | Expo app shell + "Cut my loan cost" screen: prepay and lower-rate sliders, rupees and months saved, "safe to prepay" that protects the emergency fund. |

## Omkar's Setu flow
User: Connect bank → enter mobile → Setu page in WebView → OTP, pick account, Approve → back in app → "We found a ₹X EMI. Is this your home loan?" → confirm, add balance and rate.

Backend steps (base URL sandbox `https://fiu-sandbox.setu.co`):
1. `POST /consents` → consent id + approval URL
2. App opens URL in WebView; Setu redirects to `redirectUrl` with `success`, `id`, `errorcode`
3. `GET /consents/:id` until `ACTIVE` (always confirm on the backend; don't trust the redirect)
4. `POST /sessions` with `consentId`, `dataRange`, `format: "json"`
5. `GET /sessions/:id` until `COMPLETED`/`PARTIAL`; transactions at `fips[].accounts[].data.account.transactions.transaction[]` (`txnId`, `amount`, `type` CREDIT/DEBIT, `narration`, `transactionTimestamp`)
6. Map to our transaction model (DEBIT → expense, narration → description, keep `txnId`)
7. Detect EMI: similar amount, ~monthly, 3+ times, narration words like EMI/loan

Rules: Setu keys only on the backend (`backend/.env`, never committed); poll instead of webhooks for the demo.

Verified by sandbox test call (11 Dec):
- Token: `POST https://orgservice-prod.setu.co/v1/users/login`, header `client: bridge`, body `{clientID, secret, grant_type: "client_credentials"}` → `access_token`, `refresh_token`.
- Calls: `Authorization: Bearer <token>` + `x-product-instance-id`. Use `/v2/...` (non-v2 path → 401).
- Sandbox customer address: `<mobile>@setu` (`@onemoney`, `@setu-aa` and a bare number are rejected).
- `POST /v2/consents` → 201, `PENDING`, approval URL on `fiu-uat.setu.co`. Bridge product: DEPOSIT, PROFILE/SUMMARY/TRANSACTIONS, purpose 102, PERIODIC.
- Bridge `redirectUrl` is an old ngrok URL: update it before the WebView flow.
- Env vars in `backend/.env`: `SETU_BASE_URL`, `SETU_CLIENT_ID`, `SETU_CLIENT_SECRET`, `SETU_PRODUCT_INSTANCE_ID`.

Open questions:
- Sandbox mock data is Jan–Jun 2021 and may have no EMI; loan advice reads only the last 3 months, so shift dates and keep a labelled sample fallback.
- Loan accounts are not a listed AA data type: user must confirm balance and rate.
- Going live needs an RBI/SEBI/IRDAI/PFRDA-regulated FIU. Say "Setu sandbox" in the interview.

## Day plan
1. First hour together: revoke key, fix AI engine startup, agree API response format.
2. Build in parallel (Andrew uses sample responses).
3. Evening: integrate, stop adding features.
4. Night: correct README, record backup demo video, rehearse.
If short on time, drop live Setu before dropping correct loan maths.

## Links
- Setu quickstart: https://docs.setu.co/data/account-aggregator/quickstart
- Consent flow: https://docs.setu.co/data/account-aggregator/api-integration/consent-flow
- Data APIs: https://docs.setu.co/data/account-aggregator/api-integration/data-apis
- Embed in app: https://docs.setu.co/data/account-aggregator/embed-setu-aa
- Setu Postman: https://documenter.getpostman.com/view/22511424/2s9Y5VU4MC
