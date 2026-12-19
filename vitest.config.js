import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.js"],
    globalSetup: ["test/ruby-lsp.js"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["**/*.{js,mjs,cjs}"],
      thresholds: {
        perFile: true,
        branches: 100,
        functions: 100,
        statements: 75,
      },
    },
  },
});
