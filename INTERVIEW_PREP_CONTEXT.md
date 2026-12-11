# Interview prep context (handoff)

Not part of the product. Do not commit. Written 11 Dec 2026 from the "Sure Financial full stack interview prep" session (`a9a3269a-568f-4be8-97ec-c527ba0a7e5d`).

## Goal
- Interview: **Full Stack Intern at Sure** (sure.financial), **12 Dec 2026, 11:30 AM**.
- Finance-Hub (this repo, hackathon project) is the main talking point.
- Explain things simply, for a fresher; use loan/finance analogies.
- No mobile redesign strategy was discussed in the prep session. Treat it as new unless the user gives details.

## Sure, in short
- Mumbai fintech. Helps people stop overpaying on **existing home loans**.
- Flow: OTP consent → credit bureau pull (CIBIL, CRIF) → compare rate with market and similar users → negotiate with own bank / switch / prepay. AI assistant is called "Sensei".
- Revenue: commission from lending partners.
- Founders: Pravin Tiwari (tech), Vikas Tarachandani (banking, credit risk), Kunal Shah (rates fund manager; not the CRED founder).
- Avoid quoting their user numbers: the homepage and About page disagree.
- News hook: RBI reportedly raised the repo rate to 6% on 4 Dec 2026 (news sites, not checked on RBI's site).
- JD: Go, Python, Node, React, Flutter, SQL, NoSQL, RabbitMQ, loan calculation engines, AI tools, financial APIs, ship fast.
- Self-ratings (0–5): JS/Node 1, React 2, Python 3, SQL 3, DSA 2.

## Finance-Hub findings
- **Leaked Gemini API key** in commit `6f7495f` on `feature/frontend` (`ai-engine/app/services/agent_explanation_service.py`). Repo is public. User must revoke it in Google AI Studio; removing the line is not enough.
- GitHub's default branch is `backup-branch` (older copy). The fullest app is on `feature/frontend`, which has the loans, action-plan and explore pages and the Gemini code. This checkout is on `master` / `setu-api-integration` at `a0bd543`.
- `calculate_prepayment_benefit` in `ai-engine/app/rules/credit_rules.py` crashes on 0% loans (`import math` inside the `if` branch → `UnboundLocalError`). Confirmed by running it on `backup-branch`.
- Loans page (on `feature/frontend`) works out months left as outstanding ÷ EMI, ignoring interest (50L, 240 months left → shows about 116). Found by reading the code.
- `ai.client.ts` calls `/tax` and `/analyze-spending`, which the AI engine doesn't expose (`/tax/estimate`, `/tax/suggestions`, `/behavior/analyze`).
- Missing `google-generativeai` in `requirements.txt` on `feature/frontend`. Python tests there: 91 pass, 7 fail (reported by the other session).
- User's own commits: payment methods (model, controller, routes), accounts, autopay, security, connect-bank, settings, get-help pages, sidebar, the "Investment Agnet 1" commit, merges, README. Teammates: AndyFerns, KalpeshEragi.

## Check maths
50L, 240 months, 8.5% → EMI about 43,391, interest about 54.1L. At 7.5%: EMI about 40,280; keeping the old EMI ends in about 205 months, interest about 38.7L.

## Where prep stands
- Done: company and role overview; warm-up scored (Q1 6/10, Q2 3/10 because it missed reset date and tenure change, Q3 7/10).
- Waiting on the user: Lesson 1 (APIs and backend) quiz. Q1: changing `/loans/101` to `/loans/102` shows another user's loan. Q2: what the EMI code does on a 0% loan. Q3: method and code to add a loan.
- Next: async/await, databases (SQL vs NoSQL for money), RabbitMQ, financial APIs and consent, security, AI; then pitch, coding practice, mock interview.
