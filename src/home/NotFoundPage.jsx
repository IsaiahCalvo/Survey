/* A wrong or old address (#2595). Same words as Walkthru's page. */
import { useEffect } from 'react';

export default function NotFoundPage() {
  useEffect(() => { document.title = 'Page not found | Survey'; }, []);
  return (
    <main
      data-not-found="true"
      style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '40px 24px', boxSizing: 'border-box', background: 'var(--surface-1)', color: 'var(--text-1)' }}
    >
      <div style={{ maxWidth: 360, textAlign: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>This page isn’t here</h1>
        <p style={{ margin: '8px 0 24px', fontSize: 14, lineHeight: 1.5, color: 'var(--text-2)' }}>The link may be old or mistyped.</p>
        <button type="button" className="btn btn-primary btn-md" style={{ minHeight: 36, padding: '0 16px' }} onClick={() => window.location.assign('/')}>Go home</button>
      </div>
    </main>
  );
}
