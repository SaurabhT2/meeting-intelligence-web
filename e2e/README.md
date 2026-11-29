# Browser acceptance tests

Run with:

```bash
npm install
npx playwright install chromium
npm run test:e2e
```

The anonymous access-control tests run without credentials. The authenticated Phase 4 tests
are enabled when the following environment variables are supplied:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_API_BASE_URL`
- `E2E_EMAIL`
- `E2E_PASSWORD`

Use a dedicated non-production test account. The authenticated tests sign in through Supabase
Auth, then verify that Executive Memory and Commitment Ledger pages render and successfully
load their owner-scoped API data. Do not use a production account.

The test runner does not create or delete meetings, decisions, commitments, or memory entities.
