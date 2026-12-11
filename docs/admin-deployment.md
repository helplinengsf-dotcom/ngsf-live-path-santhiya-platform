# Live Path Santhiya Admin API deployment

This project is separate from all NGSF public/admin systems.

## Cloudflare resources
- Worker: `live-path-santhiya-api`
- D1 database: `ngsf-path-santhiya-db`
- D1 database ID: `5efc1ed0-4c9e-460b-b333-0fd25db22ea6`
- Admin UI: `/admin/`
- Worker URL: `https://live-path-santhiya-api.helpline-ngsf.workers.dev`

## Deploy
From this repository root, run:

```sh
npx wrangler d1 migrations apply ngsf-path-santhiya-db --remote
npx wrangler secret put BOOTSTRAP_TOKEN
npx wrangler deploy
```

When prompted for `BOOTSTRAP_TOKEN`, enter a new long random one-time setup token and keep it private. Open `/admin/`; the first-admin setup screen appears automatically while no admin exists. Use that token to create the first Super Admin with a unique email and a password of at least 12 characters. The setup endpoint refuses further first-admin creation after the first account exists.

The admin API uses the existing dedicated Live Path Santhiya D1 database. The migration only adds `admin_users`, `admin_sessions`, and `admin_audit_logs`; it does not alter the existing `teachers` or `santhiya_videos` tables.

## Important
- Do not commit any bootstrap token or password to GitHub.
- Keep the Worker secret in Cloudflare Secrets only.
- Confirm the API health endpoint at `/api/health` before opening the admin page.
- The Admin UI currently supports login, dashboard counts, teacher listing, video listing/approval/rejection, and audit logs.
