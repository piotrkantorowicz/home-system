import { expect, it } from 'vitest';

const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

// Under React Compiler memoisation a form can stop saving after its first save (#374, #953).
// Counts per file; it does not check that the directive sits in the component calling useForm.
it("opts every useForm component out of the React Compiler with 'use no memo'", () => {
  const forms = Object.entries(sources).filter(([, code]) => /= useForm\b/.test(code));
  const missing = forms
    .filter(
      ([, code]) =>
        (code.match(/^\s*'use no memo';/gm)?.length ?? 0) <
        (code.match(/= useForm\b/g)?.length ?? 0),
    )
    .map(([path]) => path);

  expect(forms.length).toBeGreaterThan(0);
  expect(missing).toEqual([]);
});
