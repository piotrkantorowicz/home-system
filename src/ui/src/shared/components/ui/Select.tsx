import { cn } from '@shared/lib/utils';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- REASON: Keep SelectProps as a named public component type while inheriting native select props.
export interface SelectProps extends React.ComponentProps<'select'> {}

/** Native select, full width unless `className` says otherwise. The arrow comes from `index.css`. */
export function Select({ ref, className, children, ...props }: SelectProps) {
  return (
    <select
      className={cn(
        'border-input bg-secondary aria-[invalid=true]:border-destructive h-42px text-meta focus-visible:ring-ring flex w-full appearance-none rounded-md border px-3 [color-scheme:light] transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 dark:[color-scheme:dark]',
        className,
      )}
      ref={ref}
      {...props}
    >
      {children}
    </select>
  );
}
