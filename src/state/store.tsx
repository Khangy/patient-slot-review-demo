import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  DemoState,
  DismissReason,
  FeedbackAnswer,
  HeldStatus,
  Lab,
  MeetingLogEntry,
  NotSeekingReason,
  Pairing,
  Patient,
  PatientStatus,
  PlaceReason,
  Settings,
  Staging,
  Step,
  TeamMember,
  UserId,
  Watch,
} from '@/domain/types';
import { freshState, STATE_VERSION } from '@/domain/seed';
import {
  applyMove,
  computeBoard,
  dismissReasonLabel,
  freezeAgenda,
  isHeld,
  lastUndoableStep,
  placeReasonLabel,
  takeSnapshot,
  type Board,
  type RevertOutcome,
} from '@/domain/board';
import { addDays, demoNow, fmtShort, fmtTime, MEETING_SNAPSHOT_AT, nextBusinessDay, TODAY } from '@/domain/dates';
import { findOpening, firstLast, labelFor, member } from '@/domain/names';
import { stageBase } from '@/domain/matching';

// One store for the whole demo. Actions clone the state, change the clone and log to the
// patient's Activity History, so both halves of the app (Patients, Patient Slot Review) stay
// in step. State persists in this browser; Reset demo restores the starting point.

const STORAGE_KEY = `psr-demo-state-v${STATE_VERSION}`;

export const NOT_SEEKING_LABEL: Record<NotSeekingReason, string> = {
  second_opinion: 'Came for second opinion',
  break: 'Break from cancer treatment',
  healthy: 'Healthy',
  standard_of_care: 'On standard of care treatment',
  comfort_care: 'Hospice or comfort care',
  removed_at_meeting: 'Removed at the meeting',
};

/** Physician-role members: the people who can be a patient's main physician (SR12). */
export const isPhysician = (m: TeamMember) => m.role === 'PI' || m.role === 'Physician';
/** Organization admins and owners (nobody in the demo team). */
export const isOrgAdmin = (m: TeamMember) => !!m.orgRole;
/** Who may set or change a patient's main physician: physician-role users, admins and org owners (SR12). */
export const canSetMainPhysician = (m: TeamMember) => isPhysician(m) || isOrgAdmin(m);

/**
 * SR14: a patient removed at the meeting goes back to seeking only through their main physician.
 * If the data ever has one with no main physician, admins and org owners can.
 */
export function canReactivateRemoved(p: Patient, me: TeamMember): boolean {
  if (p.notSeekingReason !== 'removed_at_meeting') return true;
  return p.mainPhysicianId ? p.mainPhysicianId === me.id : isOrgAdmin(me);
}

export const STATUS_LABEL: Record<PatientStatus, string> = {
  undeclared: 'Undeclared',
  seeking: 'Seeking',
  watchlist: 'Watchlist',
  not_seeking: 'Not seeking',
};

export const MAX_QUEUE = 3;

const rid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

function initState(): DemoState {
  const base = freshState();
  try {
    // an explicit host theme (data-theme on <html>) wins over the OS setting
    const host = document.documentElement.dataset.theme;
    if (host === 'dark' || (host !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)) base.settings.themeMode = 'dark';
  } catch {
    // keep light
  }
  // The Thursday meeting opened on the 8:14 AM snapshot: frozen until Finish Meeting → Confirm
  // Matches (SR13), with its list and walk order (SR16, SR44).
  const snapshot = takeSnapshot(base, MEETING_SNAPSHOT_AT, 'u-patel');
  return {
    ...base,
    snapshot,
    meeting: { status: 'open', snapshotAt: snapshot.at, agenda: freezeAgenda(base, snapshot), removals: [] },
    meetingLog: [snapshotEntry(snapshot.at, 'u-patel', snapshot.proposals.length)],
  };
}

function snapshotEntry(at: string, by: UserId, proposals: number): MeetingLogEntry {
  return {
    id: rid('ml'),
    at,
    by,
    kind: 'snapshot',
    text: `Snapshot run: ${proposals} recommendation${proposals === 1 ? '' : 's'}, frozen for the meeting`,
  };
}

/** A decision made while the meeting is open waits for Finish Meeting → Confirm Matches. */
export function isPendingDecision(s: Pick<DemoState, 'meeting'>, pr: Pairing): boolean {
  return s.meeting.status === 'open' && pr.decidedAt >= s.meeting.snapshotAt;
}

function loadState(): DemoState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed?.version === STATE_VERSION && Array.isArray(parsed.meeting?.agenda) && Array.isArray(parsed.meeting?.removals) && parsed.snapshot?.nextInLine) return parsed;
    }
  } catch {
    // private window or blocked storage: start fresh
  }
  const fresh = initState();
  // A new demo version starts from the new seed, but answers to the questions carry over.
  try {
    for (let v = STATE_VERSION - 1; v >= 1; v--) {
      const old = window.localStorage.getItem(`psr-demo-state-v${v}`);
      const feedback = old ? (JSON.parse(old) as Partial<DemoState>).feedback : undefined;
      if (feedback && Object.keys(feedback).length) {
        fresh.feedback = feedback;
        break;
      }
    }
  } catch {
    // nothing to carry over
  }
  return fresh;
}

function log(s: DemoState, patientId: string, at: string, verb: string, text: string, by?: UserId) {
  s.activity.unshift({ id: rid('a'), patientId, at, by, verb, text });
}

