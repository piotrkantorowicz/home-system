// Chrome, Firefox and Safari, then Vite's own error for a stylesheet of a lazy page.
const LAZY_PAGE_FAILED =
  /dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

/** True when a page's own files could not be fetched. The text of such an error holds their address. */
export function isPageDownloadError(error: unknown) {
  return error instanceof Error && LAZY_PAGE_FAILED.test(error.message);
}
