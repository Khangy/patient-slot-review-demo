import { Box, Button, ButtonBase, Popover, Typography } from '@mui/material';
import { useMemo, useState, type ReactNode } from 'react';
import { placeCheck, type Board, type OpeningView, type PatientView } from '@/domain/board';
import { isFit } from '@/domain/matching';
import { ordinal } from '@/domain/names';
import { isPendingDecision, useStore, MAX_QUEUE } from '@/state/store';
import { useToast } from '@/components/Toast';
import { ToneChip, useTone, useTones, type ToneName } from '@/components/ui';
import { AGENDA_STATUS } from '@/components/statusMeta';
import { DesignNote } from '@/notes/DesignNote';
import { useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { buildAgenda, type AgendaGroup } from './agenda';
import { DecisionButton, Muted, Row } from './parts';

// SR7 Matrix, the third view (SR20): every patient on the agenda against every open slot, one
// cell per pairing, rows in the agenda's frozen order (by main physician). It always shows the
// whole agenda: the agenda's Show chips and search belong to By patient. A cell opens what can be
// done with that pairing: Commit to offer, Dismiss, Place by hand, Queue, Undo or Revert.

type CellKind =
  | 'accepted'
  | 'pre_screening'
  | 'screening'
  | 'proposed'
  | 'next_in_line'
  | 'queued'
  | 'proposed_elsewhere'
  | 'committed_elsewhere'
  | 'queued_no_slot'
  | 'not_eligible'
  | 'dismissed'
  | 'fits'
  | 'fits_no_slot'
  | 'none';

interface Cell {
  kind: CellKind;
  /** next_in_line: place in line if an offer here falls through */
  inLine?: number;
}

// SR22: the cell's exact state (its label, read out and in the popover) maps to one of six marks
// that differ by the glyph inside, not only by color: held ✓, proposed P, next in line 1 or 2,
// queued Q, fits + and out ×.
type MarkKind = 'held' | 'proposed' | 'line' | 'queued' | 'fits' | 'out';

const CELL: Record<CellKind, { label: string; tone: ToneName; mark: MarkKind | 'none' }> = {
  accepted: { label: 'Committed', tone: 'green', mark: 'held' },
  pre_screening: { label: 'Pre-screening', tone: 'purple', mark: 'held' },
  screening: { label: 'Screening', tone: 'indigo', mark: 'held' },
  proposed: { label: 'Proposed', tone: 'blue', mark: 'proposed' },
  next_in_line: { label: 'Queued, next in line', tone: 'amber', mark: 'line' },
  queued: { label: 'Queued, no slot for them here', tone: 'amber', mark: 'queued' },
  proposed_elsewhere: { label: 'Queued, proposed elsewhere', tone: 'grey', mark: 'queued' },
  committed_elsewhere: { label: 'Queued, committed elsewhere', tone: 'grey', mark: 'queued' },
  queued_no_slot: { label: 'Queued, no open slot', tone: 'amber', mark: 'queued' },
  not_eligible: { label: 'Queued, not eligible', tone: 'red', mark: 'out' },
  dismissed: { label: 'Dismissed', tone: 'grey', mark: 'out' },
  fits: { label: 'Fits, not queued', tone: 'teal', mark: 'fits' },
  fits_no_slot: { label: 'Fits, no open slot', tone: 'teal', mark: 'fits' },
  none: { label: 'Not a fit', tone: 'grey', mark: 'none' },
};

const LEGEND: { mark: MarkKind; label: string; tone: ToneName }[] = [
  { mark: 'held', label: 'Holds the slot (committed, pre-screening, screening)', tone: 'green' },
  { mark: 'proposed', label: 'Proposed', tone: 'blue' },
  { mark: 'line', label: 'Next in line (place)', tone: 'amber' },
  { mark: 'queued', label: 'Queued, no slot for them here', tone: 'amber' },
  { mark: 'fits', label: 'Fits, not queued', tone: 'teal' },
  { mark: 'out', label: 'Dismissed or not eligible', tone: 'grey' },
];

function cellOf(pv: PatientView, ov: OpeningView): Cell {
  const oid = ov.opening.id;
  const fx = pv.fixedPairing;
  if (fx?.openingId === oid) return { kind: fx.status as 'accepted' | 'pre_screening' | 'screening' };
  const d = pv.decision;
  if (d?.kind === 'proposed' && d.openingId === oid) return { kind: 'proposed' };
  const cand = ov.candidates.find((c) => c.patientId === pv.patient.id);
  if (cand) {
    if (cand.status === 'dismissed') return { kind: 'dismissed' };
    if (cand.status === 'not_eligible') return { kind: 'not_eligible' };
    if (cand.status === 'proposed_elsewhere' || cand.status === 'committed_elsewhere') return { kind: cand.status };
    if (!ov.openNow) return { kind: 'queued_no_slot' };
    if (cand.status === 'next_in_line') return { kind: 'next_in_line', inLine: cand.inLine };
    return { kind: 'queued' };
  }
  if (isFit(pv.matchById[oid])) return { kind: ov.openNow ? 'fits' : 'fits_no_slot' };
  return { kind: 'none' };
}

const GLYPH: Record<MarkKind, string> = { held: '✓', proposed: 'P', line: '1', queued: 'Q', fits: '+', out: '×' };

function Mark({ mark, tone, inLine }: { mark: MarkKind | 'none'; tone: ToneName; inLine?: number }) {
  const tones = useTones();
  const t = tones[tone];
  if (mark === 'none') return null;
  const solid = mark === 'held' || mark === 'proposed';
  return (
    <Box
      aria-hidden="true"
      sx={{
        width: 26,
        height: 26,
        // held is a rounded square, everything else a circle: one more cue besides the glyph
        borderRadius: mark === 'held' ? '6px' : '50%',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: mark === 'fits' || mark === 'out' ? 16 : 13,
        fontWeight: 700,
        border: `1.5px ${mark === 'fits' ? 'dashed' : 'solid'} ${t.solid}`,
        bgcolor: solid ? t.solid : 'transparent',
        color: solid ? '#fff' : t.fg,
        lineHeight: 1,
      }}
    >
      {mark === 'line' ? String(inLine ?? 1) : GLYPH[mark]}
    </Box>
  );
}

function CellMark({ cell }: { cell: Cell }) {
  const meta = CELL[cell.kind];
  return <Mark mark={meta.mark} tone={meta.tone} inLine={cell.inLine} />;
}

function describe(board: Board, pv: PatientView, ov: OpeningView, cell: Cell): string {
  switch (cell.kind) {
    case 'proposed':
      return 'Proposed by the snapshot: of every plan, the one that seats the most patients.';
    case 'accepted':
      return pv.fixedPairing?.placedByHand ? 'Placed by hand at the meeting.' : 'Committed to offer at the meeting.';
    case 'pre_screening':
      return 'In pre-screening for this slot.';
    case 'screening':
      return 'In screening for this slot.';
    case 'next_in_line':
      return ov.unfilled
        ? `Queued for Optimized Match. ${ov.unfilled === 1 ? 'A slot here is' : `${ov.unfilled} slots here are`} free, nobody proposed; ${cell.inLine === 1 ? 'first' : ordinal(cell.inLine ?? 1)} in line for it.`
        : `Queued for Optimized Match. Every open slot here is proposed; ${cell.inLine === 1 ? 'first' : ordinal(cell.inLine ?? 1)} in line if an offer here falls through.`;
    case 'queued':
      return ov.unfilled
        ? `Queued for Optimized Match. ${ov.unfilled === 1 ? 'A slot here is' : `${ov.unfilled} slots here are`} free, nobody proposed, and others are ahead in line; placing them here overrides the plan.`
        : 'Queued for Optimized Match. Every open slot here is proposed to others, and the plan already seats as many patients as it can; ties go to whoever entered the pool first.';
    case 'proposed_elsewhere':
    case 'committed_elsewhere':
      return `Queued for Optimized Match, but ${cell.kind === 'proposed_elsewhere' ? 'proposed' : 'committed'} for ${board.openingById[pv.decision?.openingId ?? pv.fixedPairing?.openingId ?? '']?.short ?? 'another slot'}.`;
    case 'queued_no_slot':
      return 'Queued for Optimized Match; no slot is open here right now.';
    case 'not_eligible':
    case 'none': {
      const c = placeCheck(board, pv.patient.id, ov.opening.id);
      const why = c.ok ? '' : c.reason;
      return cell.kind === 'not_eligible' ? `Queued for Optimized Match, not eligible on the last match. ${why}.` : `${why}.`;
    }
    case 'dismissed':
      return 'Dismissed by the team at this meeting.';
    case 'fits':
      return ov.unfilled
        ? 'Fits, and a slot here is free, but it is not on their queue: placing them here overrides the plan.'
        : 'Fits and a slot is open, but this slot is not on their queue.';
    case 'fits_no_slot':
      return 'Fits, but no slot is open here right now.';
  }
}

export function MatrixView() {
  const { board } = useStore();
  const ui = useBoardUi();
  const { groups } = useMemo(() => buildAgenda(board, { filter: 'all', query: '', stepsFor: 'everyone', nameOf: ui.nameOf }), [board, ui.nameOf]);
  const [open, setOpen] = useState<{ pid: string; oid: string; anchor: HTMLElement } | null>(null);
  const cols = board.openings.filter((o) => o.opening.state === 'open');

  // header groups: consecutive openings of one trial
  const heads: { trialId: string; short: string; span: number }[] = [];
  cols.forEach((ov) => {
    const last = heads[heads.length - 1];
    if (last && last.trialId === ov.trial.id) last.span += 1;
    else heads.push({ trialId: ov.trial.id, short: ov.trial.short, span: 1 });
  });

  const stickyTh = { position: 'sticky', bgcolor: 'background.paper', zIndex: 2 } as const;
  const H1 = 32;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, flex: 1, minHeight: 0 }}>
      <Row sx={{ px: 0.25, gap: 1.5 }}>
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 700 }}>
          Matrix: the agenda by open slot
        </Typography>
        <DesignNote id="SR7" />
        <Legend />
      </Row>
      {cols.length === 0 ? <Muted>No slot is open right now.</Muted> : null}
      <Box data-scroll-col="" sx={{ overflow: 'auto', flex: 1, minHeight: 0, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper' }}>
        <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 13.5, minWidth: '100%' }}>
          <thead>
            <tr>
              <Box
                component="th"
                rowSpan={2}
                scope="col"
                sx={{ ...stickyTh, top: 0, left: 0, zIndex: 3, textAlign: 'left', px: 1.5, verticalAlign: 'bottom', pb: 1, borderBottom: 1, borderRight: 1, borderColor: 'divider', minWidth: 240 }}
              >
                Patient
              </Box>
              {heads.map((g) => (
                <Box
                  component="th"
                  key={g.trialId}
                  colSpan={g.span}
                  scope="colgroup"
                  sx={{ ...stickyTh, top: 0, height: H1, px: 1, fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', borderBottom: 1, borderLeft: 1, borderColor: 'divider' }}
                >
                  {g.short}
                </Box>
              ))}
            </tr>
            <tr>
              {cols.map((ov, i) => {
                const first = i === 0 || cols[i - 1].trial.id !== ov.trial.id;
                const own = ov.opening.path[ov.opening.path.length - 1] ?? 'Whole trial';
                return (
                  <Box component="th" key={ov.opening.id} scope="col" sx={{ ...stickyTh, top: H1, px: 1, py: 0.75, borderBottom: 1, borderLeft: first ? 1 : 0, borderColor: 'divider', minWidth: 84 }}>
                    <Box sx={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.25, textAlign: 'center' }} title={ov.full}>
                      {own}
                    </Box>
                    <Box sx={{ fontSize: 12.5, color: ov.openNow ? 'text.secondary' : 'text.disabled', mt: 0.25, textAlign: 'center', fontWeight: 400 }}>{ov.openNow} open</Box>
                  </Box>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows key={g.key} group={g} cols={cols} onCell={(pid, oid, anchor) => setOpen({ pid, oid, anchor })} />
            ))}
          </tbody>
        </Box>
      </Box>
      {open ? <CellPopover {...open} onClose={() => setOpen(null)} /> : null}
    </Box>
  );
}

