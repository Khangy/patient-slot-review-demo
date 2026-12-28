// Domain types for the demo. Names follow the app's vocabulary after the Nov 10 feedback
// round: "slot" (never seat), "Queued for Optimized Match", "Undeclared" for untriaged.

export type UserId = 'u-patel' | 'u-brennan' | 'u-maya' | 'u-luis';

export interface TeamMember {
  id: UserId;
  name: string; // "Dr. Anika Patel"
  short: string; // "Dr. Patel"
  initials: string;
  role: 'PI' | 'Physician' | 'CRC' | 'RN';
  roleLabel: string; // "Physician · PI"
  color: string; // avatar background
  /** Organization admin or owner: may set the main physician, and may set back a removed patient who has none (SR12, SR14). Nobody in the demo team has it. */
  orgRole?: 'admin' | 'owner';
  /**
   * The Run Patient Slot Review permission (Dec 18 answer, SR46): a designated person, the PI or
   * whoever chairs, runs the meeting. Only they may Run snapshot, match, decline, remove and
   * Finish Meeting; everyone else sees the board read-only.
   */
  runsReview?: boolean;
}

// ── Clinical facts the matcher reads ─────────────────────────────────────

export type CancerType = 'NSCLC' | 'Breast' | 'Colorectal' | 'Pancreatic' | 'Ovarian';

export interface Clinical {
  cancer: CancerType;
  histology?: 'adenocarcinoma' | 'squamous' | 'ductal' | 'serous';
  stage?: string; // AJCC stage group: 'IVA', 'IIIC', 'IIA'. Undefined = not staged yet
  kras?: 'G12C' | 'G12V' | 'G12D' | 'wild-type';
  /** mutant: a common sensitizing mutation (exon 19 deletion, L858R); exon20ins: an exon 20 insertion */
  egfr?: 'mutant' | 'exon20ins' | 'wild-type';
  alk?: 'rearranged' | 'negative';
  pdl1?: number; // TPS %
  hr?: 'positive' | 'negative';
  her2?: '0' | 'low' | 'positive';
  msi?: 'MSS' | 'MSI-H';
  ctdna?: 'detected' | 'not detected';
  resected?: boolean;
  /** Metastatic or unresectable disease, no systemic treatment for it yet */
  firstLine?: boolean;
  /** Progressed after platinum chemotherapy and a PD-(L)1 inhibitor */
  afterPlatinumIO?: boolean;
  /** Progressed after platinum chemotherapy (with or without a PD-(L)1 inhibitor) */
  afterPlatinum?: boolean;
  /** ECOG performance status, 0 to 4 */
  ecog?: number;
  /** the screening labs the trials read (blood counts, kidney and liver) */
  organFunction?: 'adequate' | 'impaired';
  /** Breast: progressed after endocrine therapy plus a CDK4/6 inhibitor */
  afterEndocrineCdk?: boolean;
  /** Prior topoisomerase-I ADC (trastuzumab deruxtecan, sacituzumab govitecan) */
  priorTopoAdc?: boolean;
  /** Colorectal: progressed after fluoropyrimidine, oxaliplatin and irinotecan */
  afterStandardCrc?: boolean;
}

export interface Staging {
  id: string;
  date: string; // ISO date
  t: string;
  n: string;
  m: string;
  group: string; // 'IVA'
  note?: string;
}

export interface Diagnosis {
  id: string;
  label: string; // "Non-small cell lung cancer, adenocarcinoma"
  short: string; // "NSCLC" — used in list columns
  icd10: string;
  onset: string;
  primary?: boolean;
  stagings: Staging[]; // newest last
}

export interface Biomarker {
  name: string; // "KRAS"
  result: string; // "G12C detected"
  /** actionable / positive result: shown as a filled chip */
  actionable?: boolean;
  date: string;
}

export interface PriorTherapy {
  regimen: string;
  setting: string; // "1st line metastatic"
  start: string;
  end?: string;
  outcome?: string; // "Progression"
}

export interface Lab {
  id: string;
  name: string;
  value: number;
  unit: string;
  date: string;
  low?: number;
  high?: number;
}

// ── Patient ──────────────────────────────────────────────────────────────

export type PatientStatus = 'undeclared' | 'seeking' | 'watchlist' | 'not_seeking';

export type NotSeekingReason =
  | 'second_opinion'
  | 'break'
  | 'healthy'
  | 'standard_of_care'
  | 'comfort_care' // board 11: new reason
  /** Remove from review at the meeting (SR14): only the main physician sets them back to seeking */
  | 'removed_at_meeting';

export interface QueueEntry {
  openingId: string;
  queuedOn: string; // ISO date; the demo optimizer ranks by time on the queue
  queuedBy: UserId;
}

