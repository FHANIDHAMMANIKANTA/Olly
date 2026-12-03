# Olly REST & Socket.IO API Reference

Base URL: `/api` (OpenAPI spec served at `GET /api/docs/openapi.json`).

All workspace-scoped endpoints require:
- `Authorization: Bearer <accessToken>` (or `olly_access_token` HTTP-only cookie)
- `x-workspace-id: <workspaceId>` (or `:workspaceId` route parameter)

## REST Endpoints

### Authentication (`/api/auth`)
- `POST /register` — Register user, provision workspace + default roles + `#general`/`#random`, send email OTP
- `POST /verify-email` — Verify 6-digit email OTP
- `POST /resend-otp` — Resend verification OTP
- `POST /login` — Authenticate with lockout & MFA enforcement
- `POST /refresh` — Rotate refresh token and issue new access token
- `POST /logout` / `POST /logout-all` — Revoke current or all sessions
- `POST /forgot-password` / `POST /reset-password` — OTP password recovery
- `GET /me`, `GET /sessions`, `DELETE /sessions/:sessionId`, `POST /mfa/toggle`, `GET /oauth/providers`

### Workspaces & Groups (`/api/workspaces`)
- `GET /`, `POST /`, `GET /:workspaceId`, `PATCH /:workspaceId`, `DELETE /:workspaceId`
- `GET /:workspaceId/export` — JSON workspace export
- `GET /:workspaceId/members`, `PATCH /:workspaceId/members/:memberId`, `POST /:workspaceId/members/bulk-import`
- `POST /:workspaceId/invitations`, `GET /:workspaceId/invitations`, `POST /invitations/accept`
- `GET /:workspaceId/groups`, `POST /:workspaceId/groups`, `POST /:workspaceId/groups/:groupId/members`, `DELETE /:workspaceId/groups/:groupId/members/:userId`

### Channels, Messages, DMs & Threads
- `GET /channels`, `POST /channels`, `GET /channels/:channelId`, `PATCH /channels/:channelId`, `DELETE /channels/:channelId`
- `POST /channels/:channelId/join`, `POST /channels/:channelId/leave`, `POST /channels/:channelId/members`, `DELETE /channels/:channelId/members/:userId`, `PATCH /channels/:channelId/preferences`
- `GET /conversations`, `POST /conversations`, `GET /conversations/:conversationId/messages`, `PATCH /conversations/:conversationId`, `POST /conversations/:conversationId/participants`, `DELETE /conversations/:conversationId/leave`
- `GET /messages`, `POST /messages`, `PATCH /messages/:messageId`, `DELETE /messages/:messageId`
- `POST /messages/:messageId/reactions`, `GET /messages/:messageId/threads`, `POST /messages/:messageId/threads/follow`, `POST /messages/:messageId/threads/resolve`, `GET /messages/threads/all`
- `POST /messages/:messageId/pin`, `POST /messages/:messageId/bookmark`, `GET /messages/bookmarks/list`, `POST /messages/:messageId/read`
- `GET /messages/drafts/list`, `PUT /messages/drafts/save`, `GET /messages/emojis/list`, `POST /messages/emojis`

### Files, Search, Notifications & Profiles
- `POST /files/upload`, `GET /files`, `GET /files/:fileId/download`, `DELETE /files/:fileId`
- `GET /search`, `GET /search/history`
- `GET /notifications`, `PATCH /notifications/:notificationId/read`, `POST /notifications/read-all`, `GET /notifications/preferences`, `PUT /notifications/preferences`
- `GET /users/:userId`, `PATCH /users/me/profile`, `PUT /users/me/presence`, `GET /users/me/devices`

### Meetings, Canvases, Tasks, Workflows, AI, Integrations, Admin & Billing
- `GET /meetings/ice-config`, `GET /meetings`, `POST /meetings`, `POST /meetings/:meetingId/join`, `POST /meetings/:meetingId/leave`, `PATCH /meetings/:meetingId/state`
- `GET /canvases`, `POST /canvases`, `GET /canvases/:canvasId`, `PATCH /canvases/:canvasId`, `DELETE /canvases/:canvasId`
- `GET /projects`, `POST /projects`, `PATCH /projects/:projectId`
- `GET /tasks`, `POST /tasks`, `PATCH /tasks/:taskId`, `POST /tasks/:taskId/comments`, `DELETE /tasks/:taskId`
- `GET /workflows`, `POST /workflows`, `PATCH /workflows/:workflowId`, `POST /workflows/:workflowId/test`, `DELETE /workflows/:workflowId`
- `GET /integrations`, `POST /integrations/install`, `POST /integrations/:integrationId/test-webhook`, `DELETE /integrations/:integrationId`
- `POST /ai/assist`
- `GET /admin/overview`, `GET /admin/analytics`, `GET /admin/analytics/export.csv`, `GET /admin/audit-logs`, `GET /admin/roles`, `POST /admin/roles`, `PUT /admin/security-policy`
- `GET /billing`, `POST /billing/change-plan`, `POST /billing/cancel`, `POST /billing/webhook`

## Socket.IO Events
`message:new`, `message:update`, `message:delete`, `message:reaction`, `message:read`, `typing:start`, `typing:stop`, `user:online`, `user:offline`, `presence:update`, `notification:new`, `channel:member_added`, `channel:member_removed`, `thread:reply`, `huddle:started`, `huddle:joined`, `huddle:left`, `huddle:signal`, `canvas:op`, `canvas:cursor`, `task:updated`, `room:join`, `room:leave`.
