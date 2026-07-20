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
        const el = e.target as HTMLElement;
        // Per-segment copy icons (code blocks, display formulas).
        const copyBtn = el.closest('.seg-copy') as HTMLElement | null;
        if (copyBtn) {
          const mathBlock = copyBtn.closest('.math-block') as HTMLElement | null;
          const codeBlock = copyBtn.closest('.code-block');
          const textToCopy =
            mathBlock?.getAttribute('data-tex')
            ?? codeBlock?.querySelector('pre')?.textContent
            ?? '';
          if (textToCopy) {
            navigator.clipboard.writeText(textToCopy);
            copyBtn.classList.add('copied');
            setTimeout(() => copyBtn.classList.remove('copied'), 1200);
          }
          return;
        }
        const a = el.closest('a');
        if (a?.getAttribute('href')?.startsWith('http')) {
          e.preventDefault();
          kimi.openExternal(a.getAttribute('href')!);
        }
      }}
    />
  );
}
