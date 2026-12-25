import { cn } from '@shared/lib/utils';
import { Utensils } from 'lucide-react';

export interface RecipeImageProps {
  /** Without it the box shows the placeholder: loading, failed or no photo. */
  src?: string | undefined;
  /** Empty for a decorative picture next to the recipe's name. */
  alt?: string;
  onError?: () => void;
  /** Size, ratio and corners of the box. */
  className?: string | undefined;
  ref?: React.Ref<HTMLSpanElement>;
}

export function RecipeImage({ src, alt = '', onError, className, ref }: RecipeImageProps) {
  return (
    // A span, because the box also stands inside buttons.
    <span
      ref={ref}
      data-testid="recipe-image"
      className={cn('bg-tint relative block shrink-0 overflow-hidden', className)}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          aria-hidden={alt === '' ? true : undefined}
          decoding="async"
          className="absolute inset-0 size-full object-cover"
          onError={onError}
        />
      ) : (
        <Utensils
          aria-hidden
          strokeWidth={1.5}
          className="text-muted-foreground absolute inset-0 m-auto size-2/5 max-h-10 max-w-10"
        />
      )}
    </span>
  );
}
