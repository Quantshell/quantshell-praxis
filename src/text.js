// Text from agents and commands is untrusted. These helpers make it safe to show.

const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\-_])/g;
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** Remove terminal escape codes, control characters and characters that reorder text. */
export function plain(value) {
  return String(value ?? '').replace(/\r\n/g, '\n').replace(ESCAPES, '').replace(CONTROLS, '');
}

export function oneLine(value, max = 160) {
  const text = plain(value).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Keep the start and the end of a long output, where the useful parts are. */
export function clip(value, max = 30_000) {
  const text = plain(value);
  if (text.length <= max) return text;
  const half = Math.floor(max / 2);
  return `${text.slice(0, half)}\n… ${text.length - 2 * half} characters left out …\n${text.slice(-half)}`;
}

export function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}
