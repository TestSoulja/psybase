import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { frontMatter } from './stats.mjs';
import { withContents } from './brand.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const prefix = 'ru/poisk/', page = prefix + 'index.html';
const url = '/psybase/ru/poisk/';
const insertion = ` · <a href="${url}">Поиск</a>`;
const limits = {
  'index.html': [100000, 25000], 'search.js': [12000, 4500],
  'search-index.json': [560000, 150000], 'search-cards.json': [500000, 170000],
};
const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const sha = data => createHash('sha256').update(data).digest('hex');
const paths = dir => readdirSync(dir, { recursive: true })
  .filter(p => statSync(join(dir,p)).isFile()).map(p => p.replaceAll('\\','/')).sort();
const requireThat = (ok, message) => { if (!ok) throw new Error(message); };
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const plain = html => html.replace(/<[^>]*>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>')
  .replaceAll('&quot;','"').replaceAll('&amp;','&');

export function manifest(dir) {
  return Object.fromEntries(paths(dir).map(p => {
    const data = readFileSync(join(dir,p));
    return [p, { size: data.length, sha256: sha(data) }];
  }));
}

function loadFiles(dist) {
  const files = {};
  for (const [name,[max,gzip]] of Object.entries(limits)) {
    const file = prefix + name;
    const path = join(dist,file);
    requireThat(existsSync(path), `${file}: нет файла`);
    const data = readFileSync(path);
    requireThat(data.length <= max && gzipSync(data,{level:9}).length <= gzip, `${file}: превышен бюджет`);
    try {
      const text = new TextDecoder('utf-8', { fatal:true, ignoreBOM:true }).decode(data);
      requireThat(text.trim() && !/[\uFEFF\r]/.test(text) && text.endsWith('\n'), 'UTF-8/LF');
      if (name.endsWith('.json')) {
        const obj = JSON.parse(text);
        requireThat(obj?.version === 1, 'version');
        requireThat(JSON.stringify(obj)+'\n' === text, 'сериализация JSON');
        files[name] = obj;
      } else files[name] = text;
    } catch (e) { throw new Error(`${file}: ${e.message}`); }
  }
  requireThat(files['search.js'] === read(join(root,'tools/search-client.js')), `${prefix}search.js: клиент отличается`);
  return files;
}

// Независимый проход по исходным строкам. Номер раздела учитывает и пустые заголовки.
function sourceSections(body) {
  const rows = [];
  let chart = false;
  for (const line of body.split(/\r?\n/)) {
    if (line === '```chart') { chart = true; continue; }
    if (chart) { if (line === '```') chart = false; continue; }
    const visible = line.replace(/\[([^\]]*)\]\(([^)]+)\)/g, (_,label,target) =>
      target.startsWith('../sources/') ? '' : label).replace(/[*`]/g,'');
    const heading = /^(#{2,6}) (.+)/.exec(visible);
    if (heading) rows.push({ level: heading[1].length, title: heading[2].trim(), lines: [] });
    else if (rows.length) rows.at(-1).lines.push(visible);
    else requireThat(!visible.trim(), 'текст до первого заголовка');
  }
  return rows;
}

function checkData(files, dist) {
  const index = prefix+'search-index.json', cardsPath = prefix+'search-cards.json';
  const { sections, aliases } = files['search-index.json'];
  const { cards } = files['search-cards.json'];
  requireThat(Array.isArray(sections), `${index}: sections`);
  requireThat(Array.isArray(cards), `${cardsPath}: cards`);
  const sources = JSON.parse(read(join(dist,'api/sources.json'))).sources;
  requireThat(cards.length === sources.length, `${cardsPath}: cards.length`);
  sources.forEach(({ id, title, taken, pmid, doi },i) => {
    requireThat(same(cards[i],[id,title,taken,pmid,doi]), `${cardsPath}: cards[${i}] ${id}`);
  });
  const topics = new Map();
  for (const slug of readdirSync(join(root,'topics')).sort()) {
    if (slug === '_example') continue;
    const { data, body } = frontMatter(read(join(root,'topics',slug,'ru.md')));
    if (data.draft === 'true') continue;
    topics.set(`ru/${slug}/index.html`, { slug, title:data.title, rows:sourceSections(body) });
  }
  const links = [...files['index.html'].matchAll(/<a data-key="([^"]+)" href="([^"]+)">([^<]+)<\/a>/g)];
  let pos = 0;
  for (const [file,{slug,title,rows}] of topics) {
    const html = read(join(dist,file));
    const tags = [...html.matchAll(/<h([2-6])([^>]*)>(.*?)<\/h\1>/g)];
    requireThat(html.includes(`rel="canonical" href="https://testsoulja.github.io/psybase/ru/${slug}/"`), `${file}: canonical`);
    for (const [i,row] of rows.entries()) {
      const tag = tags[i];
      requireThat(tag && +tag[1] === row.level && plain(tag[3]) === row.title, `${file}: заголовок ${i}`);
      const id = row.title === 'Не нашёл' && row.level === 2 ? 'not-found' : `s-${i+1}`;
      requireThat(tag[2] === ` id="${id}"`, `${file}: id ${id}`);
      const text = row.lines.join(' ').trim().replace(/\s+/g,' ');
      if (!/[\p{L}\d]/u.test(text)) continue;
      requireThat(same(sections[pos],[slug,i,title,row.title,text]), `${index}: sections[${pos}] ${slug}:${i}`);
      const link = links[pos++];
      requireThat(link && link[1] === `${slug}:${i}` && link[2] === `/psybase/ru/${slug}/#${id}` &&
        plain(link[3]) === row.title, `${page}: ${slug}:${i} #${id}`);
    }
    // Служебные блоки после тела темы тоже участвуют в нумерации.
    tags.slice(rows.length).forEach((tag,i) => {
      const id = `s-${rows.length+i+1}`;
      requireThat(tag[2] === ` id="${id}"`, `${file}: id ${id}`);
    });
  }
  requireThat(pos === sections.length, `${index}: sections.length`);
  requireThat(pos === links.length, `${page}: число ссылок`);
  const aliasFile = 'tools/search-aliases.json';
  requireThat(Array.isArray(aliases) && aliases.length && same(aliases,JSON.parse(read(join(root,aliasFile)))),
    `${index}: aliases не совпадает с ${aliasFile}`);
  const norm = s => s.trim().replace(/\s+/g,' ').toLowerCase().replaceAll('ё','е');
  const words = new Set(), corpus = norm(sections.map(row=>row.slice(2).join(' ')).join(' '));
  for (const [i,a] of aliases.entries()) {
    const key = `${index}: aliases[${i}]`;
    requireThat(Array.isArray(a) && a.length === 3 && a.every(v=>typeof v === 'string' && norm(v)), key);
    requireThat(!words.has(norm(a[0])) && corpus.includes(norm(a[2])), key);
    words.add(norm(a[0]));
  }
  return { topics, sections:pos, cards:cards.length };
}

