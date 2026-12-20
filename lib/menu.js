import { sql } from './db';
import { MAX_QTY } from './orders';

// Превращает то, что прислал клиент ([{code, qty}]), в позиции заказа по актуальному меню:
// название, цена и «чашка/чайник» берутся из базы, а не от клиента.
// Маленькая и большая порция одного напитка — разные позиции кассы со своими кодами и ценами,
// поэтому выбор порции — это просто выбор кода.
// Возвращает { items, cups, teapots, total } или { error }.
// prev — позиции заказа до правки: при редактировании позиция, которой уже нет в меню,
// остаётся в заказе со своими прежними названием и ценой.
export async function buildOrderItems(raw, prev) {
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
  var ov = await getMenuOverrides();
  // «код~teapot» — чайник, которого нет в кассе: цена задана в админке (см. withTeapots).
  var dbCodes = codes.map(function (c) { return c.split(TEAPOT_SUFFIX)[0]; }).filter(function (c, i, a) { return a.indexOf(c) === i; });
  var dbRows = await sql`SELECT code, name, group_name, category, price, kind FROM menu_items WHERE visible`;
  var rows = withTeapots(dbRows, ov).filter(function (r) { return codes.indexOf(r.code) !== -1; });
  var old = {};
  (Array.isArray(prev) ? prev : []).forEach(function (it) { if (it && it.code) old[it.code] = it; });
  var found = {};
  rows.forEach(function (r) { found[r.code] = true; });
  var missing = codes.filter(function (c) { return !found[c]; });
  if (missing.some(function (c) { return !old[c]; }) || !dbCodes.length) return { error: 'Некоторых позиций уже нет в меню. Обновите страницу.' };
  // Для «… (250ml)» / «… (500ml)» нужно знать соседние порции, чтобы назвать порцию маленькой или большой.
  var sizes = sizeClasses(dbRows);
  var byCode = {};
  rows.forEach(function (r) { byCode[r.code] = r; });
  var items = [], cups = 0, teapots = 0, total = 0;
  codes.forEach(function (code) {
    var r = byCode[code], qty = qtyByCode[code];
    if (!r) {
      var o = old[code], kind = String(o.kind || '').slice(0, 20);
      var price = Math.max(0, Math.floor(Number(o.price) || 0));
      items.push({ code: String(code), name: String(o.name || code).slice(0, 120), qty: qty, price: price, kind: kind });
      if (kind === 'cup') cups += qty;
      if (kind === 'teapot') teapots += qty;
      total += qty * price;
      return;
    }
    items.push({ code: r.code, name: orderItemName(r.name, ov.names[r.pair_of || r.code], sizes), qty: qty, price: r.price, kind: r.kind });
    if (r.kind === 'cup') cups += qty;
    if (r.kind === 'teapot') teapots += qty;
    total += qty * r.price;
  });
  return { items: items, cups: Math.min(cups, 99), teapots: Math.min(teapots, 99), total: total };
}

// Позиции, добавленные в «Настройки → Меню» (их нет в кассе), получают код «app-…».
// Повторная загрузка меню из кассы (scripts/menu_to_sql.py) их не удаляет.
export var APP_PREFIX = 'app-';
export function isAppItem(code) {
  return String(code || '').indexOf(APP_PREFIX) === 0;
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
  var rows = await sql`SELECT key, value FROM settings WHERE key IN ('menu_names', 'menu_groups', 'menu_teapots')`;
  var out = { names: {}, groups: {}, teapots: Object.assign({}, DEFAULT_TEAPOTS) };
  rows.forEach(function (r) {
    if (r.key === 'menu_names') out.names = parseMap(r.value);
    if (r.key === 'menu_groups') out.groups = parseMap(r.value);
    if (r.key === 'menu_teapots') Object.assign(out.teapots, parseMap(r.value));
  });
  return out;
}

