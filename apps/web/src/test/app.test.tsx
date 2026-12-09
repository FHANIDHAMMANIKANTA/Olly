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
const { MemoryRouter, Outlet, Route, Routes } = await import('react-router-dom');
const { LandingPage } = await import('../pages/LandingPage');
const { LoginPage, RegisterPage } = await import('../pages/AuthPages');
const { DirectMessagePage } = await import('../pages/app/DirectMessagePage');
const { MemberProfileModal } = await import('../components/MemberProfileModal');
const { useProfileModalStore } = await import('../stores/profileModalStore');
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

  it('opens OllySpace Theme Studio with Device mode only and applies curated lite dual-color palettes and custom left/right colors', () => {
    const { getByLabelText, getByRole, getByText, queryByRole } = render(
      wrap(React.createElement(LoginPage, null))
    );
    fireEvent.click(getByRole('button', { name: /Customize color theme/i }));
    assert.ok(getByText('OllySpace Theme Studio'));
    assert.equal(queryByRole('button', { name: /^Light$/i }), null);
    assert.equal(queryByRole('button', { name: /^Dark$/i }), null);
    assert.ok(getByRole('button', { name: /Device/i }));

    fireEvent.click(getByRole('button', { name: /Apply Rose & Petal color theme/i }));
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-brand-600'),
      '219 39 119'
    );
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-left-bg'),
      '252 231 243'
    );
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-right-bg'),
      '255 249 252'
    );

    fireEvent.change(getByLabelText('Custom left side color'), {
      target: { value: '#dbeafe' },
    });
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-left-bg'),
      '219 234 254'
    );
    fireEvent.change(getByLabelText('Custom right side color'), {
      target: { value: '#fef3c7' },
    });
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-right-bg'),
      '254 243 199'
    );

    fireEvent.click(getByRole('button', { name: /Device/i }));
    assert.ok(!document.documentElement.classList.contains('dark'));

    fireEvent.click(getByRole('button', { name: /Reset colors to black left and white right/i }));
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-left-bg'),
      '0 0 0'
    );
    assert.equal(
      document.documentElement.style.getPropertyValue('--olly-right-bg'),
      '255 255 255'
    );
    assert.ok(!document.documentElement.classList.contains('dark'));
  });

  it('opens OllySpace MemberProfileModal with Overview, Profile (without Work phone), and Organization tabs', () => {
    const sampleMembers = [
      {
        id: 'mem-1',
        userId: 'usr-lead',
        department: 'Engineering',
        role: { name: 'Owner' },
        user: {
          id: 'usr-lead',
          email: 'lead@ollyspace.com',
          fullName: 'Alex Rivera',
          jobTitle: 'VP Engineering',
          department: 'Engineering',
          location: 'San Francisco',
          timezone: 'America/Los_Angeles',
        },
      },
      {
        id: 'mem-2',
        userId: 'usr-srikanth',
        department: 'EOAAS IN HYD',
        role: { name: 'Member' },
        user: {
          id: 'usr-srikanth',
          email: 'dansrikanth@ollyspace.com',
          fullName: 'Srikanth Dande',
          displayName: 'dansrikanth',
          jobTitle: 'L45 - Senior Consultant, Technical Transformation',
          department: 'EOAAS IN HYD',
          location: 'US - Hyderabad',
          timezone: 'Asia/Kolkata',
          aboutMe: 'Technical transformation and enterprise workspace engineering.',
          presence: { status: 'active' },
        },
      },
    ];

    useProfileModalStore.getState().openProfile('usr-srikanth');
    const { getByRole, getByText, queryByText } = render(
      wrap(
        React.createElement(MemberProfileModal, {
          members: sampleMembers,
          userGroups: [
            {
              id: 'grp-1',
              name: 'Hyd Tech',
              handle: 'hyd-tech',
              members: [{ userId: 'usr-srikanth' }],
            },
          ],
        })
      )
    );

    assert.ok(getByText('Srikanth Dande'));
    assert.ok(getByText(/Work hours:/i));
    assert.ok(getByText(/Local Time/i));
    assert.equal(queryByText(/Work phone/i), null);

    fireEvent.click(getByRole('tab', { name: /Profile/i }));
    assert.ok(getByText('Work location'));
    assert.ok(getByText('US - Hyderabad'));
    assert.ok(getByText('Job title'));
    assert.ok(getByText('Department'));
    assert.ok(getByText('Office & Workspace Hub'));
    assert.equal(queryByText(/Work phone/i), null);

    fireEvent.click(getByRole('tab', { name: /Organization/i }));
    assert.ok(getByText('Alex Rivera'));
    assert.ok(getByText('@hyd-tech'));

    useProfileModalStore.getState().closeProfile();
  });

  it('renders dedicated Direct Messages panel with conversation list, search, and workspace sidebar restore button', () => {
    let sidebarOpened = false;
    const context = {
      dms: [
        {
          id: 'dm-1',
          isGroup: false,
          unreadCount: 2,
          members: [{ user: { id: 'u-fanidham', fullName: 'Fanidham', presence: { status: 'active' } } }],
        },
        {
          id: 'dm-2',
          isGroup: false,
          unreadCount: 0,
          members: [{ user: { id: 'u-manikanta', fullName: 'Manikanta', presence: { status: 'active' } } }],
        },
      ],
      members: [
        {
          id: 'm-1',
          userId: 'u-fanidham',
          role: { name: 'Owner' },
          user: { id: 'u-fanidham', fullName: 'Fanidham', email: 'fanidham@ollyspace.com', jobTitle: 'Founder' },
        },
      ],
      refreshSidebar: async () => {},
      openWorkspaceSidebar: () => {
        sidebarOpened = true;
      },
      openCreateDmModal: () => {},
      openInviteModal: () => {},
    };

    const { getByLabelText, getByPlaceholderText, getByText, getAllByText } = render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/app/dm'] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              {
                path: '/app',
                element: React.createElement(Outlet, { context }),
              },
              React.createElement(Route, {
                path: 'dm',
                element: React.createElement(DirectMessagePage, null),
              })
            )
          )
        )
      )
    );

    assert.ok(getByLabelText('Direct messages panel'));
    assert.ok(getAllByText('Fanidham').length >= 1);
    assert.ok(getByText('Manikanta'));

    fireEvent.change(getByPlaceholderText('Find a DM or teammate...'), {
      target: { value: 'Manikanta' },
    });
    assert.ok(getByText('Manikanta'));

    fireEvent.click(getByLabelText('Show workspace sidebar'));
    assert.equal(sidebarOpened, true);
  });

  it('renders Create Workspace Sign Up flow on /register?mode=create-workspace with email OTP verification heading', () => {
    const { getByText, getByRole } = render(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/register?mode=create-workspace'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/register',
              element: React.createElement(RegisterPage, null),
            })
          )
        )
      )
    );

    assert.ok(getByText('Verify your email to create a workspace'));
    assert.ok(getByRole('button', { name: /Verify Email/i }));
    assert.ok(getByRole('button', { name: /Google/i }));
  });
});
