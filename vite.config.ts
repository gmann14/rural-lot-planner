import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative links, so the built page works from any folder on any static host.
  base: "./",
  build: { target: "es2022" },
  test: { include: ["tests/unit/**/*.test.ts"] },
});
