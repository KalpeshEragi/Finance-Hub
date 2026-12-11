# Spec: Connect bank via Setu AA → find EMI → save on loan

Decisions: `docs/DECISIONS.md`. Plan: `docs/mobile-redesign-strategy.md`.

## User problem
Home-loan borrowers don't know how much interest they can save. Typing loan details is tedious; their bank data already shows the EMI.

## User story
As a borrower, I connect my bank, confirm the detected EMI, add balance and rate, and see rupees and months saved by prepaying or a lower rate.

## Acceptance criteria
1. User taps Connect bank, enters mobile, approves in Setu WebView; WebView closes on redirect.
2. Within ~20 s of approval (webhook or 15 s backup poll) the app shows "We found a ₹X EMI" or "No EMI found".
3. Imported transactions appear once; re-import adds no duplicates.
4. "No EMI found" offers "Use sample data" labelled as sample.
5. Confirming creates a Loan with detected EMI, user-entered balance and rate.
6. Savings screen shows correct rupees and months saved (Kalpesh's engine).
7. Rejected/expired/failed consent shows message + Try again.
8. Setu keys never leave the backend; webhook body never trusted alone.

## Backend API (all JWT-protected unless noted)
| Method | Path | Does |
|---|---|---|
| POST | `/aa/consents` | body `{mobile}` → create Setu consent (`<mobile>@setu`, own `redirectUrl`) → `{consentId, url, status}` |
| GET | `/aa/consents/:id` | our stored status (+ refresh from Setu) |
| POST | `/aa/webhook/:secret` | **public.** Setu notifications; verify by re-fetching from Setu |
| GET | `/aa/consents/:id/emi` | detected EMI candidates |
| POST | `/aa/consents/:id/confirm-loan` | `{emiCandidateId, outstanding, annualRate}` → Loan |
| POST | `/aa/sample` | load labelled sample transactions + run detection |

Socket.IO events to room `user:<id>`: `aa:consent {consentId,status}`, `aa:data {consentId,status,emi?}`.

## Setu calls (verified 11 Dec)
- Token: `POST orgservice-prod.setu.co/v1/users/login` (`client: bridge`). Cache; refresh on 401.
- `POST /v2/consents`, `GET /v2/consents/:id`, `POST /v2/sessions`, `GET /v2/sessions/:id`.
- Headers: `Authorization: Bearer`, `x-product-instance-id`.
- To verify in T2: webhook payload shape and Bridge notification URL setting.

## Data
- `AaConsent`: userId, consentId, status, sessionId, sessionStatus, lastWebhookAt, error, timestamps. Unique consentId.
- `Transaction` + `source` (`manual|sms|setu|sample`), `externalId`; unique partial index (userId, externalId).
- Mapping: DEBIT→expense, CREDIT→income, `narration`→description, `transactionTimestamp`→date, `txnId`→externalId, category `Uncategorized` (or existing categorizer).

## Background flow
consent ACTIVE → create session (dataRange = consent range) → session COMPLETED/PARTIAL → import → detect EMI → emit `aa:data`. No webhook in 15 s after a step → poll Setu (max ~2 min).

## Out of scope
Live FIU/KYC, AI engine, push notifications, multiple banks, consent revoke UI.
