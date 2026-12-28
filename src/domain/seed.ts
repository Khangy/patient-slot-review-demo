import type {
  ActivityEntry,
  Biomarker,
  Clinical,
  DemoState,
  Diagnosis,
  Lab,
  Opening,
  Pairing,
  Patient,
  PriorTherapy,
  QueueEntry,
  TeamMember,
  Trial,
  UserId,
  Watch,
} from './types';

// Test data only. Every patient, trial, sponsor and team member here is invented; the NCT
// numbers are placeholders (NCT99…). The demo day is Thursday Dec 10, 2026 (see dates.ts).

export const TEAM: TeamMember[] = [
  // Dr. Patel holds Run Patient Slot Review (Dec 18 answer, SR46): she runs Thursday's meeting.
  { id: 'u-patel', name: 'Dr. Anika Patel', short: 'Dr. Patel', initials: 'AP', role: 'PI', roleLabel: 'Physician · PI', color: '#B54708', runsReview: true },
  { id: 'u-brennan', name: 'Dr. Sean Brennan', short: 'Dr. Brennan', initials: 'SB', role: 'Physician', roleLabel: 'Physician', color: '#4338CA' },
  { id: 'u-maya', name: 'Maya Reyes', short: 'Maya R.', initials: 'MR', role: 'CRC', roleLabel: 'Research coordinator (CRC)', color: '#6D28D9' },
  { id: 'u-luis', name: 'Luis Tran', short: 'Luis T.', initials: 'LT', role: 'RN', roleLabel: 'Research nurse (RN)', color: '#0E7490' },
];

export const SITE_NAME = 'Demo Cancer Center';

// ── Trials ──────────────────────────────────────────────────────────────

// Four trials. Cohort 1 of Trials A, B and C is open with one slot left (the others are held by
// patients outside this meeting, and on Trial B by Helen Ward, matched at the Dec 3 meeting and
// pre-screening now); everything else is on hold. An opening on hold with no date is
// "Paused by sponsor". Trial C is the only one that needs KRAS G12C, and Trial D Cohort 2 the
// only one for an EGFR exon 20 insertion.
// Two open cohorts have a sponsor deadline (SR42): the sponsor releases the slot to another site
// if it is not filled by then. Trial C Cohort 1 by Mon Dec 14, Trial A Cohort 1 by Thu Dec 17
// (the boss's mockup said Fri Dec 18, 8 days, under "within 7 days": moved a day to keep the rule).

const cohort = (trialId: string, n: number, population: string, o: Partial<Opening> = {}): Opening => ({
  id: `${trialId.slice(2)}-${n}`,
  trialId,
  path: [`Cohort ${n}`],
  population,
  slotsTotal: 3,
  externalHolds: [],
  state: 'on_hold',
  criteriaEntered: true,
  ...o,
});

