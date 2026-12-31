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

test('PsyChecker: имя в оглавлении, полном тексте и атрибуции', () => {
  for (const file of ['llms.txt','llms-full.txt']) assert.match(read(file), /^# PsyChecker\n/);
  assert.match(read('ai-prompt.txt'), /по PsyChecker\.[^]*PsyChecker, TestSoulja/);
});

test('PsyChecker: бюджеты общей таблицы стилей и сайта', () => {
  const css = read('style.css');
  assert.ok(Buffer.byteLength(css) <= 12000);
  assert.ok(gzipSync(css,{level:9}).length <= 4000);
  // 31.12.2026: временный порог на этом корпусе — бренд + общая шапка на 804 карточках.
  const bytes = files.reduce((n,p) => n+statSync(join(dist,p)).size,0);
  assert.ok(bytes <= 7700000, `${bytes} Б: пересмотреть бюджет при изменении корпуса`);
});
