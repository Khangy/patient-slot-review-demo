# Patient Slot Review demo

A clickable prototype of the proposed SphinxMatch **Patient pages** and the **Patient Slot Review** board for the Thursday New Patient Meeting. It stands alone: no backend, no SphinxMatch code paths, invented test data. It exists to get clinician feedback before any of it is built into the app.

It implements the "after" side of the canvas *Patient Pages Before and After*:

| Canvas page | Boards | Where in the demo |
|---|---|---|
| Patient pages | 01, 05, 02 | Patients › My Patients / All Patients |
| Patient pages | 06, 07, 12, 09, 11 | Patient chart › header and Patient Profile |
| Patient pages | 03, 08, 13, 14, 10, 04 | Patient chart › Trial Options |
| Slot Allocation | A1 to A10 | Patient Slot Review (folded into the board) |
| Slot Allocation | SR1 to SR4 | Patient Slot Review |
| Added Nov 18 | SR5 to SR7 | Patient Slot Review: drag to a slot, lists that narrow to the selection, View (Cards, Compact, List, Matrix) |
| Added Nov 20 | SR8, SR9 | Patient Slot Review: a patient and a slot selected at once; the app's optimizer |
| Added Nov 20 | SR10 | Patient Slot Review: revert an accepted or placed slot after its steps are assigned |
| Added Nov 24 to 25 | SR11 to SR32 | Patient Slot Review: the agenda, main physician, Run snapshot and Finish meeting, the trial rail, round 3 chips |
| The boss's mockups, Dec 10 | SR33 to SR44 | Patient Slot Review: the plan band, patient groups, the five-stage stepper, the words, "Why recommended" in sentences, See criteria, other slots and swaps, one-click Provisionally Match, By Slot, slot expiry, the one-line meeting log, the walk order |
| The boss's answers, Dec 18 | SR45 to SR47 | Patient Slot Review: the 14-day consent hold flagged in its last week, the Run Patient Slot Review permission, declines and the pool (and updates to SR3, SR13, SR39, SR42, A8 and others) |

