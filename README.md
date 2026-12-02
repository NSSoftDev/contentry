# Contentry

**Headless CMS с GraphQL API: модели контента, мультиязычные записи, медиатека, история версий и вебхуки.**
Стек: **Next.js · GraphQL · MongoDB**. Проект из портфолио [NSSoftDev](https://nssoftdev.com).

🔗 **Живое демо:** https://nssoftdev.com/demos/contentry/

Демо — это статическая сборка той же админки. CMS-движок и GraphQL-схема работают прямо в браузере, данные хранятся в `localStorage`. Можно:
- редактировать и публиковать записи;
- менять модели;
- выполнять запросы в Playground.

Вход: `elena@contentry.io` / `contentry-demo`.

![Записи](screenshots/01-entries.png)

## Возможности

- **Конструктор моделей.**
  - 12 типов полей: текст, Markdown, UID, число, boolean, дата, список, медиа, ссылка (1:N и N:N), JSON, компонент, гео.
  - Флаги «обязательное», «локализуемое», «уникальное».
  - Порядок полей меняется перетаскиванием; есть схема связей и экспорт в JSON Schema.
- **GraphQL API генерируется из моделей.** Для модели `article` появляются:
  - запросы `articles(locale, where, orderBy, first, skip)`, `article(id | slug)`, `articlesCount`;
  - мутации `createArticle`, `updateArticle`, `publishArticle`;
  - типизированные `ArticleInput`, `ArticleWhere`, `ArticleOrderBy` и перечисления.

  Схема пересобирается при каждом изменении моделей или локалей.
- **Мультиязычность.**
  - У каждого поля можно включить перевод.
  - Язык выбирается аргументом `locale`.
  - Если перевода нет, отдаётся основная локаль (`fallback`).
- **Жизненный цикл записи.**
  - Статусы: черновик → ревью → запланировано → опубликовано.
  - API отдаёт опубликованный снимок, а редакторы тем временем правят рабочую копию; есть отметка «есть изменения».
  - Черновики доступны через `preview: true`.
- **История версий.** Каждое сохранение — новая версия, к любой можно вернуться одним кликом.
- **Защита от потери правок.** Оптимистическая блокировка (`expectedVersion`): чужое сохранение не перезапишется молча.
- **Связи через DataLoader.** Список из 20 статей с авторами и категориями — один пакетный запрос к базе вместо 40 (без N+1, покрыто тестом).
- **Медиатека.** Загрузка, размеры, alt-тексты, счётчик использования. Картинки вставляются в Markdown как `media:<id>`.
- **Вебхуки.**
  - События: публикация, снятие, удаление, загрузка файла.
  - Можно фильтровать по моделям.
  - Подпись `X-Contentry-Signature: sha256=HMAC(secret, body)`, журнал доставок и тестовая отправка.
  - Защита от SSRF: внутренние адреса запрещены.
- **GraphQL Playground.**
  - Подсветка синтаксиса, переменные, заголовки, время и размер ответа.
  - Обозреватель схемы по introspection и готовые примеры.
- **Доступ.**
  - Токен пользователя открывает Management API.
  - Delivery-токен даёт сайту доступ на чтение опубликованного.
  - Пароли хранятся как scrypt, токены подписаны HMAC.

![Редактор записи](screenshots/02-editor.png)

## Архитектура

```
src/core/          движок CMS — не зависит от Next.js и базы, работает в Node.js и в браузере
  fields.js        типы полей: валидация, нормализация, JSON Schema
  models.js        модели: правила, зарезервированные имена, связи
  entries.js       локали, обязательные поля, заголовки, поиск
  service.js       бизнес-логика: записи, публикация, версии, планировщик, медиа, вебхуки
  schema.js        генерация GraphQL-схемы из моделей (Content API + Management API)
  execute.js       выполнение запроса: аутентификация, кэш схемы, DataLoader, ошибки
  repo/memory.js   хранилище в памяти (демо и тесты)
  repo/mongo.js    хранилище MongoDB (официальный драйвер)
  seed.js          демо-проект «Корпоративный сайт»
src/server/        auth (scrypt, HMAC-токены) и общий сервис для route handlers
src/app/           админка на Next.js App Router + /api/graphql и /api/media/:id
src/client/        клиент API, демо-движок в браузере, редакторы полей, компоненты
test/              node:test — ядро, сервис, GraphQL и контракт хранилища
```

Один и тот же `CmsService` работает:
- на сервере — с `MongoRepo`;
- в браузере (демо) — с `MemoryRepo`.

Оба хранилища проходят общий набор тестов (`test/repo-contract.js`). В CI он выполняется на настоящем MongoDB.

![Конструктор модели](screenshots/03-content-model.png)

## Примеры запросов

```graphql
query ArticlesByLocale($locale: Locale!) {
  articles(locale: $locale, first: 3, orderBy: publishedAt_DESC) {
    title
    slug
    publishedAt
    author { name avatar { url } }
    categories { name }
    seo { metaTitle }
    bodyHtml
  }
}
```

```bash
curl https://cms.example.com/api/graphql \
  -H "Authorization: Bearer $DELIVERY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"{ page(slug: \"privacy\", locale: EN) { title } }"}'
```

![GraphQL Playground](screenshots/04-graphql-playground.png)

## Запуск

```bash
npm install
npm run dev                                   # без MONGO_URL — хранилище в памяти, демо-данные создаются сами
MONGO_URL=mongodb://localhost:27017 npm run dev
MONGO_URL=mongodb://localhost:27017 npm run seed   # пересоздать демо-проект в MongoDB
```

Docker (MongoDB + приложение):

```bash
docker compose up --build    # http://localhost:3000
```

Тесты и сборки:

```bash
npm test                              # MONGO_URL=… дополнительно прогоняет контракт на MongoDB
npm run build                         # сервер (standalone)
npm run build:demo                    # статическое демо → out/
```

| Переменная | Назначение |
|---|---|
| `MONGO_URL`, `MONGO_DB` | подключение к MongoDB (без них — хранилище в памяти) |
| `TOKEN_SECRET` | ключ подписи токенов (обязателен в production) |
| `WEBHOOKS_ALLOW_PRIVATE=1` | разрешить вебхуки на внутренние адреса (локальная разработка) |
| `NEXT_PUBLIC_BASE_PATH` | префикс пути, если админка живёт не в корне |

## Лицензия

MIT © Nikolay Savosin / NSSoftDev
