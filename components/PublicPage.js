import Head from 'next/head';
import { SITE, ADDRESS, HOURS } from '../lib/venue';

// Простая публичная страница без входа: её читают поисковики и ИИ-ассистенты.
export default function PublicPage({ path, title, description, jsonLd, children }) {
  var url = SITE + path;
  return (
    <>
      <Head>
        <title>{title}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content={description} />
        <meta name="robots" content="index, follow, max-image-preview:large" />
        <link rel="canonical" href={url} />
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" type="image/png" sizes="32x32" href="/icon-32.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="theme-color" content="#0B120E" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Seal&Tea" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={SITE + '/og.jpg?v=2'} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        {jsonLd ? (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
        ) : null}
      </Head>
      <style jsx global>{`
        :root { color-scheme: light dark; }
        body { margin: 0; background: #F4F5F2; color: #14201B; font: 16px/1.5 'Helvetica Neue', Arial, sans-serif; }
        @media (prefers-color-scheme: dark) {
          body { background: #11150F; color: #EDF2EE; }
          .pp-muted { color: #93A19A !important; }
          .pp-card { background: #1A211C !important; border-color: #2B332D !important; }
          a { color: #8FD0BA !important; }
        }
        a { color: #3F8E76; }
      `}</style>
      <div style={{ maxWidth: 760, margin: '0 auto', padding: '24px 18px 48px' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <a href="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'inherit' }}>
            <img src="/icon-192.png" alt="" width="40" height="40" style={{ borderRadius: 10 }} />
            <b style={{ fontSize: 20 }}>Seal&amp;Tea</b>
          </a>
        </header>
        <nav className="pp-muted" style={{ fontSize: 14, color: '#4B5851', marginBottom: 20 }}>
          <a href="/">Home</a> · <a href="/menu">Menu · Meni · Меню</a> · <a href="/events">Events · Događaji · Эвенты</a>
        </nav>
        {children}
        <footer className="pp-muted" style={{ marginTop: 40, fontSize: 14, color: '#4B5851' }}>
          Seal&amp;Tea · {ADDRESS}, Serbia · {HOURS}
        </footer>
      </div>
    </>
  );
}
