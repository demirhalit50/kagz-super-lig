// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      "**/dev-dist/**",
      "apps/server/drizzle/**",
      "apps/web/public/mockServiceWorker.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  // Değişmez kural 2: Motor deterministiktir. Tüm rastgelelik motorun seed'li RNG'sinden gelir.
  {
    files: ["packages/engine/src/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "Math",
          property: "random",
          message: "Motor deterministik olmalı: src/rng.ts içindeki seed'li RNG'yi kullan.",
        },
        {
          object: "Date",
          property: "now",
          message: "Motor duvar saatine bağlı olamaz: maç saatini kullan.",
        },
        {
          object: "performance",
          property: "now",
          message: "Motor duvar saatine bağlı olamaz.",
        },
        {
          object: "crypto",
          property: "getRandomValues",
          message: "Motor deterministik olmalı: seed'li RNG'yi kullan.",
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Date']",
          message: "Motorda Date kullanılamaz: maç saatini kullan.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "crypto", "path", "os", "@kagz/server*", "@kagz/web*"],
              message: "Motor saf TypeScript'tir: Node, sunucu veya web bağımlılığı yok.",
            },
          ],
        },
      ],
    },
  },
  {
    // CLI ve testler Node API kullanabilir ama yine Math.random kullanamaz.
    files: ["packages/engine/src/cli/**/*.ts", "packages/engine/src/**/*.test.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  prettier,
);
