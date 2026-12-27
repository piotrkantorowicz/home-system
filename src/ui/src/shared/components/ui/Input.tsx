import { cn } from '@shared/lib/utils';

import { useDescribedBy } from './fieldMessage';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- REASON: Keep InputProps as a named public component type while inheriting native input props.
export interface InputProps extends React.ComponentProps<'input'> {}

export function Input({ ref, className, type, ...props }: InputProps) {
  const describedBy = useDescribedBy(props.id, props['aria-describedby']);

  return (
    <input
      type={type}
      className={cn(
        'border-input bg-secondary placeholder:text-muted-foreground/70 aria-[invalid=true]:border-destructive h-42px text-meta focus-visible:ring-ring flex w-full rounded-md border px-3 [color-scheme:light] transition-colors duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 dark:[color-scheme:dark]',
        className,
      )}
      ref={ref}
      {...props}
      aria-describedby={describedBy}
    />
  );
}
