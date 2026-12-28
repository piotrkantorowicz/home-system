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
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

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

  it('returns focus to where it went after the click, not to the button clicked before', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Other</button>
        <Unmounted />
      </>,
      { wrapper: StrictMode },
    );
    await user.click(screen.getByRole('button', { name: 'Other' }));
    const opener = screen.getByRole('button', { name: 'Add person' });
    await user.tab();
    expect(opener).toHaveFocus();
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(opener).toHaveFocus();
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
