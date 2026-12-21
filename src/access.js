import {
  createDemoState,
  normalizeDemoState,
  signInDemo,
  signOutDemo,
} from './access-state.js';
import { updateAccountTrigger } from './account-trigger.js';
import { initializeAccountMenu } from './account-menu.js';

const STORAGE_KEY = 'arviva-access-preview-v1';
const DEMO_CODE = '123456';
const DEMO_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function initializeAccess(onOpen = () => {}, profile = {}) {
  const loginDialog = document.querySelector('[data-login-dialog]');
  const form = loginDialog?.querySelector('[data-login-form]');
  const email = form?.querySelector('input[name="email"]');
  const code = form?.querySelector('input[name="code"]');
  const loginStatus = loginDialog?.querySelector('[data-login-status]');
  if (!loginDialog || !form || !email || !code || !loginStatus) return;
  const accountMenu = initializeAccountMenu();

  const demoEnabled = DEMO_HOSTS.has(window.location.hostname);
  let state = createDemoState();
  let storage = null;
  let storageAvailable = demoEnabled;
  let ignoredCloseEvents = 0;
  let returnTarget = null;
  let issuedEmail = null;

  if (demoEnabled) {
    restoreState();
    persistState();
  }

  function restoreState() {
    state = createDemoState();
    storage = null;
    storageAvailable = demoEnabled;
    if (!demoEnabled) return;
    let storedValue = null;
    try {
      storage = window.sessionStorage;
      storedValue = storage.getItem(STORAGE_KEY);
    } catch {
      storageAvailable = false;
    }
    if (storedValue) {
      try {
        state = normalizeDemoState(JSON.parse(storedValue));
      } catch {
        state = createDemoState();
      }
    }
  }

  function signedIn() {
    return demoEnabled && state.signedIn;
  }

  function setText(selector, value, root = document) {
    root.querySelectorAll(selector).forEach(element => { element.textContent = value; });
  }

  function setHidden(selector, hidden, root = document) {
    root.querySelectorAll(selector).forEach(element => { element.hidden = hidden; });
  }

  function announce(message) {
    setText('[data-access-announcement]', message);
    setHidden('[data-access-announcement]', !message);
  }

  function persistState() {
    if (!demoEnabled || !storageAvailable) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      storageAvailable = false;
    }
  }

  function updateState(nextState) {
    state = nextState;
    persistState();
    refreshPage();
  }

  function refreshPage() {
    const authenticated = signedIn();
    updateAccountTrigger(document, authenticated ? 'Demo account' : '');
    accountMenu?.setAuthenticated(authenticated);
    accountMenu?.setBusy(false);
    setHidden('[data-demo-notice]', !demoEnabled);
    setHidden('[data-storage-note]', !demoEnabled || storageAvailable);
    if (demoEnabled && !storageAvailable) {
      setText('[data-storage-note]', 'Preview storage is unavailable. This page will keep your demo progress in memory; refreshing or changing pages will reset it.');
    }
    renderLogin();
    profile.onSession?.({ authenticated });
  }

  function resetLogin() {
    form.reset();
    issuedEmail = null;
    loginStatus.textContent = '';
    setText('[data-login-demo]', 'Local preview only. Select Send code to get a demo code. No verification email is sent.', loginDialog);
  }

  function renderLogin() {
    const authenticated = signedIn();
    form.hidden = authenticated;
    setHidden('[data-login-session]', !authenticated, loginDialog);
    setHidden('[data-login-demo]', !demoEnabled || authenticated, loginDialog);
    setText('#login-title', authenticated ? 'Demo account' : demoEnabled ? 'Preview sign-in' : 'Welcome back', loginDialog);
    setText('#login-description', authenticated
      ? 'You are signed in to the local preview.'
      : demoEnabled ? 'Use your email and the demo code to preview sign-in.'
        : 'Log in with your email. No password needed.', loginDialog);
    setText('#login-availability', demoEnabled
      ? `Demo only. No real account, verification email or payment is created.${storageAvailable ? '' : ' Preview storage is unavailable; refreshing or changing pages resets this session.'}`
      : 'Email sign-in is not available yet. No verification emails can be sent.', loginDialog);
  }

  function dismissFlow() {
    accountMenu?.close();
    const trigger = returnTarget;
    returnTarget = null;
    if (loginDialog.open) {
      ++ignoredCloseEvents;
      loginDialog.close();
    }
    resetLogin();
    if (trigger?.isConnected) trigger.focus();
  }

  function wireLoginDialog(dialog) {
    let pointerStartedOutside = false;
    let pointerStart = null;
    const isOutside = event => {
      const bounds = dialog.getBoundingClientRect();
      return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
    };
    dialog.querySelector('[data-login-close]')?.addEventListener('click', dismissFlow);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      dismissFlow();
    });
    dialog.addEventListener('close', () => {
      pointerStartedOutside = false;
      pointerStart = null;
      // Ignore the queued close event when dismissFlow already reset the dialog.
      if (ignoredCloseEvents) { --ignoredCloseEvents; return; }
      if (!dialog.open) dismissFlow();
    });
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || !dialog.open) return;
      const focusable = [...dialog.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')]
        .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') &&
          !element.closest('[hidden],[inert]') && element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible');
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    });
    dialog.addEventListener('pointerdown', event => {
      pointerStartedOutside = event.button === 0 && event.target === dialog && isOutside(event);
      pointerStart = { x: event.clientX, y: event.clientY };
    });
    dialog.addEventListener('pointermove', event => {
      if (pointerStart && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 5) pointerStartedOutside = false;
    });
    dialog.addEventListener('pointercancel', () => { pointerStartedOutside = false; pointerStart = null; });
    dialog.addEventListener('click', event => {
      const closeFromBackdrop = pointerStartedOutside && event.target === dialog && isOutside(event);
      pointerStartedOutside = false;
      pointerStart = null;
      if (closeFromBackdrop) dismissFlow();
    });
  }

  wireLoginDialog(loginDialog);
  document.querySelectorAll('[data-login-open]').forEach(trigger => trigger.addEventListener('click', () => {
    announce('');
    if (signedIn() && accountMenu?.owns(trigger)) {
      onOpen();
      returnTarget = trigger;
      accountMenu.toggle();
      return;
    }
    returnTarget = trigger;
    resetLogin();
    renderLogin();
    onOpen();
    accountMenu?.close();
    if (!loginDialog.open) loginDialog.showModal();
    const target = signedIn() ? loginDialog.querySelector('[data-demo-logout]') : email;
    (target || loginDialog.querySelector('button:not(:disabled)') || loginDialog).focus();
  }));
  email.addEventListener('input', () => {
    loginStatus.textContent = '';
    if (issuedEmail !== null && email.value.trim() !== issuedEmail) {
      issuedEmail = null;
      code.value = '';
      loginStatus.textContent = 'Your email changed. Select Send code again before signing in.';
      setText('[data-login-demo]', 'Select Send code again to get a demo code for the updated email. No email is sent.', loginDialog);
    }
  });
  code.addEventListener('input', () => { loginStatus.textContent = ''; });
  form.querySelector('[data-login-send-code]')?.addEventListener('click', () => {
    loginStatus.textContent = '';
    if (!email.reportValidity()) return;
    if (!demoEnabled) {
      loginStatus.textContent = 'Email sign-in is not available yet. No code has been sent.';
      return;
    }
    issuedEmail = email.value.trim();
    code.value = '';
    loginStatus.textContent = 'Demo code: 123456. No email has been sent.';
    setText('[data-login-demo]', 'Demo code: 123456. This code only works in the local preview; no email has been sent.', loginDialog);
    code.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    loginStatus.textContent = '';
    if (!form.reportValidity()) return;
    if (!demoEnabled) {
      loginStatus.textContent = 'Email sign-in is not available yet. You have not been signed in.';
      return;
    }
    if (!issuedEmail || issuedEmail !== email.value.trim()) {
      loginStatus.textContent = 'Select Send code for this email before signing in.';
      return;
    }
    if (code.value !== DEMO_CODE) {
      loginStatus.textContent = 'Enter the demo code shown after selecting Send code.';
      return;
    }
    const loginEmail = email.value.trim().toLowerCase();
    updateState(signInDemo(state));
    dismissFlow();
    announce('Signed in successfully.');
    profile.onSignIn?.({ authenticated: true, email: loginEmail, profileComplete: false });
  });

  document.querySelectorAll('[data-demo-logout], [data-account-logout]').forEach(button => button.addEventListener('click', () => {
    if (!demoEnabled) return;
    updateState(signOutDemo(state));
    dismissFlow();
    announce('Signed out of the demo account.');
  }));
  window.addEventListener('pagehide', () => { dismissFlow(); });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    dismissFlow();
    // BFCache retains the old closure; another page may have changed this session.
    restoreState();
    refreshPage();
    announce('');
  });

  resetLogin();
  refreshPage();
}
