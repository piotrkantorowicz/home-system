import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(__dirname, path), 'utf8');

// jsdom does not apply the stylesheet, so this reads the rules themselves. The global outline is
// unlayered and therefore beats every utility: a field that draws its own ring needs the exception.
describe('focus ring', () => {
  it('drops the global outline on an input that asked for none, after the global rule', () => {
    const css = read('index.css');
    const global = css.indexOf('*:focus-visible {');
    const exception = css.search(/input\.outline-none:focus-visible \{\s*outline: none;\s*\}/);

    expect(global).toBeGreaterThan(-1);
    expect(exception).toBeGreaterThan(global);
  });

  it('draws no ring around the main area, after the global rule', () => {
    const css = read('index.css');
    const exception = css.search(/main:focus-visible \{\s*outline: none;\s*\}/);

    expect(exception).toBeGreaterThan(css.indexOf('*:focus-visible {'));
  });
});
