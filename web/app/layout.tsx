import type { ReactNode } from 'react';
import './globals.css';

export const metadata = {
  title: 'AI Assistant',
  description: 'Ask about your patient panel in plain language. Every answer comes with the Photon records behind it.',
};

// Read per request, not at module load, so pointing the app at a different org doesn't
// need a rebuild. Same origin the API reports on /api/health, from the same .env key.
const photonOrigin = () => process.env.PHOTON_APP_BASE_URL ?? 'https://app.neutron.health';

// Mirrors the Clinical App chrome so this reads as part of Photon rather than a separate
// tool to context-switch into.
export default function RootLayout({ children }: { children: ReactNode }) {
  const photon = photonOrigin();
  const nav = [
    ['Prescriptions', `${photon}/prescriptions`],
    ['Patients', `${photon}/patients`],
    ['Orders', `${photon}/orders`],
  ];

  return (
    <html lang="en">
      <body>
        <header className="chrome">
          <span className="wordmark">PHOTON</span>
          <nav>
            {nav.map(([label, href]) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer">
                {label}
              </a>
            ))}
            <a href="/" data-active="true">Assistant</a>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