export interface Watch {
  id: string;
  trialId: string;
  openingId?: string; // undefined = any opening of the trial
  reason: 'slot' | 'status_change' | 'other';
  waitFor?: string; // "Stage IV"
  since: string;
  reviewEveryDays: 30 | 60;
  nextReview: string;
  note?: string;
  /** set when the patient's record reached what the watch waits for */
  statusChanged?: { from: string; to: string; on: string };
}

export interface Patient {
  id: string;
  mrn: string;
  first: string;
  last: string;
  dob: string;
  sex: 'F' | 'M';
  phone?: string;
  email?: string;
  referredOn: string;
  status: PatientStatus;
  notSeekingReason?: NotSeekingReason;
  statusSince: string;
  clinical: Clinical;
  /** When set, matches were last computed on these older facts (board 13: stale matches). */
  matchBasis?: Partial<Clinical>;
  matchesCheckedOn: string;
  /** the date the record last changed in a way the matcher reads */
  recordChangedOn?: string;
  recordChange?: string; // "Staging changed"
  diagnoses: Diagnosis[];
  biomarkers: Biomarker[];
  priorTherapies: PriorTherapy[];
  labs: Lab[];
  /**
   * The one physician who owns this patient's care (SR12). Distinct from followers, which is
   * who gets alerts. Set by physician-role users, admins and org owners. null = nobody yet.
   */
  mainPhysicianId: UserId | null;
  followers: UserId[];
  /** Queued for Optimized Match (the app's Interest List, max 3). A set, as in the app: the order carries no preference. */
  queue: QueueEntry[];
  watches: Watch[];
  /** added to Thursday's review without anything queued */
  addedToReviewBy?: UserId;
  /** enrolled or screening on a trial outside this demo's four */
  elsewhere?: { trial: string; step: 'On study' | 'Screening'; upn?: string; since: string };
}

// ── Trials and openings ─────────────────────────────────────────────────

export interface ExternalHold {
  label: string; // "Enrolled Sep 2" | "Ibarra, R. in screening"
  kind: 'enrolled' | 'screening';
}

export interface Opening {
  id: string;
  trialId: string;
  path: string[]; // ['Part 2', 'Cohort A', 'Arm A2'] (empty for a whole-trial opening)
  population: string; // one line, clinician wording
  slotsTotal: number; // site allocation for this opening
  externalHolds: ExternalHold[]; // patients outside the demo who hold slots
  state: 'open' | 'on_hold';
  opensOn?: string; // on hold with a date; on hold with none reads "Paused by sponsor"
  /** the sponsor releases the slot to another site if it is not filled by this date (SR42) */
  expiresOn?: string;
  criteriaEntered: boolean; // full eligibility criteria entered (board 14)
}

export interface Trial {
  id: string;
  short: string; // "SOLVE-Lung 3"
  nct: string;
  title: string;
  phase: string; // "Phase 2"
  design: string; // "Single arm · open-label"
  randomized?: string; // "1:1" → one row in Trial Options (board 03)
  sponsor: string;
  summary: string;
  pi: UserId;
  openings: Opening[];
}

// ── Meeting board: pairings, steps, snapshot ────────────────────────────

export type StepKind =
  | 'accepted'
  | 'prescreen_labs'
  | 'prescreening_opens'
  | 'review_results'
  /** before screening, not before pre-screening (Dec 18 answer, SR3); within 1 week of the match */
  | 'consent_visit';

/**
 * A pairing that holds a slot: provisionally matched (then confirmed at Finish), then
 * pre-screening (no consent needed yet), then screening once the patient consents (Patient Accepted).
 */
export type HeldStatus = 'accepted' | 'pre_screening' | 'screening';

export interface Step {
  id: string;
  kind: StepKind;
  label: string; // "Consent visit"
  assignee?: UserId;
  due?: string; // ISO date
  dueText?: string; // "after pre-screening" | "automatic"
  doneAt?: string; // ISO datetime
  doneBy?: UserId;
  auto?: boolean;
  /** what marking it done changed, so Undo can put it back */
  undo?: {
    holdUntil?: string;
    status?: HeldStatus;
    /** the next step's due date, before and after it was set */
    next?: { stepId: string; due?: string; dueText?: string; set: string };
  };
}

export interface TrailEntry {
  at: string; // ISO datetime
  by?: UserId;
  text: string;
}

/** screen_fail: only from Revert; unlike a decline it keeps the patient's place in the pool (Dec 18, SR47) */
export type DismissReason = 'patient_declined' | 'screen_fail' | 'not_a_fit' | 'wrong_timing' | 'other';

