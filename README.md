# qareeb-infra

Self-hosted Supabase stack for Qareeb Care (رفيق هوم كير) and its database migrations.

- `docker-compose.yml`: Supabase (db, auth, rest, realtime, storage, meta, studio, kong). Runs as the Docker Manager project `qareeb-supabase` on the Hostinger VPS.
- `migrate-compose.yml`: one-shot job that applies the schema to `qareeb-db`.
- `supabase/migrations/`: the schema source.

No secrets live here. All passwords and keys are set as project environment variables in Hostinger.

## Addresses

| Site | Address | Pages |
| --- | --- | --- |
| Customer | `qareeb.youssefotefy.cloud` | everything except the two below (`/book`, `/t/...`, `/join/...`, `/go/...`) |
| Nurse | `qareeb-nurse.youssefotefy.cloud` | `/nurse...` |
| Management | `qareeb-admin.youssefotefy.cloud` | `/admin...` and `/api/admin...`; 404 on the other two |

One app serves all three; `app/lib/hosts.ts` decides by the Host header. Each address has its own sign-in cookie: never give it
a `domain`, or the sessions mix again. Old `qareeb-admin` links to customer and nurse pages redirect. The addresses are set in
`.github/workflows/app-image.yml` (or the SITE_URL / NURSE_URL / ADMIN_URL repository variables). A new address needs a DNS record
and a Proxy Host with SSL in Nginx Proxy Manager (to `qareeb-app:3000`) **before** the build that uses it goes live.
