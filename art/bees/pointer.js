// The little bee that shows where an agent acts on the person's screen, as an SVG drawing in
// the agent's colours. It looks up and to the left, as a pointer does, and the white point at
// its head is the exact place.

export const TIP = 24 / 128; // where the point is, as a part of the picture, from the left and from the top
const DARK = '#14181b';

export function beeSvg({ fur, markings, eyes }) {
  const oval = (u, v, long, wide, look) => `<ellipse cx="${u}" cy="${v}" rx="${long}" ry="${wide}" ${look}/>`;
  const stripe = (u, half) => `<path d="M${u} ${-half}Q${u + 6} 0 ${u} ${half}"/>`;
  const wing = (side) => oval(66, side * 34, 13, 24, `fill="#dff5ef" fill-opacity=".82" stroke="${DARK}" stroke-width="2.5"`);
  const point = 'M0 0L17-5V5Z';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><g transform="translate(24 24) rotate(45)" stroke-linejoin="round" stroke-linecap="round">
<g fill="none" stroke="#fff" stroke-width="9">${oval(33, 0, 14, 15, '')}${oval(56, 0, 17, 18, '')}${oval(87, 0, 27, 20, '')}<path d="${point}"/></g>
${wing(-1)}${wing(1)}
${oval(87, 0, 27, 20, `fill="${fur}" stroke="${DARK}" stroke-width="2.5"`)}
${oval(56, 0, 17, 18, `fill="${markings}" stroke="${DARK}" stroke-width="2.5"`)}
<g fill="none" stroke="${markings}" stroke-width="6">${stripe(74, 15)}${stripe(87, 17)}${stripe(100, 13)}</g>
${oval(33, 0, 14, 15, `fill="${DARK}" stroke="${fur}" stroke-width="3"`)}
<path d="${point}" fill="#fff" stroke="${DARK}" stroke-width="3"/>
${oval(28, -7, 4.5, 4, `fill="${eyes}"`)}${oval(28, 7, 4.5, 4, `fill="${eyes}"`)}
</g></svg>`;
}
