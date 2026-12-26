// The size of a swarm review. The angles themselves come from modules: modules/built-in/review-angles has the usual ones.

export const FIRST_ANGLES = 8; // chosen at the start
export const CROWD = 30; // more than this is a megaswarm: teams, a trial first, and a list in place of cards
export const MOST_AGENTS = 500;
export const MOST_CHECKS = 30; // important findings that get a second look
export const TOKENS_EACH = 60_000; // for the limit that the page suggests
export const CHECKED = { holds: 'It holds', 'does not hold': 'It does not hold', 'cannot tell': 'It cannot tell' }; // the answers of a second look
