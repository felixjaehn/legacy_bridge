import { statePaths } from '@legacy-bridge/runtime';

export { bridgeHome } from '@legacy-bridge/runtime';

/** Lazily resolved so tests can change BRIDGE_HOME between runs. */
export const paths = {
  book: () => statePaths().book,
  anchorKey: () => statePaths().anchorKey,
  approvals: () => statePaths().approvals,
  killSwitch: () => statePaths().killSwitch,
};
