import { describe, it, expect } from 'vitest';

import { cn, formatNumber, formatSigned, getInitials } from './utils';

const NNBSP = '\u202f';

describe('formatNumber', () => {
  it('separates thousands with a space that never wraps', () => {
    expect(formatNumber(2150)).toBe(`2${NNBSP}150`);
    expect(formatNumber(1240000)).toBe(`1${NNBSP}240${NNBSP}000`);
    expect(formatNumber(42)).toBe('42');
  });

  it('rounds and uses a real minus sign', () => {
    expect(formatNumber(-1234.6)).toBe(`−1${NNBSP}235`);
  });
});

describe('formatSigned', () => {
  it('prefixes + / − and returns 0 unsigned', () => {
    expect(formatSigned(200)).toBe('+200');
    expect(formatSigned(-130)).toBe('−130');
    expect(formatSigned(0)).toBe('0');
  });
});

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
