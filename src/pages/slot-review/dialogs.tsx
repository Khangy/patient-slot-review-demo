import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import SearchIcon from '@mui/icons-material/Search';
import { useMemo, useState, type ReactNode } from 'react';
import type { DismissReason, Pairing, PlaceReason, Step, UserId } from '@/domain/types';
import { TEAM, SITE_NAME } from '@/domain/seed';
import { addDays, fmtShort, fmtTime, fmtWeekday, fmtWhen, nextBusinessDay, TODAY } from '@/domain/dates';
import { labelFor, member } from '@/domain/names';
import { dxStage, keyMarker } from '@/domain/summary';
import {
  alternativesFor,
  dismissReasonLabel,
  isHeld,
  PLACE_REASONS,
  placeReasonLabel,
  simulatePlace,
  simulateRevert,
  type PatientView,
  type RevertOutcome,
} from '@/domain/board';
import { canSetMainPhysician, isPendingDecision, isPhysician, useStore, type CommitPlan } from '@/state/store';
import { useToast } from '@/components/Toast';
import { PersonTag, ToneChip, Mono } from '@/components/ui';
import { PATIENT_STATUS } from '@/components/statusMeta';
import { currentStep, dueInfo, useBoardUi } from './boardUi';
import { buildAgenda } from './agenda';
import { Muted } from './parts';

function PersonSelect({ label, value, onChange }: { label: string; value: UserId; onChange: (u: UserId) => void }) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value as UserId)} sx={{ minWidth: 200 }}>
      {TEAM.map((m) => (
        <MenuItem key={m.id} value={m.id}>
          {m.short} · {m.role}
        </MenuItem>
      ))}
    </TextField>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <TextField
      type="date"
      size="small"
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: TODAY } }}
      sx={{ minWidth: 170 }}
    />
  );
}

