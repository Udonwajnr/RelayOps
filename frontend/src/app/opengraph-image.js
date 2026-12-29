import { ImageResponse } from 'next/og';

export const alt = 'RelayOps: automate the work between your APIs';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const STEPS = ['Webhook', 'Condition', 'HTTP request', 'Transform', 'Succeeded'];

/** The picture that shared links show. */
export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: '#0a0e16', color: '#e8ecf4' }}>
        <div style={{ display: 'flex', fontSize: 34 }}>RelayOps</div>
        <div style={{ display: 'flex', fontSize: 92, lineHeight: 1, letterSpacing: -3, maxWidth: 900 }}>Automate the work between your APIs.</div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          {STEPS.map((name, index) => (
            <div key={name} style={{ display: 'flex', alignItems: 'center' }}>
              {index > 0 && <div style={{ width: 36, height: 3, background: '#4bc48c' }} />}
              <div style={{ display: 'flex', padding: '14px 20px', fontSize: 24, border: '2px solid #4bc48c', borderRadius: 8, background: '#111723' }}>{name}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
