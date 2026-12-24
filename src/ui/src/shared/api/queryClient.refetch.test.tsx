import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { queryClient } from './queryClient';

let status = 200;

function Page() {
  const { isError } = useQuery({
    queryKey: ['page'],
    queryFn: () =>
      status === 200
        ? Promise.resolve('data')
        : Promise.reject(Object.assign(new Error('failed'), { status })),
    retry: false,
  });
  return isError ? <p>load error</p> : <input aria-label="note" />;
}

async function typeThenRefetch(next: number) {
  status = 200;
  render(
    <QueryClientProvider client={queryClient}>
      <Page />
    </QueryClientProvider>,
  );
  await userEvent.type(screen.getByLabelText('note'), 'typed');
  status = next;
  await act(() => queryClient.refetchQueries());
  // Observers are told on a timer: without this the assertion runs before the re-render.
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
}

describe('a failed background refetch', () => {
  afterEach(() => {
    queryClient.clear();
  });

  it('keeps the open form and what was typed', async () => {
    await typeThenRefetch(500);

    expect(screen.getByLabelText('note')).toHaveValue('typed');
  });

  it.each([403, 404])('removes the content on %i', async (code) => {
    await typeThenRefetch(code);

    expect(await screen.findByText('load error')).toBeInTheDocument();
    expect(screen.queryByLabelText('note')).not.toBeInTheDocument();
  });
});