/** A short list inside a dialog, with a heading and a count. */
function DialogList({ title, items, empty }: { title: string; items: ReactNode[]; empty?: string }) {
  if (!items.length && !empty) return null;
  return (
    <Box>
      <Typography sx={{ fontWeight: 700, fontSize: 14 }}>
        {title} ({items.length})
      </Typography>
      {items.length ? (
        <Box component="ul" sx={{ m: 0, mt: 0.25, pl: 2.5, fontSize: 14, lineHeight: 1.6 }}>
          {items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </Box>
      ) : (
        <Muted>{empty}</Muted>
      )}
    </Box>
  );
}

// ── Commit to offer (SR3) ───────────────────────────────────────────────

export function CommitDialog({
  target,
  onClose,
  onConfirm,
  title,
  intro,
  firstStep = 'Committed to offer at the meeting',
  confirmLabel = 'Commit to offer',
  canConfirm = true,
}: {
  target: { patientId: string; openingId: string };
  onClose: () => void;
  onConfirm: (plan: CommitPlan) => void;
  /** Place by hand reuses this dialog with its own title, intro and button */
  title?: string;
  intro?: ReactNode;
  firstStep?: string;
  confirmLabel?: string;
  canConfirm?: boolean;
}) {
  const { state, board, me, now } = useStore();
  const ui = useBoardUi();
  // A5: the patient's other slots and what choosing one would cost, priced once on open.
  const [alts] = useState(() => (!intro ? alternativesFor(state, board, target.patientId, me.id, now()).filter((a) => a.openingId !== target.openingId) : []));
  const [consentBy, setConsentBy] = useState<UserId>('u-maya');
  const [consentDue, setConsentDue] = useState(nextBusinessDay(TODAY));
  const [labsBy, setLabsBy] = useState<UserId>('u-luis');
  const opening = labelFor(state.trials, target.openingId, true);
  const proposed = board.patientById[target.patientId]?.decision?.kind === 'proposed';
  const meetingOpen = state.meeting.status === 'open';
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>{title ?? `Commit to offer: ${ui.nameOf(target.patientId)} → ${opening}`}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          {intro ?? (
            <Stack spacing={0.75}>
              <Muted>
                {proposed
                  ? 'The snapshot proposal: of every plan, the one that seats the most patients.'
                  : 'First in line from the snapshot for a slot the meeting freed.'}{' '}
                Commit to offer holds the slot; the physician presents the trial at the patient's next appointment. Each next step gets a person and a date.
              </Muted>
              {alts.map((a) => (
                <Muted key={a.openingId} size={13.5}>
                  Also possible: <b>{labelFor(state.trials, a.openingId)}</b>:{' '}
                  {a.strands.length
                    ? `placing ${ui.nameOf(target.patientId)} there instead leaves ${a.strands.map(ui.nameOf).join(' and ')} without a slot.`
                    : 'placing them there costs no one a slot.'}
                </Muted>
              ))}
            </Stack>
          )}
          <Stack spacing={1.5}>
            {/* not ticked yet: it is recorded when the room confirms */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <StepDot n="1" />
              <Typography sx={{ fontWeight: 600, flex: 1, minWidth: 180 }}>{firstStep}</Typography>
              <PersonTag userId={me.id} suffix={`· recorded when you confirm, ${fmtShort(TODAY)}`} />
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <StepDot n="2" current />
              <Typography sx={{ fontWeight: 600, flex: 1, minWidth: 180 }}>Consent call</Typography>
              <PersonSelect label="Assigned to" value={consentBy} onChange={setConsentBy} />
              <DateField label="Due" value={consentDue} onChange={setConsentDue} />
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <StepDot n="3" />
              <Typography sx={{ fontWeight: 600, flex: 1, minWidth: 180 }}>Book pre-screen labs</Typography>
              <PersonSelect label="Assigned to" value={labsBy} onChange={setLabsBy} />
              <Muted>after consent</Muted>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <StepDot n="4" />
              <Typography sx={{ flex: 1, minWidth: 180 }}>Pre-screening opens on the patient's Enrollment tab</Typography>
              <Muted>automatic</Muted>
            </Box>
          </Stack>
          <Muted size={13.5}>
            The slot is held 7 days for consent (until {fmtWeekday(addDays(TODAY, 7))}). Near future shows it as Held for consent: it may reopen if consent is not reached by
            then.
            {meetingOpen ? ' The decision is committed when the meeting finishes; until then Undo puts it back.' : ''}
          </Muted>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!consentDue || !canConfirm} onClick={() => onConfirm({ consentBy, consentDue, labsBy })}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function StepDot({ n, done, current }: { n: string; done?: boolean; current?: boolean }) {
  return (
    <Box
      aria-hidden="true"
      sx={(t) => ({
        width: 24,
        height: 24,
        flexShrink: 0,
        borderRadius: '50%',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 12,
        fontWeight: 700,
        border: '1.5px solid',
        borderColor: done ? t.palette.success.main : current ? t.palette.primary.main : t.palette.divider,
        bgcolor: done ? t.palette.success.main : current ? t.palette.primary.main : 'transparent',
        color: done || current ? t.palette.primary.contrastText : t.palette.text.secondary,
      })}
    >
      {n}
    </Box>
  );
}

// ── Place by hand (SR5) ─────────────────────────────────────────────────

const chipGroupSx = {
  flexWrap: 'wrap',
  gap: 1,
  '& .MuiToggleButton-root': { borderRadius: '999px !important', border: '1px solid', borderColor: 'divider', textTransform: 'none', px: 1.75, ml: '0 !important' },
} as const;

/** What placing this patient by hand does to everyone else's proposals, in patients' names. */
export function placeChangeLines(
  sim: { released?: string; changes: ReturnType<typeof simulatePlace>['changes'] },
  patientId: string,
  nameOf: (id: string) => string,
  label: (oid: string) => string,
): string[] {
  const lines: string[] = [];
  if (sim.released) lines.push(`${nameOf(patientId)}'s proposal for ${label(sim.released)} is released; that slot waits for the next in line or the next snapshot.`);
  for (const c of sim.changes) {
    const who = nameOf(c.patientId);
    if (c.from && c.to) lines.push(`${who} moves from ${label(c.from)} to ${label(c.to)}.`);
    else if (c.from)
      lines.push(
        c.blockedReason === 'seats_taken'
          ? `${who} loses the proposal for ${label(c.from)} and has no other open slot on their queue${c.blockedLabel === 'Next in line' ? ': next in line if one frees up' : ''}.`
          : `${who} loses the proposal for ${label(c.from)} and is blocked${c.blockedLabel ? ` (${c.blockedLabel.toLowerCase()})` : ''}.`,
      );
    else if (c.to) lines.push(`${who} is proposed for ${label(c.to)}.`);
  }
  return lines;
}

export function PlaceDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: { patientId: string; openingId: string };
  onClose: () => void;
  onConfirm: (plan: CommitPlan, reason: PlaceReason, note: string) => void;
}) {
  const { state, board, me, now } = useStore();
  const ui = useBoardUi();
  const [reason, setReason] = useState<PlaceReason | null>(null);
  const [note, setNote] = useState('');
  const { patientId, openingId } = target;
  const label = (oid: string) => labelFor(state.trials, oid);
  // Planned once, when the dialog opens: the preview of what the placement changes.
  const [sim] = useState(() => simulatePlace(state, board, patientId, openingId, me.id, now()));
  const p = board.patientById[patientId]?.patient;
  if (!p) return null;
  const queued = p.queue.some((e) => e.openingId === openingId);
  const dismissed = state.pairings.find((pr) => pr.patientId === patientId && pr.openingId === openingId && pr.status === 'dismissed');
  const lines = placeChangeLines(sim, patientId, ui.nameOf, label);
  // A free slot changes nobody's proposal, but whoever is first in line for it still goes without.
  const ov = board.openingById[openingId];
  const firstInLine = ov && ov.unfilled > 0 ? ov.nextInLine.find((x) => x !== patientId) : undefined;
  if (firstInLine && ov.unfilled <= 1) lines.push(`${ui.nameOf(firstInLine)} is first in line for this slot and stays without one.`);
  const needsNote = reason === 'other' && !note.trim();

  const intro = (
    <Stack spacing={1.5}>
      <Muted>
        {queued ? 'Queued for Optimized Match.' : 'Not queued for Optimized Match.'} Placing by hand overrides the snapshot's plan and holds the slot, like Commit to
        offer.
      </Muted>
      {p.status !== 'seeking' ? <Muted size={13.5}>Their status changes from {PATIENT_STATUS[p.status].label} to Seeking.</Muted> : null}
      {dismissed ? <Muted size={13.5}>Dismissed earlier at this meeting ({dismissReasonLabel(dismissed.dismissReason)}). Placing replaces the dismissal.</Muted> : null}
      <Box sx={{ p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
        <Box sx={{ fontWeight: 600, fontSize: 14, mb: 0.5 }}>What else changes</Box>
        {lines.length ? (
          <Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: 14, lineHeight: 1.55 }}>
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </Box>
        ) : (
          <Muted size={13.5}>No one else's proposal changes: the slot was not proposed to anyone, and nobody is in line for it.</Muted>
        )}
      </Box>
      <Box>
        <Box sx={{ fontWeight: 600, fontSize: 14, mb: 0.75 }} id="place-reason-label">
          Why place by hand?
        </Box>
        <ToggleButtonGroup exclusive value={reason} onChange={(_, v: PlaceReason | null) => setReason(v)} aria-labelledby="place-reason-label" sx={chipGroupSx}>
          {PLACE_REASONS.map((r) => (
            <ToggleButton key={r.value} value={r.value} size="small">
              {r.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <TextField
          label={reason === 'other' ? 'Note' : 'Note (optional)'}
          placeholder="e.g. rapid progression, cannot wait for next week's snapshot"
          size="small"
          fullWidth
          value={note}
          onChange={(e) => setNote(e.target.value)}
          sx={{ mt: 1.25 }}
        />
      </Box>
    </Stack>
  );

  return (
    <CommitDialog
      target={{ patientId, openingId }}
      title={`Place by hand: ${ui.nameOf(patientId)} → ${labelFor(state.trials, openingId, true)}`}
      intro={intro}
      firstStep="Placed at the meeting"
      confirmLabel="Place and assign"
      canConfirm={!!reason && !needsNote}
      onClose={onClose}
      onConfirm={(plan) => {
        if (reason) onConfirm(plan, reason, note);
      }}
    />
  );
}

// ── Dismiss with a reason (A6) ──────────────────────────────────────────

const REASONS: { value: DismissReason; label: string }[] = [
  { value: 'patient_declined', label: 'Patient declined' },
  { value: 'not_a_fit', label: 'Not a fit on review' },
  { value: 'wrong_timing', label: 'Wrong timing, keep for later' },
  { value: 'other', label: 'Other' },
];

export function DismissDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: { patientId: string; openingId: string };
  onClose: () => void;
  onConfirm: (reason: DismissReason, note: string) => void;
}) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const [reason, setReason] = useState<DismissReason | null>(null);
  const [note, setNote] = useState('');
  const ov = board.openingById[target.openingId];
  const next = ov?.nextInLine.find((pid) => pid !== target.patientId);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>Dismiss: why not this slot?</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Muted>
            {ui.nameOf(target.patientId)} → {labelFor(state.trials, target.openingId, true)}. The patient stays queued for Optimized Match. The slot stays free until
            the room commits {next ? `the next in line (${ui.nameOf(next)})` : 'someone'} or the next snapshot plans it.
          </Muted>
          <ToggleButtonGroup exclusive value={reason} onChange={(_, v: DismissReason | null) => setReason(v)} aria-label="Reason" sx={chipGroupSx}>
            {REASONS.map((r) => (
              <ToggleButton key={r.value} value={r.value} size="small">
                {r.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <TextField
            label="Note (optional)"
            placeholder="e.g. prefers to stay local, travel to the site is too far"
            multiline
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" color="error" disabled={!reason} onClick={() => reason && onConfirm(reason, note)}>
          Dismiss
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Revert after the meeting (SR10) ─────────────────────────────────────

const OUTCOMES: { value: RevertOutcome; label: string; help: string }[] = [
  {
    value: 'reopen',
    label: 'Keep them queued',
    help: 'The slot is released. They stay queued for Optimized Match, and the next snapshot may offer them the same slot again.',
  },
  {
    value: 'dismiss',
    label: 'Release and dismiss',
    help: 'The slot is released and this pairing is dismissed, so it is not proposed again until someone undoes the dismissal.',
  },
];

export function RevertDialog({
  pairing,
  onClose,
  onConfirm,
}: {
  pairing: Pairing;
  onClose: () => void;
  onConfirm: (outcome: RevertOutcome, reason: DismissReason | null, note: string) => void;
}) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const [outcome, setOutcome] = useState<RevertOutcome | null>(null);
  const [reason, setReason] = useState<DismissReason | null>(null);
  const [note, setNote] = useState('');
  // Planned once, when the dialog opens: what each outcome would change.
  const [sims] = useState(() => ({
    reopen: simulateRevert(state, board, pairing, 'reopen'),
    dismiss: simulateRevert(state, board, pairing, 'dismiss'),
  }));
  const { patientId, openingId } = pairing;
  const label = (oid: string) => labelFor(state.trials, oid);
  const who = ui.nameOf(patientId);
  const what =
    pairing.status === 'pre_screening' ? 'In pre-screening since' : pairing.status === 'screening' ? 'In screening since' : pairing.placedByHand ? 'Placed by hand' : 'Committed to offer';
  const open = pairing.steps.filter((s) => !s.doneAt && !s.auto && s.assignee);
  const done = pairing.steps.filter((s) => s.doneAt && s.kind !== 'accepted');
  const sim = outcome ? sims[outcome] : null;
  const lines = sim
    ? [
        sim.own.to
          ? `${who} is proposed for ${label(sim.own.to)}${sim.own.to === openingId ? ' again' : ''}.`
          : `${who} has no proposal${sim.own.blockedLabel ? ` (${sim.own.blockedLabel.toLowerCase()})` : ''}.`,
        ...placeChangeLines({ changes: sim.changes }, patientId, ui.nameOf, label),
      ]
    : [];

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>
        Revert {who} → {labelFor(state.trials, openingId, true)}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Muted>
            {what} {fmtWhen(pairing.decidedAt)} by {member(pairing.decidedBy).short}. Reverting releases the slot
            {open.length ? ` and cancels the open steps: ${open.map((s) => `${s.label.toLowerCase()} (${member(s.assignee!).short})`).join(', ')}` : ''}.
            {done.length ? ` Already done: ${done.map((s) => s.label.toLowerCase()).join(', ')}; Activity History keeps the record.` : ''}
          </Muted>
          <Box>
            <Box sx={{ fontWeight: 600, fontSize: 14, mb: 0.75 }} id="revert-outcome-label">
              What happens to {who}?
            </Box>
            <ToggleButtonGroup exclusive value={outcome} onChange={(_, v: RevertOutcome | null) => setOutcome(v)} aria-labelledby="revert-outcome-label" sx={chipGroupSx}>
              {OUTCOMES.map((o) => (
                <ToggleButton key={o.value} value={o.value} size="small">
                  {o.label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            {outcome ? (
              <Box sx={{ mt: 0.75 }}>
                <Muted size={13.5}>{OUTCOMES.find((o) => o.value === outcome)?.help}</Muted>
              </Box>
            ) : null}
          </Box>
          {outcome === 'dismiss' ? (
            <ToggleButtonGroup exclusive value={reason} onChange={(_, v: DismissReason | null) => setReason(v)} aria-label="Reason" sx={chipGroupSx}>
              {REASONS.map((r) => (
                <ToggleButton key={r.value} value={r.value} size="small">
                  {r.label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          ) : null}
          {outcome ? (
            <TextField
              label="Note (optional)"
              placeholder={outcome === 'dismiss' ? 'e.g. declined at the consent call' : 'e.g. committed for the wrong patient'}
              size="small"
              fullWidth
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          ) : null}
          {sim ? (
            <Box sx={{ p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
              <Box sx={{ fontWeight: 600, fontSize: 14, mb: 0.5 }}>What changes</Box>
              <Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: 14, lineHeight: 1.55 }}>
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </Box>
            </Box>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" color="error" disabled={!outcome || (outcome === 'dismiss' && !reason)} onClick={() => outcome && onConfirm(outcome, reason, note)}>
          Revert
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Hand off a step (SR3) ───────────────────────────────────────────────

export function HandOffDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: { pairing: Pairing; step: Step };
  onClose: () => void;
  onConfirm: (to: UserId, due: string, note: string) => void;
}) {
  const ui = useBoardUi();
  const { state } = useStore();
  const firstOther = TEAM.find((m) => m.id !== target.step.assignee)?.id ?? 'u-maya';
  const [to, setTo] = useState<UserId>(firstOther);
  const [due, setDue] = useState(target.step.due ?? nextBusinessDay(TODAY));
  const [note, setNote] = useState('');
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>Hand off: {target.step.label}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Muted>
            {ui.nameOf(target.pairing.patientId)} → {labelFor(state.trials, target.pairing.openingId)}
            {target.step.assignee ? ` · now with ${member(target.step.assignee).short}` : ''}
          </Muted>
          <PersonSelect label="Hand to" value={to} onChange={setTo} />
          <DateField label="Due" value={due} onChange={setDue} />
          <TextField label="Note for them" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What they need to know" />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => onConfirm(to, due, note)}>
          Hand off
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Remove from review (SR14) ───────────────────────────────────────────

/**
 * A pending decision: the patient stays on the agenda ("Removing at Finish") with their slots
 * freed for the meeting, and Finish meeting marks them Not seeking. Only the main physician can
 * set them back afterwards, so a patient with no main physician needs one first: the picker is
 * required, and choosing assigns it before the removal.
 */
export function RemoveFromReviewDialog({ patientId, onClose, onConfirm }: { patientId: string; onClose: () => void; onConfirm: (physicianId: UserId | null) => void }) {
  const { state, board, me } = useStore();
  const ui = useBoardUi();
  const [physicianId, setPhysicianId] = useState<UserId | ''>('');
  const pv = board.patientById[patientId];
  if (!pv) return null;
  const p = pv.patient;
  const label = (oid: string) => labelFor(state.trials, oid);
  const fx = pv.fixedPairing;
  const watches = p.watches.map((w) => (w.openingId ? label(w.openingId) : `${state.trials.find((t) => t.id === w.trialId)?.short} (any opening)`));
  const physician = p.mainPhysicianId ? member(p.mainPhysicianId).short : null;
  const needs = !p.mainPhysicianId;
  const mayAssign = canSetMainPhysician(me);
  const next = pv.decision?.kind === 'proposed' ? board.openingById[pv.decision.openingId]?.nextInLine.find((x) => x !== patientId) : undefined;
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-describedby="remove-review-text">
      <DialogTitle sx={{ pb: 0.5 }}>Remove {ui.nameOf(patientId)} from the review?</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }} id="remove-review-text">
          <Typography sx={{ fontSize: 15 }}>
            They stay on the agenda marked <b>Removing at Finish</b>, and their slots are freed for this meeting. When the meeting finishes they are marked{' '}
            <b>Not seeking</b> with the reason <b>Removed at the meeting</b>. Undo is there until then.
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 14.5, lineHeight: 1.6 }}>
            {pv.decision?.kind === 'proposed' ? (
              <li>
                The proposal for {label(pv.decision.openingId)} is freed now{next ? `: ${ui.nameOf(next)} is next in line` : ''}.
              </li>
            ) : null}
            {fx ? <li>The held slot in {label(fx.openingId)} is freed now, and released with its open steps at Finish.</li> : null}
            <li>{p.queue.length ? `At Finish, queued trials are released: ${p.queue.map((e) => label(e.openingId)).join(', ')}.` : 'Nothing is queued for Optimized Match, so no queued trial is released.'}</li>
            <li>{watches.length ? `At Finish, watches end: ${watches.join(', ')}.` : 'No trial watches to end.'}</li>
          </Box>
          {needs ? (
            <Box sx={{ p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography sx={{ fontSize: 14.5, fontWeight: 600 }}>
                {ui.nameOf(patientId)} has no main physician. Only the main physician can set them back to seeking, so choose one first.
              </Typography>
              <TextField
                select
                required
                size="small"
                label="Main physician"
                value={physicianId}
                disabled={!mayAssign}
                onChange={(e) => setPhysicianId(e.target.value as UserId)}
                sx={{ maxWidth: 280 }}
                helperText={mayAssign ? 'Assigned first, then the patient is removed.' : `Only physicians, admins and org owners can set it. Viewing as ${me.short} (${me.role}).`}
              >
                {TEAM.filter(isPhysician).map((m) => (
                  <MenuItem key={m.id} value={m.id}>
                    {m.short} · {m.roleLabel}
                  </MenuItem>
                ))}
              </TextField>
            </Box>
          ) : (
            <Typography sx={{ fontSize: 14.5 }}>Only their main physician, {physician}, can set them back to seeking afterwards.</Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" color="error" disabled={needs && !physicianId} onClick={() => onConfirm(needs ? (physicianId as UserId) : null)}>
          {needs && physicianId ? `Assign ${member(physicianId as UserId).short} and remove` : 'Remove from review'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Finish meeting (SR13) ───────────────────────────────────────────────

export function FinishMeetingDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const label = (oid: string) => labelFor(state.trials, oid);
  const removing = new Set(state.meeting.removals.map((r) => r.patientId));
  const decided = state.pairings.filter((pr) => isPendingDecision(state, pr) && !removing.has(pr.patientId));
  const committed = decided.filter((pr) => isHeld(pr) && !pr.placedByHand);
  const placed = decided.filter((pr) => isHeld(pr) && pr.placedByHand);
  const dismissed = decided.filter((pr) => pr.status === 'dismissed');
  const consent = (pr: Pairing) => {
    const s = pr.steps.find((x) => x.kind === 'consent_call' && !x.doneAt);
    return s?.assignee ? ` · consent call: ${member(s.assignee).short}${s.due ? `, due ${fmtWeekday(s.due)}` : ''}` : '';
  };
  // SR18: what the room leaves open, so finishing is a choice and not a surprise
  const toDecide = board.agendaOrder.map((e) => board.patientById[e.patientId]).filter((v) => v?.agenda?.bucket === 'decide');
  const pending = (v: PatientView) => {
    const a = v.agenda!;
    if (a.status === 'proposed') return `proposed for ${label(v.decision!.openingId)}, stays proposed until the next snapshot`;
    if (a.status === 'slot_free') return `free slot in ${a.freeOpeningIds.map(label).join(', ')}`;
    return `not queued, fits ${v.possibleNow.length} open slot${v.possibleNow.length === 1 ? '' : 's'}`;
  };
  const openSlots = board.openings.filter((o) => o.openNow > 0);
  const openCount = openSlots.reduce((n, o) => n + o.openNow, 0);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-describedby="finish-meeting-text">
      <DialogTitle sx={{ pb: 0.5 }}>Finish the meeting?</DialogTitle>
      <DialogContent>
        <Stack spacing={1.75} sx={{ pt: 0.5 }}>
          <Typography id="finish-meeting-text" sx={{ fontSize: 15 }}>
            Finishing commits the decisions below, notifies each step's owner, and lets {SITE_NAME} run the next snapshot. The board is read-only until then:
            Undo is no longer offered, and a committed slot changes only through Revert.
          </Typography>
          <DialogList
            title="Committed to offer"
            items={committed.map((pr) => `${ui.nameOf(pr.patientId)} → ${label(pr.openingId)}${consent(pr)}`)}
            empty="None"
          />
          <DialogList title="Placed by hand" items={placed.map((pr) => `${ui.nameOf(pr.patientId)} → ${label(pr.openingId)} · ${placeReasonLabel(pr.placedByHand?.reason)}${consent(pr)}`)} />
          <DialogList
            title="Dismissed"
            items={dismissed.map((pr) => `${ui.nameOf(pr.patientId)} → ${label(pr.openingId)} · ${dismissReasonLabel(pr.dismissReason)}${pr.dismissNote ? `: ${pr.dismissNote}` : ''}`)}
          />
          <DialogList title="Removed from review" items={state.meeting.removals.map((r) => `${ui.nameOf(r.patientId)} · Not seeking, removed at the meeting`)} />
          <DialogList title="Still to decide" items={toDecide.map((v) => `${ui.nameOf(v.patient.id)}: ${pending(v)}`)} empty="Nobody: every patient to decide has a decision." />
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: 14 }}>Open slots nobody took ({openCount})</Typography>
            <Muted>
              {openCount
                ? `${openSlots.map((o) => `${label(o.opening.id)} (${o.openNow})`).join(', ')}. The next snapshot plans them again.`
                : 'None: every open slot is held.'}
            </Muted>
          </Box>
          <Muted size={13.5}>Who may press Finish meeting is not decided yet; in this demo anyone can. It is in Questions for you.</Muted>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Keep the meeting open</Button>
        <Button variant="contained" onClick={onConfirm}>
          Finish meeting
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Run snapshot after Finish meeting (SR18) ────────────────────────────

export function RunSnapshotDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const { state } = useStore();
  const m = state.meeting;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth aria-describedby="run-snapshot-text">
      <DialogTitle sx={{ pb: 0.5 }}>Start the next meeting from a new snapshot?</DialogTitle>
      <DialogContent>
        <Typography id="run-snapshot-text" sx={{ fontSize: 15 }}>
          The optimizer plans every open slot again from today's queues, and a new agenda is frozen with it. The {fmtTime(m.snapshotAt)} meeting's decisions stay
          committed. The new plan stays fixed until you finish the new meeting.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={onConfirm}>
          Run snapshot
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Add to review ───────────────────────────────────────────────────────

export function AddToReviewDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { board, actions } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const [q, setQ] = useState('');
  const rows = useMemo(
    () =>
      board.patients
        .filter((v) => !v.inReview && v.patient.status !== 'not_seeking')
        .filter((v) => {
          const s = q.trim().toLowerCase();
          if (!s) return true;
          const p = v.patient;
          return `${p.last} ${p.first} ${p.first} ${p.mrn}`.toLowerCase().includes(s);
        })
        .sort((a, b) => a.patient.last.localeCompare(b.patient.last)),
    [board, q],
  );
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>Add to the review</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          <Muted>
            The agenda was frozen at the snapshot with every seeking patient who had an open option, everyone blocked, and everyone in progress. Someone added now
            goes at the end of their main physician's group.
          </Muted>
          <TextField
            size="small"
            placeholder="Search by name or MRN"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            slotProps={{
              input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
              htmlInput: { 'aria-label': 'Search patients to add' },
            }}
          />
          {rows.length === 0 ? (
            <Muted>Everyone who could be discussed is already on the agenda.</Muted>
          ) : (
            rows.map((v) => (
              <Box key={v.patient.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Box sx={{ fontWeight: 600 }}>
                    {ui.nameOf(v.patient.id)} <Mono sx={{ color: 'text.secondary', fontWeight: 400 }}>{ui.mrnOf(v.patient.id)}</Mono>
                  </Box>
                  <Muted size={13.5}>
                    {dxStage(v.patient)}
                    {keyMarker(v.patient) ? ` · ${keyMarker(v.patient)}` : ''} · {v.possibleNow.length} possible slot{v.possibleNow.length === 1 ? '' : 's'} now
                  </Muted>
                </Box>
                <ToneChip tone={PATIENT_STATUS[v.patient.status].tone} label={PATIENT_STATUS[v.patient.status].label} size="tiny" />
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    actions.addToReview(v.patient.id);
                    toast(`Added ${ui.nameOf(v.patient.id)} to the review.`);
                  }}
                  aria-label={`Add ${ui.nameOf(v.patient.id)} to the review`}
                >
                  Add
                </Button>
              </Box>
            ))
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Export summary (meeting minutes) ────────────────────────────────────

export function ExportSummaryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, board, me, now } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const text = useMemo(() => {
    if (!open) return '';
    const name = ui.nameOf;
    const label = (oid: string) => labelFor(state.trials, oid, true);
    const snapAt = state.snapshot.at;
    const m = state.meeting;
    const L: string[] = [];
    L.push('Patient Slot Review · Thursday New Patient Meeting');
    L.push(`${SITE_NAME} · ${fmtWeekday(TODAY)}, 2026 · snapshot ${fmtTime(snapAt)} by ${member(state.snapshot.by).short}`);
    L.push(m.status === 'open' ? 'Meeting open: decisions are committed when it finishes' : `Meeting finished ${fmtWhen(m.finishedAt!)} by ${member(m.finishedBy!).short}`);
    L.push(`Exported ${fmtTime(now())} by ${me.short}`);
    L.push('');

    const since = state.pairings.filter((p) => p.decidedAt >= snapAt).sort((a, b) => (a.decidedAt < b.decidedAt ? -1 : 1));
    L.push(`DECIDED SINCE THE ${fmtTime(snapAt)} SNAPSHOT`);
    if (!since.length) L.push('- Nothing yet');
    for (const p of since) {
      if (p.status === 'dismissed') {
        L.push(`- Dismissed: ${name(p.patientId)} → ${label(p.openingId)}. ${dismissReasonLabel(p.dismissReason)}${p.dismissNote ? `: ${p.dismissNote}` : ''} (${member(p.decidedBy).short}, ${fmtWhen(p.decidedAt)})`);
      } else {
        const steps = p.steps.filter((s) => !s.doneAt && !s.auto);
        const who = steps.map((s) => `${s.label}: ${s.assignee ? member(s.assignee).short : 'unassigned'}, ${s.due ? `due ${fmtWeekday(s.due)}` : s.dueText ?? ''}`).join('; ');
        L.push(`- ${p.placedByHand ? `Placed by hand (${placeReasonLabel(p.placedByHand.reason)})` : 'Committed to offer'}: ${name(p.patientId)} → ${label(p.openingId)}. ${who}`);
      }
    }
    for (const r of state.meeting.removals) {
      L.push(
        `- ${m.status === 'open' ? 'Removing at Finish' : 'Removed from review'}: ${name(r.patientId)} (Not seeking, removed at the meeting; ${member(r.by).short}, ${fmtWhen(r.at)})`,
      );
    }
    L.push('');

    // the agenda, in the meeting's frozen order
    const { groups } = buildAgenda(board, { filter: 'all', query: '', stepsFor: 'everyone', nameOf: name });
    L.push('AGENDA BY MAIN PHYSICIAN');
    for (const g of groups) {
      L.push(`${g.title} · ${g.items.length} patient${g.items.length === 1 ? '' : 's'} · ${g.toDecide} to decide`);
      for (const v of g.items) {
        const a = v.agenda!;
        const pid = v.patient.id;
        const fx = v.fixedPairing;
        const step = fx ? currentStep(fx) : undefined;
        const due = dueInfo(step);
        const next = step ? ` · next: ${step.label} (${step.assignee ? member(step.assignee).short : 'unassigned'}${due ? `, ${due.text}` : ''})` : '';
        let line: string;
        if (a.status === 'proposed') line = `To decide: proposed for ${label(v.decision!.openingId)}`;
        else if (a.status === 'slot_free') line = `To decide: slot free in ${a.freeOpeningIds.map(label).join(', ')}`;
        else if (a.status === 'not_queued') line = `To decide: not queued, fits ${v.possibleNow.map(label).join(', ')}`;
        else if (a.status === 'blocked') line = `Blocked: ${v.blocked?.headline ?? ''}`;
        else if (a.status === 'committed_now') line = `Decided, committed to offer: ${label(fx!.openingId)}${next}`;
        else if (a.status === 'placed_now') line = `Decided, placed by hand: ${label(fx!.openingId)}${next}`;
        else if (a.status === 'dismissed') line = `Decided, dismissed: ${v.dismissedHere.map((pr) => `${label(pr.openingId)} (${dismissReasonLabel(pr.dismissReason)})`).join(', ')}`;
        else if (a.status === 'removing') line = 'Decided, removing at Finish';
        else if (a.status === 'removed') line = 'Decided, removed from review';
        else if (a.status === 'left') line = `Off the agenda: ${PATIENT_STATUS[v.patient.status].label}`;
        else line = `In progress, ${a.status === 'committed' ? 'committed' : a.status === 'screening' ? 'screening' : 'pre-screening'}: ${label(fx!.openingId)}${next}`;
        L.push(`  - ${name(pid)}: ${line}`);
      }
    }
    L.push('');

    L.push('NEAR FUTURE');
    for (const n of board.nearFuture) {
      const waiting = n.waiting.map((w) => `${name(w.patientId)} (${w.why})`).join('; ');
      L.push(`- ${labelFor(state.trials, n.openingId)}: ${n.title}. ${n.note}.${waiting ? ` Waiting: ${waiting}` : ''}`);
    }
    L.push('');
    const c = board.counts;
    L.push(
      `Counts: ${c.decide} to decide · ${c.blocked} blocked · ${c.progress} in progress · ${c.decided} decided · ${c.openNow} slots open now · ${c.openingSoon} opening soon (dated, next 4 weeks) · ${c.onHold} on hold · ${c.heldForConsent} held for consent`,
    );
    return L.join('\n');
  }, [open, state, board, ui.nameOf, me, now]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Summary copied.');
    } catch {
      toast('Copy was blocked by the browser. Select the text and copy it by hand.');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>Meeting summary</DialogTitle>
      <DialogContent>
        <Muted size={13.5}>Plain text, ready to paste into the minutes or an email. Names follow the board's Names setting.</Muted>
        <Box
          component="pre"
          tabIndex={0}
          aria-label="Meeting summary text"
          sx={{
            mt: 1.5,
            p: 2,
            m: 0,
            borderRadius: 1.5,
            border: 1,
            borderColor: 'divider',
            bgcolor: 'action.hover',
            fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
            fontSize: 13,
            lineHeight: 1.6,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: '60vh',
            overflow: 'auto',
          }}
        >
          {text}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" startIcon={<ContentCopyIcon />} onClick={copy}>
          Copy
        </Button>
      </DialogActions>
    </Dialog>
  );
}
