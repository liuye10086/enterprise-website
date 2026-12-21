import assert from 'node:assert/strict';
import test from 'node:test';
import * as access from '../src/access-state.js';

const freshState = () => ({
  version: 1,
  signedIn: false,
  products: {
    'module-01': { trialUsed: false, paid: false },
    'module-02': { trialUsed: false, paid: false },
  },
});

function deepFreeze(value) {
  Object.values(value).forEach((child) => {
    if (child && typeof child === 'object') deepFreeze(child);
  });
  return Object.freeze(value);
}

test('catalog preserves the two exact destinations and is immutable', () => {
  assert.deepEqual(access.PRODUCTS, [
    { id: 'module-01', number: '01', name: 'Research Platform', destination: 'Research Platform', url: '/research-platform' },
    { id: 'module-02', number: '02', name: 'Prediction Platform', destination: 'Prediction Platform', url: '/prediction-platform' },
  ]);
  assert.ok(Object.isFrozen(access.PRODUCTS));
  for (const product of access.PRODUCTS) assert.ok(Object.isFrozen(product));
});

test('new demo states begin signed out with fresh independent product records', () => {
  const first = access.createDemoState();
  const second = access.createDemoState();
  assert.deepEqual(first, freshState());
  first.products['module-01'].trialUsed = true;
  assert.deepEqual(second, freshState());
  assert.equal(first.products['module-02'].trialUsed, false);
});

test('normalization preserves only current-version literal true flags', () => {
  const raw = deepFreeze({
    version: 1,
    signedIn: true,
    email: 'private@example.com',
    code: '123456',
    products: {
      'module-01': { trialUsed: true, paid: 'true', email: 'private@example.com' },
      'module-02': { trialUsed: 1, paid: true, price: 100 },
      unknown: { trialUsed: true, paid: true },
    },
  });
  const normalized = access.normalizeDemoState(raw);
  assert.deepEqual(normalized, {
    version: 1,
    signedIn: true,
    products: {
      'module-01': { trialUsed: true, paid: false },
      'module-02': { trialUsed: false, paid: true },
    },
  });
  assert.notEqual(normalized, raw);
  assert.notEqual(normalized.products, raw.products);
  assert.notEqual(normalized.products['module-01'], raw.products['module-01']);
});

test('bad storage and unsupported versions recover to the initial state', () => {
  for (const raw of [null, undefined, false, 1, 'invalid JSON', [], {}, { version: 2, signedIn: true }, { version: '1', signedIn: true }]) {
    assert.deepEqual(access.normalizeDemoState(raw), freshState());
  }
});

test('partial current-version storage defaults missing and malformed flags safely', () => {
  for (const raw of [
    { version: 1, signedIn: 'true', products: null },
    { version: 1, signedIn: 1, products: [] },
    { version: 1, products: { 'module-01': true, 'module-02': { paid: 'yes' } } },
  ]) {
    assert.deepEqual(access.normalizeDemoState(raw), freshState());
  }
});

test('unknown or inherited stored properties cannot grant access', () => {
  const inherited = Object.create({ version: 1, signedIn: true, products: { 'module-01': { paid: true } } });
  assert.deepEqual(access.normalizeDemoState(inherited), freshState());
  const productFlags = Object.create({ paid: true, trialUsed: true });
  const raw = { version: 1, products: { 'module-01': productFlags } };
  assert.deepEqual(access.normalizeDemoState(raw), freshState());
});

test('preview login and logout preserve historical product flags without mutating stored records', () => {
  const state = freshState();
  state.products['module-01'].trialUsed = true;
  state.products['module-02'].paid = true;
  const original = structuredClone(state);
  const signedIn = access.signInDemo(deepFreeze(state));
  const signedOut = access.signOutDemo(deepFreeze(signedIn));
  assert.deepEqual(state, original);
  assert.deepEqual(signedIn, { ...original, signedIn: true });
  assert.deepEqual(signedOut, original);
  for (const [previous, next] of [[state, signedIn], [signedIn, signedOut]]) {
    assert.notEqual(next.products, previous.products);
    for (const { id } of access.PRODUCTS) assert.notEqual(next.products[id], previous.products[id]);
  }
});

test('product links reject unknown IDs, including prototype names', () => {
  for (const id of ['module-03', '', '__proto__', 'constructor', undefined, null, 1]) {
    assert.throws(() => access.getProductDestination(id, 'http://localhost:4173/'), /Unknown product/);
    assert.throws(() => access.getProductProductionUrl(id), /Unknown product/);
  }
});
