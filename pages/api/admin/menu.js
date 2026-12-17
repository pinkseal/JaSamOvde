import { sql } from '../../../lib/db';
import { getSession } from '../../../lib/session';
import { requireAdmin, logActivity } from '../../../lib/activity';
import { friendlyDbError } from '../../../lib/dbhint';
import { getMenuOverrides, applyMenuOverrides, saveMenuOverride } from '../../../lib/menu';

// Меню в админке: все позиции (в т.ч. скрытые); PUT { code, visible?, kind? } — скрыть/показать
// позицию или поменять, что она засчитывает в карту лояльности; DELETE — удалить все скрытые.
export default async function handler(req, res) {
  try {
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    if (!(await requireAdmin(session.uid))) return res.status(403).json({ error: 'Доступно только администратору' });

    if (req.method === 'GET') {
      var rows = await sql`SELECT code, name, group_name, category, price, kind, visible FROM menu_items ORDER BY sort, name`;
      return res.status(200).json(applyMenuOverrides(rows, await getMenuOverrides()));
    }

    if (req.method === 'PUT') {
      var b = req.body || {};
      // Своё название: { rename: 'item', codes: [...], name } или { rename: 'group', group, name }.
      // Пустое name возвращает название из кассы.
      if (b.rename === 'item' || b.rename === 'group') {
        var keys = b.rename === 'group' ? [String(b.group || '')] : (Array.isArray(b.codes) ? b.codes.slice(0, 10) : []);
        if (!keys.length || !keys[0]) return res.status(400).json({ error: 'Не хватает позиции' });
        await saveMenuOverride(b.rename, keys, b.name);
        await logActivity(session.uid, 'menu_rename', (b.rename === 'group' ? 'Группа меню «' : 'Позиция меню «') + keys[0] + '» → ' + (String(b.name || '').trim() || 'как в кассе'));
        var all = await sql`SELECT code, name, group_name, category, price, kind, visible FROM menu_items ORDER BY sort, name`;
        return res.status(200).json(applyMenuOverrides(all, await getMenuOverrides()));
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
      var del = await sql`DELETE FROM menu_items WHERE NOT visible RETURNING code`;
      await logActivity(session.uid, 'menu_purge', 'Удалено скрытых позиций меню: ' + del.length);
      return res.status(200).json({ deleted: del.length });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('admin/menu error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
