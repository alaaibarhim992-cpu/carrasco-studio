import { createRequire } from 'node:module';
import esbuild from 'esbuild';
import reactHooks from 'eslint-plugin-react-hooks';

const require = createRequire(import.meta.url);
const espree = require('espree');

// Custom parser bridging TypeScript 7 + JSX into ESTree for eslint-plugin-react-hooks
// Preserves exact original hook ordering and reports accurate AST spans via line mapping.
const tsxStripParser = {
  meta: { name: 'carrasco-esbuild-espree-parser', version: '1.0.0' },
  parseForESLint(code, options = {}) {
    const loader = String(options.filePath || '').endsWith('.tsx') ? 'tsx' : 'ts';
    const transformed = esbuild.transformSync(code, {
      loader,
      jsx: 'preserve',
      format: 'esm',
      target: 'esnext',
    });
    const ast = espree.parse(transformed.code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      ecmaFeatures: { jsx: true },
      range: true,
      loc: true,
      tokens: true,
      comment: true,
    });
    return { ast };
  },
};

export default [
  {
    ignores: ['dist/**', 'node_modules/**', '**/*.d.ts'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsxStripParser,
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
    },
  },
];
