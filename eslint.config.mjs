// @ts-check
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

/**
 * ESLint 10 flat config.
 *
 * eslint-config-next 16 exports real flat configs, so the FlatCompat shim and
 * its @eslint/eslintrc dependency are no longer needed.
 *
 * Run with `eslint .` — `next lint` was removed in Next.js 16 (it now parses
 * "lint" as a project directory).
 */
const eslintConfig = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      // Prisma 7 generates its client into the source tree; it is not ours to lint.
      "src/generated/**",
      "next-env.d.ts",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
];

export default eslintConfig;
