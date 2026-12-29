import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { StatementFileInput } from '@modules/budget/components/StatementFileInput';
import ImportWizard from '@modules/diet-planner/pages/diet-plans/ImportWizard';
import { CommandPalette } from '@shared/components/layout/CommandPalette';
import { GatedNavLink } from '@shared/components/layout/GatedNavLink';
import { Button } from '@shared/components/ui/Button';
import { Calendar } from '@shared/components/ui/Calendar';
import { Combobox } from '@shared/components/ui/Combobox';
import { SegmentedControl } from '@shared/components/ui/SegmentedControl';
import { Switch } from '@shared/components/ui/Switch';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { registerModule } from '@shared/lib/module-registry';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { House } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';

import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@shared/auth/useUserRoles', () => ({ useUserRoles: () => [] }));

// jsdom has none.
Element.prototype.scrollIntoView = vi.fn();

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

const ON_SELECTED = {
  'border-color': 'currentColor',
  'background-color': 'transparent',
  color: 'inherit',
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

  it('draws the focus of the transparent file input on the field around it', async () => {
    initI18n([]);
    render(
      <>
        <label htmlFor="statement">Statement</label>
        <StatementFileInput id="statement" file={null} invalid={false} onSelect={vi.fn()} />
      </>,
    );
    const input = screen.getByLabelText('Statement');
    const field = input.parentElement ?? input;
    expect(forcedStyle(field)).toEqual({});

    await userEvent.tab();

    expect(input).toHaveFocus();
    expect(forcedStyle(field)).toMatchObject({ outline: '2px solid Highlight' });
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

  it('marks the highlighted option of a combobox, not the saved one', async () => {
    const user = userEvent.setup();
    render(
      <Combobox
        id="product"
        aria-label="Product"
        listLabel="Products"
        value=""
        onValueChange={vi.fn()}
        options={[
          { id: 'oats', name: 'Oats', detail: '100 g' },
          { id: 'rice', name: 'Rice' },
        ]}
        selectedId="rice"
        onSelect={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('{ArrowDown}');

    expect(forcedStyle(screen.getByRole('option', { name: /Oats/ }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByText('100 g'))).toEqual(ON_SELECTED);
    expect(forcedStyle(screen.getByRole('option', { name: 'Rice' }))).toEqual({});
  });

  it('marks the highlighted option of the command palette', async () => {
    registerModule({
      name: 'kitchen',
      translationKey: 'common.admin',
      basePath: '/kitchen',
      icon: House,
      routes: [],
      localeNamespaces: [],
      i18nResources: { en: {}, pl: {} },
      navItems: [
        { name: 'One', href: '/kitchen/one', icon: House, translationKey: 'common.products' },
        { name: 'Two', href: '/kitchen/two', icon: House, translationKey: 'common.recipes' },
      ],
    });
    initI18n([]);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <CommandPalette />
      </MemoryRouter>,
    );
    await user.keyboard('{Control>}k{/Control}{ArrowDown}');

    expect(forcedStyle(screen.getByRole('option', { name: /Recipes/ }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByRole('option', { name: /Products/ }))).toEqual({});
  });

  it('fills the chosen day and only frames today', () => {
    const { rerender } = render(
      <Calendar
        mode="single"
        today={new Date(2026, 2, 10)}
        defaultMonth={new Date(2026, 2, 1)}
        selected={new Date(2026, 2, 12)}
        onSelect={vi.fn()}
      />,
    );
    const day = (name: RegExp) => forcedStyle(screen.getByRole('button', { name }));

    expect(day(/12 March/)).toMatchObject(SELECTED);
    expect(day(/10 March/)).toEqual({ border: '2px solid ButtonText' });
    expect(day(/11 March/)).toEqual({});

    rerender(
      <Calendar
        mode="single"
        today={new Date(2026, 2, 10)}
        defaultMonth={new Date(2026, 2, 1)}
        selected={new Date(2026, 2, 10)}
        onSelect={vi.fn()}
      />,
    );
    expect(day(/10 March/)).toEqual(SELECTED);
  });

  it('fills every day of a chosen range', () => {
    render(
      <Calendar
        mode="range"
        defaultMonth={new Date(2026, 2, 1)}
        selected={{ from: new Date(2026, 2, 10), to: new Date(2026, 2, 12) }}
      />,
    );

    for (const name of [/10 March/, /11 March/, /12 March/]) {
      expect(forcedStyle(screen.getByRole('button', { name }))).toMatchObject(SELECTED);
    }
  });

  it('marks the link to the current page and what is inside it', () => {
    render(
      <MemoryRouter initialEntries={['/recipes']}>
        <GatedNavLink href="/recipes" end className={() => ''}>
          <span>Recipes</span>
        </GatedNavLink>
        <GatedNavLink href="/products" end className={() => ''}>
          Products
        </GatedNavLink>
      </MemoryRouter>,
    );

    expect(forcedStyle(screen.getByRole('link', { name: 'Recipes' }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByText('Recipes'))).toEqual(ON_SELECTED);
    expect(forcedStyle(screen.getByRole('link', { name: 'Products' }))).toEqual({});
  });

  it('marks a button for the current page or module, but no breadcrumb', () => {
    render(
      <>
        <button aria-current="page">More</button>
        <button aria-current="true">Budget</button>
        <span aria-current="page">Recipes</span>
      </>,
    );

    expect(forcedStyle(screen.getByRole('button', { name: 'More' }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByRole('button', { name: 'Budget' }))).toMatchObject(SELECTED);
    expect(forcedStyle(screen.getByText('Recipes'))).toEqual({});
  });

  it('marks the current step of the import wizard and what is inside it', () => {
    initI18n([]);
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ToastProvider>
          <MemoryRouter>
            <ImportWizard />
          </MemoryRouter>
        </ToastProvider>
      </Wrapper>,
    );
    const step = (name: string) => {
      const label = screen.getByText(`import_wizard.stepbar.${name}`);
      return label.closest('li') ?? label;
    };

    expect(forcedStyle(step('upload'))).toMatchObject(SELECTED);
    for (const part of step('upload').children) expect(forcedStyle(part)).toEqual(ON_SELECTED);
    expect(forcedStyle(step('review'))).toEqual({});
    for (const part of step('review').children) expect(forcedStyle(part)).toEqual({});
  });

  it.each([
    ['highlighted option', { role: 'option', 'aria-selected': true, 'data-highlighted': true }],
    ['button of the current module', { 'aria-current': 'true' as const }],
  ])('fills a disabled %s in grey, without fading it', (_, marker) => {
    render(
      <button {...marker} disabled>
        Budget
      </button>,
    );

    expect(forcedStyle(screen.getByText('Budget'))).toMatchObject({
      opacity: '1',
      'border-color': 'GrayText',
      'background-color': 'GrayText',
      color: 'Canvas',
    });
  });
});
