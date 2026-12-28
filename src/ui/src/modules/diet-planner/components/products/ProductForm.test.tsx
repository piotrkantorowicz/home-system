import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';

import { ProductForm } from './ProductForm';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
    i18n: { language: 'en' },
  }),
}));

async function fillRequired() {
  await userEvent.type(screen.getByLabelText('product_form.name_label'), 'Oats');
  for (const label of [
    'product_form.calories_label',
    'product_form.protein_label',
    'product_form.carbs_label',
    'product_form.fat_label',
  ]) {
    await userEvent.type(screen.getByLabelText(label), '1');
  }
}

describe('ProductForm visibility', () => {
  it('defaults a new product to Household and submits it', async () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);

    expect(screen.getByLabelText('visibility.label')).toHaveValue('Household');
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ name: 'Oats', visibility: 'Household' });
  });

  it('submits the chosen visibility', async () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);

    await fillRequired();
    await userEvent.selectOptions(screen.getByLabelText('visibility.label'), 'Private');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ visibility: 'Private' });
  });

  it('hides the selector when the caller may not change visibility', () => {
    render(<ProductForm onSubmit={vi.fn()} canChangeVisibility={false} />);
    expect(screen.queryByLabelText('visibility.label')).not.toBeInTheDocument();
  });
});

describe('ProductForm units', () => {
  it('requires a weight per piece for a product measured in pieces', async () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);

    await fillRequired();
    await userEvent.selectOptions(screen.getByLabelText('product_form.unit_label'), 'piece');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(await screen.findByText(/^product_form.piece_required/)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('product_form.piece_label'), '50');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ defaultUnit: 'piece', gramPerPiece: 50 });
  });

  it('shows a stored tbsp unit of an existing product and keeps it on save', async () => {
    const onSubmit = vi.fn();
    render(
      <ProductForm
        onSubmit={onSubmit}
        submitLabel="save"
        defaultValues={{
          name: 'Honey',
          caloriesPer100g: 304,
          proteinPer100g: 0,
          carbsPer100g: 82,
          fatPer100g: 0,
          defaultUnit: 'tbsp',
        }}
      />,
    );

    expect(screen.getByLabelText('product_form.unit_label')).toHaveValue('tbsp');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ defaultUnit: 'tbsp' });
  });
});

describe('ProductForm limits', () => {
  it('shows the calorie maximum under the field and does not submit', async () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);

    await fillRequired();
    await userEvent.type(screen.getByLabelText('product_form.calories_label'), '000');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(await screen.findByText('product_form.calories_max {"max":900}')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the maximum of every other number', async () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);

    for (const [field, value] of [
      ['calories', '1'],
      ['protein', '101'],
      ['carbs', '101'],
      ['fat', '101'],
      ['fiber', '101'],
      ['density', '11'],
      ['piece', '100001'],
    ] as const) {
      await userEvent.type(screen.getByLabelText(`product_form.${field}_label`), value);
    }
    await userEvent.type(screen.getByLabelText('product_form.name_label'), 'Oats');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(await screen.findAllByText('form_errors.max_value {"max":100}')).toHaveLength(4);
    expect(screen.getByText('form_errors.max_value {"max":10}')).toBeInTheDocument();
    expect(screen.getByText('form_errors.max_value {"max":100000}')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows the server's answer under the name", () => {
    render(<ProductForm onSubmit={vi.fn()} nameError="taken" />);

    expect(screen.getByText('taken')).toBeInTheDocument();
    expect(screen.getByLabelText('product_form.name_label')).toHaveAttribute('maxlength', '200');
  });
});

