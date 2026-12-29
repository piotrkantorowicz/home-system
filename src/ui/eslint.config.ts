import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettierConfig from 'eslint-config-prettier';
import importPlugin from 'eslint-plugin-import';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import type { ESLint } from 'eslint';

// REASON: eslint-plugin-jsx-a11y has no TypeScript declarations -- eslint-disable-next-line @typescript-eslint/no-require-imports
const jsxA11y: { configs: { recommended: { rules: Record<string, unknown> } } } = require('eslint-plugin-jsx-a11y') as { configs: { recommended: { rules: Record<string, unknown> } } }; // eslint-disable-line @typescript-eslint/no-require-imports

export default defineConfig([
  globalIgnores(['dist', 'public', 'node_modules', 'build', '.eslintcache', 'coverage', '**/api/generated/**', '*.js']),

  // Base JS rules
  js.configs.recommended,

  // TypeScript — strict type-checked
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: globals.browser,
    },
  },

  // React
  {
    plugins: {
      // REASON: eslint-plugin-react-hooks configs.flat type conflicts with ESLint.Plugin interface
      'react-hooks': reactHooks as unknown as ESLint.Plugin,
      'react-refresh': reactRefresh as unknown as ESLint.Plugin,
      'jsx-a11y': jsxA11y as unknown as ESLint.Plugin,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  // Imports
  {
    plugins: { import: importPlugin },
    rules: {
      // Import cycles are found by oxlint (.oxlintrc.json), in a fraction of the time.
      'import/no-duplicates': 'error',
      'import/order': [
        'warn',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index', 'type'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc' },
        },
      ],
    },
  },

  // Custom project rules
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/prefer-nullish-coalescing': 'error',
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'prefer-const': 'error',
      'no-var': 'error',
      eqeqeq: ['error', 'always'],
    },
  },

  // Relax rules for e2e files — Playwright tests have different conventions
  {
    files: ['e2e/**/*.{ts,tsx}', 'playwright.config.ts'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'no-console': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-unnecessary-condition': 'off',
      '@typescript-eslint/prefer-nullish-coalescing': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-deprecated': 'off',
    },
  },

  // Prettier must be last — disables formatting rules
  prettierConfig,
]);
