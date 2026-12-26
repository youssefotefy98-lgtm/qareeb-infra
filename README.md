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

## Card payments
Built for PayTabs (Egypt) and off until the company has an account. What is due is the same on or off: part of a quick visit up front and the rest after it, a shift in full, a package week by week.
On, clients pay by card instead of transfer; cash stays possible for whoever needs it.
The one switch is `settings.card_on`, on the prices page. It stays locked until the server has the keys.

To release the code (cards still off), in this order, close together, because the old app reads columns migration 076 removes:
1. Apply migration 076.
2. Publish the app.
3. Copy `tests/n8n/wf01.js` and `wf02.js` into the live nodes. Compare with the live code first: until then nurses still get the client's balance on WhatsApp.

To turn cards on:
1. Add `PAYTABS_PROFILE_ID` and `PAYTABS_SERVER_KEY` to the environment of the app's project in Hostinger, then restart it.
2. Make one small real payment and refund it, partly and fully. This has only been tested against a stand-in (`tests/e2e/card.py`).
3. Press the switch on the prices page.
