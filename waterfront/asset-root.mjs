// Vite serves the city's public directory at '/', and the standalone build
// mounts the same directory alongside its own bundled assets.
export const CITY_ASSET_ROOT = import.meta.env?.DEV ? '/' : '/city-assets/';
