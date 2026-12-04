# TrustFlow demo deployment

## Local demo

Run the customer app and its separate local backend console:

```cmd
cd /d C:\Users\User\Documents\PTF\trustflow
npm install
npm run dev
```

Customer app: `http://localhost:5173`  
Local backend console: `http://127.0.0.1:4179/`

Signup and each tester's demo state are stored separately. The backend console can list tester accounts and inspect or manage a selected tester. Local demo data is stored in `server/data/` and is excluded from Git.

## Vercel hosting

The frontend and `/api` routes deploy together. Before deployment:

1. Create/connect a Neon Postgres database through the Vercel Marketplace and ensure its `DATABASE_URL` is available to the project.
2. Add a long, random `TRUSTFLOW_ADMIN_KEY` environment variable in Vercel. Keep it private and share it only with the backend administrator.
3. Deploy the project. Vercel serves the separate backend console at `/backend.html`; it does not appear in the customer UI.

Tester accounts, sessions, demo settings, transactions, and audit entries are stored in Postgres, scoped to the signed-in user. The backend console requires the admin key for account management and tester data access. Set environment variables for the environments you use and redeploy after changes.

This is a synthetic buildathon demo, not a bank-connected service. Use fictional customer data and dummy payment values only.
