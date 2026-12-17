-- Запустите этот файл один раз в Query-вкладке вашей базы данных
-- (Vercel → Storage → ваша база, или сразу в Neon → Query), КАЖДУЮ команду отдельно —
-- некоторые SQL-консоли (в т.ч. Neon) не разрешают выполнять несколько команд за раз.
-- Это полная схема для НОВОЙ базы. Если база уже существует — используйте migrate_admin.sql,
-- migrate_v2.sql, migrate_v3.sql и migrate_v4.sql вместо этого файла.
-- Меню из кассы загружается отдельно: migrate_v4_menu.sql.

CREATE TABLE IF NOT EXISTS accounts (
  id          text PRIMARY KEY,          -- нормализованный логин (латиница/цифры/._-)
  username    text NOT NULL,             -- логин как ввёл пользователь
  pass_hash   text NOT NULL,             -- bcrypt-хеш пароля
  nick        text NOT NULL,             -- анонимный ник, который видят другие
  emoji       text NOT NULL,             -- аватар-эмодзи
  loyalty     integer NOT NULL DEFAULT 0, -- счётчик чашек (бесплатная каждая 10-я)
  teapots     integer NOT NULL DEFAULT 0, -- счётчик чайников (бесплатный каждый 8-й)
  is_admin    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS presence (
  id    text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  zone  text NOT NULL,                   -- 'top' | 'middle' | 'basement'
  mood  text NOT NULL,                   -- 'open' | 'games' | 'company' | 'quiet'
  at    timestamptz NOT NULL             -- когда отметились (не обновляется при смене этажа)
);

CREATE TABLE IF NOT EXISTS invites (
  id          text PRIMARY KEY,
  uid         text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  text        text NOT NULL,
  date        text NOT NULL,             -- 'YYYY-MM-DD'
  time        text NOT NULL,             -- 'HH:MM'
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS comments (
  id          text PRIMARY KEY,
  invite_id   text NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
  uid         text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  text        text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comments_invite_idx ON comments (invite_id);

CREATE TABLE IF NOT EXISTS activity (
  id          text PRIMARY KEY,
  account_id  text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind        text NOT NULL,             -- 'checkin' | 'leave' | 'invite' | 'comment' | 'loyalty'
  detail      text,
  at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS activity_at_idx ON activity (at);

CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,               -- 'hours' (расписание) | 'menu_image' | 'schedule_image' | 'zone_img_top' | 'zone_img_middle' | 'zone_img_basement'
  value text
);

CREATE TABLE IF NOT EXISTS announcements (
  id          text PRIMARY KEY,
  title       text NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id          text PRIMARY KEY,
  account_id  text REFERENCES accounts(id) ON DELETE SET NULL, -- кабинет гостя; NULL — гость без кабинета
  guest_name  text NOT NULL,             -- логин гостя или имя, которое ввёл администратор
  cups        integer NOT NULL DEFAULT 0,
  teapots     integer NOT NULL DEFAULT 0,
  note        text NOT NULL DEFAULT '',  -- комментарий к заказу
  items       jsonb NOT NULL DEFAULT '[]'::jsonb, -- позиции из меню: [{code, name, qty, price, kind}]
  total       integer NOT NULL DEFAULT 0, -- сумма в динарах
  status      text NOT NULL DEFAULT 'new', -- 'new' (ждёт решения) | 'queued' (в очереди на готовку) | 'done' (готов) | 'rejected' | 'cancelled'
  source      text NOT NULL DEFAULT 'guest', -- 'guest' (из приложения) | 'admin' (за стойкой)
  created_at  timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,               -- когда принят в очередь
  paid_at     timestamptz,               -- когда отмечена оплата (тогда же зачисляются чашки и чайники)
  paid_by     text                       -- id администратора, отметившего оплату
);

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
