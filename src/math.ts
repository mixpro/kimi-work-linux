// LaTeX math pipeline shared by the renderer (Markdown.tsx) and node tests.
// Extracts math segments before Markdown processing so Markdown can't mangle
// backslashes or read "_" as emphasis inside formulas, renders them with KaTeX,
// and injects the result into the final HTML.

import { marked } from 'marked';
import katex from 'katex';

marked.setOptions({ breaks: true, gfm: true });

export interface MathSegment { tex: string; display: boolean; }

// Handles $$..$$, \[..\], \(..\) and single-$ inline math (with currency guards).
export function extractMath(text: string): { text: string; segments: MathSegment[] } {
  const segments: MathSegment[] = [];
  const stash = (tex: string, display: boolean) => {
    segments.push({ tex, display });
    return ` KIMIMATH${segments.length - 1} `;
  };
  let out = text;
  out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex) => stash(tex, true));
  out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_m, tex) => stash(tex, true));
  out = out.replace(/\\\(([\s\S]+?)\\\)/g, (_m, tex) => stash(tex, false));
  out = out.replace(/(?<![\\$])\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<!\s)\$(?!\d)/g, (_m, tex) => stash(tex, false));
  return { text: out, segments };
}

const COPY_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>';
const COPY_BTN = `<button type="button" class="seg-copy" title="Copy"><span class="cp">${COPY_SVG}</span><span class="ok">${CHECK_SVG}</span></button>`;

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderMathSegments(segments: MathSegment[], html: string): string {
  return html.replace(/ KIMIMATH(\d+) /g, (m, i) => {
    const seg = segments[Number(i)];
    if (!seg) return m;
    try {
      const rendered = katex.renderToString(seg.tex.trim(), {
        displayMode: seg.display,
        throwOnError: false,
        output: 'html',
        strict: 'ignore',
      });
      // Display formulas get their own copy icon carrying the LaTeX source.
      return seg.display
        ? `<span class="math-block" data-tex="${escAttr(seg.tex.trim())}">${rendered}${COPY_BTN}</span>`
        : rendered;
    } catch {
      return `<code>${seg.tex}</code>`;
    }
  });
}

// Wrap marked's <pre><code> blocks with a header bar (language label + copy icon).
function wrapCodeBlocks(html: string): string {
  return html.replace(/<pre><code(?: class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_m, lang, code) => `<div class="code-block"><div class="code-head"><span class="code-lang">${lang || 'code'}</span>${COPY_BTN}</div><pre><code>${code}</code></pre></div>`);
}

// Minimal sanitizer for a local app: drop scripts/handlers, keep formatting.
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/\son\w+=[^\s>]+/gi, '')
    .replace(/(href|src)="javascript:[^"]*"/gi, '$1="#"');
}

// Full pipeline: raw Markdown text (possibly with LaTeX) -> sanitized HTML.
export function renderMarkdown(text: string): string {
  const { text: noMath, segments } = extractMath(text || '');
  const rendered = marked.parse(noMath, { async: false }) as string;
  return sanitizeHtml(wrapCodeBlocks(renderMathSegments(segments, rendered)));
}
