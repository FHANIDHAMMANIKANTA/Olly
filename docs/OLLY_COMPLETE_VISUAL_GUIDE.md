# Olly Platform Complete Visual Guide (Workspace + Separate Admin Console)

This visual guide includes live screenshots of every Workspace page (`/app/*`) and Separate Admin Console page (`/admin/*`), explaining Home, User Groups, Direct Chats, Main Activity, Threads, Collaboration Tools, and Admin Governance.

---

## Part 1 — Getting Started & Public Website

### 1.1 Landing Page & Team Sign In (`/ and /login`)

![Olly Public Landing Page with Interactive Application Preview](screenshots/01_landing.png)

- New companies click Get Started Free (/register) to create an isolated workspace with default #general and #random channels.
- Existing teammates sign in at /login using either their personal Gmail (e.g. jordan@gmail.com) or company email (e.g. jordan@company.com).
- Email OTP verification (/verify-email) and password recovery (/forgot-password) secure every account.

### 1.2 Sign In Screen (`/login`)

![Clean Sign In Page supporting Personal or Company Email](screenshots/02_login.png)

- Supports Remember Me (30-day refresh rotation), optional MFA verification, and automatic workspace invite acceptance via ?invite= links.

---

## Part 2 — Main Workspace Home & Navigation

### 2.1 Workspace Home Dashboard (`/app`)

![Main Workspace Home (/app) with Left Sidebar, Onboarding Checklist & Activity Pulse](screenshots/03_workspace_home.png)

- Workspace Switcher (top-left): Switch between workspaces (for example, Acme Corp) or create a new workspace.
- Left Sidebar: Quick access to Home, Activity, Threads, Direct Messages, Files, Canvases, Tasks & Projects, Calendar, Huddles, Workflows, Apps, Analytics, Channels, User Groups (@), and Admin Console (Owners/Admins only).
- Top Bar: Global Search (Ctrl/Cmd + K quick switcher), Availability Status (Active / Away / Do Not Disturb / Offline), Olly AI Assistant, Notifications Bell, Theme Toggle (Light/Dark), Help (?), and Keyboard Shortcuts.
- Mobile Support: On phones, a dedicated 5-tab bottom bar (Home, DMs, Activity, Search, You) provides touch-friendly navigation.

---

## Part 3 — Channels, Composer & Threads

### 3.1 Channels, Rich Message Composer & Thread Side Panel (`/app/channels/:channelId`)

![Channel View with Message Feed, Formatting Composer & Open Thread Drawer](screenshots/04_channel_and_thread.png)

- Public vs Private Channels: Public channels are visible to every member of the workspace; Private channels are invite-only.
- Message Composer Tools: Bold, Italic, Underline, Strikethrough, Inline Code, Code Block, Lists, Blockquote, Hyperlink, Preview toggle, Emoji picker, @Mention picker (@jordan, @sam, @channel), File attachments, Voice recording, and Scheduled send.
- Hover Actions on Any Message: Add Emoji Reaction, Reply in Thread, Bookmark (Save for Later), Forward to another channel, Pin to channel, Create Task from message, Edit, or Delete.
- How Threads Work: Clicking Reply in thread opens the right Thread Drawer. Replies are stored under parentMessageId, increment MessageThread.replyCount, auto-follow the replier in ThreadFollow, broadcast live via Socket.IO (thread:reply), and can be marked Resolved.

### 3.2 Dedicated Threads Page (All Active Discussions) (`/app/threads`)

![Dedicated Threads View (/app/threads) showing Root Messages, Replies & Resolve/Reopen](screenshots/08_threads.png)

- Lists every thread you started, replied to, or follow in one place.
- Shows the original root message, channel badge, chronological replies, inline reply box, and one-click Resolve / Reopen control.

---

## Part 4 — Direct Messages & User Groups (@mentions)

### 4.1 Individual 1-on-1 Chats & Group Conversations (`/app/dm/:conversationId`)

![Private Direct Messages & Group Chats with Real-Time Typing & Call Button](screenshots/06_direct_messages.png)

