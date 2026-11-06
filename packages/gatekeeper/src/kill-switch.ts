import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface KillSwitchState {
  writesKilled: boolean;
  tools: string[];
}

/** File-backed kill switch, re-read on every call so `necro exorcise` acts without a restart. */
export class KillSwitch {
  constructor(readonly file: string) {}

  state(): KillSwitchState {
    if (!existsSync(this.file)) return { writesKilled: false, tools: [] };
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<KillSwitchState>;
      return { writesKilled: s.writesKilled === true, tools: Array.isArray(s.tools) ? s.tools.map(String) : [] };
    } catch {
      // An unreadable kill switch must not open anything: treat it as "all writes killed".
      return { writesKilled: true, tools: [] };
    }
  }

  isToolKilled(tool: string): boolean {
    return this.state().tools.includes(tool);
  }

  exorcise(tool: string): void {
    const s = this.state();
    if (!s.tools.includes(tool)) s.tools.push(tool);
    this.save(s);
  }

  release(tool: string): void {
    const s = this.state();
    this.save({ ...s, tools: s.tools.filter((t) => t !== tool) });
  }

  setWritesKilled(on: boolean): void {
    this.save({ ...this.state(), writesKilled: on });
  }

  private save(s: KillSwitchState): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(s, null, 2));
    renameSync(tmp, this.file);
  }
}
