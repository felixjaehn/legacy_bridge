import { statePaths } from '@necro/runtime';

export { necroHome } from '@necro/runtime';

/** Lazily resolved so tests can change NECRO_HOME between runs. */
export const paths = {
  book: () => statePaths().book,
  anchorKey: () => statePaths().anchorKey,
  approvals: () => statePaths().approvals,
  killSwitch: () => statePaths().killSwitch,
};
