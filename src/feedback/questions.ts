// The open decisions from the Patient Slot Review ticket and the Decision-tagged boards.
// Answers stay in this browser; "Copy answers" puts them on the clipboard as plain text.
// Nov 24: "Who belongs in the review" and "Which view should the meeting open on" were decided
// (the agenda rules, By patient first) and left the list; "Who can press Finish meeting" joined it.
// Nov 25: the label "Blocked" stays for now, and its wording joined the list.
// Dec 10: the boss's mockups settled that wording ("Alternate · slot given to another patient", SR36),
// so "blocked-word" left the list. Urgency, the expiry window, swaps and unmatched recommendations joined.

export interface Question {
  id: string;
  boards: string[]; // canvas board ids
  prompt: string;
  context: string;
  options: string[]; // empty = free text only
  /** where in the demo to look before answering */
  lookAt?: { label: string; to: string };
}

export const QUESTIONS: Question[] = [
  {
    id: 'finish-meeting',
    boards: ['SR13'],
    prompt: 'Who can press Finish Meeting → Confirm Matches?',
    context:
      'It turns every provisional match into a confirmed match, notifies each step owner and lets the site run the next snapshot. Until then the optimizer cannot run again for the site. In this demo anyone can press it.',
    options: ['Anyone at the meeting (as in the demo)', 'The PI, or whoever chairs the meeting', 'Physicians, admins and org owners', 'Admins and org owners only'],
    lookAt: { label: 'Patient Slot Review', to: '/slot-review' },
  },
  {
    id: 'urgency-ranking',
    boards: ['SR37', 'SR32'],
    prompt: 'Should clinical urgency become a ranking factor for the optimizer?',
    context:
      'Your mockup said "Priya Nair ranks first for Trial A: progressing now, needs treatment within 2 weeks." The optimizer has no urgency: it matches the most patients, and only ties go to whoever entered the pool first. So the board says "in the pool longest (since Oct 29)", which is what really decided it. Making urgency count is the deferred urgency and days-on-list work (SR32): a field the physician sets, and the optimizer weighing it.',
    options: [
      'Yes: urgency set by the physician should rank patients',
      'Yes, but only to break ties (as time in the pool does today)',
      'No: keep "in the pool longest", the board is right as it is',
      'Something else (add a note)',
    ],
    lookAt: { label: 'Open Priya Nair', to: '/slot-review?patient=p-nair' },
  },
  {
    id: 'expiry-window',
    boards: ['SR41', 'SR42'],
    prompt: 'Is 7 days the right window for "Expiring within 7 days"?',
    context:
      'Your mockup listed Trial A Cohort 1 as "Expires Fri Dec 18 · 8 days" under "Expiring within 7 days". The demo keeps the 7-day rule and moved Trial A\'s date to Thu Dec 17 (7 days). A longer window would put more cohorts at the top of By Slot.',
    options: ['7 days (as shown)', '10 days (keep Fri Dec 18)', '14 days', 'Until the next meeting after this one'],
    lookAt: { label: 'By Slot', to: '/slot-review?view=slot' },
  },
  {
    id: 'expiry-who',
    boards: ['SR42'],
    prompt: 'Who records the date a sponsor releases a slot, and where?',
    context:
      'SphinxMatch has no expiry date on a cohort today. The sponsor usually says it by email or in the portal. It could be entered with the site allocation (slots per cohort), by the CRC who manages the trial, or come from the sponsor.',
    options: ['The CRC, with the site allocation', 'The PI of the trial', 'The sponsor, through the sponsor portal', 'Something else (add a note)'],
  },
  {
    id: 'swap',
    boards: ['SR39'],
    prompt: 'When the room moves a patient into a slot another patient holds, should that patient swap into the freed slot automatically?',
    context:
      'Open Priya Nair: "Provisionally Match Priya Nair" on Trial B says "Eleanor Hughes would swap to Trial A, which she also fits." The demo moves Hughes to Trial A when she fits it (queued or not), keeps her provisional match (or her recommendation) and says so first; Remove Match puts both back. Otherwise the patient moved out is unmatched.',
    options: ['Swap automatically when they fit (as shown)', 'Ask each time', 'Never: the moved-out patient is unmatched', 'Only when they are queued for the freed slot'],
    lookAt: { label: 'Open Priya Nair', to: '/slot-review?patient=p-nair' },
  },
  {
    id: 'unmatched-at-finish',
    boards: ['SR33', 'SR13'],
    prompt: 'At Confirm Matches, what happens to a recommendation nobody matched?',
    context:
      'In the demo a recommendation the room did not match or decline stays recommended, read-only, until the next snapshot plans the slot again. If its slot expires before then (Trial C by Mon Dec 14), the sponsor releases it.',
    options: [
      'Stays recommended until the next snapshot (as shown)',
      'Confirm Matches asks about each one first',
      'It is confirmed with the others',
      'The slot is released for the next snapshot',
    ],
    lookAt: { label: 'Open Marcus Bell', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'near-future',
    boards: ['SR4', 'SR23'],
    prompt: 'What should count as a cohort that "reopens soon"?',
    context:
      'By Slot lists a cohort on hold under Reopens soon only when it has a reopen date in the next 4 weeks. On hold with no date is "Paused by sponsor", shown only when someone on this week\'s list fits it. A confirmed slot waiting for consent reads "Held for consent".',
    options: ['Next 2 weeks', 'Next 4 weeks (as shown)', 'Next 8 weeks', 'Any date, sorted by date'],
    lookAt: { label: 'By Slot', to: '/slot-review?view=slot' },
  },
  {
    id: 'may-return',
    boards: ['SR4', 'SR23'],
    prompt: 'Should slots that might come back show in Near future?',
    context: 'For example a slot held for a patient who has not consented yet ("1 slot may reopen Dec 17 if consent is not reached"), or a slot held by someone in screening.',
    options: ['Yes, with the date it would come back (as shown)', 'No, only openings that will certainly open'],
    lookAt: { label: 'Trial A Cohort 1, By Slot', to: '/slot-review?view=slot&slot=a-1' },
  },
  {
    id: 'watchlist',
    boards: ['SR4', 'A8'],
    prompt: 'Where should patients who are watching a trial appear?',
    context: 'A patient watching a paused cohort shows under it in By Slot ("Watching for a slot since Nov 24"), and on their card when no open slot fits them this week (Robert Kim).',
    options: ['Inside By Slot and the patient card (as shown)', 'A separate Watchlist view on the board', 'Both'],
  },
  {
    id: 'names',
    boards: ['A9'],
    prompt: 'Names on a projected meeting screen?',
    context: 'The Patients list masks names unless the Profile switch is on. The meeting board is on a shared screen. Try ⋯ › Names on screen, at the top right of the board.',
    options: ['Full names (as today)', 'Meeting form: "Priya N." and the last 4 of the MRN', 'Follow the Profile masking switch'],
    lookAt: { label: 'Patient Slot Review', to: '/slot-review' },
  },
  {
    id: 'steps',
    boards: ['SR3'],
    prompt: 'The steps after Provisionally Match: a fixed chain or free tasks?',
    context:
      'Provisionally Match creates: matched at the meeting (whoever matches) → consent call (CRC) → book pre-screen labs (RN) → pre-screening opens → review results (PI) → screening. Each has a person and a due date; they open at Confirm Matches.',
    options: ['Fixed chain (as shown)', 'Fixed chain, editable per pairing', 'Free-form tasks'],
  },
  {
    id: 'consent-due',
    boards: ['SR3'],
    prompt: 'Default due date for the consent call, and how long to hold the slot without consent?',
    context: 'Provisionally Match is one click: the demo sets the call by the CRC for the next business day and holds the slot 7 days. Hand off changes the person or the date after Confirm Matches.',
    options: ['Call next business day, hold 7 days (as shown)', 'Call in 2 business days, hold 7 days', 'Call next business day, hold 14 days'],
  },
  {
    id: 'optimizer-weights',
    boards: ['SR9', 'A5'],
    prompt: 'Besides seating the most patients, should anything else count when the optimizer plans?',
    context:
      'Today the app (and this demo) treats every queued slot the same: the plan matches the most patients and ties go to whoever entered the pool first. So Bell, the only patient with KRAS G12C, is recommended for Trial C Cohort 1, which leaves Trial A for Nair and Trial B for Hughes; Chen and Ortiz (queued later) are alternates. The matching playground also tries a patient\'s order of choice, slots about to close (By Slot now shows the deadline), and urgency.',
    options: [
      'No: seat the most, ties by time in the pool (the app today)',
      'Also the patient\'s order of choice (playground: Patient choice)',
      'Also slots about to close (playground: Slot urgency)',
      'Also urgency set by the physician (playground: Patient urgency)',
    ],
    lookAt: { label: 'Open Marcus Bell', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'decline-seniority',
    boards: ['SR9'],
    prompt: 'When a patient declines a slot, should they keep their place in the pool?',
    context:
      'Ties go to whoever entered the pool first. The matching playground moves a patient who declines to the back for future ties and keeps the place of one who fails screening. The app keeps it either way (and resets it whenever the patient is re-matched).',
    options: ['Keep their place either way', 'Back of the pool after a decline, keep it after a screen fail (playground)', 'Back of the pool for that trial only'],
  },
  {
    id: 'dismiss-returns',
    boards: ['A6'],
    prompt: 'After the team declines a recommendation, may the optimizer recommend it again?',
    context:
      'In this demo a declined pairing stays out until someone undoes it. In the app a decline only closes that recommendation: the next run (nightly, or Run snapshot) may recommend the same patient for the same slot.',
    options: ['Stays out until the team undoes it (as in the demo)', 'Can come back on the next run (the app today)', 'Comes back only when something changes (staging, a new slot)'],
  },
  {
    id: 'evidence',
    boards: ['03'],
    prompt: 'Is "Why this match" enough to queue a patient before full criteria are entered?',
    context: 'Trial Options lists the checks the matcher ran against the record (diagnosis, stage, biomarkers, prior therapy).',
    options: ['Yes', 'Yes, with a reminder to confirm the criteria', 'No, wait until criteria are entered'],
    lookAt: { label: 'Priya Nair, Trial Options', to: '/patients/p-nair?tab=options' },
  },
  {
    id: 'drag-place',
    boards: ['SR5'],
    prompt: 'When the room matches a patient to a slot the snapshot gave to someone else, what should happen?',
    context:
      'Open Marcus Bell: under Other slots he fits, "If you do either: Trial C goes unfilled and the patient moved out (Priya Nair or Eleanor Hughes) becomes unmatched. Plan drops to 2 of 6." Provisionally Match Marcus Bell asks why, says what moves, then holds the slot like any provisional match. The snapshot stays fixed, so the patient moved out waits for the next snapshot or a slot the room frees.',
    options: [
      'Match by hand with a reason; whoever is moved out waits (as shown)',
      'Only the PI can match by hand',
      'It becomes a recommendation the meeting still has to match',
      'Do not allow it: only the optimizer recommends',
    ],
    lookAt: { label: 'Open Marcus Bell', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'revert',
    boards: ['SR10'],
    prompt: 'After Confirm Matches, how should the team take a confirmed match back?',
    context:
      'During the meeting a provisional match has Remove Match. After Confirm Matches, Revert… on the confirmed match releases the slot and cancels the open steps; the team picks keep them queued (the next snapshot may recommend the same slot again) or release and decline with a reason. Try it on Nair after matching her and confirming.',
    options: ['Ask each time, as shown', 'Always keep them queued', 'Always release and decline with a reason', 'Only the PI can revert after the consent call'],
    lookAt: { label: 'Patient Slot Review', to: '/slot-review' },
  },
  {
    id: 'anything-else',
    boards: [],
    prompt: 'Anything else?',
    context: 'What would you change before the team uses this on a Thursday?',
    options: [],
  },
];