/** The Meeting log (SR15): decisions and snapshot events, newest first. */
function meetingLog(s: DemoState, entry: Omit<MeetingLogEntry, 'id'>) {
  s.meetingLog.unshift({ id: rid('ml'), ...entry });
}

const patientName = (s: DemoState, id: string) => {
  const p = s.patients.find((x) => x.id === id);
  return p ? firstLast(p) : id;
};

/**
 * The follow-up steps a provisional match gets by default (SR40, Dec 18 answers): pre-screen labs
 * by the research nurse the next business day, then the PI reviews the results, then the consent
 * visit with the CRC within 1 week (in person, not a call). Consent comes before screening, not
 * before pre-screening. Provisionally Match is one click; Hand off reassigns a step once the
 * matches are confirmed.
 */
export function defaultPlan(): CommitPlan {
  return { labsBy: 'u-luis', labsDue: nextBusinessDay(TODAY), consentBy: 'u-maya', consentDue: addDays(TODAY, CONSENT_WITHIN_DAYS) };
}

/** The consent visit is due within 1 week of the match; the slot is held 14 days for it (Dec 18 answers, SR3). */
export const CONSENT_WITHIN_DAYS = 7;
export const HOLD_DAYS = 14;

/** Only the holder of the Run Patient Slot Review permission runs the meeting (Dec 18 answer, SR46). */
const runsReview = (me: UserId) => !!member(me).runsReview;

/**
 * A provisional match: holds the slot until Finish, then 14 days for consent, with each next
 * step's person and date. The chain is fixed (SR3): labs, pre-screening, the PI's review of the
 * results, the consent visit, then screening.
 */
function newPairing(
  at: string,
  me: UserId,
  patientId: string,
  openingId: string,
  plan: CommitPlan,
  pi: UserId,
  placedByHand?: Pairing['placedByHand'],
): Pairing {
  const consentWho = member(plan.consentBy).short;
  const labsWho = member(plan.labsBy).short;
  const how = placedByHand
    ? `Provisionally matched by hand at the meeting, overriding the snapshot's plan · ${placeReasonLabel(placedByHand.reason)}${placedByHand.note ? `: ${placedByHand.note}` : ''}.`
    : 'Provisionally matched at the meeting.';
  const holdUntil = addDays(TODAY, HOLD_DAYS);
  const steps: Step[] = [
    { id: rid('st'), kind: 'accepted', label: placedByHand ? 'Matched by hand at the meeting' : 'Provisionally matched at the meeting', assignee: me, due: TODAY, doneAt: at, doneBy: me },
    { id: rid('st'), kind: 'prescreen_labs', label: 'Book pre-screen labs', assignee: plan.labsBy, due: plan.labsDue },
    { id: rid('st'), kind: 'prescreening_opens', label: "Pre-screening opens on the patient's Enrollment tab", dueText: 'automatic', auto: true },
    { id: rid('st'), kind: 'review_results', label: 'Review pre-screen results', assignee: pi, dueText: 'after pre-screening opens' },
    { id: rid('st'), kind: 'consent_visit', label: 'Consent visit', assignee: plan.consentBy, due: plan.consentDue },
  ];
  return {
    id: rid('pair'),
    patientId,
    openingId,
    status: 'accepted',
    decidedAt: at,
    decidedBy: me,
    holdUntil,
    placedByHand,
    steps,
    trail: [
      {
        at,
        by: me,
        text: `${how} Pre-screen labs to ${labsWho}, due ${fmtShort(plan.labsDue)}; consent visit with ${consentWho} by ${fmtShort(plan.consentDue)}, before screening. Slot held for consent until ${fmtShort(holdUntil)}.`,
      },
    ],
  };
}

const piOf = (s: DemoState, openingId: string): UserId => findOpening(s.trials, openingId)?.trial.pi ?? 'u-patel';

/** Logs a new provisional match to the patient's Activity History and the Meeting log. */
function logMatch(s: DemoState, at: string, me: UserId, pr: Pairing, plan: CommitPlan, swappedWith?: string) {
  const where = labelFor(s.trials, pr.openingId);
  const hand = pr.placedByHand;
  const why = hand ? `${placeReasonLabel(hand.reason)}${hand.note ? `: ${hand.note}` : ''}` : '';
  log(
    s,
    pr.patientId,
    at,
    hand ? 'MATCHED BY HAND' : 'PROVISIONALLY MATCHED',
    `${where} at the Thursday meeting${hand ? ` · ${why}` : ''} · consent visit: ${member(plan.consentBy).short}, by ${fmtShort(plan.consentDue)}`,
    me,
  );
  meetingLog(s, {
    at,
    by: me,
    kind: hand ? 'placed' : 'committed',
    patientId: pr.patientId,
    openingId: pr.openingId,
    pairingId: pr.id,
    text: swappedWith
      ? `Moved: ${patientName(s, pr.patientId)} → ${where}, swapped with ${patientName(s, swappedWith)}`
      : hand
        ? `Matched by hand: ${patientName(s, pr.patientId)} → ${where} · ${why}`
        : `Provisionally matched: ${patientName(s, pr.patientId)} → ${where}`,
  });
}

