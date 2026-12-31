# Isolated test environment

The test API uses `apps/api/.env.test`, the `cbt_test` PostgreSQL role, database `darussaada_cbt_test`, and port `3001`. Keep this ignored file local; never copy the school connection string from `apps/api/.env` into test commands.

Start the test API from the repository root:

```powershell
npm run dev:test
```

It validates the database name and role, prints the database name only, forces `PORT=3001` and `NODE_ENV=test`, and serves the API on port 3001.

Run the API test suite with the test environment loaded and validated:

```powershell
npm run test:test
```

The test runner refuses to start unless `.env.test` targets `darussaada_cbt_test` through role `cbt_test`. The same unit suite is available as `npm test`; use `npm run test:test` for the explicit isolated-test-database workflow.
