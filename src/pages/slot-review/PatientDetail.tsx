import { Box, Button, ButtonBase, Collapse, IconButton, Tooltip, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import { alternativesFor, dismissReasonLabel, planPlaced, type Alternative, type Blocked, type Board, type PatientView } from '@/domain/board';
import { isCategory, isFit, type CheckResult } from '@/domain/matching';
import { fmtShort, fmtTime } from '@/domain/dates';
import { findOpening, labelFor, member } from '@/domain/names';
import { patientTags } from '@/domain/summary';
import { canSetMainPhysician, MAX_QUEUE, STATUS_LABEL, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { Mono, ToneChip, useTone, type ToneName } from '@/components/ui';
import { BLOCKED } from '@/components/statusMeta';
import { PhysicianMenu } from '@/components/PhysicianMenu';
import { DesignNote } from '@/notes/DesignNote';
import { DETAIL_HEADING_ID, useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { openingsForPatient, placeInLine } from './agenda';
import { HeldSlotCard } from './HeldSlotCard';
import { Block, CardLabel, DecisionButton, InfoTip, MoreMenu, Muted, nearFutureChip, OpeningLink, RelationLine, Row, SectionLabel, TIP_SLOT, Who, type MoreItem } from './parts';
import { checkLabel, CheckChip, CritChip, MatchChips, MoreMetChip } from './chips';

// The detail pane, By patient (SR11): one patient at a time, the reason or the decision first.
// Round 3 (SR26 to SR31): much less text, one obvious action per card, and chips that say at a
// glance what a slot is about and why the patient fits it. The proposal's Commit to offer lives
// only here, in its card, next to the one line on what it means for anyone else. After Finish
// meeting the decision buttons stay visible but disabled (SR18).

export function PatientDetail({ patientId }: { patientId: string }) {
  const { board } = useStore();
  const pv = board.patientById[patientId];
  if (!pv) return null;
  const a = pv.agenda;
  const off = a?.status === 'removing' || a?.status === 'removed' || a?.status === 'left';
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      <DetailHeader pv={pv} />
      {a?.status === 'removing' ? <RemovingCard pv={pv} /> : null}
      {a?.status === 'removed' || a?.status === 'left' ? <OffAgendaCard pv={pv} /> : null}
      {pv.dismissedHere.length && !off ? <DismissedCard pv={pv} /> : null}
      {a?.status === 'proposed' ? <ProposedCard pv={pv} /> : null}
      {a?.status === 'slot_free' ? <FreeSlotCards pv={pv} /> : null}
      {a?.status === 'not_queued' ? <NotQueuedCard pv={pv} /> : null}
      {a?.status === 'blocked' && pv.blocked ? <BlockedCard pv={pv} /> : null}
      {pv.fixedPairing ? <HeldSlotCard pv={pv} /> : null}
      {!a ? <Muted>Not on the agenda: {pv.patient.status === 'not_seeking' ? 'not seeking' : 'nothing to decide'}.</Muted> : null}
      {!pv.fixedPairing && a && !off ? <OtherSlots pv={pv} /> : null}
      {a && !off ? <NearFutureFor pv={pv} /> : null}
    </Box>
  );
}

// ── Header: who, the clinical summary as chips, main physician, ⋯ (SR31) ──

function DetailHeader({ pv }: { pv: PatientView }) {
  const { me } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const [physMenu, setPhysMenu] = useState<HTMLElement | null>(null);
  const p = pv.patient;
  const name = ui.nameOf(p.id);
  // Patient N of M counts over the frozen agenda (SR16); previous / next walk what the list shows
  const n = ui.fullOrder.indexOf(p.id);
  const m = ui.fullOrder.length;
  const i = ui.order.indexOf(p.id);
  const status = pv.agenda?.status;
  const canRemove = !!pv.agenda && status !== 'removing' && status !== 'removed' && status !== 'left';
  // the main physician chip opens the picker for those who may set it, while the meeting is open
  const canSet = canSetMainPhysician(me) && !ui.locked;
  const more: MoreItem[] = canRemove
    ? [{ key: 'remove', label: 'Remove from review…', decision: true, icon: <PersonOffOutlinedIcon fontSize="small" />, onClick: () => act.remove(p.id) }]
    : [];

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 220, display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
          <Typography
            component="h2"
            id={DETAIL_HEADING_ID}
            tabIndex={-1}
            sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.25, outline: 'none', '&:focus-visible': { textDecoration: 'underline' } }}
          >
            {name}
            <Mono sx={{ ml: 1.25, fontSize: 15, fontWeight: 500, color: 'text.secondary' }}>{ui.mrnOf(p.id)}</Mono>
          </Typography>
          <Tooltip title="Open chart">
            <IconButton component={RouterLink} to={`/patients/${p.id}?tab=options`} aria-label={`Open chart: ${name}`} size="small" sx={{ color: 'text.secondary' }}>
              <OpenInNewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
          <Typography sx={{ fontSize: 14, color: 'text.secondary', mr: 0.25 }} aria-live="polite">
            {n >= 0 ? `Patient ${n + 1} of ${m}` : `${m} on the agenda`}
          </Typography>
          <Tooltip title="Previous patient (K or Left arrow)">
            <span>
              <IconButton aria-label="Previous patient" disabled={i <= 0} onClick={() => ui.step(-1)} sx={{ border: 1, borderColor: 'divider' }}>
                <ChevronLeftIcon />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Next patient (J or Right arrow)">
            <span>
              <IconButton aria-label="Next patient" disabled={i >= ui.order.length - 1} onClick={() => ui.step(1)} sx={{ border: 1, borderColor: 'divider' }}>
                <ChevronRightIcon />
              </IconButton>
            </span>
          </Tooltip>
          <MoreMenu label={`More for ${name}`} tooltip="More" items={more} />
          {canRemove ? <DesignNote id="SR14" /> : null}
        </Box>
      </Box>

      <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }} aria-label="Clinical summary" role="group">
        {patientTags(p).map((t) => (
          <CritChip key={t.kind + t.label} kind={t.kind} label={t.label} />
        ))}
        <Box aria-hidden="true" sx={{ width: '1px', height: 20, bgcolor: 'divider', mx: 0.5 }} />
        <PhysicianChip pv={pv} canSet={canSet} onOpen={(el) => setPhysMenu(el)} />
        <DesignNote id="SR12" />
        <DesignNote id="SR31" />
      </Box>
      <PhysicianMenu
        patientId={p.id}
        patientName={name}
        anchorEl={physMenu}
        onClose={() => setPhysMenu(null)}
        meeting
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      />
    </Box>
  );
}

