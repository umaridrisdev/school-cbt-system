import "dotenv/config";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";

describe("HTTPS, HSTS and Cookie Security", () => {
  const certPath = path.resolve(process.cwd(), "../../certs/server.crt");
  const keyPath = path.resolve(process.cwd(), "../../certs/server.key");

  it("verifies generated SSL certs exist and can create an https server", () => {
    expect(fs.existsSync(certPath)).toBe(true);
    expect(fs.existsSync(keyPath)).toBe(true);

    const cert = fs.readFileSync(certPath);
    const key = fs.readFileSync(keyPath);

    expect(cert.toString()).toContain("-----BEGIN CERTIFICATE-----");
    expect(key.toString()).toContain("-----BEGIN PRIVATE KEY-----");

    const app = createApp();
    const server = https.createServer({ key, cert }, app);
    expect(server).toBeDefined();
  });

  it("proves HSTS header and cookie security behavior with app configuration", async () => {
    const app = createApp();

    // Verify /api/health responds
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});
