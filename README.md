# TrustFlow

**Payment safety, in your hands.**

TrustFlow is an MVP1 prototype of two customer-controlled protections for digital banking, built for the HelloPM Buildathon (Cohort 53, November 2026):

- **Stop Switch:** one emergency control that blocks eligible outgoing payments across supported channels.
- **Trusted Person Mechanism (TPM):** an optional second check where a person you nominate approves or rejects a single high-value transfer.

**Live demo:** https://trustflow-two-rho.vercel.app/
No login needed. Sign up with any email and try it.

> **This is a prototype.** All data, balances and payment outcomes are fictional. No real money moves, no real messages are sent, and there is no connection to any bank or card network.

---

## Why this exists

Many digitally active bank customers have no single, obvious way to stop money leaving their account when they suspect their phone or credentials are exposed. Controls are often spread across apps, cards and channels, and it is unclear what still works after an emergency action.

TrustFlow explores one clear journey: make the emergency action obvious, and make its consequences easy to understand.

The idea also lines up with the Reserve Bank of India's draft directions of November 2026, which propose that banks offer a Stop Switch and a Trusted Person Mechanism. Those rules are still a draft, and bank policy and compliance would govern any real rollout.

## What you can do in the demo

1. **Sign up** and get your own isolated demo data.
2. **Set up protection:** choose channels and cards, set a transfer threshold and register a trusted person.
3. **Turn on the Stop Switch** and see which outgoing payments are blocked and which still work.
4. **Try a transfer above your threshold** in the payment simulator.
5. **See the Trusted Person's side** in a simulated phone preview: notification, secure review, then approve, reject or expiry.
6. **Review the outcome** in your transaction history and audit trail.
7. **Turn the Stop Switch off** and check that your saved settings are restored.

## How the two features work

| | Stop Switch | Trusted Person Mechanism |
|---|---|---|
| Purpose | Immediate emergency control | Optional extra check on selected transfers |
| What it blocks | Eligible customer-initiated outgoing payments and new card spending | A specific transfer above your own threshold, until approved |
| What keeps working | Incoming credits; recurring payments and bank-initiated debits are excluded | Everything below the threshold |
| Who decides | You | A person you nominate (approve, reject or expiry) |
| Account access for the other person | Not applicable | None. They see only the request. |

Approval by a trusted person does not guarantee a payment will execute. Banks keep their own fraud checks.

## Scope of this MVP

**Built**
- Signup and per-user demo data
- Stop Switch activation, blocking and restoration
- Trusted Person registration, threshold, cooling state and on/off controls
- Simulated TP phone: notification, secure review, approve / reject / expiry
- Payment simulator, fictional ledger, transaction history and audit trail
- Consent-gated product analytics and an in-app feedback survey

**Simulated or out of scope**
- Real payment execution or settlement
- Bank, UPI or card-network integration
- Real delivery of SMS, WhatsApp or email to the trusted person
- Production identity checks (no live KYC, OTP or bank-grade authentication)
- Presenter timers are accelerated demo settings, not production timers

## Early research behind it

- **20 survey responses** (26 to 30 Nov 2026, ages 18 to 54) and **4 user interviews**.
- 15 of 20 rated the Stop Switch 4 or 5 out of 5 for usefulness.
- 10 of 20 would probably or definitely enrol a trusted person; 7 were unsure and 3 probably would not.
- Top concerns: recurring payments and bank debits (13), difficulty turning it off (10), blocked urgent payments (10) and accidental activation (10).
- For the trusted person, privacy and limited information shared (13) and family or relationship privacy (11) came up most.

This is small-sample, directional research. It is not a representative market study and not a usability validation.

## Tech stack

- **Frontend:** React, TypeScript, Vite
- **Backend:** serverless API routes on Vercel (`/api`), with shared server logic
- **Hosting:** Vercel, deployed from this repository
- **Analytics and feedback:** PostHog (opt-in, tracks Stop Switch and TPM events only)

## Repository layout

| Folder | What is inside |
|---|---|
| `src/` | Web app (React + TypeScript) |
| `api/` | Vercel serverless API routes |
| `server/`, `serverless/` | Server-side logic and the serverless entry point |
| `public/` | Static assets |

See also `README-DEMO-HOSTING.md` for deployment notes.

## Run it locally

Requires Node.js 18 or newer.

```bash
git clone https://github.com/skk-digipm/trustflow.git
cd trustflow
npm install
cp .env.example .env     # then fill in the values listed in .env.example
npm run dev
```

Then open the local URL that Vite prints in the terminal.

### Environment variables

Copy `.env.example` to `.env` and fill in the values. Typical settings are:

- A database connection for persistent demo accounts
- A private admin key (keep it out of the repository)
- A PostHog project key to turn on analytics and the feedback survey

Never commit real keys. On Vercel, set them under Project Settings, then Environment Variables.

## Deploying to Vercel

1. Import this repository into Vercel.
2. Add the environment variables above.
3. Connect the database and redeploy.
4. Open the deployed link in a private window and complete one Stop Switch and one Trusted Person journey to check it.

## Analytics and privacy

Analytics are off until the user gives consent. Only Stop Switch and Trusted Person events are tracked. The payment simulator and the phone preview are excluded. Do not enter real personal or banking details; use fictional data.

## Status and next steps

- **Now:** MVP1 is live and being tested with real users.
- **Next:** run 3 to 5 observed sessions, record where people get stuck, fix confusion and share what changed.
- **Later (MVP2):** bank authentication and APIs, bank-defined timers and safeguards, and compliance, privacy and fraud review. These should follow user evidence and discussions with banks.

## Author

Created by **Sumit Kumar Kashyap**.

## Licence

MIT. See [LICENSE](LICENSE).