/** "Dr. Brennan ▾": opens the main physician picker; a plain chip for those who cannot change it. */
function PhysicianChip({ pv, canSet, onOpen }: { pv: PatientView; canSet: boolean; onOpen: (el: HTMLElement) => void }) {
  const ui = useBoardUi();
  const amber = useTone('amber');
  const teal = useTone('teal');
  const id = pv.patient.mainPhysicianId;
  const label = id ? member(id).short : 'No main physician';
  const sx = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.5,
    height: 28,
    pl: 0.875,
    pr: canSet ? 0.25 : 1,
    borderRadius: 999,
    border: '1.5px solid',
    borderColor: id ? 'divider' : amber.solid,
    bgcolor: id ? 'transparent' : amber.bg,
    color: id ? 'text.primary' : amber.fg,
    fontSize: 14,
    fontWeight: 600,
    fontFamily: 'inherit',
    whiteSpace: 'nowrap',
  } as const;
  const content = (
    <>
      {id ? <PersonOutlineIcon aria-hidden="true" sx={{ fontSize: 18 }} /> : <WarningAmberIcon aria-hidden="true" sx={{ fontSize: 18 }} />}
      {label}
      {canSet ? <ArrowDropDownIcon aria-hidden="true" sx={{ fontSize: 22 }} /> : null}
    </>
  );
  if (!canSet) {
    return (
      <Tooltip title={ui.locked ? `Main physician. ${ui.lockReason}` : 'Main physician. Physicians, admins and org owners can change it.'} describeChild slotProps={TIP_SLOT}>
        <Box component="span" tabIndex={0} aria-label={`Main physician: ${label}`} sx={{ ...sx, cursor: 'default', '&:focus-visible': { outline: `2px solid ${teal.solid}`, outlineOffset: 2 } }}>
          {content}
        </Box>
      </Tooltip>
    );
  }
  return (
    <Tooltip title={id ? 'Main physician' : 'Assign a main physician'}>
      <ButtonBase
        aria-haspopup="menu"
        aria-label={id ? `Main physician: ${label}. Change` : `Assign a main physician to ${ui.nameOf(pv.patient.id)}`}
        onClick={(e) => onOpen(e.currentTarget)}
        sx={{ ...sx, '&:hover': { borderColor: id ? 'text.secondary' : amber.fg }, '&.Mui-focusVisible': { outline: `2px solid ${teal.solid}`, outlineOffset: 2 } }}
      >
        {content}
      </ButtonBase>
    </Tooltip>
  );
}

