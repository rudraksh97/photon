import type { ReactNode } from 'react';

// Values straight from Photon. The assistant picks which records; nothing here has been
// through the model.

type Row = Record<string, unknown>;

// Narrow on purpose, a table nobody can scan isn't evidence.
// Which Photon page each tool's records live on.
const RECORD_PATH: Record<string, string> = {
  query_prescriptions: 'prescriptions',
  query_orders: 'orders',
};

const COLUMNS: Record<string, { key: string; label: string; numeric?: boolean }[]> = {
  query_prescriptions: [
    { key: 'patient', label: 'Patient' },
    { key: 'treatment', label: 'Treatment' },
    { key: 'state', label: 'State' },
    { key: 'fillsRemaining', label: 'Fills left', numeric: true },
    { key: 'daysUntilExpiration', label: 'Expires in', numeric: true },
    { key: 'sig', label: 'Sig' },
  ],
  query_orders: [
    { key: 'patient', label: 'Patient' },
    { key: 'treatments', label: 'Treatment' },
    { key: 'state', label: 'Order state' },
    { key: 'pharmacy', label: 'Pharmacy' },
    { key: 'fulfillmentState', label: 'Pharmacy progress' },
    { key: 'daysSinceCreated', label: 'Order age', numeric: true },
  ],
};

const isBlank = (v: unknown): boolean =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

// Never render null as a blank - it reads as "nothing to report" rather than "no value".
function cell(
  key: string,
  value: unknown,
  row: Row,
  photonAppUrl: string,
): ReactNode {
  // Built from row.patientId, never from anything the model wrote.
  if (key === 'patient' && typeof row.patientId === 'string' && row.patientId) {
    return (
      <a
        className="rowlink"
        href={`${photonAppUrl}/patients/${row.patientId}`}
        target="_blank"
        rel="noopener noreferrer"
        title="Open this patient in Photon"
      >
        {String(value)}
      </a>
    );
  }
  if (isBlank(value)) {
    if (key === 'daysUntilExpiration') return <span className="null">no expiry recorded</span>;
    if (key === 'fulfillmentState') return <span className="null">not confirmed</span>;
    if (key === 'pharmacy') return <span className="null">none chosen</span>;
    return <span className="null">not recorded</span>;
  }
  if (key === 'daysUntilExpiration' && typeof value === 'number') {
    return value < 0 ? (
      <span className="bad">expired {Math.abs(value)}d ago</span>
    ) : (
      <>{value}d</>
    );
  }
  if (key === 'fillsRemaining' && value === 0) return <span className="bad">0</span>;
  if (key === 'daysSinceCreated' && typeof value === 'number')
    return <>{value === 0 ? 'today' : `${value}d`}</>;
  if (Array.isArray(value)) return <>{value.join(', ')}</>;
  return <>{String(value)}</>;
}

export function RecordTable({
  records,
  photonAppUrl,
}: {
  records: Row[];
  photonAppUrl: string;
}) {
  if (!records.length) return null;

  // prescriptions and orders share no columns
  const groups = new Map<string, Row[]>();
  for (const r of records) {
    const src = String(r._source ?? 'unknown');
    groups.set(src, [...(groups.get(src) ?? []), r]);
  }

  return (
    <div className="records">
      {[...groups].map(([source, rows]) => {
        // Never null on an unknown source - a silent blank is how a rename once removed
        // this whole table. Ugly beats missing.
        const cols =
          COLUMNS[source] ??
          Object.keys(rows[0] ?? {})
            .filter((k) => k !== '_source' && k !== 'id')
            .slice(0, 6)
            .map((k) => ({ key: k, label: k, numeric: typeof rows[0]?.[k] === 'number' }));

        // Drop columns empty across the whole result. An order in ROUTING has no
        // pharmacy by definition; repeating "none chosen" reads as missing data.
        const shown = cols.filter((c) => rows.some((r) => !isBlank(r[c.key])));

        return (
          <div key={source}>
            <div className="records-caption">
              {rows.length} {rows.length === 1 ? 'record' : 'records'} from Photon
            </div>
            <div className="records-scroll">
              <table>
                <thead>
                  <tr>
                    {shown.map((c) => (
                      <th key={c.key} className={c.numeric ? 'num' : undefined}>
                        {c.label}
                      </th>
                    ))}
                    <th aria-label="Open in Photon" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={String(r.id)}>
                      {shown.map((c) => (
                        <td key={c.key} className={c.numeric ? 'num' : undefined}>
                          {cell(c.key, r[c.key], r, photonAppUrl)}
                        </td>
                      ))}
                      <td>
                        <a
                          className="cite"
                          href={`${photonAppUrl}/${RECORD_PATH[source] ?? 'prescriptions'}/${String(r.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open this record in Photon to verify"
                        >
                          verify ↗
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
