import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["src/**/*.test.{ts,tsx}", "convex/**/*.test.ts"],
    server: {
      deps: {
        inline: ["convex-test"],
      },
    },
    coverage: {
      reporter: ["text", "html"],
    },
  },
});
