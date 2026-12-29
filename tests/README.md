# Qareeb tests

`tests/run.sh` builds an empty database, applies every migration in order (one transaction each, like production),
loads test data, runs every check in `tests/sql/`, then feeds every webhook the database sent into the live n8n
message code in `tests/n8n/` and checks the texts people would receive.

    PGHOST=... PGPORT=... PGUSER=postgres tests/run.sh

It prints only failures plus a count per file, and exits 1 when anything fails. GitHub runs it on every push
that touches `supabase/` or `tests/` (`.github/workflows/tests.yml`).

| File | What it covers |
| --- | --- |
| 10_booking_payments | booking, offers, deposit, receipts, admin confirm, visit steps, cash, payout |
| 20_packages_refunds | package prices and discounts, sessions, top-up reminder, every refund rule |
| 30_roster_swaps | swap one session / from a date, busy check, open shifts, claims, renewal |
| 40_hiring_points | apply, screen, interview slots, booking clash, rebook, reminder, decision, papers, contract, leaderboard |
| 45_onboarding_steps | orientation sessions, seats, reminders, results, papers, postponed criminal record, activation |
| 50_privacy_access | what a visitor, a nurse and management can read or change |
| 80_order_journey | next nurses asked automatically, reply windows, what the nurse sees, arrival time, late, problem, door code |
| 81_provider_extras | decline reasons, the last visits of a patient (only for the nurse holding the next one), earnings visit by visit |
| 80_admin_control_room | the to-do list at every stage, search, customers and reports, and that only management can read them |
| 81_bot_handoffs_queue | who asked the bot for a person: one line per chat, number, closing, who may see it |
| 82_delete_request | the owner deletes a request: who may, what blocks it, and that nothing is left behind |
| 83_family_report | what the family reads from the visit report and what they never see, and the urgent-patient alert until it is followed up |
| 85_team_retention | referral links, which source brings people who stay, who needs a call and why, the monthly question, where we are short |
| 86_marketing | drafts that cannot go out by mistake, tracked links, where each customer came from, spend per customer, the weekly tool |
| 87_pharmacy_supplies | supplies from a partner pharmacy: who may ask, the price and discount, approval, what the pharmacy sees and when, the next pharmacy, timers, settling |
| 89_review_fixes | one nurse for two patients, expired licences, a nurse who backs out, visits that stay on the list, late transfers, nurse pay counted once, empty readings |
| 91_shift_times | real start and end, shifts counted from the start, closing early with a reason, carrying on to the next day, corrections |
| 92_choose_provider | who the family can choose, what it may see about her, choosing at booking and again after a no, free now, the repeating week, weekly confirmation, the experience certificate |
| 92_patient_case | medical history, reports and wishes; what the nurse sees and when; the ID photo, who opens it, and that deleting takes the files |
| 92_card_payments | cards off and on, amounts, repeats, refused cards, refunds, and that a nurse never receives the client's amounts |
| 92_shift_confirm | the question the day before, reminders, when management is told, replacing a nurse on the way, points, pauses and the deduction |
| 93_sane_numbers | impossible readings, ages, dates and amounts are refused everywhere; high but possible readings are saved; old rows are left alone |
| 98_auto_pricing | the final price without management: quick visits, shifts from the confirmed answers, later changes, packages, codes, and that a price from management stays |
| 93_no_outside_contact | a phone number typed into the address, the diagnosis or a note is hidden from the nurse |
| n8n/messages.test.mjs | no empty texts, no "undefined/null", valid WhatsApp numbers, no leaked address or phone |

`tests/n8n/wf01.js`, `wf02.js`, `wf02-guard.js` (the step "Hide Family Numbers" after "Build Messages"), `wf05.js`, `wf11.js` are copies of the code nodes in n8n. After changing a message in n8n,
copy the node's code here (or the other way round) so the test checks what is live.
Never run `run.sh` against the production database: it drops and recreates the database it is given (`qareeb_test`).

## The booking bot
- `node --experimental-strip-types tests/bot/brain.test.mjs`: the bot's fixed rules (no database, no model). Runs in CI.
- `tests/bot/flow.mjs`: whole conversations on the website and WhatsApp against the local stack (see its header).
- `tests/bot/cases.mjs`: real-life messages for the model itself. `build` them, run them with n8n "Qareeb 09t", then `check`.

## Readings
- `node --experimental-strip-types tests/web/vitals.test.mjs`: what a nurse types for a reading, Arabic digits included. Runs in CI.
- `node --experimental-strip-types tests/web/numbers.test.mjs`: which readings, ages and years are refused, and that the app and migration 079 hold the same limits. Runs in CI.

## Site addresses
- `node --experimental-strip-types tests/web/hosts.test.mjs`: which address each page belongs to, and where old links go. Runs in CI.