// ── One short line for a card ───────────────────────────────────────────

function CardHead({ label, tone, children, right }: { label: string; tone: ToneName; children?: ReactNode; right?: ReactNode }) {
  return (
    <Row sx={{ gap: 1, alignItems: 'center' }}>
      <CardLabel tone={tone}>{label}</CardLabel>
      {children ? (
        <Box component="span" aria-hidden="true" sx={{ color: 'text.secondary' }}>
          ·
        </Box>
      ) : null}
      {children}
      <Box sx={{ flex: 1 }} />
      {right}
    </Row>
  );
}

// ── Remove from review, pending until Finish meeting (SR14) ─────────────

function RemovingCard({ pv }: { pv: PatientView }) {
  const { state } = useStore();
  const act = useBoardActions();
  const r = pv.removing!;
  const p = pv.patient;
  // the slots it frees for the meeting: a held slot, or the snapshot's proposal
  const freed = [
    ...state.pairings.filter((pr) => pr.patientId === p.id && pr.status !== 'dismissed').map((pr) => pr.openingId),
    ...state.snapshot.proposals.filter((x) => x.patientId === p.id).map((x) => x.openingId),
  ];
  const released = [...new Set(freed)].map((oid) => labelFor(state.trials, oid));
  const more = `Removed at ${fmtTime(r.at)} by ${member(r.by).short}. At Finish they become Not seeking, removed at the meeting${p.queue.length ? ', and their queued trials are released' : ''}. Only their main physician${p.mainPhysicianId ? ` (${member(p.mainPhysicianId).short})` : ''} can set them back.`;
  return (
    <Block tone="grey">
      <CardHead
        label="Removing at Finish"
        tone="grey"
        right={
          <DecisionButton variant="outlined" onClick={() => act.undoRemove(p.id)}>
            Undo remove
          </DecisionButton>
        }
      >
        <Box component="span" sx={{ fontSize: 15 }}>
          {released.length ? `Frees ${released.join(', ')}` : 'Not seeking once the meeting finishes'}
        </Box>
        <InfoTip title={more} label="About removing at Finish" />
      </CardHead>
    </Block>
  );
}

// ── On the frozen agenda, off it now ────────────────────────────────────

function OffAgendaCard({ pv }: { pv: PatientView }) {
  const p = pv.patient;
  const removed = pv.agenda?.status === 'removed';
  return (
    <Block tone="grey">
      <CardHead label={removed ? 'Removed at the meeting' : 'Off the agenda'} tone="grey">
        <Box component="span" sx={{ fontSize: 15 }}>
          {removed
            ? `Not seeking. Only ${p.mainPhysicianId ? member(p.mainPhysicianId).short : 'their main physician'} can set them back.`
            : `${STATUS_LABEL[p.status]} since ${fmtShort(p.statusSince)}, changed outside the meeting`}
        </Box>
      </CardHead>
    </Block>
  );
}

// ── Dismissed at this meeting (SR17) ────────────────────────────────────

