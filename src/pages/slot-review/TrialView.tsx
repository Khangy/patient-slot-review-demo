import { Box, Button, Collapse, IconButton, Tooltip, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { placeCheck, type NearFutureItem, type OpeningView } from '@/domain/board';
import { isFit, openingTags, trialTags } from '@/domain/matching';
import { labelFor, member, openingOwnName } from '@/domain/names';
import { isPendingDecision, MAX_QUEUE, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { Mono, ToneChip, useTone, type ToneName } from '@/components/ui';
import { CANDIDATE } from '@/components/statusMeta';
import { DesignNote } from '@/notes/DesignNote';
import { DETAIL_HEADING_ID, useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { patientsForOpening } from './agenda';
import { CardLabel, DecisionButton, InfoTip, MoreMenu, Muted, nearFutureChip, PatientLink, RelationLine, Row, SectionLabel, TIP_SLOT, type MoreItem } from './parts';
import { CritChip, MatchChips, TagChips } from './chips';

// By trial (SR2, SR19, SR29): one trial in the detail pane, picked in the trial rail, with Trial N
// of M and previous / next like Patient N of M. The header says what the trial is about in chips
// (tumour type, biomarkers; phase and PI neutral); the long description is behind ⓘ. Each open
// cohort is one card: its chips and open count, then the PROPOSED row (the patient's name
// largest, the match chips, Commit to offer… as the one filled button, ⋯ for the rest), one line
// for who is next in line, and two folded lists: Also queued, and Fits, not queued. Opened from a
// patient (a slot name), "Back to" returns to them.

export function TrialView({ trialId, openingId }: { trialId: string; openingId: string | null }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const trial = state.trials.find((t) => t.id === trialId);
  if (!trial) return null;
  const open = board.openings.filter((o) => o.trial.id === trialId && o.opening.state === 'open');
  const soon = board.nearFuture.filter((n) => trial.openings.some((o) => o.id === n.openingId));
  const openNow = open.reduce((n, o) => n + o.openNow, 0);
  const i = ui.trialOrder.indexOf(trialId);
  const n = ui.trialOrder.length;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 240 }}>
          <Row sx={{ gap: 0.5 }}>
            <Typography component="h2" id={DETAIL_HEADING_ID} tabIndex={-1} sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.25, outline: 'none' }}>
              {trial.short}
              <Mono sx={{ ml: 1.25, fontSize: 15, fontWeight: 500, color: 'text.secondary' }}>{trial.nct}</Mono>
            </Typography>
            <InfoTip
              label={`About ${trial.short}`}
              title={
                <Box sx={{ py: 0.25 }}>
                  <Box sx={{ fontWeight: 700 }}>{trial.title}</Box>
                  <Box sx={{ mt: 0.5 }}>{trial.design}</Box>
                  <Box sx={{ mt: 0.5 }}>{trial.summary}</Box>
                </Box>
              }
            />
            <DesignNote id="SR2" />
            <DesignNote id="SR29" />
          </Row>
          <Row sx={{ mt: 0.75, gap: 0.75 }}>
            <TagChips tags={trialTags(trial)} />
            <CritChip kind="other" size="sm" label={trial.phase} />
            <CritChip kind="other" size="sm" label={`PI ${member(trial.pi).short}`} />
          </Row>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
          <Typography sx={{ fontSize: 14, color: 'text.secondary', mr: 0.5 }} aria-live="polite">
            {i >= 0 ? `Trial ${i + 1} of ${n}` : `${n} trials`}
          </Typography>
          <Tooltip title="Previous trial (K or Left arrow)">
            <span>
              <IconButton aria-label="Previous trial" disabled={i <= 0} onClick={() => ui.stepTrial(-1)} sx={{ border: 1, borderColor: 'divider' }}>
                <ChevronLeftIcon />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Next trial (J or Right arrow)">
            <span>
              <IconButton aria-label="Next trial" disabled={i < 0 || i >= n - 1} onClick={() => ui.stepTrial(1)} sx={{ border: 1, borderColor: 'divider', ml: 0.5 }}>
                <ChevronRightIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </Box>
      {ui.cameFromPatient ? (
        <Row>
          <Button size="small" variant="outlined" startIcon={<ArrowBackIcon />} onClick={ui.backToPatient}>
            Back to {ui.nameOf(ui.cameFromPatient)}
          </Button>
          <Muted size={13.5}>or Esc</Muted>
        </Row>
      ) : null}

      <Box>
        <SectionLabel sx={{ mb: 0.75 }}>
          Open now ({openNow})
          <DesignNote id="A1" />
        </SectionLabel>
        {open.length === 0 ? <Muted>No cohort of {trial.short} is open now.</Muted> : null}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {open.map((ov) => (
            <OpeningPanel key={ov.opening.id} ov={ov} focused={openingId === ov.opening.id} />
          ))}
        </Box>
      </Box>

      {soon.length ? (
        <Box>
          <SectionLabel sx={{ mb: 0.25 }}>
            Near future ({soon.length})
            <DesignNote id="SR4" />
          </SectionLabel>
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {soon.map((x) => (
              <NearFutureRow key={x.id} item={x} focused={openingId === x.openingId} />
            ))}
          </Box>
        </Box>
      ) : null}
    </Box>
  );
}