const TRIALS: Trial[] = [
  {
    id: 't-a',
    short: 'Trial A',
    nct: 'NCT99000001',
    title: 'Trial A: an investigational antibody-drug conjugate in advanced NSCLC',
    phase: 'Phase 1/2',
    design: 'Open-label · three cohorts',
    sponsor: 'Sponsor A',
    summary:
      'Cohort 1 enrolls any NSCLC after chemo-immunotherapy, Cohort 2 NSCLC with PD-L1 ≥50% after chemo-immunotherapy, Cohort 3 first-line NSCLC.',
    pi: 'u-patel',
    openings: [
      cohort('t-a', 1, 'NSCLC after platinum chemo and a PD-(L)1 inhibitor', {
        state: 'open',
        slotsTotal: 3,
        expiresOn: '2026-12-17',
        externalHolds: [
          { label: 'Enrolled Nov 5', kind: 'enrolled' },
          { label: 'In screening since Dec 1', kind: 'screening' },
        ],
      }),
      cohort('t-a', 2, 'NSCLC with PD-L1 ≥50% after platinum chemo and a PD-(L)1 inhibitor', { slotsTotal: 3 }),
      cohort('t-a', 3, 'NSCLC, first line'),
    ],
  },
  {
    id: 't-b',
    short: 'Trial B',
    nct: 'NCT99000002',
    title: 'Trial B: an investigational antibody with docetaxel in advanced NSCLC',
    phase: 'Phase 2',
    design: 'Open-label · three cohorts by histology and line',
    sponsor: 'Sponsor B',
    summary:
      'Cohort 1 enrolls non-squamous NSCLC without EGFR or ALK alterations after chemo-immunotherapy, Cohort 2 squamous NSCLC after chemo-immunotherapy, Cohort 3 first-line non-squamous NSCLC.',
    pi: 'u-brennan',
    openings: [
      // the other slot: Helen Ward's, matched Dec 3 (PAIRINGS)
      // criteria not entered yet: Trial Options says the checks are enough to queue (Dec 18 answer)
      cohort('t-b', 1, 'Non-squamous NSCLC after chemo-immunotherapy, no EGFR or ALK alteration', {
        state: 'open',
        slotsTotal: 2,
        criteriaEntered: false,
      }),
      cohort('t-b', 2, 'Squamous NSCLC after chemo-immunotherapy'),
      cohort('t-b', 3, 'Non-squamous NSCLC, first line, no EGFR or ALK alteration'),
    ],
  },
  {
    id: 't-c',
    short: 'Trial C',
    nct: 'NCT99000003',
    title: 'Trial C: an oral KRAS G12C inhibitor in advanced KRAS G12C solid tumors',
    phase: 'Phase 1',
    design: 'Open-label · three cohorts',
    sponsor: 'Sponsor C',
    summary:
      'Cohort 1 enrolls KRAS G12C NSCLC after chemo-immunotherapy, Cohort 2 first-line KRAS G12C NSCLC with pembrolizumab, Cohort 3 other KRAS G12C solid tumors (not NSCLC) after standard therapy.',
    pi: 'u-patel',
    openings: [
      cohort('t-c', 1, 'KRAS G12C NSCLC after platinum chemo and a PD-(L)1 inhibitor', {
        state: 'open',
        slotsTotal: 2,
        expiresOn: '2026-12-14',
        externalHolds: [{ label: 'Enrolled Nov 19', kind: 'enrolled' }],
      }),
      cohort('t-c', 2, 'KRAS G12C NSCLC, first line, with pembrolizumab (PD-L1 ≥1%)'),
      cohort('t-c', 3, 'KRAS G12C solid tumors other than NSCLC, after standard therapy'),
    ],
  },
  {
    id: 't-d',
    short: 'Trial D',
    nct: 'NCT99000004',
    title: 'Trial D: an investigational EGFR inhibitor in EGFR-mutant NSCLC',
    phase: 'Phase 2',
    design: 'Open-label · two cohorts by EGFR mutation',
    sponsor: 'Sponsor D',
    summary:
      'Cohort 1 enrolls first-line NSCLC with a common EGFR mutation (exon 19 deletion or L858R), Cohort 2 NSCLC with an EGFR exon 20 insertion after platinum chemo. Both are paused by the sponsor.',
    pi: 'u-brennan',
    openings: [
      cohort('t-d', 1, 'NSCLC with an exon 19 deletion or L858R, first line'),
      cohort('t-d', 2, 'NSCLC with an EGFR exon 20 insertion, after platinum chemo', { slotsTotal: 2 }),
    ],
  },
];

// ── Patient builders ────────────────────────────────────────────────────

type Sex = 'F' | 'M';

