import test from 'node:test';
import assert from 'node:assert/strict';
import { numberPlaces, countNumbers, numbersIn } from './number-places.mjs';

const topic = `---
slug: test
title: Тест 5
---

## Что это

Абзац с числом 12 и ссылкой [автор-2026](../sources/author-2026-x.md, \`cohort\`).

| Что | Число |
|---|---|
| Доля | 55,28% (48,62–61,85) |

### DSM-5: заголовок

Код \`6C40.1\` в inline-коде не считается, а 1 614 — считается.

\`\`\`chart
values: 59, 34, 7
source: author-2026-x
\`\`\`

## Источники

- [\`author-2026-x\`](../sources/author-2026-x.md)
`;

test('число в заголовке идёт в headings, в таблице — в tables', () => {
  const p = numberPlaces(topic);
  assert.deepEqual(p.headings, ['5']);
  assert.deepEqual(p.tables, ['55,28', '48,62', '61,85']);
});

test('проза, карточки и chart разложены по местам', () => {
  const p = numberPlaces(topic);
  assert.deepEqual(p.prose, ['12', '1614']);
  assert.deepEqual(p.cards, []);
  assert.deepEqual(p.chart, ['59', '34', '7', '2026']);
});

test('prose + tables + cards + headings = total, chart вне total', () => {
  const p = numberPlaces(topic);
  const total = countNumbers(topic);
  assert.equal(
    p.prose.length + p.tables.length + p.cards.length + p.headings.length,
    total.total,
  );
  assert.equal(p.chart.length, 4);
});

test('тысячи с пробелом склеиваются, диапазон даёт два числа', () => {
  assert.deepEqual(numbersIn('1 614 человека, 48,62–61,85'), ['1614', '48,62', '61,85']);
});

test('ссылки, inline-код и URL не считаются', () => {
  assert.deepEqual(
    numbersIn('[author-2026](../sources/author-2026-x.md) `6C40.1` https://x.org/2026'),
    [],
  );
});

test('несколько карточек в строке «Источники» не дают чисел', () => {
  const p = numberPlaces(`## Источники\n\n- [\`a-2020\`](../sources/a-2020.md)\n`);
  assert.deepEqual(p.cards, []);
});
