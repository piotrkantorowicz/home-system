import { recipeImageSettingsOptions } from '@modules/diet-planner/api/hooks/useRecipeImage';
import { useObjectUrl } from '@modules/diet-planner/hooks/useObjectUrl';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { RecipeImage } from './RecipeImage';
import { RecipePhoto } from './RecipePhoto';

import type { RecipeDto } from '../../api/hooks/useRecipes';
import type { ChangeEvent } from 'react';

const PHOTO_BOX = 'aspect-4/3 w-full max-w-sm rounded-lg';
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;

/** What saving the form does to the photo: a new file, `null` to remove it, `undefined` to keep it. */
export type RecipePhotoChange = File | null | undefined;

export interface RecipePhotoFieldProps {
  /** The saved recipe; left out while creating one. */
  recipe?: RecipeDto;
  value: RecipePhotoChange;
  onChange: (value: RecipePhotoChange) => void;
  /** Translation keys, shown one after the other; an error on screen follows the language. */
  error: readonly string[] | null;
  onError: (keys: readonly string[] | null) => void;
}

/** Collects a photo change. Nothing is sent before the form is saved. */
export function RecipePhotoField({
  recipe,
  value,
  onChange,
  error,
  onError,
}: RecipePhotoFieldProps) {
  const { t } = useTranslation('diet-planner');
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // Only a clear "off" takes the controls away; while the answer is unknown they stay.
  const storageOff = useQuery(recipeImageSettingsOptions()).data?.enabled === false;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const previewUrl = useObjectUrl(value);
  const saved = recipe?.image ? recipe : undefined;
  const removing = value === null && !!saved;
  const hasPhoto = !!value || (!!saved && !removing);
  const changed = !!value || removing;

  const change = (next: RecipePhotoChange) => {
    onError(null);
    onChange(next);
  };
  const handleSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Without this, choosing the same file again after an undo fires no event.
    event.target.value = '';
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type) || file.size > MAX_BYTES || file.size === 0) {
      onError(['recipe_photo.invalid_file']);
      return;
    }
    change(file);
  };
  const handleUndo = () => {
    change(undefined);
    // The button that was clicked may be gone now.
    input.current?.focus();
  };

  if (storageOff) {
    return (
      <div role="group" aria-label={t('recipe_photo.title')} className="flex flex-col gap-3">
        <RecipeImage className={PHOTO_BOX} />
        <p className="text-muted-foreground text-sm">{t('recipe_photo.storage_off')}</p>
      </div>
    );
  }

  return (
    <div role="group" aria-label={t('recipe_photo.title')} className="flex flex-col gap-3">
      {saved && !changed ? (
        <RecipePhoto recipe={saved} className={PHOTO_BOX} />
      ) : (
        <RecipeImage src={previewUrl} alt={t('recipe_photo.preview')} className={PHOTO_BOX} />
      )}
      <div className="relative flex flex-wrap gap-2">
        <input
          ref={input}
          id={id}
          type="file"
          accept={ACCEPTED_TYPES.join(',')}
          className="peer sr-only"
          onChange={handleSelect}
          aria-describedby={`${id}-limits${error ? ` ${id}-error` : ''}`}
          aria-invalid={!!error}
        />
        <Button
          asChild
          variant="outline"
          className="peer-focus-visible:ring-ring cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-disabled:pointer-events-none peer-disabled:opacity-50"
        >
          <label htmlFor={id}>{t(hasPhoto ? 'recipe_photo.replace' : 'recipe_photo.add')}</label>
        </Button>
        {saved && changed ? (
          <Button type="button" variant="outline" onClick={handleUndo}>
            {t('recipe_photo.keep')}
          </Button>
        ) : hasPhoto ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (saved) setConfirmOpen(true);
              else handleUndo();
            }}
          >
            {t('recipe_photo.remove')}
          </Button>
        ) : null}
      </div>
      <p id={`${id}-limits`} className="text-muted-foreground text-sm">
        {t('recipe_photo.limits')}
      </p>
      <p role="status" className="text-sm wrap-anywhere empty:sr-only">
        {value
          ? t('recipe_photo.selected', { name: value.name })
          : removing
            ? t('recipe_photo.remove_pending')
            : null}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
          {error.map((key) => t(key)).join(' ')}
        </p>
      ) : null}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('recipe_photo.remove_dialog.title')}</DialogTitle>
            <DialogDescription>{t('recipe_photo.remove_dialog.description')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirmOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                change(null);
                setConfirmOpen(false);
              }}
            >
              {t('recipe_photo.remove_dialog.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
