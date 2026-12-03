# Olly Team & Administrator Guide (With Technical Proof)

This guide explains how **Workspace Pages (`/app/*`)** and the **Separate Admin Console (`/admin/*`)** work in **Olly**, including detailed step-by-step workflows for **Main Activity** and **Threads**.

---

## 1. Two Separate Surfaces: Workspace (`/app/*`) vs. Admin Console (`/admin/*`)

| Surface | Who Can Access | Purpose | Entry Route |
|---|---|---|---|
| **Team Workspace** | All workspace members (`Owner`, `Admin`, `Member`, `Guest`) | Day-to-day chat, 1-on-1 DMs, threads, huddles, files, canvases, tasks, workflows, AI | `/app` |
| **Admin Console** | **Only `Owner` and `Admin`** (enforced by `RequireAdmin` in [App.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/App.tsx) and `requireWorkspace(PERMISSION)` in [auth.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/middleware/auth.ts)) | Member management, role/RBAC editing, channel governance, security policies, audit logs, billing | `/admin` |

> **Proof of Isolation**: Members without `Admin`/`Owner` role do not see the **Admin Console** link in [AppShell.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/components/AppShell.tsx), are redirected away from `/admin/*` by `RequireAdmin`, and receive HTTP `403 FORBIDDEN_PERMISSION` from backend RBAC checks if calling privileged admin endpoints.

---

## 2. How Workspace Pages (`/app/*`) Work

1. **Home (`/app` — [HomePage.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/HomePage.tsx))**:
   - Displays the **Startup Workspace Onboarding Checklist**, live counts of Channels, Direct Messages, Tasks, and Files, plus Recent Workspace Activity and Upcoming Meetings.
2. **Channels (`/app/channels/:channelId` — [ChannelPage.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/ChannelPage.tsx))**:
   - Supports 7 channel types (`public`, `private`, `announcement`, `project`, `team`, `temporary`, `readonly`).
   - `Public` channels strictly set `isPrivate = false` (visible to all workspace members). `Private` channels set `isPrivate = true` (visible only to invited channel members).
   - Includes rich formatting (`**bold**`, `_italic_`, `__underline__`, `~~strike~~`, `` `code` ``, code blocks, lists, quotes, links, Preview), emojis, `@` mention picker, file attachments, voice messages, scheduled sending, pin, bookmark, forward, edit, delete, and instant **Huddle** launch.
3. **Direct Messages & Group Chats (`/app/dm/:conversationId` — [DirectMessagePage.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/DirectMessagePage.tsx))**:
   - Click **`+`** next to **Direct Messages** in the sidebar:
     - Select **1 teammate** → creates a unique private **1-on-1 chat**.
     - Select **2+ teammates** → creates a **Group Chat**.
   - Includes real-time typing indicators, online/away/DND presence dots, mute, archive, and WebRTC calls.
4. **User Groups (`@mentions`) (Sidebar + [AppShell.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/components/AppShell.tsx))**:
   - User Groups create reusable `@handle` aliases (e.g., `@developers`). Mentioning `@developers` in a channel notifies every member checked inside that group. Clicking a group in the sidebar lets Owners/Admins check/uncheck members immediately or launch a Group Chat.
5. **Files (`/app/files`) & Global Search (`/app/search`)**:
   - Secure multi-file upload with MIME allowlist and executable binary header blocking ([storage.service.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/services/storage.service.ts)); authenticated download routes (`/api/files/:fileId/download`); global search across authorized messages, files, canvases, channels, and teammates.
6. **Huddles & Meetings (`/app/huddles` — [HuddlesAndCanvasesPages.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/HuddlesAndCanvasesPages.tsx))**:
   - Uses browser `RTCPeerConnection` WebRTC media streams with Socket.IO signaling (`huddle:signal`) and STUN/TURN configuration (`/api/meetings/ice-config`).
7. **Canvases (`/app/canvases/:canvasId`)**:
   - Block-based collaborative documents (headings, paragraphs, checklists, code blocks) with real-time Socket.IO sync (`canvas:op`) and server-side version merging.
8. **Tasks, Projects & Calendar (`/app/tasks`, `/app/projects`, `/app/calendar`)**:
   - Kanban (`todo` → `in_progress` → `in_review` → `completed`), List, Calendar, and Timeline views, plus comments and message-to-task conversion.
9. **Workflows (`/app/workflows`), Apps (`/app/integrations`), Analytics (`/app/analytics`), Profile (`/app/profile`), Settings (`/app/settings`), Help (`/app/help`)**.

---

## 3. How Main Activity (`/app/activity`) Works End-to-End

Implemented across [notifications.service.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/services/notification.service.ts), [notifications.routes.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/routes/notifications.routes.ts), and [ActivityAndThreadsPages.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/ActivityAndThreadsPages.tsx):

1. **Event Triggers**:
   - Sending a message with `@username`, `@group`, or `@channel`/`@here` (`messages.routes.ts`)
   - Receiving a Direct Message (`type: 'message'`)
   - Receiving a reply on a followed thread (`type: 'thread_reply'`)
   - Being assigned a task (`type: 'task'`) or invited to a meeting (`type: 'meeting'`)
   - Workflow automation notifications (`type: 'workflow'`)
2. **Persistence & Preference Check**:
   - `createNotification()` checks `UserNotificationSetting` (`dndEnabled`, `pausedUntil`, `inAppEnabled`, `emailEnabled`) and inserts a row into `Notification`.
