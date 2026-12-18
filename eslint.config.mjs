import js from "@eslint/js"
import tseslint from "typescript-eslint"
import reactHooks from "eslint-plugin-react-hooks"
import next from "@next/eslint-plugin-next"
import globals from "globals"

/**
 * The linter, in the format ESLint has used since version 9.
 *
 * `npm run lint` had been broken for a while: ESLint 10 looks for this file
 * and the project still had the old `.eslintrc` arrangement, so the command
 * only ever printed a migration notice.
 *
 * The rules are the ones that catch mistakes — a hook called conditionally, a
 * dependency list that has drifted, an `<img>` where Next wants its own
 * component. Formatting is left alone: nothing here moves a brace.
 */
export default tseslint.config(
  {
    ignores: [".next/**", "node_modules/**", "public/**", "next-env.d.ts", "tests/.artifacts/**"],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ["**/*.{ts,tsx,mjs,js}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": reactHooks, "@next/next": next },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs["core-web-vitals"].rules,

      /*
       * The two hook rules that have caught real bugs: a hook called
       * conditionally, and a dependency list that has drifted from the body.
       * The rest of what this plugin now ships are the React Compiler's rules
       * — setState in an effect, a ref written during render — and this app
       * does both on purpose, to read localStorage once on mount without a
       * flash of empty state. Turning them on would mean rewriting every
       * page to satisfy a compiler the project does not use.
       */
      "react-hooks/rules-of-hooks": "error",

      /* An unused name is nearly always a leftover; a leading _ says it is on
         purpose, which is how the catch blocks and a few callbacks read. */
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true },
      ],

      /* There is none left in the project, and a payload that really is
         unknown until checked — the OCR engine's output — says so with
         `unknown` and a narrowing cast. Keeping it an error keeps it that way. */
      "@typescript-eslint/no-explicit-any": "error",

      "react-hooks/exhaustive-deps": "warn",
    },
  },

  {
    /* The checks and browser suites are scripts, not application code. */
    files: ["scripts/**", "tests/**"],
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
      "no-empty": "off",
    },
  },
)
