import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      // Unused parameters document a signature; rest siblings leave out a field.
      'no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true }],
    },
  },
  // Structured logging only
  { files: ['src/**/*.js'], ignores: ['src/tests/**'], rules: { 'no-console': 'error' } },
  { files: ['src/tests/**/*.js'], languageOptions: { globals: globals.jest } },
];
