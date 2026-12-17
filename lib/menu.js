import { sql } from './db';
import { MAX_QTY } from './orders';

// Превращает то, что прислал клиент ([{code, qty}]), в позиции заказа по актуальному меню:
// название, цена и «чашка/чайник» берутся из базы, а не от клиента.
// Возвращает { items, cups, teapots, total } или { error }.
export async function buildOrderItems(raw) {
  if (!Array.isArray(raw) || !raw.length) return { items: [], cups: 0, teapots: 0, total: 0 };
  // Ключ строки — код + выбранная подача: у напитка без вариантов в кассе гость сам выбирает
  // «чашка» или «чайник» (kind), и от этого зависит, что зачислится в карту лояльности.
  var qtyByKey = {};
  raw.slice(0, 50).forEach(function (it) {
    var code = String((it && it.code) || '').slice(0, 20);
    var q = Math.floor(Number(it && it.qty));
    if (!code || !isFinite(q) || q <= 0) return;
    var kind = it && (it.kind === 'cup' || it.kind === 'teapot') ? it.kind : '';
    var key = code + '#' + kind;
    qtyByKey[key] = Math.min(MAX_QTY, (qtyByKey[key] || 0) + q);
  });
  var keys = Object.keys(qtyByKey);
  if (!keys.length) return { items: [], cups: 0, teapots: 0, total: 0 };
  var codes = keys.map(function (k) { return k.split('#')[0]; }).filter(function (c, i, a) { return a.indexOf(c) === i; });
  var rows = await sql`SELECT code, name, category, price, kind FROM menu_items WHERE code = ANY(${codes}) AND visible`;
  if (rows.length !== codes.length) return { error: 'Некоторых позиций уже нет в меню. Обновите страницу.' };
  var ov = await getMenuOverrides();
  var byCode = {};
  rows.forEach(function (r) { byCode[r.code] = r; });
  var items = [], cups = 0, teapots = 0, total = 0;
  keys.forEach(function (key) {
    var p = key.split('#'), r = byCode[p[0]], qty = qtyByKey[key];
    var choice = p[1] && servingChoice(r) ? p[1] : '';
    var kind = choice || r.kind;
    var name = orderItemName(r.name, ov.names[r.code]);
    if (choice) name += choice === 'teapot' ? ' (чайник)' : ' (чашка)';
    items.push({ code: r.code, name: name, qty: qty, price: r.price, kind: kind });
    if (kind === 'cup') cups += qty;
    if (kind === 'teapot') teapots += qty;
    total += qty * r.price;
  });
  return { items: items, cups: Math.min(cups, 99), teapots: Math.min(teapots, 99), total: total };
}
// Можно ли выбрать подачу: напиток, засчитывается как чашка или чайник, и в кассе у него нет вариантов.
function servingChoice(r) {
  return r.category === 'drinks' && (r.kind === 'cup' || r.kind === 'teapot') && !VAR_RE.test(r.name);
}

// Свои названия, заданные в «Настройки → Меню». Хранятся отдельно от позиций кассы
// (в settings под ключами menu_names и menu_groups как JSON), поэтому повторная загрузка
// меню из кассы их не затирает. names: { code: название }, groups: { группа кассы: название }.
var VAR_RE = /[\s,]+(šolja|čajnik|ceremonija)\s*$/iu;
function parseMap(v) {
  try {
    var o = JSON.parse(v || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch (e) {
    return {};
  }
}
export async function getMenuOverrides() {
  var rows = await sql`SELECT key, value FROM settings WHERE key IN ('menu_names', 'menu_groups')`;
  var out = { names: {}, groups: {} };
  rows.forEach(function (r) {
    if (r.key === 'menu_names') out.names = parseMap(r.value);
    if (r.key === 'menu_groups') out.groups = parseMap(r.value);
  });
  return out;
}
export async function saveMenuOverride(kind, keys, name) {
  var key = kind === 'group' ? 'menu_groups' : 'menu_names';
  var cur = await getMenuOverrides();
  var map = kind === 'group' ? cur.groups : cur.names;
  var clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  keys.forEach(function (k) {
    k = String(k || '').slice(0, 80);
    if (!k) return;
    if (clean) map[k] = clean;
    else delete map[k];
  });
  var value = JSON.stringify(map);
  await sql`
    INSERT INTO settings (key, value) VALUES (${key}, ${value})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `;
  return map;
}
// Добавляет к позициям поля title (своё название) и group_title (своё название группы).
export function applyMenuOverrides(rows, ov) {
  return rows.map(function (r) {
    var o = Object.assign({}, r);
    if (ov.names[r.code]) o.title = ov.names[r.code];
    if (ov.groups[r.group_name]) o.group_title = ov.groups[r.group_name];
    return o;
  });
}
// Название позиции для заказа: своё название + подача («чашка», «чайник», «церемония»), если она есть.
export function orderItemName(raw, title) {
  if (!title) return raw;
  var m = VAR_RE.exec(raw);
  var ru = { 'šolja': 'чашка', 'čajnik': 'чайник', 'ceremonija': 'церемония' };
  return m && !VAR_RE.test(title) ? title + ' (' + (ru[m[1].toLowerCase()] || m[1]) + ')' : title;
}
