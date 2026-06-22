import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: {
      "@timywel/baize-memory-core": new URL("../baize-memory-core/src/index.ts", import.meta.url).pathname,
    },
  },
});