describe('ProductForm macro summary', () => {
  const type = (field: string, value: string) =>
    userEvent.type(screen.getByLabelText(`product_form.${field}_label`), value);
  const expectNoCheck = () => {
    expect(screen.queryByText('product_form.macros_reconcile')).not.toBeInTheDocument();
    expect(screen.queryByText('product_form.macros_mismatch_title')).not.toBeInTheDocument();
  };

  it('shows no check on an empty form', () => {
    render(<ProductForm onSubmit={vi.fn()} />);

    expectNoCheck();
  });

  it('shows no check with calories and no macros', async () => {
    render(<ProductForm onSubmit={vi.fn()} />);

    await type('calories', '100');

    expectNoCheck();
  });

  it('shows no check with macros and no calories', async () => {
    render(<ProductForm onSubmit={vi.fn()} />);

    await type('protein', '10');

    expectNoCheck();
  });

  it('shows no check for a stored product with zero macros', () => {
    render(
      <ProductForm
        onSubmit={vi.fn()}
        defaultValues={{
          caloriesPer100g: 100,
          proteinPer100g: 0,
          carbsPer100g: 0,
          fatPer100g: 0,
        }}
      />,
    );

    expectNoCheck();
  });

  it('confirms macros that match the calories, with shares by energy', async () => {
    render(<ProductForm onSubmit={vi.fn()} />);

    await type('calories', '445');
    await type('protein', '17');
    await type('carbs', '74');
    await type('fat', '9');

    expect(screen.getByText('product_form.macros_reconcile')).toBeInTheDocument();
    expect(screen.getByText('17 g · 15%')).toBeInTheDocument();
    expect(screen.getByText('74 g · 67%')).toBeInTheDocument();
    expect(screen.getByText('9 g · 18%')).toBeInTheDocument();
  });

  it('warns about macros that do not match the calories', async () => {
    render(<ProductForm onSubmit={vi.fn()} />);

    await type('calories', '900');
    await type('protein', '10');

    expect(screen.getByText('product_form.macros_mismatch_title')).toBeInTheDocument();
  });

  it('warns about more than 100 g of macros before there are calories', async () => {
    render(<ProductForm onSubmit={vi.fn()} />);

    await type('protein', '60');
    await type('carbs', '60');

    expect(screen.getByText(/^product_form.macro_warning/)).toBeInTheDocument();
  });

  const barWidths = (container: HTMLElement) =>
    Array.from(container.querySelectorAll<HTMLElement>('div[style*="width"]'), (segment) =>
      Number.parseFloat(segment.style.width),
    );

  it('fills the whole bar when the rounded shares add up to 99', async () => {
    const { container } = render(<ProductForm onSubmit={vi.fn()} />);

    await type('protein', '9');
    await type('carbs', '9');
    await type('fat', '4');

    expect(barWidths(container).reduce((sum, width) => sum + width, 0)).toBeCloseTo(100, 2);
    expect(screen.getByText('4 g · 33%')).toBeInTheDocument();
  });

  it('drops the check and empties the summary when the fields are cleared again', async () => {
    const { container } = render(<ProductForm onSubmit={vi.fn()} />);
    await type('calories', '445');
    await type('protein', '17');
    await type('carbs', '74');
    await type('fat', '9');
    expect(screen.getByText('product_form.macros_reconcile')).toBeInTheDocument();

    for (const field of ['calories', 'protein', 'carbs', 'fat']) {
      await userEvent.clear(screen.getByLabelText(`product_form.${field}_label`));
    }

    expectNoCheck();
    expect(barWidths(container)).toEqual([0, 0, 0]);
    expect(screen.getAllByText('0 g · 0%')).toHaveLength(3);
  });
});

describe('ProductForm saving', () => {
  it('submits once for two clicks before the button is disabled', async () => {
    const saved = Promise.withResolvers<undefined>();
    const onSubmit = vi.fn(() => saved.promise);
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);
    await fillRequired();
    const save = screen.getByRole('button', { name: 'save' });

    await act(async () => {
      save.click();
      save.click();
      await Promise.resolve();
    });
    // By now the validation of both clicks would be over.
    await userEvent.click(save);

    expect(onSubmit).toHaveBeenCalledOnce();
    saved.resolve(undefined);
  });
});
