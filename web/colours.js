// The colours of theme.css, for the parts that are drawn and not styled.
let kept = null;
let from = null;

/** colours()('wall') is the colour --wall of the look that the page has now. */
export function colours() {
  const { look } = document.documentElement.dataset;
  if (from !== look) {
    const style = getComputedStyle(document.documentElement);
    const known = new Map();
    kept = (name) => { if (!known.has(name)) known.set(name, style.getPropertyValue(`--${name}`).trim()); return known.get(name); };
    from = look;
  }
  return kept;
}
