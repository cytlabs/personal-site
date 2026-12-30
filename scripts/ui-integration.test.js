const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { before, after, test } = require('node:test');
const { JSDOM } = require('jsdom');
const { readPosts } = require('./build-blog');
const { renderMarkdown } = require('../markdown-renderer');
const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-site-ui-'));
let buildModule;
const html = route => fs.readFileSync(path.join(output, route, 'index.html'), 'utf8');
const documentAt = route => new JSDOM(html(route)).window.document;
const clean = text => text.replace(/\s+/g, ' ').trim();
const browserSource = (file, globalName) => require('esbuild').buildSync({entryPoints:[path.join(root, file)],bundle:true,write:false,format:'iife',globalName}).outputFiles[0].text;
const posts = readPosts(path.join(root, 'posts'));

before(async () => {
  process.env.SITE_URL = 'https://example.com';
  buildModule = await import('./build.mjs');
  await buildModule.build({ outputDir: output });
});
after(() => fs.rmSync(output, { recursive: true, force: true }));

test('phone workspace article renders its related article as a navigable link', () => {
  const doc = documentAt('blog/cloud-workspace-from-phone');
  const destination = '/blog/outsource-capabilities-own-context/';
  const link = doc.querySelector(`.prose a[href="${destination}"]`);
  assert.ok(link, 'related article must be an anchor, not literal Markdown');
  assert.equal(link.textContent, '《能力可以外包，AI 的上下文不行》');
  assert.equal(link.hasAttribute('target'), false);
  assert.ok(fs.existsSync(path.join(output, destination, 'index.html')));
  assert.ok(!doc.querySelector('.prose').textContent.includes(`](${destination})`));
});

test('homepage keeps the original introduction, numbered writing list and closing note', () => {
  for (const prefix of ['', 'en/']) {
    const home = documentAt(prefix);
    assert.deepEqual([...home.querySelectorAll('main .page-shell > *')].map(el => el.className),
      ['home-intro', 'now-line', 'home-section', 'closing-note']);
    assert.ok(home.querySelector(`.home-intro > div > a.text-link[href="/${prefix}about/"]`));
    assert.ok(home.querySelector(`.home-intro > .room-invitation[href="/${prefix}explore/"]`));
    assert.equal(home.querySelector('.section-number').textContent, '01');
    assert.equal(home.querySelectorAll('.home-section .post-row').length, 3);
  }
});

test('the About page replaces standalone resume and case pages in both languages', () => {
  for (const prefix of ['', 'en/']) {
    assert.equal(fs.existsSync(path.join(output, prefix, 'cases')), false);
    assert.ok(documentAt(prefix).querySelector(`.home-intro a[href="/${prefix}about/"]`));
    assert.ok(documentAt(prefix+'about').querySelector('nav a[aria-current="page"][href$="/about/"]'));
    const room = JSON.parse(documentAt(prefix+'explore').querySelector('#room-content').textContent);
    const desk = room.zones.find(z => z.id === 'desk');
    assert.deepEqual(desk.links.map(link => link.url), ['/'+prefix+'about/']);
    assert.equal(desk.links[0].description, documentAt(prefix+'about').querySelector('#resume-summary p').textContent);
  }
  for (const name of fs.readdirSync(output, {recursive:true}).filter(n => /\.(html|xml|json)$/.test(n))) {
    const content = fs.readFileSync(path.join(output, name), 'utf8');
    assert.doesNotMatch(content, /\/resume\/|\/cases\/|查看全部案例|AI Delivery Engineer|企业 AI 落地（FDE） \/ Agent 开发/, name);
  }
});