- Click + next to Direct Messages in the sidebar to start a chat.
- Select 1 teammate (e.g. Jordan only) for a unique private 1-on-1 chat. Select 2+ teammates to create a named Group Chat.
- Includes real-time delivery, typing indicators, presence status dots, mute/archive controls, and 1-click WebRTC Call.

### 4.2 User Groups (@mentions) — Easy Checkbox Management (`Left Sidebar → User Groups (@)`)

![Clicking a User Group (@) in the Sidebar lets Admins Check/Uncheck Members Directly](screenshots/05_user_groups_modal.png)

- Purpose of User Groups: A User Group creates a shared @handle (such as @developers or @designers) so typing @handle in any channel notifies every teammate in that group at once.
- Click any group under User Groups (@) in the sidebar to check/uncheck teammates immediately, add a new teammate, or click Start Group Chat.

---

## Part 5 — How Main Activity Works

### 5.1 Main Activity Center (Notifications, Saved & Drafts) (`/app/activity`)

![Activity & Saved (/app/activity) with Type Filters, DND & Unread Tracking](screenshots/07_activity.png)

- Real-Time Feed: Every @mention, DM, thread reply, task assignment, meeting invite, and workflow alert is saved in Notification and pushed live via Socket.IO (notification:new).
- Filter Pills: Quickly filter by All, @Mentions, Thread Replies, Tasks, or Meetings.
- Do Not Disturb & Read Controls: Pause notifications with Enable DND, mark individual alerts read, or click Mark all read.
- Saved / Later & Drafts Tabs: Review bookmarked messages and unsent autosaved message drafts.

---

## Part 6 — Collaboration & Productivity Suite

### 6.1 Secure Files & Global Search (`/app/files and /app/search`)

![Workspace Files (/app/files) with Category Filters & Authenticated Downloads](screenshots/09_files.png)

- Upload documents, images, videos, audio, and archives with MIME allowlist and executable binary blocking.
- Global Search (/app/search) searches across authorized messages, files, canvases, channels, and teammates with type/attachment/link filters.

### 6.2 Global Search Results (`/app/search`)

![Permission-Scoped Search across Messages, Files, Canvases & Teammates](screenshots/10_search.png)

- Private channels and DMs you do not belong to are strictly excluded from search results.

### 6.3 Real-Time WebRTC Huddles & Video Meetings (`/app/huddles`)

![Peer-to-Peer WebRTC Audio, Video & Screen Sharing Huddles](screenshots/11_huddles.png)

- Start an instant Huddle from any channel, DM, or /app/huddles, or schedule future meetings.
- Uses real browser WebRTC RTCPeerConnection + Socket.IO signaling + STUN/TURN configuration with microphone mute, camera toggle, and screen sharing.

### 6.4 Collaborative Canvases & Docs (`/app/canvases/:canvasId`)

![Real-Time Block Editor for Meeting Notes, Specs & Checklists](screenshots/12_canvases.png)

- Supports Headings, Paragraphs, Checklists, and Code Blocks with live Socket.IO sync (canvas:op), version snapshots, and pinning.

### 6.5 Tasks, Projects & Kanban Board (`/app/tasks, /app/projects, /app/calendar`)

![Kanban Board (To-do → In Progress → In Review → Completed) plus List & Calendar Views](screenshots/13_tasks_kanban.png)

- Create projects and tasks, assign teammates, set priorities & due dates, post comments, and convert chat messages directly into tasks.

### 6.6 Workflow Automation & Integrations (`/app/workflows and /app/integrations`)

![No-Code Trigger → Condition → Action Workflow Builder with Execution Logs](screenshots/14_workflows.png)

- Trigger workflows on keyword match, new channel message, member joined, task created/completed, or file uploaded.
- Execute actions like Create Task, Send Channel Message, Create Reminder, or Send Webhook POST with built-in loop protection.

### 6.7 Integrations Directory & In-App Help (`/app/integrations and /app/help`)

![App Integrations Directory showing Ready Webhooks vs OAuth Env Requirements](screenshots/15_integrations.png)

