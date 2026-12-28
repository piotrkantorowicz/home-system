/// <reference types="node" />

import { File as NativeFile } from 'node:buffer';

import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createContext, lazy, StrictMode, use, useContext } from 'react';
import { createBrowserRouter, Link, Outlet, RouterProvider } from 'react-router-dom';

import { queryKeys } from '../../api/queryKeys';
import { dietPlannerModule } from '../../index';

import RecipeCreate from './RecipeCreate';
import RecipeEdit from './RecipeEdit';

import type { RecipeDto } from '../../api/hooks/useRecipes';

import { SuspenseWrapper } from '@/app/SuspenseWrapper';
import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';

interface Session {
  sub: string;
  expired?: boolean;
}

const AuthTestContext = createContext<Session>({ sub: 'user-1' });
const renewal = vi.hoisted(() => vi.fn());
vi.mock('react-oidc-context', () => ({
  useAuth: () => {
    const { sub, expired = false } = useContext(AuthTestContext);
    // An expired session still has its user.
    return { isAuthenticated: !expired, user: { profile: { sub } } };
  },
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: renewal,
  redirectToLogin: vi.fn(),
}));

const API = 'http://localhost:5050/api/v1';
const IMAGE_URL = `${API}/recipes/r1/image`;
const image = {
  version: 'v1',
  width: 100,
  height: 100,
  size: 123,
  thumbnailWidth: 50,
  thumbnailHeight: 50,
  thumbnailSize: 50,
  contentType: 'image/jpeg',
};
let recipe: RecipeDto;
const calls: string[] = [];
const upload = vi.fn();
const revokeUrl = vi.fn();
let client: QueryClient;

