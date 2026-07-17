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

export function renderMathSegments(segments: MathSegment[], html: string): string {
  return html.replace(/ KIMIMATH(\d+) /g, (m, i) => {
    const seg = segments[Number(i)];
    if (!seg) return m;
    try {
      return katex.renderToString(seg.tex.trim(), {
        displayMode: seg.display,
        throwOnError: false,
        output: 'html',
        strict: 'ignore',
      });
    } catch {
      return `<code>${seg.tex}</code>`;
    }
  });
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
  return sanitizeHtml(renderMathSegments(segments, rendered));
}