/** SR12: one main physician per patient. The meeting log records it only when the room did it at an open meeting. */
function applyMainPhysician(s: DemoState, at: string, me: UserId, patientId: string, physicianId: UserId | null, o: { meeting?: boolean; undo?: boolean } = {}) {
  const p = s.patients.find((x) => x.id === patientId);
  if (!p || p.mainPhysicianId === physicianId) return;
  // a removal pending at the meeting keeps its main physician: only they can set the patient back (SR14)
  if (!physicianId && s.meeting.status === 'open' && s.meeting.removals.some((r) => r.patientId === patientId)) return;
  const prev = p.mainPhysicianId;
  const from = prev ? member(prev).short : 'nobody';
  const to = physicianId ? member(physicianId).short : 'nobody';
  p.mainPhysicianId = physicianId;
  log(s, p.id, at, o.undo ? 'UNDONE' : 'MAIN PHYSICIAN', o.undo ? `Main physician back to ${to} (was ${from})` : `${from} → ${to}`, me);
  if (o.meeting && s.meeting.status === 'open') {
    meetingLog(s, {
      at,
      by: me,
      kind: o.undo ? 'undone' : 'physician',
      patientId,
      physicianFrom: prev,
      physicianTo: physicianId,
      text: o.undo
        ? `Undone: main physician for ${patientName(s, patientId)} back to ${to}`
        : `Main physician: ${patientName(s, patientId)} → ${to} (was ${from})`,
    });
  }
}

function applyStatus(s: DemoState, at: string, me: UserId, patientId: string, status: PatientStatus, reason?: NotSeekingReason) {
  const p = s.patients.find((x) => x.id === patientId)!;
  const name = (oid: string) => labelFor(s.trials, oid);
  const from = STATUS_LABEL[p.status];
  p.status = status;
  p.statusSince = TODAY;
  p.notSeekingReason = status === 'not_seeking' ? reason : undefined;
  if (status === 'not_seeking') {
    p.queue.forEach((e) => log(s, p.id, at, 'REMOVED FROM QUEUE', name(e.openingId), me));
    p.queue = [];
    p.watches.forEach((w) => log(s, p.id, at, 'WATCH STOPPED', `${s.trials.find((t) => t.id === w.trialId)?.short}: not seeking`, me));
    p.watches = [];
    p.addedToReviewBy = undefined;
    const released = s.pairings.filter((pr) => pr.patientId === p.id && pr.status !== 'dismissed');
    released.forEach((pr) => log(s, p.id, at, 'SLOT RELEASED', name(pr.openingId), me));
    s.pairings = s.pairings.filter((pr) => !(pr.patientId === p.id && pr.status !== 'dismissed'));
  }
  const why = status === 'not_seeking' && reason ? ` · ${NOT_SEEKING_LABEL[reason]}` : '';
  log(s, p.id, at, 'STATUS CHANGED', `${from} → ${STATUS_LABEL[status]}${why}`, me);
}

export interface QueueResult {
  ok: boolean;
  message: string;
}

export interface CommitPlan {
  labsBy: UserId;
  labsDue: string;
  consentBy: UserId;
  consentDue: string;
}

export interface FinishSummary {
  committed: Pairing[];
  placed: Pairing[];
  dismissed: Pairing[];
  /** patients removed from the review: Not seeking, removed at the meeting */
  removed: string[];
}

export interface Actions {
  setSettings(patch: Partial<Settings>): void;
  resetDemo(): void;
  setFeedback(questionId: string, answer: FeedbackAnswer): void;

  toggleFollow(patientId: string): void;
  setStatus(patientId: string, status: PatientStatus, reason?: NotSeekingReason): void;
  queue(patientId: string, openingId: string): QueueResult;
  unqueue(patientId: string, openingId: string): void;
  addWatch(patientId: string, watch: Omit<Watch, 'id' | 'since' | 'nextReview'>): void;
  keepWatch(patientId: string, watchId: string, note: string | undefined, lookAgainInDays: number): void;
  stopWatch(patientId: string, watchId: string): void;
  saveStaging(patientId: string, diagnosisId: string, staging: Omit<Staging, 'id'>, mode: 'new' | 'restaging' | 'fix'): void;
  recheckMatches(patientId: string): void;
  setPrimaryDiagnosis(patientId: string, diagnosisId: string): void;
  addLab(patientId: string, lab: Omit<Lab, 'id'>): void;
  updateDemographics(patientId: string, d: { mrn: string; dob: string; phone?: string; email?: string }): void;
  addToReview(patientId: string): void;
  /**
   * SR14: a pending decision. The patient stays on the agenda ("Removing at Finish") with their
   * slots freed for the meeting; Finish meeting marks them Not seeking, "Removed at the meeting".
   * A patient with no main physician needs one first: pass it and it is assigned before the removal.
   */
  removeFromReview(patientId: string, physicianId?: UserId): void;
  /** Undo a pending removal while the meeting is open. */
  undoRemoval(patientId: string): void;
  /** SR12: one main physician per patient. `meeting`: set at the meeting (logged there, with Undo); `undo`: puts the previous one back. */
  setMainPhysician(patientId: string, physicianId: UserId | null, opts?: { meeting?: boolean; undo?: boolean }): void;

