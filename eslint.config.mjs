import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Security guards (docs/SECURITY.md §2, CLAUDE.md rule 14).
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name='SUPABASE_SERVICE_ROLE_KEY']",
          message: "The web app must never use the Supabase service-role key (rule 14).",
        },
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned (docs/SECURITY.md §3).",
        },
      ],
    },
  },
  {
    // Client components and shared UI must not reach server-only modules.
    files: ["src/components/**/*.{ts,tsx}", "src/**/*-client.tsx", "src/**/*-form.tsx", "src/**/*-forms.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@/db/*", "@/db"], message: "Database access is server-only." },
            { group: ["@/config/env.server"], message: "Server environment is server-only." },
            { group: ["postgres", "drizzle-orm*"], message: "Database drivers are server-only." },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "docs/spikes/**", "playwright-report/**", "test-results/**"]),
]);

export default eslintConfig;
