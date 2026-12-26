// The workers' names and coats, for the page and for the bee on the person's screen.
// In the log they are worker-1, worker-2 and so on.

import { LOOKS } from './animals.js';

const coat = (fur, markings, ears, eyes, pattern) => ({ fur, markings, ears, eyes, pattern });
export const CREW = [
  ['Pixel', coat('#aeb9c4', '#eef4f7', '#5d6b78', '#7fe0ff', 'Tabby')], ['Juniper', coat('#35a37f', '#e2f6ec', '#1f6e55', '#c3f27a', 'Tabby')],
  ['Sable', coat('#55485f', '#b3a4c0', '#7a6588', '#ff9be0', 'Tabby')], ['Biscuit', LOOKS.Biscuit], ['Lagoon', LOOKS.Lagoon], ['Sakura', LOOKS.Sakura],
  ['Domino', LOOKS.Domino], ['Ember', LOOKS.Ember],
];
export const crew = (name) => CREW[(Number(name.split('-')[1]) - 1) % CREW.length];
