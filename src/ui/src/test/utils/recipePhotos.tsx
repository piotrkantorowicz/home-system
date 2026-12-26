import { http, HttpResponse } from 'msw';

import { server } from '../mocks/server';

import { HouseholdWrapper } from './householdWrapper';
import { createWrapper } from './queryWrapper';

import type { ReactNode } from 'react';

export const recipeImage = {
  version: 'v1',
  width: 100,
  height: 50,
  size: 123,
  thumbnailWidth: 100,
  thumbnailHeight: 50,
  thumbnailSize: 50,
  contentType: 'image/jpeg',
};

/** What a recipe thumbnail needs around it. The test file stubs `react-oidc-context` itself. */
export function createPhotoWrapper() {
  const Queries = createWrapper();
  return function PhotoWrapper({ children }: { children: ReactNode }) {
    return (
      <Queries>
        <HouseholdWrapper>{children}</HouseholdWrapper>
      </Queries>
    );
  };
}

/** Serves every recipe's thumbnail and returns the list of recipe ids asked for. */
export function serveRecipePhotos() {
  const requested: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  server.use(
    http.get<{ id: string }>(
      'http://localhost:5050/api/v1/recipes/:id/image/thumbnail',
      ({ params }) => {
        requested.push(params.id);
        return new HttpResponse(new Uint8Array([1, 2]), {
          headers: { 'Content-Type': 'image/jpeg' },
        });
      },
    ),
  );
  return requested;
}
