import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Base de datos propia de los tests: nunca coins.db
    env: { DB_PATH: "node_modules/.cache/coinfinder-test.db", LOG_LEVEL: "error" },
  },
});