/** A row the card decides on: PROPOSED (or COMMITTED, FIRST IN LINE), the name largest, its chips, one action, ⋯. */
function DecisionRow({ label, tone, pid, oid, primary, more }: { label: string; tone: ToneName; pid: string; oid: string; primary?: ReactNode; more: MoreItem[] }) {
  const { board } = useStore();
  const ui = useBoardUi();
  return (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', columnGap: 1.25, rowGap: 0.75, py: 1, borderTop: 1, borderColor: 'divider', flexWrap: 'wrap' }}>
      <CardLabel tone={tone}>{label}</CardLabel>
      <PatientLink patientId={pid} size={20} />
      <MatchChips match={board.patientById[pid]?.matchById[oid]} size="sm" />
      <Box sx={{ flex: 1 }} />
      {primary}
      <MoreMenu size="small" label={`More for ${ui.nameOf(pid)}`} items={more} />
    </Box>
  );
}

/** A compact row in a folded list: name, a status chip, a few words, and ⋯ (Place here…, Queue, Open patient). */
function CompactRow({ pid, oid, chip, sub, queueable }: { pid: string; oid: string; chip?: { label: string; tone: ToneName }; sub?: string; queueable?: boolean }) {
  const { board, actions } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  const check = placeCheck(board, pid, oid);
  const ov = board.openingById[oid];
  const items: MoreItem[] = [];
  if (check.ok) items.push({ key: 'place', label: check.kind === 'accept' ? 'Commit to offer…' : 'Place here…', decision: true, onClick: () => act.tryPlace(pid, oid) });
  if (queueable) {
    items.push({
      key: 'queue',
      label: 'Queue',
      hint: 'For the next snapshot',
      onClick: () => {
        const r = actions.queue(pid, oid);
        toast(r.ok ? `Queued ${ui.nameOf(pid)} for ${ov.short}. The next snapshot considers them.` : r.message);
      },
    });
  }
  items.push({ key: 'open', label: 'Open patient', onClick: () => ui.selectPatient(pid) });
  return (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5, borderTop: 1, borderColor: 'divider', flexWrap: 'wrap' }}>
      <PatientLink patientId={pid} size={15} />
      {chip ? <ToneChip tone={chip.tone} label={chip.label} size="tiny" sx={{ fontSize: 12, height: 22 }} /> : null}
      {sub ? <Muted size={13.5}>{sub}</Muted> : null}
      <Box sx={{ flex: 1 }} />
      <MoreMenu size="small" label={`More for ${ui.nameOf(pid)}`} items={items} />
    </Box>
  );
}

