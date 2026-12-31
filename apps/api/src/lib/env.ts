import dotenv from "dotenv";
dotenv.config();

export const env = {
  port: Number(process.env.PORT ?? 3000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  sessionHours: Number(process.env.SESSION_HOURS ?? 8),
  httpsEnabled: process.env.HTTPS_ENABLED === "true",
  sslCertPath: process.env.SSL_CERT_PATH ?? "",
  sslKeyPath: process.env.SSL_KEY_PATH ?? "",
  staffAllowedCidrs: process.env.STAFF_ALLOWED_CIDRS,
};
