import PublicPage from '../components/PublicPage';
import { SITE, VENUE, belgradeOffset } from '../lib/venue';

// Публичная афиша одобренных будущих эвентов (без входа) с разметкой schema.org Event,
// чтобы эвенты попадали в поиск Google («события в Нови-Саде») и в ответы ИИ.
export async function getServerSideProps({ res }) {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
  try {
    // База подключается только на сервере во время запроса (не при сборке).
    var { sql } = await import('../lib/db');
    var { minDate } = await import('../lib/events');
    var rows = await sql`
      SELECT id, title, description, date, time, link FROM events
      WHERE status = 'approved' AND date >= ${minDate()}
      ORDER BY date ASC, time ASC
      LIMIT 50
    `;
    return { props: { events: rows.map(function (r) {
      return { id: r.id, title: r.title, description: r.description || '', date: r.date, time: r.time, link: r.link || '' };
    }) } };
  } catch (e) {
    console.error('public events error', e);
    return { props: { events: [] } };
  }
}

function when(e) {
  var d = new Date(e.date + 'T12:00:00Z');
  var day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return day + ', ' + e.time;
}

export default function EventsPage({ events }) {
  var jsonLd = {
    '@context': 'https://schema.org',
    '@graph': events.map(function (e) {
      return {
        '@type': 'Event',
        '@id': SITE + '/events#' + e.id,
        name: e.title,
        description: e.description || e.title + ' at Seal&Tea, Novi Sad',
        startDate: e.date + 'T' + e.time + ':00' + belgradeOffset(e.date),
        eventStatus: 'https://schema.org/EventScheduled',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        image: [SITE + '/og.jpg'],
        url: SITE + '/?event=' + encodeURIComponent(e.id),
        location: { '@type': 'Place', name: VENUE.name, address: VENUE.address },
        organizer: { '@type': 'Organization', name: VENUE.name, url: VENUE.url },
      };
    }),
  };
  return (
    <PublicPage
      path="/events"
      title="Events in Novi Sad · Seal&Tea tea house: concerts, board games, workshops"
      description="Upcoming events at Seal&Tea tea house in Novi Sad (Masarikova 18): live concerts, board game nights, workshops and tea ceremonies. Sign up online."
      jsonLd={events.length ? jsonLd : null}
    >
      <h1 style={{ margin: '0 0 6px' }}>Events · Događaji · Эвенты</h1>
      <p className="pp-muted" style={{ marginTop: 0, color: '#4B5851' }}>
        Concerts, board games and workshops at Seal&amp;Tea, Novi Sad. Koncerti, društvene igre i radionice. Концерты, настолки и мастер-классы.
      </p>
      {events.length === 0 ? (
        <p>New events are coming soon. Novi događaji uskoro. Скоро новые эвенты.</p>
      ) : null}
      {events.map(function (e) {
        return (
          <article key={e.id} className="pp-card" style={{ background: '#fff', border: '1px solid #DFE4E0', borderRadius: 16, padding: '12px 16px', marginBottom: 12 }}>
            <h2 style={{ fontSize: 19, margin: '4px 0' }}>{e.title}</h2>
            <p className="pp-muted" style={{ margin: '0 0 6px', color: '#4B5851' }}>
              <time dateTime={e.date + 'T' + e.time}>{when(e)}</time> · Seal&amp;Tea, Masarikova 18
            </p>
            {e.description ? <p style={{ margin: '0 0 8px', whiteSpace: 'pre-line' }}>{e.description}</p> : null}
            <p style={{ margin: 0 }}>
              <a href={'/?event=' + encodeURIComponent(e.id)}>Sign up · Prijava · Записаться</a>
              {e.link ? <> · <a href={e.link} rel="nofollow noopener" target="_blank">Details · Detalji · Подробнее</a></> : null}
            </p>
          </article>
        );
      })}
    </PublicPage>
  );
}
