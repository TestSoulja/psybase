import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BRAND, masthead, footer } from './brand.mjs';

const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function anchorTopic(html) {
  let n = 0;
  return html.replace(/<h([2-6])([^>]*)>/g, (tag, level, attrs) => {
    n++;
    if (!/\sid=/.test(attrs)) return `<h${level}${attrs} id="s-${n}">`;
    if (!attrs.includes(' id="not-found"')) throw new Error(`Неизвестный id: ${tag}`);
    return tag;
  });
}

export function sectionsFor(slug, title, body) {
  const text = body.replace(/\r\n?/g, '\n').replace(/```chart[^]*?```/g, '')
    .replace(/\[[^\]]+\]\(\.\.\/sources\/[^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '');
  const rows = [];
  let n = 0;
  for (const part of text.split(/(?=^#{2,6} )/m)) {
    if (!part.trim()) continue;
    const lines = part.trim().split('\n');
    if (!/^#{2,6} /.test(lines[0])) throw new Error(`${slug}: текст без заголовка`);
    const heading = lines.shift().replace(/^#+ /, '');
    const content = lines.join(' ').replace(/\s+/g, ' ').trim();
    if (/[\p{L}\d]/u.test(content)) rows.push([slug, n, title, heading, content]);
    n++;
  }
  return rows;
}

function directory(base, dist, topic, rows) {
  const { slug, ru } = topic;
  const html = read(join(dist, 'ru', slug, 'index.html'));
  const headings = [...html.matchAll(/<h([2-6])[^>]* id="([^"]+)">(.*?)<\/h\1>/g)];
  const url = `${base}ru/${slug}/`;
  const items = rows.map(([, n,, heading]) => {
    const tag = headings[n];
    if (!tag || tag[3].replace(/<[^>]*>/g, '').replaceAll('&quot;', '"') !== escape(heading)) {
      throw new Error(`${slug}: заголовок ${n} не совпадает с HTML: ${heading}`);
    }
    return `<li><a data-key="${slug}:${n}" href="${url}#${tag[2]}">${escape(heading)}</a></li>`;
  });
  return `<details><summary>${escape(ru.data.title)}</summary><p><a href="${url}">Открыть тему целиком</a></p><ul>${items.join('')}</ul></details>`;
}

function searchPage(base, groups) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Поиск — ${BRAND}</title><link rel="stylesheet" href="${base}style.css">
<style>
:root{--gap:.5rem;--space:1rem;--touch:44px;--accent:var(--link);--edge:#707070}
main{overflow-wrap:anywhere;font-variant-numeric:tabular-nums}summary,button{cursor:pointer}
summary{padding:var(--gap) 0;font-weight:600}details,article{border-bottom:1px solid var(--line)}
input,button,summary,a{box-sizing:border-box;min-height:var(--touch)}
main a{display:inline-block;padding:var(--gap) 0;max-width:100%}
input,button{font:inherit;padding:var(--gap) var(--space);border:1px solid var(--edge);border-radius:var(--gap)}
input{width:100%;margin:var(--gap) 0}button{background:var(--paper);color:var(--accent);margin:0 var(--gap) var(--gap) 0}
#go{background:var(--accent);color:var(--paper)}button:hover{border-color:currentColor;text-decoration:underline}
:focus-visible{outline:3px solid var(--focus);outline-offset:3px}
article{padding:var(--space) 0}article p,article h3{margin:0}section>button{margin-top:var(--space)}
#status:empty{display:none}#hint button{margin-top:var(--gap)}
</style><script defer src="${base}ru/poisk/search.js"></script></head>
<body>${masthead(base, 'ru', `<a href="${base}ru/">Все темы</a><a href="${base}ru/istochniki/">Все источники</a>`)}
<main id="content"><h1>Поиск по ${BRAND}</h1>
<p>Запрос обрабатывается в вашем браузере и не отправляется на сервер.</p>
<div id="controls" role="search" hidden>
<label for="query">Тема, слово, PMID или DOI</label>
<input id="query" type="search" autocomplete="off" spellcheck="false" placeholder="Например, кветиапин">
<button id="go">Найти</button><button id="clear">Очистить</button>
<div id="hint"></div><p id="status" role="status" aria-live="polite"></p>
<div id="results"></div></div>
<p class="disclaimer">Поиск не заменяет врача. При угрозе жизни — 112.</p>
<h2>Указатель разделов</h2><p>Раскройте тему или откройте <a href="${base}llms-full.txt">полный русский текст</a> для поиска средствами браузера.</p>
${groups.join('\n')}
</main>${footer(base, 'ru')}</body></html>
`;
}

export function writeSearch(dist, base, topics) {
  const dir = join(dist, 'ru', 'poisk');
  if (existsSync(dir)) throw new Error('Адрес /ru/poisk/ уже занят');
  const aliases = JSON.parse(read(new URL('./search-aliases.json', import.meta.url)));
  const sections = [], groups = [];
  for (const topic of [...topics].sort((a,b) => a.slug < b.slug ? -1 : 1)) {
    const rows = sectionsFor(topic.slug, topic.ru.data.title, topic.ru.body);
    sections.push(...rows);
    groups.push(directory(base, dist, topic, rows));
  }
  const { sources } = JSON.parse(read(join(dist, 'api', 'sources.json')));
  const cards = sources.map(s => [s.id, s.title, s.taken, s.pmid, s.doi]);
  mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), searchPage(base, groups));
  writeFileSync(join(dir, 'search.js'), read(new URL('./search-client.js', import.meta.url)));
  writeFileSync(join(dir, 'search-index.json'), JSON.stringify({ version: 1, sections, aliases }) + '\n');
  writeFileSync(join(dir, 'search-cards.json'), JSON.stringify({ version: 1, cards }) + '\n');
}
