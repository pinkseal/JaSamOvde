import { sql } from '../../lib/db';
import { getSession } from '../../lib/session';
import { friendlyDbError } from '../../lib/dbhint';
import { getMenuOverrides, applyMenuOverrides, withTeapots } from '../../lib/menu';

// Меню для заказа: видимые позиции из кассы (напитки, десерты, рассыпной чай).
export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    var session = await getSession(req, res);
    if (!session.uid) return res.status(401).json({ error: 'Не авторизован' });
    var rows = await sql`
      SELECT code, name, group_name, category, price, kind FROM menu_items
      WHERE visible ORDER BY sort, name
    `;
    var ov = await getMenuOverrides();
    return res.status(200).json(applyMenuOverrides(withTeapots(rows, ov), ov));
  } catch (e) {
    console.error('menu error', e);
    return res.status(500).json({ error: friendlyDbError(e) });
  }
}