beforeEach(async () => {
  localStorage.clear();
  initI18n([dietPlannerModule]);
  await i18n.changeLanguage('en');
  calls.length = 0;
  vi.clearAllMocks();
  renewal.mockResolvedValue(null);
  recipe = {
    id: 'r1',
    name: 'Oats',
    description: null,
    instructions: null,
    servings: 1,
    prepTimeMinutes: null,
    createdByUserId: 'user-1',
    createdAt: '2026-10-11T00:00:00Z',
    updatedAt: null,
    visibility: 'Private',
    isOwner: true,
    canEdit: true,
    ingredients: [{ id: 'i1', productId: 'p1', productName: 'Egg', amount: 1, unit: 'piece' }],
    image,
  };
  // Match fetch's native multipart implementation; jsdom File lacks streaming methods.
  const nativeForm = await new Request('http://localhost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: '',
  }).formData();
  vi.stubGlobal('FormData', nativeForm.constructor);
  vi.stubGlobal('File', NativeFile);
  let counter = 0;
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: () => `blob:photo-${String(++counter)}`,
      revokeObjectURL: revokeUrl,
    }),
  );
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.use(
    http.get(`${API}/products`, () =>
      HttpResponse.json({ items: [{ id: 'p1', name: 'Egg', defaultUnit: 'piece' }] }),
    ),
    http.get(`${API}/recipes/r1`, () => HttpResponse.json(recipe)),
    http.post(`${API}/recipes`, () => {
      calls.push('create');
      recipe = { ...recipe, image: null };
      return HttpResponse.json('r1', { status: 201 });
    }),
    http.put(`${API}/recipes/r1`, () => {
      calls.push('update');
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(
      IMAGE_URL,
      () =>
        new HttpResponse(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } }),
    ),
    http.put(IMAGE_URL, async ({ request }) => {
      calls.push('upload');
      const file = (await request.formData()).get('file');
      upload(
        request.headers.get('Authorization'),
        file instanceof File ? [file.name, file.type, await file.text()] : file,
      );
      recipe = { ...recipe, image: { ...image, version: 'v2' } };
      return HttpResponse.json(recipe.image);
    }),
    http.delete(IMAGE_URL, () => {
      calls.push('remove');
      recipe = { ...recipe, image: null };
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

afterEach(() => {
  router.dispose();
  client.clear();
  vi.unstubAllGlobals();
});

function gate() {
  const { promise, resolve } = Promise.withResolvers<null>();
  return {
    promise,
    release: () => {
      resolve(null);
    },
  };
}

let router: ReturnType<typeof createBrowserRouter>;
let slowPage: ReturnType<typeof gate>;
let detailPage: ReturnType<typeof gate>;

function SlowPage() {
  use(slowPage.promise);
  return <p>Slow page</p>;
}

/** Like the app: a browser router, a layout with links, and a Suspense boundary per route. */
function renderAt(path: string, { slowDetail = false } = {}) {
  slowPage = gate();
  detailPage = gate();
  if (!slowDetail) detailPage.release();
  const DetailPage = lazy(async () => {
    await detailPage.promise;
    return { default: () => <p>Recipe detail page</p> };
  });
  window.history.replaceState(null, '', path);
  router = createBrowserRouter([
    {
      element: (
        <>
          <Link to="/other">Other page</Link>
          <Link to="/slow">Slow page link</Link>
          <Outlet />
        </>
      ),
      children: [
        ['/diet-planner/recipes/new', <RecipeCreate />] as const,
        ['/diet-planner/recipes/:id/edit', <RecipeEdit />] as const,
        ['/diet-planner/recipes/:id', <DetailPage />] as const,
        ['/other', <p>Another page</p>] as const,
        ['/slow', <SlowPage />] as const,
      ].map(([route, page]) => ({
        path: route,
        element: <SuspenseWrapper>{page}</SuspenseWrapper>,
      })),
    },
  ]);
  const content = (session: Session, role: string) => (
    <StrictMode>
      <AuthTestContext value={session}>
        <QueryClientProvider client={client}>
          <HouseholdWrapper myRole={role}>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </HouseholdWrapper>
        </QueryClientProvider>
      </AuthTestContext>
    </StrictMode>
  );
  const view = render(content({ sub: 'user-1' }, 'Owner'));
  return {
    ...view,
    router,
    changeSession: (session: Session, role = 'Owner') => {
      view.rerender(content(session, role));
    },
  };
}

/** Makes the photo upload wait; `release` lets it answer. */
function holdUpload(status = 200) {
  const { promise, release } = gate();
  server.use(
    http.put(IMAGE_URL, async () => {
      calls.push('upload');
      await promise;
      return HttpResponse.json({ ...image, version: 'late' }, { status });
    }),
  );
  return release;
}

async function uploadStarted() {
  await waitFor(() => {
    expect(calls).toContain('upload');
  });
}

async function uploadEnded() {
  await waitFor(() => {
    expect(client.isMutating()).toBe(0);
  });
}

const renderEdit = () => renderAt('/diet-planner/recipes/r1/edit');
const png = (name = 'photo.png') => new File(['new image'], name, { type: 'image/png' });

async function choosePhoto(label: string) {
  await userEvent.upload(await screen.findByLabelText(label), png());
  return screen.findByRole('img', { name: 'Selected photo preview' });
}

async function fillNewRecipe() {
  await userEvent.type(screen.getByLabelText('Recipe Name *'), 'Oats');
  await userEvent.click(screen.getByRole('combobox', { name: 'Product *' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Egg' }));
  const amount = screen.getByPlaceholderText('100');
  await userEvent.clear(amount);
  await userEvent.type(amount, '1');
}

const saveNew = () => userEvent.click(screen.getByRole('button', { name: 'Create Recipe' }));
const saveEdit = () => userEvent.click(screen.getByRole('button', { name: 'Update Recipe' }));

describe('with photo storage switched off', () => {
  it.each(['new', 'r1/edit'])('offers no upload on recipes/%s and says why', async (path) => {
    server.use(
      http.get(`${API}/recipes/image-settings`, () => HttpResponse.json({ enabled: false })),
    );
    renderAt(`/diet-planner/recipes/${path}`);

    expect(await screen.findByText(/photo storage is switched off/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^(Add|Replace) photo$/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});

describe('creating a recipe', () => {
  it('uploads the chosen photo to the new recipe after saving it', async () => {
    renderAt('/diet-planner/recipes/new');
    await fillNewRecipe();
    const preview = await choosePhoto('Add photo');
    expect(preview).toHaveAttribute('src', 'blob:photo-1');
    expect(calls).toEqual([]);

    await saveNew();

    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['create', 'upload']);
    expect(upload).toHaveBeenCalledExactlyOnceWith('Bearer token', [
      'photo.png',
      'image/png',
      'new image',
    ]);
    expect(revokeUrl).toHaveBeenCalledWith('blob:photo-1');
  });

  it('keeps the recipe when the upload fails and never creates a second one', async () => {
    server.use(http.put(IMAGE_URL, () => HttpResponse.json({}, { status: 500 }), { once: true }));
    const { router } = renderAt('/diet-planner/recipes/new');
    await fillNewRecipe();
    await choosePhoto('Add photo');
    await saveNew();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/diet-planner/recipes/r1/edit');
    });
    await screen.findByRole('button', { name: 'Update Recipe' });
    const group = screen.getByRole('group', { name: 'Recipe photo' });
    expect(await within(group).findByRole('alert')).toHaveTextContent(
      'The recipe was saved, but without the photo. To add it, choose the photo again. The upload failed.',
    );

    await choosePhoto('Add photo');
    expect(within(group).queryByRole('alert')).not.toBeInTheDocument();
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['create', 'update', 'upload']);
  });

  it('leaves the screen after a failed upload while the edit page is still loading', async () => {
    const { promise, release } = gate();
    server.use(
      http.put(IMAGE_URL, () => HttpResponse.json({}, { status: 500 })),
      http.get(`${API}/recipes/r1`, async () => {
        await promise;
        return HttpResponse.json(recipe);
      }),
    );
    const { router } = renderAt('/diet-planner/recipes/new');
    await fillNewRecipe();
    await choosePhoto('Add photo');
    await saveNew();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/diet-planner/recipes/r1/edit');
    });

    // Nothing is left to press that could create a second recipe.
    expect(screen.queryByRole('button', { name: /Create|Saving|Update/ })).not.toBeInTheDocument();

    release();
    expect(await screen.findByRole('button', { name: 'Update Recipe' })).toBeEnabled();
    expect(calls).toEqual(['create']);
  });

  it.each([
    ['worked', 200, 'Recipe created successfully'],
    ['failed', 500, /without the photo/],
  ])('does not pull the user back when an upload that %s ends', async (_, status, message) => {
    const release = holdUpload(status);
    renderAt('/diet-planner/recipes/new');
    await fillNewRecipe();
    await choosePhoto('Add photo');
    await saveNew();
    await uploadStarted();
    await userEvent.click(screen.getByRole('link', { name: 'Other page' }));
    await screen.findByText('Another page');
    release();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/other');
    expect(screen.getByText('Another page')).toBeInTheDocument();
  });

  it('is empty and usable after Back from a detail page that never finished loading', async () => {
    renderAt('/diet-planner/recipes/new', { slowDetail: true });
    await fillNewRecipe();
    await saveNew();
    await waitFor(() => {
      expect(window.location.pathname).toBe('/diet-planner/recipes/r1');
    });
    window.history.back();
    expect(await screen.findByRole('button', { name: 'Create Recipe' })).toBeEnabled();
    expect(screen.getByLabelText('Recipe Name *')).toHaveValue('');
    expect(calls).toEqual(['create']);
  });

  it.each([200, 500])(
    'is empty and usable after leaving for a slow page, an upload that ends with %i, and Back',
    async (status) => {
      const release = holdUpload(status);
      renderAt('/diet-planner/recipes/new');
      await fillNewRecipe();
      await choosePhoto('Add photo');
      await saveNew();
      await uploadStarted();
      await userEvent.click(screen.getByRole('link', { name: 'Slow page link' }));
      release();
      await screen.findByText(status === 200 ? 'Recipe created successfully' : /without the photo/);
      window.history.back();
      await waitFor(() => {
        expect(window.location.pathname).toBe('/diet-planner/recipes/new');
      });
      expect(await screen.findByRole('button', { name: 'Create Recipe' })).toBeEnabled();
      expect(screen.getByLabelText('Recipe Name *')).toHaveValue('');
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      // The next recipe opens after its save, like the first one would have.
      await fillNewRecipe();
      await saveNew();
      expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
      expect(calls.filter((call) => call === 'create')).toHaveLength(2);
    },
  );

  it('drops the chosen photo when another user signs in', async () => {
    const view = renderAt('/diet-planner/recipes/new');
    await choosePhoto('Add photo');
    view.changeSession({ sub: 'user-2' });
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(revokeUrl).toHaveBeenCalledWith('blob:photo-1');
  });

  it('takes back a chosen photo without a request', async () => {
    renderAt('/diet-planner/recipes/new');
    await fillNewRecipe();
    await choosePhoto('Add photo');
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(revokeUrl).toHaveBeenCalledWith('blob:photo-1');
    expect(screen.getByLabelText('Add photo')).toHaveFocus();
    await saveNew();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['create']);
  });
});

describe('editing a recipe', () => {
  it('replaces the photo only when the form is saved', async () => {
    renderEdit();
    expect(await screen.findByRole('img', { name: 'Photo of Oats' })).toBeInTheDocument();
    await choosePhoto('Replace photo');
    expect(screen.queryByRole('img', { name: 'Photo of Oats' })).not.toBeInTheDocument();
    expect(calls).toEqual([]);
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['update', 'upload']);
    expect(client.getQueryData<RecipeDto>(queryKeys.recipes.detail('r1'))?.image?.version).toBe(
      'v2',
    );
  });

  it('goes back to the saved photo on request', async () => {
    renderEdit();
    await choosePhoto('Replace photo');
    await userEvent.click(screen.getByRole('button', { name: 'Keep current photo' }));
    expect(await screen.findByRole('img', { name: 'Photo of Oats' })).toBeInTheDocument();
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['update']);
  });

  it('removes the photo after a confirmation and a save', async () => {
    renderEdit();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }),
    );
    expect(screen.queryByText(/will be removed/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(screen.getByText('The photo will be removed when you save the recipe.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Keep current photo' })).toHaveFocus();
    expect(screen.getByLabelText('Add photo')).toBeInTheDocument();
    expect(calls).toEqual([]);

    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['update', 'remove']);
  });

  it('leaves the photo alone when the recipe itself is refused', async () => {
    server.use(http.put(`${API}/recipes/r1`, () => HttpResponse.json({}, { status: 500 })));
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    expect(await screen.findByText(/Failed to update recipe/i)).toBeInTheDocument();
    expect(calls).toEqual([]);
    expect(screen.getByRole('img', { name: 'Selected photo preview' })).toBeInTheDocument();
  });

  it.each([
    [400, 'Photo could not be accepted.'],
    [413, 'Photo could not be accepted.'],
    [415, 'Photo could not be accepted.'],
    [422, 'Photo could not be accepted.'],
    [403, 'Photo access changed.'],
    [404, 'Photo access changed.'],
    [409, 'The photo was changed in the meantime.'],
    [500, 'The upload failed.'],
    [503, 'The upload failed.'],
  ])(
    'explains a photo refused with %i and keeps the choice for a retry',
    async (status, reason) => {
      server.use(http.put(IMAGE_URL, () => HttpResponse.json({}, { status }), { once: true }));
      renderEdit();
      await choosePhoto('Replace photo');
      await saveEdit();
      const group = screen.getByRole('group', { name: 'Recipe photo' });
      expect(await within(group).findByRole('alert')).toHaveTextContent(
        `The recipe was saved, but the photo was not changed. ${reason}`,
      );
      expect(screen.getByRole('img', { name: 'Selected photo preview' })).toBeInTheDocument();
      await saveEdit();
      expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
      expect(calls).toEqual(['update', 'update', 'upload']);
    },
  );

  it('shows the photo error in the current language and drops it when saving again', async () => {
    server.use(http.put(IMAGE_URL, () => HttpResponse.json({}, { status: 500 }), { once: true }));
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    const group = screen.getByRole('group', { name: 'Recipe photo' });
    expect(await within(group).findByRole('alert')).toHaveTextContent('The upload failed.');

    await act(() => i18n.changeLanguage('pl'));
    expect(within(group).getByRole('alert')).toHaveTextContent('Przesyłanie nie powiodło się.');
    await act(() => i18n.changeLanguage('en'));

    const release = holdUpload();
    await saveEdit();
    await uploadStarted();
    expect(within(group).queryByRole('alert')).not.toBeInTheDocument();
    release();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
  });

  it('announces the chosen photo', async () => {
    renderEdit();
    await choosePhoto('Replace photo');
    const group = screen.getByRole('group', { name: 'Recipe photo' });
    expect(within(group).getByRole('status')).toHaveTextContent('Selected photo: photo.png.');
  });

  it('does not repeat a removal when the photo turns out to be gone already', async () => {
    server.use(
      http.delete(IMAGE_URL, () => {
        recipe = { ...recipe, image: null };
        return new HttpResponse(null, { status: 404 });
      }),
    );
    renderEdit();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    await saveEdit();
    await waitFor(() => {
      expect(screen.queryByText(/will be removed/)).not.toBeInTheDocument();
    });
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
  });

  it('is closed for changes until the photo is saved', async () => {
    const release = holdUpload();
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    await uploadStarted();
    const name = screen.getByLabelText('Recipe Name *');
    expect(name).toBeDisabled();
    expect(screen.getByLabelText('Description')).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Product *' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByLabelText('Replace photo')).toBeDisabled();
    await userEvent.type(name, ' with milk');
    expect(name).toHaveValue('Oats');
    release();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
  });

  it('opens for changes again after a failed save', async () => {
    const release = holdUpload(500);
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    await uploadStarted();
    // Browsers drop the focus of a disabled button; jsdom does not.
    (document.activeElement as HTMLElement).blur();
    release();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Update Recipe' })).toHaveFocus();
    });
    await userEvent.type(screen.getByLabelText('Recipe Name *'), ' with milk');
    expect(screen.getByLabelText('Recipe Name *')).toHaveValue('Oats with milk');
  });

  it.each([
    ['another page', 'Other page', '/other'],
    ['a page that is still loading', 'Slow page link', '/slow'],
  ])('does not pull the user back from %s when the upload ends', async (_, link, path) => {
    const release = holdUpload();
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    await uploadStarted();
    await userEvent.click(screen.getByRole('link', { name: link }));
    expect(window.location.pathname).toBe(path);
    release();
    expect(await screen.findByText('Recipe updated successfully')).toBeInTheDocument();
    slowPage.release();
    await screen.findByText(path === '/slow' ? 'Slow page' : 'Another page');
    expect(window.location.pathname).toBe(path);
  });

  it('finishes without waiting for the recipe to load again', async () => {
    renderEdit();
    await choosePhoto('Replace photo');
    const { promise, release } = gate();
    const refetched = vi.fn();
    server.use(
      http.get(`${API}/recipes/r1`, async () => {
        refetched();
        await promise;
        return HttpResponse.json(recipe);
      }),
    );
    await saveEdit();
    try {
      expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
      expect(refetched).toHaveBeenCalled();
    } finally {
      release();
    }
  });

  it('can be used again after Back from a detail page that never finished loading', async () => {
    renderAt('/diet-planner/recipes/r1/edit', { slowDetail: true });
    await choosePhoto('Replace photo');
    await saveEdit();
    await waitFor(() => {
      expect(window.location.pathname).toBe('/diet-planner/recipes/r1');
    });
    expect(screen.queryByRole('button', { name: /Saving|Update/ })).not.toBeInTheDocument();
    window.history.back();
    expect(await screen.findByRole('button', { name: 'Update Recipe' })).toBeEnabled();
  });

  it('can be used again after leaving for a slow page, the end of the upload, and Back', async () => {
    const release = holdUpload();
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    await uploadStarted();
    await userEvent.click(screen.getByRole('link', { name: 'Slow page link' }));
    release();
    await screen.findByText('Recipe updated successfully');
    window.history.back();
    await waitFor(() => {
      expect(window.location.pathname).toBe('/diet-planner/recipes/r1/edit');
    });
    expect(await screen.findByRole('button', { name: 'Update Recipe' })).toBeEnabled();
    // The photo is saved: saving again must not send it again.
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['update', 'upload', 'update']);
  });

  it("starts with the other recipe's values when the address changes to it", async () => {
    server.use(
      http.get(`${API}/recipes/r2`, () =>
        HttpResponse.json({ ...recipe, id: 'r2', name: 'Soup', image: null }),
      ),
    );
    const { router } = renderEdit();
    await choosePhoto('Replace photo');
    await act(() => router.navigate('/diet-planner/recipes/r2/edit'));
    expect(await screen.findByDisplayValue('Soup')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Oats')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('drops the chosen photo when another user signs in', async () => {
    const view = renderEdit();
    await choosePhoto('Replace photo');
    view.changeSession({ sub: 'user-2' });
    expect(screen.queryByRole('img', { name: 'Selected photo preview' })).not.toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Photo of Oats' })).toBeInTheDocument();
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(calls).toEqual(['update']);
  });

  it.each<[string, Session, string]>([
    ['an expired session is renewed', { sub: 'user-1', expired: true }, 'Owner'],
    ['the household role changes', { sub: 'user-1' }, 'Adult'],
  ])('keeps the typed text and the chosen photo when %s', async (_, session, role) => {
    const view = renderEdit();
    await choosePhoto('Replace photo');
    await userEvent.type(screen.getByLabelText('Recipe Name *'), ' with milk');
    view.changeSession(session, role);
    view.changeSession({ sub: 'user-1' }, role);
    expect(screen.getByLabelText('Recipe Name *')).toHaveValue('Oats with milk');
    expect(screen.getByRole('img', { name: 'Selected photo preview' })).toBeInTheDocument();
  });

  it('refuses an unsupported, empty or oversized file and keeps the photo', async () => {
    renderEdit();
    await screen.findByRole('img', { name: 'Photo of Oats' });
    for (const file of [
      new File(['svg'], 'photo.svg', { type: 'image/svg+xml' }),
      new File([], 'empty.png', { type: 'image/png' }),
      new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' }),
    ]) {
      await userEvent.upload(screen.getByLabelText('Replace photo'), file, { applyAccept: false });
      expect(screen.getByRole('alert')).toHaveTextContent('Photo could not be accepted');
      expect(screen.getByLabelText('Replace photo')).toHaveAccessibleDescription(
        /Photo could not be accepted/,
      );
      expect(screen.getByRole('img', { name: 'Photo of Oats' })).toBeInTheDocument();
      // A valid choice clears the message before the next file.
      await choosePhoto('Replace photo');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Keep current photo' }));
      await screen.findByRole('img', { name: 'Photo of Oats' });
    }
  });

  it('offers no photo controls to someone who may not edit the recipe', async () => {
    recipe.canEdit = false;
    renderEdit();
    await screen.findByLabelText('Recipe Name *');
    expect(screen.queryByRole('group', { name: 'Recipe photo' })).not.toBeInTheDocument();
  });

  it('reaches the file input with the keyboard', async () => {
    renderEdit();
    const input = await screen.findByLabelText('Replace photo');
    // The last link before the form.
    within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
      .getAllByRole('link')
      .at(-1)
      ?.focus();
    await userEvent.tab();
    expect(input).toHaveFocus();
  });

  it('sends the same bytes again after the token was renewed', async () => {
    renewal.mockResolvedValue('renewed-token');
    const attempts = vi.fn();
    server.use(
      http.put(IMAGE_URL, async ({ request }) => {
        const file = (await request.formData()).get('file');
        attempts(
          request.headers.get('Authorization'),
          file instanceof File ? await file.text() : null,
        );
        if (attempts.mock.calls.length === 1) return HttpResponse.json({}, { status: 401 });
        return HttpResponse.json({ ...image, version: 'v2' });
      }),
    );
    renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    expect(await screen.findByText('Recipe detail page')).toBeInTheDocument();
    expect(attempts.mock.calls).toEqual([
      ['Bearer token', 'new image'],
      ['Bearer renewed-token', 'new image'],
    ]);
  });

  it.each([
    ['the identity changes', 'identity'],
    ['the page is left', 'leave'],
  ])('writes no late upload into the recipe cache after %s', async (_, how) => {
    const release = holdUpload();
    const view = renderEdit();
    await choosePhoto('Replace photo');
    await saveEdit();
    await uploadStarted();
    if (how === 'identity') view.changeSession({ sub: 'user-2' });
    else view.unmount();
    const written: (string | undefined)[] = [];
    const stop = client.getQueryCache().subscribe(() => {
      written.push(client.getQueryData<RecipeDto>(queryKeys.recipes.detail('r1'))?.image?.version);
    });
    release();
    await uploadEnded();
    stop();
    expect(written).not.toContain('late');
    if (how === 'leave') {
      expect(client.getQueryState(queryKeys.recipes.detail('r1'))?.isInvalidated).toBe(true);
    }
  });

  it('has Polish texts', async () => {
    await i18n.changeLanguage('pl');
    renderEdit();
    expect(await screen.findByLabelText('Zmień zdjęcie')).toBeInTheDocument();
    expect(screen.getByText(/Maksymalnie 10 MiB i 25 megapikseli/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Usuń' }));
    expect(screen.getByRole('dialog', { name: 'Usunąć zdjęcie?' })).toBeInTheDocument();
  });
});