function labs(id: string, sex: Sex, date: string, over: Partial<Record<string, number>> = {}): Lab[] {
  const female = sex === 'F';
  const rows: Omit<Lab, 'id' | 'date'>[] = [
    { name: 'ANC', value: 3.6, unit: '10⁹/L', low: 1.5, high: 8.0 },
    { name: 'Hemoglobin', value: female ? 12.6 : 13.9, unit: 'g/dL', low: female ? 12.0 : 13.5, high: female ? 15.5 : 17.5 },
    { name: 'Platelets', value: 228, unit: '10⁹/L', low: 150, high: 400 },
    { name: 'Creatinine', value: female ? 0.8 : 1.0, unit: 'mg/dL', low: female ? 0.6 : 0.7, high: female ? 1.1 : 1.3 },
    { name: 'Total bilirubin', value: 0.6, unit: 'mg/dL', low: 0.1, high: 1.2 },
    { name: 'AST', value: 24, unit: 'U/L', low: 10, high: 40 },
    { name: 'ALT', value: 21, unit: 'U/L', low: 7, high: 56 },
  ];
  return rows.map((r, i) => ({ ...r, value: over[r.name] ?? r.value, id: `${id}-lab-${i}`, date }));
}

interface PatientInput {
  id: string;
  mrn: string;
  last: string;
  first: string;
  sex: Sex;
  dob: string;
  referredOn: string;
  status?: Patient['status'];
  statusSince?: string;
  notSeekingReason?: Patient['notSeekingReason'];
  clinical: Clinical;
  dx: Omit<Diagnosis, 'id'>[];
  biomarkers?: Biomarker[];
  prior?: PriorTherapy[];
  labs?: Lab[];
  mainPhysicianId: UserId | null;
  followers: UserId[];
  queue?: QueueEntry[];
  watches?: Watch[];
  addedToReviewBy?: UserId;
  matchBasis?: Partial<Clinical>;
  matchesCheckedOn?: string;
  recordChangedOn?: string;
  recordChange?: string;
  elsewhere?: Patient['elsewhere'];
  phone?: string;
}

function patient(i: PatientInput): Patient {
  return {
    id: i.id,
    mrn: i.mrn,
    first: i.first,
    last: i.last,
    dob: i.dob,
    sex: i.sex,
    phone: i.phone ?? '(555) 01' + i.mrn.slice(-2) + '-' + i.mrn.slice(-4),
    email: `${i.first.toLowerCase()}.${i.last.toLowerCase()}@example.com`,
    referredOn: i.referredOn,
    status: i.status ?? 'seeking',
    notSeekingReason: i.notSeekingReason,
    statusSince: i.statusSince ?? i.referredOn,
    clinical: i.clinical,
    matchBasis: i.matchBasis,
    matchesCheckedOn: i.matchesCheckedOn ?? '2026-12-09',
    recordChangedOn: i.recordChangedOn,
    recordChange: i.recordChange,
    diagnoses: i.dx.map((d, n) => ({ ...d, id: `${i.id}-dx-${n}` })),
    biomarkers: i.biomarkers ?? [],
    priorTherapies: i.prior ?? [],
    labs: i.labs ?? labs(i.id, i.sex, '2026-12-01'),
    mainPhysicianId: i.mainPhysicianId,
    followers: i.followers,
    queue: i.queue ?? [],
    watches: i.watches ?? [],
    addedToReviewBy: i.addedToReviewBy,
    elsewhere: i.elsewhere,
  };
}

const q = (openingId: string, queuedOn: string, queuedBy: UserId = 'u-patel'): QueueEntry => ({ openingId, queuedOn, queuedBy });

const LUNG_ADENO = 'Non-small cell lung cancer, adenocarcinoma';

const stg = (id: string, date: string, t: string, n: string, m: string, group: string, note?: string) => ({ id, date, t, n, m, group, note });

const chemoIO = (start: string, end: string, regimen = 'Carboplatin + pemetrexed + pembrolizumab'): PriorTherapy => ({
  regimen,
  setting: '1st line, metastatic',
  start,
  end,
  outcome: 'Progression',
});

const lungMarkers = (date: string, kras: string, pdl1: number, opts: { alk?: string; krasActionable?: boolean } = {}): Biomarker[] => [
  { name: 'KRAS', result: kras, actionable: opts.krasActionable, date },
  { name: 'EGFR', result: 'Not detected', date },
  { name: 'ALK', result: opts.alk ?? 'Not detected', date },
  { name: 'PD-L1 (22C3)', result: `TPS ${pdl1}%`, date },
];

