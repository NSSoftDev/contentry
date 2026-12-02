/**
 * Demo project "Корпоративный сайт": editors, locales, seven content models, ~55 entries
 * in up to four locales, generated cover images and webhooks.
 *
 * Everything is created through CmsService (not written to the repository directly), so
 * the seed exercises the same validation, versioning and derived data as real edits.
 */
import { randomHex } from './util.js';

export const DEMO_PASSWORD = 'contentry-demo';
export const DEMO_EMAIL = 'elena@contentry.io';

export const SEED_USERS = [
  { id: 'u_elena', name: 'Елена Пак', email: 'elena@contentry.io', role: 'admin', color: '#6366f1' },
  { id: 'u_dmitry', name: 'Дмитрий Смирнов', email: 'dmitry@contentry.io', role: 'editor', color: '#8b5cf6' },
  { id: 'u_anna', name: 'Анна Орлова', email: 'anna@contentry.io', role: 'editor', color: '#e0457b' },
  { id: 'u_timur', name: 'Тимур Ахмедов', email: 'timur@contentry.io', role: 'admin', color: '#10b981' },
  { id: 'u_oleg', name: 'Олег Юрьев', email: 'oleg@contentry.io', role: 'editor', color: '#ec4899' },
  { id: 'u_maria', name: 'Мария Лебедева', email: 'maria@contentry.io', role: 'editor', color: '#f59e0b' },
  { id: 'u_igor', name: 'Игорь Ким', email: 'igor@contentry.io', role: 'editor', color: '#06b6d4' },
];

const SEO = (localized = true) => ({
  apiId: 'seo',
  name: 'SEO',
  type: 'component',
  localized,
  fields: [
    { apiId: 'metaTitle', name: 'Meta title', type: 'text' },
    { apiId: 'metaDescription', name: 'Meta description', type: 'text' },
  ],
});

