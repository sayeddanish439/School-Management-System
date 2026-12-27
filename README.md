# Oakridge School Management System — Setup, Windows 11 & Operations Guide

## 1. Local Development Setup (Windows 11 / 8 GB RAM Friendly)

The local Docker stack is capped at ~640 MB total (`postgres:16-alpine` at 512 MB + `mailpit` at 128 MB) so it runs comfortably on an 8 GB RAM Windows 11 laptop alongside VS Code and a browser.

### Prerequisites
- Node.js 22 LTS
- Docker Desktop (with WSL2 backend)

### Quick Start Commands (PowerShell)
```powershell
Copy-Item .env.example .env
# Edit .env to set local SQL_ADMIN_PASSWORD, SQL_PASSWORD, and ALLOW_DEMO_ACCOUNTS=true

docker compose up -d
npm install
npm run db:push
npm run db:seed
npm run dev
```

- **App URL:** `http://localhost:3000`
- **Local Email Sink (Mailpit):** `http://localhost:8025`

## 2. Demo Role Testing & Production Hardening

- **Local Development:** When `ALLOW_DEMO_ACCOUNTS=true`, a verified `super_admin` user can switch across all 10 school roles (`principal`, `teacher`, `student`, `parent`, `accountant`, `admission_officer`, `librarian`, `transport_manager`, `hr_manager`) via the top-bar **Role View** selector to test real server-side ownership isolation (for example, Teacher Marcus Chen sees only Grade 9A & 10A; Parent Kwame Osei sees only Amara Osei; Westbridge students remain isolated from Oakridge).
- **Production:** Always set `ALLOW_DEMO_ACCOUNTS=false`, configure strong unique PostgreSQL passwords, and enable TLS termination at your reverse proxy or Cloud Run ingress. Never use demo accounts in production.

## 3. PostgreSQL Backup & Restore

### Backup (Custom Compressed Format)
```bash
docker exec -t oakridge-postgres pg_dump -U postgres -Fc oakridge_sms > backup_$(date +%Y%m%d).dump
```

### Restore
```bash
docker exec -i oakridge-postgres pg_restore -U postgres -d oakridge_sms --clean --if-exists < backup_YYYYMMDD.dump
```

## 4. Running Automated Tests
```bash
npm test
npm run lint
npm run build
```
