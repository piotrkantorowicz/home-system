import { cn } from '@shared/lib/utils';
import { useId, useState } from 'react';

import { Input } from './Input';

export interface ComboboxOption {
  id: string;
  name: string;
  /** Decorative picture before the name. */
  media?: React.ReactNode;
  /** Short text at the end of the row. */
  detail?: string | undefined;
}

export interface ComboboxProps {
  id: string;
  /** Names the list; the input is named by its own `<Label htmlFor={id}>` or `aria-label`. */
  listLabel: string;
  /** The text in the input. */
  value: string;
  onValueChange: (value: string) => void;
  options: readonly ComboboxOption[];
  selectedId: string;
  onSelect: (option: ComboboxOption) => void;
  /** Shown in place of the options: loading, failed or nothing found. */
  message?: string | undefined;
  placeholder?: string | undefined;
  'aria-label'?: string | undefined;
}

/**
 * Text input with a list of suggestions. The caller does the search.
 * The list is not portalled: inside a modal dialog, anything outside of it cannot be clicked.
 */
export function Combobox({
  id,
  listLabel,
  value,
  onValueChange,
  options,
  selectedId,
  onSelect,
  message,
  placeholder,
  'aria-label': ariaLabel,
}: ComboboxProps) {
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  // By id, not by index: new results must not move the highlight onto another option.
  const [activeId, setActiveId] = useState<string | null>(null);

  const activeIndex = message ? -1 : options.findIndex((o) => o.id === activeId);
  const active = options[activeIndex];
  const optionId = (option: ComboboxOption) => `${listId}-${option.id}`;

  const openList = (e: React.SyntheticEvent<HTMLInputElement>) => {
    // Typing then replaces a picked name instead of adding to it.
    if (selectedId) e.currentTarget.select();
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setActiveId(null);
  };

  const select = (option: ComboboxOption) => {
    onSelect(option);
    close();
  };

  const moveTo = (index: number) => {
    const next = options[index];
    if (!next || message) return;
    setActiveId(next.id);
    document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setIsOpen(true);
        moveTo((activeIndex + 1) % options.length);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setIsOpen(true);
        moveTo(activeIndex <= 0 ? options.length - 1 : activeIndex - 1);
        break;
      case 'Enter':
        if (isOpen && active) {
          e.preventDefault();
          select(active);
        }
        break;
      case 'Escape':
        close();
        break;
    }
  };

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen && active ? optionId(active) : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          setActiveId(null);
          setIsOpen(true);
        }}
        onFocus={openList}
        onClick={openList}
        onBlur={close}
        onKeyDown={handleKeyDown}
      />
      {isOpen && (
        <div
          role="presentation"
          className="border-border bg-popover text-popover-foreground absolute z-10 mt-1 w-full overflow-hidden rounded-md border shadow-lg"
          // Keeps the focus in the input: a click on an option or the scrollbar must not close the list by blur.
          onMouseDown={(e) => {
            e.preventDefault();
          }}
        >
          {message ? (
            <p role="status" className="text-muted-foreground px-3 py-2 text-sm">
              {message}
            </p>
          ) : null}
          <ul id={listId} role="listbox" aria-label={listLabel} className="max-h-60 overflow-auto">
            {message
              ? null
              : options.map((option) => (
                  <li key={option.id} role="presentation">
                    <button
                      type="button"
                      role="option"
                      id={optionId(option)}
                      tabIndex={-1}
                      aria-selected={option.id === selectedId}
                      data-highlighted={option.id === activeId || undefined}
                      className={cn(
                        'hover:bg-accent/50 flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors',
                        option.id === selectedId && 'font-semibold',
                        option.id === activeId && 'bg-accent text-accent-foreground',
                      )}
                      onClick={() => {
                        select(option);
                      }}
                    >
                      {option.media}
                      <span className="min-w-0 flex-1 break-words">{option.name}</span>
                      {/* Keeps the two texts apart in the option's accessible name. */}{' '}
                      {option.detail ? (
                        <span className="tnum shrink-0 font-normal">{option.detail}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
          </ul>
        </div>
      )}
    </div>
  );
}