export const SEED_MODELS = [
  {
    apiId: 'article', pluralId: 'articles', name: 'Статья', color: '#4f8df9', titleField: 'title', description: 'Публикации блога',
    fields: [
      { apiId: 'title', name: 'Заголовок', type: 'text', required: true, localized: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
      { apiId: 'cover', name: 'Обложка', type: 'media', localized: true },
      { apiId: 'body', name: 'Содержимое', type: 'richText', required: true, localized: true },
      { apiId: 'author', name: 'Автор', type: 'reference', target: 'author' },
      { apiId: 'categories', name: 'Категории', type: 'reference', target: 'category', many: true },
      { apiId: 'publishDate', name: 'Дата публикации', type: 'date' },
      SEO(),
    ],
  },
  {
    apiId: 'page', pluralId: 'pages', name: 'Страница', color: '#e0457b', titleField: 'title', description: 'Статические страницы сайта',
    fields: [
      { apiId: 'title', name: 'Заголовок', type: 'text', required: true, localized: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
      { apiId: 'body', name: 'Содержимое', type: 'richText', localized: true },
      { apiId: 'showInMenu', name: 'Показывать в меню', type: 'boolean' },
      SEO(),
    ],
  },
  {
    apiId: 'product', pluralId: 'products', name: 'Продукт', color: '#10b981', titleField: 'name', description: 'Тарифы и продукты',
    fields: [
      { apiId: 'name', name: 'Название', type: 'text', required: true, localized: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
      { apiId: 'price', name: 'Цена', type: 'number', min: 0 },
      { apiId: 'currency', name: 'Валюта', type: 'enum', options: ['RUB', 'USD', 'UZS'] },
      { apiId: 'description', name: 'Описание', type: 'richText', localized: true },
      { apiId: 'image', name: 'Изображение', type: 'media' },
      { apiId: 'features', name: 'Возможности', type: 'json' },
      { apiId: 'featured', name: 'Хит продаж', type: 'boolean' },
    ],
  },
  {
    apiId: 'caseStudy', pluralId: 'caseStudies', name: 'Кейс', color: '#f59e0b', titleField: 'title', description: 'Истории клиентов',
    fields: [
      { apiId: 'title', name: 'Заголовок', type: 'text', required: true, localized: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
      { apiId: 'client', name: 'Клиент', type: 'text' },
      { apiId: 'industry', name: 'Отрасль', type: 'enum', options: ['RETAIL', 'FINTECH', 'LOGISTICS', 'MEDIA', 'EDTECH'] },
      { apiId: 'result', name: 'Результат', type: 'text', localized: true },
      { apiId: 'body', name: 'История', type: 'richText', localized: true },
      { apiId: 'cover', name: 'Обложка', type: 'media' },
      { apiId: 'location', name: 'Офис клиента', type: 'geo' },
    ],
  },
  {
    apiId: 'author', pluralId: 'authors', name: 'Автор', color: '#8b5cf6', titleField: 'name', description: 'Авторы публикаций',
    fields: [
      { apiId: 'name', name: 'Имя', type: 'text', required: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
      { apiId: 'role', name: 'Должность', type: 'text', localized: true },
      { apiId: 'bio', name: 'О себе', type: 'richText', localized: true },
      { apiId: 'avatar', name: 'Аватар', type: 'media' },
    ],
  },
  {
    apiId: 'category', pluralId: 'categories', name: 'Категория', color: '#06b6d4', titleField: 'name', description: 'Рубрики блога',
    fields: [
      { apiId: 'name', name: 'Название', type: 'text', required: true, localized: true },
      { apiId: 'slug', name: 'Slug', type: 'uid' },
    ],
  },
  {
    apiId: 'faq', pluralId: 'faqs', name: 'FAQ', color: '#ef4444', titleField: 'question', description: 'Вопросы и ответы',
    fields: [
      { apiId: 'question', name: 'Вопрос', type: 'text', required: true, localized: true },
      { apiId: 'answer', name: 'Ответ', type: 'richText', required: true, localized: true },
      { apiId: 'topic', name: 'Категория', type: 'reference', target: 'category' },
      { apiId: 'order', name: 'Порядок', type: 'number' },
    ],
  },
];

// ── Generated images ──────────────────────────────────────────────────────

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function wrapText(text, max) {
  const words = text.split(' ');
  const lines = [''];
  for (const w of words) {
    if ((lines[lines.length - 1] + ' ' + w).trim().length > max) lines.push(w);
    else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim();
  }
  return lines.slice(0, 3);
}

/** 1600×900 cover with a gradient, abstract shapes and the title. */
export function coverSvg(title, [c1, c2], label = '') {
  const lines = wrapText(title, 26);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<radialGradient id="r" cx=".8" cy=".2" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect width="1600" height="900" fill="url(#g)"/><rect width="1600" height="900" fill="url(#r)"/>
<circle cx="1320" cy="640" r="260" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="2"/>
<circle cx="1320" cy="640" r="170" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="2"/>
<rect x="1180" y="180" width="240" height="150" rx="22" fill="#fff" fill-opacity=".12"/>
${label ? `<text x="110" y="200" font-family="Inter,Arial,sans-serif" font-size="34" font-weight="600" fill="#fff" fill-opacity=".8" letter-spacing="4">${esc(label.toUpperCase())}</text>` : ''}
${lines.map((l, i) => `<text x="110" y="${330 + i * 96}" font-family="Inter,Arial,sans-serif" font-size="80" font-weight="800" fill="#fff">${esc(l)}</text>`).join('\n')}
</svg>`;
}

/** Square avatar with initials. */
export function avatarSvg(name, [c1, c2]) {
  const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<rect width="400" height="400" rx="200" fill="url(#g)"/>
<text x="200" y="236" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="128" font-weight="700" fill="#fff">${esc(initials)}</text></svg>`;
}

const toBase64 = (s) => (typeof Buffer !== 'undefined' ? Buffer.from(s, 'utf8').toString('base64') : btoa(unescape(encodeURIComponent(s))));

const PALETTE = [
  ['#2563eb', '#7c3aed'], ['#db2777', '#9333ea'], ['#059669', '#0891b2'], ['#ea580c', '#db2777'], ['#4f46e5', '#0ea5e9'],
  ['#be123c', '#7c2d12'], ['#0d9488', '#4338ca'], ['#9333ea', '#c026d3'], ['#ca8a04', '#ea580c'], ['#0284c7', '#4f46e5'],
];

// ── Content ───────────────────────────────────────────────────────────────

const API_BODY = `## Где мы теряли время

Профилирование показало, что 70% времени ответа уходило на N+1-запросы к базе. Мы перешли на \`DataLoader\` и пакетную выборку, а горячие данные вынесли в кэш.

> Медиана ответа снизилась с 420 до 105 мс без изменения инфраструктуры.

## Что сделали

1. Собрали трассировки самых медленных запросов.
2. Заменили последовательные выборки на пакетные через **DataLoader**.
3. Добавили кэш на уровне резолверов с инвалидацией по вебхуку публикации.

## Результат

- p50: **420 → 105 мс**
- p99: **1,9 с → 380 мс**
- нагрузка на базу снизилась в 3 раза

Подробности — в [документации GraphQL](https://graphql.org/learn/).`;

const ARTICLES = [
  { ru: 'Как мы ускорили API в 4 раза', en: 'How we made our API 4x faster', uz: 'API ni 4 marta tezlashtirdik', body: API_BODY, author: 0, cats: [0, 1], status: 'DRAFT', ago: 5, by: 'u_elena', publishedOnce: true },
  { ru: 'GraphQL против REST', en: 'GraphQL vs REST', author: 0, cats: [0], status: 'SCHEDULED', ago: 60 * 20, by: 'u_elena', inDays: 2 },
  { ru: 'Мультиязычный контент без боли', en: 'Painless multilingual content', uz: 'Ko‘p tilli kontent oson', de: 'Mehrsprachige Inhalte ohne Schmerz', author: 2, cats: [2], status: 'PUBLISHED', ago: 60 * 26, by: 'u_anna' },
  { ru: 'Вебхуки и мгновенная пересборка сайта', en: 'Webhooks and instant site rebuilds', author: 3, cats: [0, 3], status: 'PUBLISHED', ago: 60 * 50, by: 'u_timur' },
  { ru: 'Контент-модели: как не превратить CMS в свалку', en: 'Content models that stay clean', author: 1, cats: [2], status: 'REVIEW', ago: 60 * 30, by: 'u_dmitry' },
  { ru: 'Превью черновиков в Next.js', en: 'Draft previews in Next.js', author: 3, cats: [0], status: 'PUBLISHED', ago: 60 * 75, by: 'u_timur' },
  { ru: 'Медиатека: форматы, размеры и alt-тексты', en: 'Media library best practices', author: 5, cats: [4], status: 'PUBLISHED', ago: 60 * 98, by: 'u_maria' },
  { ru: 'История версий и откат за один клик', en: 'Version history and one-click rollback', author: 0, cats: [0], status: 'PUBLISHED', ago: 60 * 120, by: 'u_elena' },
  { ru: 'SEO для headless-сайтов', en: 'SEO for headless websites', uz: 'Headless saytlar uchun SEO', author: 4, cats: [3], status: 'PUBLISHED', ago: 60 * 150, by: 'u_oleg' },
  { ru: 'Как мы переехали с монолитной CMS', en: 'Leaving a monolithic CMS', author: 1, cats: [1], status: 'PUBLISHED', ago: 60 * 200, by: 'u_dmitry' },
  { ru: 'Роли и права редакторов', en: 'Editor roles and permissions', author: 6, cats: [2], status: 'DRAFT', ago: 60 * 240, by: 'u_igor' },
  { ru: 'Кэширование ответов GraphQL на CDN', en: 'Caching GraphQL responses at the CDN', author: 3, cats: [1, 3], status: 'PUBLISHED', ago: 60 * 300, by: 'u_timur' },
];

const genericBody = (title) => `## ${title}

Contentry хранит контент отдельно от сайта: редакторы работают в админке, а фронтенд получает данные через GraphQL API в нужной локали.

## Главное

- одна модель данных для сайта, приложения и рассылок;
- черновики, ревью и запланированные публикации;
- вебхуки пересобирают сайт сразу после публикации.

> Хорошая контент-модель экономит больше времени, чем любая оптимизация верстки.`;

const PAGES = [
  { ru: 'Главная страница', en: 'Home', uz: 'Bosh sahifa', de: 'Startseite', slug: 'home', status: 'DRAFT', ago: 60, by: 'u_dmitry', menu: true, changedAfterPublish: true },
  { ru: 'Политика конфиденциальности', en: 'Privacy policy', uz: 'Maxfiylik siyosati', de: 'Datenschutzerklärung', slug: 'privacy', status: 'PUBLISHED', ago: 60 * 48, by: 'u_oleg', menu: false },
  { ru: 'О компании', en: 'About us', uz: 'Kompaniya haqida', slug: 'about', status: 'PUBLISHED', ago: 60 * 70, by: 'u_anna', menu: true },
  { ru: 'Контакты', en: 'Contacts', uz: 'Aloqa', de: 'Kontakt', slug: 'contacts', status: 'PUBLISHED', ago: 60 * 90, by: 'u_anna', menu: true },
  { ru: 'Новогодняя акция 2027', slug: 'new-year-2027', status: 'DRAFT', ago: 60 * 96, by: 'u_igor', menu: false },
  { ru: 'Вакансии', en: 'Careers', slug: 'careers', status: 'PUBLISHED', ago: 60 * 130, by: 'u_maria', menu: true },
  { ru: 'Партнёрам', en: 'Partners', slug: 'partners', status: 'REVIEW', ago: 60 * 160, by: 'u_dmitry', menu: false },
];

const PRODUCTS = [
  { ru: 'Тариф Business', en: 'Business plan', price: 4900, cur: 'RUB', featured: true, status: 'PUBLISHED', ago: 180, by: 'u_anna', features: ['10 редакторов', '4 локали', 'Вебхуки', 'SLA 99,9%'] },
  { ru: 'Тариф Start', en: 'Start plan', price: 0, cur: 'RUB', status: 'PUBLISHED', ago: 60 * 30, by: 'u_anna', features: ['2 редактора', '1 локаль'] },
  { ru: 'Тариф Pro', en: 'Pro plan', uz: 'Pro tarifi', price: 1900, cur: 'RUB', status: 'PUBLISHED', ago: 60 * 40, by: 'u_anna', features: ['5 редакторов', '2 локали', 'Вебхуки'] },
  { ru: 'Тариф Enterprise', en: 'Enterprise plan', price: 990, cur: 'USD', status: 'PUBLISHED', ago: 60 * 55, by: 'u_timur', features: ['SSO', 'Аудит', 'Выделенный кластер'] },
  { ru: 'Пакет «Локализация»', en: 'Localization pack', price: 1200, cur: 'RUB', status: 'DRAFT', ago: 60 * 80, by: 'u_maria', features: ['+4 локали', 'Машинный перевод'] },
  { ru: 'Пакет «Медиа»', en: 'Media pack', price: 800, cur: 'RUB', status: 'PUBLISHED', ago: 60 * 110, by: 'u_maria', features: ['100 ГБ медиатеки', 'Ресайз на CDN'] },
  { ru: 'Тариф для стартапов', en: 'Startup plan', uz: 'Startaplar uchun tarif', price: 450000, cur: 'UZS', status: 'REVIEW', ago: 60 * 140, by: 'u_igor', features: ['3 редактора', '2 локали'] },
  { ru: 'Консалтинг по контент-моделям', en: 'Content modeling consulting', price: 150, cur: 'USD', status: 'PUBLISHED', ago: 60 * 190, by: 'u_oleg', features: ['Аудит', 'Воркшоп', 'Миграция'] },
];

const CASES = [
  { ru: 'Кейс: маркетплейс Nova', en: 'Case: Nova marketplace', de: 'Fallstudie: Nova Marktplatz', client: 'Nova Store', industry: 'RETAIL', result: 'Публикация карточек в 6 раз быстрее', status: 'REVIEW', ago: 60 * 24, by: 'u_timur', geo: { lat: 41.3111, lng: 69.2797 } },
  { ru: 'Кейс: медиа-холдинг Пульс', en: 'Case: Pulse media group', client: 'Пульс Медиа', industry: 'MEDIA', result: '40 изданий на одной CMS', status: 'PUBLISHED', ago: 60 * 60, by: 'u_anna', geo: { lat: 55.7558, lng: 37.6173 } },
  { ru: 'Кейс: финтех Metrica Pay', en: 'Case: Metrica Pay fintech', client: 'Metrica Pay', industry: 'FINTECH', result: 'Сайт на 4 языках за 3 недели', status: 'PUBLISHED', ago: 60 * 100, by: 'u_elena', geo: { lat: 43.2389, lng: 76.8897 } },
  { ru: 'Кейс: логистика Gatewise', en: 'Case: Gatewise logistics', client: 'Gatewise', industry: 'LOGISTICS', result: 'Каталог из 12 000 позиций', status: 'PUBLISHED', ago: 60 * 170, by: 'u_dmitry', geo: { lat: 59.9343, lng: 30.3351 } },
  { ru: 'Кейс: онлайн-школа Учи.Про', en: 'Case: Uchi.Pro online school', client: 'Учи.Про', industry: 'EDTECH', result: 'Курсы обновляются без разработчиков', status: 'DRAFT', ago: 60 * 210, by: 'u_igor', geo: { lat: 41.2995, lng: 69.2401 } },
];

const AUTHORS = [
  { name: 'Елена Пак', role: { ru: 'Техлид платформы', en: 'Platform tech lead' } },
  { name: 'Дмитрий Смирнов', role: { ru: 'Архитектор', en: 'Architect' } },
  { name: 'Анна Орлова', role: { ru: 'Продуктовый дизайнер', en: 'Product designer' } },
  { name: 'Тимур Ахмедов', role: { ru: 'Backend-разработчик', en: 'Backend engineer' } },
  { name: 'Олег Юрьев', role: { ru: 'SEO-специалист', en: 'SEO specialist' } },
  { name: 'Мария Лебедева', role: { ru: 'Контент-менеджер', en: 'Content manager' } },
  { name: 'Игорь Ким', role: { ru: 'Frontend-разработчик', en: 'Frontend engineer' } },
];

const CATEGORIES = [
  { ru: 'Engineering', en: 'Engineering' },
  { ru: 'Performance', en: 'Performance' },
  { ru: 'Контент', en: 'Content' },
  { ru: 'Маркетинг', en: 'Marketing' },
  { ru: 'Дизайн', en: 'Design' },
  { ru: 'Новости', en: 'News' },
];

const FAQS = [
  ['Что такое headless CMS?', 'What is a headless CMS?', 'CMS без встроенного сайта: контент хранится отдельно и отдаётся через **API** любому фронтенду.'],
  ['Какие языки поддерживаются?', 'Which languages are supported?', 'Любые: локали добавляются в настройках проекта. Для каждого поля можно включить перевод.'],
  ['Можно ли запланировать публикацию?', 'Can I schedule a publication?', 'Да — выберите статус «Запланировано» и дату. Запись опубликуется автоматически.'],
  ['Как сайт узнаёт о публикации?', 'How does the site learn about updates?', 'Через **вебхуки**: Contentry отправляет подписанный POST-запрос при каждом событии.'],
  ['Есть ли история изменений?', 'Is there a change history?', 'Каждое сохранение создаёт версию, к любой можно вернуться одним кликом.'],
  ['Как устроены права доступа?', 'How do permissions work?', 'Администраторы управляют моделями и настройками, редакторы — контентом.'],
  ['Где хранятся файлы?', 'Where are files stored?', 'В медиатеке проекта; в API у каждого файла есть URL, размеры и alt-текст.'],
  ['Можно ли получить черновик через API?', 'Can I fetch drafts via the API?', 'Да, с аргументом `preview: true` и токеном пользователя.'],
  ['Что будет при одновременном редактировании?', 'What about concurrent edits?', 'Contentry проверяет версию записи и не даст молча перезаписать чужие правки.'],
  ['Как перенести контент из другой CMS?', 'How to migrate from another CMS?', 'Через GraphQL-мутации `create…`: их легко вызвать из скрипта миграции.'],
];

/**
 * Creates the demo project through the service.
 * @param {import('./service.js').CmsService} service
 * @param {{ passwordHash: string, demo?: boolean, now?: number }} opts
 */
export async function seedProject(service, { passwordHash, demo = false, now = Date.now() }) {
  const repo = service.repo;
  const realNow = service.now;
  const at = (minutesAgo) => () => now - minutesAgo * 60000;
  const asUser = (id) => SEED_USERS.find((u) => u.id === id);
  const admin = { ...SEED_USERS[0] };

  await repo.saveSettings({
    project: { name: 'Корпоративный сайт' },
    locales: [
      { code: 'ru', name: 'Русский' },
      { code: 'en', name: 'English' },
      { code: 'uz', name: 'O‘zbek' },
      { code: 'de', name: 'Deutsch' },
    ],
    defaultLocale: 'ru',
    fallback: true,
    deliveryToken: `ctd_${randomHex(20)}`,
  });
  for (const u of SEED_USERS) await repo.insertUser({ ...u, passwordHash });

  service.now = at(60 * 24 * 30);
  // Referenced models must exist first; the display order is restored afterwards.
  const order = ['author', 'category', ...SEED_MODELS.map((m) => m.apiId).filter((id) => !['author', 'category'].includes(id))];
  for (const id of order) await service.saveModel(admin, SEED_MODELS.find((m) => m.apiId === id));
  for (const [position, m] of SEED_MODELS.entries()) await repo.updateModel(m.apiId, { ...(await repo.getModel(m.apiId)), position });

  const upload = async (name, svg, alt, by = admin) =>
    (await service.uploadMedia(by, { name, mime: 'image/svg+xml', data: demo ? `data:image/svg+xml;base64,${toBase64(svg)}` : toBase64(svg), width: name.startsWith('avatar') ? 400 : 1600, height: name.startsWith('avatar') ? 400 : 900, alt })).id;

  /** Creates an entry with RU data, adds other locales, then moves it to `status`. */
  async function make(model, ru, others, { status, ago, by, inDays, publishedOnce, changedAfterPublish }) {
    const user = asUser(by) || admin;
    service.now = at(ago + 90);
    let e = await service.createEntry(user, model, ru, { locale: 'ru' });
    for (const [loc, data] of Object.entries(others)) if (data && Object.keys(data).length) e = await service.updateEntry(user, e.id, data, { locale: loc });
    service.now = at(ago);
    if (status === 'PUBLISHED' || publishedOnce || changedAfterPublish) e = await service.publishEntry(user, e.id);
    if (publishedOnce || changedAfterPublish) {
      // Was live once, then taken down for rework: shows up as a draft with history.
      service.now = at(Math.max(ago - 1, 0));
      e = await service.unpublishEntry(user, e.id);
    }
    if (status === 'REVIEW') e = await service.updateEntry(user, e.id, {}, { status: 'REVIEW' });
    if (status === 'SCHEDULED') {
      service.now = () => now - ago * 60000;
      e = await service.updateEntry(user, e.id, {}, { status: 'SCHEDULED', scheduledAt: new Date(now + (inDays || 1) * 86400000).toISOString() });
    }
    return e;
  }

  // Authors and categories first (they are referenced).
  const authorIds = [];
  for (const [i, a] of AUTHORS.entries()) {
    service.now = at(60 * 24 * 20 - i);
    const avatar = await upload(`avatar-${i + 1}.svg`, avatarSvg(a.name, PALETTE[i % PALETTE.length]), a.name);
    const e = await make('author', { name: a.name, role: a.role.ru, bio: `${a.role.ru} в команде Contentry.`, avatar }, { en: { role: a.role.en, bio: `${a.role.en} at Contentry.` } }, { status: 'PUBLISHED', ago: 60 * 24 * 20 - i, by: 'u_elena' });
    authorIds.push(e.id);
  }
  const catIds = [];
  for (const [i, c] of CATEGORIES.entries()) {
    const e = await make('category', { name: c.ru }, { en: { name: c.en } }, { status: 'PUBLISHED', ago: 60 * 24 * 19 - i, by: 'u_elena' });
    catIds.push(e.id);
  }

  for (const [i, a] of ARTICLES.entries()) {
    service.now = at(a.ago + 120);
    const cover = await upload(`cover-${i + 1}.svg`, coverSvg(a.ru, PALETTE[i % PALETTE.length], 'Блог'), a.ru, asUser(a.by));
    const body = a.body || genericBody(a.ru);
    const ru = {
      title: a.ru,
      cover,
      body,
      author: authorIds[a.author],
      categories: a.cats.map((c) => catIds[c]),
      publishDate: new Date(now - a.ago * 60000 + (a.inDays || 0) * 86400000).toISOString(),
      seo: { metaTitle: `${a.ru} — блог Contentry`, metaDescription: i === 0 ? 'Как DataLoader и кэш сократили задержку API в 4 раза' : `Читайте: ${a.ru.toLowerCase()}` },
    };
    if (i === 0) ru.slug = 'api-4x-faster';
    const others = {};
    for (const loc of ['en', 'uz', 'de']) {
      if (!a[loc]) continue;
      others[loc] = { title: a[loc], body: `## ${a[loc]}\n\nThis article is available in ${loc.toUpperCase()}. Contentry serves each locale through the same GraphQL API.` };
      if (loc === 'en') others[loc].seo = { metaTitle: `${a[loc]} — Contentry blog` };
    }
    await make('article', ru, others, a);
  }

  for (const [i, p] of PAGES.entries()) {
    const others = {};
    for (const loc of ['en', 'uz', 'de']) if (p[loc]) others[loc] = { title: p[loc], body: `# ${p[loc]}\n\nLocalized page content.` };
    const e = await make('page', { title: p.ru, slug: p.slug, body: genericBody(p.ru), showInMenu: p.menu, seo: { metaTitle: p.ru } }, others, p);
    if (i === 0) {
      service.now = at(p.ago - 1);
      await service.updateEntry(asUser(p.by), e.id, { body: `${genericBody(p.ru)}\n\nНовый блок с тарифами.` }, { locale: 'ru' });
    }
  }

  for (const [i, p] of PRODUCTS.entries()) {
    service.now = at(p.ago + 120);
    const image = i < 4 ? await upload(`product-${i + 1}.svg`, coverSvg(p.ru, PALETTE[(i + 3) % PALETTE.length], 'Тариф'), p.ru) : undefined;
    const others = {};
    for (const loc of ['en', 'uz']) if (p[loc]) others[loc] = { name: p[loc], description: `${p[loc]}: ${p.features.length} features included.` };
    await make('product', { name: p.ru, price: p.price, currency: p.cur, description: `**${p.ru}** — ${p.features.join(', ')}.`, image, features: p.features, featured: Boolean(p.featured) }, others, p);
  }

  for (const [i, c] of CASES.entries()) {
    service.now = at(c.ago + 120);
    const cover = await upload(`case-${i + 1}.svg`, coverSvg(c.client, PALETTE[(i + 6) % PALETTE.length], 'Кейс'), c.client);
    const others = {};
    for (const loc of ['en', 'de']) if (c[loc]) others[loc] = { title: c[loc], result: c[loc] };
    await make('caseStudy', { title: c.ru, client: c.client, industry: c.industry, result: c.result, body: genericBody(c.ru), cover, location: c.geo }, others, c);
  }

  for (const [i, [q, qEn, a]] of FAQS.entries()) {
    await make('faq', { question: q, answer: a, topic: catIds[2], order: i + 1 }, { en: { question: qEn, answer: `Answer: ${qEn}` } }, { status: i === 9 ? 'DRAFT' : 'PUBLISHED', ago: 60 * 24 * 3 + i * 10, by: i % 2 ? 'u_maria' : 'u_anna' });
  }

  // Webhooks last, then two recent publications so the delivery log is not empty.
  service.now = at(60 * 24 * 10);
  await service.saveWebhook(admin, { name: 'Пересборка сайта', url: 'https://deploy.example.com/hooks/contentry-site', events: ['entry.publish', 'entry.unpublish', 'entry.delete'], enabled: demo });
  await service.saveWebhook(admin, { name: 'Сброс кэша CDN', url: 'https://cdn.example.com/purge/contentry', events: ['entry.publish', 'entry.update'], models: ['article', 'page'], enabled: demo });
  await service.saveWebhook(admin, { name: 'Slack #content', url: 'https://chat.example.com/hooks/content', events: ['entry.publish', 'media.upload'], enabled: false });
  if (demo) {
    const recent = await repo.queryEntries({ status: 'PUBLISHED', sort: { path: 'publishedAt', dir: -1 }, limit: 2 });
    for (const [i, e] of recent.items.entries()) {
      service.now = at(30 - i * 10);
      await service.publishEntry(asUser(e.updatedBy) || admin, e.id);
    }
  }
  await service.idle();
  service.now = realNow;
  return { users: SEED_USERS.length, models: SEED_MODELS.length, entries: (await repo.queryEntries({ limit: 0 })).total };
}
