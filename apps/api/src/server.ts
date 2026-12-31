import fs from "node:fs";
import https from "node:https";
import { createApp } from "./app.js";
import { env } from "./lib/env.js";
import { purgeExpiredSessions } from "./lib/auth.js";
import { sweepExpiredAttempts } from "./lib/attempts.js";

const app = createApp();

let server: import("node:http").Server | import("node:https").Server;
if (
  env.httpsEnabled &&
  env.sslCertPath &&
  env.sslKeyPath &&
  fs.existsSync(env.sslCertPath) &&
  fs.existsSync(env.sslKeyPath)
) {
  const options = {
    key: fs.readFileSync(env.sslKeyPath),
    cert: fs.readFileSync(env.sslCertPath),
  };
  server = https.createServer(options, app).listen(env.port, "0.0.0.0", () => {
    console.log(`CBT server listening securely on https://0.0.0.0:${env.port}`);
  });
} else {
  server = app.listen(env.port, "0.0.0.0", () => {
    console.log(`CBT server listening on http://0.0.0.0:${env.port}`);
  });
}

purgeExpiredSessions().catch(console.error);
setInterval(() => purgeExpiredSessions().catch(console.error), 3600_000);

// Submit attempts whose deadline has passed, including any left over from a server restart.
const sweep = () => sweepExpiredAttempts().catch((e) => console.error("attempt sweep failed", e));
sweep();
setInterval(sweep, 30_000);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
