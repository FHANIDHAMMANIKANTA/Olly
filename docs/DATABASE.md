# Olly Database Design (`apps/api/prisma/schema.prisma`)

Olly uses Prisma ORM targeting **PostgreSQL** in production (with a local SQLite runtime generator via `apps/api/scripts/prepare-db.mjs` when `DATABASE_URL` starts with `file:`).

## Entity-Relationship Overview

```mermaid
erDiagram
    User ||--o{ WorkspaceMember : belongs_to
    Workspace ||--o{ WorkspaceMember : has
    Workspace ||--o{ Role : defines
    Role ||--o{ RolePermission : grants
    Permission ||--o{ RolePermission : mapped_to
    Workspace ||--o{ Channel : owns
    Channel ||--o{ ChannelMember : contains
    Channel ||--o{ Message : holds
    Workspace ||--o{ DirectConversation : owns
    DirectConversation ||--o{ ConversationMember : includes
    DirectConversation ||--o{ Message : holds
    Message ||--o| MessageThread : root_of
    Message ||--o{ MessageReaction : receives
    Message ||--o{ MessageAttachment : attaches
    FileRecord ||--o{ MessageAttachment : linked_to
    FileRecord ||--o{ FileVersion : versions
    Workspace ||--o{ Canvas : owns
    Canvas ||--o{ CanvasCollaborator : shared_with
    Canvas ||--o{ CanvasVersion : snapshots
    Workspace ||--o{ Project : owns
    Project ||--o{ Task : tracks
    Task ||--o{ TaskComment : discusses
    Task ||--o{ TaskAttachment : attaches
    Workspace ||--o{ Meeting : hosts
    Meeting ||--o{ MeetingParticipant : joins
    Workspace ||--o{ Workflow : automates
    Workflow ||--o{ WorkflowTrigger : starts_on
    Workflow ||--o{ WorkflowAction : executes
    Workflow ||--o{ WorkflowExecution : logs
    Workspace ||--o{ Integration : connects
    Integration ||--o{ IntegrationCredential : stores_encrypted
    Workspace ||--o| Subscription : subscribes
    Workspace ||--o{ Payment : records
    Workspace ||--o{ Invoice : bills
    Workspace ||--o{ AuditLog : audits
    User ||--o{ UserSession : authenticates
```

## Normalized Entities (52 Models)
1. **Identity & Access**: `User`, `VerificationToken`, `UserSession`, `Device`, `UserPresence`, `UserStatus`
2. **Multi-Tenant Workspaces & RBAC**: `Workspace`, `WorkspaceMember`, `WorkspaceInvitation`, `Role`, `Permission`, `RolePermission`, `UserGroup`, `UserGroupMember`
3. **Messaging & Threads**: `Channel`, `ChannelMember`, `DirectConversation`, `ConversationMember`, `Message`, `MessageThread`, `ThreadFollow`, `MessageAttachment`, `MessageReaction`, `MessageDraft`, `ReadReceipt`, `Bookmark`, `PinnedMessage`, `CustomEmoji`
4. **Files & Search**: `FileRecord`, `FileVersion`, `SearchHistory`
5. **Notifications**: `Notification`, `UserNotificationSetting`
6. **Meetings & Collaboration**: `Meeting`, `MeetingParticipant`, `Canvas`, `CanvasCollaborator`, `CanvasVersion`
7. **Projects & Tasks**: `Project`, `Task`, `TaskComment`, `TaskAttachment`
8. **Automation & Integrations**: `Workflow`, `WorkflowTrigger`, `WorkflowAction`, `WorkflowExecution`, `Integration`, `IntegrationCredential`
9. **Governance, Analytics & Billing**: `AuditLog`, `Report`, `Subscription`, `Payment`, `Invoice`
