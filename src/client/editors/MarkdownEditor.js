'use client';
import { useMemo, useRef, useState } from 'react';
import { renderMarkdown } from '../../core/markdown.js';
import { wordCount } from '../../core/entries.js';
import { plural } from '../components/ui.js';
import { IconImage, IconCode, IconEye, IconPen } from '../components/Icons.js';

/**
 * Markdown editor with a formatting toolbar, word count and live preview.
 * `media:<id>` image links are resolved through `resolveMedia` in the preview.
 */
export function MarkdownEditor({ value, onChange, resolveMedia, onPickImage, placeholder, initialMode = 'edit' }) {
  const ref = useRef(null);
  const [mode, setMode] = useState(initialMode);
  const text = value || '';
  const html = useMemo(() => (mode === 'preview' ? renderMarkdown(text, { resolveMedia }) : ''), [mode, text, resolveMedia]);
  const words = wordCount(text);

  /** Wraps the selection (or inserts a line prefix) and keeps the cursor in place. */
  function apply(kind) {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const sel = text.slice(a, b);
    const lineStart = text.lastIndexOf('\n', a - 1) + 1;
    let next = text;
    let caret = [a, b];
    const wrap = (l, r, ph) => {
      const body = sel || ph;
      next = text.slice(0, a) + l + body + r + text.slice(b);
      caret = [a + l.length, a + l.length + body.length];
    };
    const prefix = (p) => {
      next = text.slice(0, lineStart) + p + text.slice(lineStart);
      caret = [a + p.length, b + p.length];
    };
    if (kind === 'b') wrap('**', '**', 'жирный');
    if (kind === 'i') wrap('*', '*', 'курсив');
    if (kind === 'u') wrap('__', '__', 'подчёркнутый');
    if (kind === 'code') wrap('`', '`', 'код');
    if (kind === 'link') wrap('[', '](https://)', 'текст ссылки');
    if (kind === 'h2') prefix('## ');
    if (kind === 'h3') prefix('### ');
    if (kind === 'quote') prefix('> ');
    if (kind === 'list') prefix('- ');
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret[0], caret[1]);
    });
  }

  function insertImage(media) {
    const el = ref.current;
    const pos = el ? el.selectionStart : text.length;
    const snippet = `\n![${media.alt || media.name}](media:${media.id})\n`;
    onChange(text.slice(0, pos) + snippet + text.slice(pos));
  }

  return (
    <div className="md">
      <div className="md-toolbar">
        <button type="button" title="Жирный (Ctrl+B)" onClick={() => apply('b')} disabled={mode !== 'edit'}>B</button>
        <button type="button" title="Курсив (Ctrl+I)" onClick={() => apply('i')} disabled={mode !== 'edit'} style={{ fontStyle: 'italic' }}>I</button>
        <button type="button" title="Подчёркнутый" onClick={() => apply('u')} disabled={mode !== 'edit'} style={{ textDecoration: 'underline' }}>U</button>
        <span className="sep" />
        <button type="button" title="Заголовок 2" onClick={() => apply('h2')} disabled={mode !== 'edit'}>H2</button>
        <button type="button" title="Заголовок 3" onClick={() => apply('h3')} disabled={mode !== 'edit'}>H3</button>
        <button type="button" title="Цитата" onClick={() => apply('quote')} disabled={mode !== 'edit'}>❝</button>
        <button type="button" title="Список" onClick={() => apply('list')} disabled={mode !== 'edit'}>•</button>
        <button type="button" title="Код" onClick={() => apply('code')} disabled={mode !== 'edit'}><IconCode size={15} /></button>
        <button type="button" title="Ссылка" onClick={() => apply('link')} disabled={mode !== 'edit'}>🔗</button>
        <button type="button" title="Картинка из медиатеки" onClick={() => onPickImage?.(insertImage)} disabled={mode !== 'edit'}><IconImage size={15} /></button>
        <span className="sep" />
        <button type="button" className={mode === 'edit' ? 'is-on' : ''} onClick={() => setMode('edit')} title="Редактор"><IconPen size={15} /></button>
        <button type="button" className={mode === 'preview' ? 'is-on' : ''} onClick={() => setMode('preview')} title="Превью"><IconEye size={15} /></button>
        <span className="md-stat">
          Markdown · {words} {plural(words, ['слово', 'слова', 'слов'])}
        </span>
      </div>
      {mode === 'edit' ? (
        <textarea
          ref={ref}
          value={text}
          placeholder={placeholder || 'Пишите в Markdown: ## заголовок, **жирный**, > цитата…'}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
              e.preventDefault();
              apply('b');
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
              e.preventDefault();
              apply('i');
            }
          }}
        />
      ) : (
        <div className="md-preview prose" dangerouslySetInnerHTML={{ __html: html || '<p style="color:#636a7a">Пусто</p>' }} />
      )}
    </div>
  );
}