function checkHtml(file, html, topic) {
  const scripts = html.match(/<script\b[^>]*>/gi) || [];
  requireThat(!/<[^>]*\son\w+\s*=|javascript\s*:/i.test(html), `${file}: встроенный JS`);
  if (file === page) {
    requireThat(scripts.length === 1 && html.includes(`<script defer src="${url}search.js"></script>`), `${file}: script`);
  } else requireThat(!scripts.length, `${file}: script`);
  const ids = [...html.matchAll(/\sid\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)].map(m=>m[1].replace(/^['"]|['"]$/g,''));
  requireThat(new Set(ids).size === ids.length, `${file}: повтор id`);
  const ru = file !== page && !file.startsWith('en/');
  const count = (html.match(/href\s*=\s*["']\/psybase\/ru\/poisk\/["']/gi)||[]).length;
  const home = file === 'ru/index.html' || file === 'en/index.html';
  requireThat(count === Number(ru) + Number(home), `${file}: число ссылок поиска`);
  if (home) requireThat(html.includes(`<div class="entries">\n<a href="${url}">`), `${file}: вход над темами`);
  if (!ru) return html;
  const end = file === 'index.html' ? '</body>' : file === '404.html' ? '</p>' : '</nav>';
  requireThat(html.slice(0,html.indexOf(end)).endsWith(insertion), `${file}: место ссылки поиска`);
  let original = html.replace(insertion+end,end);
  if (topic) {
    const bare = original.replace(/<div class="layout"><aside class="toc">[^]*?<\/details><main>/, '<main>')
      .replace('</main></div>', '</main>');
    requireThat(withContents(bare) === original, `${file}: оглавление и id разделов`);
    original = bare;
    let n = 0;
    original = original.replace(/<h([2-6])([^>]*)>/g, (tag,level,attrs) => {
      n++;
      if (attrs === ' id="not-found"') return tag;
      requireThat(attrs === ` id="s-${n}"`, `${file}: id s-${n}`);
      return `<h${level}>`;
    });
  }
  return original;
}

export function checkSearch(dist, baseline) {
  const files = loadFiles(dist);
  const { topics, sections, cards } = checkData(files, dist);
  const names = paths(dist);
  let ru = 0, unchanged = 0, htmlCount = 0;
  for (const file of names) {
    const added = file.startsWith(prefix);
    if (added) requireThat(Object.hasOwn(limits,file.slice(prefix.length)), `${file}: лишний файл`);
    if (!baseline && !file.endsWith('.html')) continue;
    let data = readFileSync(join(dist,file));
    if (file.endsWith('.html')) {
      htmlCount++;
      const original = checkHtml(file,data.toString('utf8'),topics.has(file));
      if (!added && !file.startsWith('en/')) {
        ru++;
        data = Buffer.from(original);
      } else if (!added) unchanged++;
    } else if (!added) unchanged++;
    if (!added && baseline) {
      requireThat(baseline[file]?.size === data.length && baseline[file].sha256 === sha(data),
        `${file}: размер или SHA-256 отличается от контроля`);
    }
  }
  if (baseline) {
    const set = new Set(names);
    for (const file of Object.keys(baseline)) requireThat(set.has(file) && !file.startsWith(prefix), `${file}: состав сборки`);
  }
  return `поиск: разделов ${sections}, карточек ${cards}, входов ${ru+2} (над темами 2), HTML без JS ${htmlCount-1}, с JS 1` +
    (baseline ? `; эквивалентны ${ru}, побайтно ${unchanged}, файлов ${names.length}` : '');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => process.argv[process.argv.indexOf(name)+1];
  try {
    const dist = process.argv.includes('--dist') ? arg('--dist') : join(root,'dist');
    const baseline = process.argv.includes('--baseline') ? JSON.parse(read(arg('--baseline'))) : undefined;
    console.log('✔ '+checkSearch(dist, baseline));
  } catch (e) { console.error('✖ '+e.message); process.exitCode = 1; }
}