- Custom Webhooks and Zapier/n8n are ready immediately with HMAC-SHA256 signing; OAuth providers (GitHub, Jira, Google Drive, Notion, Figma) clearly display required environment variables when unconfigured.
- Click the ? Help icon in the top bar anytime to open /app/help.

### 6.8 In-App Help & Quick Guide (`/app/help`)

![Built-In Team Reference Page (/app/help)](screenshots/16_help.png)

- Summarizes Channels vs DMs, Activity, Threads, User Groups, Huddles, and Admin Console links for new teammates.

---

## Part 7 — Separate Admin Console (/admin/*)

### 7.1 Admin Overview (Owners & Admins Only) (`/admin`)

![Separate Admin Console Overview (/admin) — Restricted to Owner & Admin Roles](screenshots/17_admin_overview.png)

- Completely separated from /app/*: regular Members and Guests do not see the Admin Console link, are redirected by RequireAdmin, and are blocked by server RBAC permissions.
- Displays live workspace metrics: Total Members, Online Users, Channels, Total Messages, Storage Used, Active Integrations, Pending Invites, Workflow Executions, Tasks Completed, and Subscription Plan.

### 7.2 Admin Members, Direct-Add by Email & User Groups (`/admin/members`)

![Add Teammates by Personal/Work Email, Assign Roles & Manage User Groups](screenshots/18_admin_members_groups.png)

- Add Teammate Directly by Email: Enter any personal Gmail or company email (e.g. jordan@gmail.com or jordan@company.com), Name, and Role (Member/Admin/Guest). Olly adds them immediately and shows a starter password if new.
- Sole Owner Protection: The workspace must keep at least one active Owner so an admin cannot accidentally lock themselves out.
- User Groups (@mentions): Create groups with member checkboxes included right in the form and toggle members anytime.

### 7.3 Admin Workspace Settings & JSON Data Export (`/admin/workspaces`)

![Update Workspace Name/Description & Export Full Workspace JSON Backup](screenshots/19_admin_workspace.png)

- Edit the workspace name and company description, or click Export Workspace JSON to download a backup of channels, members, projects, and tasks.

### 7.4 Admin Channel Governance (`/admin/channels`)

![Inspect, Archive, Unarchive, or Delete Workspace Channels](screenshots/20_admin_channels.png)

- Shows member counts and message counts for every channel, including archived channels, with instant Archive/Unarchive and Delete controls.

### 7.5 Admin Roles & Granular RBAC Permissions (`/admin/roles`)

![System Roles (Owner, Admin, Member, Guest) & Custom Role Builder](screenshots/21_admin_roles.png)

- Review permissions granted to each role across 27 RBAC permission keys, and create custom roles tailored to your startup.

### 7.6 Admin Security & Data Retention Policies (`/admin/security`)

![Workspace MFA, AI Toggle, Allowed Domains, Retention & Upload Size Controls](screenshots/22_admin_security.png)

- Configure Require MFA, Enable/Disable Olly AI Assistant, External File Sharing, Allowed Email Domains, Minimum Password Length, Retention Days, and Max File Upload Size.

### 7.7 Admin Audit Logs (`/admin/audit-logs`)

![Filterable Security & Governance Audit Trail](screenshots/23_admin_audit_logs.png)

- Tracks registrations, logins, member invitations/direct-adds, role changes, channel creation/deletion, workspace exports, and security policy updates with timestamps and IP addresses.

### 7.8 Admin Billing & Free Startup Plan (`/admin/billing`)

![Subscription Plans, Seat/Storage Usage & Payment History](screenshots/24_admin_billing.png)

- Free plan ($0/mo) supports up to 25 members, 10 GB storage, unlimited public & private channels, DMs, WebRTC meetings, Tasks, Canvases, and 25 workflows.
- Paid plan checkouts use real Stripe Checkout & webhook signature verification when STRIPE_SECRET_KEY is configured.

### 7.9 Admin Workspace Analytics & CSV Export (`/admin/analytics`)

![Channel Engagement, Daily Message Volume & One-Click CSV Export](screenshots/25_admin_analytics.png)

- Monitor active senders, meetings, completed tasks, top channels, daily message charts, and download CSV reports (/api/admin/analytics/export.csv).
