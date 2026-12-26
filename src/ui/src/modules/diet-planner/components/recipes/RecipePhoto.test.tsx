import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { http, HttpResponse } from 'msw';
import { createContext, useContext } from 'react';
import { I18nextProvider } from 'react-i18next';

import { recipeOptions } from '../../api/hooks/useRecipes';
import { queryKeys } from '../../api/queryKeys';
import en from '../../locales/en.json';

import { RecipePhoto } from './RecipePhoto';

import type { RecipeDto } from '../../api/hooks/useRecipes';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';

const auth = { isAuthenticated: true, user: { profile: { sub: 'user-1' } } };
const AuthTestContext = createContext(auth);
vi.mock('react-oidc-context', () => ({ useAuth: () => useContext(AuthTestContext) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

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
const read = vi.fn();
const createUrl = vi.fn();
const revokeUrl = vi.fn();
let client: QueryClient;
let language: ReturnType<typeof createInstance>;

beforeEach(async () => {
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
    ingredients: [],
    image,
  };
  auth.isAuthenticated = true;
  auth.user.profile.sub = 'user-1';
  vi.clearAllMocks();
  let counter = 0;
  createUrl.mockImplementation(() => `blob:photo-${String(++counter)}`);
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }),
  );
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  language = createInstance();
  await language.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: {
      en: { 'diet-planner': en },
    },
  });
  server.use(
    http.get('http://localhost:5050/api/v1/recipes/r1', () => HttpResponse.json(recipe)),
    http.get('http://localhost:5050/api/v1/recipes/r1/image', ({ request }) => {
      read(request.headers.get('Authorization'), request.url);
      return new HttpResponse(new Uint8Array([1, 2, 3]), {
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }),
  );
  client.setQueryData(queryKeys.recipes.detail('r1'), recipe);
});

afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

function PhotoPage() {
  const { data } = useQuery(recipeOptions('r1'));
  return data ? <RecipePhoto recipe={data} /> : <p>Recipe unavailable</p>;
}

function renderPhoto(role = 'Owner', loading = false) {
  const content = (myRole: string, isLoading: boolean) => (
    <AuthTestContext
      value={{
        isAuthenticated: auth.isAuthenticated,
        user: { profile: { sub: auth.user.profile.sub } },
      }}
    >
      <I18nextProvider i18n={language}>
        <QueryClientProvider client={client}>
          <HouseholdWrapper myRole={myRole} isLoading={isLoading}>
            <PhotoPage />
          </HouseholdWrapper>
        </QueryClientProvider>
      </I18nextProvider>
    </AuthTestContext>
  );
  const view = render(content(role, loading));
  return {
    ...view,
    refresh: (myRole = role, isLoading = false) => {
      view.rerender(content(myRole, isLoading));
    },
  };
}

it('reads through bearer-authenticated requests and releases its object URL on unmount', async () => {
  const view = renderPhoto();
  const photo = await screen.findByRole('img', { name: 'Photo of Oats' });
  expect(photo).toHaveAttribute('src', 'blob:photo-1');
  expect(read).toHaveBeenCalledExactlyOnceWith(
    'Bearer token',
    'http://localhost:5050/api/v1/recipes/r1/image',
  );
  view.unmount();
  expect(revokeUrl).toHaveBeenCalledWith('blob:photo-1');
  await waitFor(() => {
    expect(client.getQueriesData({ queryKey: ['recipe-images'] })).toHaveLength(0);
  });
});

it('announces loading over the placeholder and never calls a loading photo unavailable', async () => {
  const texts: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const { target, oldValue, addedNodes } of records) {
      texts.push(oldValue ?? '', target.textContent ?? '');
      addedNodes.forEach((node) => texts.push(node.textContent ?? ''));
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    characterDataOldValue: true,
  });
  renderPhoto();
  expect(await screen.findByRole('status')).toHaveTextContent('Loading photo…');
  expect(screen.getByTestId('recipe-image').querySelector('svg')).toBeInTheDocument();
  await screen.findByRole('img', { name: 'Photo of Oats' });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  observer.disconnect();
  expect(texts.join()).not.toContain('Photo unavailable');
});

it('shows only the placeholder when there is no photo', () => {
  recipe.image = null;
  client.setQueryData(queryKeys.recipes.detail('r1'), recipe);
  renderPhoto();
  expect(screen.queryByRole('region', { name: 'Recipe photo' })).not.toBeInTheDocument();
  expect(screen.getByTestId('recipe-image').querySelector('svg')).toBeInTheDocument();
  expect(read).not.toHaveBeenCalled();
});

it('clears the displayed image on read denial after access changes', async () => {
  renderPhoto();
  await screen.findByRole('img', { name: 'Photo of Oats' });
  server.use(
    http.get(
      'http://localhost:5050/api/v1/recipes/r1/image',
      () => new HttpResponse(null, { status: 403 }),
    ),
  );
  await client.invalidateQueries({ queryKey: ['recipe-images'] });
  await waitFor(() => {
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
  expect(revokeUrl).toHaveBeenCalledWith('blob:photo-1');
});

it('falls back when image rendering fails without retrying requests', async () => {
  renderPhoto();
  fireEvent.error(await screen.findByRole('img', { name: 'Photo of Oats' }));
  expect(
    screen.getByText('Photo unavailable. Recipe content remains available.'),
  ).toBeInTheDocument();
  expect(read).toHaveBeenCalledOnce();
});

it.each([true, false])('only displays the photo when canEdit is %s', async (canEdit) => {
  recipe.canEdit = canEdit;
  renderPhoto();
  await screen.findByRole('img', { name: 'Photo of Oats' });
  expect(screen.queryByLabelText(/photo$/i, { selector: 'input' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('drops cached bytes when the identity changes, then clears everything on logout', async () => {
  const view = renderPhoto();
  await screen.findByRole('img', { name: 'Photo of Oats' });
  server.use(
    http.get(
      'http://localhost:5050/api/v1/recipes/r1/image',
      () => new HttpResponse(null, { status: 404 }),
    ),
  );
  auth.user.profile.sub = 'user-2';
  view.refresh();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  await screen.findByText('Photo unavailable. Recipe content remains available.');
  expect(revokeUrl).toHaveBeenCalledWith('blob:photo-1');
  auth.isAuthenticated = false;
  view.refresh();
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});

it('reloads the photo after the household role changes', async () => {
  const view = renderPhoto();
  await screen.findByRole('img', { name: 'Photo of Oats' });
  view.refresh('Adult');
  await screen.findByRole('img', { name: 'Photo of Oats' });
  expect(read).toHaveBeenCalledTimes(2);
});

it('waits for the household before it reads the photo', async () => {
  const view = renderPhoto('Owner', true);
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
  expect(read).not.toHaveBeenCalled();
  view.refresh();
  expect(await screen.findByRole('img', { name: 'Photo of Oats' })).toBeInTheDocument();
});