/** Why a patient was matched by hand, an override of the snapshot's plan. */
export type PlaceReason = 'clinical_urgency' | 'patient_preference' | 'pi_decision' | 'other';

/**
 * A match by hand that moved other patients (SR39): what Remove Match puts back. Recorded on the
 * pairing of the patient the room moved.
 */
export interface PairingSwap {
  /** pairings it replaced: the patient's own earlier provisional match, and the displaced patient's */
  replaced: Pairing[];
  /** pairings it created: the displaced patient's provisional match in the slot this patient left */
  created: string[];
  /** recommendations it moved: the displaced patient is recommended for this slot instead */
  moved: { patientId: string; openingId: string }[];
}

export interface Pairing {
  id: string;
  patientId: string;
  openingId: string;
  /** 'accepted' reads "Provisionally matched" while the meeting is open, "Confirmed" after Finish; 'dismissed' is a declined recommendation */
  status: HeldStatus | 'dismissed';
  decidedAt: string;
  decidedBy: UserId;
  dismissReason?: DismissReason;
  dismissNote?: string;
  /** held for consent until this date: 14 days from the match, flagged at the meeting in its last week (Dec 18 answers) */
  holdUntil?: string;
  /** set when the team matched the patient by hand instead of taking a recommendation */
  placedByHand?: { reason: PlaceReason; note?: string };
  /** a match by hand that moved others: how to put them back */
  swap?: PairingSwap;
  steps: Step[];
  trail: TrailEntry[];
}

/**
 * Run snapshot: the optimizer's plan, frozen for the meeting (SR13). The board reads its
 * recommendations (proposals) and its alternates (next in line); decisions at the meeting only
 * take pairings out of it, or move them by hand (SR39).
 */
export interface Snapshot {
  at: string; // ISO datetime
  by: UserId;
  proposals: { patientId: string; openingId: string }[];
  /** per opening: the alternates, who takes a slot if a recommendation falls through, 1st alternate first (the app's backfill) */
  nextInLine: Record<string, string[]>;
}

/** One patient on the list as the snapshot froze it: the walk order (SR16, SR44). */
export interface AgendaEntry {
  patientId: string;
}

/** Remove from review, pending until Finish meeting (SR14). */
export interface PendingRemoval {
  patientId: string;
  at: string;
  by: UserId;
}

/** While a meeting is open the optimizer cannot run again for the site; Finish meeting commits and unlocks. */
export interface Meeting {
  status: 'open' | 'finished';
  snapshotAt: string;
  finishedAt?: string;
  finishedBy?: UserId;
  /** the list's membership and walk order, frozen when the meeting opened (SR16, SR44) */
  agenda: AgendaEntry[];
  /** removals decided at this meeting; applied (Not seeking) when it finishes */
  removals: PendingRemoval[];
}

export type MeetingLogKind = 'snapshot' | 'committed' | 'placed' | 'dismissed' | 'undone' | 'reverted' | 'removed' | 'physician' | 'finished';

/** One line of the Meeting log (SR15). */
export interface MeetingLogEntry {
  id: string;
  at: string; // ISO datetime
  by?: UserId;
  kind: MeetingLogKind;
  patientId?: string;
  openingId?: string;
  /** committed, placed or dismissed: the pairing, so the row can offer Undo */
  pairingId?: string;
  /** physician: the change, so the row can offer Undo */
  physicianFrom?: UserId | null;
  physicianTo?: UserId | null;
  text: string;
}

export interface ActivityEntry {
  id: string;
  patientId: string;
  at: string; // ISO datetime
  by?: UserId;
  verb: string; // "STATUS CHANGED" — rendered in caps, logs format
  text: string;
}

// ── Demo settings and feedback ──────────────────────────────────────────

export type BoardNames = 'full' | 'meeting' | 'masked';

export interface Settings {
  viewingAs: UserId;
  /** Profile › Privacy "Always show patient PII" (board 02: keep as is) */
  showPii: boolean;
  /** A9: names on the meeting board */
  boardNames: BoardNames;
  showDesignNotes: boolean;
  themeMode: 'light' | 'dark';
  /** ⋯ › Large text: Patient Slot Review at about 1.2x, for the projector (SR21, SR24) */
  largeText?: boolean;
}

export interface FeedbackAnswer {
  choice?: string;
  note?: string;
}

export interface DemoState {
  version: number;
  /** real time (ms) the demo clock started; demo time = DEMO_START + elapsed */
  clockStartedAt: number;
  patients: Patient[];
  trials: Trial[];
  pairings: Pairing[];
  snapshot: Snapshot;
  meeting: Meeting;
  meetingLog: MeetingLogEntry[];
  activity: ActivityEntry[];
  settings: Settings;
  feedback: Record<string, FeedbackAnswer>;
}
