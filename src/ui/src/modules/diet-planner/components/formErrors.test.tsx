import { Dialog, DialogContent, DialogTitle, Sheet, SheetContent } from '@shared/components/ui';
import i18n, { initI18n } from '@shared/lib/i18n';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dietPlannerModule } from '../index';

import { ProductForm } from './products/ProductForm';
import { RecipeForm } from './recipes/RecipeForm';
import { requiredNumber } from './settings/optionalNumber';

beforeEach(async () => {
  initI18n([dietPlannerModule]);
  await i18n.changeLanguage('pl');
});

describe('form errors', () => {
  it('says in Polish that an empty field is required, and follows a language change', async () => {
    const onSubmit = vi.fn();
    render(<ProductForm onSubmit={onSubmit} submitLabel="save" />);

    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    // The name and the four required numbers.
    expect(await screen.findAllByText('To pole jest wymagane.')).toHaveLength(5);
    expect(screen.queryByText(/invalid input/i)).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    for (const field of [screen.getByRole('textbox'), screen.getByLabelText(/Kalorie/)]) {
      expect(field).toBeInvalid();
      expect(field).toHaveAccessibleDescription('To pole jest wymagane.');
    }

    await act(() => i18n.changeLanguage('en'));

    expect(screen.getAllByText('This field is required.')).toHaveLength(5);
  });

  it('says in Polish that a recipe needs an ingredient', async () => {
    render(
      <RecipeForm onSubmit={vi.fn()} submitLabel="save" defaultValues={{ ingredients: [] }} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    expect(await screen.findByText('Dodaj co najmniej jeden składnik.')).toBeInTheDocument();
  });

  it('reports an empty required number as missing, not as zero', () => {
    const { error } = requiredNumber({ min: 10, max: 2000 }).safeParse('');

    expect(error?.issues.map((i) => i.message)).toEqual(['form_errors.required']);
  });

  it('names the close button of a dialog in Polish', () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByRole('button', { name: 'Zamknij' })).toBeInTheDocument();
  });

  it('names the close button of a sheet in Polish', () => {
    render(
      <Sheet open>
        <SheetContent aria-describedby={undefined} aria-label="sheet">
          content
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByRole('button', { name: 'Zamknij' })).toBeInTheDocument();
  });
});