function DismissedCard({ pv }: { pv: PatientView }) {
  const { state } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const only = pv.agenda?.status === 'dismissed';
  const b = pv.blocked;
  return (
    <Block tone="grey">
      {pv.dismissedHere.map((pr) => (
        <CardHead
          key={pr.id}
          label="Dismissed"
          tone="grey"
          right={
            <DecisionButton variant="outlined" onClick={() => act.undo(pr)} aria-label={`Undo the dismissal of ${ui.nameOf(pr.patientId)} for ${labelFor(state.trials, pr.openingId)}`}>
              Undo
            </DecisionButton>
          }
        >
          <Box component="span" sx={{ fontSize: 15.5, fontWeight: 600 }}>
            {labelFor(state.trials, pr.openingId)}
          </Box>
          <Muted size={15}>
            · {dismissReasonLabel(pr.dismissReason)}
            {pr.dismissNote ? `: ${pr.dismissNote}` : ''}
          </Muted>
          <DesignNote id="SR17" />
        </CardHead>
      ))}
      {only && b ? <Box sx={{ fontSize: 15 }}>No other slot now{inLineText(b, state.trials) ? ` · ${inLineText(b, state.trials)}` : ''}</Box> : null}
      {only ? <BlockedActions pv={pv} /> : null}
    </Block>
  );
}

/** "First in line: Trial A › Cohort 1, Trial B › Cohort 1" (and "2nd in line: …"). */
function inLineText(b: Blocked, trials: Parameters<typeof labelFor>[0]): string {
  const lines = b.inLineAll ?? [];
  if (!lines.length) return '';
  const by = new Map<number, string[]>();
  lines.forEach((x) => by.set(x.n, [...(by.get(x.n) ?? []), labelFor(trials, x.openingId)]));
  return [...by.entries()]
    .sort(([a], [c]) => a - c)
    .map(([k, names]) => `${k === 1 ? 'First' : placeInLine(k)} in line: ${names.join(', ')}`)
    .join(' · ');
}

// ── The proposal: one card, one obvious action (SR27) ───────────────────

function ProposedCard({ pv }: { pv: PatientView }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const oid = pv.decision!.openingId;
  const ov = board.openingById[oid];
  const pid = pv.patient.id;
  const line = ov.nextInLine.filter((x) => x !== pid);
  const waiting = ov.blocks.filter((x) => x !== pid);
  const target = { patientId: pid, openingId: oid };
  const plan = planPlaced(state, board);
  return (
    <Block tone="blue">
      <CardHead label="Proposed" tone="blue" right={<Typography sx={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap' }}>{ov.openNow} open</Typography>}>
        <OpeningLink openingId={oid} full size={19} />
        <DesignNote id="A5" />
      </CardHead>
      <Row sx={{ gap: 0.75 }}>
        <MatchChips match={pv.matchById[oid]} />
        <InfoTip
          label="Why this patient"
          title={`Everyone who is queued and fits counts the same. This plan gives the most patients a slot (${plan.placed} of ${plan.openSlots} open slots).`}
        />
        <DesignNote id="SR26" />
        <DesignNote id="SR27" />
      </Row>
      <OthersLine waiting={waiting} line={line} />
      <Row sx={{ justifyContent: 'flex-end', gap: 1 }}>
        <DecisionButton color="inherit" onClick={() => act.dismiss(target)} aria-label={`Dismiss ${ui.nameOf(pid)} for ${ov.short}`}>
          Dismiss…
        </DecisionButton>
        <DecisionButton variant="contained" onClick={() => act.commit(target)} aria-label={`Commit to offer: ${ui.nameOf(pid)} for ${ov.short}`}>
          Commit to offer…
        </DecisionButton>
      </Row>
    </Block>
  );
}

/**
 * What the decision means for anyone else, in one line (SR27): a warning only when someone else
 * stays without a slot; otherwise who is next in line, or "Nobody else waiting", quietly.
 */
function OthersLine({ waiting, line }: { waiting: string[]; line: string[] }) {
  const ui = useBoardUi();
  const amber = useTone('amber');
  if (waiting.length) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, fontSize: 16.5, lineHeight: 1.45 }}>
        <WarningAmberIcon aria-label="Warning" sx={{ color: amber.solid, fontSize: 21, mt: '1px' }} />
        <Box component="span">
          {waiting.map((w, k) => {
            const at = line.indexOf(w);
            return (
              <Box component="span" key={w}>
                {k ? '; ' : ''}
                <Who>{ui.nameOf(w)}</Who> stays without a slot{at >= 0 ? ` · ${placeInLine(at + 1)} in line` : ''}
              </Box>
            );
          })}
        </Box>
      </Box>
    );
  }
  return <Muted size={15}>{line.length ? `Next in line: ${line.map(ui.nameOf).join(', ')}` : 'Nobody else waiting'}</Muted>;
}

