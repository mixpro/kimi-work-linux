import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMath, renderMarkdown } from '../src/math.ts';

test('extractMath pulls display and inline math', () => {
  const { text, segments } = extractMath('before $$a_b = \\frac{1}{2}$$ middle $x \\cdot y$ end');
  assert.equal(segments.length, 2);
  assert.equal(segments[0].display, true);
  assert.equal(segments[0].tex, 'a_b = \\frac{1}{2}');
  assert.equal(segments[1].display, false);
  assert.ok(!text.includes('$$') && !text.includes('$x'));
});

test('display math renders as KaTeX display block, underscores intact', () => {
  const html = renderMarkdown('The governing equation\n\n$$t = \\frac{m \\cdot c_p \\cdot \\Delta T}{P_{delivered} - P_{losses}}$$');
  assert.match(html, /katex-display/, 'has display wrapper');
  assert.match(html, /katex/, 'has katex markup');
  assert.ok(!html.includes('$$'), 'no raw $$ left');
  assert.ok(!html.includes('\\frac'), 'no raw latex left');
  assert.ok(!/<em>delivered<\/em>/.test(html), 'markdown did not eat the underscores');
});

test('inline math renders inline and markdown still works around it', () => {
  const html = renderMarkdown('For 1 L of water, $80 \\rightarrow 90$ °C with **bold** text.');
  assert.match(html, /class="katex"(?!-display)/, 'inline katex span');
  assert.match(html, /<strong>bold<\/strong>/);
});

test('\\[...\\] and \\(...\\) delimiters are supported', () => {
  const html = renderMarkdown('a \\[E = mc^2\\] b \\(v_0\\) c');
  assert.match(html, /katex-display/);
  assert.equal((html.match(/katex/g) || []).length > 2, true);
});

test('currency dollars are left alone', () => {
  const html = renderMarkdown('It costs $5 and the other is $10 today.');
  assert.ok(!html.includes('katex'), 'no katex for currency');
  assert.ok(html.includes('$5') && html.includes('$10'));
});

test('invalid latex degrades gracefully', () => {
  const html = renderMarkdown('$$\\frac{1}{$');
  assert.ok(html.length > 0);
});

test('sanitizer still strips scripts and handlers', () => {
  const html = renderMarkdown('<script>alert(1)</script><img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('onerror'));
});
