// tools/lens-css.js
// Scopes the glasses lens CSS for the stage mirror: every selector goes under one scope class and every
// keyframes name gets a prefix, so the mirror's rules cannot collide with the stage's own.

/** Splits CSS into top-level blocks ({ head, body }); the lens CSS has no nesting beyond @keyframes. */
export function topLevelBlocks(css) {
  const blocks = [];
  let depth = 0;
  let start = 0;
  let headEnd = -1;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (ch === '{') {
      if (depth === 0) headEnd = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth < 0) throw new Error(`unbalanced "}" at ${i}`);
      if (depth === 0) {
        blocks.push({ head: css.slice(start, headEnd).trim(), body: css.slice(headEnd + 1, i) });
        start = i + 1;
      }
    }
  }
  if (depth !== 0) throw new Error('unbalanced "{"');
  return blocks;
}

export function scopeLensCss(css, scope = '.mirror', prefix = 'm-') {
  const names = new Set();
  const blocks = topLevelBlocks(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  for (const b of blocks) {
    const m = /^@keyframes\s+([\w-]+)$/.exec(b.head);
    if (m) names.add(m[1]);
  }
  const renameAnimations = (body) =>
    body.replace(/(animation(?:-name)?\s*:\s*)([\w-]+)/g, (all, lead, name) => (names.has(name) ? `${lead}${prefix}${name}` : all));
  return blocks
    .map((b) => {
      const m = /^@keyframes\s+([\w-]+)$/.exec(b.head);
      if (m) return `@keyframes ${prefix}${m[1]} {${b.body}}`;
      if (b.head.startsWith('@')) throw new Error(`unsupported at-rule in lens CSS: ${b.head}`);
      const selectors = b.head.split(',').map((s) => `${scope} ${s.trim()}`).join(', ');
      return `${selectors} {${renameAnimations(b.body)}}`;
    })
    .join('\n');
}