// ── Patients ────────────────────────────────────────────────────────────

// Six NSCLC patients on Thursday's list: five who need a slot this week, and Helen Ward, matched
// to Trial B Cohort 1 at the Dec 3 meeting, pre-screening now and still waiting for consent: her
// 14-day hold ends Dec 17, so the board flags it in its last week (Dec 18 answers). Every slot this week needs platinum chemo and a
// PD-(L)1 inhibitor before; only Bell has KRAS G12C, so only he fits Trial C. The plan (the
// app's optimizer: seat the most patients, ties to whoever entered the pool first):
// - Bell → Trial C Cohort 1 (the only one who fits it), Nair → Trial A Cohort 1 (in the pool
//   longest), Hughes → Trial B Cohort 1 (next longest who still needs a slot). 3 of 3 slots used.
// - Chen and Ortiz are queued for Trials A and B too but entered the pool later: 1st and 2nd
//   alternate for both.
// - Moving Bell to Trial A or B leaves Trial C empty and Nair or Hughes unmatched.
// - Nair is queued for Trial A only and Hughes for Trial B only, though each fits the other's
//   slot: a swap keeps the plan at 3 of 6. (With Hughes queued for Trial A too, the app's
//   backfill re-solve moves her into Trial A when Nair's offer falls through, so Trial A would
//   list no alternate, and Ortiz never: Chen and Ortiz are 1st and 2nd alternate for both only
//   this way.)
// - Kim (EGFR exon 20 insertion, no immunotherapy) fits only Trial D Cohort 2, paused by the
//   sponsor, and watches it. He is not on the list: patients watching a trial are not part of the
//   meeting, their clinician keeps their status up to date (Dec 18 answer). Ortiz (PD-L1 70%) is
//   the only one who fits Trial A Cohort 2, also paused.
// Queue dates are the 2026 dates of the Nov 12 seed plus 28 days (same weekdays).

const fit = { ecog: 1, organFunction: 'adequate' as const };

