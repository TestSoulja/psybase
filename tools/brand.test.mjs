import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = join(import.meta.dirname, '..', 'dist');
const read = file => readFileSync(join(dist, file), 'utf8');
const files = readdirSync(dist, { recursive: true }).filter(p => statSync(join(dist,p)).isFile());

test('PsyChecker: название, язык, viewport и подпись на всех страницах', () => {
  for (const file of files.filter(p => p.endsWith('.html'))) {
    const html = read(file);
    assert.match(html, /<title>[^<]*PsyChecker[^<]*<\/title>/, file);
    assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), /Пси-баз|psy-?base/i, file);
    assert.equal((html.match(/name="viewport"/g) || []).length, 1, file);
    assert.ok(html.includes('name="viewport" content="width=device-width,initial-scale=1"'), file);
    if (html.includes('<footer>')) assert.match(html, /<footer>.*>PsyChecker<\/a>/, file);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, file);
    if (html.includes('class="langs"')) {
      assert.ok(html.includes(html.includes('<html lang="en">') ?
        'An evidence-based mental health knowledge base' : 'База доказательных знаний о психическом здоровье'), file);
    }
  }
});

test('PsyChecker: ссылки-счётчики соответствуют API и каталогу', () => {
  const topics = JSON.parse(read('api/topics.json')).topics.length;
  const cards = JSON.parse(read('api/sources.json')).sources.length;
  for (const lang of ['ru', 'en']) {
    const page = read(`${lang}/index.html`);
    assert.ok(page.includes(`href="#topics"><strong>${topics}</strong>`));
    assert.ok(page.includes(`href="/psybase/ru/istochniki/"><strong>${cards}</strong>`));
    assert.equal(page.split('<ul class="topics">')[1].split('</ul>')[0].split('<li>').length-1, topics);
  }
  const catalog = read('ru/istochniki/index.html');
  assert.ok(catalog.includes(`data-source-count="${cards}"`));
  assert.ok(catalog.includes('class="scroll" tabindex="0" role="region" aria-label="Все источники"'));
});

test('Главные: два входа после предупреждения, до тем, без скриптов', () => {
  for (const lang of ['ru', 'en']) {
    const page = read(`${lang}/index.html`);
    const block = page.match(/<p class="disclaimer">[^<]+<\/p>\s*<div class="entries">([^]*?)<\/div>\s*<div class="list-head">/);
    assert.ok(block, lang);
    assert.deepEqual([...block[1].matchAll(/<a href="([^"]+)">([^<]+)/g)].map(m => m.slice(1)), [
      ['/psybase/ru/poisk/', lang === 'ru' ? 'Поиск по темам и источникам' : 'Search (RU)'],
      ['/psybase/ai-prompt.txt', lang === 'ru' ? 'Спросить у ИИ' : 'Ask AI'],
    ]);
    assert.match(block[1], lang === 'ru' ? /Готовый запрос для ChatGPT, DeepSeek или Алисы: скопируйте и добавьте свой вопрос/ : /Russian prompt/);
    assert.doesNotMatch(page, /<script\b/i);
  }
  assert.match(read('ai-prompt.txt'), /^Отвечай на мой вопрос строго по базе PsyChecker — и только по ней\./);
  assert.ok(read('ru/poisk/index.html').includes('id="query"'));
});

test('Главные: вход не вытесняет поиск из шапки русских тем', () => {
  for (const {slug} of JSON.parse(read('api/topics.json')).topics) {
    const html = read(`ru/${slug}/index.html`);
    assert.match(html, /<nav class="langs">[^\n]*<a href="\/psybase\/ru\/poisk\/">Поиск<\/a><\/nav>/, slug);
    assert.ok(!html.includes('class="entries"'), slug);
  }
});

test('PsyChecker: имя в оглавлении, полном тексте и атрибуции', () => {
  for (const file of ['llms.txt','llms-full.txt']) assert.match(read(file), /^# PsyChecker\n/);
  assert.match(read('ai-prompt.txt'), /по базе PsyChecker — и только по ней\.[^]*PsyChecker, TestSoulja/);
});

test('Промпт: только PsyChecker, без внешнего поиска, догадок и ответов по памяти', () => {
  const text = read('ai-prompt.txt');
  assert.doesNotMatch(text, /Ответь на мой вопрос по PsyChecker|\$\{/);
  assert.deepEqual([...text.matchAll(/^(\d+)\. /gm)].map(m => m[1]), ['1','2','3','4','5','6']);
  for (const phrase of [
    'Не используй собственные знания, память или другие сайты и не ищи информацию вне базы',
    'Если в базе нет ответа или данных мало — так и скажи',
    '«В базе PsyChecker этого нет» или «Данных в базе недостаточно»',
    'не отвечай по памяти',
  ]) assert.ok(text.includes(phrase), phrase);
  assert.ok(text.endsWith('\n\nМой вопрос:\n'));
});

test('PsyChecker: бюджеты общей таблицы стилей и сайта', () => {
  const css = read('style.css');
  assert.ok(Buffer.byteLength(css) <= 12000);
  assert.ok(gzipSync(css,{level:9}).length <= 4000);
  // 31.12.2026: временный порог на этом корпусе — бренд + общая шапка на 804 карточках.
  const bytes = files.reduce((n,p) => n+statSync(join(dist,p)).size,0);
  assert.ok(bytes <= 7700000, `${bytes} Б: пересмотреть бюджет при изменении корпуса`);
});
