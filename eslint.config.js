import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // Checked-in codegen output, not source. `npm run generate` regenerates it;
    // CI verifies it stays in sync (see .github/workflows/ci.yml).
    ignores: [
      "**/dist/**",
      "**/dist-test/**",
      "**/node_modules/**",
      // Bundles workerd builds to run the server locally. Not in the repo, so
      // CI never sees them, but `wrangler dev` leaves them behind and without
      // this they are most of what `npm run lint` reports.
      "**/.wrangler/**",
      // Coding agents check out whole copies of the repo here. Each has its own
      // tsconfig, so linting them confuses the TypeScript parser into hundreds
      // of errors that are not about this checkout.
      ".claude/worktrees/**",
      "packages/codec/src/gen/**",
      "packages/domain/src/generated/**",
      "packages/mcp/src/skills.generated.ts",
      "packages/mcp/src/icons.generated.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs.recommended,
  {
    // eslint-plugin-svelte's recommended config already assigns the Svelte
    // parser to *.svelte and *.svelte.ts/js; it just needs to know which
    // parser to hand script contents off to.
    files: ["**/*.svelte", "**/*.svelte.ts", "**/*.svelte.js"],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: [".svelte"],
      },
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["packages/pwa/**/*.{ts,svelte}"],
    languageOptions: { globals: globals.browser },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Bare `someState.prop;` statements inside `$effect` are how Svelte 5 runes
    // are told to track a value with no other use for it — not dead code.
    files: ["**/*.svelte"],
    rules: {
      "@typescript-eslint/no-unused-expressions": "off",
    },
  },
  prettier,
  ...svelte.configs.prettier,
);
