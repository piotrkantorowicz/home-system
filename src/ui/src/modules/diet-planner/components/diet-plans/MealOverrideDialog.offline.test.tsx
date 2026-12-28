import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dietPlannerModule } from '../../index';

import { MealOverrideDialog } from './MealOverrideDialog';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const meal = {
  id: 'm1',
  status: 'Modified',
  actualRecipe: null,
  actualProducts: [
    { id: 'a1', productId: 'p1', productName: 'Banana', amount: 100, unit: 'g', hidden: false },
  ],
} as unknown as React.ComponentProps<typeof MealOverrideDialog>['meal'];

let online: boolean;
let saves: string[];

function goOnline(value: boolean) {
  online = value;
  act(() => {
    onlineManager.setOnline(value);
  });
}

// The real query client, because how it treats a lost connection is what is tested.
async function saveOffline() {
  const onClose = vi.fn();
  const Wrapper = createWrapper(queryClient);
  render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          <MealOverrideDialog open onClose={onClose} meal={meal} />
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
  const amount = screen.getByRole('spinbutton', { name: 'Amount' });
  await userEvent.clear(amount);
  await userEvent.type(amount, '150');
  goOnline(false);
  await userEvent.click(screen.getByRole('button', { name: 'Save override' }));
  expect(await screen.findByText('Failed to save override')).toBeInTheDocument();
  return onClose;
}

describe('MealOverrideDialog without a connection', () => {
  beforeEach(() => {
    initI18n([dietPlannerModule]);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    online = true;
    saves = [];
    server.use(
      http.patch('http://localhost:5050/api/v1/meals/m1/override', () => {
        saves.push(online ? 'online' : 'offline');
        return online ? new HttpResponse(null, { status: 204 }) : HttpResponse.error();
      }),
    );
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it('keeps what was typed, and sends it only when the person saves again', async () => {
    const onClose = await saveOffline();
    expect(screen.getByRole('spinbutton', { name: 'Amount' })).toHaveValue(150);
    expect(onClose).not.toHaveBeenCalled();

    goOnline(true);
    await act(() => queryClient.resumePausedMutations());
    expect(saves).toEqual(['offline']);

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
    expect(saves).toEqual(['offline', 'online']);
  });

  it.each([
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Esc', () => userEvent.keyboard('{Escape}')],
    ['X', () => userEvent.click(screen.getByRole('button', { name: 'Close' }))],
  ])('asks before %s discards what a failed save left', async (_, close) => {
    const onClose = await saveOffline();
    await close();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
