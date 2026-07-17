import React, { useMemo } from 'react';
import { marked } from 'marked';
import { kimi } from '../api';

marked.setOptions({ breaks: true, gfm: true });

// Minimal sanitizer for a local app: drop scripts/handlers, keep formatting.
function sanitize(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/(href|src)="javascript:[^"]*"/gi, '$1="#"');
}

export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => sanitize(marked.parse(text || '', { async: false }) as string), [text]);
  return (
    <div
      className="md"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a');
        if (a?.getAttribute('href')?.startsWith('http')) {
          e.preventDefault();
          kimi.openExternal(a.getAttribute('href')!);
        }
        const pre = (e.target as HTMLElement).closest('pre');
        if (pre && (e.target as HTMLElement).classList.contains('code-copy')) {
          navigator.clipboard.writeText(pre.textContent || '');
        }
      }}
    />
  );
}
