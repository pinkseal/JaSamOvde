-- МИГРАЦИЯ №3: заказы и эвенты. Выполните в Neon (Query), КАЖДУЮ команду ОТДЕЛЬНО.
-- Нужна один раз для базы, где уже выполнены schema.sql, migrate_admin.sql и migrate_v2.sql.
-- Повторный запуск безопасен (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS orders (
  id          text PRIMARY KEY,
  account_id  text REFERENCES accounts(id) ON DELETE SET NULL, -- кабинет гостя; NULL — гость без кабинета
  guest_name  text NOT NULL,             -- логин гостя или имя, которое ввёл администратор
  cups        integer NOT NULL DEFAULT 0,
  teapots     integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT '',  -- что именно заказали (сорт чая и т.п.)
  status      text NOT NULL DEFAULT 'new', -- 'new' (ждёт решения) | 'queued' (в очереди на готовку) | 'done' (готов) | 'rejected' | 'cancelled'
  source      text NOT NULL DEFAULT 'guest', -- 'guest' (из приложения) | 'admin' (за стойкой)
  created_at  timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,               -- когда принят в очередь
  paid_at     timestamptz,               -- когда отмечена оплата (тогда же зачисляются чашки и чайники)
  paid_by     text                       -- id администратора, отметившего оплату
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_at timestamptz;

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, created_at);

CREATE INDEX IF NOT EXISTS orders_account_idx ON orders (account_id, created_at);

CREATE TABLE IF NOT EXISTS events (
  id          text PRIMARY KEY,
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',  -- краткое описание
  date        text NOT NULL,             -- 'YYYY-MM-DD'
  time        text NOT NULL,             -- 'HH:MM'
  link        text NOT NULL DEFAULT '',  -- ссылка на полный анонс (Telegram и т.п.)
  status      text NOT NULL DEFAULT 'approved', -- 'approved' | 'pending' (предложен гостем) | 'rejected'
  created_by  text REFERENCES accounts(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS events_date_idx ON events (status, date);

CREATE TABLE IF NOT EXISTS event_signups (
  event_id    text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  account_id  text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, account_id)
);