function GroupRows({ group: g, cols, onCell }: { group: AgendaGroup; cols: OpeningView[]; onCell: (pid: string, oid: string, anchor: HTMLElement) => void }) {
  const ui = useBoardUi();
  const teal = useTone('teal');
  const amber = useTone('amber');
  const none = !g.physicianId;
  return (
    <>
      <tr>
        <Box
          component="th"
          colSpan={cols.length + 1}
          scope="colgroup"
          sx={{ position: 'sticky', left: 0, textAlign: 'left', px: 1.5, pt: 1.25, pb: 0.5, fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: none ? amber.fg : 'text.secondary', bgcolor: none ? amber.bg : undefined, borderBottom: 1, borderColor: 'divider' }}
        >
          {g.title} · {g.items.length} patient{g.items.length === 1 ? '' : 's'}
          {g.toDecide ? ` · ${g.toDecide} to decide` : ''}
        </Box>
      </tr>
      {g.items.map((pv) => {
        const p = pv.patient;
        const rowOn = ui.patientId === p.id;
        const status = AGENDA_STATUS[pv.agenda!.status];
        return (
          <Box component="tr" key={p.id} sx={{ '&:hover td, &:hover th': { bgcolor: 'action.hover' } }}>
            <Box
              component="th"
              scope="row"
              sx={{ position: 'sticky', left: 0, zIndex: 1, p: 0, bgcolor: rowOn ? teal.bg : 'background.paper', borderBottom: 1, borderRight: 1, borderColor: 'divider', textAlign: 'left', fontWeight: 400 }}
            >
              <ButtonBase
                onClick={() => ui.selectPatient(p.id)}
                title={`Open ${ui.nameOf(p.id)} By patient`}
                sx={{ display: 'flex', width: '100%', justifyContent: 'flex-start', gap: 1, px: 1.5, py: 0.75, fontFamily: 'inherit', textAlign: 'left' }}
              >
                <Box sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600, fontSize: 14 }}>{ui.nameOf(p.id)}</Box>
                <ToneChip tone={status.tone} label={status.label} size="tiny" />
              </ButtonBase>
            </Box>
            {cols.map((ov, i) => {
              const cell = cellOf(pv, ov);
              const first = i === 0 || cols[i - 1].trial.id !== ov.trial.id;
              const label = `${ui.nameOf(p.id)} · ${ov.short}: ${CELL[cell.kind].label}${cell.inLine ? ` (${cell.inLine})` : ''}`;
              return (
                <Box component="td" key={ov.opening.id} sx={{ p: 0, borderBottom: 1, borderLeft: first ? 1 : 0, borderColor: 'divider', bgcolor: rowOn ? teal.bg : undefined }}>
                  <ButtonBase aria-label={label} title={label} onClick={(e) => onCell(p.id, ov.opening.id, e.currentTarget)} sx={{ width: '100%', minWidth: 84, height: 42, '&:hover': { bgcolor: 'action.selected' } }}>
                    <CellMark cell={cell} />
                  </ButtonBase>
                </Box>
              );
            })}
          </Box>
        );
      })}
    </>
  );
}