// ── A slot the meeting freed (frozen snapshot) ──────────────────────────

function FreeSlotCards({ pv }: { pv: PatientView }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const pid = pv.patient.id;
  const ids = pv.agenda!.freeOpeningIds;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      {ids.map((oid) => {
        const ov = board.openingById[oid];
        const line = ov.nextInLine;
        const n = line.indexOf(pid);
        const first = n >= 0 && n < ov.unfilled;
        // why nobody is proposed here any more
        const gone = state.snapshot.proposals.filter((x) => x.openingId === oid && !ov.proposed.includes(x.patientId)).map((x) => x.patientId);
        const why = gone.map((g) => {
          const gv = board.patientById[g];
          if (state.pairings.some((pr) => pr.patientId === g && pr.openingId === oid && pr.status === 'dismissed')) return `${ui.nameOf(g)}'s proposal here was dismissed.`;
          if (gv?.removing) return `${ui.nameOf(g)} is removing from the review.`;
          if (gv?.fixedPairing) return `${ui.nameOf(g)} took ${labelFor(state.trials, gv.fixedPairing.openingId)} instead.`;
          if (gv?.patient.status === 'not_seeking') return `${ui.nameOf(g)} left the review.`;
          return `${ui.nameOf(g)}'s proposal no longer applies.`;
        });
        const whyText = `${why.length ? why.join(' ') : 'Nobody was proposed for this slot in the snapshot.'} The snapshot stays fixed until the meeting finishes; the next one plans this slot again if nobody takes it now.`;
        const passedOver = !first && line[0] && line[0] !== pid ? line[0] : null;
        return (
          <Block key={oid} tone="teal">
            <CardHead label="Free slot" tone="teal" right={<Typography sx={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap' }}>{ov.unfilled} free</Typography>}>
              <OpeningLink openingId={oid} full size={19} />
              <InfoTip title={whyText} label="Why this slot is free" />
              <DesignNote id="SR13" />
            </CardHead>
            <MatchChips match={pv.matchById[oid]} />
            {passedOver && ov.unfilled === 1 ? (
              <OthersLine waiting={[passedOver]} line={line} />
            ) : (
              <Muted size={15}>
                {first
                  ? `${placeInLine(n + 1).replace(/^f/, 'F')} in line from the ${fmtTime(state.snapshot.at)} snapshot`
                  : passedOver
                    ? `${ui.nameOf(passedOver)} is first in line; another slot stays free`
                    : 'Nobody else in line'}
              </Muted>
            )}
            <Row sx={{ justifyContent: 'flex-end' }}>
              <DecisionButton
                variant="contained"
                onClick={() => act.tryPlace(pid, oid)}
                aria-label={`${first ? 'Commit to offer' : 'Place by hand'}: ${ui.nameOf(pid)} in ${ov.short}`}
              >
                {first ? 'Commit to offer…' : 'Place by hand…'}
              </DecisionButton>
            </Row>
          </Block>
        );
      })}
    </Box>
  );
}

// ── Seeking, nothing queued, open slots fit ─────────────────────────────

function NotQueuedCard({ pv }: { pv: PatientView }) {
  const n = pv.possibleNow.length;
  return (
    <Block dashed>
      <CardHead label="Not queued" tone="grey">
        <Box component="span" sx={{ fontSize: 15.5, fontWeight: 600 }}>
          Fits {n} open slot{n === 1 ? '' : 's'}
        </Box>
        <Muted size={15}>· queue one below, or place by hand</Muted>
      </CardHead>
    </Block>
  );
}

// ── Blocked: the reason first, as a chip, then what still fits (SR26) ───

/** The failing reason in a few words: "All slots proposed to others", "Stage IIIC (needs IV)". */
function blockedChip(pv: PatientView, b: Blocked): { label: string; tone: 'red' | 'amber' | 'grey' } {
  const tone = BLOCKED[b.reason].tone as 'red' | 'amber' | 'grey';
  switch (b.reason) {
    case 'seats_taken':
      return { label: 'All slots proposed to others', tone };
    case 'no_slot_in_opening':
      return { label: 'No open slot now', tone };
    case 'no_longer_eligible': {
      const chk = b.openingIds.map((oid) => pv.matchById[oid]?.checks.find((c) => c.outcome === 'not_met')).find(Boolean);
      return { label: chk ? checkLabel(chk) : 'No longer eligible', tone };
    }
    case 'dismissed':
      return { label: b.short, tone };
    case 'nothing_fits':
      return { label: 'Nothing fits now', tone };
  }
}

/** The checks a patient meets across several slots, each once: category chips, and the rest. */
function metAcross(pv: PatientView, openingIds: string[]): { cat: CheckResult[]; other: CheckResult[] } {
  const seen = new Set<string>();
  const met: CheckResult[] = [];
  for (const oid of openingIds) {
    for (const c of pv.matchById[oid]?.checks ?? []) {
      if (c.outcome !== 'met' || seen.has(c.short)) continue;
      seen.add(c.short);
      met.push(c);
    }
  }
  return { cat: met.filter((c) => isCategory(c.kind)), other: met.filter((c) => !isCategory(c.kind)) };
}

function BlockedCard({ pv }: { pv: PatientView }) {
  const { state } = useStore();
  const ui = useBoardUi();
  const [more, setMore] = useState(false);
  const b = pv.blocked!;
  const tone: ToneName = BLOCKED[b.reason].tone;
  const reason = blockedChip(pv, b);
  const { cat, other } = metAcross(pv, b.openingIds);
  const inLine = inLineText(b, state.trials);
  const moreId = `blocked-more-${pv.patient.id}`;
  return (
    <Block tone={tone}>
      <CardHead label="Blocked" tone={tone} right={<DesignNote id="A4" />} />
      <Row sx={{ gap: 0.75 }}>
        <CritChip kind="other" state="not_met" tone={reason.tone} label={reason.label} tip={b.headline} focusable />
        {cat.map((c) => (
          <CheckChip key={c.short} check={c} />
        ))}
        <MoreMetChip checks={other} />
      </Row>
      {inLine ? <Box sx={{ fontSize: 15.5, fontWeight: 600 }}>{inLine}</Box> : null}
      <Box>
        <Button
          size="small"
          color="inherit"
          onClick={() => setMore((x) => !x)}
          aria-expanded={more}
          aria-controls={moreId}
          endIcon={<ExpandMoreIcon sx={{ transform: more ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />}
          sx={{ px: 0.5, minWidth: 0, color: 'text.secondary' }}
        >
          {more ? 'Less' : 'More'}
        </Button>
        <Collapse in={more} unmountOnExit>
          <Box id={moreId} sx={{ fontSize: 14.5, lineHeight: 1.55, pt: 0.25 }}>
            {b.detail}
            {b.aheadIds?.length ? ` Proposed there: ${b.aheadIds.map(ui.nameOf).join('; ')}.` : ''}
          </Box>
        </Collapse>
      </Box>
      <BlockedActions pv={pv} />
    </Block>
  );
}

/** What the room can do for a patient with no slot: queue an open slot that fits, watch, see the slot. */
function BlockedActions({ pv }: { pv: PatientView }) {
  const { state, actions } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  const navigate = useNavigate();
  const b = pv.blocked;
  if (!b) return null;
  const label = (oid: string) => labelFor(state.trials, oid);
  const pid = pv.patient.id;
  const first = b.openingIds[0];
  const watching = !!first && pv.patient.watches.some((w) => w.reason === 'slot' && w.openingId === first);
  const seeSlot = (oid: string) => {
    const f = findOpening(state.trials, oid);
    if (f) ui.openTrial(f.trial.id, oid);
  };
  return (
    <Row sx={{ gap: 1 }}>
      {b.hintOpeningIds.map((oid, k) => (
        <Tooltip key={oid} title="Open now, and they fit">
          <Button
            variant={k === 0 ? 'contained' : 'outlined'}
            onClick={() => {
              const r = actions.queue(pid, oid);
              toast(r.ok ? `Queued ${ui.nameOf(pid)} for ${label(oid)}. The next snapshot considers them; the room can still place them by hand now.` : r.message);
            }}
          >
            Queue for {label(oid)}
          </Button>
        </Tooltip>
      ))}
      {b.reason === 'no_slot_in_opening' && first ? (
        <Button
          variant="outlined"
          disabled={watching}
          onClick={() => {
            const f = findOpening(state.trials, first);
            if (!f) return;
            actions.addWatch(pid, { trialId: f.trial.id, openingId: first, reason: 'slot', reviewEveryDays: 30 });
            toast(`${ui.nameOf(pid)} is watching ${label(first)} for a slot.`);
          }}
        >
          {watching ? 'Watching for a slot' : 'Watch for a slot'}
        </Button>
      ) : null}
      {(b.reason === 'no_slot_in_opening' || b.reason === 'seats_taken') && first ? (
        <Button variant="outlined" color="inherit" onClick={() => seeSlot(first)}>
          See the slot
        </Button>
      ) : null}
      {b.reason === 'no_longer_eligible' ? (
        <Button variant="outlined" onClick={() => navigate(`/patients/${pid}?tab=options`)}>
          Review the queue
        </Button>
      ) : null}
      {b.reason === 'dismissed' && b.pairing && !pv.dismissedHere.some((pr) => pr.id === b.pairing!.id) ? (
        <DecisionButton variant="outlined" onClick={() => act.undo(b.pairing!)}>
          Undo dismiss
        </DecisionButton>
      ) : null}
    </Row>
  );
}

// ── Every other open slot: one row each, the cost on a chip (SR28) ──────

/** What a slot is to the patient, in a few words: "Fits · not queued", "Queued · first in line". */
function slotStatus(pv: PatientView, oid: string, board: Board): string {
  const ov = board.openingById[oid];
  const queued = pv.patient.queue.some((e) => e.openingId === oid);
  const cand = ov.candidates.find((c) => c.patientId === pv.patient.id);
  const full = ov.openNow ? '' : ' · full';
  if (cand?.status === 'dismissed') return 'Dismissed';
  if (cand?.status === 'not_eligible') return 'Queued · not eligible';
  if (queued) return `Queued${cand?.status === 'next_in_line' ? ` · ${placeInLine(cand.inLine ?? 1)} in line` : ''}${full}`;
  return `Fits · not queued${full}`;
}

const pronoun = (pv?: PatientView) => (pv?.patient.sex === 'M' ? 'his' : pv?.patient.sex === 'F' ? 'her' : 'their');

/** The cost chip: "⚠ Nair loses her slot", "Frees Trial B", or nobody loses one. The sentence is its tooltip. */
function CostChip({ alt, pv }: { alt: Alternative; pv: PatientView }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const who = ui.nameOf(pv.patient.id);
  const frees = alt.frees ? ` It frees ${labelFor(state.trials, alt.frees)}.` : '';
  const sentence = alt.strands.length
    ? `Placing ${who} here leaves ${alt.strands.map(ui.nameOf).join(' and ')} without a slot.${frees}`
    : `Placing ${who} here costs no one a slot.${frees}`;
  if (alt.strands.length) {
    const s = alt.strands[0];
    const label = alt.strands.length === 1 ? `${ui.shortOf(s)} loses ${pronoun(board.patientById[s])} slot` : `${alt.strands.length} patients lose a slot`;
    return <CritChip kind="other" size="sm" tone="red" glyph="⚠" label={label} tip={sentence} focusable />;
  }
  const label = alt.frees ? `Frees ${board.openingById[alt.frees]?.trial.short ?? labelFor(state.trials, alt.frees)}` : 'No one loses a slot';
  return <CritChip kind="other" size="sm" tone="grey" glyph="" label={label} tip={sentence} focusable />;
}

function OtherSlots({ pv }: { pv: PatientView }) {
  const { state, board, actions, me, now } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  const pid = pv.patient.id;
  const { queued, fits } = openingsForPatient(board, pid);
  const free = pv.agenda?.freeOpeningIds ?? [];
  const rows = [...queued, ...fits].filter((oid) => !free.includes(oid));
  const alts = useMemo(() => Object.fromEntries(alternativesFor(state, board, pid, me.id, now()).map((x) => [x.openingId, x])) as Record<string, Alternative>, [state, board, pid, me.id, now]);
  const canQueue = (oid: string) =>
    !pv.patient.queue.some((e) => e.openingId === oid) && isFit(pv.matchById[oid]) && pv.patient.queue.length < MAX_QUEUE && pv.patient.status !== 'not_seeking';
  const who = ui.nameOf(pid);
  return (
    <Box>
      <SectionLabel sx={{ mb: 0.25 }}>
        Other slots ({rows.length})
        <DesignNote id="SR5" />
        <DesignNote id="SR28" />
      </SectionLabel>
      {rows.length === 0 ? <Muted>No other open slot fits them now.</Muted> : null}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rows.map((oid) => {
          const ov = board.openingById[oid];
          const alt = alts[oid];
          const items: MoreItem[] = [];
          if (canQueue(oid)) {
            items.push({
              key: 'queue',
              label: 'Queue',
              hint: 'For the next snapshot',
              onClick: () => {
                const r = actions.queue(pid, oid);
                toast(r.ok ? `Queued ${who} for ${ov.short}. The next snapshot considers them.` : r.message);
              },
            });
          }
          if (alt) {
            items.push({ key: 'place', label: alt.kind === 'accept' ? 'Commit to offer…' : 'Place here…', decision: true, onClick: () => act.tryPlace(pid, oid) });
          }
          return (
            <Box component="li" key={oid} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1, borderBottom: 1, borderColor: 'divider', flexWrap: 'wrap' }}>
              <OpeningLink openingId={oid} size={15.5} />
              <MatchChips match={pv.matchById[oid]} size="sm" more={false} />
              <Muted size={13.5} sx={{ whiteSpace: 'nowrap' }}>
                {slotStatus(pv, oid, board)}
              </Muted>
              <Box sx={{ flex: 1 }} />
              {alt ? <CostChip alt={alt} pv={pv} /> : null}
              <MoreMenu size="small" label={`More for ${ov.short}`} items={items} />
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

// ── Near future: what may open for them (hidden when nothing does) ──────

const WHY: Record<string, string> = { queued: 'Queued for Optimized Match', watching: 'Watching for a slot', fits: 'Fits, not queued' };

function NearFutureFor({ pv }: { pv: PatientView }) {
  const { board } = useStore();
  const pid = pv.patient.id;
  const items = board.nearFuture.filter((n) => n.heldForPatientId === pid || n.waiting.some((w) => w.patientId === pid));
  if (items.length === 0) return null;
  return (
    <Box>
      <SectionLabel sx={{ mb: 0.25 }}>
        Near future ({items.length})
        <DesignNote id="SR4" />
      </SectionLabel>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {items.map((n) => {
          const why = n.heldForPatientId === pid ? 'Held for them until consent' : WHY[n.waiting.find((w) => w.patientId === pid)!.why];
          const chip = nearFutureChip(n);
          return (
            <Box component="li" key={n.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 1, borderBottom: 1, borderColor: 'divider', flexWrap: 'wrap' }}>
              <OpeningLink openingId={n.openingId} size={15} bold={false} />
              <ToneChip tone={chip.tone} label={chip.label} size="tiny" />
              <Muted>{n.kind === 'consent' ? n.title : n.note}</Muted>
              <Box sx={{ flex: 1 }} />
              <RelationLine text={why} tone="grey" />
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
