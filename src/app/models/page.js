'use client';
import Link from 'next/link';
import { Shell, useProject } from '../../client/components/Shell.js';
import { plural } from '../../client/components/ui.js';
import { IconPlus, IconLayers, IconLink } from '../../client/components/Icons.js';

function Models() {
  const { models } = useProject();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Модели контента</h1>
          <p>Структура данных проекта. Из каждой модели автоматически генерируются типы, запросы и мутации GraphQL.</p>
        </div>
        <Link href="/models/edit/?new=1" className="btn btn-primary">
          <IconPlus /> Создать модель
        </Link>
      </header>
      <div className="model-cards">
        {models.map((m) => {
          const refs = m.fields.filter((f) => f.type === 'reference').length;
          return (
            <Link key={m.apiId} href={`/models/edit/?apiId=${m.apiId}`} className="model-card" data-model={m.apiId}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="model-dot" style={{ background: m.color }}>
                  <IconLayers size={18} />
                </span>
                <div>
                  <h3>{m.name}</h3>
                  <code className="muted" style={{ fontSize: 12.5 }}>
                    {m.apiId} · {m.graphqlType}
                  </code>
                </div>
              </div>
              <div className="meta">
                <span>
                  {m.fields.length} {plural(m.fields.length, ['поле', 'поля', 'полей'])}
                </span>
                <span>
                  {m.entryCount} {plural(m.entryCount, ['запись', 'записи', 'записей'])}
                </span>
                {refs > 0 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <IconLink size={13} /> {refs}
                  </span>
                )}
              </div>
              <code className="muted" style={{ fontSize: 12 }}>
                query {'{'} {m.pluralId} {'{'} … {'}'} {'}'}
              </code>
            </Link>
          );
        })}
      </div>
    </>
  );
}

export default function ModelsPage() {
  return (
    <Shell>
      <Models />
    </Shell>
  );
}