const PATIENTS: Patient[] = [
  patient({
    id: 'p-nair', mrn: 'LP-0041', last: 'Nair', first: 'Priya', sex: 'F', dob: '1969-10-12', referredOn: '2026-10-27', statusSince: '2026-10-29',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVA', kras: 'wild-type', egfr: 'wild-type', alk: 'negative', pdl1: 30, afterPlatinumIO: true, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.31', onset: '2025-06-10', stagings: [stg('s1', '2025-06-24', 'cT3', 'cN1', 'cM1a', 'IVA')] }],
    biomarkers: lungMarkers('2025-07-01', 'Not detected', 30),
    prior: [chemoIO('2025-07-08', '2026-10-13')],
    mainPhysicianId: 'u-patel',
    followers: ['u-patel'],
    queue: [q('a-1', '2026-10-29')],
  }),
  patient({
    id: 'p-bell', mrn: 'LP-0042', last: 'Bell', first: 'Marcus', sex: 'M', dob: '1956-03-19', referredOn: '2026-11-09', statusSince: '2026-11-11',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVB', kras: 'G12C', egfr: 'wild-type', alk: 'negative', pdl1: 40, afterPlatinumIO: true, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.12', onset: '2025-09-22', stagings: [stg('s1', '2025-10-06', 'cT2b', 'cN2', 'cM1c', 'IVB')] }],
    biomarkers: lungMarkers('2025-10-14', 'G12C detected', 40, { krasActionable: true }),
    prior: [chemoIO('2025-10-20', '2026-10-22', 'Carboplatin + paclitaxel + pembrolizumab')],
    mainPhysicianId: 'u-patel',
    followers: ['u-patel'],
    queue: [q('a-1', '2026-11-11'), q('b-1', '2026-11-11'), q('c-1', '2026-11-11')],
  }),
  patient({
    id: 'p-hughes', mrn: 'LP-0043', last: 'Hughes', first: 'Eleanor', sex: 'F', dob: '1964-11-19', referredOn: '2026-11-17', statusSince: '2026-11-18',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVA', kras: 'wild-type', egfr: 'wild-type', alk: 'negative', pdl1: 5, afterPlatinumIO: true, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.11', onset: '2025-10-01', stagings: [stg('s1', '2025-10-15', 'cT2a', 'cN1', 'cM1a', 'IVA')] }],
    biomarkers: lungMarkers('2025-10-22', 'Not detected', 5),
    prior: [chemoIO('2025-10-29', '2026-11-07')],
    mainPhysicianId: 'u-brennan',
    followers: ['u-brennan'],
    queue: [q('b-1', '2026-11-18', 'u-brennan')],
  }),
  patient({
    id: 'p-chen', mrn: 'LP-0044', last: 'Chen', first: 'Lillian', sex: 'F', dob: '1961-04-07', referredOn: '2026-11-27', statusSince: '2026-11-30',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVA', kras: 'G12D', egfr: 'wild-type', alk: 'negative', pdl1: 20, afterPlatinumIO: true, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.32', onset: '2025-08-18', stagings: [stg('s1', '2025-09-02', 'cT3', 'cN2', 'cM1b', 'IVA')] }],
    biomarkers: lungMarkers('2025-09-10', 'G12D detected', 20),
    prior: [chemoIO('2025-09-16', '2026-11-18')],
    mainPhysicianId: 'u-brennan',
    followers: ['u-brennan'],
    queue: [q('a-1', '2026-11-30', 'u-brennan'), q('b-1', '2026-11-30', 'u-brennan')],
  }),
  patient({
    id: 'p-ortiz', mrn: 'LP-0045', last: 'Ortiz', first: 'Daniel', sex: 'M', dob: '1972-08-30', referredOn: '2026-12-07', statusSince: '2026-12-08',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVA', kras: 'wild-type', egfr: 'wild-type', alk: 'negative', pdl1: 70, afterPlatinumIO: true, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.12', onset: '2025-11-03', stagings: [stg('s1', '2025-11-17', 'cT2b', 'cN1', 'cM1a', 'IVA')] }],
    biomarkers: lungMarkers('2025-11-20', 'Not detected', 70),
    prior: [chemoIO('2025-12-01', '2026-11-24')],
    mainPhysicianId: null,
    followers: [],
    queue: [q('a-1', '2026-12-08', 'u-maya'), q('b-1', '2026-12-08', 'u-maya')],
  }),
  patient({
    id: 'p-kim', mrn: 'LP-0046', last: 'Kim', first: 'Robert', sex: 'M', dob: '1959-06-14', referredOn: '2026-11-23', statusSince: '2026-11-24',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVB', kras: 'wild-type', egfr: 'exon20ins', alk: 'negative', pdl1: 10, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.92', onset: '2026-03-10', stagings: [stg('s1', '2026-03-24', 'cT3', 'cN2', 'cM1c', 'IVB')] }],
    biomarkers: [
      { name: 'KRAS', result: 'Not detected', date: '2026-04-01' },
      { name: 'EGFR', result: 'Exon 20 insertion (A767_V769dup)', actionable: true, date: '2026-04-01' },
      { name: 'ALK', result: 'Not detected', date: '2026-04-01' },
      { name: 'PD-L1 (22C3)', result: 'TPS 10%', date: '2026-04-01' },
    ],
    prior: [{ regimen: 'Carboplatin + pemetrexed', setting: '1st line, metastatic', start: '2026-04-06', end: '2026-11-16', outcome: 'Progression' }],
    mainPhysicianId: 'u-patel',
    followers: ['u-patel'],
    watches: [{ id: 'w-kim-d2', trialId: 't-d', openingId: 'd-2', reason: 'slot', since: '2026-11-24', reviewEveryDays: 30, nextReview: '2026-12-24' }],
  }),
  patient({
    id: 'p-ward', mrn: 'LP-0047', last: 'Ward', first: 'Helen', sex: 'F', dob: '1958-02-11', referredOn: '2026-11-16', statusSince: '2026-11-19',
    clinical: { cancer: 'NSCLC', histology: 'adenocarcinoma', stage: 'IVB', kras: 'wild-type', egfr: 'wild-type', alk: 'negative', pdl1: 15, afterPlatinumIO: true, afterPlatinum: true, ...fit },
    dx: [{ label: LUNG_ADENO, short: 'NSCLC', icd10: 'C34.31', onset: '2025-06-02', stagings: [stg('s1', '2025-06-16', 'cT3', 'cN2', 'cM1c', 'IVB')] }],
    biomarkers: lungMarkers('2025-06-24', 'Not detected', 15),
    prior: [chemoIO('2025-07-01', '2026-11-10')],
    mainPhysicianId: 'u-brennan',
    followers: ['u-brennan'],
    queue: [q('b-1', '2026-11-20', 'u-brennan')],
  }),
];

