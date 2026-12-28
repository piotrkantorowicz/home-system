import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, it, expect, vi } from 'vitest';

import { WaterSummary } from './WaterSummary';

interface WaterConfig {
  dailyWaterTargetMl: number;
  glassSizeMl: number;
  trackWaterIntake: boolean;
}

const mocks = vi.hoisted(() => {
  const config: { data: WaterConfig | null } = {
    data: { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true },
  };
  return { add: vi.fn(), pendingKeys: new Set<string>(), config };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@modules/diet-planner/api/hooks/useHydration', () => ({
  useHydrationConfig: () => ({ isPending: false, isError: false, ...mocks.config }),
  useWaterIntake: () => ({
    isPending: false,
    isError: false,
    data: { totalMl: 1330, entries: [] },
  }),
}));
vi.mock('@modules/diet-planner/api/hooks/useWaterActions', () => ({
  useWaterActions: () => ({ add: mocks.add, remove: vi.fn(), pendingKeys: mocks.pendingKeys }),
}));
vi.mock('@modules/diet-planner/components/WaterCustomAmountPopover', () => ({
  WaterCustomAmountPopover: () => <button type="button">custom</button>,
}));

const renderWater = () =>
  render(
    <MemoryRouter>
      <WaterSummary date="2026-10-03" />
    </MemoryRouter>,
  );

describe('WaterSummary', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    [18, true],
    [8, false],
  ])('at %i:00 says that 1330 of 2500 ml is behind: %s', (hour, behind) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 3, hour));
    renderWater();

    expect(screen.queryAllByText('dashboard.water_behind')).toHaveLength(behind ? 1 : 0);
    expect(screen.getByText('dashboard.water_glasses')).toBeInTheDocument();
  });

  it('says that the goal is reached', () => {
    mocks.config.data = { dailyWaterTargetMl: 1000, glassSizeMl: 250, trackWaterIntake: true };
    renderWater();

    expect(screen.getByText('dashboard.water_reached')).toBeInTheDocument();
    expect(screen.queryByText('dashboard.water_glasses')).not.toBeInTheDocument();
    mocks.config.data = { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true };
  });

  it('shows progress toward the target and logs the quick amounts', async () => {
    renderWater();

    expect(screen.getByText('1.3')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'dashboard.water_title' })).toHaveAttribute(
      'aria-valuenow',
      '1330',
    );
    await userEvent.click(screen.getByRole('button', { name: '+250 ml' }));
    await userEvent.click(screen.getByRole('button', { name: '+500 ml' }));

    expect(mocks.add).toHaveBeenNthCalledWith(1, 250);
    expect(mocks.add).toHaveBeenNthCalledWith(2, 500);
  });

  it.each([
    [400, ['+400 ml', '+500 ml']],
    [500, ['+500 ml', '+250 ml']],
  ])('adds a glass of the configured %i ml in one tap', async (glassSizeMl, names) => {
    mocks.add.mockClear();
    mocks.config.data = { dailyWaterTargetMl: 2500, glassSizeMl, trackWaterIntake: true };
    renderWater();

    expect(screen.getAllByRole('button', { name: /^\+/ }).map((b) => b.textContent)).toEqual(names);
    await userEvent.click(screen.getByRole('button', { name: `+${String(glassSizeMl)} ml` }));

    expect(mocks.add).toHaveBeenCalledExactlyOnceWith(glassSizeMl);
  });

  it('shows no progress and links to the settings when no goal is saved', () => {
    mocks.config.data = null;
    renderWater();

    expect(screen.getByText('1 330')).toBeInTheDocument(); // the whole figure, not just "1"
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'hydration.water_settings' })).toHaveAttribute(
      'href',
      '/diet-planner/profile?section=hydration',
    );
    expect(screen.getByRole('button', { name: '+250 ml' })).toBeInTheDocument();
  });

  it('keeps a quick add button focusable while its drink is being saved', () => {
    mocks.config.data = { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true };
    mocks.pendingKeys.add('add-250');
    renderWater();
    const quickAdd = screen.getByRole('button', { name: '+250 ml' });

    expect(quickAdd).toHaveAttribute('aria-disabled', 'true');
    // A `disabled` button loses focus in a browser, which jsdom does not show.
    expect(quickAdd).not.toBeDisabled();
    mocks.pendingKeys.clear();
  });

  it('links to the water settings when tracking is off', () => {
    mocks.config.data = { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: false };
    renderWater();

    expect(screen.getByRole('link', { name: 'dashboard.water_settings' })).toHaveAttribute(
      'href',
      '/diet-planner/hydration',
    );
    expect(screen.queryByRole('button', { name: '+250 ml' })).not.toBeInTheDocument();
  });
});
