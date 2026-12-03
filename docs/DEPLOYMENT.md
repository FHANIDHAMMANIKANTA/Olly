# Olly Production Deployment & Operations Guide

## 1. Docker Compose Deployment (PostgreSQL + Redis + API + Web + Nginx)

1. Configure production environment variables (copy `.env.example` and populate strong secrets):
   - `JWT_ACCESS_SECRET` (64+ char random string)
   - `JWT_REFRESH_SECRET` (64+ char random string)
   - `ENCRYPTION_KEY` (64 hex chars / 32 bytes)
   - `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
   - `APP_URL=https://your-domain.com`, `COOKIE_SECURE=true`
   - Optional: `S3_BUCKET`, `TURN_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `GEMINI_API_KEY`, OAuth client IDs/secrets.

2. Launch the stack:
   ```bash
   docker compose -f infra/docker-compose.yml up -d --build
   ```

3. Verify health:
   ```bash
   curl http://localhost/api/health
   ```

## 2. Database Backup & Recovery

- **PostgreSQL backup**:
  ```bash
  docker compose -f infra/docker-compose.yml exec postgres pg_dump -U olly olly > backup-$(date +%F).sql
  ```
- **Restore**:
  ```bash
  cat backup-YYYY-MM-DD.sql | docker compose -f infra/docker-compose.yml exec -T postgres psql -U olly olly
  ```

## 3. Rollback Procedure

1. Tag every release image (`olly-api:<git-sha>`, `olly-web:<git-sha>`).
2. To roll back, update the image tag in `docker-compose.yml` or redeploy the previous tag and run:
   ```bash
   docker compose -f infra/docker-compose.yml up -d --no-deps api web
   ```
3. If a schema change occurred, restore the pre-deploy PostgreSQL snapshot before starting the previous API version.

## 4. TLS / HTTPS Termination

Place an SSL-terminating load balancer (AWS ALB, Azure Front Door, or Cloudflare) or Certbot/Nginx TLS server block in front of `infra/nginx.conf` so all HTTP, cookie, and WebSocket (`wss://`) traffic is encrypted in transit.

## 5. GitHub → Netlify (Frontend) + Cloud Backend Deployment

Netlify hosts the static React frontend (`apps/web/dist`) while the Express + Socket.IO + Prisma backend (`apps/api`) runs on a Node/Docker host (Render, Railway, Fly.io, AWS, or Azure).

### Step A: Deploy Backend (`apps/api`)
1. Push your repository to GitHub (`.env`, `dev.db`, and `storage/` are excluded by `.gitignore`).
2. Deploy `apps/api` using `infra/Dockerfile.api` (or Node 22 build: `npm install && npm run build --workspace=@olly/shared && npm run build --workspace=@olly/api`).
3. Set backend environment variables:
   - `NODE_ENV=production`
   - `DATABASE_URL=postgresql://...` (e.g., Neon, Supabase, or managed PostgreSQL)
   - `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` (64-char random strings)
   - `CORS_ORIGIN=https://your-site.netlify.app`
   - `APP_URL=https://your-site.netlify.app`
   - `COOKIE_SECURE=true`

### Step B: Deploy Frontend to Netlify
1. In Netlify, click **Add new site → Import an existing project** and select your GitHub repository.
2. Netlify reads [netlify.toml](file:///c:/Users/DELL/Downloads/Olly/netlify.toml) automatically:
   - Build command: `npm run build --workspace=@olly/shared && npm run build --workspace=@olly/web`
   - Publish directory: `apps/web/dist`
   - SPA fallback: `/* -> /index.html (200)`
3. Add Netlify Environment Variable:
   - `VITE_API_URL=https://your-backend-api-url` (no trailing slash).
4. Redeploy once after setting `VITE_API_URL` so Vite embeds the backend URL into the frontend bundle.

