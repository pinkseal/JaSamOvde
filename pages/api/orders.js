import { sql } from '../../lib/db';
import { getSession } from '../../lib/session';
import { newId } from '../../lib/ids';
import { logActivity } from '../../lib/activity';
import { friendlyDbError } from '../../lib/dbhint';
import { cleanNote, MAX_OPEN_PER_GUEST, purgeOldOrders } from '../../lib/orders';
import { buildOrderItems } from '../../lib/menu';

// Заказы гостя: посмотреть свои, оформить новый, отменить ещё не оплаченный.
export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    var uid = session.uid;

    if (req.method === 'GET') {
      await purgeOldOrders();
      var rows = await sql`
        SELECT id, cups, teapots, note, items, total, status, created_at, accepted_at, paid_at
        FROM orders WHERE account_id = ${uid}
        ORDER BY created_at DESC LIMIT 20
      `;
      return res.status(200).json(rows);
    }

    if (req.method === 'POST') {
      var body = req.body || {};
      var built = await buildOrderItems(body.items);
      if (built.error) return res.status(400).json({ error: built.error });
      var note = cleanNote(body.note);
      if (!built.items.length) return res.status(400).json({ error: 'Выберите хотя бы одну позицию из меню' });
      var cups = built.cups, teapots = built.teapots;

      var open = await sql`SELECT count(*)::int AS n FROM orders WHERE account_id = ${uid} AND status = 'new'`;
      if (open[0] && open[0].n >= MAX_OPEN_PER_GUEST) {
        return res.status(400).json({ error: 'У вас уже несколько заказов ждут оплаты' });
      }

      var acc = await sql`SELECT username FROM accounts WHERE id = ${uid}`;
      if (!acc[0]) return res.status(401).json({ error: 'Не авторизован' });

      var id = newId('o');
      await sql`
        INSERT INTO orders (id, account_id, guest_name, cups, teapots, note, items, total, status, source, created_at)
        VALUES (${id}, ${uid}, ${acc[0].username}, ${cups}, ${teapots}, ${note}, ${JSON.stringify(built.items)}::jsonb, ${built.total}, 'new', 'guest', now())
      `;
      await logActivity(uid, 'order', 'new:' + cups + '/' + teapots);
      return res.status(200).json({ id: id });
    }

    if (req.method === 'DELETE') {
      var delId = String(req.query.id || '');
      if (!delId) return res.status(400).json({ error: 'Не хватает id' });
      var upd = await sql`
        UPDATE orders SET status = 'cancelled'
        WHERE id = ${delId} AND account_id = ${uid} AND status = 'new'
        RETURNING id
      `;
      if (!upd[0]) return res.status(400).json({ error: 'Этот заказ уже нельзя отменить' });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('orders error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
