// Общие данные о заведении для публичных страниц (/menu, /events) и их разметки schema.org.
// Часы и адрес продублированы в public/index.html (JSON-LD и статический текст) и public/llms.txt:
// если они меняются, поправьте во всех трёх местах.
export var SITE = 'https://www.sealkia.space';
export var VENUE = {
  '@type': 'CafeOrCoffeeShop',
  '@id': SITE + '/#cafe',
  name: 'Seal&Tea',
  url: SITE + '/',
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Masarikova 18',
    postalCode: '21000',
    addressLocality: 'Novi Sad',
    addressCountry: 'RS',
  },
};
export var ADDRESS = 'Masarikova 18, Novi Sad';
export var HOURS = 'Mon–Fri 16:00–22:30 · Sat–Sun 11:00–22:30';

// Смещение часового пояса Белграда (+01:00 зимой, +02:00 летом) для даты 'YYYY-MM-DD'.
export function belgradeOffset(date) {
  try {
    var d = new Date(date + 'T12:00:00Z');
    var part = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Belgrade', timeZoneName: 'shortOffset' })
      .formatToParts(d).find(function (p) { return p.type === 'timeZoneName'; });
    var m = /GMT([+-])(\d{1,2})/.exec(part ? part.value : '');
    if (m) return m[1] + (m[2].length < 2 ? '0' : '') + m[2] + ':00';
  } catch (e) {}
  return '+01:00';
}