Turn on **Design notes** (top bar) to see each board's number next to the part of the screen it changed, with what it looked like before.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
```

Builds:

```bash
npm run build           # static site in dist/ (GitHub Pages, Vercel, any static host)
npm run build:single    # one self-contained file: dist-single/index.html (opens from disk, can be emailed)
npm run build:artifact  # same, shaped for a claude.ai artifact: artifact/patient-slot-review.html
npm run build:pages     # the one-file build behind a password: dist-pages/index.html (see below)
```

Everything you click is saved in your browser. **Settings (sliders icon) › Reset demo** goes back to the 8:14 AM meeting snapshot. Answers to *Questions for you* survive a reset (and a new demo version: the state key is `psr-demo-state-v12`).

## The demo world

- **Thursday, Dec 10, 2026**, the Thursday New Patient Meeting at *Demo Cancer Center*, slots as of the 8:14 AM snapshot. Every date reads relative to that morning. (The Nov 12 seed's 2026 dates moved 28 days later, same weekdays.)
- **Team** (switch with *Viewing as*): Dr. Anika Patel (PI), Dr. Sean Brennan (physician), Maya Reyes (CRC), Luis Tran (research RN).
- **4 trials.** Cohort 1 of Trials A, B and C is open with one slot left (the others are held by patients outside the meeting); every other cohort is on hold. On hold with no reopen date reads *Paused by sponsor*.
  - Trial A · Cohort 1: any NSCLC after chemo-immunotherapy. 1 of 3 open. **The sponsor releases it Thu Dec 17.**
  - Trial B · Cohort 1: non-squamous NSCLC without EGFR or ALK alterations, after chemo-immunotherapy. 1 of 2 open, no deadline; the other slot is Helen Ward's. Its full eligibility criteria are not entered yet, so Trial Options says the matcher's checks are enough to queue, with a reminder to confirm them.
  - Trial C · Cohort 1: KRAS G12C NSCLC after chemo-immunotherapy. 1 of 2 open. **The sponsor releases it Mon Dec 14.** Trial C is the only trial that needs KRAS G12C.
  - Trial A · Cohort 2 (PD-L1 ≥50%, 3 slots) and Trial D · Cohort 2 (EGFR exon 20 insertion after platinum chemo, 2 slots): paused by the sponsor, no reopen date.
- **6 patients on the list, all NSCLC.** Five need a slot this week; Helen Ward was matched at an earlier meeting and is waiting for consent.
  - *Priya Nair*, queued for Trial A (Oct 29). Fits Trial B too.
  - *Marcus Bell*, KRAS G12C, queued for Trials A, B and C (Nov 11).
  - *Eleanor Hughes*, queued for Trial B (Nov 18). Fits Trial A too.
  - *Lillian Chen* (Nov 30) and *Daniel Ortiz* (Dec 8, no main physician), queued for Trials A and B. Ortiz (PD-L1 70%) is the only one who fits Trial A · Cohort 2.
  - *Helen Ward*, queued for Trial B (Nov 20), matched to Trial B · Cohort 1 at the Dec 3 meeting. Pre-screen labs and the PI's review are done; her consent visit with Maya R. is due today, and her 14-day hold ends Thu Dec 17, so the board flags her in orange (SR45).
  - Not on the list: *Robert Kim*, EGFR exon 20 insertion, no immunotherapy, fits only Trial D · Cohort 2 (paused) and watches it. Patients watching a trial are not part of the meeting; their clinician keeps their status up to date (Dec 18).
- **The plan** (the app's optimizer): Bell → Trial C (the only one who fits it), Nair → Trial A (in the pool longest), Hughes → Trial B. 3 of 5 patients matched · 3 of 3 open slots used (Ward, matched at an earlier meeting, is not counted). Chen and Ortiz are 1st and 2nd alternate for Trials A and B. Moving Bell to Trial A or B leaves Trial C empty and Nair or Hughes unmatched; moving Nair to Trial B moves Hughes's recommendation to Trial A and keeps 3 of 5.

### What is simplified

- **The optimizer is the app's.** `src/domain/optimizer.ts` ports SphinxMatch's solver (`@shared/utils` `optimizeAssignments`, run by the worker's `optimize_assignments`), the same model as the matching playground's "v2 · Trial interest" tab:
  - The Interest List is a set, not a ranking. Every queued slot the patient fits (eligible or pending review) counts the same, so the plan is the one that **matches the most patients**.
  - **Pool seniority breaks ties, and only ties**: whoever entered the pool first (the earliest queue date among the slots they fit). There is **no clinical urgency**: "Why recommended" says "in the pool longest", never "progressing now". Confirmed Dec 18: urgency stays on the horizon.
  - **Alternates** for a cohort come from the app's backfill re-solve: take one recommended patient out of the trial, re-solve, and see who gets a slot. (With Hughes also queued for Trial A, the re-solve would move her into Trial A when Nair falls through, so Trial A would list no alternate: the seed queues her for Trial B only.)
  - Matched, pre-screening and screening pairings keep their slots and take the patient out of the pool.
- **Where the demo differs from the app** (the Dec 18 answers; the open ones are under *Questions for you*):
  - A declined recommendation can come back on the next snapshot, as in the app. But a patient who declines goes to the back of the pool for ties (their pool date becomes the decline date); a screen fail keeps their place. The app keeps it either way.
  - Seniority is the queue date. The app reads it from `matched_at`, which the matcher overwrites on every re-match.
  - A match by hand into a slot another patient is recommended for moves that patient's recommendation into the freed slot when they fit it, never a match: the team approves every match. The app has no such move.
  - The slot expiry date (`Opening.expiresOn`) is new: SphinxMatch has no field for it. The clinical team records it (Change date… on the By Slot banner) until sponsors can.
  - Run Patient Slot Review is a new permission: only its holder (Dr. Patel here) runs the snapshot, matches, declines and finishes the meeting; everyone else sees the board read-only.
  - The steps after a match are a fixed chain: pre-screen labs, pre-screening, the PI's review, then the consent visit within 1 week (in person, not by phone) before screening. The slot is held 14 days for consent and flagged in its last week.
- The matcher is a handful of readable checks per opening (`src/domain/matching.ts`), not the real engine. Every lung cohort also asks for ECOG 0-1 and adequate organ function, so the cards read "Meets all 6 key criteria" as in the mockup.

## A 10-minute walkthrough

Start from a reset (settings icon › Reset demo). Viewing as Dr. Patel, who holds Run Patient Slot Review. The page should look like the boss's mockups.

1. **The plan band (SR33).** "RECOMMENDED PLAN · 3 of 5 patients matched · 3 of 3 open slots used", then "New Patient meeting · Slots as of 8:14 AM", ⋯ and **Finish Meeting → Confirm Matches**.
2. **The patient list (SR34, SR44).** "6 patients" in live groups: Recommended - not yet matched (Bell, Nair, Hughes), Confirmed (Ward, with "Hold ends Thu Dec 17 · 7 days" in orange), Alternate · slot given to another patient (Chen 1st, Ortiz 2nd). Bell is Patient 1 of 6: his slot expires first.
3. **Why recommended (SR37, SR38).** Bell's card: Trial C · Cohort 1, "Slots: 1 of 2 open", "Expires Mon Dec 14 · 4 days", "Meets all 6 key criteria · See criteria". The box: "Marcus Bell is the only patient on this week's agenda who fits Trial C (KRAS G12C required). Trial A and Trial B are better used by Priya Nair and Eleanor Hughes." and "Alternate: None this week." See criteria lists each criterion.
4. **Other slots (SR39).** Under Bell: Trial A and Trial B, each "Recommended for …", and "If you do either: Trial C goes unfilled and the patient moved out (Priya Nair or Eleanor Hughes) becomes unmatched. Plan drops to 2 of 5."
5. **Provisionally Match (SR40, SR35, SR3).** Open Nair, then **Provisionally Match**: one click, pre-screen labs go to Luis T. (next business day) and the consent visit to Maya R. (by Thu Dec 17), Undo on the toast. She moves to *Provisionally matched*, the stepper fills *Provisional Match*, and her card says "Eleanor Hughes is recommended for Trial B, so both slots are used." Do the same for Hughes: now Nair's card reads as in the mockup ("… provisionally matched to Trial B, so both slots are filled") and the footer reads "Meeting log (2) · Matched Eleanor Hughes → Trial B · Matched Priya Nair → Trial A" (SR43).
6. **Moving a recommendation (SR39).** On Nair, before matching anyone: "Provisionally Match Priya Nair" on Trial B says "Eleanor Hughes's recommendation would move to Trial A, which she also fits. The plan stays at 3 of 5 matched." It asks why (patient preference), then matches Nair and moves only Hughes's recommendation: the room still matches Hughes. **Remove Match** on Nair puts both back.
7. **Decline Recommendation (SR47).** On Bell: Decline Recommendation › Patient declined says he goes to the back of the pool for future ties when the meeting finishes, and that the next snapshot may recommend the same slot again. Trial C stays open (no alternate), the plan drops to 2 of 5, and Bell moves to *Recommendation declined* with Undo decline. Undo it. Declining Nair instead hands Trial A to Chen, its 1st alternate, as a recommendation.
8. **By Slot (SR41, SR42).** "2 slots expiring in the next 7 days": Trial C · Cohort 1 (Mon Dec 14, 4 days) and Trial A · Cohort 1 (Thu Dec 17, 7 days) in orange, Trial B under "Open · no deadline", and under "Paused by sponsor · waiting to reopen" only the cohorts someone on the list fits: Trial A · Cohort 2 (Ortiz). Trial B's pane shows Ward's confirmed match with her hold flag next to Hughes's recommendation. **Change date…** on a deadline banner (Set release date… on Trial B) records the date the sponsor releases the slot (SR42). Trial C's pane: the orange banner, Bell's card ("Only patient on this week's list with KRAS G12C. No alternate, so this slot stays empty if he isn't matched."), and "No other patient this week has KRAS G12C. Ask doctors to flag any new KRAS G12C patients before Dec 14."
9. **Matrix (SR7).** Every patient against every open cohort: ✓ matched, R recommended, 1 or 2 alternate.
10. **Finish Meeting → Confirm Matches (SR13, SR18).** The dialog lists the provisional matches to confirm and Bell's recommendation that stays recommended. After it, the band reads "2 of 5 patients confirmed", Nair and Hughes are *Confirmed* with their next steps (pre-screen labs first, Hand off…, Revert…), and the main button is Run snapshot.
11. **Helen Ward and the hold (SR45, SR3).** Her steps: labs and the PI's review done, the consent visit with Maya R. due today, and an orange note: "Consent not reached yet: 1 week left on the hold. The slot is released Thu Dec 17 if the patient has not consented by then." Marking the consent visit done moves her to *Patient accepted · screening* and ends the hold.
12. **View only (SR46).** Switch *Viewing as* to Dr. Brennan: the band ends "View only", Finish and every match, decline and remove button are disabled, and their tooltip says who holds Run Patient Slot Review.
13. **Remove from review, names, large text.** A patient's ⋯ › Remove from review… puts them under *Leaving the review at Finish*. The header ⋯ holds Names on screen (A9), Large text (SR21) and Export summary.
14. **Patients (01, 05) and Questions for you.** The patient pages use the same words (Recommended, Provisionally matched, 1st alternate). *Questions for you* lists what is still open after Dec 18: unmatched recommendations at Finish, matching by hand, moving a recommendation, what happens when a hold ends, who can undo a confirmed match, how soon a declined trial can come back, and a meeting nobody finishes.

## Publish to GitHub Pages, behind a password

`npm run build:pages` builds the one-file demo and encrypts it (AES-256-GCM, key from the password with PBKDF2-SHA256, 600,000 iterations) into `dist-pages/index.html`, a small password page. The demo's text, data and code are not readable in the published file until the password is entered; the browser decrypts it and swaps the page in. "Remember on this device" keeps the key in that browser for this build; open the page with `?lock` to forget it.

- **Password:** `DEMO_PASSWORD` in the environment, or a `DEMO_PASSWORD=...` line in `.env.local` (git-ignored). At least 10 characters; four random words is a good shape. Never commit it.
- **Deploy:** `.github/workflows/pages.yml` runs only when started by hand. Once: add the repository secret `DEMO_PASSWORD` (Settings › Secrets and variables › Actions) and set Settings › Pages › Source to **GitHub Actions**. Then Actions › Deploy to GitHub Pages › Run workflow.
- **To change or revoke the password,** change the secret and run the workflow again.
- **Limits:** this is light protection for a prototype with invented data. Anyone with the link can download the encrypted file and try passwords offline, so a short or reused password can be guessed. Pages from a private repository need a paid GitHub plan; if the repository is public, the source (and so the demo) is readable on GitHub whatever the page password.

## Code map

```
src/domain/      types, seed data (seed.ts), matcher (matching.ts: criteria, key criteria), board derivations (board.ts:
                 groups, walk order, plan counts, placeCheck, applyMove and simulateMove for matches by hand),
                 optimizer.ts (the app's solver), dates, names, summary (the clinical line)
src/state/       one store: state, memoized board, actions (persisted to localStorage)
src/components/  app shell, status labels and tones (statusMeta.ts, ui.tsx), toast, physician menu
src/notes/       Design notes (board numbers with before/after text; SR33 to SR44 are the boss's Dec 10 mockups, SR45 to SR47 the Dec 18 answers)
src/feedback/    Questions for you
src/pages/patients/     Patients list and patient chart
src/pages/slot-review/  Patient Slot Review:
  SlotReviewPage.tsx    the page: plan band, view switch, the two columns, the meeting log footer
  PatientList.tsx + agenda.ts   By Patient's left column: the live groups in the frozen walk order
  PatientDetail.tsx     By Patient's pane: header, stepper, the slot card, other slots
  SlotRail.tsx + rail.ts        By Slot's left column: one row per cohort, most urgent first
  SlotView.tsx          By Slot's pane: banner, holder cards, other patients who fit
  reasons.ts            "Why recommended" and the consequence sentences, generated from the plan
  cards.tsx, criteria.tsx, parts.tsx   the stepper, the why box, See criteria, shared pieces
  StepsPanel.tsx        a confirmed match's next steps and history
  MatrixView.tsx, MeetingLog.tsx, BoardActions.tsx (the decisions and their toasts), dialogs.tsx
src/v1/          the "Slot Review (Nov 20)" tab: commit f181c4a's src, imports moved to @v1 and links under /v1, own localStorage (V1Root.tsx mounts it)
scripts/         artifact and GitHub Pages builds (encrypt-pages.mjs: the password gate)
src/theme.ts     copied from @app/client so the demo looks like SphinxMatch (src/theme/tokens.ts: colors, including the orange deadline tone)
```

Porting notes for later: `src/domain/optimizer.ts` is a copy of the app's solver, so recommendations match what the worker would store for the same pool. The board derivations in `src/domain/board.ts` map onto `get_assignment_recommendations`, `get_allocation_decisions`, `get_matching_pool` and `get_watchlist`; Provisionally Match and Decline Recommendation onto `accept_` / `reject_assignment_recommendation` (reject already takes `p_memo`). The steps after a match (SR3), the consent hold (SR45), the slot expiry date (SR42), the Run Patient Slot Review permission (SR46) and the meeting lock need new tables and RPCs; `../app-changes-from-slot-review-demo.md` lists them.
