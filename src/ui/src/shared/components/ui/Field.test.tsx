import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';

import { Field } from './Field';
import { Input } from './Input';
import { Select } from './Select';
import { Textarea } from './Textarea';

describe('Field', () => {
  it('keeps a nested input ref attached to the labeled control', () => {
    const ref = createRef<HTMLInputElement>();

    render(
      <Field id="email" label="Email address">
        <Input ref={ref} id="email" type="email" />
      </Field>,
    );

    const input = screen.getByLabelText('Email address');
    expect(input).toHaveAttribute('type', 'email');
    expect(ref.current).toBe(input);
  });

  it('describes the control by its hint, and by the announced error instead when there is one', () => {
    const form = (error?: string) => (
      <Field id="limit" label="Limit" hint="Per month" error={error}>
        <Input id="limit" />
        <Input aria-label="Other" />
      </Field>
    );
    const { rerender } = render(form());
    expect(screen.getByLabelText('Limit')).toHaveAccessibleDescription('Per month');
    const hint = screen.getByText('Per month');

    rerender(form('Enter an amount'));
    expect(screen.getByLabelText('Limit')).toHaveAccessibleDescription('Enter an amount');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount');
    // A new element: a changed role on the old one may not be announced.
    expect(screen.getByRole('alert')).not.toBe(hint);
    expect(screen.getByLabelText('Other')).not.toHaveAccessibleDescription();
  });

  it.each([
    ['select', <Select key="s" id="x" />],
    ['textarea', <Textarea key="t" id="x" />],
  ])('describes a %s as well', (_name, control) => {
    render(
      <Field id="x" label="X" error="Wrong">
        {control}
      </Field>,
    );
    expect(screen.getByLabelText('X')).toHaveAccessibleDescription('Wrong');
  });

  it('leaves a description of its own alone', () => {
    render(
      <Field id="x" label="X" error="Wrong">
        <Input id="x" aria-describedby="own" />
        <p id="own">My own</p>
      </Field>,
    );
    expect(screen.getByLabelText('X')).toHaveAccessibleDescription('My own');
  });
});
