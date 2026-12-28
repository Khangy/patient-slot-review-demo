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
import { fmtTime, fmtWeekday, fmtWhen, nextBusinessDay, TODAY } from '@/domain/dates';
import { labelFor, member } from '@/domain/names';
import { clinicalShort } from '@/domain/summary';
import {
  dismissReasonLabel,
  isHeld,
  planCounts,
  PLACE_REASONS,
  placeReasonLabel,
  simulateMove,
  simulateRevert,
  type PlaceChange,
  type RevertOutcome,
} from '@/domain/board';
import { canSetMainPhysician, defaultPlan, HOLD_DAYS, isPendingDecision, isPhysician, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { ToneChip, Mono } from '@/components/ui';
import { GROUP, PATIENT_STATUS } from '@/components/statusMeta';
import { currentStep, dueInfo, useBoardUi } from './boardUi';
import { buildPatientList } from './agenda';
import { DesignNote } from '@/notes/DesignNote';
import { holdInfo, Muted } from './parts';
import { consequenceOf, list } from './reasons';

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

const chipGroupSx = {
  flexWrap: 'wrap',
  gap: 1,
  '& .MuiToggleButton-root': { borderRadius: '999px !important', border: '1px solid', borderColor: 'divider', textTransform: 'none', px: 1.75, ml: '0 !important' },
} as const;

// ── Match by hand (SR5, SR39) ───────────────────────────────────────────

/**
 * "Provisionally Match {name}" on a slot the plan gave someone else: a short confirmation,
 * because it moves other patients. It says what moves, asks why, and uses the default steps
 * (SR40), reassignable after Confirm Matches.
 */
export function PlaceDialog({ target, onClose, onConfirm }: { target: { patientId: string; openingId: string }; onClose: () => void; onConfirm: (reason: PlaceReason, note: string) => void }) {
  const { state, board, me, now } = useStore();
  const ui = useBoardUi();
  const [reason, setReason] = useState<PlaceReason | null>(null);
  const [note, setNote] = useState('');
  const { patientId, openingId } = target;
  // Planned once, when the dialog opens: the preview of what the match moves.
  const [sim] = useState(() => simulateMove(state, board, patientId, openingId, me.id, now()));
  const pv = board.patientById[patientId];
  if (!pv) return null;
  const queued = pv.patient.queue.some((e) => e.openingId === openingId);
  const declined = state.pairings.find((pr) => pr.patientId === patientId && pr.openingId === openingId && pr.status === 'dismissed');
  const c = sim ? consequenceOf({ board, state, nameOf: ui.nameOf }, sim) : null;
  const lines = c ? [...(c.lead ? [`${c.lead}.`] : []), ...c.moves.map((m) => `${m}.`), ...c.unmatched.map((u) => `${u} becomes unmatched.`), c.plan] : [];
  const needsNote = reason === 'other' && !note.trim();
  const plan = defaultPlan();
  const name = ui.nameOf(patientId);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>
        Provisionally Match {name} → {labelFor(state.trials, openingId)}?
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.75} sx={{ pt: 0.5 }}>
          <Typography sx={{ fontSize: 15 }}>
            This overrides the snapshot's plan.{queued ? '' : ` ${name} is not queued for this slot.`}
            {pv.patient.status !== 'seeking' ? ` Their status changes from ${PATIENT_STATUS[pv.patient.status].label} to Seeking.` : ''}
            {declined ? ` It replaces the decline made earlier (${dismissReasonLabel(declined.dismissReason).toLowerCase()}).` : ''}
          </Typography>
          <Box sx={{ p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
            <Box sx={{ fontWeight: 700, fontSize: 14, mb: 0.5 }}>What else changes</Box>
            <Box component="ul" sx={{ m: 0, pl: 2.25, fontSize: 15, lineHeight: 1.6 }}>
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </Box>
          </Box>
          <Box>
            <Box sx={{ fontWeight: 700, fontSize: 14, mb: 0.75 }} id="place-reason-label">
              Why match by hand?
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
          <Muted size={13.5}>
            Next steps: pre-screen labs by {member(plan.labsBy).short}, then the consent visit with {member(plan.consentBy).short} by {fmtWeekday(plan.consentDue)}, before
            screening; the slot is held {HOLD_DAYS} days for consent. Hand off reassigns a step after Confirm Matches. Until then Remove Match puts everyone back.
          </Muted>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" color="warning" disabled={!reason || needsNote || !sim} onClick={() => reason && onConfirm(reason, note)}>
          Provisionally Match
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Decline Recommendation, with a reason (A6) ──────────────────────────

const REASONS: { value: DismissReason; label: string }[] = [
  { value: 'patient_declined', label: 'Patient declined' },
  { value: 'not_a_fit', label: 'Not a fit on review' },
  { value: 'wrong_timing', label: 'Wrong timing, keep for later' },
  { value: 'other', label: 'Other' },
];

/** Revert adds Screen fail: unlike a decline, it keeps the patient's place in the pool (Dec 18, SR47). */
const REVERT_REASONS: { value: DismissReason; label: string }[] = [REASONS[0], { value: 'screen_fail', label: 'Screen fail' }, ...REASONS.slice(1)];

/** What a reason does to the patient's place in the pool (Dec 18 answer, SR47). */
const poolNote = (reason: DismissReason | null, name: string, when: 'finish' | 'now') =>
  reason === 'patient_declined'
    ? `${name} goes to the back of the pool for future ties${when === 'finish' ? ' when the meeting finishes' : ''}.`
    : reason === 'screen_fail'
      ? `${name} keeps their place in the pool.`
      : '';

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
      <DialogTitle sx={{ pb: 0.5 }}>
        Decline Recommendation: why not this slot?
        <DesignNote id="SR47" />
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Muted size={15}>
            {ui.nameOf(target.patientId)} → {labelFor(state.trials, target.openingId)}. {ui.nameOf(target.patientId)} stays queued for Optimized Match, and the next
            snapshot may recommend the same slot again.{' '}
            {next ? `The slot goes to its 1st alternate, ${ui.nameOf(next)}, as a recommendation.` : 'No alternate this week: the slot stays open until the next snapshot.'}
          </Muted>
          <ToggleButtonGroup exclusive value={reason} onChange={(_, v: DismissReason | null) => setReason(v)} aria-label="Reason" sx={chipGroupSx}>
            {REASONS.map((r) => (
              <ToggleButton key={r.value} value={r.value} size="small">
                {r.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          {reason === 'patient_declined' ? <Muted size={13.5}>{poolNote(reason, ui.nameOf(target.patientId), 'finish')}</Muted> : null}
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
          Decline Recommendation
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Revert after Confirm Matches (SR10) ─────────────────────────────────

/** What reverting a confirmed match changes for everyone else, in patients' names. */
function revertChangeLines(changes: PlaceChange[], nameOf: (id: string) => string, label: (oid: string) => string): string[] {
  return changes.map((c) => {
    const who = nameOf(c.patientId);
    if (c.from && c.to) return `${who} moves from ${label(c.from)} to ${label(c.to)}.`;
    if (c.from) return `${who} loses the recommendation for ${label(c.from)}.`;
    return `${who} is recommended for ${label(c.to!)}.`;
  });
}

const OUTCOMES: { value: RevertOutcome; label: string; help: string }[] = [
  {
    value: 'reopen',
    label: 'Keep them queued',
    help: 'The slot is released. They stay queued for Optimized Match, and the next snapshot may recommend them for the same slot again.',
  },
  {
    value: 'dismiss',
    label: 'Release and decline',
    help: 'The slot is released and this pairing is declined with a reason, out of this meeting\'s plan. The next snapshot may recommend it again.',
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
    pairing.status === 'pre_screening' ? 'Pre-screening since' : pairing.status === 'screening' ? 'Patient accepted, in screening since' : pairing.placedByHand ? 'Matched by hand' : 'Confirmed';
  const open = pairing.steps.filter((s) => !s.doneAt && !s.auto && s.assignee);
  const done = pairing.steps.filter((s) => s.doneAt && s.kind !== 'accepted');
  const sim = outcome ? sims[outcome] : null;
  const lines = sim
    ? [
        sim.own.to
          ? `${who} is recommended for ${label(sim.own.to)}${sim.own.to === openingId ? ' again' : ''}.`
          : `${who} has no recommendation${sim.own.blockedLabel ? ` (${sim.own.blockedLabel.toLowerCase()})` : ''}.`,
        ...revertChangeLines(sim.changes, ui.nameOf, label),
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
            <Box>
              <ToggleButtonGroup exclusive value={reason} onChange={(_, v: DismissReason | null) => setReason(v)} aria-label="Reason" sx={chipGroupSx}>
                {REVERT_REASONS.map((r) => (
                  <ToggleButton key={r.value} value={r.value} size="small">
                    {r.label}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
              {poolNote(reason, who, 'now') ? (
                <Box sx={{ mt: 0.75 }}>
                  <Muted size={13.5}>{poolNote(reason, who, 'now')}</Muted>
                </Box>
              ) : null}
            </Box>
          ) : null}
          {outcome ? (
            <TextField
              label="Note (optional)"
              placeholder={outcome === 'dismiss' ? 'e.g. declined at the consent visit' : 'e.g. matched to the wrong patient'}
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
 * A pending decision: the patient stays on the list ("Leaving the review at Finish") with their
 * slots freed for the meeting, and Finish marks them Not seeking. Only the main physician can set
 * them back afterwards, so a patient with no main physician needs one first: the picker is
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
  const rec = pv.rec && !fx ? pv.rec.openingId : undefined;
  const next = rec ? board.openingById[rec]?.nextInLine.find((x) => x !== patientId) : undefined;
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-describedby="remove-review-text">
      <DialogTitle sx={{ pb: 0.5 }}>Remove {ui.nameOf(patientId)} from the review?</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }} id="remove-review-text">
          <Typography sx={{ fontSize: 15 }}>
            They stay on the list under <b>Leaving the review at Finish</b>, and their slots are freed for this meeting. When the meeting finishes they are marked{' '}
            <b>Not seeking</b> with the reason <b>Removed at the meeting</b>. Undo is there until then.
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 14.5, lineHeight: 1.6 }}>
            {rec ? (
              <li>
                The recommendation for {label(rec)} is freed now{next ? `: ${ui.nameOf(next)} is its 1st alternate` : ''}.
              </li>
            ) : null}
            {fx ? <li>The slot matched in {label(fx.openingId)} is freed now, and released with its open steps at Finish.</li> : null}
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

// ── Finish Meeting → Confirm Matches (SR13) ─────────────────────────────

export function FinishMeetingDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const label = (oid: string) => labelFor(state.trials, oid);
  const removing = new Set(state.meeting.removals.map((r) => r.patientId));
  const decided = state.pairings.filter((pr) => isPendingDecision(state, pr) && !removing.has(pr.patientId));
  const matched = decided.filter((pr) => isHeld(pr));
  const declined = decided.filter((pr) => pr.status === 'dismissed');
  const consent = (pr: Pairing) => {
    const s = pr.steps.find((x) => x.kind === 'consent_visit' && !x.doneAt);
    return s?.assignee ? ` · consent visit: ${member(s.assignee).short}${s.due ? `, by ${fmtWeekday(s.due)}` : ''}` : '';
  };
  // SR18: what the room leaves open, so finishing is a choice and not a surprise
  const notMatched = board.agendaOrder.map((e) => board.patientById[e.patientId]).filter((v) => v?.group === 'recommended' && v.rec);
  const expires = (oid: string) => {
    const on = board.openingById[oid]?.opening.expiresOn;
    return on ? ` (the sponsor releases it ${fmtWeekday(on)})` : '';
  };
  const free = board.openings.filter((o) => o.opening.state === 'open' && o.unfilled > 0 && !notMatched.some((v) => v.rec?.openingId === o.opening.id));
  const freeCount = free.reduce((n, o) => n + o.unfilled, 0);
  const counts = planCounts(board);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-describedby="finish-meeting-text">
      <DialogTitle sx={{ pb: 0.5 }}>Finish Meeting → Confirm Matches?</DialogTitle>
      <DialogContent>
        <Stack spacing={1.75} sx={{ pt: 0.5 }}>
          <Typography id="finish-meeting-text" sx={{ fontSize: 15 }}>
            Each provisional match becomes a confirmed match, its step owners are notified, and {SITE_NAME} can run the next snapshot. The board is read-only until
            then: Remove Match is no longer offered, and a confirmed match changes only through Revert.
          </Typography>
          <DialogList
            title="Provisional matches to confirm"
            items={matched.map((pr) => `${ui.nameOf(pr.patientId)} → ${label(pr.openingId)}${pr.placedByHand ? ` · by hand, ${placeReasonLabel(pr.placedByHand.reason).toLowerCase()}` : ''}${consent(pr)}`)}
            empty="None"
          />
          <DialogList
            title="Recommendations declined"
            items={declined.map((pr) => `${ui.nameOf(pr.patientId)} → ${label(pr.openingId)} · ${dismissReasonLabel(pr.dismissReason)}${pr.dismissNote ? `: ${pr.dismissNote}` : ''}`)}
          />
          <DialogList title="Leaving the review" items={state.meeting.removals.map((r) => `${ui.nameOf(r.patientId)} · Not seeking, removed at the meeting`)} />
          <DialogList
            title="Recommended, not matched"
            items={notMatched.map((v) => `${ui.nameOf(v.patient.id)} → ${label(v.rec!.openingId)}${expires(v.rec!.openingId)}: stays recommended until the next snapshot`)}
            empty="Nobody: every recommendation was matched or declined."
          />
          {freeCount ? (
            <Box>
              <Typography sx={{ fontWeight: 700, fontSize: 14 }}>Open slots nobody is recommended for ({freeCount})</Typography>
              <Muted>{`${list(free.map((o) => `${label(o.opening.id)} (${o.unfilled})`))}. The next snapshot plans them again.`}</Muted>
            </Box>
          ) : null}
          <Muted size={13.5}>
            The plan now: {counts.matched} of {counts.total} patients matched · {counts.used} of {counts.open} open slots used. Only whoever holds Run Patient Slot Review
            confirms the matches ({TEAM.filter((m) => m.runsReview).map((m) => m.short).join(', ')} in this demo).
          </Muted>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Keep the meeting open</Button>
        <Button variant="contained" onClick={onConfirm}>
          Confirm Matches
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Run snapshot after Finish (SR18) ────────────────────────────────────

export function RunSnapshotDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const { state } = useStore();
  const m = state.meeting;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth aria-describedby="run-snapshot-text">
      <DialogTitle sx={{ pb: 0.5 }}>Start the next meeting from a new snapshot?</DialogTitle>
      <DialogContent>
        <Typography id="run-snapshot-text" sx={{ fontSize: 15 }}>
          The optimizer plans every open slot again from today's queues, and a new list is frozen with it. The {fmtTime(m.snapshotAt)} meeting's confirmed matches
          stay. The new plan stays fixed until you finish the new meeting.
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
            The list was frozen at the snapshot with every seeking patient who had a slot to discuss, every alternate, and everyone in progress. Someone added now goes
            at the end of the walk order.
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
            <Muted>Everyone who could be discussed is already on the list.</Muted>
          ) : (
            rows.map((v) => (
              <Box key={v.patient.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Box sx={{ fontWeight: 600 }}>
                    {ui.nameOf(v.patient.id)} <Mono sx={{ color: 'text.secondary', fontWeight: 400 }}>{ui.mrnOf(v.patient.id)}</Mono>
                  </Box>
                  <Muted size={13.5}>
                    {clinicalShort(v.patient)} · {v.possibleNow.length} possible slot{v.possibleNow.length === 1 ? '' : 's'} now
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
    const label = (oid: string) => labelFor(state.trials, oid);
    const snapAt = state.snapshot.at;
    const m = state.meeting;
    const c = planCounts(board);
    const L: string[] = [];
    L.push('Patient Slot Review · Thursday New Patient Meeting');
    L.push(`${SITE_NAME} · ${fmtWeekday(TODAY)}, 2026 · slots as of ${fmtTime(snapAt)} (snapshot by ${member(state.snapshot.by).short})`);
    L.push(m.status === 'open' ? 'Meeting open: matches are provisional until Confirm Matches' : `Meeting finished ${fmtWhen(m.finishedAt!)} by ${member(m.finishedBy!).short}: matches confirmed`);
    L.push(`${c.confirmed ? 'Confirmed' : 'Recommended plan'}: ${c.matched} of ${c.total} patients ${c.confirmed ? 'confirmed' : 'matched'} · ${c.used} of ${c.open} open slots used`);
    L.push(`Exported ${fmtTime(now())} by ${me.short}`);
    L.push('');

    const since = state.pairings.filter((p) => p.decidedAt >= snapAt).sort((a, b) => (a.decidedAt < b.decidedAt ? -1 : 1));
    L.push(`DECIDED SINCE THE ${fmtTime(snapAt)} SNAPSHOT`);
    if (!since.length) L.push('- Nothing yet');
    for (const p of since) {
      if (p.status === 'dismissed') {
        L.push(`- Recommendation declined: ${name(p.patientId)} → ${label(p.openingId)}. ${dismissReasonLabel(p.dismissReason)}${p.dismissNote ? `: ${p.dismissNote}` : ''} (${member(p.decidedBy).short}, ${fmtWhen(p.decidedAt)})`);
      } else {
        const steps = p.steps.filter((s) => !s.doneAt && !s.auto);
        const who = steps.map((s) => `${s.label}: ${s.assignee ? member(s.assignee).short : 'unassigned'}, ${s.due ? `due ${fmtWeekday(s.due)}` : s.dueText ?? ''}`).join('; ');
        const verb = m.status === 'open' ? 'Provisionally matched' : 'Confirmed';
        L.push(`- ${verb}${p.placedByHand ? ` by hand (${placeReasonLabel(p.placedByHand.reason)})` : ''}: ${name(p.patientId)} → ${label(p.openingId)}. ${who}`);
      }
    }
    for (const r of state.meeting.removals) {
      L.push(`- ${m.status === 'open' ? 'Leaving the review at Finish' : 'Removed from review'}: ${name(r.patientId)} (Not seeking, removed at the meeting; ${member(r.by).short}, ${fmtWhen(r.at)})`);
    }
    L.push('');

    // the list, by group, in the meeting's walk order
    const { groups } = buildPatientList(board, { query: '', stepsFor: 'everyone', nameOf: name });
    L.push('THE LIST, BY GROUP');
    for (const g of groups) {
      L.push(`${GROUP[g.key].title} (${g.items.length})`);
      for (const v of g.items) {
        const fx = v.fixedPairing;
        const step = fx ? currentStep(fx) : undefined;
        const due = dueInfo(step);
        const next = step ? ` · next: ${step.label} (${step.assignee ? member(step.assignee).short : 'unassigned'}${due ? `, ${due.text}` : ''})` : '';
        const where = fx ? label(fx.openingId) : v.rec ? label(v.rec.openingId) : '';
        const lines = v.lines.map((l) => `${l.n === 1 ? '1st' : l.n === 2 ? '2nd' : `${l.n}th`} for ${label(l.openingId)}`).join(', ');
        const hold = fx && !board.isPending(fx) ? holdInfo(fx) : undefined;
        const held = hold?.flagged ? ` · consent not reached, hold ends ${fmtWeekday(hold.until)}` : '';
        const line = where ? `${where}${next}${held}` : lines ? `alternate, ${lines}` : v.blocked?.short ?? '';
        L.push(`  - ${name(v.patient.id)}${line ? `: ${line}` : ''}`);
      }
    }
    L.push('');

    L.push('PAUSED OR REOPENING (what someone on the list fits)');
    for (const n of board.nearFuture.filter((x) => x.waiting.length)) {
      const waiting = n.waiting.map((w) => `${name(w.patientId)} (${w.why})`).join('; ');
      L.push(`- ${labelFor(state.trials, n.openingId)}: ${n.title}. ${n.note}.${waiting ? ` Fits: ${waiting}` : ''}`);
    }
    const expiring = board.openings.filter((o) => o.opening.expiresOn && o.opening.state === 'open');
    if (expiring.length) {
      L.push('');
      L.push('SPONSOR DEADLINES');
      expiring.forEach((o) => L.push(`- ${label(o.opening.id)}: expires ${fmtWeekday(o.opening.expiresOn!)}. If not filled by then, the sponsor releases it to another site.`));
    }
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
