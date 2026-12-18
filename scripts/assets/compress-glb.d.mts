// Types for compress-glb.mjs (scripts/build-web.ts imports it).
export declare const COMPRESS_VERSION: number;
export declare const RAW_READERS: RegExp[];
/** Compress one glb (lossless meshopt geometry, WebP textures); returns the input when nothing is gained. */
export declare function compressGlb(input: Uint8Array, rel?: string): Promise<{ bytes: Uint8Array; note: string }>;
