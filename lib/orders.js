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
