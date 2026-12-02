'use client';
/**
 * Lightweight code editor: a transparent <textarea> over a highlighted <pre>, with line
 * numbers. Tokenizers for GraphQL and JSON; no external editor dependency.
 */
import { Fragment, useMemo, useRef } from 'react';

const GQL_KEYWORDS = new Set(['query', 'mutation', 'subscription', 'fragment', 'on', 'true', 'false', 'null']);

export function tokenizeGraphQL(src) {
  const out = [];
  const re = /(#[^\n]*)|("(?:\\.|[^"\\])*")|(\$[A-Za-z_]\w*)|(-?\d+(?:\.\d+)?)|([A-Za-z_]\w*)|([{}()[\]:!,=@.]+)|(\s+)|(.)/g;
  let m;
  let prevKw = '';
  while ((m = re.exec(src))) {
    const [t, comment, str, variable, num, ident, punct] = m;
    if (comment) out.push(['comment', t]);
    else if (str) out.push(['str', t]);
    else if (variable) out.push(['var', t]);
    else if (num) out.push(['num', t]);
    else if (ident) {
      if (GQL_KEYWORDS.has(ident)) out.push(['kw', t]);
      else if (['query', 'mutation', 'fragment'].includes(prevKw)) out.push(['name', t]);
      else if (/^[A-Z][A-Z0-9_]+$/.test(ident)) out.push(['enum', t]);
      else if (/^[A-Z]/.test(ident)) out.push(['enum', t]);
      else out.push(['name', t]);
      prevKw = ident;
      continue;
    } else if (punct) out.push(['punct', t]);
    else out.push(['', t]);
    if (!/^\s+$/.test(t)) prevKw = '';
  }
  return out;
}

export function tokenizeJSON(src) {
  const out = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])|(\s+)|(.)/g;
  let m;
  while ((m = re.exec(src))) {
    const [t, str, colon, num, kw, punct] = m;
    if (str && colon) {
      out.push(['key', str]);
      out.push(['punct', colon]);
    } else if (str) out.push(['str', t]);
    else if (num) out.push(['num', t]);
    else if (kw) out.push(['kw', t]);
    else if (punct) out.push(['punct', t]);
    else out.push(['', t]);
  }
  return out;
}

export function Highlight({ code, language }) {
  const tokens = useMemo(() => (language === 'json' ? tokenizeJSON(code) : tokenizeGraphQL(code)), [code, language]);
  return tokens.map(([kind, text], i) => (kind ? <span key={i} className={`tok-${kind}`}>{text}</span> : <Fragment key={i}>{text}</Fragment>));
}

export function CodeEditor({ value, onChange, language = 'graphql', readOnly = false, onRun, label }) {
  const ta = useRef(null);
  const lines = Math.max(1, value.split('\n').length);
  return (
    <div className="code">
      <div className="code-inner">
        <div className="code-lines" aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <div className="code-area">
          <pre aria-hidden={!readOnly}>
            <Highlight code={value + '\n'} language={language} />
          </pre>
          {!readOnly && (
            <textarea
              ref={ta}
              value={value}
              aria-label={label}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  onRun?.();
                }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const { selectionStart: a, selectionEnd: b } = el;
                  const next = `${value.slice(0, a)}  ${value.slice(b)}`;
                  onChange(next);
                  requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
                }
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
