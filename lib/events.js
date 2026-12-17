// Общие проверки полей эвента (и для админа, и для гостей).
export function cleanEvent(body) {
  body = body || {};
  var title = String(body.title || '').trim().slice(0, 100);
  var description = String(body.description || '').trim().slice(0, 600);
  var date = String(body.date || '').trim();
  var time = String(body.time || '').trim();
  var link = String(body.link || '').trim().slice(0, 500);
  if (!title) return { error: 'Укажите название эвента' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { error: 'Некорректная дата или время' };
  if (link && !/^https?:\/\/[^\s]+$/i.test(link)) return { error: 'Ссылка должна начинаться с http:// или https://' };
  return { title: title, description: description, date: date, time: time, link: link };
}

// Эвенты, которые ещё не прошли (с запасом в сутки, чтобы вечерний эвент не пропал до полуночи по UTC).
export function minDate() {
  var d = new Date(Date.now() - 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
