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

  it('renders LoginPage with email, password, and Google/GitHub/Microsoft auth buttons', () => {
    const { getByText, getByLabelText, getByRole } = render(wrap(React.createElement(LoginPage, null)));
    assert.ok(getByText('Welcome Back!'));
    assert.ok(getByText('Workspace'));
    assert.ok(getByText('Features'));
    assert.ok(getByText('Solutions'));
    assert.ok(getByText('Resources'));
    assert.ok(getByRole('button', { name: /Continue with Google/i }));
    assert.ok(getByRole('button', { name: /GitHub Sign In/i }));
    assert.ok(getByRole('button', { name: /Microsoft Sign In/i }));
    const emailInput = getByLabelText('Email address') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'jordan@company.com' } });
    assert.equal(emailInput.value, 'jordan@company.com');
  });

  it('renders 3-stage RegisterPage: Stage 1 OTP/OAuth, Stage 2 circular photo/password, Stage 3 employee counter 0-10000', () => {
    const stage1 = render(wrap(React.createElement(RegisterPage, null)));
    assert.ok(stage1.getByText('Verify your email to get started'));
    assert.ok(stage1.getByRole('button', { name: /Verify Email/i }));
    assert.ok(stage1.getByRole('button', { name: /Continue with Google/i }));
    assert.ok(stage1.getByRole('button', { name: /GitHub Sign Up/i }));
    assert.ok(stage1.getByRole('button', { name: /Microsoft Sign Up/i }));

    const stage2 = render(wrap(React.createElement(RegisterPage, { initialStep: 2 })));
    assert.ok(stage2.getByLabelText('Upload profile photo'));
    const pwInput = stage2.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(pwInput, { target: { value: 'StrongPass123!' } });
    assert.ok(stage2.getByText('Password strength: Strong'));

    const stage3 = render(wrap(React.createElement(RegisterPage, { initialStep: 3 })));
    fireEvent.click(stage3.getByRole('button', { name: '10,000' }));
    const countInput = stage3.getByLabelText('Employee count input') as HTMLInputElement;
    assert.equal(countInput.value, '10000');
  });

  it('opens OllySpace Theme Studio and applies curated color theme palettes dynamically', () => {
    const { getByRole, getByText } = render(wrap(React.createElement(LoginPage, null)));
    fireEvent.click(getByRole('button', { name: /Customize color theme/i }));
    assert.ok(getByText('OllySpace Theme Studio'));
    fireEvent.click(getByRole('button', { name: /Apply Crimson Rose color theme/i }));
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-brand-600'),
      '190 24 93'
    );
    fireEvent.click(getByRole('button', { name: /Dark/i }));
    assert.ok(document.documentElement.classList.contains('dark'));
  });
});
