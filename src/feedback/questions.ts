// The open decisions from the Patient Slot Review ticket and the Decision-tagged boards.
// Answers stay in this browser; "Copy answers" puts them on the clipboard as plain text.
// Nov 24: "Who belongs in the review" and "Which view should the meeting open on" were decided
// (the agenda rules, By patient first) and left the list; "Who can press Finish meeting" joined it.
// Nov 25: the label "Blocked" stays for now, and its wording joined the list.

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
    prompt: 'Who can press Finish meeting?',
    context:
      'Finish meeting commits the decisions made since the snapshot, notifies each step owner and lets the site run the next snapshot. Until then the optimizer cannot run again for the site. In this demo anyone can press it.',
    options: ['Anyone at the meeting (as in the demo)', 'The PI, or whoever chairs the meeting', 'Physicians, admins and org owners', 'Admins and org owners only'],
    lookAt: { label: 'Patient Slot Review', to: '/slot-review' },
  },
  {
    id: 'blocked-word',
    boards: ['SR4', 'SR11'],
    prompt: 'What does the site call a patient who qualifies but got no proposal?',
    context:
      'The agenda calls them "Blocked": queued (or added by hand), but the snapshot has no slot for them, with the reason on the row (every slot proposed to others, no open slot, no longer eligible). Is that the word the room uses?',
    options: ['Blocked (as shown)', 'Waiting', 'No slot yet', 'Something else (add a note)'],
    lookAt: { label: 'Open Chen, Lillian', to: '/slot-review?patient=p-chen' },
  },
  {
    id: 'near-future',
    boards: ['SR4', 'SR23'],
    prompt: 'What should count as a slot "opening soon"?',
    context:
      'Opening soon counts only openings on hold with a date in the next 4 weeks. Openings on hold with no date, or a date further out, read "On hold"; committed slots waiting for consent read "Held for consent".',
    options: ['Next 2 weeks', 'Next 4 weeks (as shown)', 'Next 8 weeks', 'Any date, sorted by date'],
    lookAt: { label: 'Trial A by trial', to: '/slot-review?view=trial&trial=t-a' },
  },
  {
    id: 'may-return',
    boards: ['SR4', 'SR23'],
    prompt: 'Should slots that might come back show in Near future?',
    context: 'For example a slot held for a patient who has not consented yet ("1 slot may reopen Nov 19 if consent is not reached"), or a slot held by someone in screening.',
    options: ['Yes, with the date it would come back (as shown)', 'No, only openings that will certainly open'],
    lookAt: { label: 'Trial A by trial', to: '/slot-review?view=trial&trial=t-a' },
  },
  {
    id: 'watchlist',
    boards: ['SR4', 'A8'],
    prompt: 'Where should patients who are watching a trial appear?',
    context: 'Watchers waiting for a slot show in Near future (the patient detail and By trial), next to who is queued for it and who fits.',
    options: ['Inside Near future and Blocked (as shown)', 'A separate Watchlist view on the board', 'Both'],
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
    prompt: 'The steps after Commit to offer: a fixed chain or free tasks?',
    context:
      'Commit to offer creates: committed at the meeting (whoever commits) → consent call (CRC) → book pre-screen labs (RN) → pre-screening opens → review results (PI) → screening. Each has a person and a due date.',
    options: ['Fixed chain (as shown)', 'Fixed chain, editable per pairing', 'Free-form tasks'],
  },
  {
    id: 'consent-due',
    boards: ['SR3'],
    prompt: 'Default due date for the consent call, and how long to hold the slot without consent?',
    context: 'The demo sets the call for the next business day and holds the slot 7 days.',
    options: ['Call next business day, hold 7 days (as shown)', 'Call in 2 business days, hold 7 days', 'Call next business day, hold 14 days'],
  },
  {
    id: 'optimizer-weights',
    boards: ['SR9', 'A5'],
    prompt: 'Besides seating the most patients, should anything else count when the optimizer plans?',
    context:
      'Today the app (and this demo) treats every queued slot the same: the plan seats the most patients and ties go to whoever entered the pool first. So Bell, the only patient with KRAS G12C, is proposed for Trial C Cohort 1, which leaves Trial A for Nair and Trial B for Hughes, and Chen (queued last) waits. The matching playground also tries a patient\'s order of choice, slots about to close, and urgency.',
    options: [
      'No: seat the most, ties by time in the pool (the app today)',
      'Also the patient\'s order of choice (playground: Patient choice)',
      'Also slots about to close (playground: Slot urgency)',
      'Also urgency set by the physician (playground: Patient urgency)',
    ],
    lookAt: { label: 'Open Bell, Marcus', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'decline-seniority',
    boards: ['SR9'],
    prompt: 'When a patient declines an offer, should they keep their place in the pool?',
    context:
      'Ties go to whoever entered the pool first. The matching playground moves a patient who declines to the back for future ties and keeps the place of one who fails screening. The app keeps it either way (and resets it whenever the patient is re-matched).',
    options: ['Keep their place either way', 'Back of the pool after a decline, keep it after a screen fail (playground)', 'Back of the pool for that trial only'],
  },
  {
    id: 'dismiss-returns',
    boards: ['A6'],
    prompt: 'After the team dismisses a proposal, may the optimizer propose it again?',
    context:
      'In this demo a dismissed pairing stays out until someone undoes it. In the app a dismissal only closes that proposal: the next run (nightly, or Run snapshot) may propose the same patient for the same slot.',
    options: ['Stays out until the team undoes it (as in the demo)', 'Can come back on the next run (the app today)', 'Comes back only when something changes (staging, a new slot)'],
  },
  {
    id: 'evidence',
    boards: ['03'],
    prompt: 'Is "Why this match" enough to queue a patient before full criteria are entered?',
    context: 'Trial Options lists the checks the matcher ran against the record (diagnosis, stage, biomarkers, prior therapy).',
    options: ['Yes', 'Yes, with a reminder to confirm the criteria', 'No, wait until criteria are entered'],
    lookAt: { label: 'Priya Nair › Trial Options', to: '/patients/p-nair?tab=options' },
  },
  {
    id: 'drag-place',
    boards: ['SR5'],
    prompt: 'When the room places a patient in a slot the snapshot gave to someone else, what should happen?',
    context:
      'Open Bell, Marcus: under Other slots, Trial A › Cohort 1 says placing him there leaves Nair without a slot. Place here… asks why, shows who loses a slot, then holds the slot like Commit to offer. The snapshot stays fixed, so Nair waits for the next snapshot or a slot the room frees.',
    options: [
      'Place by hand with a reason; whoever loses the slot waits (as shown)',
      'Only the PI can place by hand',
      'It becomes a proposal the meeting still has to commit',
      'Do not allow it: only the optimizer proposes',
    ],
    lookAt: { label: 'Open Bell, Marcus', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'revert',
    boards: ['SR10'],
    prompt: 'After the meeting commits a slot and its steps are assigned, how should the team take it back?',
    context:
      'During the meeting a decision has a plain Undo. After Finish meeting, Revert… on the committed slot releases it and cancels the open steps; the team picks keep them queued (the next snapshot may offer the same slot again) or release and dismiss with a reason. Try it on Bell after committing him and finishing the meeting.',
    options: ['Ask each time, as shown', 'Always keep them queued', 'Always release and dismiss with a reason', 'Only the PI can revert after the consent call'],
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