  /** Provisionally Match (SR40): one click, the plan's own match; holds the slot with the default steps. */
  commit(patientId: string, openingId: string): void;
  /**
   * Match by hand: an override of the snapshot's plan, with a reason. A patient holding the slot
   * moves to the slot this one leaves when they fit it (SR39).
   */
  place(patientId: string, openingId: string, reason: PlaceReason, note?: string): void;
  /** Decline Recommendation, with a reason (the old Dismiss). */
  dismiss(patientId: string, openingId: string, reason: DismissReason, note?: string): void;
  /** Remove Match (or undo a decline) while the meeting is open: puts back whatever the decision moved. */
  undoPairing(pairingId: string): void;
  /** After Confirm Matches: release the slot, back to the optimizer or declined with a reason. */
  revertPairing(pairingId: string, outcome: RevertOutcome, reason?: DismissReason, note?: string): void;
  /** Undo for a revert: puts the pairing back as it was. */
  restorePairing(pairing: Pairing): void;
  completeStep(pairingId: string, stepId: string): void;
  /** Marks the latest step done back to not done, and undoes what completing it changed. */
  undoStep(pairingId: string, stepId: string): void;
  handOff(pairingId: string, stepId: string, to: UserId, note?: string, due?: string): void;
  addPairingNote(pairingId: string, text: string): void;
  /** The date the sponsor releases an unfilled slot to another site; the clinical team sets it for now (Dec 18 answer, SR42). null removes it. */
  setExpiry(openingId: string, date: string | null): void;
  /** SR13: runs the optimizer and freezes its plan for a new meeting. Refused while a meeting is open. */
  runSnapshot(): { ok: boolean; at: string; proposals: number };
  /** SR13: Finish Meeting → Confirm Matches; the site may run the next snapshot (SR24: the same button). */
  finishMeeting(): FinishSummary;
}

