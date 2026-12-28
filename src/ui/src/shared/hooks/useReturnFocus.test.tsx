import {
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetTitle,
} from '@shared/components/ui';
import { initI18n } from '@shared/lib/i18n';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type * as React from 'react';

import { clickAsSafari } from '@/test/utils/clickAsSafari';

// The close buttons are named by translation.
beforeAll(() => {
  initI18n([]);
});

// The add-person dialog: opened by state and unmounted as a whole on close.
function Unmounted() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Add person
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Add member</DialogTitle>
            {/* REASON: a field focused on mount is the case Radix reports late. */}
            {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
            <input aria-label="Name" autoFocus />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

// The search palette: stays mounted, opened from a button or from a menu item.
function FromMenu() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Modules</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onSelect={() => {
              setOpen(true);
            }}
          >
            Search
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Palette</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

// The assistant: a non-modal panel next to a usable page.
function NonModal({ onClosed }: { onClosed?: (event: Event) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Assistant
      </button>
      <input aria-label="On the page" />
      <Sheet open={open} onOpenChange={setOpen} modal={false}>
        <SheetContent
          aria-describedby={undefined}
          {...(onClosed ? { onCloseAutoFocus: onClosed } : {})}
          onInteractOutside={(e) => {
            e.preventDefault();
          }}
        >
          <SheetTitle>Panel</SheetTitle>
        </SheetContent>
      </Sheet>
    </>
  );
}

// The session-lost dialog: no click or key on the page opens it.
function OpensItself({ open }: { open: boolean }) {
  const [closed, setClosed] = useState(false);
  return (
    <>
      <button type="button">Other</button>
      <p>Some text</p>
      <input aria-label="On the page" />
      <Dialog
        open={open && !closed}
        onOpenChange={() => {
          setClosed(true);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Notice</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

describe('useReturnFocus', () => {
  it('returns focus to the button after a dialog that unmounts closes', async () => {
    const user = userEvent.setup();
    render(<Unmounted />, { wrapper: StrictMode });
    const opener = screen.getByRole('button', { name: 'Add person' });
    await user.click(opener);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it('returns focus to the clicked button when the click focused its ancestor', async () => {
    render(<Unmounted />, { wrapper: StrictMode });
    const opener = screen.getByRole('button', { name: 'Add person' });
    clickAsSafari(opener);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  describe('when an earlier click did not open the dialog', () => {
    async function openAndClose(rerender: (ui: React.ReactNode) => void) {
      rerender(<OpensItself open />);
      await screen.findByRole('dialog', { name: 'Notice' });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    }

    it('leaves the clicked button alone after a key press', async () => {
      const { container, rerender } = render(<OpensItself open={false} />);
      clickAsSafari(screen.getByRole('button', { name: 'Other' }));
      await userEvent.keyboard('{Control}');

      await openAndClose(rerender);

      await waitFor(() => {
        expect(container).toHaveFocus();
      });
    });

    it('leaves the clicked button alone after a click elsewhere', async () => {
      const { container, rerender } = render(<OpensItself open={false} />);
      clickAsSafari(screen.getByRole('button', { name: 'Other' }));
      fireEvent.click(screen.getByText('Some text'));

      await openAndClose(rerender);

      await waitFor(() => {
        expect(container).toHaveFocus();
      });
    });

    it('returns focus to the field that got it after the click', async () => {
      const { rerender } = render(<OpensItself open={false} />);
      await userEvent.click(screen.getByRole('button', { name: 'Other' }));
      const field = screen.getByRole('textbox', { name: 'On the page' });
      act(() => {
        field.focus();
      });

      await openAndClose(rerender);

      await waitFor(() => {
        expect(field).toHaveFocus();
      });
    });
  });

  it('returns focus to the menu trigger when a menu item opened the dialog', async () => {
    const user = userEvent.setup();
    render(<FromMenu />, { wrapper: StrictMode });
    const trigger = screen.getByRole('button', { name: 'Modules' });
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog', { name: 'Palette' });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it('returns focus to the opener of a non-modal panel', async () => {
    const user = userEvent.setup();
    render(<NonModal />, { wrapper: StrictMode });
    const opener = screen.getByRole('button', { name: 'Assistant' });
    await user.click(opener);
    await screen.findByRole('dialog', { name: 'Panel' });

    await user.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it('leaves focus on the page when the user is working there', async () => {
    const user = userEvent.setup();
    const onClosed = vi.fn();
    render(<NonModal onClosed={onClosed} />);
    await user.click(screen.getByRole('button', { name: 'Assistant' }));
    await screen.findByRole('dialog', { name: 'Panel' });
    const field = screen.getByRole('textbox', { name: 'On the page' });
    await user.click(field);

    await user.keyboard('{Escape}');

    // Called by the same handler that decides where focus goes.
    await waitFor(() => {
      expect(onClosed).toHaveBeenCalled();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field).toHaveFocus();
  });
});
