import { assertTestDatabase, loadTestDatabaseConfig } from "./lib/test-database.js";

loadTestDatabaseConfig();
assertTestDatabase();
process.env.PORT = "3001";
process.env.NODE_ENV = "test";

await import("./server.js");