// ── Pairings already in flight before this meeting ─────────────────────

// None: every open slot is still waiting on Thursday's meeting.
// Helen Ward, matched at the Dec 3 meeting: labs done, pre-screening open, results reviewed; the
// consent visit (within 1 week of the match) is due today and the slot is held until Dec 17.
const PAIRINGS: Pairing[] = [
  {
    id: 'pair-seed-ward',
    patientId: 'p-ward',
    openingId: 'b-1',
    status: 'pre_screening',
    decidedAt: '2026-12-03T08:52',
    decidedBy: 'u-patel',
    holdUntil: '2026-12-17',
    steps: [
      { id: 'st-ward-1', kind: 'accepted', label: 'Provisionally matched at the meeting', assignee: 'u-patel', due: '2026-12-03', doneAt: '2026-12-03T08:52', doneBy: 'u-patel' },
      { id: 'st-ward-2', kind: 'prescreen_labs', label: 'Book pre-screen labs', assignee: 'u-luis', due: '2026-12-04', doneAt: '2026-12-04T10:20', doneBy: 'u-luis' },
      { id: 'st-ward-3', kind: 'prescreening_opens', label: "Pre-screening opens on the patient's Enrollment tab", dueText: 'automatic', auto: true, doneAt: '2026-12-04T10:20' },
      { id: 'st-ward-4', kind: 'review_results', label: 'Review pre-screen results', assignee: 'u-brennan', due: '2026-12-10', doneAt: '2026-12-09T15:40', doneBy: 'u-brennan' },
      { id: 'st-ward-5', kind: 'consent_visit', label: 'Consent visit', assignee: 'u-maya', due: '2026-12-10' },
    ],
    trail: [
      {
        at: '2026-12-03T08:52',
        by: 'u-patel',
        text: 'Provisionally matched at the meeting. Pre-screen labs to Luis T., due Dec 4; consent visit with Maya R. by Dec 10, before screening. Slot held for consent until Dec 17.',
      },
      { at: '2026-12-03T09:31', by: 'u-patel', text: 'Meeting finished at 9:31 AM: match confirmed. Step owners notified: Luis T., Dr. Brennan, Maya R.' },
      { at: '2026-12-04T10:20', by: 'u-luis', text: 'Book pre-screen labs: done' },
      { at: '2026-12-04T10:20', text: 'Pre-screening opened (no consent needed yet). Results review: Dr. Brennan.' },
      { at: '2026-12-09T15:40', by: 'u-brennan', text: 'Review pre-screen results: done' },
    ],
  },
];

/** Activity History for the seeded pairing (the store writes these for a match made in the demo). */
const PAIRING_ACTIVITY: [string, string, string, string, UserId?][] = [
  ['p-ward', '2026-12-03T08:52', 'PROVISIONALLY MATCHED', 'Trial B · Cohort 1 at the Thursday meeting · consent visit: Maya R., by Dec 10', 'u-patel'],
  ['p-ward', '2026-12-03T09:31', 'MATCH CONFIRMED', 'Trial B · Cohort 1 · the meeting finished, step owners notified (Luis T., Dr. Brennan, Maya R.)', 'u-patel'],
  ['p-ward', '2026-12-04T10:20', 'STEP DONE', 'Book pre-screen labs · Trial B · Cohort 1', 'u-luis'],
  ['p-ward', '2026-12-04T10:20', 'PRE-SCREENING', 'Pre-screening opened for Trial B · Cohort 1'],
  ['p-ward', '2026-12-09T15:40', 'STEP DONE', 'Review pre-screen results · Trial B · Cohort 1', 'u-brennan'],
];