/** "Also queued (2)": folded by default; open when the patient By trial was opened from is in it. */
function Fold({ title, count, defaultOpen, children }: { title: string; count: number; defaultOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  if (!count) return null;
  return (
    <Box>
      <Button
        size="small"
        color="inherit"
        onClick={() => setOpen((x) => !x)}
        aria-expanded={open}
        aria-controls={id}
        startIcon={<ExpandMoreIcon sx={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />}
        sx={{ px: 0.5, minWidth: 0, fontSize: 14, fontWeight: 700 }}
      >
        {title} ({count})
      </Button>
      <Collapse in={open} unmountOnExit>
        <Box component="ul" id={id} sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {children}
        </Box>
      </Collapse>
    </Box>
  );
}

function OpeningPanel({ ov, focused }: { ov: OpeningView; focused: boolean }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const teal = useTone('teal');
  const ref = useRef<HTMLElement>(null);
  const oid = ov.opening.id;
  const f = patientsForOpening(board, oid);
  const label = (x: string) => labelFor(state.trials, x);

  useEffect(() => {
    // bring the slot into view only when it starts low in the pane, so the trial header stays visible
    const el = ref.current;
    const pane = el?.closest('[data-scroll-col]');
    if (!focused || !el || !pane) return;
    const r = el.getBoundingClientRect();
    const c = pane.getBoundingClientRect();
    if (r.top > c.top + c.height * 0.55) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [focused]);

  // The patient the view was opened from: what this slot is to them.
  const sel = ui.cameFromPatient;
  const selCand = sel ? ov.candidates.find((c) => c.patientId === sel) : undefined;
  const selRel: { text: string; tone: ToneName } | undefined = !sel
    ? undefined
    : f.holding.includes(sel)
      ? { text: `${ui.nameOf(sel)}: holds a slot here`, tone: 'green' }
      : f.proposed.includes(sel)
        ? { text: `${ui.nameOf(sel)}: proposed here`, tone: 'blue' }
        : selCand
          ? { text: `${ui.nameOf(sel)}: ${CANDIDATE[selCand.status].label}`, tone: CANDIDATE[selCand.status].tone }
          : ov.fitNotQueued.includes(sel)
            ? { text: `${ui.nameOf(sel)}: fits, not queued`, tone: 'teal' }
            : undefined;

  const others = ov.candidates.filter((c) => f.queued.includes(c.patientId));
  const notEligible = ov.candidates.filter((c) => c.status === 'not_eligible');
  // a free slot: whoever is first in line takes it with Commit to offer (the snapshot's own plan)
  const firstUp = ov.unfilled > 0 ? f.nextInLine.slice(0, ov.unfilled) : [];
  const rest = f.nextInLine.filter((x) => !firstUp.includes(x));
  const alsoQueued = f.nextInLine.length + others.length + notEligible.length;
  const fits = f.fits.filter((pid) => {
    const pv = board.patientById[pid];
    return pv && isFit(pv.matchById[oid]);
  });
  const canQueue = (pid: string) => {
    const p = board.patientById[pid]?.patient;
    return !!p && p.queue.length < MAX_QUEUE && p.status !== 'not_seeking' && !p.queue.some((e) => e.openingId === oid);
  };
  const openPatient = (pid: string): MoreItem => ({ key: 'open', label: 'Open patient', onClick: () => ui.selectPatient(pid) });

  return (
    <Box
      ref={ref}
      component="section"
      aria-label={ov.full}
      sx={{
        p: 1.75,
        borderRadius: 2,
        border: '1px solid',
        borderColor: focused ? teal.solid : 'divider',
        boxShadow: focused ? `0 0 0 1px ${teal.solid}` : 'none',
        bgcolor: 'background.paper',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.75,
        scrollMarginTop: 16,
      }}
    >
      <Row sx={{ gap: 1 }}>
        <Tooltip title={ov.opening.population} describeChild slotProps={TIP_SLOT}>
          <Typography component="h3" tabIndex={0} sx={{ fontSize: 18, fontWeight: 700, cursor: 'help', outline: 'none', '&:focus-visible': { textDecoration: 'underline' } }}>
            {openingOwnName(ov.opening)}
          </Typography>
        </Tooltip>
        <TagChips tags={openingTags(oid)} size="sm" />
        <Box sx={{ flex: 1 }} />
        <Typography sx={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap' }}>
          {ov.openNow} open{ov.unfilled && ov.openNow ? ` · ${ov.unfilled} free` : ''}
        </Typography>
      </Row>
      {selRel ? <RelationLine text={selRel.text} tone={selRel.tone} /> : null}

      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {f.holding.map((pid) => {
          const pr = ov.fixed.find((x) => x.patientId === pid);
          const meta = pr ? CANDIDATE[pr.status as 'accepted' | 'pre_screening' | 'screening'] : CANDIDATE.accepted;
          const more: MoreItem[] = [];
          if (pr) {
            const pending = isPendingDecision(state, pr);
            more.push(pending ? { key: 'undo', label: 'Undo', decision: true, onClick: () => act.undo(pr) } : { key: 'revert', label: 'Revert…', onClick: () => act.revert(pr) });
          }
          more.push(openPatient(pid));
          return <DecisionRow key={pid} label={pr?.placedByHand ? 'Placed by hand' : meta.label} tone={pr?.placedByHand ? 'indigo' : meta.tone} pid={pid} oid={oid} more={more} />;
        })}
        {f.proposed.map((pid) => (
          <DecisionRow
            key={pid}
            label="Proposed"
            tone="blue"
            pid={pid}
            oid={oid}
            primary={
              <DecisionButton variant="contained" onClick={() => act.commit({ patientId: pid, openingId: oid })} aria-label={`Commit to offer: ${ui.nameOf(pid)} for ${ov.short}`}>
                Commit to offer…
              </DecisionButton>
            }
            more={[{ key: 'dismiss', label: 'Dismiss…', decision: true, onClick: () => act.dismiss({ patientId: pid, openingId: oid }) }, openPatient(pid)]}
          />
        ))}
        {firstUp.map((pid) => {
          const check = placeCheck(board, pid, oid);
          return (
            <DecisionRow
              key={pid}
              label="First in line"
              tone="teal"
              pid={pid}
              oid={oid}
              primary={
                check.ok ? (
                  <DecisionButton variant="contained" onClick={() => act.tryPlace(pid, oid)} aria-label={`${check.kind === 'accept' ? 'Commit to offer' : 'Place by hand'}: ${ui.nameOf(pid)} in ${ov.short}`}>
                    {check.kind === 'accept' ? 'Commit to offer…' : 'Place here…'}
                  </DecisionButton>
                ) : undefined
              }
              more={[openPatient(pid)]}
            />
          );
        })}
        {ov.opening.externalHolds.map((h) => (
          <Box component="li" key={h.label} sx={{ py: 0.75, borderTop: 1, borderColor: 'divider', fontSize: 14 }}>
            Held outside the meeting: {h.label}
          </Box>
        ))}
      </Box>
      {ov.unfilled && !firstUp.length ? <Box sx={{ fontSize: 15, fontWeight: 600 }}>{ov.unfilled} free · nobody in line; placing someone overrides the plan</Box> : null}
      {ov.openNow > 0 ? (
        <Muted size={15}>
          {firstUp.length ? (rest.length ? `Then in line: ${rest.map(ui.nameOf).join(', ')}` : '') : `Next in line: ${f.nextInLine.length ? f.nextInLine.map(ui.nameOf).join(', ') : 'nobody'}`}
        </Muted>
      ) : null}

      <Fold title="Also queued" count={alsoQueued} defaultOpen={!!sel && (f.nextInLine.includes(sel) || f.queued.includes(sel) || f.notEligible.includes(sel))}>
        {f.nextInLine.map((pid, k) => (
          <CompactRow key={pid} pid={pid} oid={oid} chip={{ label: `Next in line · ${k + 1}`, tone: 'amber' }} sub={board.patientById[pid]?.blocked ? 'no other open slot now' : undefined} />
        ))}
        {others.map((c) => (
          <CompactRow
            key={c.patientId}
            pid={c.patientId}
            oid={oid}
            chip={CANDIDATE[c.status]}
            sub={c.elsewhereOpeningId ? `→ ${label(c.elsewhereOpeningId)}` : c.match.result === 'pending_review' ? `fit pending review (${c.match.missing?.join(', ')})` : undefined}
          />
        ))}
        {notEligible.map((c) => {
          const chk = c.match.checks.find((x) => x.outcome === 'not_met');
          return <CompactRow key={c.patientId} pid={c.patientId} oid={oid} chip={CANDIDATE.not_eligible} sub={chk ? `${chk.label}: ${chk.patientHas}` : undefined} />;
        })}
      </Fold>
      <Fold title="Fits, not queued" count={fits.length} defaultOpen={!!sel && fits.includes(sel)}>
        {fits.map((pid) => (
          <CompactRow key={pid} pid={pid} oid={oid} sub={board.patientById[pid]?.patient.status === 'undeclared' ? 'undeclared' : undefined} queueable={canQueue(pid)} />
        ))}
      </Fold>
      {ov.watching.length ? <Muted size={13.5}>Watching for a slot: {ov.watching.map(ui.nameOf).join('; ')}</Muted> : null}
    </Box>
  );
}

function NearFutureRow({ item: n, focused }: { item: NearFutureItem; focused: boolean }) {
  const { state } = useStore();
  const ui = useBoardUi();
  const teal = useTone('teal');
  const chip = nearFutureChip(n);
  return (
    <Box component="li" sx={{ py: 1, borderBottom: 1, borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 0.25, bgcolor: focused ? teal.bg : undefined, px: focused ? 1 : 0 }}>
      <Row>
        <Box component="span" sx={{ fontWeight: 700, fontSize: 15 }}>
          {labelFor(state.trials, n.openingId)}
        </Box>
        <ToneChip tone={chip.tone} label={chip.label} size="tiny" />
        <Muted>{n.kind === 'consent' ? n.title : n.note}</Muted>
      </Row>
      {n.heldForPatientId ? <Box sx={{ fontSize: 14 }}>Held for {ui.nameOf(n.heldForPatientId)} until consent</Box> : null}
      <Box sx={{ fontSize: 14 }}>
        {n.waiting.length ? (
          <>
            <b>{n.waiting.length} waiting:</b>{' '}
            {n.waiting.map((w, i) => (
              <Box component="span" key={w.patientId}>
                {i ? ' · ' : ''}
                <PatientLink patientId={w.patientId} size={14} /> <Muted size={13.5}>({w.why})</Muted>
              </Box>
            ))}
          </>
        ) : (
          <Muted>
            {n.placedElsewhere > 0 ? `No one waiting · ${n.placedElsewhere} who fit ${n.placedElsewhere === 1 ? 'is' : 'are'} proposed or placed elsewhere now` : 'No one waiting yet'}
          </Muted>
        )}
      </Box>
    </Box>
  );
}
