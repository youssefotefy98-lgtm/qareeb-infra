# End-to-end tests (real database + real API + production build)

Runs the three apps against a local copy of the stack: the test database (built by `tests/run.sh`), the same
PostgREST version the server runs, and `gateway.py` standing in for Supabase's login and file storage.

1. `tests/run.sh` (builds `qareeb_test`), then copy it: `createdb -T qareeb_test qareeb_e2e`, add the `authenticator`
   role and the default Supabase grants (see the top of `gateway.py`).
2. Start PostgREST on 3010 with `jwt-secret` = the secret in `jwt.py`, then `python3 gateway.py` (port 54321).
3. Build and start the app with `NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321`, the anon/service keys from
   `python3 jwt.py anon` / `python3 jwt.py service_role`, on port 3100.
4. `python3 crawl.py` visits every page as visitor, nurse, admin and owner on phone and desktop, and reports
   JS errors, failed API calls, broken text ("undefined", "NaN"), sideways scrolling and prices shown to visitors.
5. `python3 flows.py` clicks through booking → final price → payment → approval → nurse accepts → admin confirms →
   nurse on the way / arrived → family sees it, and an applicant booking an interview.
6. `python3 onboarding.py` takes one applicant through all five steps: apply → interview → orientation → papers,
   criminal record and contract → activated, checking her link, her app and the hiring board at each step.
7. `python3 family_report.py`: the nurse writes a report, the family reads it, and an urgent patient reaches management.

8. `python3 follow_up.py`: readings chart, reading alert, a nurse dropping out, booking from abroad, Google link.

9. `python3 team_retention.py`: referral link, monthly question, who needs a call, hiring sources, where we are short.
10. `python3 marketing.py`: tracked links, where a booking came from, and the marketing page (`PUSH_SECRET=test-secret`).
11. `python3 pharmacy_supplies.py`: supplies from the visit report to the pharmacy's delivery.

12. `python3 shift_times.py`: a shift from start to end, closing early, the next day of a package, correcting the times.
13. `python3 sane_numbers.py`: impossible age, experience and readings are refused on screen, high ones are saved, Arabic digits included.
13. `python3 shift_confirm.py`: confirming tomorrow's shift, backing out, replacing a nurse on the way, the policy and the contract clause.

13. `python3 patient_case.py`: the patient's file from booking to the nurse, and the ID photo.
14. `python3 choose_provider.py`: the family picks who comes, she says no and they pick again, free now, the repeating week, the experience certificate.
15. `python3 card.py`: paying by card with a local stand-in for PayTabs: refused, paid, repeated and forged callbacks, refund, and what the nurse's app downloads.
16. `python3 nurse_papers.py`: the nurse uploads the licence, management covers the private details, and only the family of the request opens it.
17. `python3 availability.py`: a time of the nurse's own, services per role, the nearest free times, and why somebody is hidden.

18. `python3 auto_pricing.py`: the final price without management: a quick visit, a shift from the patient's answers, a chat booking finished from the link, and the prices page.

Screenshots go to `$E2E_OUT` (default `/tmp/qareeb-e2e`). Never point these at the production database.
5. `python3 apps.py` checks that the three apps install (manifest, icons, install card on Android and iPhone) and pick up a new version.
11. `python3 separate_sites.py`: the three sites open side by side, refresh, old links, sign-in on the wrong address (needs the build in its header).
