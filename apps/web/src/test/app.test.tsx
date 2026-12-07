import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost:5173/',
});

Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  sessionStorage: dom.window.sessionStorage,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
});
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
});

const React = await import('react');
const { render, fireEvent, cleanup } = await import('@testing-library/react');
const { MemoryRouter } = await import('react-router-dom');
const { LandingPage } = await import('../pages/LandingPage');
const { LoginPage, RegisterPage } = await import('../pages/AuthPages');
const { ToastProvider } = await import('../components/ui/Primitives');

function wrap(node: React.ReactElement) {
  return React.createElement(
    ToastProvider,
    null,
    React.createElement(MemoryRouter, null, node)
  );
}

describe('OllySpace Frontend UI Smoke & Component Tests', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders LandingPage with OllySpace branding and switches interactive preview tabs', () => {
    const { getByText, getAllByText } = render(wrap(React.createElement(LandingPage, null)));

    assert.ok(getAllByText('OllySpace').length >= 1);
    assert.ok(getByText('Everything Your Team Needs to Work Better Together.'));
    assert.ok(getByText('#engineering — Live Release Sync'));

    fireEvent.click(getByText('Projects & Kanban'));
    assert.ok(getByText('OllySpace 1.0 Launch — Sprint Board'));
  });

  it('renders LoginPage with email and password form fields', () => {
    const { getByText, getByLabelText } = render(wrap(React.createElement(LoginPage, null)));
    assert.ok(getByText('Welcome Back!'));
    assert.ok(getByText('Workspace'));
    assert.ok(getByText('Features'));
    assert.ok(getByText('Solutions'));
    assert.ok(getByText('Resources'));
    const emailInput = getByLabelText('Email address') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'jordan@company.com' } });
    assert.equal(emailInput.value, 'jordan@company.com');
  });

  it('renders RegisterPage with Plan Smart artwork, top logo, OTP verify, OAuth buttons, and password strength', () => {
    const { getByText, getByLabelText, getAllByAltText, getByRole } = render(
      wrap(React.createElement(RegisterPage, null))
    );
    assert.ok(getAllByAltText('Plan Smart. Collaborate Better. Grow Together.').length >= 1);
    assert.ok(getByText('Create your workspace'));
    assert.ok(getByRole('button', { name: /Verify Email/i }));
    assert.ok(getByRole('button', { name: /Continue with Google/i }));
    assert.ok(getByRole('button', { name: /GitHub Sign Up/i }));
    assert.ok(getByRole('button', { name: /Microsoft Sign Up/i }));
    const pwInput = getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(pwInput, { target: { value: 'StrongPass123!' } });
    assert.ok(getByText('Password strength: Strong'));
  });
});
