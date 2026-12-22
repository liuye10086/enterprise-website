import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeFormLanguage } from '../src/main.js';

function fixture() {
  const listeners = new Map();
  const root = {
    documentElement: { lang: 'en' },
    addEventListener(type, handler, capture) {
      if (type === 'invalid') assert.equal(capture, true, 'invalid does not bubble');
      listeners.set(type, handler);
    },
  };
  initializeFormLanguage(root);
  return {
    root,
    dispatch: (type, target = root) => listeners.get(type)?.({ target }),
  };
}

function field(validity, attrs = {}) {
  return {
    validity, ...attrs,
    setCustomValidity(message) {
      this.validationMessage = message;
      this.validity.customError = Boolean(message);
    },
  };
}

test('validation uses the page language for required contact, profile and sign-in fields', () => {
  const { root, dispatch } = fixture();
  for (const [lang, missing, email, tooLong] of [
    ['en', 'Please fill out this field.', 'Please enter a valid email address.', 'Use at most 100 characters.'],
    ['zh-CN', '请填写此字段。', '请输入有效的邮箱地址。', '最多可输入 100 个字符。'],
  ]) {
    root.documentElement.lang = lang;
    for (const [control, message] of [
      [field({ valueMissing: true }), missing],
      [field({ typeMismatch: true }, { type: 'email' }), email],
      [field({ tooLong: true }, { maxLength: 100 }), tooLong],
    ]) {
      dispatch('invalid', control);
      assert.equal(control.validationMessage, message);
    }
  }
});

test('phone and code errors reuse the translated format hint until input or change', () => {
  const { root, dispatch } = fixture();
  for (const [lang, title, event] of [
    ['en', 'Enter an 11-digit mainland China mobile number', 'input'],
    ['zh-CN', '请输入 6 位验证码', 'change'],
  ]) {
    root.documentElement.lang = lang;
    const control = field({ patternMismatch: true }, { title });
    dispatch('invalid', control);
    assert.equal(control.validationMessage, title);
    dispatch(event, control);
    assert.equal(control.validity.customError, false);
  }
});

test('switching languages clears previous messages and leaves unrelated custom errors alone', () => {
  const { root, dispatch } = fixture();
  const control = field({ valueMissing: true });
  const other = field({ valueMissing: true });
  other.setCustomValidity('Separate validation');
  dispatch('invalid', control);
  dispatch('invalid', other);
  root.documentElement.lang = 'zh-CN';
  dispatch('arviva-language-change');
  assert.equal(control.validity.customError, false);
  assert.equal(other.validationMessage, 'Separate validation');
  dispatch('invalid', control);
  assert.equal(control.validationMessage, '请填写此字段。');
});

test('reset and button activation release stale errors before validating programmatically filled forms', () => {
  const { dispatch } = fixture();
  const form = {};
  const control = field({ valueMissing: true }, { form });
  dispatch('invalid', control);
  dispatch('reset', form);
  assert.equal(control.validity.customError, false);
  dispatch('invalid', control);
  control.validity.valueMissing = false;
  dispatch('click', { closest: selector => selector === 'button' ? { form } : null });
  assert.equal(control.validity.customError, false);
});
