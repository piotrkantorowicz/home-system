import { Dialog, DialogContent, DialogTitle, Sheet, SheetContent } from '@shared/components/ui';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dietPlannerModule } from '../index';
import ProductCreate from '../pages/products/ProductCreate';

import { ProductForm } from './products/ProductForm';
import { RecipeForm } from './recipes/RecipeForm';
import { HydrationConfigForm } from './settings/HydrationConfigForm';
import { requiredNumber } from './settings/optionalNumber';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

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

  it('announces a name that is taken, and follows a language change', async () => {
    server.use(
      http.post(`${API}/products`, () =>
        HttpResponse.json({ status: 422, errors: { Name: ['taken'] } }, { status: 422 }),
      ),
    );
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <MemoryRouter>
          <ToastProvider>
            <ProductCreate />
          </ToastProvider>
        </MemoryRouter>
      </Wrapper>,
    );
    await userEvent.type(screen.getByRole('textbox'), 'Ser');
    for (const field of [/Kalorie/, /Białko/, /Węglowodany/, /Tłuszcz/]) {
      await userEvent.type(screen.getByLabelText(field), '1');
    }
    await userEvent.click(screen.getByRole('button', { name: 'Utwórz Produkt' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ta nazwa jest już zajęta.');

    await act(() => i18n.changeLanguage('en'));

    expect(screen.getByRole('alert')).toHaveTextContent('This name is already taken.');
  });

  it('says in Polish which glass sizes the server accepts', async () => {
    server.use(
      http.get(`${API}/hydration/config`, () =>
        HttpResponse.json({ dailyWaterTargetMl: 2000, glassSizeMl: 250, trackWaterIntake: true }),
      ),
    );
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ToastProvider>
          <HydrationConfigForm />
        </ToastProvider>
      </Wrapper>,
    );
    const glass = await screen.findByDisplayValue('250');
    fireEvent.change(glass, { target: { value: '40' } });
    fireEvent.submit(glass);

    await waitFor(() => {
      expect(glass).toHaveAccessibleDescription('Podaj liczbę od 50 do 2000.');
    });
  });

  it('refuses a name of spaces and a number that is too large', async () => {
    const Wrapper = createWrapper();
    render(<RecipeForm onSubmit={vi.fn()} submitLabel="save" defaultValues={{ name: '  ' }} />, {
      wrapper: Wrapper,
    });
    const servings = screen.getByLabelText(/porcj/i);
    fireEvent.change(servings, { target: { value: '100000000000000000000' } });
    await userEvent.click(screen.getByRole('button', { name: 'save' }));

    await waitFor(() => {
      expect(servings).toHaveAccessibleDescription('Ta liczba jest za duża.');
    });
    fireEvent.change(servings, { target: { value: '1001' } });
    fireEvent.change(screen.getByLabelText(/ilość/i), { target: { value: '100001' } });
    await waitFor(() => {
      expect(servings).toHaveAccessibleDescription('Podaj co najwyżej 1000.');
    });
    expect(screen.getByLabelText(/ilość/i)).toHaveAccessibleDescription(
      'Podaj co najwyżej 100000.',
    );
    fireEvent.change(servings, { target: { value: '-100000000000000000000' } });
    await waitFor(() => {
      expect(servings).toHaveAccessibleDescription('Podaj co najmniej 1.');
    });
    expect(screen.getByLabelText(/nazwa przepisu/i)).toHaveAccessibleDescription(
      'To pole jest wymagane.',
    );
    expect(screen.getByText('Wybierz produkt z listy.')).toHaveRole('alert');
  });

  it('checks the amount again when the unit or the product changes', async () => {
    server.use(
      http.get(`${API}/products`, () =>
        HttpResponse.json({ items: [{ id: 'p1', name: 'Mąka', defaultUnit: 'g' }] }),
      ),
    );
    const onSubmit = vi.fn();
    const ingredients = [{ productId: 'p0', productName: 'Ryż', amount: 101, unit: 'kg' }];
    render(
      <RecipeForm
        onSubmit={onSubmit}
        submitLabel="save"
        defaultValues={{ name: 'Chleb', ingredients }}
      />,
      { wrapper: createWrapper() },
    );
    const amount = screen.getByLabelText(/ilość/i);
    const unit = screen.getByLabelText(/jednostka/i);
    const save = screen.getByRole('button', { name: 'save' });

    await userEvent.click(save);
    await waitFor(() => {
      expect(amount).toHaveAccessibleDescription('Podaj co najwyżej 100.');
    });
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.selectOptions(unit, 'g');
    await waitFor(() => {
      expect(amount).toBeValid();
    });

    await userEvent.selectOptions(unit, 'kg');
    await waitFor(() => {
      expect(amount).toBeInvalid();
    });
    const product = screen.getByRole('combobox', { name: /produkt/i });
    await userEvent.clear(product);
    await userEvent.type(product, 'Mąk');
    await userEvent.click(await screen.findByRole('option', { name: 'Mąka' }));
    await waitFor(() => {
      expect(amount).toBeValid();
    });
    expect(unit).toHaveValue('g');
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
