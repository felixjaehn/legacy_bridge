export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export const stdIo: Io = { out: (l) => console.log(l), err: (l) => console.error(l) };

export type Command = (args: string[], io: Io) => Promise<number> | number;

export const commands: Record<string, { summary: string; run: Command }> = {};

export function register(name: string, summary: string, run: Command): void {
  commands[name] = { summary, run };
}
