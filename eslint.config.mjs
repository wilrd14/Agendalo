import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Deno Edge Functions (separate runtime)
    "supabase/functions/**",
    // Coverage output (generated)
    "coverage/**",
    // Agent worktrees (separate checkouts with their own node_modules)
    ".claude/**",
    // Engine scrollcraft copiado tal cual (script clásico, no se edita)
    "src/components/landing/scrollcraft.js",
    // Prototipos de scroll-craft (ignorados por git)
    "scrollcraft/**",
  ]),
  {
    // Test files commonly use `any` in mocks/assertions.
    files: ["**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
]);

export default eslintConfig;
