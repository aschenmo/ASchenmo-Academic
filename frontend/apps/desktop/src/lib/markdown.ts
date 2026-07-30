/**
 * Markdown + HTML + LaTeX renderer (aligned with reference/official/index.html).
 * Pipeline: shield math → markdown-it → restore math → DOMPurify → KaTeX auto-render.
 */
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import sql from 'highlight.js/lib/languages/sql';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import markdownLang from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import katex from 'katex';
import renderMathInElement from 'katex/contrib/auto-render';

import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';
import { applySmartTableAlignment } from './tableAlign';

hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('python', python);
hljs.registerLanguage('py', python);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('shell', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('json', json);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('css', css);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('c', c);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('md', markdownLang);
hljs.registerLanguage('text', plaintext);
hljs.registerLanguage('plaintext', plaintext);

type MathBlock = {
  placeholder: string;
  math: string;
  isBlock: boolean;
  rawDelim: '$$' | 'brackets' | 'parentheses' | '$';
};

const md = new MarkdownIt({
  html: true,
  linkify: true,
  breaks: true,
  highlight(str, lang) {
    const cleanLang = (lang || '').trim().split(/\s+/)[0] || '';
    let highlighted = '';
    let displayLang = cleanLang || 'text';
    try {
      if (cleanLang && hljs.getLanguage(cleanLang)) {
        highlighted = hljs.highlight(str, { language: cleanLang }).value;
      } else {
        highlighted = hljs.highlightAuto(str).value;
        displayLang = 'auto';
      }
    } catch {
      highlighted = md.utils.escapeHtml(str);
      displayLang = cleanLang || 'text';
    }
    return `<pre class="code-block"><div class="code-header"><span class="code-lang">${displayLang}</span><div class="code-header-actions"><button type="button" class="copy-btn" data-copy-code="1" title="一键复制代码"><i class="bi bi-clipboard"></i> 复制代码</button></div></div><code class="hljs language-${displayLang}">${highlighted}</code></pre>`;
  },
});

// Open links in new tab
const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const aIndex = token.attrIndex('target');
  if (aIndex < 0) token.attrPush(['target', '_blank']);
  else if (token.attrs) token.attrs[aIndex][1] = '_blank';
  const rIndex = token.attrIndex('rel');
  if (rIndex < 0) token.attrPush(['rel', 'noopener noreferrer']);
  return defaultLinkOpen(tokens, idx, options, env, self);
};

function shieldMath(text: string): { shielded: string; mathBlocks: MathBlock[] } {
  const mathBlocks: MathBlock[] = [];
  let shielded = text;

  shielded = shielded.replace(/\$\$([\s\S]*?)\$\$/g, (_m, math: string) => {
    const placeholder = `BLOCKMATHX${mathBlocks.length}X`;
    mathBlocks.push({
      placeholder,
      math,
      isBlock: true,
      rawDelim: '$$',
    });
    return placeholder;
  });

  shielded = shielded.replace(/\\\[([\s\S]*?)\\\]/g, (_m, math: string) => {
    const placeholder = `BLOCKMATHX${mathBlocks.length}X`;
    mathBlocks.push({
      placeholder,
      math,
      isBlock: true,
      rawDelim: 'brackets',
    });
    return placeholder;
  });

  shielded = shielded.replace(/\\\(([\s\S]*?)\\\)/g, (_m, math: string) => {
    const placeholder = `INLINEMATHX${mathBlocks.length}X`;
    mathBlocks.push({
      placeholder,
      math,
      isBlock: false,
      rawDelim: 'parentheses',
    });
    return placeholder;
  });

  // inline $...$ (avoid empty / spaced)
  shielded = shielded.replace(
    /\$(?!\s)([^$\n]+?)(?<!\s)\$/g,
    (_m, math: string) => {
      // skip currency-like pure numbers? still render
      const placeholder = `INLINEMATHX${mathBlocks.length}X`;
      mathBlocks.push({
        placeholder,
        math,
        isBlock: false,
        rawDelim: '$',
      });
      return placeholder;
    },
  );

  return { shielded, mathBlocks };
}

function restoreMath(html: string, mathBlocks: MathBlock[]): string {
  let restored = html;
  for (const item of mathBlocks) {
    let original = '';
    if (item.rawDelim === '$$') original = `$$${item.math}$$`;
    else if (item.rawDelim === 'brackets') original = `\\[${item.math}\\]`;
    else if (item.rawDelim === 'parentheses') original = `\\(${item.math}\\)`;
    else original = `$${item.math}$`;
    restored = restored.split(item.placeholder).join(original);
  }
  return restored;
}

