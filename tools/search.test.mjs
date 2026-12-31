import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { anchorTopic, sectionsFor } from './search.mjs';
import { manifest, checkSearch } from './search-check.mjs';

test('поиск: повтор заголовка, пропуск пустого тела, неизменный not-found', () => {
  const body = '## Х\n\n### Х\n\n**Текст** [a](../sources/a.md)\n## Не нашёл\nНет.';
  assert.deepEqual(sectionsFor('x', 'X', body.replaceAll('\n', '\r\n')),
    [['x', 1, 'X', 'Х', 'Текст'], ['x', 2, 'X', 'Не нашёл', 'Нет.']]);
  assert.equal(anchorTopic('<h2>Х</h2><h3>Х</h3><h2 id="not-found">Не нашёл</h2>'),
    '<h2 id="s-1">Х</h2><h3 id="s-2">Х</h3><h2 id="not-found">Не нашёл</h2>');
  assert.throws(() => anchorTopic('<h2 id="other">Х</h2>'), /other/);
});

function build(t, mode) {
  const dir = execFileSync(process.execPath, ['tools/build.mjs', mode], { encoding: 'utf8' })
    .match(/^SEARCH_TEST_DIR=(.+)$/m)[1];
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

test('поиск: контрольная сборка, эквивалентность и порча по одному файлу', async t => {
  const control = build(t, '--search-control'), dist = build(t, '--search-test');
  const before = manifest(control);
  const baseline = join(control,'baseline.json');
  writeFileSync(baseline, JSON.stringify(before));
  const verify = () => checkSearch(dist, before);
  assert.doesNotThrow(verify);
  assert.match(verify(), /эквивалентны 829, побайтно 27, файлов 860/);
  const base = 'ru/poisk/', topic = 'ru/alkogol/index.html';
  const cases = [
    [base+'search.js', null, /search\.js/],
    [base+'search.js', s => s+' '.repeat(12000), /бюджет/],
    [base+'search-index.json', () => Buffer.from([255]), /utf-8/i],
    [base+'search-index.json', s => s.slice(0,-5), /search-index\.json/],
    [base+'search-index.json', s => s.replace('"aliases":[[','"aliases":[["","",""],['), /aliases/],
    [base+'search-cards.json', s => s.replace('"version":1','"version":2'), /version/],
    [base+'search-cards.json', s => s.replace(/"cards":\[\["[^"]+"/,'"cards":[["wrong"'), /cards/],
    [base+'index.html', s => s.replace('#s-1"', '#s-2"'), /index.html/],
    [base+'index.html', s => s.replace('#s-8"', '#s-40"'), /alkogol:7/],
    [base+'index.html', s => s.replace('</body>', '<script></script></body>'), /script/],
    [topic, s => s.replace('id="s-2"', 'id="s-1"'), /id/],
    [topic, s => s.replace('href="#s-1"', 'href="#s-2"'), /оглавление/],
    [topic, s => s.replace('id="not-found"', ''), /not-found|id/],
    [topic, s => s.replace('</main>', '123</main>'), /alkogol/],
    ['ru/istochniki/eaton-2008-baltimore/index.html', s => s.replace('3481 человек','3482 человек'), /SHA-256/],
    ['ru/istochniki/eaton-2008-baltimore/index.html', s => s.replace('18458203','18458204'), /SHA-256/],
    ['ru/istochniki/eaton-2008-baltimore/index.html', s => s.replace('10.1001/archpsyc','10.1002/archpsyc'), /SHA-256/],
    ['ru/istochniki/eaton-2008-baltimore/index.html', s => s.replace('</body>', '<script></script></body>'), /script/],
    ['ru/istochniki/index.html', s => s.replace('>unsure</span>', '></span>'), /SHA-256/],
    ['en/alkogol/index.html', s => s.replace('rel="canonical" href="https:', 'rel="canonical" href="http:'), /SHA-256/],
    ['404.html', s => s.replace('Поиск','Искать'), /404/],
    ['en/index.html', s => s+'<SCRIPT></SCRIPT>', /en\/index/],
    ['ru/index.html', s => s.replace('<body>', '<body onload="alert(1)">'), /встроенный JS/],
    ['robots.txt', s => s+' ', /robots/],
  ];
  for (const [file, change, pattern] of cases) await t.test(file+' '+pattern, () => {
    const path = join(dist,file), old = readFileSync(path,'utf8');
    try {
      if (change) {
        const changed = change(old);
        assert.notEqual(changed, old, `Не сработала подмена: ${file} ${pattern}`);
        writeFileSync(path, changed);
      }
      else rmSync(path);
      const bad = spawnSync(process.execPath, ['tools/search-check.mjs','--dist',dist,'--baseline',baseline], {encoding:'utf8'});
      assert.equal(bad.status,1,bad.stderr);
      assert.ok(bad.stderr.includes(file), bad.stderr);
      assert.match(bad.stderr, pattern);
    } finally { writeFileSync(path,old); }
    verify();
  });
  const bad = spawnSync(process.execPath, ['tools/search-check.mjs','--dist',control], {encoding:'utf8'});
  assert.equal(bad.status,1);
  assert.match(bad.stderr,/poisk/);
});

// Узкая модель DOM для скрипта без сторонних библиотек. Не разрешаем HTML-вставки.
function browser(fetch) {
  class Element {
    children = [];
    value = '';
    textContent = '';
    get firstChild() { return this.children[0]; }
    get text() { return this.textContent + this.children.map(n => n.text ?? n).join(' '); }
    set innerHTML(_) { throw Error('innerHTML'); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren() { this.children = []; }
    focus() { this.onfocus?.(); }
    remove() {}
  }
  const elements = {};
  const document = {
    getElementById: id => elements[id] ??= new Element(),
    createElement: () => new Element(),
    querySelectorAll: () => [{ dataset:{ key:'x:0' }, textContent:'Сон', getAttribute:()=>'/psybase/ru/x/#s-1' }],
  };
  runInNewContext(readFileSync('tools/search-client.js','utf8'), {document, fetch});
  elements.type = value => {
    elements.query.value = value;
    elements.query.oninput({isComposing:false});
  };
  return elements;
}

const response = file => ({ ok:true, json:async () => file === 'search-index.json' ? {
  version:1, sections:[['x',0,'Тема','Сон','Бессонница и утомлённость']],
  aliases:[['не могу уснуть','бессонница','бессонниц']],
} : {version:1, cards:[
  ['other','Текст','12345678',null,null],
  ['paper','Исследование','<img src=x>','12345678','10.1234/a(1)b'],
]} });
const settled = () => new Promise(resolve => setImmediate(resolve));

test('клиент: отложенная загрузка, приватность, нормализация и явное расширение', async () => {
  const urls = [];
  const ui = browser(async url => { urls.push(url); return response(url); });
  assert.deepEqual(urls,[]);
  ui.query.focus();
  assert.deepEqual(urls,['search-index.json']);
  ui.type('  НЕ   могу   уснуть ');
  await settled();
  assert.match(ui.status.textContent,/Ничего/);
  assert.match(ui.hint.text,/бессонница/);
  ui.hint.firstChild.onclick();
  assert.match(ui.results.text,/Сон/);
  ui.type('утомленность');
  assert.match(ui.results.text,/Тема/);
  ui.type('что-то');
  assert.equal(ui.hint.text,'');
  ui.clear.onclick();
  assert.equal(ui.results.text,'');
  assert.deepEqual(urls,['search-index.json','search-cards.json']);
});

test('клиент: точный PMID выше подстроки, DOI со скобками, безопасный текст', async () => {
  const ui = browser(async url => response(url));
  ui.type('12345678');
  await settled();
  assert.ok(ui.results.text.indexOf('Исследование') < ui.results.text.indexOf('Текст'));
  for (const q of ['PMID 12345678','10.1234/a(1)b','<img src=x>']) {
    ui.type(q);
    assert.match(ui.results.text, /Исследование.*<img src=x>/);
  }
});

test('клиент: ошибка одной загрузки, повтор и поздний ответ после очистки', async () => {
  let complete, tries = 0;
  const ui = browser(async file => {
    if (file.includes('cards')) return response(file);
    if (!tries++) throw Error();
    return new Promise(resolve => { complete = resolve; });
  });
  ui.type('исследование');
  await settled();
  assert.match(ui.status.text,/не удалось/);
  assert.match(ui.results.text,/Исследование/);
  ui.results.firstChild.onclick();
  ui.clear.onclick();
  complete(response('search-index.json'));
  await settled();
  assert.equal(ui.status.text,'');
  assert.equal(ui.results.text,'');
  ui.type('сон');
  assert.match(ui.results.text,/Бессонница/);
});
