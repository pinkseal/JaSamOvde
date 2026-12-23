import PublicPage from '../components/PublicPage';
import { SITE, VENUE } from '../lib/venue';

// Публичное меню с ценами (без входа) — для поисковиков, карт и ИИ-ассистентов.
// Берётся из той же таблицы menu_items, что и меню заказа, со своими названиями из админки.
var CATS = [
  { id: 'drinks', title: 'Drinks · Pića · Напитки' },
  { id: 'desserts', title: 'Desserts · Deserti · Десерты' },
  { id: 'loose', title: 'Loose-leaf tea to take home · Čaj na meru · Чай на развес' },
];
var VAR_RE = /[\s,]+(šolja|čajnik|ceremonija)\s*$/iu;
var SIZE_RE = /\s*\(\s*(\d+)\s*ml\s*\)\s*$/i;
var VAR_LABEL = { 'šolja': 'cup', 'čajnik': 'teapot', 'ceremonija': 'tea ceremony' };

function buildMenu(rows) {
  var cats = {};
  rows.forEach(function (r) {
    var raw = String(r.name || '');
    var variant = '';
    var m = VAR_RE.exec(raw);
    if (m) variant = VAR_LABEL[m[1].toLowerCase()] || m[1];
    else if ((m = SIZE_RE.exec(raw))) variant = m[1] + ' ml';
    var name = String(r.title || raw).replace(VAR_RE, '').replace(SIZE_RE, '').trim();
    if (!name) return;
    var group = String(r.group_title || r.group_name || '').trim();
    var cat = (cats[r.category] = cats[r.category] || { groups: [], byGroup: {} });
    var g = cat.byGroup[group];
    if (!g) { g = cat.byGroup[group] = { name: group, items: [], byName: {} }; cat.groups.push(g); }
    var key = name.toLowerCase();
    var it = g.byName[key];
    if (!it) { it = g.byName[key] = { name: name, prices: [] }; g.items.push(it); }
    it.prices.push({ variant: variant, price: Number(r.price) || 0 });
  });
  return CATS.filter(function (c) { return cats[c.id]; }).map(function (c) {
    return {
      id: c.id,
      title: c.title,
      groups: cats[c.id].groups.map(function (g) {
        return { name: g.name, items: g.items.map(function (it) { return { name: it.name, prices: it.prices }; }) };
      }),
    };
  });
}

export async function getServerSideProps({ res }) {
  res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
  try {
    // База подключается только на сервере во время запроса (не при сборке).
    var { sql } = await import('../lib/db');
    var { getMenuOverrides, applyMenuOverrides, withTeapots } = await import('../lib/menu');
    var rows = await sql`
      SELECT code, name, group_name, category, price, kind FROM menu_items
      WHERE visible ORDER BY sort, name
    `;
    var ov = await getMenuOverrides();
    return { props: { menu: buildMenu(applyMenuOverrides(withTeapots(rows, ov), ov)) } };
  } catch (e) {
    console.error('public menu error', e);
    return { props: { menu: [] } };
  }
}

function fmt(p) {
  return p.toLocaleString('sr-RS') + ' RSD';
}

export default function MenuPage({ menu }) {
  var jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Menu',
    '@id': SITE + '/menu#menu',
    name: 'Seal&Tea menu',
    url: SITE + '/menu',
    inLanguage: 'sr',
    mainEntityOfPage: SITE + '/menu',
    isPartOf: { '@id': VENUE['@id'] },
    hasMenuSection: menu.map(function (c) {
      return {
        '@type': 'MenuSection',
        name: c.title,
        hasMenuItem: [].concat.apply([], c.groups.map(function (g) {
          return g.items.map(function (it) {
            return {
              '@type': 'MenuItem',
              name: it.name,
              offers: it.prices.map(function (p) {
                return { '@type': 'Offer', price: p.price, priceCurrency: 'RSD', name: p.variant || undefined };
              }),
            };
          });
        })),
      };
    }),
  };
  return (
    <PublicPage
      path="/menu"
      title="Menu & prices · Seal&Tea tea house, Novi Sad"
      description="Seal&Tea tea house menu with prices in dinars: Chinese teas (oolong, pu-erh, white, green), tea ceremonies, herbal teas, desserts and loose-leaf tea. Masarikova 18, Novi Sad."
      jsonLd={jsonLd}
    >
      <h1 style={{ margin: '0 0 6px' }}>Menu · Meni · Меню</h1>
      <p className="pp-muted" style={{ marginTop: 0, color: '#4B5851' }}>
        Tea house Seal&amp;Tea, Novi Sad. Prices in Serbian dinars (RSD). Čajdžinica Seal&amp;Tea, cene u dinarima. Чайная Seal&amp;Tea, цены в динарах.
      </p>
      {menu.length === 0 ? <p>The menu is being updated. Meni se ažurira.</p> : null}
      {menu.map(function (c) {
        return (
          <section key={c.id} style={{ marginTop: 28 }}>
            <h2 style={{ fontSize: 22, marginBottom: 8 }}>{c.title}</h2>
            {c.groups.map(function (g) {
              return (
                <div key={g.name} className="pp-card" style={{ background: '#fff', border: '1px solid #DFE4E0', borderRadius: 16, padding: '10px 16px', marginBottom: 12 }}>
                  {g.name ? <h3 style={{ fontSize: 17, margin: '6px 0 8px' }}>{g.name}</h3> : null}
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                    {g.items.map(function (it) {
                      return (
                        <li key={it.name} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, padding: '5px 0' }}>
                          <span style={{ flex: '1 1 140px' }}>{it.name}</span>
                          <span style={{ marginLeft: 'auto', textAlign: 'right' }}>
                            {it.prices.map(function (p, i) {
                              return <span key={i} style={{ whiteSpace: 'nowrap' }}>{i ? ' · ' : ''}{p.variant ? p.variant + ' ' : ''}{fmt(p.price)}</span>;
                            })}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </section>
        );
      })}
    </PublicPage>
  );
}
