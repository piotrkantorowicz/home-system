import { RecipeImageError } from '../api/hooks/useRecipeImage';

/** Translation key that says why a photo upload (`file`) or removal (`null`) failed. */
export function recipePhotoErrorKey(error: unknown, file: File | null) {
  const status = error instanceof RecipeImageError ? error.status : 0;
  if ([401, 403, 404].includes(status)) return 'recipe_photo.access_error';
  if (file && [400, 413, 415, 422].includes(status)) return 'recipe_photo.invalid_file';
  if (status === 409) return 'recipe_photo.conflict';
  return file ? 'recipe_photo.upload_error' : 'recipe_photo.remove_error';
}
