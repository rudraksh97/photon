'use client';

import { useEffect, useRef, useState } from 'react';
import { renderMarkdown } from '@/lib/markdown';
import { RecordTable } from './RecordTable';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** which Photon org the links point at, sent with the reply */
  photonAppUrl?: string;
  records?: Record<string, unknown>[];
  pending?: boolean;
  error?: boolean;
}

// Grouped by when you'd actually ask them. Nobody should have to learn prompting to use
// a clinical tool, and an empty box tells you nothing about what it can answer. Phrasing
// them as lookups ("which patients are on a statin") invites "so what?", phrasing them
// as the moment doesn't.
const SUGGESTED: { heading: string; questions: string[] }[] = [
  {
    heading: 'Starting the day',
    questions: [
      'What needs my attention this morning?',
      'Which orders never made it to a pharmacy?',
      'Was anything sent to a pharmacy but never picked up?',
    ],
  },
  {
    heading: 'Someone’s on the phone',
    questions: [
      'Maria is asking where her prescription is.',
      'Does Dana Whitfield have any refills left?',
    ],
  },
];

export default function Conversation() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setDraft('');

    // only the text goes back as history
    const history = [...turns, { role: 'user' as const, content: q }];
    setTurns([...history, { role: 'assistant', content: '', pending: true }]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: history.map(({ role, content }) => ({ role, content })),
        }),
      });
      const data = await res.json();
      setTurns((prev) => [
        ...prev.slice(0, -1),
        data.error
          ? { role: 'assistant', content: data.error, error: true }
          : {
              role: 'assistant',
              content: data.reply,
              photonAppUrl: data.photonAppUrl,
              records: data.records,
            },
      ]);
    } catch (err) {
      setTurns((prev) => [
        ...prev.slice(0, -1),
        {
          role: 'assistant',
          content: 'Could not reach the assistant. Check it is running and try again.',
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {turns.length === 0 && (
        <div className="chip-groups">
          {SUGGESTED.map((group) => (
            <div key={group.heading} className="chip-group">
              <div className="chip-heading">{group.heading}</div>
              <div className="chips">
                {group.questions.map((q) => (
                  <button key={q} className="chip" onClick={() => ask(q)} disabled={busy}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {turns.map((t, i) => (
        <div key={i} className={`turn ${t.role}`}>
          <div className="bubble">
            {/* Not "Querying Photon" - this is set before any tool runs and some
                answers make zero Photon calls. */}
            {t.pending && <span className="thinking">Working…</span>}

            {!t.pending && t.error && <div className="notice">{t.content}</div>}

            {!t.pending && !t.error && t.role === 'assistant' && (
              <>
                {renderMarkdown(t.content)}
                {t.records && t.records.length > 0 && (
                  <RecordTable records={t.records} photonAppUrl={t.photonAppUrl ?? ''} />
                )}
              </>
            )}

            {t.role === 'user' && t.content}
          </div>
        </div>
      ))}
      <div ref={endRef} />

      <div className="composer">
        <div className="composer-inner">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') ask(draft); }}
            placeholder="Ask about your panel…"
            aria-label="Ask about your panel"
          />
          <button onClick={() => ask(draft)} disabled={busy || !draft.trim()}>
            {busy ? 'Asking…' : 'Ask'}
          </button>
        </div>
      </div>
    </>
  );
}
