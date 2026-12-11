/**
 * First tab stop of every page: jumps past the navigation to `#content` (the
 * page's `<main id="content" tabIndex={-1}>`). Hidden until focused.
 */
export function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only z-50 rounded-full bg-foreground text-sm font-medium text-background focus:not-sr-only focus:fixed focus:px-4 focus:py-3 focus:top-3 focus:left-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      Skip to content
    </a>
  );
}
