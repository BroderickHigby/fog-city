// The browser smoke tests only need the public loopback address, the test clock and the mail that was sent.
export function startBoard(): Promise<{
  base: string;
  advance(ms: number): void;
  mailer: { sent: { to: string; subject: string; text: string }[] };
  close(): Promise<void>;
}>;
