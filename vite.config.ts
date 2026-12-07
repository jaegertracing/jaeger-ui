// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    arrowParens: 'avoid',
    printWidth: 110,
    proseWrap: 'never',
    singleQuote: true,
    trailingComma: 'es5',
    sortPackageJson: false,
    ignorePatterns: [
      'packages/*/lib/',
      'packages/*/dist/',
      'packages/*/build/',
      'packages/jaeger-ui/index.d.ts',
      'scripts/release-notes.py',
      'scripts/draft-release.py',
      'docs/',
      'CHANGELOG.md',
      'RELEASE.md',
    ],
  },
  lint: {
    plugins: ['oxc', 'typescript', 'unicorn', 'react', 'jest', 'import'],
    categories: {
      correctness: 'warn',
    },
    env: {
      builtin: true,
      es2026: true,
    },
    ignorePatterns: [
      // RFC prototypes are checked in for reference and are not held to the lint rules.
      'docs/rfc/*/prototype/**',
      'packages/*/dist/**',
      'packages/*/lib/**',
      'packages/*/build/**',
      '**/node_modules/**',
      '**/.git/**',
      '**/.DS_Store',
      '**/coverage/**',
      '**/tsconfig.tsbuildinfo',
      '**/index.tsbuildinfo',
      '**/index.d.ts',
      '**/demo/**',
      'packages/jaeger-ui/src/api/v3/generated-client.ts',
      '**/*.cjs',
      // Example config file: injected as a browser script or run in a vm sandbox,
      // neither of which has CommonJS module; UIConfig is a global, not an export.
      'packages/jaeger-ui/jaeger-ui.config.console-analytics.js',
    ],
    rules: {
      'constructor-super': 'error',
      'for-direction': 'error',
      'getter-return': 'error',
      'no-async-promise-executor': 'error',
      'no-case-declarations': 'error',
      'no-class-assign': 'error',
      'no-compare-neg-zero': 'error',
      'no-cond-assign': 'error',
      'no-const-assign': 'error',
      'no-constant-binary-expression': 'error',
      'no-constant-condition': 'error',
      'no-control-regex': 'error',
      'no-debugger': 'error',
      'no-delete-var': 'error',
      'no-dupe-class-members': 'error',
      'no-dupe-else-if': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-empty': 'error',
      'no-empty-character-class': 'error',
      'no-empty-pattern': 'error',
      'no-empty-static-block': 'error',
      'no-ex-assign': 'error',
      'no-extra-boolean-cast': 'error',
      'no-fallthrough': 'error',
      'no-func-assign': 'error',
      'no-global-assign': 'error',
      'no-import-assign': 'error',
      'no-invalid-regexp': 'error',
      'no-irregular-whitespace': 'error',
      'no-loss-of-precision': 'error',
      'no-misleading-character-class': 'error',
      'no-new-native-nonconstructor': 'error',
      'no-nonoctal-decimal-escape': 'error',
      'no-obj-calls': 'error',
      'no-prototype-builtins': 'error',
      'no-redeclare': 'error',
      'no-regex-spaces': 'error',
      'no-self-assign': 'error',
      'no-setter-return': 'error',
      'no-shadow-restricted-names': 'error',
      'no-sparse-arrays': 'error',
      'no-this-before-super': 'error',
      'no-unassigned-vars': 'error',
      // 'no-undef' disabled because tsc enforces this more accurately for .ts files,
      // and test globals (describe, it, expect, vi, etc.) are runtime-injected
      // by Vitest in .js files with no declaration file for the linter to see.
      'no-undef': 'off',
      'no-console': 'off',
      'no-unexpected-multiline': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-unsafe-negation': 'error',
      'no-unsafe-optional-chaining': 'error',
      'no-unused-labels': 'error',
      'no-unused-private-class-members': 'error',
      'no-unused-vars': 'error',
      'no-useless-backreference': 'error',
      'no-useless-catch': 'error',
      'no-useless-escape': 'error',
      'no-with': 'error',
      'preserve-caught-error': 'error',
      'require-yield': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'react/no-children-prop': 'error',
      'unicorn/no-useless-spread': 'error',
      'unicorn/no-new-array': 'error',
      'react/rules-of-hooks': 'error',
      'react/exhaustive-deps': 'error',
      'jest/no-disabled-tests': 'warn',
      'jest/no-focused-tests': 'error',
      'jest/no-identical-title': 'error',
      'jest/valid-title': 'error',
      'jest/valid-expect': 'error',
      'jest/expect-expect': 'error',
      // many data-driven tests use conditionals, this linter makes them unreadable
      'jest/no-conditional-expect': 'off',
      // no-shadow forces awkward renaming even when there's no real shadowing, e.g.,
      //     const { a, b } = () => { something that prepares a, b }
      'no-shadow': 'off',
      'import/extensions': 'off',
      // Disabled because dynamic computed namespace access (e.g. track[fn]())
      // in parameterised tests is a false positive this rule cannot validate.
      'import/namespace': 'off',
      // The legacy Jaeger trace model is kept only for legacy JSON uploads, so no other code
      // may start to depend on it. The overrides below list the files that still do.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '(^|/)(trace-generators|transform-trace-data|types/trace|OtelTraceFacade|OtelSpanFacade|materializer-legacy)(\\.[jt]sx?)?$',
              message:
                'This module belongs to the legacy Jaeger trace model, which is being removed. Use the types in types/otel, and build test traces with specToTrace(). See https://github.com/jaegertracing/jaeger-ui/issues/4761.',
            },
          ],
        },
      ],
    },
    overrides: [
      {
        files: ['**/*.{ts,tsx,mts}'],
        rules: {
          // TypeScript files: downgrade from top-level errors to warnings since
          // tsc already enforces these more precisely than the linter can.
          'no-redeclare': 'warn',
          'no-use-before-define': 'warn',
          'no-useless-constructor': 'warn',
          'no-empty-function': 'off',
          'typescript/no-this-alias': 'off',
          'typescript/no-explicit-any': 'warn',
          'typescript/no-require-imports': 'warn',
          'typescript/no-restricted-types': 'warn',
          'typescript/no-empty-object-type': ['error', { allowObjectTypes: 'always' }],
          'typescript/no-unsafe-function-type': 'warn',
          'typescript/no-wrapper-object-types': 'warn',
          'typescript/ban-ts-comment': 'warn',
          'typescript/explicit-function-return-type': 'off',
          'typescript/explicit-module-boundary-types': 'off',
          'typescript/ban-types': 'off',
          'typescript/no-inferrable-types': 'off',
          'typescript/no-var-requires': 'off',
        },
      },
      {
        files: ['**/*.{js,jsx}'],
        rules: {
          // JS/JSX files are not checked by tsc, so lint rules are the only safety net here.
          // Rules that cannot be enforced cleanly are listed below with an explanation.
          //
          // no-shadow is off because vi.mock() factory functions must re-require('react')
          // inside the factory (factories cannot close over outer variables), which
          // unavoidably shadows the top-level React import.
          'no-shadow': 'off',
        },
      },
      {
        // These files implement and test the upload of legacy Jaeger JSON, which stays supported
        // until v2.29.0. The exemption is removed together with that feature.
        files: [
          'packages/jaeger-ui/src/components/SearchTracePage/FileLoader.tsx',
          'packages/jaeger-ui/src/components/SearchTracePage/FileLoader.test.jsx',
          'packages/jaeger-ui/src/model/OtelFacade.bench.test.ts',
          'packages/jaeger-ui/src/model/OtelSpanFacade.ts',
          'packages/jaeger-ui/src/model/OtelSpanFacade.test.ts',
          'packages/jaeger-ui/src/model/OtelTraceFacade.ts',
          'packages/jaeger-ui/src/model/OtelTraceFacade.test.ts',
          'packages/jaeger-ui/src/model/span.ts',
          'packages/jaeger-ui/src/model/test/materializer-legacy.ts',
          'packages/jaeger-ui/src/model/test/materializer-legacy.test.ts',
          'packages/jaeger-ui/src/model/trace-display-helpers.ts',
          'packages/jaeger-ui/src/model/transform-trace-data.ts',
          'packages/jaeger-ui/src/model/transform-trace-data.test.ts',
        ],
        rules: {
          'no-restricted-imports': 'off',
        },
      },
      {
        // These files are still to be moved to the OTLP model. A pull request that moves one
        // removes its line, and no line is added.
        files: [
          'packages/jaeger-ui/src/components/SearchTracePage/SearchResults/ResultItem.test.jsx',
          'packages/jaeger-ui/src/components/TraceDiff/TraceDiffGraph/TraceDiffGraph.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/index.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/spanFilter.test.ts',
          'packages/jaeger-ui/src/components/TracePage/TraceLogsView/index.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/TracePageHeader/TracePageHeader.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/TraceStatistics/index.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/TraceTimelineViewer/index.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/TraceTimelineViewer/SpanDetailSidePanel/index.test.jsx',
          'packages/jaeger-ui/src/components/TracePage/TraceTimelineViewer/spanPills.test.ts',
          'packages/jaeger-ui/src/components/TracePage/TraceTimelineViewer/VirtualizedTraceView.test.jsx',
          'packages/jaeger-ui/src/model/ddg/transformDdgData.ts',
          'packages/jaeger-ui/src/model/ddg/transformTracesToPaths.test.js',
          'packages/jaeger-ui/src/model/ddg/types.ts',
          'packages/jaeger-ui/src/utils/filter-spans.ts',
        ],
        rules: {
          'no-restricted-imports': 'off',
        },
      },
    ],
  },
});
