import { Dialog, DialogContent, DialogTitle } from '@shared/components/ui';
import { initI18n } from '@shared/lib/i18n';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LoadError } from './LoadError';

const serverError = Object.assign(new Error('Failed to fetch things'), { status: 500 });
const connectionError = new TypeError('Failed to fetch');
const forbidden = Object.assign(new Error('Forbidden'), { status: 403 });
const idle = { isPending: false, isFetching: false, errorUpdateCount: 1 };
const failed = (error: unknown) => ({ ...idle, isError: true, error, refetch: vi.fn() });
const loaded = () => ({ ...idle, isError: false, error: null as unknown, refetch: vi.fn() });
/** What a query without data looks like while Retry runs: the error is gone. */
const retrying = () => ({ ...loaded(), isPending: true, isFetching: true });

beforeEach(() => {
  initI18n([]);
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('LoadError', () => {
  it.each([
    ['en', /server could not load/, /Check your connection/, 'Retry'],
    ['pl', /Serwer nie mógł/, /Sprawdź połączenie/, 'Spróbuj ponownie'],
  ])('tells a server error from a lost connection in %s', async (language, server, lost, retry) => {
    await i18n.changeLanguage(language);
    const { rerender } = render(<LoadError queries={[failed(serverError)]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(server);
    expect(screen.getByRole('alert')).not.toHaveTextContent('Failed to fetch');

    rerender(<LoadError queries={[failed(connectionError)]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(lost);
    expect(screen.getByRole('button', { name: retry })).toBeInTheDocument();
  });

  it('loads only the failed queries again, from the keyboard', async () => {
    const good = loaded();
    const bad = failed(serverError);
    render(<LoadError queries={[good, bad]} />);

    await userEvent.tab();
    await userEvent.keyboard('{Enter}');

    expect(bad.refetch).toHaveBeenCalledOnce();
    expect(good.refetch).not.toHaveBeenCalled();
  });

  it('says that access is missing, without a Retry that cannot help', () => {
    render(<LoadError queries={[failed(forbidden)]} />);
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have access to this data.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers Retry when only one of the failed queries is forbidden', async () => {
    const denied = failed(forbidden);
    const bad = failed(serverError);
    render(<LoadError queries={[denied, bad]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/server could not load/);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(bad.refetch).toHaveBeenCalledOnce();
    expect(denied.refetch).not.toHaveBeenCalled();
  });

  it('keeps Retry while it runs next to a forbidden query', async () => {
    const { rerender } = render(<LoadError queries={[failed(forbidden), failed(serverError)]} />);
    await userEvent.tab();
    rerender(<LoadError queries={[failed(forbidden), retrying()]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/server could not load/);
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus();

    rerender(<LoadError queries={[failed(forbidden), loaded()]} />);
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have access to this data.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('names its section on the alert and on the button', () => {
    render(<LoadError queries={[failed(serverError)]} title="Weight trend" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Weight trend');
    expect(screen.getByRole('button', { name: 'Retry: Weight trend' })).toBeInTheDocument();
  });

  it('keeps the text and the focused button while the retry runs, then focuses the heading', async () => {
    const section = (query: ReturnType<typeof loaded>) => (
      <section>
        <h2>Water</h2>
        <LoadError queries={[query]} />
      </section>
    );
    const { rerender } = render(section(failed(connectionError)));
    await userEvent.tab();

    const running = retrying();
    rerender(section(running));
    const button = screen.getByRole('button', { name: 'Retry' });
    expect(screen.getByRole('alert')).toHaveTextContent(/Check your connection/);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(running.refetch).not.toHaveBeenCalled();

    rerender(section(loaded()));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Water' })).toHaveFocus();
    });
  });

  it('keeps the focus on the page when a retry ends in missing access', async () => {
    const section = (query: ReturnType<typeof loaded>) => (
      <section>
        <h2>Water</h2>
        <LoadError queries={[query]} />
      </section>
    );
    const { rerender } = render(section(failed(serverError)));
    await userEvent.tab();
    rerender(section(failed(forbidden)));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Water' })).toHaveFocus();
    });
  });

  it('keeps the text of combined queries, which stay failed without an error while loading', () => {
    const { rerender } = render(<LoadError queries={[failed(connectionError)]} />);
    rerender(<LoadError queries={[{ ...retrying(), isError: true, error: undefined }]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Check your connection/);
  });

  it('lets a dialog closed from Retry give the focus back to its opener', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <h1>Page</h1>
          <button
            onClick={() => {
              setOpen(true);
            }}
          >
            Open
          </button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent aria-describedby={undefined}>
              <DialogTitle>Log meal</DialogTitle>
              <LoadError queries={[failed(serverError)]} />
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    screen.getByRole('button', { name: 'Retry' }).focus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
    });
  });

  it('leaves the focus alone when it was elsewhere', async () => {
    const page = (query: ReturnType<typeof loaded>) => (
      <section>
        <h2>Water</h2>
        <input aria-label="Search" />
        <LoadError queries={[query]} />
      </section>
    );
    const { rerender } = render(page(failed(serverError)));
    await userEvent.click(screen.getByRole('textbox'));
    rerender(page(loaded()));
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('shows nothing while no query has failed', () => {
    render(<LoadError queries={[loaded()]} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
