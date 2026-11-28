// Development serves the checkout's public directory at the site root. Built
// scripts live in assets/, next to the portable city-assets/ directory.
export const CITY_ASSET_ROOT = import.meta.env?.DEV ? '/' :
  (typeof document === 'undefined' ? '/city-assets/' : new URL(/* @vite-ignore */ '../city-assets/', import.meta.url).href);
