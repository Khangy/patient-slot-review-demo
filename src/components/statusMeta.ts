import type { AgendaStatus, BoardStatus, CandidateStatus, DecisionKind, BlockedReason } from '@/domain/board';
import type { MatchResult } from '@/domain/matching';
import type { PatientStatus } from '@/domain/types';
import type { ToneName } from './ui';

// One label and one color per status, shared by the Patients pages and the meeting board.
// The meeting's chip vocabulary (Nov 24): To decide, Proposed, Committed, Pre-screening,
// Screening, Blocked; "Proposed elsewhere" when the patient is only proposed for another slot.

export const BOARD_STATUS: Record<BoardStatus, { label: string; tone: ToneName }> = {
  seeking: { label: 'Seeking slot', tone: 'blue' },
  near_future: { label: 'Near future', tone: 'amber' },
  pre_screening: { label: 'Pre-screening', tone: 'purple' },
  screening: { label: 'Screening', tone: 'indigo' },
  slot_accepted: { label: 'Committed', tone: 'green' },
  no_possible: { label: 'No possible slots', tone: 'red' },
  not_queued: { label: 'Nothing queued for Optimized Match', tone: 'grey' },
};

/** The agenda row's chip: what the room does with this patient, or what it decided (SR17). */
export const AGENDA_STATUS: Record<AgendaStatus, { label: string; tone: ToneName }> = {
  proposed: { label: 'To decide', tone: 'blue' },
  slot_free: { label: 'To decide', tone: 'blue' },
  not_queued: { label: 'To decide', tone: 'blue' },
  blocked: { label: 'Blocked', tone: 'red' },
  committed: { label: 'Committed', tone: 'green' },
  pre_screening: { label: 'Pre-screening', tone: 'purple' },
  screening: { label: 'Screening', tone: 'indigo' },
  committed_now: { label: 'Committed', tone: 'green' },
  placed_now: { label: 'Placed by hand', tone: 'indigo' },
  dismissed: { label: 'Dismissed', tone: 'grey' },
  removing: { label: 'Removing at Finish', tone: 'grey' },
  removed: { label: 'Removed', tone: 'grey' },
  left: { label: 'Off the agenda', tone: 'grey' },
};

/** The agenda's filter chips (SR17). */
export const AGENDA_BUCKET_LABEL: Record<'decide' | 'blocked' | 'progress' | 'decided', { label: string; tone: ToneName }> = {
  decide: { label: 'To decide', tone: 'blue' },
  blocked: { label: 'Blocked', tone: 'red' },
  progress: { label: 'In progress', tone: 'purple' },
  decided: { label: 'Decided', tone: 'green' },
};

// A decision is about the patient's slot; a candidate is a patient listed under a slot.
export const DECISION: Record<DecisionKind, { label: string; tone: ToneName }> = {
  proposed: { label: 'Proposed', tone: 'blue' },
  accepted: { label: 'Committed', tone: 'green' },
  pre_screening: { label: 'Pre-screening', tone: 'purple' },
  screening: { label: 'Screening', tone: 'indigo' },
  dismissed: { label: 'Dismissed', tone: 'grey' },
};

export const CANDIDATE: Record<CandidateStatus, { label: string; tone: ToneName }> = {
  accepted: { label: 'Committed', tone: 'green' },
  pre_screening: { label: 'Pre-screening', tone: 'purple' },
  screening: { label: 'Screening', tone: 'indigo' },
  proposed: { label: 'Proposed', tone: 'blue' },
  next_in_line: { label: 'Next in line', tone: 'amber' },
  proposed_elsewhere: { label: 'Proposed elsewhere', tone: 'grey' },
  committed_elsewhere: { label: 'Committed elsewhere', tone: 'grey' },
  queued: { label: 'Queued for Optimized Match', tone: 'grey' },
  dismissed: { label: 'Dismissed', tone: 'grey' },
  not_eligible: { label: 'Not eligible', tone: 'red' },
};

export const BLOCKED: Record<BlockedReason, { tone: ToneName }> = {
  no_slot_in_opening: { tone: 'red' },
  seats_taken: { tone: 'amber' },
  no_longer_eligible: { tone: 'red' },
  dismissed: { tone: 'grey' },
  nothing_fits: { tone: 'grey' },
};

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
