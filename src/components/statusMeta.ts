import type { BoardStatus, PatientGroup } from '@/domain/board';
import type { MatchResult } from '@/domain/matching';
import type { PatientStatus } from '@/domain/types';
import type { ToneName } from './ui';

// One label and one color per status, shared by the Patients pages and the meeting board.
// The board's words (Dec 10, the boss's mockups, SR36): Recommended, Provisionally matched,
// Confirmed, Patient accepted, Screening, Alternate, Declined. Consent comes before screening, not
// before pre-screening (Dec 18): pre-screening is still Confirmed; consent makes it Patient accepted.

/** Where a patient stands in Thursday's review, on the patient pages. */
export const BOARD_STATUS: Record<BoardStatus, { label: string; tone: ToneName }> = {
  seeking: { label: 'Seeking slot', tone: 'blue' },
  near_future: { label: 'Near future', tone: 'amber' },
  pre_screening: { label: 'Confirmed · pre-screening', tone: 'green' },
  screening: { label: 'Patient accepted · screening', tone: 'purple' },
  provisional: { label: 'Provisionally matched', tone: 'amber' },
  confirmed: { label: 'Confirmed', tone: 'green' },
  no_possible: { label: 'No possible slots', tone: 'red' },
  not_queued: { label: 'Nothing queued for Optimized Match', tone: 'grey' },
};

/** The patient list's groups (SR34): the title as the boss wrote it, and its color. */
export const GROUP: Record<PatientGroup, { title: string; chip: string; tone: ToneName }> = {
  recommended: { title: 'Recommended - not yet matched', chip: 'Recommended', tone: 'blue' },
  provisional: { title: 'Provisionally matched', chip: 'Provisionally matched', tone: 'amber' },
  confirmed: { title: 'Confirmed', chip: 'Confirmed', tone: 'green' },
  progress: { title: 'Patient accepted · screening', chip: 'Screening', tone: 'purple' },
  alternate: { title: 'Alternate · slot given to another patient', chip: 'Alternate', tone: 'grey' },
  other_fit: { title: 'Fits an open slot · not in the plan', chip: 'Fits, not in the plan', tone: 'grey' },
  declined: { title: 'Recommendation declined', chip: 'Declined', tone: 'grey' },
  no_slot: { title: 'No open slot fits this week', chip: 'No open slot', tone: 'red' },
  leaving: { title: 'Leaving the review at Finish', chip: 'Leaving at Finish', tone: 'grey' },
  removed: { title: 'Removed at the meeting', chip: 'Removed', tone: 'grey' },
  left: { title: 'Off the list · changed outside the meeting', chip: 'Off the list', tone: 'grey' },
};

/** The stepper's five stages (SR35), each in the color of its group. */
export const STAGES: { label: string; tone: ToneName }[] = [
  { label: 'Recommended', tone: 'blue' },
  { label: 'Provisional Match', tone: 'amber' },
  { label: 'Confirmed', tone: 'green' },
  { label: 'Patient Accepted', tone: 'purple' },
  { label: 'Screen Pass / Screen Fail', tone: 'indigo' },
];

export const PATIENT_STATUS: Record<PatientStatus, { label: string; tone: ToneName }> = {
  undeclared: { label: 'Undeclared', tone: 'amber' },
  seeking: { label: 'Seeking', tone: 'green' },
  watchlist: { label: 'Watchlist', tone: 'blue' },
  not_seeking: { label: 'Not seeking', tone: 'grey' },
};

export const MATCH: Record<MatchResult, { label: string; tone: ToneName }> = {
  eligible: { label: 'Fits', tone: 'green' },
  pending_review: { label: 'Fit pending review', tone: 'amber' },
  needs_status_change: { label: 'Needs a status change', tone: 'amber' },
  not_eligible: { label: 'Not a fit', tone: 'grey' },
};
