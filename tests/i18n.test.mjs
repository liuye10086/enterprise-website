import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFile } from 'node:fs/promises';

import * as i18n from '../src/i18n.js';

function languageFixture(storage) {
  const attributes = new Map();
  const events = new Map();
  const toggle = {
    setAttribute: (key, value) => attributes.set(key, value),
    addEventListener: (event, listener) => events.set(event, listener),
  };
  const root = {
    defaultView: Object.assign(new EventTarget(), { localStorage: storage, MutationObserver: class { observe() {} disconnect() {} } }),
    documentElement: { lang: 'en' },
    createTreeWalker: () => ({ nextNode: () => null }),
    querySelectorAll: selector => selector === '[data-language-toggle]' ? [toggle] : [],
  };
  const language = i18n.initializeLanguage(root);
  return { root, language, attributes, click: () => events.get('click')?.() };
}

test('language switch toggles both ways and restores the saved preference on another page', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const ui = languageFixture(storage);
  assert.equal(ui.root.documentElement.lang, 'en');
  assert.equal(ui.attributes.get('aria-checked'), 'false');
  ui.click();
  assert.equal(ui.root.documentElement.lang, 'zh-CN');
  assert.equal(ui.attributes.get('aria-checked'), 'true');
  assert.equal(languageFixture(storage).language.locale, 'zh-CN');
  ui.click();
  assert.equal(ui.root.documentElement.lang, 'en');
  assert.equal(ui.attributes.get('aria-checked'), 'false');
  assert.equal(storage.getItem(i18n.LANGUAGE_KEY), 'en');
});