test('English pages pair with Chinese routes and keep translated content, metadata and anchors', () => {
  const routes = ['', 'about', 'explore', 'blog', 'blog/page/2', 'blog/page/3',
    ...posts.map(p => `blog/${p.slug}`)];
  for (const route of routes) {
    const zh = documentAt(route);
    const en = documentAt(`en/${route}`);
    assert.equal(zh.documentElement.lang, 'zh-CN');
    assert.equal(en.documentElement.lang, 'en');
    const relative = route ? `/${route}/` : '/';
    assert.equal(zh.querySelector('[data-language-switch]').getAttribute('href'), '/en' + relative);
    assert.equal(en.querySelector('[data-language-switch]').getAttribute('href'), relative);
    assert.equal(en.querySelector('link[rel="canonical"]').href, 'https://example.com/en' + relative);
    assert.equal(en.querySelector('meta[property="og:locale"]').content, 'en_US');
    assert.equal(en.querySelector('link[hreflang="zh-CN"]').href, 'https://example.com' + relative);
    assert.equal(en.querySelector('link[hreflang="en"]').href, 'https://example.com/en' + relative);
    assert.equal(en.querySelectorAll('h1').length, 1);
    const walker = en.createTreeWalker(en.body, 4);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement.closest('script, style, code, pre, [data-language-switch]')) continue;
      assert.doesNotMatch(node.textContent, /[\u3400-\u9fff]/u, `untranslated text in ${route}`);
    }
    if (route.startsWith('blog/') && !route.startsWith('blog/page/')) {
      assert.deepEqual([...en.querySelectorAll('.prose h2, .prose h3')].map(h => h.id),
        [...zh.querySelectorAll('.prose h2, .prose h3')].map(h => h.id));
      const schema = JSON.parse(en.querySelector('script[type="application/ld+json"]').textContent);
      assert.equal(schema.inLanguage, 'en');
      assert.equal(schema.mainEntityOfPage, 'https://example.com/en' + relative);
      assert.equal(en.querySelectorAll('script[src$="/assets/diagrams.js"]').length,
        zh.querySelectorAll('script[src$="/assets/diagrams.js"]').length);
    }
    for (const a of en.querySelectorAll('a[href^="/"]')) {
      if (a.matches('[data-language-switch]')) continue;
      assert.ok(a.getAttribute('href').startsWith('/en/'), `English page links to Chinese: ${a.href}`);
    }
  }
  assert.equal(documentAt('en/about').querySelector('h1').textContent, 'Yutong Chen');
  assert.equal(documentAt('en/about').querySelector('[data-print-resume]').textContent, 'Print resume');
  const index = JSON.parse(fs.readFileSync(path.join(output, 'en/assets/search-index.json')));
  assert.equal(index.length, posts.length);
  assert.ok(index.every(item => item.url.startsWith('/en/blog/') && !/[\u3400-\u9fff]/u.test(item.title + item.description)));
  assert.ok(fs.readFileSync(path.join(output, 'en/feed.xml'), 'utf8').includes('<language>en</language>'));
});

