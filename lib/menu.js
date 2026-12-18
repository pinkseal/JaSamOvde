import { sql } from './db';
import { MAX_QTY } from './orders';

// Превращает то, что прислал клиент ([{code, qty}]), в позиции заказа по актуальному меню:
// название, цена и «чашка/чайник» берутся из базы, а не от клиента.
// Маленькая и большая порция одного напитка — разные позиции кассы со своими кодами и ценами,
// поэтому выбор порции — это просто выбор кода.
// Возвращает { items, cups, teapots, total } или { error }.
export async function buildOrderItems(raw) {
  if (!Array.isArray(raw) || !raw.length) return { items: [], cups: 0, teapots: 0, total: 0 };
  var qtyByCode = {};
  raw.slice(0, 50).forEach(function (it) {
    // Старые клиенты могли прислать «код#cup» — берём только код.
    var code = String((it && it.code) || '').split('#')[0].slice(0, 20);
    var q = Math.floor(Number(it && it.qty));
    if (!code || !isFinite(q) || q <= 0) return;
    qtyByCode[code] = Math.min(MAX_QTY, (qtyByCode[code] || 0) + q);
  });
  var codes = Object.keys(qtyByCode);
  if (!codes.length) return { items: [], cups: 0, teapots: 0, total: 0 };
  var rows = await sql`SELECT code, name, category, price, kind FROM menu_items WHERE code = ANY(${codes}) AND visible`;
  if (rows.length !== codes.length) return { error: 'Некоторых позиций уже нет в меню. Обновите страницу.' };
  var ov = await getMenuOverrides();
  var byCode = {};
  rows.forEach(function (r) { byCode[r.code] = r; });
  var items = [], cups = 0, teapots = 0, total = 0;
  codes.forEach(function (code) {
    var r = byCode[code], qty = qtyByCode[code];
    items.push({ code: r.code, name: orderItemName(r.name, ov.names[r.code]), qty: qty, price: r.price, kind: r.kind });
    if (r.kind === 'cup') cups += qty;
    if (r.kind === 'teapot') teapots += qty;
    total += qty * r.price;
  });
  return { items: items, cups: Math.min(cups, 99), teapots: Math.min(teapots, 99), total: total };
}

// Свои названия, заданные в «Настройки → Меню». Хранятся отдельно от позиций кассы
// (в settings под ключами menu_names и menu_groups как JSON), поэтому повторная загрузка
// меню из кассы их не затирает. names: { code: название }, groups: { группа кассы: название }.
var VAR_RE = /[\s,]+(šolja|čajnik|ceremonija)\s*$/iu;
var SIZE_RE = /\s*\(\s*(\d+)\s*ml\s*\)\s*$/i;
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
// Название позиции для заказа: своё название + вариант («чашка», «чайник», «церемония», «250 мл»), если он есть.
export function orderItemName(raw, title) {
  if (!title) return raw;
  var ru = { 'šolja': 'чашка', 'čajnik': 'чайник', 'ceremonija': 'церемония' };
  var m = VAR_RE.exec(raw);
  if (m) return VAR_RE.test(title) ? title : title + ' (' + (ru[m[1].toLowerCase()] || m[1]) + ')';
  m = SIZE_RE.exec(raw);
  if (m) return SIZE_RE.test(title) ? title : title + ' (' + m[1] + ' мл)';
  return title;
}
