import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
  },
  resolve: {
    alias: [
      {
        find: "@maecp/contracts",
        replacement: fileURLToPath(new URL("./packages/contracts/src/index.ts", import.meta.url)),
      },
      {
        find: "@maecp/agents-core",
        replacement: fileURLToPath(new URL("./packages/agents-core/src/index.ts", import.meta.url)),
      },
    ],
  },
});
