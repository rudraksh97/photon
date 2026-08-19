import type { ReactNode } from 'react';

// Covers what the assistant emits: bold, code, bullets, paragraphs. No tables - records
// render in RecordTable. Not a library on purpose: a general parser would put raw HTML
// from model output into a clinical tool.

function inline(text: string, key: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith('**') && part.endsWith('**'))
      return <strong key={k}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`'))
      return <code key={k}>{part.slice(1, -1)}</code>;
    return <span key={k}>{part}</span>;
  });
}

export function renderMarkdown(md: string): ReactNode {
  const blocks: ReactNode[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (list.length === 0) return;
    const items = list;
    blocks.push(
      <ul key={`u-${blocks.length}`}>
        {items.map((li, i) => <li key={i}>{inline(li, `li${i}`)}</li>)}
      </ul>,
    );
    list = [];
  };

  for (const raw of md.split('\n')) {
    const line = raw.trim();

    if (/^[-*]\s+/.test(line)) { list.push(line.replace(/^[-*]\s+/, '')); continue; }
    if (/^\d+\.\s+/.test(line)) { list.push(line.replace(/^\d+\.\s+/, '')); continue; }
    flushList();

    if (!line) continue;
    blocks.push(<p key={`p-${blocks.length}`}>{inline(line, `p${blocks.length}`)}</p>);
  }
  flushList();
  return <>{blocks}</>;
}
