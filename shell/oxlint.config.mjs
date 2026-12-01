import { oxlint } from 'oxc-config-mantine';
import { defineConfig } from 'oxlint';

export default defineConfig({
  ...oxlint,
  ignorePatterns: ['**/*.{mjs,cjs,js,d.ts,d.mts}', 'dist', 'storybook-static', 'arcs/**'],
  overrides: [
    ...(oxlint.overrides ?? []),
    {
      files: ['src/pages/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              {
                name: '@mantine/core',
                importNames: [
                  'ActionIcon',
                  'Button',
                  'NumberInput',
                  'TextInput',
                  'Textarea',
                  'Select',
                  'NativeSelect',
                  'MultiSelect',
                  'SegmentedControl',
                  'Switch',
                  'Table',
                  'Checkbox',
                  'Radio',
                  'Chip',
                ],
                message: 'Import UI controls from src/ui/ instead of raw @mantine/core.',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['src/lib/**/*.{ts,tsx}'],
      rules: {
        'typescript/no-explicit-any': 'error',
        'typescript/no-non-null-assertion': 'error',
        'no-restricted-imports': [
          'error',
          {
            paths: [
              { name: 'react', message: 'Pure lib modules must not import react.' },
              { name: 'react-dom', message: 'Pure lib modules must not import react-dom.' },
            ],
          },
        ],
      },
    },
    {
      files: ['src/lib/**/*.test.{ts,tsx}'],
      rules: {
        'typescript/no-non-null-assertion': 'off',
      },
    },
    {
      files: ['src/lib/core/react.ts', 'src/lib/core/react.test.tsx'],
      rules: {
        'no-restricted-imports': 'off',
      },
    },
  ],
});
