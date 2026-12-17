-- МИГРАЦИЯ №4: меню из кассы для заказов. Выполните в Neon (Query), КАЖДУЮ команду ОТДЕЛЬНО,
-- затем выполните файл migrate_v4_menu.sql (это одна большая команда со всеми позициями меню).
-- Повторный запуск безопасен.

CREATE TABLE IF NOT EXISTS menu_items (
  code        text PRIMARY KEY,          -- код товара в кассе (Šifra)
  name        text NOT NULL,
  group_name  text NOT NULL DEFAULT '',  -- группа в кассе (Naziv grupe)
  category    text NOT NULL,             -- 'drinks' | 'desserts' | 'loose' (рассыпной чай)
  price       integer NOT NULL DEFAULT 0, -- цена в динарах
  kind        text NOT NULL DEFAULT 'none', -- что засчитывается в карту: 'cup' | 'teapot' | 'none'
  visible     boolean NOT NULL DEFAULT true,
  sort        integer NOT NULL DEFAULT 0
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS total integer NOT NULL DEFAULT 0;
