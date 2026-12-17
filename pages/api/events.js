import { sql } from '../../lib/db';
import { getSession } from '../../lib/session';
import { newId } from '../../lib/ids';
import { logActivity } from '../../lib/activity';
import { friendlyDbError } from '../../lib/dbhint';
import { cleanEvent, minDate } from '../../lib/events';

// Эвенты для гостей.
// GET ?id=…  — без входа: краткая карточка одобренного эвента (для ссылки из соцсетей).
// GET        — список одобренных будущих эвентов + свои предложенные; с числом записавшихся.
// POST       — гость предлагает свой эвент (уходит на модерацию).
// DELETE ?id — гость удаляет свой эвент.
export default async function handler(req, res) {
  try {
    if (req.method === 'GET' && req.query.id && req.query.public) {
      var pub = await sql`
        SELECT id, title, description, date, time, link FROM events
        WHERE id = ${String(req.query.id)} AND status = 'approved'
      `;
      if (!pub[0]) return res.status(404).json({ error: 'Эвент не найден' });
      return res.status(200).json(pub[0]);
    }

    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    var uid = session.uid;

    if (req.method === 'GET') {
      var rows = await sql`
        SELECT e.id, e.title, e.description, e.date, e.time, e.link, e.status, e.created_at,
               (e.created_by = ${uid}) AS mine,
               (SELECT count(*)::int FROM event_signups s WHERE s.event_id = e.id) AS signups,
               EXISTS (SELECT 1 FROM event_signups s WHERE s.event_id = e.id AND s.account_id = ${uid}) AS signed
        FROM events e
        WHERE e.date >= ${minDate()}
          AND (e.status = 'approved' OR e.created_by = ${uid})
        ORDER BY e.date ASC, e.time ASC
        LIMIT 100
      `;
      return res.status(200).json(rows);
    }

    if (req.method === 'POST') {
      var ev = cleanEvent(req.body);
      if (ev.error) return res.status(400).json({ error: ev.error });
      var pending = await sql`SELECT count(*)::int AS n FROM events WHERE created_by = ${uid} AND status = 'pending'`;
      if (pending[0] && pending[0].n >= 3) return res.status(400).json({ error: 'У вас уже несколько эвентов ждут одобрения' });
      var id = newId('e');
      await sql`
        INSERT INTO events (id, title, description, date, time, link, status, created_by, created_at)
        VALUES (${id}, ${ev.title}, ${ev.description}, ${ev.date}, ${ev.time}, ${ev.link}, 'pending', ${uid}, now())
      `;
      await logActivity(uid, 'event_new', ev.title);
      return res.status(200).json({ id: id });
    }

    if (req.method === 'DELETE') {
      var delId = String(req.query.id || '');
      var del = await sql`DELETE FROM events WHERE id = ${delId} AND created_by = ${uid} RETURNING id`;
      if (!del[0]) return res.status(404).json({ error: 'Эвент не найден' });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('events error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
