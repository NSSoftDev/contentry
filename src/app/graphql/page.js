'use client';
/**
 * GraphQL Playground: query / variables / headers editors, timing and size of the
 * response, a schema explorer from introspection and ready-made example queries.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getIntrospectionQuery } from 'graphql';
import { Shell, useProject } from '../../client/components/Shell.js';
import { rawRequest, endpointUrl, IS_DEMO, getToken } from '../../client/api.js';
import { CodeEditor } from '../../client/components/CodeEditor.js';
import { Dropdown, fileSize } from '../../client/components/ui.js';
import { IconPlay, IconSearch, IconDoc, IconBack } from '../../client/components/Icons.js';

const PRESETS = [
  {
    name: 'Статьи по локали',
    query: `query ArticlesByLocale($locale: Locale!) {
  articles(locale: $locale, first: 3,
    orderBy: publishedAt_DESC) {
    title
    slug
    publishedAt
    author { name avatar { url } }
    categories { name }
    seo { metaTitle }
  }
}`,
    variables: { locale: 'RU' },
  },
  {
    name: 'Одна запись на четырёх языках',
    query: `query Localized($slug: String!) {
  ru: page(slug: $slug, locale: RU) { title }
  en: page(slug: $slug, locale: EN) { title }
  uz: page(slug: $slug, locale: UZ) { title }
  de: page(slug: $slug, locale: DE) { title }
}`,
    variables: { slug: 'privacy' },
  },
  {
    name: 'Тарифы с фильтром',
    query: `query Plans {
  products(where: { featured: true }, locale: EN) {
    name
    price
    currency
    features
    image { url width height }
  }
  productsCount
}`,
    variables: {},
  },
  {
    name: 'Кейсы с геоданными',
    query: `query Cases {
  caseStudies(orderBy: title_ASC) {
    title
    client
    industry
    result
    location { lat lng }
  }
}`,
    variables: {},
  },
  {
    name: 'Черновики (preview)',
    query: `# Нужен токен пользователя — подставлен во вкладке Headers
query Drafts {
  articles(preview: true, where: { status: DRAFT }) {
    title
    status
    updatedAt
  }
}`,
    variables: {},
    user: true,
  },
  {
    name: 'Создать статью (мутация)',
    query: `mutation CreateArticle($data: ArticleInput!) {
  createArticle(data: $data, locale: RU) {
    id
    title
    slug
    status
  }
}`,
    variables: { data: { title: 'Статья из Playground', body: '## Привет\n\nСоздано через GraphQL.' } },
    user: true,
  },
];

const typeString = (t) => (t.kind === 'NON_NULL' ? `${typeString(t.ofType)}!` : t.kind === 'LIST' ? `[${typeString(t.ofType)}]` : t.name);
const baseType = (t) => (t.ofType ? baseType(t.ofType) : t);

function Playground() {
  const { project, models } = useProject();
  const [query, setQuery] = useState(PRESETS[0].query);
  const [variables, setVariables] = useState(JSON.stringify(PRESETS[0].variables, null, 2));
  const [headers, setHeaders] = useState(() => JSON.stringify({ Authorization: `Bearer ${project.deliveryToken}` }, null, 2));
  const [tab, setTab] = useState('query');
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [schema, setSchema] = useState(null);
  const [filter, setFilter] = useState('');
  const [openType, setOpenType] = useState(null);

  const run = useCallback(async () => {
    setRunning(true);
    try {
      const vars = variables.trim() ? JSON.parse(variables) : undefined;
      const hdrs = headers.trim() ? JSON.parse(headers) : {};
      const res = await rawRequest({ query, variables: vars, headers: hdrs });
      setResult(res);
    } catch (e) {
      setResult({ status: 0, body: { errors: [{ message: `Variables/Headers: ${e.message}` }] }, ms: 0, bytes: 0 });
    } finally {
      setRunning(false);
    }
  }, [query, variables, headers]);

  useEffect(() => {
    rawRequest({ query: getIntrospectionQuery(), headers: { Authorization: `Bearer ${getToken()}` } }).then((r) => setSchema(r.body.data?.__schema || null));
  }, [models]);

  const groups = useMemo(() => {
    if (!schema) return null;
    const modelTypes = new Set(models.map((m) => m.graphqlType));
    const q = filter.trim().toLowerCase();
    const match = (n) => !q || n.toLowerCase().includes(q);
    const types = schema.types.filter((t) => !t.name.startsWith('__') && !['String', 'Int', 'Float', 'Boolean', 'ID', 'Query', 'Mutation'].includes(t.name));
    const queryType = schema.types.find((t) => t.name === 'Query');
    const mutationType = schema.types.find((t) => t.name === 'Mutation');
    return {
      content: types.filter((t) => modelTypes.has(t.name) && match(t.name)),
      enums: types.filter((t) => t.kind === 'ENUM' && match(t.name)),
      other: types.filter((t) => !modelTypes.has(t.name) && t.kind === 'OBJECT' && match(t.name)),
      queries: (queryType?.fields || []).filter((f) => match(f.name)),
      mutations: (mutationType?.fields || []).filter((f) => match(f.name)),
      byName: Object.fromEntries(schema.types.map((t) => [t.name, t])),
    };
  }, [schema, filter, models]);

  function preset(p) {
    setQuery(p.query);
    setVariables(JSON.stringify(p.variables, null, 2));
    setHeaders(JSON.stringify({ Authorization: `Bearer ${p.user ? getToken() : project.deliveryToken}` }, null, 2));
    setTab('query');
    setResult(null);
  }

  /** Inserts an example operation for a root field, selecting its scalar fields. */
  function insertExample(field, op) {
    const t = baseType(field.type);
    const obj = groups.byName[t.name];
    const scalars = obj?.fields ? obj.fields.filter((f) => ['SCALAR', 'ENUM'].includes(baseType(f.type).kind)).slice(0, 6).map((f) => `    ${f.name}`) : [];
    const required = field.args.filter((a) => a.type.kind === 'NON_NULL');
    const args = required.length ? `(${required.map((a) => `${a.name}: $${a.name}`).join(', ')})` : '';
    const decl = required.length ? `(${required.map((a) => `$${a.name}: ${typeString(a.type)}`).join(', ')})` : '';
    setQuery(`${op} Example${decl} {\n  ${field.name}${args}${scalars.length ? ` {\n${scalars.join('\n')}\n  }` : ''}\n}`);
    setVariables(JSON.stringify(Object.fromEntries(required.map((a) => [a.name, null])), null, 2));
    setTab('query');
  }

  const body = result ? JSON.stringify(result.body, null, 2) : '';
  const ok = result && result.status === 200 && !result.body.errors;

  return (
    <>
      <header className="page-head" style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <h1>GraphQL Playground</h1>
          <span className="online-pill">
            <i /> endpoint online
          </span>
        </div>
        <div className="page-actions">
          <Dropdown
            trigger={({ toggle }) => (
              <button type="button" className="btn" onClick={toggle} data-testid="presets">
                <IconDoc /> Примеры
              </button>
            )}
          >
            {PRESETS.map((p) => (
              <button key={p.name} type="button" onClick={() => preset(p)}>
                {p.name}
              </button>
            ))}
          </Dropdown>
          <span className="endpoint" title={IS_DEMO ? 'В демо запросы выполняет тот же GraphQL-движок прямо в браузере' : 'POST JSON { query, variables }'}>
            {endpointUrl()}
          </span>
          <button type="button" className="btn btn-primary" onClick={run} disabled={running} data-testid="run">
            <IconPlay size={15} /> {running ? 'Выполняется…' : 'Выполнить'}
          </button>
        </div>
      </header>

      <div className="pg">
        <section className="panel pg-pane">
          <div className="pg-tabs" role="tablist">
            {[
              ['query', 'Query'],
              ['variables', 'Variables'],
              ['headers', 'Headers'],
            ].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={`pg-tab${tab === k ? ' is-active' : ''}`} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
            <span className="pg-status">Ctrl+Enter</span>
          </div>
          {tab === 'query' && <CodeEditor value={query} onChange={setQuery} onRun={run} label="GraphQL-запрос" />}
          {tab === 'variables' && <CodeEditor value={variables} onChange={setVariables} language="json" onRun={run} label="Переменные" />}
          {tab === 'headers' && <CodeEditor value={headers} onChange={setHeaders} language="json" onRun={run} label="Заголовки" />}
        </section>

        <section className="panel pg-pane">
          <div className="pg-tabs">
            <span className="pg-tab is-active">Ответ</span>
            {result && (
              <span className="pg-status">
                <b className={ok ? '' : 'is-err'}>{result.status ? `${result.status} ${ok ? 'OK' : 'ERROR'}` : 'ERROR'}</b>
                {Math.round(result.ms)} мс · {fileSize(result.bytes)}
              </span>
            )}
          </div>
          {result ? (
            <CodeEditor value={body} readOnly language="json" />
          ) : (
            <div className="empty" style={{ margin: 'auto' }}>
              Нажмите «Выполнить» или Ctrl+Enter
            </div>
          )}
        </section>

        <section className="panel pg-pane">
          <div style={{ padding: '18px 16px 8px' }}>
            <h2 className="panel-title" style={{ marginBottom: 12 }}>
              Схема
            </h2>
            <label className="search-box">
              <IconSearch />
              <input className="input" style={{ width: '100%', height: 38 }} placeholder="Поиск типов" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </label>
          </div>
          <div className="schema-list">
            {!groups && <div className="empty">Загрузка схемы…</div>}
            {groups && openType && groups.byName[openType] && (
              <>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpenType(null)} style={{ margin: '6px 0' }}>
                  <IconBack size={15} /> {openType}
                </button>
                {(groups.byName[openType].fields || []).map((f) => (
                  <button key={f.name} type="button" className="schema-item" onClick={() => groups.byName[baseType(f.type).name]?.fields && setOpenType(baseType(f.type).name)}>
                    {f.name} <small>{typeString(f.type)}</small>
                  </button>
                ))}
                {(groups.byName[openType].enumValues || []).map((v) => (
                  <div key={v.name} className="schema-item">
                    {v.name}
                  </div>
                ))}
                {(groups.byName[openType].inputFields || []).map((f) => (
                  <div key={f.name} className="schema-item">
                    {f.name} <small>{typeString(f.type)}</small>
                  </div>
                ))}
              </>
            )}
            {groups && !openType && (
              <>
                <div className="schema-group">Типы контента</div>
                {groups.content.map((t) => (
                  <button key={t.name} type="button" className="schema-item" onClick={() => setOpenType(t.name)}>
                    {t.name} <small>type</small>
                  </button>
                ))}
                <div className="schema-group">Query</div>
                {groups.queries.slice(0, 40).map((f) => (
                  <button key={f.name} type="button" className="schema-item" onClick={() => insertExample(f, 'query')} title="Вставить пример запроса">
                    {f.name} <small>{typeString(f.type)}</small>
                  </button>
                ))}
                <div className="schema-group">Mutation</div>
                {groups.mutations.slice(0, 40).map((f) => (
                  <button key={f.name} type="button" className="schema-item" onClick={() => insertExample(f, 'mutation')} title="Вставить пример мутации">
                    {f.name} <small>mutation</small>
                  </button>
                ))}
                <div className="schema-group">Перечисления</div>
                {groups.enums.map((t) => (
                  <button key={t.name} type="button" className="schema-item" onClick={() => setOpenType(t.name)}>
                    {t.name} <small>enum</small>
                  </button>
                ))}
                <div className="schema-group">Служебные типы</div>
                {groups.other.map((t) => (
                  <button key={t.name} type="button" className="schema-item" onClick={() => setOpenType(t.name)}>
                    {t.name} <small>type</small>
                  </button>
                ))}
              </>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

export default function GraphQLPage() {
  return (
    <Shell>
      <Playground />
    </Shell>
  );
}
