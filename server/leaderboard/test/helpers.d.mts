// The browser smoke test only needs the public loopback address and test clock.
export function startBoard(): Promise<{
  base: string;
  advance(ms: number): void;
  close(): Promise<void>;
}>;
