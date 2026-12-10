import path from "node:path";
import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import eslintConfigPrettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export const baseConfig = tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/prisma/migrations/**",
      "**/next-env.d.ts",
      "**/public/sw.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);

export const webConfigs = [
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  nextPlugin.flatConfig.coreWebVitals,
  reactHooks.configs["recommended-latest"],
];

export const prettierConfig = eslintConfigPrettier;

export default tseslint.config(
  ...baseConfig,
  {
    files: ["apps/api/**/*.{js,mjs,cjs,ts}", "packages/shared/**/*.{js,mjs,cjs,ts}", "*.{js,mjs,cjs}"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  ...webConfigs.map((config) => ({
    ...config,
    files: ["apps/web/**/*.{js,mjs,cjs,jsx,ts,tsx}"],
  })),
  {
    files: ["apps/web/**/*.{js,mjs,cjs,jsx,ts,tsx}"],
    settings: {
      next: {
        rootDir: path.join(import.meta.dirname, "apps/web"),
      },
    },
  },
  prettierConfig,
);
