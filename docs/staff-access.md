# Staff portal and network access

Students sign in at `/`. Teachers and administrators sign in at `/staff`; both use the same login API and generic failure message. The API checks staff source addresses before checking the password. Express proxy trust is disabled, so `X-Forwarded-For` cannot override the connecting address.

When `STAFF_ALLOWED_CIDRS` is unset, only loopback is allowed (`127.0.0.1` and `::1`). To allow teacher computers, set the variable in `apps/api/.env` to a comma-separated list of fixed IPv4 addresses or CIDRs, for example `127.0.0.1/32,::1/128,192.168.1.24/32,192.168.1.0/24`. Prefer each teacher PC's fixed address (`/32`) over allowing the whole subnet. Restart the API after changing it. IPv4-mapped loopback addresses are normalized before checking.

## Verify an unlisted LAN device is blocked

Use the test API on port 3001 so the proof writes only to the isolated test database.

1. On the server PC, run `npm run test:admin` and type a password of your choice at its secure prompt. It creates `test.admin` only in `darussaada_cbt_test`; the password is never printed.
2. Keep the second device's IPv4 address out of `STAFF_ALLOWED_CIDRS`. The default is loopback only. Restart the test API on port 3001 so it loads the current allowlist.
3. From the second device, open `http://<server-LAN-address>:3001/staff`, sign in as `test.admin` with the password you chose, and verify the page shows `Wrong username or password. Check and try again.`
4. On the server PC, open `http://localhost:3001/staff` and sign in as `test.admin` with the same password. Loopback should allow this login.
5. Open Admin → Audit log on the server PC and filter for `STAFF_LOGIN_BLOCKED_IP`. The row records the connecting IP and contains no password. The admin dashboard also counts staff sign-in failures from the last 24 hours.

To test the school's real API, follow the same flow on its HTTPS or configured server port using an existing staff account. The localhost-only default must remain in place for this demonstration.

Authentication throttle counters live in the API process memory. This avoids a database or infrastructure migration and keeps classroom login traffic off the database; counters reset when the API restarts and are local to one API process. Deployments with multiple API workers would need a shared store before load balancing.
