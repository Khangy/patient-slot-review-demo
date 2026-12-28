// The open decisions from the Patient Slot Review ticket and the Decision-tagged boards.
// Answers stay in this browser; "Copy answers" puts them on the clipboard as plain text.
// Nov 24: "Who belongs in the review" and "Which view should the meeting open on" were decided
// (the agenda rules, By patient first) and left the list; "Who can press Finish meeting" joined it.
// Nov 25: the label "Blocked" stays for now, and its wording joined the list.
// Dec 10: the boss's mockups settled that wording ("Alternate · slot given to another patient", SR36),
// so "blocked-word" left the list. Urgency, the expiry window, swaps and unmatched recommendations joined.
// Dec 18: the boss answered 14 of them (who finishes the meeting, urgency, the expiry window and who
// records it, near future, may-return slots, watchers, names, the steps, the consent visit, the
// optimizer, declines and the pool, declines coming back, evidence) and they left. Swap, unmatched
// recommendations and match by hand needed clarification: reworded with one concrete case each, under
// new ids so the earlier notes do not carry over. "When the hold ends" joined.
// Dec 27: every question rewritten for reading aloud: one example patient, what the demo does now,
// one decision each. "Revert" asks only who may undo a confirmed match. Two joined from building the
// app: how soon a declined trial may be recommended again, and a meeting nobody finishes.

export interface Question {
  id: string;
  boards: string[]; // canvas board ids
  prompt: string;
  /** shown with its line breaks: the example, then what the demo does now */
  context: string;
  options: string[]; // empty = free text only
  /** where in the demo to look before answering */
  lookAt?: { label: string; to: string };
}

export const QUESTIONS: Question[] = [
  {
    id: 'unmatched-at-finish-3',
    boards: ['SR33', 'SR13'],
    prompt: 'The meeting ends and nobody has matched or declined Marcus Bell. What should happen to him?',
    context:
      'Example: Marcus is recommended for Trial C. The team runs out of time and finishes the meeting without deciding on him. The sponsor takes that slot back on Mon Dec 14, before the next meeting.\nIn the demo now: the Finish window lists him as "Recommended, not matched", but the meeting can still finish. He stays recommended and nobody can match him until a new snapshot is run, so the slot can be lost.',
    options: [
      'Let the meeting finish; he stays recommended (the demo now)',
      'Do not let the meeting finish until he is matched or declined',
      'Match him automatically when the meeting finishes',
    ],
    lookAt: { label: 'Marcus Bell', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'match-by-hand-2',
    boards: ['SR5', 'SR39'],
    prompt: 'Can the team give a patient a slot that the plan recommends for someone else?',
    context:
      'Example: the plan recommends Marcus Bell for Trial C and Priya Nair for Trial A. Marcus also fits Trial A, and the team wants him there instead.\nIn the demo now: yes. The person running the meeting picks a reason and matches Marcus to Trial A. Priya loses her recommendation and waits for the next plan, and Trial C stays empty.',
    options: ['Yes, with a reason (the demo now)', 'Yes, no reason needed', 'No, the team can only match or decline what the plan recommends'],
    lookAt: { label: 'Marcus Bell, under "Other slots he fits"', to: '/slot-review?patient=p-bell' },
  },
  {
    id: 'swap-recommendation-2',
    boards: ['SR39'],
    prompt: 'If a patient loses their recommended slot that way, should the system recommend another open slot for them?',
    context:
      'Skip this one if the answer above is No.\nExample: the plan recommends Priya Nair for Trial A and Eleanor Hughes for Trial B. The team matches Priya to Trial B instead. Eleanor has lost Trial B, but Trial A is now free and she fits it. Nobody had queued her for Trial A.\nIn the demo now: the system recommends Trial A for Eleanor right away. She is not matched: the team still has to approve it.',
    options: [
      'Yes, recommend the free slot right away (the demo now)',
      'Only if she was already queued for that trial',
      'No, she waits for the next plan',
    ],
    lookAt: { label: 'Priya Nair, under "Other slots she fits"', to: '/slot-review?patient=p-nair' },
  },
  {
    id: 'hold-ends-2',
    boards: ['SR45'],
    prompt: 'The two weeks are up and the patient has not consented. What happens to the slot?',
    context:
      'Example: Helen Ward was matched on Dec 3. You asked for a 2-week hold, so hers ends Thu Dec 17. She has not consented yet.\nIn the demo now: her hold is flagged in orange during its last week, and the note says the slot is freed on Dec 17 if she has not consented. The team has no way to extend it.',
    options: [
      'The slot is freed automatically (what the demo says now)',
      'The slot is freed automatically, unless the team extends the hold first (add for how long)',
      'The slot stays hers until the team decides at a meeting',
    ],
    lookAt: { label: 'Helen Ward', to: '/slot-review?patient=p-ward' },
  },
  {
    id: 'revert-who',
    boards: ['SR10'],
    prompt: 'After the meeting, who can undo a confirmed match?',
    context:
      'Example: Helen Ward was confirmed for Trial B last week. Today the team learns she was the wrong patient for it, so the match has to be undone and the slot freed.\nIn the demo now: anyone on the team can undo it with the Revert button. They choose whether she stays queued for the next plan or is marked as declined.',
    options: ['Anyone on the team (the demo now)', 'Only the person who runs the meeting', "The person who runs the meeting, or the patient's main physician"],
    lookAt: { label: 'Helen Ward, Revert', to: '/slot-review?patient=p-ward' },
  },
  {
    id: 'decline-how-soon',
    boards: ['SR47'],
    prompt: 'After a patient says no to a trial, how soon can the system recommend that same trial to them again?',
    context:
      'On Dec 18 you said a declined recommendation can come back the next time the system plans. In the real app that is within minutes, because it makes a new plan as soon as the meeting finishes.\nExample: Marcus Bell says no to Trial C at the meeting. He is the only patient who fits it, so the app could recommend Trial C to him again the same day.',
    options: [
      'Right away is fine',
      'Not before the next meeting',
      'Only after something changes, such as new staging or the patient changing their mind',
    ],
  },
  {
    id: 'meeting-left-open',
    boards: ['SR13'],
    prompt: 'Everyone leaves and nobody presses Finish Meeting. What should happen?',
    context:
      'While a meeting is open, the system makes no new recommendations for the site, and the matches made in it are not final yet.\nExample: the team matches three patients on Thursday and forgets to press Finish Meeting. On Friday those matches are still not final, and new patients get no recommendations.\nIn the real app so far: the meeting stays open until someone finishes it, and nobody is reminded.',
    options: [
      'Keep it open and remind the person who runs the meeting',
      'Close it at the end of the day and confirm the matches',
      'Close it at the end of the day without confirming anything',
    ],
  },
  {
    id: 'anything-else',
    boards: [],
    prompt: 'Anything else?',
    context: 'What would you change before the team uses this on a Thursday?',
    options: [],
  },
];
