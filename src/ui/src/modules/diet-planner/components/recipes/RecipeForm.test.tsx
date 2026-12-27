import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';

import { RecipeForm } from './RecipeForm';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
  }),
}));

vi.mock('@modules/diet-planner/api/hooks/useProducts', () => ({
  useProducts: () => ({ data: { items: [{ id: 'p1', name: 'Egg', defaultUnit: 'piece' }] } }),
}));

describe('RecipeForm', () => {
  it('renders the basic-info fields and the ingredients section', () => {
    render(<RecipeForm onSubmit={vi.fn()} />);

    expect(screen.getByLabelText('recipe_form.name_label')).toBeInTheDocument();
    expect(screen.getByLabelText('recipe_form.servings_label')).toBeInTheDocument();
    expect(screen.getByText('recipe_form.ingredients_header')).toBeInTheDocument();
  });

  it('blocks submit and shows validation errors when required fields are empty', async () => {
    const onSubmit = vi.fn();
    render(<RecipeForm onSubmit={onSubmit} submitLabel="recipe_form.create_btn" />);

    await userEvent.click(screen.getByRole('button', { name: 'recipe_form.create_btn' }));

    expect(await screen.findByText('form_errors.required {"max":200}')).toHaveRole('alert');
    expect(screen.getByLabelText('recipe_form.name_label')).toHaveAccessibleDescription(
      'form_errors.required {"max":200}',
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('announces the error of every field that can be wrong', async () => {
    const onSubmit = vi.fn();
    render(
      <RecipeForm
        onSubmit={onSubmit}
        submitLabel="save"
        defaultValues={{
          name: '',
          servings: 0,
          prepTimeMinutes: -1,
          ingredients: [{ productId: '', productName: '', amount: 0, unit: 'g' }],
        }}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'save' }));
    await screen.findAllByRole('alert');

    for (const id of [
      'name',
      'servings',
      'prepTimeMinutes',
      'ingredients.0.productName',
      'ingredients.0.amount',
    ]) {
      expect(document.getElementById(`${id}-error`)).toHaveRole('alert');
    }
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('announces that a recipe needs an ingredient', async () => {
    render(
      <RecipeForm
        onSubmit={vi.fn()}
        submitLabel="save"
        defaultValues={{ name: 'Dressing', servings: 1, ingredients: [] }}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('form_errors.ingredient_required');
  });

  it('adds an ingredient row when "add ingredient" is clicked', async () => {
    render(<RecipeForm onSubmit={vi.fn()} />);

    const before = screen.getAllByLabelText('recipe_form.product_label').length;
    await userEvent.click(screen.getByRole('button', { name: /recipe_form.add_ingredient/ }));
    const after = screen.getAllByLabelText('recipe_form.product_label').length;

    expect(after).toBe(before + 1);
  });

  it('defaults a new recipe to Household visibility', () => {
    render(<RecipeForm onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('visibility.label')).toHaveValue('Household');
  });

  it('keeps the saved visibility when editing', () => {
    render(<RecipeForm onSubmit={vi.fn()} defaultValues={{ visibility: 'Public' }} />);
    expect(screen.getByLabelText('visibility.label')).toHaveValue('Public');
  });

  it('hides the selector when the caller may not change visibility', () => {
    render(<RecipeForm onSubmit={vi.fn()} canChangeVisibility={false} />);
    expect(screen.queryByLabelText('visibility.label')).not.toBeInTheDocument();
  });

  it("selects the chosen product's default unit and offers every unit", async () => {
    render(<RecipeForm onSubmit={vi.fn()} />);
    const unit = screen.getByLabelText('recipe_form.unit_label');
    expect(unit).toHaveValue('g');
    expect(unit.querySelectorAll('option')).toHaveLength(11);

    await userEvent.click(screen.getByRole('combobox', { name: 'recipe_form.product_label' }));
    await userEvent.click(screen.getByRole('option', { name: 'Egg' }));

    expect(unit).toHaveValue('piece');
  });

  it('shows a stored tbsp unit of an existing recipe and keeps it on save', async () => {
    const onSubmit = vi.fn();
    render(
      <RecipeForm
        onSubmit={onSubmit}
        submitLabel="save"
        defaultValues={{
          name: 'Dressing',
          servings: 1,
          ingredients: [{ productId: 'p2', productName: 'Oil', amount: 2, unit: 'tbsp' }],
        }}
      />,
    );

    expect(screen.getByLabelText('recipe_form.unit_label')).toHaveValue('tbsp');
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ ingredients: [{ unit: 'tbsp' }] });
  });

  it('submits once for two clicks before the button is disabled', async () => {
    const saved = Promise.withResolvers<undefined>();
    const onSubmit = vi.fn(() => saved.promise);
    render(
      <RecipeForm
        onSubmit={onSubmit}
        submitLabel="save"
        defaultValues={{
          name: 'Dressing',
          servings: 1,
          ingredients: [{ productId: 'p2', productName: 'Oil', amount: 2, unit: 'tbsp' }],
        }}
      />,
    );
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

  it.each([
    ['removing the other row', 'remove'],
    ['picking another product', 'pick'],
  ])('refuses a product listed twice until it is settled by %s', async (_, way) => {
    const onSubmit = vi.fn();
    render(
      <RecipeForm
        onSubmit={onSubmit}
        submitLabel="save"
        defaultValues={{
          name: 'Dressing',
          servings: 1,
          ingredients: [
            { productId: 'p2', productName: 'Oil', amount: 2, unit: 'tbsp' },
            { productId: 'p2', productName: 'Oil', amount: 30, unit: 'g' },
          ],
        }}
      />,
    );
    const error = 'form_errors.product_listed_twice';

    await userEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(await screen.findByText(error)).toBeInTheDocument();
    const [first, second] = screen.getAllByRole('combobox', { name: 'recipe_form.product_label' });
    if (!first || !second) throw new Error('Two product fields expected');
    expect(first).toBeValid();
    expect(second).toBeInvalid();
    expect(onSubmit).not.toHaveBeenCalled();

    if (way === 'remove') {
      const [removeFirst] = screen.getAllByRole('button', { name: '' });
      if (!removeFirst) throw new Error('A remove button expected');
      await userEvent.click(removeFirst);
    } else {
      await userEvent.click(first);
      await userEvent.click(screen.getByRole('option', { name: 'Egg' }));
    }
    await vi.waitFor(() => {
      expect(screen.queryByText(error)).not.toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('clears the error when the other row is removed before the first save', async () => {
    render(
      <RecipeForm
        onSubmit={vi.fn()}
        defaultValues={{
          ingredients: [
            { productId: 'p1', productName: 'Egg', amount: 1, unit: 'piece' },
            { productId: 'p2', productName: 'Oil', amount: 30, unit: 'g' },
          ],
        }}
      />,
    );
    const error = 'form_errors.product_listed_twice';
    const second = screen.getAllByRole('combobox', { name: 'recipe_form.product_label' })[1];
    if (!second) throw new Error('Two product fields expected');
    await userEvent.click(second);
    await userEvent.click(screen.getByRole('option', { name: 'Egg' }));
    expect(await screen.findByText(error)).toBeInTheDocument();

    const [removeFirst] = screen.getAllByRole('button', { name: '' });
    if (!removeFirst) throw new Error('A remove button expected');
    await userEvent.click(removeFirst);

    await vi.waitFor(() => {
      expect(screen.queryByText(error)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('combobox', { name: 'recipe_form.product_label' })).toBeValid();
  });

  it('marks a product listed twice while an amount is still empty', async () => {
    render(
      <RecipeForm
        onSubmit={vi.fn()}
        submitLabel="save"
        defaultValues={{
          name: 'Dressing',
          servings: 1,
          ingredients: [
            { productId: 'p2', productName: 'Oil', amount: 2, unit: 'tbsp' },
            { productId: 'p2', productName: 'Oil', amount: NaN, unit: 'g' },
          ],
        }}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(await screen.findByText('form_errors.product_listed_twice')).toBeInTheDocument();
  });
});
