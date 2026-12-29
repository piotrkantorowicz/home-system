import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ui = resolve(__dirname, '../..');
const { scripts } = JSON.parse(readFileSync(join(ui, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

let project: string;

/** Runs the real `lint:cycles` command in a project of these files, with the real configuration. */
function lintCycles(files: Record<string, string>) {
  mkdirSync(join(project, 'src/shared'), { recursive: true });
  for (const config of ['.oxlintrc.json', 'tsconfig.app.json']) {
    cpSync(join(ui, config), join(project, config));
  }
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(project, 'src/shared', name), text);
  }
  const { status, stdout } = spawnSync(`${ui}/node_modules/.bin/${scripts['lint:cycles'] ?? ''}`, {
    cwd: project,
    encoding: 'utf8',
    shell: true,
  });
  return { status, stdout };
}

// A rule that cannot resolve an import reports nothing, so a wrong setting looks like clean code.
describe('lint:cycles', () => {
  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'cycles-'));
  });
  afterEach(() => {
    rmSync(project, { recursive: true });
  });

  it.each([
    ['a relative path', "import { b } from './b'; export const a = () => b;"],
    ['an alias', "import { b } from '@shared/b'; export const a = () => b;"],
    ['a type import', "import type { B } from './b'; export const a = (b: B) => b;"],
    ['a re-export', "export { b } from './b'; export const a = 1;"],
  ])('reports a cycle through %s', (_, a) => {
    const { status, stdout } = lintCycles({
      'a.ts': a,
      'b.ts': "import { a } from './a'; export type B = string; export const b = () => a;",
    });

    expect(stdout).toContain('Dependency cycle detected');
    expect(status).toBe(1);
  });

  it('accepts imports without a cycle', () => {
    const { status } = lintCycles({
      'a.ts': "import { b } from './b'; export const a = b;",
      'b.ts': 'export const b = 1;',
    });

    expect(status).toBe(0);
  });
});
