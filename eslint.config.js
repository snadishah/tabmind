import js from '@eslint/js';
import ts from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';

export default ts.config(
  { ignores: ['.output', '.wxt', 'node_modules', '.artifacts', 'public', 'graphify-out'] },
  js.configs.recommended, ...ts.configs.recommended,
  { files: ['src/**/*.{ts,tsx}'], plugins: { 'react-hooks': hooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error', 'no-restricted-globals': ['error', 'fetch', 'XMLHttpRequest', 'WebSocket'], '@typescript-eslint/no-non-null-assertion': 'off' } },
  { files: ['src/domain/**'], rules: { 'no-restricted-imports': ['error', { patterns: ['wxt/*', 'react', 'react-dom*', 'dexie*', '**/ui/*', '**/services/*', '**/db/*'] }] } },
  { files: ['scripts/**', 'bench/*.mjs', 'tests/firefox/**'], languageOptions: { globals: { console: 'readonly', fetch: 'readonly', process: 'readonly', URL: 'readonly', Buffer: 'readonly' } } },
);
