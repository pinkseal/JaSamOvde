import { sql } from '../../../lib/db';
import { getSession } from '../../../lib/session';
import { requireAdmin } from '../../../lib/activity';
import { newId } from '../../../lib/ids';
import { friendlyDbError } from '../../../lib/dbhint';
import { cleanEvent, minDate } from '../../../lib/events';

// Эвенты в админке: список (с записавшимися), создание, правка, одобрение/отклонение гостевых, удаление.
export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    if (!(await requireAdmin(session.uid))) return res.status(403).json({ error: 'Доступно только администратору' });

    if (req.method === 'GET') {
      var rows = await sql`
        SELECT e.id, e.title, e.description, e.date, e.time, e.link, e.status, e.created_at,
               e.created_by, a.username AS author_username, a.nick AS author_nick, a.is_admin AS author_is_admin,
               coalesce((
                 SELECT json_agg(json_build_object('id', u.id, 'username', u.username, 'nick', u.nick, 'emoji', u.emoji) ORDER BY s.created_at)
                 FROM event_signups s JOIN accounts u ON u.id = s.account_id WHERE s.event_id = e.id
               ), '[]'::json) AS people
        FROM events e LEFT JOIN accounts a ON a.id = e.created_by
        WHERE e.date >= ${minDate()} OR e.status = 'pending'
        ORDER BY e.date ASC, e.time ASC
        LIMIT 200
      `;
      return res.status(200).json(rows);
    }

    if (req.method === 'POST') {
      var ev = cleanEvent(req.body);
      if (ev.error) return res.status(400).json({ error: ev.error });
      var id = newId('e');
      await sql`
        INSERT INTO events (id, title, description, date, time, link, status, created_by, created_at)
        VALUES (${id}, ${ev.title}, ${ev.description}, ${ev.date}, ${ev.time}, ${ev.link}, 'approved', ${session.uid}, now())
      `;
      return res.status(200).json({ id: id });
    }

    if (req.method === 'PUT') {
      var body = req.body || {};
      var eid = String(body.id || '');
      if (!eid) return res.status(400).json({ error: 'Не хватает id' });
      if (body.action === 'approve' || body.action === 'reject') {
        var st = body.action === 'approve' ? 'approved' : 'rejected';
        var upd = await sql`UPDATE events SET status = ${st} WHERE id = ${eid} RETURNING id`;
        if (!upd[0]) return res.status(404).json({ error: 'Эвент не найден' });
        return res.status(200).json({ ok: true });
      }
      var e2 = cleanEvent(body);
      if (e2.error) return res.status(400).json({ error: e2.error });
      var ed = await sql`
        UPDATE events SET title = ${e2.title}, description = ${e2.description}, date = ${e2.date},
               time = ${e2.time}, link = ${e2.link}
        WHERE id = ${eid} RETURNING id
      `;
      if (!ed[0]) return res.status(404).json({ error: 'Эвент не найден' });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      var delId = String(req.query.id || '');
      await sql`DELETE FROM events WHERE id = ${delId}`;
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('admin/events error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
