"""Превращает выгрузку товаров из кассы (products.xlsx) в SQL для таблицы menu_items.

Запуск:  python3 scripts/menu_to_sql.py products.xlsx > migrate_menu.sql
Потом выполните получившийся файл в Neon (Query) — это одна команда.

Повторный запуск с новой выгрузкой обновит названия, группы и цены и покажет все позиции
из таблицы, но сохранит отметку «чашка/чайник», если администратор менял её в приложении.
Новые позиции добавятся. Позиции, которых нет в новой таблице, скрываются (вторая команда
в файле) — в истории заказов они останутся, а вернуть их можно в админке.
Позиции, добавленные только в приложение (код начинается с «app-», например «Пирог от Яны»),
этот DELETE не трогает.
"""
import sys
import openpyxl

# Группы кассы → раздел меню в заказах. Группы, которых здесь нет (например «Umetnost» —
# сувениры и посуда), в меню заказов не попадают.
DRINKS = {
    'Čaj sa voćem', 'Čaj sa mlekom', 'Čaj bez dodataka', 'Čajnik', 'Šolja', 'Hladan čaj',
    'Kombuha', 'Letnji meni', 'Zimski meni', 'Haloween', 'Posebno serviranje', 'Dodaci',
}
DESSERTS = {'Slatkiše'}
LOOSE = {'Listovi čaj'}
# В новогоднем боксе чайные наборы — к рассыпному чаю, пряники — к десертам.
BOX_GROUP = 'Box  Nova godina'
# Позиции, убранные из меню приложения (их же пропускает lib/menu.js): 1006 — Mlečni Crni čaj.
REMOVED_CODES = {'1006'}


def category(group, name):
    g = group.strip()
    if g in DRINKS:
        return 'drinks'
    if g in DESSERTS:
        return 'desserts'
    if g in LOOSE:
        return 'loose'
    if group == BOX_GROUP:
        return 'loose' if name.lower().startswith('box') else 'desserts'
    return None


def kind(cat, group, name):
    """Что засчитывается в карту лояльности: cup — чашка, teapot — чайник, none — ничего."""
    if cat != 'drinks' or group.strip() == 'Dodaci':
        return 'none'
    n = name.lower()
    if 'čajnik' in n or 'ceremonij' in n or 'set za čajnu' in n or group.strip() == 'Čajnik':
        return 'teapot'
    return 'cup'


def q(s):
    return "'" + str(s).replace("'", "''") + "'"


def main(path):
    ws = openpyxl.load_workbook(path, data_only=True).active
    rows = list(ws.iter_rows(values_only=True))
    head = [str(h or '').strip() for h in rows[0]]
    ix = {h: i for i, h in enumerate(head)}
    values = []
    codes = []
    sort = 0
    for r in rows[1:]:
        code = str(r[ix['Šifra']] or '').strip()
        name = ' '.join(str(r[ix['Naziv']] or '').split())
        group = str(r[ix['Naziv grupe']] or '')
        price = r[ix['Cena']]
        if not code or not name or code in REMOVED_CODES:
            continue
        cat = category(group, name)
        if not cat:
            continue
        sort += 1
        codes.append(code)
        values.append('(%s, %s, %s, %s, %d, %s, %d)' % (
            q(code), q(name), q(' '.join(group.split())), q(cat), int(round(float(price or 0))), q(kind(cat, group, name)), sort))
    print('-- Меню из кассы: %d позиций. Две команды: сначала INSERT (до первой «;»), потом DELETE.' % len(values))
    print('INSERT INTO menu_items (code, name, group_name, category, price, kind, sort) VALUES')
    print(',\n'.join(values))
    print('ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, group_name = EXCLUDED.group_name,')
    print('  category = EXCLUDED.category, price = EXCLUDED.price, sort = EXCLUDED.sort, visible = true;')
    print()
    print('-- Удалить позиции, которых больше нет в таблице из кассы (старые заказы не меняются: состав хранится в самом заказе):')
    # «app-…» — позиции, которых нет в кассе и которые добавлены только в приложение: их не удаляем.
    print("DELETE FROM menu_items WHERE code NOT LIKE 'app-%%' AND code NOT IN (%s);" % ', '.join(q(c) for c in codes))


if __name__ == '__main__':
    main(sys.argv[1])
