import type { EliteReduxEdition } from './elite-redux-edition';
import type { PlatinumEdition } from './platinum-edition';

/** Version of a game the site has several of */
export type GameEdition = EliteReduxEdition | PlatinumEdition;