function extractThoughts(raw: string): { displayText: string; reasoningHtml: string } {
  const tagMatch = raw.match(/<(thought|thinking|reasoning)>([\s\S]*?)(?:<\/\1>|$)/i);
  if (!tagMatch) return { displayText: raw, reasoningHtml: '' };
  const thought = md.utils.escapeHtml(tagMatch[2].trim());
  const isClosed = new RegExp(`</${tagMatch[1]}>`, 'i').test(raw);
  const label = isClosed ? '深度思考过程' : '深度思考中...';
  const reasoningHtml = `<details class="reasoning-box"${isClosed ? '' : ' open'}><summary><i class="bi bi-cpu"></i> ${label}</summary><pre>${thought}</pre></details>`;
  const displayText = raw
    .replace(new RegExp(`<${tagMatch[1]}>[\\s\\S]*?(?:</${tagMatch[1]}>|$)`, 'i'), '')
    .trim();
  return { displayText, reasoningHtml };
}

/**
 * Normalize GFM tables so markdown-it reliably parses them:
 * - ensure blank line before pipe-table
 * - pad cells, fix separator rows
 * - unwrap tables wrongly fenced as ```table / ```markdown
 */
function preprocessMarkdown(text: string): string {
  let s = text.replace(/\r\n/g, '\n');

  // ```table / ```md with pure pipe table → unwrap
  s = s.replace(
    /```(?:table|markdown|md|gfm)?\s*\n((?:\|[^\n]*\n)+)\|?[ \t]*\n?```/gi,
    (_m, body: string) => `\n\n${body.trim()}\n\n`,
  );

  // blank line before a pipe-table that starts mid-paragraph
  s = s.replace(/([^\n])\n(\|[^\n]+\|\s*\n\|[-:| \t]+\|)/g, '$1\n\n$2');

  // blank line after table block (pipe lines then non-pipe)
  s = s.replace(/((?:^\|[^\n]*\|\s*\n)+)(?=[^\n|])/gm, '$1\n');

  return s;
}

/** Convert raw assistant text → safe HTML string (before KaTeX DOM pass). */
export function markdownToHtml(raw: string): string {
  if (!raw) return '';
  const { displayText, reasoningHtml } = extractThoughts(raw);
  let targetText = preprocessMarkdown(displayText || '');

  // wrap plain log dumps as code
  if (
    targetText &&
    !targetText.includes('```') &&
    (targetText.includes('=====') ||
      targetText.includes('total      used      free') ||
      targetText.includes('Filesystem      Size'))
  ) {
    targetText = `\`\`\`text\n${targetText.trim()}\n\`\`\``;
  }

  const { shielded, mathBlocks } = shieldMath(targetText || '');
  let rendered = md.render(shielded || '');

  // GFM task lists
  rendered = rendered.replace(
    /<li>\s*\[ \]\s*/g,
    '<li><input type="checkbox" disabled class="md-task"> ',
  );
  rendered = rendered.replace(
    /<li>\s*\[x\]\s*/gi,
    '<li><input type="checkbox" checked disabled class="md-task"> ',
  );

  const restored = restoreMath(rendered, mathBlocks);

  const html = DOMPurify.sanitize(reasoningHtml + restored, {
    ADD_TAGS: ['iframe', 'details', 'summary', 'style'],
    ADD_ATTR: [
      'style',
      'target',
      'rel',
      'disabled',
      'checked',
      'class',
      'open',
      'data-copy-code',
      'title',
      'data-tex',
    ],
  });

  return html;
}

function bindOnce(el: HTMLElement, key: string, fn: () => void): void {
  if (el.dataset[key]) return;
  el.dataset[key] = '1';
  fn();
}

