import { sql } from '../../lib/db';
import { getSession } from '../../lib/session';
import { logActivity } from '../../lib/activity';
import { friendlyDbError } from '../../lib/dbhint';
import { minDate } from '../../lib/events';

// Запись на эвент: POST { id } — записаться, DELETE ?id — отменить запись.
export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    var uid = session.uid;

    if (req.method === 'POST') {
      var id = String((req.body || {}).id || '');
      var ev = await sql`SELECT title FROM events WHERE id = ${id} AND status = 'approved' AND date >= ${minDate()}`;
      if (!ev[0]) return res.status(404).json({ error: 'На этот эвент уже нельзя записаться' });
      var ins = await sql`
        INSERT INTO event_signups (event_id, account_id, created_at) VALUES (${id}, ${uid}, now())
        ON CONFLICT DO NOTHING RETURNING event_id
      `;
      if (ins[0]) await logActivity(uid, 'event_signup', ev[0].title);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      var delId = String(req.query.id || '');
      await sql`DELETE FROM event_signups WHERE event_id = ${delId} AND account_id = ${uid}`;
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('event-signup error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
