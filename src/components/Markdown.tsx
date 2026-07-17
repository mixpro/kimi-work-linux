import React, { useMemo } from 'react';
import 'katex/dist/katex.min.css';
import { kimi } from '../api';
import { renderMarkdown } from '../math';

export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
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