/** Apply KaTeX + toolbars on a live element after innerHTML set. */
export function enhanceRenderedElement(el: HTMLElement): void {
  // KaTeX first
  try {
    renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '\\[', right: '\\]', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
      ],
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    // ignore
  }

  // Tables: structure = [scroll area with table] + [toolbar row BELOW, not overlay]
  el.querySelectorAll('table').forEach((table) => {
    const t = table as HTMLTableElement;
    if (t.closest('.table-card')) return;

    // Product policy: center default + numeric right + long text left (see tableAlign.ts)
    applySmartTableAlignment(t);

    const card = document.createElement('div');
    card.className = 'table-card';

    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';

    const parent = t.parentNode;
    parent?.insertBefore(card, t);
    scroll.appendChild(t);
    card.appendChild(scroll);

    const bar = document.createElement('div');
    bar.className = 'block-toolbar';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'block-tool-btn';
    copyBtn.innerHTML = '<i class="bi bi-clipboard"></i> 复制表格';
    copyBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      void import('./export').then(({ htmlTableToMarkdown, copyText }) => {
        const md = htmlTableToMarkdown(t);
        void copyText(md)
          .then(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('表格已复制为 Markdown', 'ok'),
            );
            const o = copyBtn.innerHTML;
            copyBtn.innerHTML = '<i class="bi bi-check2"></i> 已复制';
            setTimeout(() => {
              copyBtn.innerHTML = o;
            }, 1400);
          })
          .catch(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('复制失败', 'err'),
            );
          });
      });
    };

    const imgBtn = document.createElement('button');
    imgBtn.type = 'button';
    imgBtn.className = 'block-tool-btn';
    imgBtn.innerHTML = '<i class="bi bi-image"></i> 下载图片';
    imgBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      void import('./export').then(({ downloadElementPng }) => {
        void downloadElementPng(scroll, `table-${Date.now()}.png`, '#FFFFFF')
          .then(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('表格图片已下载', 'ok'),
            );
          })
          .catch(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('下载失败', 'err'),
            );
          });
      });
    };

    bar.appendChild(copyBtn);
    bar.appendChild(imgBtn);
    card.appendChild(bar);
  });

  // Block formulas: toolbar BELOW each .katex-display
  el.querySelectorAll('.katex-display').forEach((mathEl) => {
    const node = mathEl as HTMLElement;
    if (node.closest('.math-card')) return;

    // skip if already wrapped
    const card = document.createElement('div');
    card.className = 'math-card';
    const parent = node.parentNode;
    parent?.insertBefore(card, node);
    card.appendChild(node);

    // extract tex source from annotation
    const ann = node.querySelector('annotation');
    const tex = (ann?.textContent || node.textContent || '').trim();
    card.dataset.tex = tex;

    const bar = document.createElement('div');
    bar.className = 'block-toolbar';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'block-tool-btn';
    copyBtn.innerHTML = '<i class="bi bi-clipboard"></i> 复制公式';
    copyBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      void import('./export').then(({ copyText }) => {
        void copyText(tex)
          .then(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('LaTeX 源码已复制', 'ok'),
            );
            const o = copyBtn.innerHTML;
            copyBtn.innerHTML = '<i class="bi bi-check2"></i> 已复制';
            setTimeout(() => {
              copyBtn.innerHTML = o;
            }, 1400);
          })
          .catch(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('复制失败', 'err'),
            );
          });
      });
    };

    const imgBtn = document.createElement('button');
    imgBtn.type = 'button';
    imgBtn.className = 'block-tool-btn';
    imgBtn.innerHTML = '<i class="bi bi-image"></i> 下载图片';
    imgBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      void import('./export').then(({ downloadElementPng }) => {
        void downloadElementPng(node, `formula-${Date.now()}.png`, '#FFFFFF')
          .then(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('公式图片已下载', 'ok'),
            );
          })
          .catch(() => {
            void import('./toast').then(({ showToast }) =>
              showToast('下载失败', 'err'),
            );
          });
      });
    };

    bar.appendChild(copyBtn);
    bar.appendChild(imgBtn);
    card.appendChild(bar);
  });

  // Code copy buttons
  el.querySelectorAll('[data-copy-code]').forEach((btn) => {
    bindOnce(btn as HTMLElement, 'bound', () => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pre = (btn as HTMLElement).closest('pre');
        const code = pre?.querySelector('code');
        const text = code?.textContent ?? '';
        void navigator.clipboard.writeText(text).then(() => {
          void import('./toast').then(({ showToast }) =>
            showToast('代码已复制', 'ok'),
          );
          const orig = (btn as HTMLElement).innerHTML;
          (btn as HTMLElement).innerHTML =
            '<i class="bi bi-check2"></i> 已复制';
          setTimeout(() => {
            (btn as HTMLElement).innerHTML = orig;
          }, 1500);
        });
      });
    });
  });
}

/** Render a single formula string for preview (optional). */
export function renderKatex(tex: string, display = false): string {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: 'ignore',
    });
  } catch {
    return tex;
  }
}
