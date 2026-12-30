import { useEffect } from 'react';

import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';

/**
 * For a form with `keepErrors`: when new server data arrives, checks the fields with an error again.
 * Otherwise an untouched field would keep its error after the server filled in a valid value.
 * Call it after `useForm`, so that the form has taken the new values first.
 */
export function useRecheckErrors<TInput extends FieldValues, TOutput>(
  data: unknown,
  {
    getValues,
    getFieldState,
    trigger,
  }: Pick<UseFormReturn<TInput, unknown, TOutput>, 'getValues' | 'getFieldState' | 'trigger'>,
) {
  useEffect(() => {
    const failed = (Object.keys(getValues()) as FieldPath<TInput>[]).filter(
      (name) => getFieldState(name).invalid,
    );
    if (failed.length > 0) void trigger(failed);
  }, [data, getValues, getFieldState, trigger]);
}
