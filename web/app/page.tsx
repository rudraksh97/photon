import Conversation from '@/components/Conversation';

export default function Page() {
  return (
    <main className="shell">
      <h1>AI Assistant</h1>
      <p className="lede">
        Ask about your patients the way you&rsquo;d ask a colleague. No screen to
        find, no filter to learn. Every answer comes with the Photon records behind it.
      </p>

      <Conversation />

      <div className="footnote">
        <div className="caps">
          <div>
            <strong>Can</strong>
            <ul>
              <li>Answer across the whole panel: expiry, refills, stuck orders, drug class</li>
              <li>Match a drug class to its ingredients, so a GLP-1 search finds Rybelsus and Victoza</li>
              <li>Show every matching record, straight from Photon, with a link to verify</li>
            </ul>
          </div>
          <div>
            <strong>Can&rsquo;t</strong>
            <ul>
              <li>Write, cancel, send or refill anything. Read-only, and Photon issues no <code>write:prescription</code> scope to a service account</li>
              <li>Check coverage or copays: exists in Photon, needs a prescriber session</li>
              <li>Screen for drug interactions: same</li>
              <li>Judge a record clinically: it selects, you decide</li>
            </ul>
          </div>
        </div>
      </div>
    </main>
  );
}
