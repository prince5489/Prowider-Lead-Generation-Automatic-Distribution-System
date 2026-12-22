import "dotenv/config";
import { defineConfig } from "vitest/config";
import path from "path";

const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl) {
  const testDb = new URL(testUrl);
  for (const url of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    if (!url) continue;
    const appDb = new URL(url);
    if (appDb.host === testDb.host && appDb.pathname === testDb.pathname) {
      throw new Error("Integration tests truncate data. Use a separate TEST_DATABASE_URL.");
    }
  }
}

export default defineConfig({
  test: {
    // Set before service imports construct the shared Prisma client.
    env: testUrl ? { DATABASE_URL: testUrl, DIRECT_URL: testUrl, NOTIFICATION_MODE: "simulation" } : {},
    environment: "node",
    globals: true,
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
