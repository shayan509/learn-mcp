import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const NODE_BUILTINS = [
  /^node:/,
  "buffer",
  "crypto",
  "dns",
  "events",
  "fs",
  "net",
  "os",
  "path",
  "pg-native",
  "stream",
  "string_decoder",
  "tls",
  "url",
  "util",
  "util/types",
];

export default defineConfig({
  test: {
    // Allow extra time for cold-starting the Workers runtime on the first request.
    testTimeout: 15000,
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: ["pg"],
          rolldownOptions: {
            external: NODE_BUILTINS,
          },
        },
      },
    },
  },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
});