3. **Real-Time Delivery**:
   - Emits `notification:new` over Socket.IO to the recipient's personal room (`user:<userId>`).
   - The top bar bell badge and sidebar **Activity** badge increment immediately.
4. **Tabs & Actions on `/app/activity`**:
   - **Notifications tab**: Filter by `All`, `@Mentions`, `Thread Replies`, `Tasks`, or `Meetings`; mark individual items read (`PATCH /api/notifications/:id/read`), **Mark all read** (`POST /api/notifications/read-all`), or toggle **Do Not Disturb**.
   - **Saved / Later tab**: Shows all bookmarked messages (`GET /api/messages/bookmarks/list`).
   - **Drafts tab**: Shows autosaved unsent composer drafts (`GET /api/messages/drafts/list`).

---

## 4. How Threads (`/app/threads` + Side Panel) Work End-to-End

Implemented across [messages.routes.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/routes/messages.routes.ts), [ChannelPage.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/ChannelPage.tsx), and [ActivityAndThreadsPages.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/app/ActivityAndThreadsPages.tsx):

1. **Starting a Thread**:
   - Hover any message in a channel or DM and click **Reply in thread**.
   - Sending a reply posts `POST /api/messages` with `parentMessageId` set to the root message ID.
2. **Database & Follow Tracking**:
   - Updates/creates a `MessageThread` row (`replyCount` incremented, `lastReplyAt` updated, `isResolved` tracked).
   - Automatically subscribes the replier in `ThreadFollow`.
3. **Real-Time Updates**:
   - Emits `thread:reply` on Socket.IO to the active channel/DM room so both the reply-count pill on the main feed and any open Thread panel refresh live.
   - Dispatches `thread_reply` notifications to other followers of that thread.
4. **Managing Threads**:
   - Inside the **Channel/DM Thread Drawer** or on **`/app/threads`**, users can read the root message + chronological replies, **Follow / Unfollow**, and click **Resolve / Reopen** (`POST /api/messages/:messageId/threads/resolve`).

---

## 5. How the Separate Admin Console (`/admin/*`) Works

Implemented in [AdminPages.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/pages/admin/AdminPages.tsx) backed by [admin.routes.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/routes/admin.routes.ts), [workspaces.routes.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/routes/workspaces.routes.ts), and [billing.routes.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/routes/billing.routes.ts):

1. **Overview (`/admin`)**: Real-time counts of members, online users, channels, messages, storage MB, integrations, pending invites, tasks, workflow runs, and current plan.
2. **Members & User Groups (`/admin/members`)**:
   - **Direct Add by Email**: Add teammates using personal Gmail or company emails (e.g. `jordan@gmail.com` or `jordan@company.com`) with Role = `Member`.
   - **Role & Status Management**: Change roles (`owner`, `admin`, `member`, `guest`, or custom roles) and deactivate/reactivate members. The sole Owner cannot be demoted or deactivated.
   - **User Groups (`@mentions`)**: Create groups with member checkboxes right in the form, toggle members per group, or delete groups.
3. **Workspace Profile & Export (`/admin/workspaces`)**: Rename workspace, update company description, or download a complete JSON workspace export (`GET /api/workspaces/:workspaceId/export`).
4. **Channel Governance (`/admin/channels`)**: View all channels (including archived), archive/unarchive, or delete channels.
5. **Roles & RBAC (`/admin/roles`)**: Inspect system roles and create custom roles with granular permission checkboxes (`27` RBAC permission keys).
6. **Security & Retention (`/admin/security`)**: Toggle workspace MFA enforcement, AI Assistant access, external file sharing, allowed domains, minimum password length, retention days, and max upload MB.
7. **Audit Logs (`/admin/audit-logs`)**: Filterable audit trail recording registrations, logins, workspace updates, channel creation/deletion, member invites/direct-adds, role changes, and security policy updates.
8. **Billing & Plans (`/admin/billing`)**: Displays seat/storage usage, plan comparison (`Free` through `Enterprise`), Stripe Checkout activation when `STRIPE_SECRET_KEY` is configured, and payment/invoice history.
9. **Analytics (`/admin/analytics`)**: Daily active senders, daily message bar chart, top channels, task breakdown, and CSV export (`/api/admin/analytics/export.csv`).

---

## 6. Verification Proof

All core behaviors are verified by automated integration and UI tests in this repository:
- **Backend Multi-User & Real-Time Integration Tests**: [api.integration.test.ts](file:///c:/Users/DELL/Downloads/Olly/apps/api/src/__tests__/api.integration.test.ts) (`npm run test --workspace=@olly/api`)
  - Multi-user registration, OTP verification, and login
  - Strict cross-workspace tenant isolation (`403 FORBIDDEN_WORKSPACE`)
  - Invitations, direct-add teammate creation (`Member` role) + starter password login
  - Real-time Socket.IO channel delivery, `@mention` Activity notification count, threads (`MessageThread`, `threads/all`), reactions, and private channel isolation (`403`)
  - DMs, MIME-validated file upload/download + executable rejection (`400`), search, keyword-triggered workflow task creation, channel-isolated AI assistant, audit logs, and CSV export
- **Frontend UI Tests**: [app.test.tsx](file:///c:/Users/DELL/Downloads/Olly/apps/web/src/test/app.test.tsx) (`npm run test --workspace=@olly/web`)
  - Landing page branding + interactive preview tabs, Login form, and Registration password strength meter.
