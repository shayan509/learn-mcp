import fs from "node:fs";
import path from "node:path";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const devVarsPath = path.resolve(import.meta.dirname, ".dev.vars");
if (fs.existsSync(devVarsPath)) {
  for (const line of fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const NODE_BUILTINS = [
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
  optimizeDeps: {
    esbuildOptions: {
      external: NODE_BUILTINS,
    },
  },
  test: {
    testTimeout: 15000,
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: ["pg"],
          rolldownOptions: {
            external: NODE_BUILTINS,
          },
          esbuildOptions: {
            external: NODE_BUILTINS,
          },
        },
      },
    },
  },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      remoteBindings: false,
    }),
  ],
});
