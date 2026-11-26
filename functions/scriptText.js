// Finds words selected from the formatted script inside the saved text, which still
// has its formatting marks and line breaks.
const MARKS = /[*_#`]/;

const flatten = (text) => {
  let flat = '';
  const at = [];
  for (let i = 0; i < text.length; i++) {
    if (MARKS.test(text[i])) continue;
    // "- " and "1. " at the start of a line are not part of what the reader selects.
    if (i === 0 || text[i - 1] === '\n') {
      const bullet = /^[ \t]*(?:-|\d+\.)[ \t]+/.exec(text.slice(i, i + 12));
      if (bullet) { i += bullet[0].length - 1; continue; }
    }
    const space = /\s/.test(text[i]);
    if (space && (!flat || flat.endsWith(' '))) continue;
    flat += space ? ' ' : text[i];
    at.push(i);
  }
  return { flat, at };
};

// Returns how often the words appear, and where the first match sits in the saved text.
const locate = (script, quote) => {
  const { flat, at } = flatten(script);
  const wanted = flatten(quote).flat.trim();
  const first = wanted ? flat.indexOf(wanted) : -1;
  if (first < 0) return { count: 0 };
  const count = flat.indexOf(wanted, first + 1) < 0 ? 1 : 2;
  return { count, start: at[first], end: at[first + wanted.length - 1] + 1 };
};

module.exports = { locate };
