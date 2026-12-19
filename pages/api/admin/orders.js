import { sql } from '../../../lib/db';
import { getSession } from '../../../lib/session';
import { requireAdmin, logActivity } from '../../../lib/activity';
import { cleanId, newId } from '../../../lib/ids';
import { friendlyDbError } from '../../../lib/dbhint';
import { cleanNote, markOrderPaid, purgeOldOrders, editOrder, ORDER_STATUSES } from '../../../lib/orders';
import { buildOrderItems } from '../../../lib/menu';

// Путь заказа: new (пришёл из приложения) → «Принять» → queued (общая очередь на готовку) → «Готово» → done.
// «Не принимать» → rejected. Оплата отмечается отдельно, в любой момент до или после готовности,
// и сразу зачисляет чашки и чайники в кабинет гостя.
// Готовый заказ остаётся в очереди, пока не оплачен; в архив уходит готовый и оплаченный
// (а также отклонённый или отменённый). Любой заказ можно поправить: action 'edit'.
export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    if (!(await requireAdmin(session.uid))) return res.status(403).json({ error: 'Доступно только администратору' });

    // ?view=active (новые, очередь, готовые без оплаты) | history — архив (готовые и оплаченные, отклонённые, отменённые)
    if (req.method === 'GET') {
      await purgeOldOrders();
      var history = req.query.view === 'history';
      var rows = history
        ? await sql`
            SELECT o.*, a.username, a.nick, a.emoji, a.loyalty, a.teapots AS acc_teapots
            FROM orders o LEFT JOIN accounts a ON a.id = o.account_id
            WHERE NOT (o.status IN ('new', 'queued') OR (o.status = 'done' AND o.paid_at IS NULL))
            ORDER BY o.created_at DESC LIMIT 100`
        : await sql`
            SELECT o.*, a.username, a.nick, a.emoji, a.loyalty, a.teapots AS acc_teapots
            FROM orders o LEFT JOIN accounts a ON a.id = o.account_id
            WHERE o.status IN ('new', 'queued') OR (o.status = 'done' AND o.paid_at IS NULL)
            ORDER BY coalesce(o.accepted_at, o.created_at) ASC LIMIT 200`;
      var cnt = await sql`SELECT count(*)::int AS n FROM orders WHERE status = 'new'`;
      return res.status(200).json({ orders: rows, newCount: (cnt[0] && cnt[0].n) || 0 });
    }

    // Заказ за стойкой: сразу попадает в очередь на готовку. Для гостя с кабинетом или просто по имени.
    if (req.method === 'POST') {
      var body = req.body || {};
      var accountId = body.accountId ? cleanId(body.accountId) : null;
      var guestName = String(body.guestName || '').trim().slice(0, 60);
      var built = await buildOrderItems(body.items);
      if (built.error) return res.status(400).json({ error: built.error });
      var note = cleanNote(body.note);
      if (!built.items.length) return res.status(400).json({ error: 'Выберите хотя бы одну позицию из меню' });
      var cups = built.cups, teapots = built.teapots;
      if (accountId) {
        var acc = await sql`SELECT username FROM accounts WHERE id = ${accountId}`;
        if (!acc[0]) return res.status(404).json({ error: 'Такой кабинет не найден' });
        guestName = acc[0].username;
      } else if (!guestName) {
        guestName = 'Гость без кабинета';
      }
      var id = newId('o');
      await sql`
        INSERT INTO orders (id, account_id, guest_name, cups, teapots, note, items, total, status, source, created_at, accepted_at)
        VALUES (${id}, ${accountId}, ${guestName}, ${cups}, ${teapots}, ${note}, ${JSON.stringify(built.items)}::jsonb, ${built.total}, 'queued', 'admin', now(), now())
      `;
      var paid = null;
      if (body.paid === true) paid = await markOrderPaid(id, session.uid);
      if (paid && paid.account_id) await logActivity(paid.account_id, 'order', 'paid:' + paid.cups + '/' + paid.teapots);
      return res.status(200).json({ id: id, paid: !!paid });
    }

    // { id, action: 'accept' | 'reject' | 'done' | 'paid' | 'cancel' | 'edit' }
    if (req.method === 'PUT') {
      var b = req.body || {};
      var orderId = String(b.id || '');
      if (!orderId) return res.status(400).json({ error: 'Не хватает id' });
      var gone = 'Заказ уже обработан — обновите список';

      if (b.action === 'edit') {
        var cur = await sql`SELECT * FROM orders WHERE id = ${orderId}`;
        var old = cur[0];
        if (!old) return res.status(404).json({ error: 'Заказ не найден — обновите список' });
        var status = ORDER_STATUSES.indexOf(b.status) !== -1 ? b.status : old.status;
        var paidNow = typeof b.paid === 'boolean' ? b.paid : !!old.paid_at;
        if (paidNow && (status === 'rejected' || status === 'cancelled')) {
          return res.status(400).json({ error: 'Оплаченный заказ нельзя отменить или отклонить — сначала снимите оплату' });
        }
        var accId = b.accountId === undefined ? old.account_id : (b.accountId ? cleanId(b.accountId) : null);
        var name;
        if (accId) {
          var ac = await sql`SELECT username FROM accounts WHERE id = ${accId}`;
          if (!ac[0]) return res.status(404).json({ error: 'Такой кабинет не найден' });
          name = ac[0].username;
        } else {
          name = String(b.guestName || '').trim().slice(0, 60) || (old.account_id ? 'Гость без кабинета' : old.guest_name);
        }
        var next = { accountId: accId, guestName: name, status: status, paid: paidNow,
          note: b.note === undefined ? old.note : cleanNote(b.note),
          items: old.items, cups: old.cups, teapots: old.teapots, total: old.total };
        if (Array.isArray(b.items)) {
          var eb = await buildOrderItems(b.items, old.items);
          if (eb.error) return res.status(400).json({ error: eb.error });
          if (!eb.items.length) return res.status(400).json({ error: 'В заказе должна остаться хотя бы одна позиция' });
          next.items = eb.items; next.cups = eb.cups; next.teapots = eb.teapots; next.total = eb.total;
        }
        var ed = await editOrder(old, next, session.uid);
        if (!ed) return res.status(409).json({ error: 'Заказ только что изменили — обновите список' });
        if (paidNow && !old.paid_at && accId) await logActivity(accId, 'order', 'paid:' + next.cups + '/' + next.teapots);
        return res.status(200).json({ ok: true, accounts: ed.accounts });
      }

      if (b.action === 'paid') {
        var r = await markOrderPaid(orderId, session.uid);
        if (!r) return res.status(409).json({ error: 'Оплата уже отмечена или заказ закрыт' });
        if (r.account_id) await logActivity(r.account_id, 'order', 'paid:' + r.cups + '/' + r.teapots);
        return res.status(200).json({ ok: true, credited: !!r.account_id, loyalty: r.new_loyalty, teapots: r.new_teapots });
      }

      var upd;
      if (b.action === 'accept') {
        upd = await sql`UPDATE orders SET status = 'queued', accepted_at = now() WHERE id = ${orderId} AND status = 'new' RETURNING id`;
      } else if (b.action === 'reject') {
        upd = await sql`UPDATE orders SET status = 'rejected' WHERE id = ${orderId} AND status = 'new' AND paid_at IS NULL RETURNING id`;
      } else if (b.action === 'done') {
        upd = await sql`UPDATE orders SET status = 'done' WHERE id = ${orderId} AND status = 'queued' RETURNING id`;
      } else if (b.action === 'cancel') {
        upd = await sql`UPDATE orders SET status = 'cancelled' WHERE id = ${orderId} AND status IN ('new', 'queued') AND paid_at IS NULL RETURNING id`;
      } else {
        return res.status(400).json({ error: 'Неизвестное действие' });
      }
      if (!upd[0]) return res.status(409).json({ error: gone });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('admin/orders error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
