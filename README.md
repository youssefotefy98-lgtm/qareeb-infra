# qareeb-infra

Self-hosted Supabase stack for Qareeb Care (قريب) and its database migrations.

- `docker-compose.yml`: Supabase (db, auth, rest, realtime, storage, meta, studio, kong). Runs as the Docker Manager project `qareeb-supabase` on the Hostinger VPS.
- `migrate-compose.yml`: one-shot job that applies the schema to `qareeb-db`.
- `supabase/migrations/`: the schema source.

No secrets live here. All passwords and keys are set as project environment variables in Hostinger.
