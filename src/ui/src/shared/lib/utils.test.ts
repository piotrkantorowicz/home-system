import { describe, it, expect } from 'vitest';

import { cn, getInitials } from './utils';

describe('getInitials', () => {
  it('takes first + last word initials', () => {
    expect(getInitials('Kamil Malinowski')).toBe('KM');
  });

  it('falls back for a single word or empty input', () => {
    expect(getInitials('ada')).toBe('AD');
    expect(getInitials('   ')).toBe('?');
  });
});

describe('cn', () => {
  it('keeps a semantic text size next to a text colour', () => {
    expect(cn('text-label', 'text-muted-foreground')).toBe('text-label text-muted-foreground');
    expect(cn('text-body', 'text-section')).toBe('text-section');
  });
});
