import { sql } from '../../../lib/db';
import { getSession } from '../../../lib/session';
import { requireAdmin, logActivity } from '../../../lib/activity';
import { cleanId, newId } from '../../../lib/ids';
import { friendlyDbError } from '../../../lib/dbhint';
import { parseQty, cleanNote, markOrderPaid } from '../../../lib/orders';

var STATUSES = ['new', 'paid', 'cancelled'];

export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    if (!(await requireAdmin(session.uid))) return res.status(403).json({ error: 'Доступно только администратору' });

    // Список заказов: ?status=new|paid|cancelled (по умолчанию new). Плюс счётчик новых для значка.
    if (req.method === 'GET') {
      var status = STATUSES.indexOf(req.query.status) !== -1 ? req.query.status : 'new';
      // Новые — в порядке поступления (старые сверху), остальные — последние сверху.
      var rows = await sql`
        SELECT o.id, o.account_id, o.guest_name, o.cups, o.teapots, o.note, o.status, o.source,
               o.created_at, o.paid_at, o.paid_by, a.username, a.nick, a.emoji
        FROM orders o LEFT JOIN accounts a ON a.id = o.account_id
        WHERE o.status = ${status}
        ORDER BY CASE WHEN ${status} = 'new' THEN o.created_at END ASC,
                 coalesce(o.paid_at, o.created_at) DESC
        LIMIT 100
      `;
      var cnt = await sql`SELECT count(*)::int AS n FROM orders WHERE status = 'new'`;
      return res.status(200).json({ orders: rows, newCount: (cnt[0] && cnt[0].n) || 0 });
    }

    // Новый заказ от администратора (за стойкой): для зарегистрированного гостя или просто по имени.
    if (req.method === 'POST') {
      var body = req.body || {};
      var accountId = body.accountId ? cleanId(body.accountId) : null;
      var guestName = String(body.guestName || '').trim().slice(0, 60);
      var cups = parseQty(body.cups);
      var teapots = parseQty(body.teapots);
      var note = cleanNote(body.note);
      if (cups + teapots === 0) return res.status(400).json({ error: 'Укажите хотя бы одну чашку или чайник' });
      if (accountId) {
        var acc = await sql`SELECT username FROM accounts WHERE id = ${accountId}`;
        if (!acc[0]) return res.status(404).json({ error: 'Такой кабинет не найден' });
        guestName = acc[0].username;
      } else if (!guestName) {
        guestName = 'Гость без кабинета';
      }
      var id = newId('o');
      await sql`
        INSERT INTO orders (id, account_id, guest_name, cups, teapots, note, status, source, created_at)
        VALUES (${id}, ${accountId}, ${guestName}, ${cups}, ${teapots}, ${note}, 'new', 'admin', now())
      `;
      var paid = null;
      if (body.paid === true) paid = await markOrderPaid(id, session.uid);
      if (paid && paid.account_id) await logActivity(paid.account_id, 'order', 'paid:' + paid.cups + '/' + paid.teapots);
      return res.status(200).json({ id: id, paid: !!paid });
    }

    // Смена статуса: { id, action: 'paid' | 'cancel' }
    if (req.method === 'PUT') {
      var b = req.body || {};
      var orderId = String(b.id || '');
      if (!orderId) return res.status(400).json({ error: 'Не хватает id' });

      if (b.action === 'paid') {
        var r = await markOrderPaid(orderId, session.uid);
        if (!r) return res.status(409).json({ error: 'Заказ уже оплачен или отменён' });
        if (r.account_id) await logActivity(r.account_id, 'order', 'paid:' + r.cups + '/' + r.teapots);
        return res.status(200).json({
          ok: true,
          credited: !!r.account_id,
          loyalty: r.new_loyalty,
          teapots: r.new_teapots,
        });
      }

      if (b.action === 'cancel') {
        var c = await sql`UPDATE orders SET status = 'cancelled' WHERE id = ${orderId} AND status = 'new' RETURNING id`;
        if (!c[0]) return res.status(409).json({ error: 'Заказ уже оплачен или отменён' });
        return res.status(200).json({ ok: true });
      }

      return res.status(400).json({ error: 'Неизвестное действие' });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('admin/orders error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
