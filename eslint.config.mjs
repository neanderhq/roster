import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
export default defineConfig([
  ...nextVitals, ...nextTypescript,
  globalIgnores(['.next/**', '.neander/blocks/**', 'playwright-report/**', 'test-results/**']),
  {
    // Leave days are counted in lib/dates only; anything else would drift from the one tested calculator.
    files: ['**/*.{ts,tsx,mjs}'],
    ignores: ['lib/dates/**', 'tests/unit/dates/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name=/^(getDay|getUTCDay)$/]",
          message: 'Use lib/dates (weekday, countWorkingDays) instead of getDay()/getUTCDay().',
        },
      ],
    },
  },
]);
