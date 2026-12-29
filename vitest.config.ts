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
      {
        find: "@maecp/crypto",
        replacement: fileURLToPath(new URL("./packages/crypto/src/index.ts", import.meta.url)),
      },
      {
        find: "@maecp/policy",
        replacement: fileURLToPath(new URL("./packages/policy/src/index.ts", import.meta.url)),
      },
      {
        find: "@maecp/github",
        replacement: fileURLToPath(new URL("./packages/github/src/index.ts", import.meta.url)),
      },
      {
        find: "@maecp/queue",
        replacement: fileURLToPath(new URL("./packages/queue/src/index.ts", import.meta.url)),
      },
      {
        find: "@maecp/runner",
        replacement: fileURLToPath(new URL("./packages/runner/src/index.ts", import.meta.url)),
      },
      {
        find: "@maecp/db/webhookStore",
        replacement: fileURLToPath(new URL("./packages/db/src/webhookStore.ts", import.meta.url)),
      },
      {
        find: "@maecp/db/governanceStore",
        replacement: fileURLToPath(new URL("./packages/db/src/governanceStore.ts", import.meta.url)),
      },
      {
        find: "@maecp/db",
        replacement: fileURLToPath(new URL("./packages/db/src/index.ts", import.meta.url)),
      },
    ],
  },
});
