/** Ties an input to its error text, which has the id `<field id>-error`. */
export const errorProps = (id: string, error: unknown) =>
  error ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {};