test('English search, room interactions and resume export stay in the chosen language', async () => {
  const dom = interactive('en/blog');
  const { window } = dom;
  const index = JSON.parse(fs.readFileSync(path.join(output, 'en/assets/search-index.json')));
  const requests = [];
  window.fetch = async url => { requests.push(url); return {ok:true,json:async () => index}; };
  window.eval(browserSource('src/main.js'));
  const input = window.document.querySelector('#post-search');
  input.value = 'context';
  input.dispatchEvent(new window.Event('input'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(requests, ['/en/assets/search-index.json']);
  assert.match(window.document.querySelector('#search-status').textContent, /articles found/);
  assert.ok([...window.document.querySelectorAll('#search-results a')].every(a => a.pathname.startsWith('/en/blog/')));
  dom.window.close();

  const room = interactive('en/explore');
  const doc = room.window.document;
  const data = JSON.parse(doc.querySelector('#room-content').textContent);
  room.window.eval(browserSource('src/room-experiences.js', 'roomExperiences'));
  room.window.roomExperiences.createExperiences({panel:doc.querySelector('#room-panel'),tooltip:doc.querySelector('#room-tooltip'),buttons:[...doc.querySelectorAll('[data-zone]')],data});
  for (const zone of ['books', 'desk', 'wall', 'notebook', 'plant']) {
    doc.querySelector(`[data-zone="${zone}"]`).click();
    assert.doesNotMatch(doc.querySelector('#room-panel').textContent, /[\u3400-\u9fff]/u);
    assert.ok([...doc.querySelectorAll('#room-panel-links a')].every(a => a.pathname.startsWith('/en/')));
  }
  room.window.close();

  const { initializeResumeImageExport } = await import('../src/resume-image.js');
  const resume = new JSDOM(html('en/about'));
  let filename;
  const exportImage = initializeResumeImageExport(resume.window.document, {
    renderer:async () => async () => ({toBlob:callback => callback(new Blob(['image']))}),
    save:async (_blob, name) => { filename = name; },
  });
  await exportImage();
  assert.equal(filename, 'Yutong Chen-Resume.png');
  assert.equal(resume.window.document.querySelector('[data-export-resume-image] span').textContent, 'Export image');
  assert.match(resume.window.document.querySelector('[data-resume-export-status]').textContent, /image is ready/);
  resume.window.close();
});

test('every published article keeps its route, public prose, metadata and one page heading', () => {
  for (const post of posts) {
    const doc = documentAt(`blog/${post.slug}`);
    assert.equal(doc.querySelectorAll('h1').length, 1);
    assert.equal(doc.querySelector('h1').textContent, post.title);
    assert.equal(doc.querySelector('link[rel=canonical]').href, `https://example.com/blog/${post.slug}/`);
    const expected = new JSDOM(renderMarkdown(post.body)).window.document;
    for (const element of expected.querySelectorAll('h1, h2, h3, p, li, pre, td, th')) {
      assert.ok(clean(doc.querySelector('main').textContent).includes(clean(element.textContent)), `${post.slug}: missing ${element.textContent.slice(0, 40)}`);
    }
    const structured = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent);
    assert.equal(structured.datePublished, post.published);
    assert.deepEqual(structured.keywords, post.tags);
    assert.equal(structured.headline, post.title);
  }
  const index = JSON.parse(fs.readFileSync(path.join(output, 'assets/search-index.json')));
  assert.deepEqual(index.map(p => p.url), posts.map(p => `/blog/${p.slug}/`));
});

test('About is the only profile page and keeps the contact anchor', () => {
  for (const prefix of ['', 'en/']) {
    assert.ok(!fs.existsSync(path.join(output, prefix, 'resume')));
    const about = documentAt(prefix+'about');
    assert.ok(about.querySelector('#contact.resume-contact'));
    assert.equal(about.querySelectorAll('article.resume-document').length, 1);
    assert.equal(about.querySelectorAll('.site-header nav a').length, 3);
    const home = documentAt(prefix);
    assert.equal(home.querySelectorAll(`.home-intro a[href="/${prefix}about/"]`).length, 1);
    assert.ok(home.querySelector(`.footer-links a[href="/${prefix}about/#contact"]`));
    assert.doesNotMatch(about.body.textContent, /云资源管理平台|cloud resource management platform/i);
    assert.match(about.body.textContent, /PostgreSQL/);
    assert.match(about.body.textContent, /Next\.js/);
  }
});

test('web resume includes current personal details and concise experience titles', () => {
  const dom = interactive('about');
  const doc = dom.window.document;
  assert.equal(doc.querySelector('h1').textContent, '陈雨桐');
  assert.equal(doc.querySelector('.resume-nickname'), null);
  assert.equal(doc.querySelector('.resume-meta'), null);
  assert.equal(doc.querySelector('.resume-contact a[href^="mailto:"]').textContent, 'cytlabss@gmail.com');
  assert.equal(doc.querySelector('.resume-contact a[href="https://www.xiamu.cc/"]').textContent, 'xiamu.cc');
  assert.equal(doc.querySelectorAll('.resume-contact .resume-contact-icon').length, 7);
  assert.deepEqual([...doc.querySelector('.resume-contact').children].map(el => el.textContent),
    ['男', '27 岁', '7 年', 'cytlabss@gmail.com', 'xiamudewx', 'github.com/cytlabs', 'xiamu.cc']);
  assert.ok([...doc.querySelector('.resume-contact').children].every(el => el.title && el.getAttribute('aria-label')));
  assert.deepEqual([...doc.querySelectorAll('.resume-section h2')].map(e => e.textContent),
    ['个人简介', '专业技能', '工作经历', '代表项目']);
  const approved = JSON.parse(fs.readFileSync(path.join(root, 'content/resume.json')));
  assert.deepEqual([...doc.querySelectorAll('#resume-summary p')].map(e => e.textContent), approved.summary);
  assert.deepEqual([...doc.querySelectorAll('.resume-capabilities dd')].map(e => e.textContent), approved.capabilities.map(x => x.text));
  const skills = Object.fromEntries([...doc.querySelectorAll('.resume-capabilities dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent]));
  assert.equal(skills['云平台'], '阿里云、AWS');
  assert.match(skills['监控与日志'], /Zabbix/);
  assert.equal(skills['数据库与缓存'], 'MySQL、Redis、PostgreSQL');
  assert.equal(skills.AI, 'Codex、Claude Code、MCP、Skills');
  const englishSkills = documentAt('en/about').querySelector('.resume-capabilities').textContent;
  assert.match(englishSkills, /Alibaba Cloud, AWS/);
  assert.match(englishSkills, /Codex, Claude Code, MCP, Skills/);
  assert.doesNotMatch(englishSkills, /、/);
  assert.equal(doc.querySelectorAll('#resume-projects strong').length, 8);
  assert.equal(doc.querySelectorAll('#resume-projects a').length, 0);
  assert.deepEqual([...doc.querySelectorAll('#resume-experience time')].map(el => el.dateTime),
    ['2024-06','2026-06','2021-12','2024-03','2019-11','2021-12']);
  for (const [id, entries] of [['experience', approved.experiences], ['projects', approved.projects]]) {
    const elements = doc.querySelectorAll(`#resume-${id} .resume-entry`);
    assert.equal(elements.length, 3);
    entries.forEach((entry, i) => {
      const item = elements[i];
      assert.equal(item.querySelector('h3').textContent, entry.title);
      assert.equal(item.querySelector('p').textContent, entry.description);
      assert.deepEqual([...item.querySelectorAll('time')].map(t => t.dateTime), [entry.start, entry.end]);
      assert.deepEqual([...item.querySelectorAll('li')].map(el => clean(el.textContent)),
        entry.bullets.map(b => clean(b.replaceAll('**', ''))));
    });
  }
  const printButton = doc.querySelector('[data-print-resume]');
  assert.equal(printButton.textContent, '打印简历');
  assert.equal(printButton.querySelector('svg').getAttribute('aria-hidden'), 'true');
  assert.equal(printButton.hidden, true);
  let printed = 0;
  dom.window.print = () => printed++;
  dom.window.eval(browserSource('src/main.js'));
  assert.equal(printButton.hidden, false);
  printButton.click();
  assert.equal(printed, 1);
  const printStyles = new JSDOM(`<style>${fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8')}</style>`);
  const media = [...printStyles.window.document.styleSheets[0].cssRules].find(rule => rule.conditionText === 'print');
  assert.ok(media);
  for (const selector of ['.site-header', '.site-footer', '.resume-toolbar', '.resume-export-status']) {
    assert.ok([...media.cssRules].some(rule => rule.selectorText?.includes(selector) && rule.style.display === 'none'));
  }
  assert.ok(![...media.cssRules].some(rule => rule.selectorText?.includes('.resume-header') && rule.style?.display === 'none'));
  printStyles.window.close();
  assert.equal(doc.querySelector('.resume-download'), null);
  assert.equal(fs.existsSync(path.join(output, 'assets/resume.pdf')), false);
  dom.window.close();
});

test('resume image exports current content without controls or changing the live theme', async () => {
  const { initializeResumeImageExport } = await import('../src/resume-image.js');
  const dom = new JSDOM(html('about'));
  const doc = dom.window.document;
  doc.documentElement.dataset.theme = 'dark';
  doc.querySelector('.resume-entry li').textContent = '修改后最新的简历内容';
  const resume = doc.querySelector('.resume-document');
  const original = resume.outerHTML;
  const button = doc.querySelector('[data-export-resume-image]');
  assert.equal(button.hidden, true);
  assert.equal(doc.querySelector('script[src="/assets/resume-image.js"]').type, 'module');
  assert.ok(fs.existsSync(path.join(output, 'assets/html2canvas-1.4.1.min.js')));
  assert.ok(!html('').includes('/assets/resume-image.js'));
  let calls = 0;
  let saved;
  const blob = new Blob(['png test payload'], { type: 'image/png' });
  const exportImage = initializeResumeImageExport(doc, {
    renderer: async () => async (element, options) => {
      calls++;
      assert.equal(element, resume);
      assert.equal(options.windowWidth, 960);
      assert.equal(options.scrollY, 0);
      assert.equal(options.backgroundColor, '#ffffff');
      const clone = new JSDOM(html('about'));
      const sheet = clone.window.document.querySelector('.resume-document');
      sheet.replaceWith(element.cloneNode(true));
      const current = clone.window.document.querySelector('.resume-document');
      current.getBoundingClientRect = () => ({ width: 880, height: 2500 });
      await options.onclone(clone.window.document, current);
      assert.equal(clone.window.document.documentElement.dataset.theme, 'light');
      assert.equal(clone.window.document.body.children.length, 1);
      assert.equal(clone.window.document.querySelector('.site-header'), null);
      assert.equal(current.querySelector('.resume-case-link'), null);
      assert.ok(current.textContent.includes('修改后最新的简历内容'));
      assert.equal(current.querySelectorAll('.resume-section').length, 4);
      assert.equal(current.querySelectorAll('.resume-entry').length, 6);
      assert.ok(current.classList.contains('resume-image-sheet'));
      assert.ok(options.scale > 1 && options.scale <= 2);
      assert.ok(880 * 2500 * options.scale ** 2 <= 5_000_001);
      clone.window.close();
      return { toBlob(callback, type) { assert.equal(type, 'image/png'); callback(blob); } };
    },
    save: async (image, filename) => { saved = { image, filename }; },
  });
  assert.equal(button.hidden, false);
  const pending = exportImage();
  assert.equal(button.disabled, true);
  await exportImage();
  await pending;
  assert.equal(calls, 1);
  assert.equal(saved.image, blob);
  assert.equal(saved.filename, '陈雨桐-简历.png');
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, '导出图片');
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(resume.outerHTML, original);
  assert.ok(doc.querySelector('[data-resume-export-status]').textContent.includes('图片已生成'));
  dom.window.close();
});

test('failed resume image exports allow retry and remove rendering frames', async () => {
  const { initializeResumeImageExport, renderResumeImage } = await import('../src/resume-image.js');
  const dom = new JSDOM(html('about'));
  const doc = dom.window.document;
  let attempts = 0;
  const exportImage = initializeResumeImageExport(doc, {
    renderer: async () => { attempts++; throw new Error('Offline'); },
    save: () => assert.fail('Failed export must not download'),
  });
  await exportImage();
  assert.ok(doc.querySelector('[data-resume-export-status]').textContent.includes('请重试'));
  assert.equal(doc.querySelector('[data-export-resume-image]').disabled, false);
  assert.equal(doc.querySelector('[data-export-resume-image]').hasAttribute('aria-busy'), false);
  await exportImage();
  assert.equal(attempts, 2);
  await assert.rejects(renderResumeImage(doc.querySelector('.resume-document'), async () => {
    const frame = doc.createElement('iframe');
    frame.className = 'html2canvas-container';
    doc.body.append(frame);
    return { toBlob(callback) { callback(null); } };
  }), /Image encoding failed/);
  assert.equal(doc.querySelector('.html2canvas-container'), null);
  assert.ok(doc.querySelector('.resume-document'));
  dom.window.close();
});

test('static pagination covers each article exactly once and SEO includes new pages', () => {
  const links = [];
  for (let page = 1; page <= Math.ceil(posts.length / 6); page++) {
    const route = page === 1 ? 'blog' : `blog/page/${page}`;
    const doc = documentAt(route);
    links.push(...[...doc.querySelectorAll('#page-posts .post-title')].map(a => a.getAttribute('href')));
    assert.equal(doc.querySelector('link[rel=canonical]').href, `https://example.com/${route}/`);
  }
  assert.deepEqual(links, posts.map(p => `/blog/${p.slug}/`));
  const sitemap = fs.readFileSync(path.join(output, 'sitemap.xml'), 'utf8');
  for (const route of ['/', '/about/', '/explore/', '/blog/page/2/']) assert.ok(sitemap.includes(`<loc>https://example.com${route}</loc>`));
  assert.equal((fs.readFileSync(path.join(output, 'feed.xml'), 'utf8').match(/<item>/g) || []).length, posts.length);
  assert.ok(!html('').includes('http-equiv="refresh"'));
});

function interactive(route) {
  const dom = new JSDOM(html(route), { url: 'https://example.com/', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.matchMedia = () => ({matches:false, addEventListener(){}});
  dom.window.eval(fs.readFileSync(path.join(root, 'src/theme.js'), 'utf8'));
  return dom;
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('search finds posts outside the current page, combines category filters and restores pagination', async () => {
  const dom = interactive('blog');
  const {window} = dom; const doc = window.document;
  window.fetch = async () => ({ ok:true, json:async()=>JSON.parse(fs.readFileSync(path.join(output,'assets/search-index.json'))) });
  window.eval(browserSource('src/main.js'));
  const search = doc.querySelector('#post-search');
  search.value = posts.at(-1).title;
  search.dispatchEvent(new window.Event('input'));
  await settle();
  assert.equal(doc.querySelectorAll('#search-results .post-row').length, 1);
  assert.equal(doc.querySelector('#search-results a').getAttribute('href'), `/blog/${posts.at(-1).slug}/`);
  assert.equal(doc.querySelector('.pagination').hidden, true);
  search.value = ''; search.dispatchEvent(new window.Event('input')); await settle();
  assert.equal(doc.querySelector('.pagination').hidden, false);
  const category = [...doc.querySelectorAll('[data-filter]')].find(e=>e.dataset.filter===posts.at(-1).category);
  category.click(); await settle();
  assert.equal(doc.querySelectorAll('#search-results .post-row').length, posts.filter(p=>p.category===posts.at(-1).category).length);
  search.value = 'no-match-example-xyz'; search.dispatchEvent(new window.Event('input')); await settle();
  assert.equal(doc.querySelector('#no-results').hidden, false);
  dom.window.close();
});

test('failed and stale search requests keep static pages usable', async () => {
  const dom = interactive('blog/page/2'); const {window} = dom; const doc = window.document;
  let resolve;
  window.fetch = () => new Promise(done=>{resolve=done;});
  window.eval(browserSource('src/main.js'));
  const search = doc.querySelector('#post-search');
  search.value = 'AI'; search.dispatchEvent(new window.Event('input'));
  search.value = ''; search.dispatchEvent(new window.Event('input'));
  resolve({ok:false}); await settle();
  assert.equal(doc.querySelector('#search-status').hidden, true);
  window.fetch = async()=>{throw new Error('offline');};
  search.value='AI'; search.dispatchEvent(new window.Event('input')); await settle();
  assert.equal(doc.querySelector('#page-posts').hidden, false);
  assert.equal(doc.querySelector('.pagination').hidden, false);
  assert.match(doc.querySelector('#search-status').textContent,/重新输入/);
  dom.window.close();
});

test('theme toggles and survives page initialization; restricted storage does not break it', () => {
  const dom = interactive(''); const {window} = dom;
  const theme = fs.readFileSync(path.join(root,'src/theme.js'),'utf8');
  window.eval(browserSource('src/main.js'));
  window.document.querySelector('[data-theme-toggle]').click();
  assert.equal(window.document.documentElement.dataset.theme,'dark');
  window.eval(theme);
  assert.equal(window.siteTheme.current,'dark');
  Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked');}});
  window.eval(theme); window.siteTheme.toggle();
  assert.equal(window.siteTheme.current,'dark');
  dom.window.close();
});

test('room uses published content and all five experiences work without WebGL', () => {
  const dom = interactive('explore'); const {window} = dom; const doc = window.document;
  const errors=[]; window.addEventListener('error',event=>errors.push(event.error));
  const data = JSON.parse(doc.querySelector('#room-content').textContent);
  assert.equal(data.zones[0].links.length,posts.length);
  assert.equal(data.zones[1].links.length,1);
  assert.equal(data.journal[0].title,posts[0].title);
  assert.ok(data.journal[0].url.startsWith('/blog/'));
  window.eval(browserSource('src/room-experiences.js', 'roomExperiences'));
  window.createExperiences = window.roomExperiences.createExperiences;
  window.createExperiences({panel:doc.querySelector('#room-panel'),tooltip:doc.querySelector('#room-tooltip'),buttons:[...doc.querySelectorAll('[data-zone]')],data});
  for (const zone of ['books','desk','wall','notebook','plant']) {
    doc.querySelector(`[data-zone="${zone}"]`).click();
    assert.equal(doc.querySelector('#room-panel').hidden,false);
    if(zone==='books') {
      doc.querySelector(`[data-action="book"][data-index="${posts.length - 1}"]`).click();
      assert.match(doc.querySelector('.experience-link').href,new RegExp(posts.at(-1).slug));
    }
    if(zone==='desk') {
      assert.equal(doc.querySelector('.experience-link').getAttribute('href'), '/about/');
      assert.equal(doc.querySelector('.desktop-document h3').textContent, '陈雨桐');
      assert.match(doc.querySelector('.desktop-document p').textContent, /近千台云桌面/);
    }
    if(zone==='plant') doc.querySelector('[data-action="water"]').click();
    if(zone==='wall') doc.querySelector('[data-action="reveal"]').click();
    doc.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}));
    assert.equal(doc.querySelector('#room-panel').hidden,true);
    assert.equal(doc.activeElement.dataset.zone,zone);
  }
  assert.equal(doc.querySelector('#room-discovery-count').textContent,'5');
  assert.deepEqual(errors,[]);
  dom.window.close();
});

test('room excerpts never expose private source markers or raw markup', () => {
  const excerpts=buildModule.publicExcerpts('来源：[[raw/private]]\n\n/root/code/private\n\nPublic **note**.\n\n<script>alert(1)</script>');
  assert.deepEqual(excerpts,['Public note.','<script>alert(1)</script>']);
});