interface Store {
  state: DemoState;
  board: Board;
  actions: Actions;
  /** demo clock, 'YYYY-MM-DDTHH:mm' */
  now(): string;
  me: TeamMember;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(loadState);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // storage unavailable: the demo still works for this visit
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [state]);

  const board = useMemo(() => computeBoard(state), [state]);

  const now = useCallback(() => demoNow(stateRef.current.clockStartedAt), []);

  /** Clone, mutate, commit. */
  const mutate = useCallback((fn: (draft: DemoState, at: string, me: UserId) => void) => {
    setState((prev) => {
      const draft: DemoState = structuredClone(prev);
      fn(draft, demoNow(prev.clockStartedAt), prev.settings.viewingAs);
      return draft;
    });
  }, []);

  const actions = useMemo<Actions>(() => {
    const patientIn = (s: DemoState, id: string) => s.patients.find((p) => p.id === id)!;
    const pairingIn = (s: DemoState, id: string) => s.pairings.find((p) => p.id === id)!;
    const name = (s: DemoState, oid: string) => labelFor(s.trials, oid);

    return {
      setSettings: (patch) => mutate((s) => void Object.assign(s.settings, patch)),
      resetDemo: () => {
        const keep = stateRef.current.settings;
        const fresh = initState();
        fresh.settings = { ...fresh.settings, themeMode: keep.themeMode };
        fresh.feedback = stateRef.current.feedback; // answers survive a reset
        setState(fresh);
      },
      setFeedback: (id, answer) => mutate((s) => void (s.feedback[id] = { ...s.feedback[id], ...answer })),

      toggleFollow: (patientId) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          const on = p.followers.includes(me);
          p.followers = on ? p.followers.filter((u) => u !== me) : [...p.followers, me];
          log(s, p.id, at, on ? 'UNFOLLOWED' : 'FOLLOWED', on ? 'Stopped following' : 'Following: alerts for this patient', me);
        }),

      setStatus: (patientId, status, reason) => mutate((s, at, me) => applyStatus(s, at, me, patientId, status, reason)),

      queue: (patientId, openingId) => {
        const s0 = stateRef.current;
        const p0 = patientIn(s0, patientId);
        if (p0.queue.some((e) => e.openingId === openingId)) return { ok: false, message: 'Already queued for this opening.' };
        if (p0.queue.length >= MAX_QUEUE) return { ok: false, message: `The queue is full (${MAX_QUEUE} of ${MAX_QUEUE}). Remove one first.` };
        if (p0.status === 'not_seeking') return { ok: false, message: 'Not seeking: change the status before queueing.' };
        const label = name(s0, openingId);
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          if (p.status !== 'seeking') {
            log(s, p.id, at, 'STATUS CHANGED', `${STATUS_LABEL[p.status]} → Seeking (queued a match)`, me);
            p.status = 'seeking';
            p.statusSince = TODAY;
          }
          p.queue.push({ openingId, queuedOn: TODAY, queuedBy: me });
          const trialId = findOpening(s.trials, openingId)?.trial.id;
          const ended = p.watches.filter((w) => w.trialId === trialId && (!w.openingId || w.openingId === openingId));
          ended.forEach(() => log(s, p.id, at, 'WATCH ENDED', `${label}: queued instead`, me));
          p.watches = p.watches.filter((w) => !ended.includes(w));
          log(s, p.id, at, 'QUEUED', `${label} for Optimized Match`, me);
        });
        return { ok: true, message: `Queued for ${label}. Thursday's review picks it up.` };
      },

      unqueue: (patientId, openingId) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          p.queue = p.queue.filter((e) => e.openingId !== openingId);
          log(s, p.id, at, 'REMOVED FROM QUEUE', name(s, openingId), me);
        }),

      addWatch: (patientId, watch) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          const w: Watch = { ...watch, id: rid('w'), since: TODAY, nextReview: addDays(TODAY, watch.reviewEveryDays) };
          p.watches.push(w);
          const where = w.openingId ? name(s, w.openingId) : `${s.trials.find((t) => t.id === w.trialId)?.short} (any opening)`;
          const what = w.reason === 'slot' ? 'waiting for a slot' : w.reason === 'status_change' ? `waiting for ${w.waitFor}` : 'other';
          log(s, p.id, at, 'WATCH STARTED', `${where} · ${what} · first review ${fmtShort(w.nextReview)}`, me);
        }),

      keepWatch: (patientId, watchId, note, days) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          const w = p.watches.find((x) => x.id === watchId);
          if (!w) return;
          w.nextReview = addDays(TODAY, days);
          if (note?.trim()) w.note = note.trim();
          w.statusChanged = undefined;
          log(s, p.id, at, 'KEPT', `Watch kept · next review ${fmtShort(w.nextReview)}${note?.trim() ? ` · "${note.trim()}"` : ''}`, me);
        }),

      stopWatch: (patientId, watchId) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          const w = p.watches.find((x) => x.id === watchId);
          p.watches = p.watches.filter((x) => x.id !== watchId);
          if (w) log(s, p.id, at, 'WATCH STOPPED', s.trials.find((t) => t.id === w.trialId)?.short ?? '', me);
        }),

      saveStaging: (patientId, diagnosisId, staging, mode) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          const dx = p.diagnoses.find((d) => d.id === diagnosisId);
          if (!dx) return;
          const old = p.clinical.stage;
          if (mode === 'fix' && dx.stagings.length) {
            const last = dx.stagings[dx.stagings.length - 1];
            Object.assign(last, staging);
          } else {
            dx.stagings.push({ ...staging, id: rid('s') });
          }
          const isPrimary = dx.primary || p.diagnoses.length === 1;
          if (isPrimary && old !== staging.group) {
            p.clinical.stage = staging.group;
            if (!p.matchBasis || !('stage' in p.matchBasis)) p.matchBasis = { ...(p.matchBasis ?? {}), stage: old };
            p.recordChangedOn = TODAY;
            p.recordChange = 'Staging changed';
            for (const w of p.watches) {
              if (w.reason === 'status_change' && w.waitFor === `Stage ${stageBase(staging.group)}`) {
                w.statusChanged = { from: old ? `Stage ${old}` : 'not staged', to: `Stage ${staging.group}`, on: TODAY };
                w.nextReview = TODAY;
                log(s, p.id, at, 'STATUS CHANGED', `${w.statusChanged.from} → ${w.statusChanged.to} · the ${s.trials.find((t) => t.id === w.trialId)?.short} watch was waiting for it`);
              }
            }
          }
          const verb = mode === 'fix' ? 'STAGING CORRECTED' : 'STAGED';
          log(s, p.id, at, verb, `Stage ${staging.group} (${staging.t} ${staging.n} ${staging.m}) dated ${fmtShort(staging.date)}`, me);
        }),

      recheckMatches: (patientId) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          p.matchBasis = undefined;
          p.matchesCheckedOn = TODAY;
          log(s, p.id, at, 'RE-CHECKED', 'Matches re-checked against the current record', me);
        }),

      setPrimaryDiagnosis: (patientId, diagnosisId) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          p.diagnoses.forEach((d) => (d.primary = d.id === diagnosisId));
          log(s, p.id, at, 'PRIMARY SET', p.diagnoses.find((d) => d.id === diagnosisId)?.label ?? '', me);
        }),

      addLab: (patientId, lab) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          p.labs.unshift({ ...lab, id: rid('lab') });
          log(s, p.id, at, 'LAB ADDED', `${lab.name} ${lab.value} ${lab.unit}`, me);
        }),

      updateDemographics: (patientId, d) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          Object.assign(p, d);
          log(s, p.id, at, 'DEMOGRAPHICS EDITED', 'MRN, date of birth or contact details', me);
        }),

      addToReview: (patientId) =>
        mutate((s, at, me) => {
          const p = patientIn(s, patientId);
          p.addedToReviewBy = me;
          log(s, p.id, at, 'ADDED TO REVIEW', "Thursday's Patient Slot Review", me);
          // SR16: someone added during the meeting goes at the end of the walk order
          if (s.meeting.status === 'open' && !s.meeting.agenda.some((e) => e.patientId === patientId)) s.meeting.agenda.push({ patientId });
        }),

      removeFromReview: (patientId, physicianId) =>
        mutate((s, at, me) => {
          if (s.meeting.status !== 'open' || !runsReview(me) || s.meeting.removals.some((r) => r.patientId === patientId)) return;
          const p = patientIn(s, patientId);
          // SR14: a removed patient needs a main physician, the one person who can set them back
          if (!p.mainPhysicianId && physicianId) applyMainPhysician(s, at, me, patientId, physicianId, { meeting: true });
          if (!p.mainPhysicianId) return;
          s.meeting.removals.push({ patientId, at, by: me });
          log(s, p.id, at, 'REMOVED FROM REVIEW', "Thursday's Patient Slot Review · applies when the meeting finishes", me);
          meetingLog(s, {
            at,
            by: me,
            kind: 'removed',
            patientId,
            text: `Leaving the review at Finish: ${patientName(s, patientId)} · Not seeking, removed at the meeting, when the meeting finishes`,
          });
        }),

      undoRemoval: (patientId) =>
        mutate((s, at, me) => {
          if (s.meeting.status !== 'open' || !runsReview(me) || !s.meeting.removals.some((r) => r.patientId === patientId)) return;
          s.meeting.removals = s.meeting.removals.filter((r) => r.patientId !== patientId);
          log(s, patientId, at, 'UNDONE', 'Remove from review undone', me);
          meetingLog(s, { at, by: me, kind: 'undone', patientId, text: `Undone: remove from review, ${patientName(s, patientId)} stays on the review` });
        }),

      setMainPhysician: (patientId, physicianId, opts) => mutate((s, at, me) => applyMainPhysician(s, at, me, patientId, physicianId, opts)),

      commit: (patientId, openingId) =>
        mutate((s, at, me) => {
          if (s.meeting.status !== 'open' || !runsReview(me)) return; // SR18: read-only after Finish, and for anyone who does not run the meeting
          const plan = defaultPlan();
          s.pairings = s.pairings.filter((pr) => !(pr.patientId === patientId && pr.openingId === openingId));
          const pr = newPairing(at, me, patientId, openingId, plan, piOf(s, openingId));
          s.pairings.push(pr);
          logMatch(s, at, me, pr, plan);
        }),

      place: (patientId, openingId, reason, note) =>
        mutate((s, at, me) => {
          if (s.meeting.status !== 'open' || !runsReview(me)) return;
          const p = patientIn(s, patientId);
          const plan = defaultPlan();
          const hand = { reason, note: note?.trim() || undefined };
          const made: Pairing[] = [];
          const r = applyMove(s, computeBoard(s), patientId, openingId, (pid, oid) => {
            const pr = newPairing(at, me, pid, oid, plan, piOf(s, oid), hand);
            made.push(pr);
            return pr;
          });
          if (!r) return;
          if (p.status !== 'seeking') {
            log(s, p.id, at, 'STATUS CHANGED', `${STATUS_LABEL[p.status]} → Seeking (matched to a slot)`, me);
            p.status = 'seeking';
            p.statusSince = TODAY;
          }
          s.pairings = r.pairings;
          const mine = made.find((x) => x.patientId === patientId)!;
          logMatch(s, at, me, mine, plan);
          // A patient moved out gets a recommendation for the slot this one left, never a provisional
          // match: a match needs the team's approval (Dec 18 answer, SR39).
          const d = r.displaced;
          if (d && !d.to) {
            log(s, d.patientId, at, d.hadPairing ? 'MATCH REMOVED' : 'RECOMMENDATION RELEASED', `${labelFor(s.trials, openingId)} went to ${patientName(s, patientId)} by hand`, me);
          } else if (d?.to) {
            log(
              s,
              d.patientId,
              at,
              'RECOMMENDATION MOVED',
              `${labelFor(s.trials, openingId)} → ${labelFor(s.trials, d.to)}, swapped with ${patientName(s, patientId)}${d.hadPairing ? ' · the provisional match came off; the team matches them again' : ''}`,
              me,
            );
          }
        }),

      dismiss: (patientId, openingId, reason, note) =>
        mutate((s, at, me) => {
          if (s.meeting.status !== 'open' || !runsReview(me)) return;
          s.pairings = s.pairings.filter((pr) => !(pr.patientId === patientId && pr.openingId === openingId));
          const text = `${dismissReasonLabel(reason)}${note?.trim() ? `: ${note.trim()}` : ''}`;
          const pairingId = rid('pair');
          s.pairings.push({
            id: pairingId,
            patientId,
            openingId,
            status: 'dismissed',
            decidedAt: at,
            decidedBy: me,
            dismissReason: reason,
            dismissNote: note?.trim() || undefined,
            steps: [],
            trail: [{ at, by: me, text: `Recommendation declined at the meeting · ${text}` }],
          });
          log(s, patientId, at, 'RECOMMENDATION DECLINED', `${name(s, openingId)} · ${text}`, me);
          meetingLog(s, { at, by: me, kind: 'dismissed', patientId, openingId, pairingId, text: `Declined: ${patientName(s, patientId)} → ${name(s, openingId)} · ${text}` });
        }),

      undoPairing: (pairingId) =>
        mutate((s, at, me) => {
          const pr = pairingIn(s, pairingId);
          if (!pr || (s.meeting.status === 'open' && !runsReview(me))) return;
          s.pairings = s.pairings.filter((x) => x.id !== pairingId && !(pr.swap?.created ?? []).includes(x.id));
          // a match by hand that moved others: put them back where they were (SR39)
          for (const old of pr.swap?.replaced ?? []) {
            if (s.pairings.some((x) => x.patientId === old.patientId && isHeld(x))) continue;
            s.pairings = s.pairings.filter((x) => !(x.patientId === old.patientId && x.openingId === old.openingId));
            s.pairings.push(old);
          }
          const what = pr.status === 'dismissed' ? 'Decline' : pr.placedByHand ? 'Match by hand' : 'Provisional match';
          const back = pr.swap?.replaced.length || pr.swap?.created.length || pr.swap?.moved.length ? ', everyone it moved is back' : '';
          log(s, pr.patientId, at, 'UNDONE', `${what} of ${name(s, pr.openingId)} undone${back}`, me);
          meetingLog(s, {
            at,
            by: me,
            kind: 'undone',
            patientId: pr.patientId,
            openingId: pr.openingId,
            text: `${pr.status === 'dismissed' ? 'Undone: decline' : 'Match removed'}, ${patientName(s, pr.patientId)} → ${name(s, pr.openingId)}${back}`,
          });
        }),

      revertPairing: (pairingId, outcome, reason, note) =>
        mutate((s, at, me) => {
          const pr = pairingIn(s, pairingId);
          if (!pr || pr.status === 'dismissed') return;
          const what = pr.status === 'pre_screening' ? 'Pre-screening' : pr.status === 'screening' ? 'Screening' : pr.placedByHand ? 'Match by hand' : 'Confirmed match';
          const why = [reason && dismissReasonLabel(reason), note?.trim()].filter(Boolean).join(': ');
          s.pairings = s.pairings.filter((x) => x.id !== pairingId);
          if (outcome === 'dismiss' && reason) {
            s.pairings.push({
              id: rid('pair'),
              patientId: pr.patientId,
              openingId: pr.openingId,
              status: 'dismissed',
              decidedAt: at,
              decidedBy: me,
              dismissReason: reason,
              dismissNote: note?.trim() || undefined,
              steps: [],
              trail: [...pr.trail, { at, by: me, text: `${what} reverted: slot released and declined · ${why}` }],
            });
          }
          const where = outcome === 'dismiss' ? 'slot released and declined' : 'slot released, still queued for Optimized Match';
          log(s, pr.patientId, at, 'REVERTED', `${what} of ${name(s, pr.openingId)} reverted · ${where}${why ? ` · ${why}` : ''}`, me);
          meetingLog(s, {
            at,
            by: me,
            kind: 'reverted',
            patientId: pr.patientId,
            openingId: pr.openingId,
            text: `Reverted: ${what.toLowerCase()}, ${patientName(s, pr.patientId)} → ${name(s, pr.openingId)} · ${where}${why ? ` · ${why}` : ''}`,
          });
        }),

      restorePairing: (pairing) =>
        mutate((s, at, me) => {
          s.pairings = s.pairings.filter((x) => !(x.patientId === pairing.patientId && x.openingId === pairing.openingId));
          s.pairings.push(structuredClone(pairing));
          log(s, pairing.patientId, at, 'UNDONE', `Revert of ${name(s, pairing.openingId)} undone`, me);
          meetingLog(s, { at, by: me, kind: 'undone', patientId: pairing.patientId, openingId: pairing.openingId, text: `Undone: revert, ${patientName(s, pairing.patientId)} → ${name(s, pairing.openingId)}` });
        }),

      completeStep: (pairingId, stepId) =>
        mutate((s, at, me) => {
          const pr = pairingIn(s, pairingId);
          const step = pr?.steps.find((x) => x.id === stepId);
          if (!pr || !step || step.doneAt || !isHeld(pr)) return;
          const undo: NonNullable<Step['undo']> = { holdUntil: pr.holdUntil, status: pr.status as HeldStatus };
          step.doneAt = at;
          step.doneBy = me;
          pr.trail.push({ at, by: me, text: `${step.label}: done` });
          log(s, pr.patientId, at, 'STEP DONE', `${step.label} · ${name(s, pr.openingId)}`, me);
          if (step.kind === 'prescreen_labs') {
            const auto = pr.steps.find((x) => x.kind === 'prescreening_opens');
            if (auto) auto.doneAt = at;
            pr.status = 'pre_screening';
            const review = pr.steps.find((x) => x.kind === 'review_results');
            pr.trail.push({ at, text: `Pre-screening opened (no consent needed yet).${review?.assignee ? ` Results review: ${member(review.assignee).short}.` : ''}` });
            log(s, pr.patientId, at, 'PRE-SCREENING', `Pre-screening opened for ${name(s, pr.openingId)}`);
          }
          if (step.kind === 'consent_visit') {
            // consent signed: the patient accepted, the hold ends, screening starts (SR35)
            pr.holdUntil = undefined;
            pr.status = 'screening';
            pr.trail.push({ at, text: 'Consent signed: patient accepted, screening starts.' });
            log(s, pr.patientId, at, 'PATIENT ACCEPTED', `Consent signed for ${name(s, pr.openingId)} · screening starts`);
          }
          const next = pr.steps.find((x) => !x.doneAt && !x.auto);
          if (next && !next.due) {
            undo.next = { stepId: next.id, due: next.due, dueText: next.dueText, set: nextBusinessDay(TODAY, next.kind === 'review_results' ? 4 : 2) };
            next.due = undo.next.set;
            next.dueText = undefined;
          }
          step.undo = undo;
        }),

      undoStep: (pairingId, stepId) =>
        mutate((s, at, me) => {
          const pr = pairingIn(s, pairingId);
          const step = pr?.steps.find((x) => x.id === stepId);
          // only the latest step done: the ones after it depend on it
          if (!pr || !step?.doneAt || lastUndoableStep(pr)?.id !== stepId) return;
          const u = step.undo ?? {};
          step.doneAt = undefined;
          step.doneBy = undefined;
          step.undo = undefined;
          if (step.kind === 'prescreen_labs') {
            const auto = pr.steps.find((x) => x.kind === 'prescreening_opens');
            if (auto) auto.doneAt = undefined;
          }
          if (step.kind === 'consent_visit') pr.holdUntil = u.holdUntil;
          if (u.status) pr.status = u.status;
          // the due date set for the next step comes off, unless someone has changed it since (a hand-off)
          const next = u.next && pr.steps.find((x) => x.id === u.next!.stepId);
          if (next && u.next && next.due === u.next.set && !next.doneAt) {
            next.due = u.next.due;
            next.dueText = u.next.dueText;
          }
          pr.trail.push({ at, by: me, text: `${step.label}: marked not done` });
          log(s, pr.patientId, at, 'STEP UNDONE', `${step.label} · ${name(s, pr.openingId)}`, me);
        }),

      handOff: (pairingId, stepId, to, note, due) =>
        mutate((s, at, me) => {
          const pr = pairingIn(s, pairingId);
          const step = pr?.steps.find((x) => x.id === stepId);
          if (!pr || !step) return;
          const from = step.assignee ? member(step.assignee).short : 'nobody';
          step.assignee = to;
          if (due) {
            step.due = due;
            step.dueText = undefined;
          }
          const text = `${step.label} handed from ${from} to ${member(to).short}${due ? `, due ${fmtShort(due)}` : ''}${note?.trim() ? `: ${note.trim()}` : ''}`;
          pr.trail.push({ at, by: me, text });
          log(s, pr.patientId, at, 'HANDED OFF', text, me);
        }),

      addPairingNote: (pairingId, text) =>
        mutate((s, at, me) => {
          const pr = pairingIn(s, pairingId);
          if (!pr || !text.trim()) return;
          pr.trail.push({ at, by: me, text: text.trim() });
          log(s, pr.patientId, at, 'STEP NOTE', text.trim(), me);
        }),

      setExpiry: (openingId, date) =>
        mutate((s) => {
          const f = findOpening(s.trials, openingId);
          if (!f) return;
          if (date) f.opening.expiresOn = date;
          else delete f.opening.expiresOn;
        }),

      runSnapshot: () => {
        const s0 = stateRef.current;
        const at = demoNow(s0.clockStartedAt);
        // the lock: one snapshot per meeting, for the whole site; and only whoever runs the meeting
        if (s0.meeting.status === 'open' || !runsReview(s0.settings.viewingAs)) return { ok: false, at, proposals: s0.snapshot.proposals.length };
        const snap = takeSnapshot(s0, at, s0.settings.viewingAs);
        mutate((s, _at, me) => {
          s.snapshot = { ...snap, by: me };
          // SR16: the new meeting's list and walk order, frozen with its snapshot
          s.meeting = { status: 'open', snapshotAt: at, agenda: freezeAgenda(s, s.snapshot), removals: [] };
          s.meetingLog.unshift(snapshotEntry(at, me, snap.proposals.length));
        });
        return { ok: true, at, proposals: snap.proposals.length };
      },

      finishMeeting: () => {
        const s0 = stateRef.current;
        const removing = new Set(s0.meeting.removals.map((r) => r.patientId));
        // a removed patient's pairings are released at Finish, not committed
        const decided = s0.pairings.filter((pr) => isPendingDecision(s0, pr) && !removing.has(pr.patientId));
        const summary: FinishSummary = {
          committed: decided.filter((pr) => pr.status !== 'dismissed' && !pr.placedByHand),
          placed: decided.filter((pr) => pr.status !== 'dismissed' && !!pr.placedByHand),
          dismissed: decided.filter((pr) => pr.status === 'dismissed'),
          removed: [...removing],
        };
        if (s0.meeting.status !== 'open' || !runsReview(s0.settings.viewingAs)) return summary;
        mutate((s, at, me) => {
          // SR14: removals decided at the meeting apply now
          for (const r of s.meeting.removals) {
            const p = s.patients.find((x) => x.id === r.patientId);
            if (!p) continue;
            const queued = p.queue.length;
            const watches = p.watches.length;
            applyStatus(s, at, me, r.patientId, 'not_seeking', 'removed_at_meeting');
            const released = [queued && `${queued} queued trial${queued === 1 ? '' : 's'} released`, watches && `${watches} watch${watches === 1 ? '' : 'es'} ended`].filter(Boolean);
            log(s, r.patientId, at, 'REMOVED FROM REVIEW', `The meeting finished: Not seeking, removed at the meeting${released.length ? ` · ${released.join(', ')}` : ''}`, me);
          }
          for (const pr of s.pairings.filter((x) => isPendingDecision(s, x))) {
            if (pr.status === 'dismissed') {
              pr.trail.push({ at, by: me, text: `Meeting finished at ${fmtTime(at)}: decline confirmed.` });
              continue;
            }
            const owners = [...new Set(pr.steps.filter((st) => !st.doneAt && !st.auto && st.assignee).map((st) => member(st.assignee!).short))];
            pr.trail.push({ at, by: me, text: `Meeting finished at ${fmtTime(at)}: match confirmed.${owners.length ? ` Step owners notified: ${owners.join(', ')}.` : ''}` });
            log(s, pr.patientId, at, 'MATCH CONFIRMED', `${name(s, pr.openingId)} · the meeting finished${owners.length ? `, step owners notified (${owners.join(', ')})` : ''}`, me);
          }
          const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
          const undecided = computeBoard(s).proposals.length;
          s.meeting = { ...s.meeting, status: 'finished', finishedAt: at, finishedBy: me };
          const matches = summary.committed.length + summary.placed.length;
          meetingLog(s, {
            at,
            by: me,
            kind: 'finished',
            text: `Meeting finished: ${n(matches, 'match', 'matches')} confirmed${summary.placed.length ? ` (${summary.placed.length} by hand)` : ''}, ${n(summary.dismissed.length, 'recommendation')} declined${summary.removed.length ? `, ${n(summary.removed.length, 'patient')} removed from review` : ''}${undecided ? `, ${n(undecided, 'recommendation')} not matched, left for the next meeting` : ''}. Run snapshot starts the next one.`,
          });
        });
        return summary;
      },
    };
  }, [mutate]);

  const value = useMemo<Store>(
    () => ({ state, board, actions, now, me: member(state.settings.viewingAs) }),
    [state, board, actions, now],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}