// Чайник для чая, у которого в кассе есть только чашка. Цену задаёт администратор
// в «Настройки → Меню»; хранится в settings под ключом menu_teapots: { код чашки: цена }.
// В меню такой чайник — отдельная позиция с кодом «код~teapot», рядом с чашкой.
export var TEAPOT_SUFFIX = '~teapot';
// Цены чайников из печатного меню (декабрь 2026), код чашки в кассе → цена чайника.
// Админка может поменять или убрать (0) любую из них.
var DEFAULT_TEAPOTS = {
  '102': 350,   // Zeleni čaj Gunpowder — «Просто зелёный чай»
  '100': 350,   // Crni čaj Cejlon — «Просто чёрный чай»
  '1001': 600,  // Bai mu dan
  '139': 450,   // Zeleni čaj od jasmina
  '10020': 600, // Long Jing
  '111': 600,   // Te Guan Jin
  '1004': 600,  // Dian Hong
  '119': 600,   // Da Hun Pao
  '122': 600,   // Lapsang Souchong
  '114': 600,   // Puer (spremljen) — «Пуэр»
  '117': 650,   // Puer (kuvan) — «Пуэр методом варки»
  '141': 900,   // Gaba Oolong
  '125': 800,   // Milky Oolong
  '104': 350,   // Kamilica
  '109': 450,   // Heljdin čaj
  '127': 400,   // Biljna Mešavina — «Травяной чай»
};
export function canHaveTeapot(r) {
  var g = String(r.group_name || '').trim();
  return r.category === 'drinks' && r.kind === 'cup' && (g === 'Čaj bez dodataka' || g === 'Šolja' || g === 'Čajnik') &&
    !SIZE_RE.test(r.name) && !/[\s,]+(čajnik|ceremonija)\s*$/iu.test(r.name);
}
export async function saveTeapotPrice(code, price) {
  var cur = (await getMenuOverrides()).teapots;
  var p = Math.round(Number(price));
  // 0 — «чайника нет» (в том числе для цены из печатного меню).
  cur[code] = isFinite(p) && p > 0 && p <= 100000 ? p : 0;
  var value = JSON.stringify(cur);
  await sql`
    INSERT INTO settings (key, value) VALUES ('menu_teapots', ${value})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `;
}
// Добавляет чайники из menu_teapots после их чашек. Если в кассе уже появился свой «… čajnik»
// для этого чая, берётся он, а цена из админки не используется.
// Позиции кассы, которые владелец убрал из меню приложения насовсем (повторная загрузка
// меню из кассы их не вернёт). 1006 — Mlečni Crni čaj.
var REMOVED_CODES = ['1006'];
export function withTeapots(rows, ov) {
  rows = rows.filter(function (r) { return REMOVED_CODES.indexOf(r.code) === -1; });
  // Большая порция по объёму («… (500ml)» при наличии «… (250ml)») подписана «чайник» —
  // и в карту лояльности она засчитывается как чайник (если в базе стоит «чашка»).
  var sizes = sizeClasses(rows);
  rows = rows.map(function (r) {
    return r.kind === 'cup' && sizes[r.name.toLowerCase()] === 'чайник' ? Object.assign({}, r, { kind: 'teapot' }) : r;
  });
  var real = {};
  rows.forEach(function (r) {
    if (r.visible !== false && /[\s,]+čajnik\s*$/iu.test(r.name)) real[r.name.replace(VAR_RE, '').trim().toLowerCase()] = true;
  });
  var out = [];
  rows.forEach(function (r) {
    var price = ov.teapots[r.code];
    var base = r.name.replace(VAR_RE, '').trim();
    var ok = price && canHaveTeapot(r) && !real[base.toLowerCase()];
    if (ok) r = Object.assign({}, r, { has_teapot: true });
    out.push(r);
    if (ok && r.visible !== false) {
      out.push({ code: r.code + TEAPOT_SUFFIX, name: base + ' čajnik', group_name: r.group_name, category: r.category,
        price: Number(price), kind: 'teapot', pair_of: r.code, visible: true });
    }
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
    var nm = ov.names[r.pair_of || r.code];
    if (nm) o.title = nm;
    if (ov.groups[r.group_name]) o.group_title = ov.groups[r.group_name];
    return o;
  });
}
// Порции одного напитка по объёму: { 'masala čaj (250ml)': 'чашка', ... } — как в окне заказа:
// меньшая — чашка, большая — чайник.
function sizeClasses(rows) {
  var byBase = {};
  rows.forEach(function (r) {
    var m = SIZE_RE.exec(r.name);
    if (!m) return;
    var base = r.name.replace(SIZE_RE, '').trim().toLowerCase();
    (byBase[base] = byBase[base] || []).push({ name: r.name, ml: Number(m[1]) });
  });
  var out = {};
  Object.keys(byBase).forEach(function (b) {
    var list = byBase[b].sort(function (x, y) { return x.ml - y.ml; });
    if (list.length < 2) return;
    list.forEach(function (x, i) {
      out[x.name.toLowerCase()] = i === 0 ? 'чашка' : i === list.length - 1 ? 'чайник' : x.ml + ' мл';
    });
  });
  return out;
}
// Название позиции для заказа: своё название (или название из кассы) + вариант
// («чашка», «чайник», «церемония»). Объём в название не пишем.
export function orderItemName(raw, title, sizes) {
  var ru = { 'šolja': 'чашка', 'čajnik': 'чайник', 'ceremonija': 'церемония' };
  var m = SIZE_RE.exec(raw);
  if (m) {
    var base = (title || raw).replace(SIZE_RE, '').trim();
    var size = (sizes && sizes[raw.toLowerCase()]) || m[1] + ' мл';
    return base + ' (' + size + ')';
  }
  if (!title) return raw;
  m = VAR_RE.exec(raw);
  if (m) return VAR_RE.test(title) ? title : title + ' (' + (ru[m[1].toLowerCase()] || m[1]) + ')';
  return title;
}
