import { sql } from './db';

// Сколько штук можно заказать за раз и сколько незакрытых заказов может висеть у одного гостя.
export var MAX_QTY = 20;
export var MAX_OPEN_PER_GUEST = 5;
export var CUP_GOAL = 10;
export var TEAPOT_GOAL = 8;

export function parseQty(v) {
  var n = Math.floor(Number(v));
  if (!isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_QTY);
}

export function cleanNote(v) {
  return String(v || '').trim().slice(0, 200);
}

// Отмечает оплату заказа и в том же запросе начисляет чашки и чайники в кабинет гостя.
// Одна SQL-команда: начисление происходит только если оплата ещё не была отмечена,
// поэтому двойное нажатие «Оплачен» не начислит дважды.
// Счётчики работают так же, как кнопка «+» в разделе «Гости»: после 10/10 чашек (8/8 чайников)
// следующая покупка — бесплатная, и счётчик начинается заново с 0.
export async function markOrderPaid(orderId, adminId) {
  var rows = await sql`
    WITH o AS (
      UPDATE orders SET paid_at = now(), paid_by = ${adminId}
      WHERE id = ${orderId} AND paid_at IS NULL AND status IN ('new', 'queued', 'done')
      RETURNING id, account_id, cups, teapots
    ), acc AS (
      UPDATE accounts a
      SET loyalty = (a.loyalty + o.cups) % 11,
          teapots = (a.teapots + o.teapots) % 9
      FROM o
      WHERE a.id = o.account_id
      RETURNING a.id, a.loyalty, a.teapots
    )
    SELECT o.id, o.account_id, o.cups, o.teapots, acc.loyalty AS new_loyalty, acc.teapots AS new_teapots
    FROM o LEFT JOIN acc ON acc.id = o.account_id
  `;
  return rows[0] || null;
}

// Правка заказа администратором: гость, позиции, комментарий, статус и оплата.
// Если оплата уже была зачислена в кабинет, а потом поменялись гость, состав или отметка «оплачен»,
// старое начисление снимается, а новое зачисляется — счётчики гостей остаются честными.
// Всё одной SQL-командой. Заказ обновится, только если с момента чтения у него не поменялись
// оплата, гость и число чашек/чайников (иначе двойное нажатие могло бы начислить дважды).
export var ORDER_STATUSES = ['new', 'queued', 'done', 'rejected', 'cancelled'];
export async function editOrder(old, next, adminId) {
  var delta = {};
  function add(acc, c, t, sign) {
    if (!acc || (!c && !t)) return;
    var d = delta[acc] || (delta[acc] = { c: 0, t: 0 });
    d.c += sign * c;
    d.t += sign * t;
  }
  if (old.paid_at) add(old.account_id, old.cups, old.teapots, -1);
  if (next.paid) add(next.accountId, next.cups, next.teapots, 1);
  var ids = [], cs = [], ts = [];
  Object.keys(delta).forEach(function (id) {
    if (!delta[id].c && !delta[id].t) return;
    ids.push(id);
    cs.push(delta[id].c);
    ts.push(delta[id].t);
  });
  var rows = await sql`
    WITH o AS (
      UPDATE orders SET
        account_id = ${next.accountId},
        guest_name = ${next.guestName},
        cups = ${next.cups},
        teapots = ${next.teapots},
        note = ${next.note},
        items = ${JSON.stringify(next.items)}::jsonb,
        total = ${next.total},
        status = ${next.status},
        accepted_at = CASE WHEN ${next.status} IN ('queued', 'done') THEN coalesce(accepted_at, now())
                           WHEN ${next.status} = 'new' THEN NULL ELSE accepted_at END,
        paid_by = CASE WHEN NOT ${next.paid} THEN NULL WHEN paid_at IS NULL THEN ${adminId} ELSE paid_by END,
        paid_at = CASE WHEN ${next.paid} THEN coalesce(paid_at, now()) ELSE NULL END
      WHERE id = ${old.id}
        AND (paid_at IS NULL) = ${!old.paid_at}
        AND account_id IS NOT DISTINCT FROM ${old.account_id}
        AND cups = ${old.cups} AND teapots = ${old.teapots}
      RETURNING id
    ), acc AS (
      UPDATE accounts a
      SET loyalty = ((a.loyalty + d.c) % 11 + 11) % 11,
          teapots = ((a.teapots + d.t) % 9 + 9) % 9
      FROM unnest(${ids}::text[], ${cs}::int[], ${ts}::int[]) AS d(id, c, t), o
      WHERE a.id = d.id
      RETURNING a.id, a.loyalty, a.teapots
    )
    SELECT (SELECT count(*) FROM o)::int AS n,
           coalesce((SELECT json_agg(json_build_object('id', id, 'loyalty', loyalty, 'teapots', teapots)) FROM acc), '[]'::json) AS accounts
  `;
  var r = rows[0] || { n: 0, accounts: [] };
  return r.n ? { accounts: r.accounts || [] } : null;
}

// Храним историю заказов только за последний месяц, чтобы не засорять базу.
// Удаляются только закрытые заказы старше 30 дней: отклонённые, отменённые и готовые оплаченные.
// Чашки и чайники к этому моменту уже зачислены в кабинет гостя, так что счётчики не меняются.
// Новые, стоящие в очереди и готовые, но не оплаченные заказы не трогаем, сколько бы им ни было.
// Чистка запускается сама при открытии заказов, не чаще раза в час.
export var ORDER_KEEP_DAYS = 30;
var lastPurge = 0;
export async function purgeOldOrders() {
  var now = Date.now();
  if (now - lastPurge < 60 * 60 * 1000) return;
  lastPurge = now;
  try {
    await sql`
      DELETE FROM orders
      WHERE created_at < now() - make_interval(days => ${ORDER_KEEP_DAYS})
        AND (status IN ('rejected', 'cancelled') OR (status = 'done' AND paid_at IS NOT NULL))
    `;
  } catch (e) {
    lastPurge = 0;
    console.error('[orders] purge failed', e);
  }
}
