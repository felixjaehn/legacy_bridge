import { join, resolve } from 'node:path';

/** Local state root (`NECRO_HOME`, default `./.necro`). Never committed. */
export function necroHome(): string {
  return resolve(process.env.NECRO_HOME ?? join(process.cwd(), '.necro'));
}

export const paths = {
  book: () => join(necroHome(), 'book-of-the-dead'),
  anchorKey: () => join(necroHome(), 'keys', 'anchor.ed25519.pem'),
  vaultKeys: () => join(necroHome(), 'keys', 'vault'),
  approvals: () => join(necroHome(), 'approvals'),
  killSwitch: () => join(necroHome(), 'kill-switch.json'),
};
