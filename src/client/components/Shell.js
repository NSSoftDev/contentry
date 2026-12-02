'use client';
/**
 * App shell: auth gate, sidebar navigation and the project context
 * (current user, project settings, models and counters) shared by all pages.
 */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { gql, getToken, setToken, IS_DEMO } from '../api.js';
import { Avatar, Spinner, grouped } from './ui.js';
import { IconDb, IconDoc, IconImage, IconLayers, IconCode, IconZap, IconGlobe, IconSettings, IconLogout } from './Icons.js';

const ProjectContext = createContext(null);
export const useProject = () => useContext(ProjectContext);

const PROJECT_QUERY = `{
  me { id name email role color }
  project { name defaultLocale fallback deliveryToken locales { code name enumValue isDefault } }
  models { apiId pluralId name color titleField fields entryCount graphqlType }
  stats { entries models locales media byModel byStatus }
}`;

const NAV = [
  { label: 'Контент', items: [
    { href: '/entries/', icon: IconDoc, text: 'Записи', count: (s) => s?.entries },
    { href: '/media/', icon: IconImage, text: 'Медиа', count: (s) => s?.media },
    { href: '/models/', icon: IconLayers, text: 'Модели', count: (s) => s?.models },
  ] },
  { label: 'Разработка', items: [
    { href: '/graphql/', icon: IconCode, text: 'GraphQL' },
    { href: '/webhooks/', icon: IconZap, text: 'Вебхуки' },
    { href: '/locales/', icon: IconGlobe, text: 'Локали' },
    { href: '/settings/', icon: IconSettings, text: 'Настройки' },
  ] },
];

export function Shell({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ctx, setCtx] = useState(null);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const data = await gql(PROJECT_QUERY);
      if (!data.me) throw new Error('unauthenticated');
      setCtx(data);
    } catch (e) {
      if (e.code === 'UNAUTHENTICATED' || e.message === 'unauthenticated') {
        setToken(null);
        router.replace('/login/');
      } else setError(e);
    }
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/login/');
      return undefined;
    }
    refresh();
    const onLogout = () => router.replace('/login/');
    window.addEventListener('contentry:logout', onLogout);
    return () => window.removeEventListener('contentry:logout', onLogout);
  }, [refresh, router]);

  if (error) return <div className="main"><div className="error-box">Не удалось загрузить проект: {error.message}</div></div>;
  if (!ctx) return <Spinner />;

  const isActive = (href) => pathname?.startsWith(href.replace(/\/$/, ''));
  const value = { ...ctx, refresh, localeCodes: ctx.project.locales.map((l) => l.code), modelsById: Object.fromEntries(ctx.models.map((m) => [m.apiId, m])) };

  return (
    <ProjectContext.Provider value={value}>
      <div className="shell">
        <aside className="side">
          <Link href="/entries/" className="brand">
            <span className="brand-logo">
              <IconDb size={17} />
            </span>
            Contentry
          </Link>
          {NAV.map((group) => (
            <nav key={group.label} aria-label={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) => (
                <Link key={item.href} href={item.href} className={`nav-link${isActive(item.href) ? ' is-active' : ''}`}>
                  <item.icon size={18} /> {item.text}
                  {item.count && <span className="nav-count">{grouped(item.count(ctx.stats))}</span>}
                </Link>
              ))}
            </nav>
          ))}
          <div className="side-bottom">
            <div className="project-card">
              <small>Проект</small>
              <b>{ctx.project.name}</b>
              <span className="locs">
                {ctx.project.locales.map((l) => (
                  <span key={l.code} className={`loc${l.isDefault ? ' is-on' : ''}`} title={l.name}>
                    {l.code.toUpperCase()}
                  </span>
                ))}
              </span>
            </div>
            <div className="user-row">
              <Avatar user={ctx.me} size={30} />
              <span>
                {ctx.me.name}
                <small>{ctx.me.role === 'admin' ? 'Администратор' : 'Редактор'}</small>
              </span>
              <button
                type="button"
                className="icon-btn"
                title="Выйти"
                onClick={() => {
                  setToken(null);
                  router.replace('/login/');
                }}
              >
                <IconLogout size={17} />
              </button>
            </div>
          </div>
        </aside>
        <main className="main">
          {IS_DEMO && (
            <div className="demo-ribbon">
              <b>Демо:</b> CMS-движок и GraphQL работают прямо в браузере, данные хранятся в localStorage. Код —{' '}
              <a href="https://github.com/NSSoftDev/contentry" target="_blank" rel="noopener noreferrer" style={{ color: '#67e8f9' }}>
                github.com/NSSoftDev/contentry
              </a>
            </div>
          )}
          {children}
        </main>
      </div>
    </ProjectContext.Provider>
  );
}
