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
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@kagz/shared",
              message: "Motorun çalışma zamanı bağımlılığı yok: shared'dan yalnızca `import type`.",
              allowTypeImports: true,
            },
            { name: "zod", message: "Motorun dış bağımlılığı yok." },
          ],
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
    rules: { "@typescript-eslint/no-restricted-imports": "off" },
  },
  {
    // Web, motoru yalnızca mock veri üretmek için kullanabilir. Tek istisna `@kagz/engine/ratings`:
    // canlı puan, açılmış (herkese açık) maç olaylarından maç sonu formülüyle hesaplanır.
    files: ["apps/web/src/**/*.{ts,tsx}"],
    ignores: ["apps/web/src/mocks/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@kagz/engine",
              message: "Web motoru yalnızca src/mocks içinde kullanır; veriyi API'den al.",
              allowTypeImports: true,
            },
          ],
          patterns: [
            {
              group: ["@kagz/engine/*", "!@kagz/engine/ratings"],
              message: "Web motoru yalnızca src/mocks içinde kullanır; veriyi API'den al.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  prettier,
);
