-- МИГРАЦИЯ №3: заказы. Выполните в Neon (Query), КАЖДУЮ команду ОТДЕЛЬНО.
-- Нужна один раз для базы, где уже выполнены schema.sql, migrate_admin.sql и migrate_v2.sql.

CREATE TABLE IF NOT EXISTS orders (
  id          text PRIMARY KEY,
  account_id  text REFERENCES accounts(id) ON DELETE SET NULL, -- кабинет гостя; NULL — гость без кабинета
  guest_name  text NOT NULL,             -- логин гостя или имя, которое ввёл администратор
  cups        integer NOT NULL DEFAULT 0,
  teapots     integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT '',  -- что именно заказали (сорт чая и т.п.)
  status      text NOT NULL DEFAULT 'new', -- 'new' | 'paid' | 'cancelled'
  source      text NOT NULL DEFAULT 'guest', -- 'guest' (из приложения) | 'admin' (за стойкой)
  created_at  timestamptz NOT NULL DEFAULT now(),
  paid_at     timestamptz,
  paid_by     text                       -- id администратора, отметившего оплату
);

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, created_at);

CREATE INDEX IF NOT EXISTS orders_account_idx ON orders (account_id, created_at);
