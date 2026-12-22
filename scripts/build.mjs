import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadArticles } from '../src/content.mjs';
import { renderPages } from '../src/render.mjs';
import {outputPath,completeOutputBuild} from './output-manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mediaPath = /\/assets\/(?:images|videos|research)\/[a-zA-Z0-9._/-]+/g;

async function fileVersion(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex').slice(0, 16);
}

function versionPage(html, versions, url) {
  // Native imports resolve through the same content-versioned URLs as the
  // preload hints. Runtime configuration stays at its original, uncached URL.
  const tour = html.includes('id="project-tour"');
  const scripts = Object.keys(versions).filter(name => /\.m?js$/.test(name) && (tour || name !== '/project-tour.js'));
  const imports = Object.fromEntries(scripts.map(name => [name, url(name)]));
  const map = '<script type="importmap">' + JSON.stringify({imports}) + '</script>';
  const preload = ['/runtime-config.js', ...scripts.filter(name => name !== '/main.js' && name !== '/project-tour.js')]
    .map(name => '<link rel="modulepreload" href="' + url(name) + '">').join('');
  return html.replace(/\b(src|href|poster)="(\/[^"]+)"/g, (_, attr, ref) => attr + '="' + url(ref) + '"')
    .replace('<script type="module"', () => map + preload + '<script type="module"');
}

export async function build() {
  const backupRoot = path.join(root,'backup','2026-10-10');
  const dist = path.join(root,'dist');
  const pages = await renderPages({articles:await loadArticles(backupRoot),backupRoot});
  await mkdir(dist,{recursive:true});
  const owned = [];
  const sources = new Map();
  const versions = {};
  const url = name => versions[name] ? name + '?v=' + versions[name] : name;
  for (const name of ['prediction-demo.html','styles.css','brand-theme.css','project-tour.css','project-tour.js','profile.css','profile.js','account-menu.css','account-menu.js','locale-profile-zh.mjs','main.js','access.js','access-state.js','access-live.js','account-trigger.js','module-highlight.js','runtime-config.js','i18n.js','locale-site-zh.mjs','locale-access-zh.mjs','locale-articles-zh.mjs','locale-drug-design-zh.mjs']) {
    sources.set(name, await readFile(path.join(root,'src',name),'utf8'));
  }
  const assets = new Set([...pages.values(), ...sources.values()].join('\n').match(mediaPath) || []);
  for (const asset of assets) {
    const relative = asset.slice('/assets/'.length);
    if (relative.split('/').includes('..')) throw new Error(`Unsafe asset path: ${asset}`);
    const target = await outputPath(dist,`assets/${relative}`);
    const source = relative.startsWith('research/') ? path.join(root,'src','assets') : backupRoot;
    await copyFile(path.join(source,relative),target);
    versions[asset] = await fileVersion(target);
    owned.push(`assets/${relative}`);
  }
  for (const [name, source] of sources) {
    const text = name.endsWith('.css') ? source.replace(mediaPath, url) : source;
    const target = await outputPath(dist, name);
    await writeFile(target, text, 'utf8');
    if (name !== 'runtime-config.js' && !name.endsWith('.html')) versions['/' + name] = await fileVersion(target);
    owned.push(name);
  }
  for (const [route,html] of pages) {
    const relative = route === '/' ? 'index.html' : route.endsWith('.html') ? route.slice(1) : `${route.slice(1)}/index.html`;
    const target = await outputPath(dist,relative);
    await writeFile(target, versionPage(html, versions, url), 'utf8');
    owned.push(relative);
  }
  await writeFile(await outputPath(dist,'.asset-versions.json'), JSON.stringify(versions), 'utf8');
  owned.push('.asset-versions.json');
  await writeFile(await outputPath(dist,'robots.txt'),'User-agent: *\nAllow: /\n','utf8');
  owned.push('robots.txt');
  await completeOutputBuild(dist,owned);
  console.log(`Built ${pages.size} pages and ${assets.size} local media assets in dist/`);
  return {pageCount:pages.size,assetCount:assets.size};
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await build();
}
