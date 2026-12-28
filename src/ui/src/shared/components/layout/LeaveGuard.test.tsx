import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  Sheet,
  SheetContent,
  SheetTitle,
} from '@shared/components/ui';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { initI18n } from '@shared/lib/i18n';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import {
  createBrowserRouter,
  Link,
  Outlet,
  RouterProvider,
  useSearchParams,
} from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';

import { LeaveGuard } from './LeaveGuard';

function DialogForm() {
  const [text, setText] = useState('');
  useUnsavedInput(text !== '');
  return (
    <input
      aria-label="In dialog"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
    />
  );
}

function FormPage() {
  const [text, setText] = useState('');
  const [open, setOpen] = useState<'dialog' | 'sheet' | null>(null);
  useUnsavedInput(text !== '');
  const handleOpenChange = (next: boolean) => {
    if (!next) setOpen(null);
  };
  return (
    <>
      <h1>Form page</h1>
      <input
        aria-label="On page"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <button
        onClick={() => {
          setOpen('dialog');
        }}
      >
        Open dialog
      </button>
      <button
        onClick={() => {
          setOpen('sheet');
        }}
      >
        Open sheet
      </button>
      <Dialog open={open === 'dialog'} onOpenChange={handleOpenChange}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>A dialog</DialogTitle>
          <DialogForm />
          <DialogClose>Cancel</DialogClose>
        </DialogContent>
      </Dialog>
      <Sheet open={open === 'sheet'} onOpenChange={handleOpenChange}>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>A sheet</SheetTitle>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** A dialog that the address opens, so closing it is a navigation. With `?stuck` its page refuses to close it. */
function AddressPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  useUnsavedInput(text !== '');
  return (
    <>
      <input
        aria-label="On page"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <Dialog
        open={params.has('add')}
        onOpenChange={(next) => {
          if (!next && !params.has('stuck')) setParams({}, { replace: true });
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>A dialog</DialogTitle>
          <DialogForm />
          <DialogClose>Cancel</DialogClose>
        </DialogContent>
      </Dialog>
    </>
  );
}

let router: ReturnType<typeof createBrowserRouter>;

function renderApp() {
  router = createBrowserRouter([
    {
      element: (
        <>
          <LeaveGuard />
          <Link to="/other">Other</Link>
          <Outlet />
        </>
      ),
      children: [
        { path: '/start', element: <h1>Start page</h1> },
        { path: '/form', element: <FormPage /> },
        { path: '/address', element: <AddressPage /> },
        { path: '/other', element: <h1>Other page</h1> },
      ],
    },
  ]);
  render(<RouterProvider router={router} />);
}

/** Resolves once the browser has gone back and, where the router undoes that, has returned. */
async function goBack({ undone = false } = {}) {
  await act(async () => {
    for (let left = undone ? 2 : 1; left > 0; left -= 1) {
      const moved = new Promise((resolve) => {
        window.addEventListener('popstate', resolve, { once: true });
      });
      if (left === (undone ? 2 : 1)) window.history.back();
      await moved;
    }
  });
}

/** Whether the browser would ask before a reload. */
function isWarned() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  initI18n([]);
  // A new tab: this entry counts as the first one of the router.
  window.history.pushState(null, '', '/start');
});

describe('Back with something open', () => {
  it.each(['dialog', 'sheet'])('closes the %s and stays on the page', async (kind) => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.click(screen.getByRole('button', { name: `Open ${kind}` }));
    await goBack({ undone: true });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Form page' })).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.pathname).toBe('/form');
    });

    await goBack();
    expect(await screen.findByRole('heading', { name: 'Start page' })).toBeInTheDocument();
  });

  it('stays in the app on the first page of the tab', async () => {
    window.history.replaceState(null, '', '/form');
    renderApp();
    expect(window.history.state).toMatchObject({ idx: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    await waitFor(() => {
      expect(window.history.state).toMatchObject({ idx: 1 });
    });
    await goBack({ undone: true });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/form');
  });

  it('asks first when the dialog holds unsaved input, and Back again means keep editing', async () => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    await userEvent.type(screen.getByLabelText('In dialog'), 'x');
    await goBack({ undone: true });
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await goBack({ undone: true });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('In dialog')).toHaveValue('x');
  });
});

describe('Closing a dialog', () => {
  it.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['the X', () => userEvent.click(screen.getByRole('button', { name: 'Close' }))],
  ])('with %s asks only when something was typed', async (_, close) => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    await close();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    await userEvent.type(screen.getByLabelText('In dialog'), 'x');
    await close();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('In dialog')).toHaveValue('x');
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);

    await close();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Leaving a page', () => {
  it('does not ask when nothing was typed', async () => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.click(screen.getByRole('link', { name: 'Other' }));
    expect(await screen.findByRole('heading', { name: 'Other page' })).toBeInTheDocument();
  });

  it('asks before a link discards what was typed', async () => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.type(screen.getByLabelText('On page'), 'x');
    await userEvent.click(screen.getByRole('link', { name: 'Other' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('On page')).toHaveValue('x');

    await userEvent.click(screen.getByRole('link', { name: 'Other' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByRole('heading', { name: 'Other page' })).toBeInTheDocument();
  });

  it('asks before Back discards what was typed', async () => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.type(screen.getByLabelText('On page'), 'x');
    await goBack({ undone: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByRole('heading', { name: 'Start page' })).toBeInTheDocument();
  });

  it('lets the browser warn before a reload only while something is unsaved', async () => {
    renderApp();
    await act(() => router.navigate('/form'));
    expect(isWarned()).toBe(false);
    await userEvent.type(screen.getByLabelText('On page'), 'x');
    expect(isWarned()).toBe(true);
    await userEvent.clear(screen.getByLabelText('On page'));
    expect(isWarned()).toBe(false);
  });

  it('still warns about the page after a changed dialog over it was discarded', async () => {
    renderApp();
    await act(() => router.navigate('/form'));
    await userEvent.type(screen.getByLabelText('On page'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    await userEvent.type(screen.getByLabelText('In dialog'), 'y');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(isWarned()).toBe(true);
  });
});

describe('Closing a dialog that the address opened', () => {
  async function typeAndDiscard(address: string) {
    renderApp();
    await act(() => router.navigate(address));
    await userEvent.type(screen.getByLabelText('In dialog'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  }

  it('still asks on leaving when the page did not close it after Discard', async () => {
    await typeAndDiscard('/address?add&stuck');
    expect(screen.getByLabelText('In dialog')).toHaveValue('x');
    expect(isWarned()).toBe(true);
    await act(() => router.navigate('/other'));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/address');
  });

  it('still asks about input on the page under it', async () => {
    renderApp();
    await act(() => router.navigate('/address'));
    await userEvent.type(screen.getByLabelText('On page'), 'y');
    await act(() => router.navigate('/address?add'));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await userEvent.type(screen.getByLabelText('In dialog'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    // The dialog's input was agreed to; the page's was not, and this navigation is asked about.
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });
});
