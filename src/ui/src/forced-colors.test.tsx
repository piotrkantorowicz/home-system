import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { Button } from '@shared/components/ui/Button';
import { SegmentedControl } from '@shared/components/ui/SegmentedControl';
import { Switch } from '@shared/components/ui/Switch';
import { render, screen } from '@testing-library/react';

const stylesheet = readFileSync(resolve(__dirname, 'index.css'), 'utf8');
// At the start of a line, so outside any layer: in one, the utilities of a control would win.
const forcedColors =
  /^@media \(forced-colors: active\) \{[\s\S]*?\n\}/m.exec(stylesheet)?.[0] ?? '';

/** The declarations that the forced colours block gives an element, a later rule over an earlier one. */
function forcedStyle(element: Element): Record<string, string> {
  const rules = forcedColors
    .replace(/^[^{]*\{/, '')
    .replaceAll(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/([^{}]+)\{([^{}]*)\}/g);
  return Object.fromEntries<string>(
    [...rules]
      .filter(([, selector = '']) => element.matches(selector.trim()))
      .flatMap(([, , body = '']) => [...body.matchAll(/([\w-]+):\s*([^;]+);/g)])
      .map(([, name = '', value = '']) => [name, value] as const),
  );
}

const SELECTED = {
  'forced-color-adjust': 'none',
  'border-color': 'Highlight',
  'background-color': 'Highlight',
  color: 'HighlightText',
  'box-shadow': 'none',
};

// jsdom applies no media query, so this matches the rules of the block against real controls.
describe('forced colours', () => {
  it.each([
    ['radio', {}],
    ['tab', { tabsId: 'view' }],
  ])('marks the selected %s of a segmented control', (role, tabs) => {
    render(
      <SegmentedControl
        label="View"
        {...tabs}
        value="week"
        onChange={vi.fn()}
        options={[
          { value: 'day', label: 'Day' },
          { value: 'week', label: 'Week' },
        ]}
      />,
    );

    expect(forcedStyle(screen.getByRole(role, { name: 'Week' }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByRole(role, { name: 'Day' }))).toEqual({});
  });

  it('marks the pressed button of a group, but not a pressed button on its own', () => {
    render(
      <>
        <div role="group" aria-label="Show">
          <Button aria-pressed>All</Button>
          <Button aria-pressed={false}>Over</Button>
          <div>
            <Button aria-pressed>Eaten</Button>
          </div>
        </div>
        <Button aria-pressed>Descending</Button>
      </>,
    );

    expect(forcedStyle(screen.getByRole('button', { name: 'All' }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByRole('button', { name: 'Over' }))).toEqual({});
    expect(forcedStyle(screen.getByRole('button', { name: 'Eaten' }))).toEqual({});
    expect(forcedStyle(screen.getByRole('button', { name: 'Descending' }))).toEqual({});
  });

  it('marks the label around a selected hidden input', () => {
    render(
      <>
        <label data-testid="on">
          <input type="radio" name="category" className="sr-only" defaultChecked />
          Groceries
        </label>
        <label data-testid="off">
          <input type="radio" name="category" className="sr-only" />
          Health
        </label>
      </>,
    );

    expect(forcedStyle(screen.getByTestId('on'))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByTestId('off'))).toEqual({});
  });

  it('draws the frame and the thumb of a switch, and fills it when it is on', () => {
    render(
      <>
        <Switch checked={false} onCheckedChange={vi.fn()} aria-label="Off" />
        <Switch checked onCheckedChange={vi.fn()} aria-label="On" />
        <Switch checked={false} disabled onCheckedChange={vi.fn()} aria-label="Disabled" />
        <Switch checked disabled onCheckedChange={vi.fn()} aria-label="Disabled, on" />
      </>,
    );
    const look = (name: string) => {
      const control = screen.getByRole('switch', { name });
      const thumb = control.querySelector('span');
      return {
        track: forcedStyle(control)['background-color'],
        border: forcedStyle(control)['border-color'] ?? forcedStyle(control).border,
        thumb: thumb && forcedStyle(thumb)['background-color'],
      };
    };

    expect(look('Off')).toEqual({
      track: 'ButtonFace',
      border: '1px solid ButtonText',
      thumb: 'ButtonText',
    });
    expect(look('On')).toEqual({
      track: 'Highlight',
      border: 'Highlight',
      thumb: 'HighlightText',
    });
    expect(look('Disabled')).toEqual({
      track: 'ButtonFace',
      border: 'GrayText',
      thumb: 'GrayText',
    });
    expect(look('Disabled, on')).toEqual({
      track: 'Highlight',
      border: 'GrayText',
      thumb: 'HighlightText',
    });
  });
});
