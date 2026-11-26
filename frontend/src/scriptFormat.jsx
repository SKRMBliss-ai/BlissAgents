import React from 'react';

// A small subset of Markdown: headings, lists, **bold** and *italic*. Built as React
// elements, so nothing typed into a script can run as HTML.
const inline = (text) => text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) => {
  if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
  if (/^\*[^*]+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
  return part;
});

const HEADING = ['text-2xl font-bold', 'text-xl font-bold', 'text-lg font-semibold'];

const blocks = (text) => {
  const out = [];
  for (const line of text.split('\n')) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^\s*-\s+(.*)$/.exec(line) || /^\s*\*\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+\.\s+(.*)$/.exec(line);
    const type = heading ? 'heading' : bullet ? 'ul' : numbered ? 'ol' : line.trim() ? 'p' : 'gap';
    const value = heading ? heading[2] : bullet ? bullet[1] : numbered ? numbered[1] : line;
    const last = out.at(-1);
    if (last?.type === type && type !== 'heading') last.lines.push(value);
    else out.push({ type, level: heading?.[1].length, lines: [value] });
  }
  return out.filter(b => b.type !== 'gap');
};

export function FormattedScript({ text }) {
  return (
    <div className="space-y-3 break-words text-base leading-7">
      {blocks(text).map((block, i) => {
        if (block.type === 'heading') return <p key={i} role="heading" aria-level={block.level + 2} className={HEADING[block.level - 1]}>{inline(block.lines[0])}</p>;
        if (block.type === 'ul' || block.type === 'ol') {
          const List = block.type;
          return (
            <List key={i} className={`${block.type === 'ul' ? 'list-disc' : 'list-decimal'} pl-6`}>
              {block.lines.map((line, n) => <li key={n}>{inline(line)}</li>)}
            </List>
          );
        }
        return <p key={i} className="whitespace-pre-wrap">{block.lines.map((line, n) => <React.Fragment key={n}>{n > 0 && '\n'}{inline(line)}</React.Fragment>)}</p>;
      })}
    </div>
  );
}