test('language switch still works when preference storage is blocked', () => {
  const ui = languageFixture({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
  ui.click();
  assert.equal(ui.language.locale, 'zh-CN');
  ui.click();
  assert.equal(ui.language.locale, 'en');
});

test('history restores and other tabs follow the latest preference without writing it back', () => {
  let value = 'zh-CN';
  const ui = languageFixture({ getItem: () => value, setItem: () => assert.fail('unexpected preference write') });
  const send = (type, fields) => ui.root.defaultView.dispatchEvent(Object.assign(new Event(type), fields));
  value = 'en';
  send('pageshow', { persisted: true });
  assert.equal(ui.language.locale, 'en');
  assert.equal(ui.attributes.get('aria-checked'), 'false');
  value = 'zh-CN';
  send('storage', { key: 'unrelated' });
  assert.equal(ui.language.locale, 'en');
  send('storage', { key: i18n.LANGUAGE_KEY });
  assert.equal(ui.root.documentElement.lang, 'zh-CN');
  value = null;
  send('storage', { key: null });
  assert.equal(ui.language.locale, 'en');
  ui.language.disconnect();
  value = 'zh-CN';
  send('storage', { key: i18n.LANGUAGE_KEY });
  assert.equal(ui.language.locale, 'en');
});

test('Chinese renders before the module graph, then the live translator restores exact English', async () => {
  const html = await readFile('dist/about/index.html', 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  assert.equal(scripts.length, 1);
  const stored = { getItem: () => 'zh-CN', setItem() {} };
  const flags = new Set();
  const title = { nodeValue: 'About Us | Arviva Therapeutics' };
  const text = { nodeValue: 'Home Page' };
  let onParsed;
  const document = {
    defaultView: Object.assign(new EventTarget(), { localStorage: stored, MutationObserver: class { observe() {} disconnect() {} } }),
    documentElement: {
      lang: 'en', setAttribute: name => flags.add(name),
      hasAttribute: name => flags.has(name), removeAttribute: name => flags.delete(name),
    },
    addEventListener(name, listener) { if (name === 'readystatechange') onParsed = listener; },
    createTreeWalker() { const nodes = onParsed ? [title, text] : [title]; return { nextNode: () => nodes.shift() }; },
    querySelectorAll: () => [],
  };
  const context = { document, localStorage: stored };
  runInNewContext(scripts[0], context);
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.ok(flags.has('data-locale-pending'));
  assert.equal(title.nodeValue, '关于我们 | Arviva Therapeutics');
  onParsed();
  assert.equal(flags.size, 0);
  assert.equal(text.nodeValue, '首页');
  const language = i18n.initializeLanguage(document);
  language.setLocale('en');
  assert.equal(title.nodeValue, 'About Us | Arviva Therapeutics');
  assert.equal(text.nodeValue, 'Home Page');
  assert.equal(document.arvivaInitialText, undefined);
});

test('English is the default and only the two supported language choices persist', () => {
  assert.equal(i18n.readPreferredLocale({ getItem: () => null }), 'en');
  assert.equal(i18n.readPreferredLocale({ getItem: () => 'zh-CN' }), 'zh-CN');
  assert.equal(i18n.readPreferredLocale({ getItem: () => 'fr' }), 'en');
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(i18n.readPreferredLocale(blocked), 'en');
  assert.equal(i18n.writePreferredLocale(blocked, 'zh-CN'), false);
  const writes = [];
  assert.equal(i18n.writePreferredLocale({ setItem: (...args) => writes.push(args) }, 'zh-CN'), true);
  assert.deepEqual(writes, [['arviva.language', 'zh-CN']]);
});

test('localization preserves surrounding whitespace, unknown content and user identities', () => {
  assert.equal(i18n.translateText('  Home Page\n', 'zh-CN'), '  首页\n');
  assert.equal(i18n.translateText('Home Page', 'en'), 'Home Page');
  assert.equal(i18n.translateText('someone+tag@example.com', 'zh-CN'), 'someone+tag@example.com');
  assert.equal(i18n.translateText('+8613800138000', 'zh-CN'), '+8613800138000');
  assert.equal(i18n.translateText('A new user message', 'zh-CN'), 'A new user message');
  assert.equal(i18n.translateText('Research Platform', 'zh-CN'), '研究平台');
});

test('switching back restores exact source text and late status updates become the new source', () => {
  assert.equal(typeof i18n.createTranslationCache, 'function');
  const resolve = i18n.createTranslationCache();
  const node = {};
  const chinese = resolve(node, 'text', '\nHome Page  ', 'zh-CN');
  assert.equal(chinese, '\n首页  ');
  assert.equal(resolve(node, 'text', chinese, 'zh-CN'), chinese);
  assert.equal(resolve(node, 'text', chinese, 'en'), '\nHome Page  ');
  const next = resolve(node, 'text', 'Log in', 'zh-CN');
  assert.equal(next, '登录');
  assert.equal(resolve(node, 'text', next, 'en'), 'Log in');
  assert.equal(resolve(node, 'title', 'Home Page', 'zh-CN'), '首页');
  assert.equal(resolve(node, 'text', 'Log in', 'en'), 'Log in');
});

test('dynamic countdowns and account messages retain their variables and restore on language change', () => {
  const resolve = i18n.createTranslationCache();
  const status = {};
  assert.equal(resolve(status, 'text', 'Resend in 60s', 'zh-CN'), '60 秒后重发');
  const next = resolve(status, 'text', 'Resend in 59s', 'zh-CN');
  assert.equal(next, '59 秒后重发');
  assert.equal(resolve(status, 'text', next, 'en'), 'Resend in 59s');
  assert.equal(i18n.translateText('Account: someone+tag@example.com', 'zh-CN'), '账户：someone+tag@example.com');
  assert.equal(i18n.translateText('Signed in as 138****8000', 'zh-CN'), '已登录：138****8000');
});

test('both product links and current preview and live login prompts are translated', () => {
  const zh = value => i18n.translateText(value, 'zh-CN');
  assert.equal(zh('Open product'), '打开产品');
  assert.equal(zh('Prediction Platform'), '预测平台');
  assert.equal(zh('Local sign-in preview. No email is sent.'), '本地登录流程预览，不会发送邮件。');
  assert.equal(zh('Phone / SMS'), '手机 / 短信');
  assert.equal(zh('Email'), '邮箱');
  assert.equal(zh('Your account'), '您的账户');
});
