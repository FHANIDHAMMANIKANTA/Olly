# Olly — Workplace Communication & Team Collaboration Platform

**Olly** is a full-stack, multi-tenant workplace communication and collaboration SaaS platform featuring real-time channels, direct/group messages, threads, WebRTC audio/video huddles, collaborative canvases, project & task management, workflow automation, permission-aware AI assistance, integrations, admin controls, analytics, and subscription billing.

## Architecture

- **Frontend (`apps/web`)**: React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Framer Motion, TanStack Query, Zustand, Socket.IO Client, WebRTC.
- **Backend (`apps/api`)**: Node.js, Express, TypeScript, Socket.IO (with optional Redis adapter), Prisma ORM, JWT + HTTP-only cookies + refresh token rotation, RBAC, Multer/S3 storage, Stripe billing integration, Workflow engine.
- **Shared (`packages/shared`)**: Shared Zod validation schemas, RBAC permission keys, subscription plans, and Socket.IO event contracts.

## Quick Start (Local Development)

1. Copy environment variables:
   ```bash
   cp .env.example apps/api/.env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Build shared contracts, generate Prisma client, push schema, and seed demo data:
   ```bash
   npm run build --workspace=@olly/shared
   npm run db:migrate --workspace=@olly/api
   npm run db:seed --workspace=@olly/api
   ```
4. Start both API (`:4000`) and Web (`:5173`):
   ```bash
   npm run dev
   ```

### Seeded Demo Accounts
- **Owner**: `alex@acme.dev` / `Password123!`
- **Admin**: `maya@acme.dev` / `Password123!`
- **Member**: `liam@acme.dev` / `Password123!`

## Testing & Verification

```bash
npm run lint
npm run test --workspace=@olly/api
npm run build
```

## Documentation
- [Team & Admin Guide (Workspace vs Admin, Activity & Threads Proof)](docs/TEAM_GUIDE.md)
- [Database Schema & ER Diagram](docs/DATABASE.md)
- [REST & Socket.IO API Reference](docs/API.md)
- [Production Deployment & Rollback Guide](docs/DEPLOYMENT.md)
- [Feature Completion Checklist](docs/FEATURE_CHECKLIST.md)