// ── Activity history (Patient › Activity History) ───────────────────────

let activityCounter = 0;
const act = (patientId: string, at: string, verb: string, text: string, by?: UserId): ActivityEntry => ({
  id: `a-seed-${++activityCounter}`,
  patientId,
  at,
  by,
  verb,
  text,
});

function seedActivity(patients: Patient[], trials: Trial[]): ActivityEntry[] {
  const openingName = (id: string) => {
    for (const t of trials) {
      const o = t.openings.find((x) => x.id === id);
      if (o) return [t.short, ...o.path].join(' · ');
    }
    return id;
  };
  const out: ActivityEntry[] = [];
  for (const p of patients) {
    out.push(act(p.id, `${p.referredOn}T09:00`, 'REFERRED', 'New referral added to the site', p.followers[0]));
    if (p.mainPhysicianId) out.push(act(p.id, `${p.referredOn}T09:05`, 'MAIN PHYSICIAN', `Set to ${TEAM.find((m) => m.id === p.mainPhysicianId)?.short}`, p.mainPhysicianId));
    if (p.status !== 'undeclared') {
      const label = p.status === 'seeking' ? 'Seeking' : p.status === 'watchlist' ? 'Watchlist' : 'Not seeking';
      const reason = p.notSeekingReason === 'comfort_care' ? ' · Hospice or comfort care' : '';
      out.push(act(p.id, `${p.statusSince}T10:00`, 'STATUS SET', `${label}${reason}`, p.followers[0]));
    }
    p.queue.forEach((e) => out.push(act(p.id, `${e.queuedOn}T10:30`, 'QUEUED', `${openingName(e.openingId)} for Optimized Match`, e.queuedBy)));
    if (p.addedToReviewBy) out.push(act(p.id, '2026-12-09T16:00', 'ADDED TO REVIEW', "Thursday's Patient Slot Review", p.addedToReviewBy));
    p.watches.forEach((w) => {
      const what = w.reason === 'slot' ? 'waiting for a slot' : `waiting for status change to ${w.waitFor}`;
      const where = w.openingId ? openingName(w.openingId) : `${trials.find((t) => t.id === w.trialId)?.short} (any opening)`;
      out.push(act(p.id, `${w.since}T11:00`, 'WATCH STARTED', `${where} · ${what}`, p.followers[0]));
    });
  }
  for (const [patientId, at, verb, text, by] of PAIRING_ACTIVITY) out.push(act(patientId, at, verb, text, by));
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

// v10 (Nov 24 second round): the meeting records its frozen agenda and pending removals.
// v11 (Dec 10, the boss's mockups): Trial D, Kim, expiry dates, the walk order without physician groups.
// v12 (Dec 18 answers): Kim off the list, Helen Ward matched Dec 3, the consent visit after pre-screening.
export const STATE_VERSION = 12;

/** A fresh demo state. The meeting snapshot and log are filled in by the store (they need the allocator). */
export function freshState(): Omit<DemoState, 'snapshot' | 'meeting' | 'meetingLog'> {
  const patients: Patient[] = JSON.parse(JSON.stringify(PATIENTS));
  const trials: Trial[] = JSON.parse(JSON.stringify(TRIALS));
  return {
    version: STATE_VERSION,
    clockStartedAt: Date.now(),
    patients,
    trials,
    pairings: JSON.parse(JSON.stringify(PAIRINGS)),
    activity: seedActivity(patients, trials),
    settings: { viewingAs: 'u-patel', showPii: true, boardNames: 'full', showDesignNotes: false, themeMode: 'light' },
    feedback: {},
  };
}