function Legend() {
  return (
    <Box component="ul" aria-label="Legend" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.75, m: 0, p: 0, listStyle: 'none', fontSize: 13.5, color: 'text.secondary' }}>
      {LEGEND.map((x) => (
        <Box component="li" key={x.mark} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ display: 'inline-flex', transform: 'scale(0.85)' }}>
            <Mark mark={x.mark} tone={x.tone} />
          </Box>
          {x.label}
        </Box>
      ))}
      <DesignNote id="SR22" />
    </Box>
  );
}

function CellPopover({ pid, oid, anchor, onClose }: { pid: string; oid: string; anchor: HTMLElement; onClose: () => void }) {
  const { state, board, actions } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  const pv = board.patientById[pid];
  const ov = board.openingById[oid];
  if (!pv || !ov) return null;
  const cell = cellOf(pv, ov);
  const check = placeCheck(board, pid, oid);
  const queued = pv.patient.queue.some((e) => e.openingId === oid);
  const dismissedPairing = state.pairings.find((pr) => pr.patientId === pid && pr.openingId === oid && pr.status === 'dismissed');
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const buttons: ReactNode[] = [];
  if (cell.kind === 'proposed') {
    buttons.push(
      <DecisionButton key="commit" size="small" variant="contained" onClick={run(() => act.commit({ patientId: pid, openingId: oid }))}>
        Commit to offer…
      </DecisionButton>,
      <DecisionButton key="dis" size="small" variant="outlined" color="inherit" onClick={run(() => act.dismiss({ patientId: pid, openingId: oid }))}>
        Dismiss…
      </DecisionButton>,
    );
  } else if (check.ok) {
    buttons.push(
      <DecisionButton key="place" size="small" variant="outlined" onClick={run(() => act.tryPlace(pid, oid))}>
        {check.kind === 'accept' ? 'Commit to offer…' : 'Place by hand…'}
      </DecisionButton>,
    );
  }
  const fx = pv.fixedPairing;
  if (fx && fx.openingId === oid) {
    const pending = isPendingDecision(state, fx);
    buttons.push(
      <Button key="back" size="small" variant="outlined" color="inherit" onClick={run(() => (pending ? act.undo(fx) : act.revert(fx)))}>
        {pending ? 'Undo' : 'Revert…'}
      </Button>,
    );
  }
  if (!queued && isFit(pv.matchById[oid]) && !pv.fixedPairing && pv.patient.queue.length < MAX_QUEUE && pv.patient.status !== 'not_seeking') {
    buttons.push(
      <Button key="queue" size="small" onClick={run(() => toast(actions.queue(pid, oid).message))}>
        Queue
      </Button>,
    );
  }
  if (dismissedPairing) {
    buttons.push(
      <DecisionButton key="undo" size="small" onClick={run(() => act.undo(dismissedPairing))}>
        Undo dismiss
      </DecisionButton>,
    );
  }

  return (
    <Popover
      open
      anchorEl={anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      slotProps={{ paper: { sx: { p: 1.5, maxWidth: 360, display: 'flex', flexDirection: 'column', gap: 1 } } }}
    >
      <Box sx={{ fontWeight: 700, fontSize: 15 }}>
        {ui.nameOf(pid)} → {ov.short}
      </Box>
      <Row>
        <ToneChip tone={CELL[cell.kind].tone} label={CELL[cell.kind].label} size="tiny" />
        <Muted size={13.5}>{ov.openNow} open here</Muted>
      </Row>
      <Box sx={{ fontSize: 14, lineHeight: 1.5 }}>{describe(board, pv, ov, cell)}</Box>
      {buttons.length ? <Row>{buttons}</Row> : null}
      <Row>
        <Button size="small" color="inherit" onClick={run(() => ui.selectPatient(pid))} sx={{ px: 0.5, minWidth: 0 }}>
          Open the patient
        </Button>
        <Button size="small" color="inherit" onClick={run(() => ui.openTrial(ov.trial.id, oid))} sx={{ px: 0.5, minWidth: 0 }}>
          Open the slot by trial
        </Button>
      </Row>
    </Popover>
  );
}
