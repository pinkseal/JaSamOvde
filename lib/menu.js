import { sql } from './db';
import { MAX_QTY } from './orders';

// Превращает то, что прислал клиент ([{code, qty}]), в позиции заказа по актуальному меню:
// название, цена и «чашка/чайник» берутся из базы, а не от клиента.
// Возвращает { items, cups, teapots, total } или { error }.
export async function buildOrderItems(raw) {
  if (!Array.isArray(raw) || !raw.length) return { items: [], cups: 0, teapots: 0, total: 0 };
  var qtyByCode = {};
  raw.slice(0, 50).forEach(function (it) {
    var code = String((it && it.code) || '').slice(0, 20);
    var q = Math.floor(Number(it && it.qty));
    if (!code || !isFinite(q) || q <= 0) return;
    qtyByCode[code] = Math.min(MAX_QTY, (qtyByCode[code] || 0) + q);
  });
  var codes = Object.keys(qtyByCode);
  if (!codes.length) return { items: [], cups: 0, teapots: 0, total: 0 };
  var rows = await sql`SELECT code, name, price, kind FROM menu_items WHERE code = ANY(${codes}) AND visible`;
  if (rows.length !== codes.length) return { error: 'Некоторых позиций уже нет в меню. Обновите страницу.' };
  var items = [], cups = 0, teapots = 0, total = 0;
  rows.forEach(function (r) {
    var qty = qtyByCode[r.code];
    items.push({ code: r.code, name: r.name, qty: qty, price: r.price, kind: r.kind });
    if (r.kind === 'cup') cups += qty;
    if (r.kind === 'teapot') teapots += qty;
    total += qty * r.price;
  });
  return { items: items, cups: Math.min(cups, 99), teapots: Math.min(teapots, 99), total: total };
}
