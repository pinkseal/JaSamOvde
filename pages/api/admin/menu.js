import { sql } from '../../../lib/db';
import { getSession } from '../../../lib/session';
import { requireAdmin, logActivity } from '../../../lib/activity';
import { friendlyDbError } from '../../../lib/dbhint';
import { getMenuOverrides, applyMenuOverrides, saveMenuOverride, withTeapots, saveTeapotPrice, canHaveTeapot, APP_PREFIX, isAppItem } from '../../../lib/menu';

async function adminList() {
  var rows = await sql`SELECT code, name, group_name, category, price, kind, visible FROM menu_items ORDER BY sort, name`;
  var ov = await getMenuOverrides();
  return applyMenuOverrides(withTeapots(rows, ov), ov).map(function (r) {
    if (isAppItem(r.code)) r = Object.assign({ app: true }, r);
    return r.pair_of || !canHaveTeapot(r) ? r : Object.assign({ can_teapot: true }, r);
  });
}

var CATS = ['drinks', 'desserts', 'loose'];
// Поля позиции, добавленной в приложении: { name, group, category, price, kind }.
function readItem(b) {
  var name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  var group = String(b.group || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  var category = CATS.indexOf(b.category) !== -1 ? b.category : '';
  var price = Math.round(Number(b.price));
  var kind = category === 'drinks' && ['cup', 'teapot', 'none'].indexOf(b.kind) !== -1 ? b.kind : 'none';
  if (!name) return { error: 'Укажите название' };
  if (!category) return { error: 'Выберите раздел меню' };
  if (!group) return { error: 'Укажите группу' };
  if (!isFinite(price) || price < 0 || price > 100000) return { error: 'Укажите цену числом' };
  return { name: name, group: group, category: category, price: price, kind: kind };
}
function newAppCode() {
  return APP_PREFIX + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
}

// Меню в админке: все позиции (в т.ч. скрытые); POST — добавить свою позицию (её нет в кассе,
// код «app-…», повторная загрузка меню из кассы её не трогает); PUT { code, visible?, kind? } — скрыть/показать
// позицию или поменять, что она засчитывает в карту лояльности; PUT { edit: код, ... } — изменить свою позицию;
// DELETE ?code=app-… — удалить свою позицию; DELETE без кода — удалить все скрытые позиции кассы.
export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    if (!(await requireAdmin(session.uid))) return res.status(403).json({ error: 'Доступно только администратору' });

    if (req.method === 'GET') {
      return res.status(200).json(await adminList());
    }

    if (req.method === 'POST') {
      var it = readItem(req.body || {});
      if (it.error) return res.status(400).json({ error: it.error });
      // В конец своей группы (или в конец меню, если группа новая).
      var mx = await sql`SELECT COALESCE(MAX(sort), 0) AS s FROM menu_items WHERE group_name = ${it.group}`;
      var sort = Number(mx[0] && mx[0].s) || 0;
      if (!sort) {
        var all = await sql`SELECT COALESCE(MAX(sort), 0) AS s FROM menu_items`;
        sort = (Number(all[0] && all[0].s) || 0) + 1000;
      }
      var newCode = newAppCode();
      await sql`
        INSERT INTO menu_items (code, name, group_name, category, price, kind, sort)
        VALUES (${newCode}, ${it.name}, ${it.group}, ${it.category}, ${it.price}, ${it.kind}, ${sort})
      `;
      await logActivity(session.uid, 'menu_add', 'Позиция меню добавлена: «' + it.name + '», ' + it.price + ' дин.');
      return res.status(200).json(await adminList());
    }

    if (req.method === 'PUT') {
      var b = req.body || {};
      // Изменить позицию, добавленную в приложении: { edit: код, name, group, category, price, kind }.
      if (b.edit) {
        var ec = String(b.edit).slice(0, 20);
        if (!isAppItem(ec)) return res.status(400).json({ error: 'Позиции из кассы меняются в кассе' });
        var ei = readItem(b);
        if (ei.error) return res.status(400).json({ error: ei.error });
        var up = await sql`
          UPDATE menu_items SET name = ${ei.name}, group_name = ${ei.group}, category = ${ei.category},
            price = ${ei.price}, kind = ${ei.kind}
          WHERE code = ${ec} RETURNING code
        `;
        if (!up[0]) return res.status(404).json({ error: 'Позиция не найдена' });
        await logActivity(session.uid, 'menu_edit', 'Позиция меню изменена: «' + ei.name + '», ' + ei.price + ' дин.');
        return res.status(200).json(await adminList());
      }
      // Своё название: { rename: 'item', codes: [...], name } или { rename: 'group', group, name }.
      // Пустое name возвращает название из кассы.
      if (b.rename === 'item' || b.rename === 'group') {
        var keys = b.rename === 'group' ? [String(b.group || '')] : (Array.isArray(b.codes) ? b.codes.slice(0, 10) : []);
        if (!keys.length || !keys[0]) return res.status(400).json({ error: 'Не хватает позиции' });
        await saveMenuOverride(b.rename, keys, b.name);
        await logActivity(session.uid, 'menu_rename', (b.rename === 'group' ? 'Группа меню «' : 'Позиция меню «') + keys[0] + '» → ' + (String(b.name || '').trim() || 'как в кассе'));
        return res.status(200).json(await adminList());
      }
      // Чайник для чая, у которого в кассе только чашка: { teapot: код чашки, price } (пустая цена — убрать).
      if (b.teapot) {
        var tc = String(b.teapot).slice(0, 20);
        var cup = await sql`SELECT code, name, group_name, category, kind FROM menu_items WHERE code = ${tc}`;
        if (!cup[0] || !canHaveTeapot(cup[0])) return res.status(400).json({ error: 'Для этой позиции чайник добавить нельзя' });
        await saveTeapotPrice(tc, b.price);
        await logActivity(session.uid, 'menu_teapot', 'Чайник для «' + cup[0].name + '»: ' + (Number(b.price) > 0 ? Math.round(Number(b.price)) + ' дин.' : 'убран'));
        return res.status(200).json(await adminList());
      }
      var code = String(b.code || '');
      if (!code) return res.status(400).json({ error: 'Не хватает кода позиции' });
      if (typeof b.visible === 'boolean') await sql`UPDATE menu_items SET visible = ${b.visible} WHERE code = ${code}`;
      if (['cup', 'teapot', 'none'].indexOf(b.kind) !== -1) await sql`UPDATE menu_items SET kind = ${b.kind} WHERE code = ${code}`;
      var r = await sql`SELECT code, name, group_name, category, price, kind, visible FROM menu_items WHERE code = ${code}`;
      if (!r[0]) return res.status(404).json({ error: 'Позиция не найдена' });
      return res.status(200).json(applyMenuOverrides(r, await getMenuOverrides())[0]);
    }

    // DELETE — удалить все скрытые позиции (старые выгрузки кассы). Заказы хранят состав в jsonb,
    // поэтому старые заказы от этого не меняются.
    if (req.method === 'DELETE') {
      var dc = String((req.query && req.query.code) || '').slice(0, 20);
      if (dc) {
        if (!isAppItem(dc)) return res.status(400).json({ error: 'Удалить можно только позицию, добавленную в приложении' });
        var gone = await sql`DELETE FROM menu_items WHERE code = ${dc} RETURNING name`;
        if (!gone[0]) return res.status(404).json({ error: 'Позиция не найдена' });
        await logActivity(session.uid, 'menu_delete', 'Позиция меню удалена: «' + gone[0].name + '»');
        return res.status(200).json(await adminList());
      }
      // Свои позиции (app-…) сюда не попадают: их удаляют по одной.
      var del = await sql`DELETE FROM menu_items WHERE NOT visible AND code NOT LIKE ${APP_PREFIX + '%'} RETURNING code`;
      await logActivity(session.uid, 'menu_purge', 'Удалено скрытых позиций меню: ' + del.length);
      return res.status(200).json({ deleted: del.length });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('admin/menu error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
