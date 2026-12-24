// Fitting words into spaces. No name is ever cut off: it wraps and shrinks until all of it is there.

/** Breaks a text into lines of at most `width`. A word that is too long by itself goes on in the next line. */
function wrap(text, width, measure) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines.at(-1), longer = last ? `${last} ${word}` : word;
    if (measure(longer) <= width) { lines[lines.length - 1] = longer; continue; }
    if (last) lines.push('');
    for (const c of word) { if (lines.at(-1) && measure(lines.at(-1) + c) > width) lines.push(''); lines[lines.length - 1] += c; }
  }
  return lines;
}
/** The biggest size, and the lines, at which a whole text fits a space. Nothing is ever left out. `measure` gives a width at size 1. */
export function fit(text, { width, height, size, least = 6, whole = 9 }, measure) {
  for (let s = size; ; s = Math.max(least, s - 0.25)) {
    const lines = wrap(text, width / s, measure), unbroken = text.split(' ').every((w) => measure(w) <= width / s);
    if (lines.length * s <= height && (unbroken || s <= whole) || s === least) return { size: s, lines }; // a word is only split when it would get too small to read
  }
}
/** "Office Manager" for "Dylan's Office Manager" in Dylan's wing, where the sign already says whose it is. */
export const inWing = (name, owner) => {
  const start = `${owner}'s `;
  return name.toLowerCase().startsWith(start.toLowerCase()) && name.length > start.length ? name.slice(start.length) : name;
};
