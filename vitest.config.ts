import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
  },
  resolve: {
    alias: {
      "@maecp/contracts": "/packages/contracts/src",
      "@maecp/agents-core": "/packages/agents-core/src",
    },
    extensions: [".ts", ".js"],
  },
  // Avoid the need for workspace hoisting by inlinezing deps
  // transformMode: { web: [["oxc-transform", {]]} },
},
  // Enable Node.js resolution for workspace packages
  node: {
    // Don't externalize vitest internals
    deps: {
      flag: "both",
    },
  },
});