import { Box, Button, ButtonBase, IconButton, Tooltip, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import { dismissReasonLabel, placeCheck, type PatientView } from '@/domain/board';
import { fmtShort, fmtTime, fmtWeekday } from '@/domain/dates';
import { labelFor, member } from '@/domain/names';
import { clinicalLine } from '@/domain/summary';
import { canSetMainPhysician, defaultPlan, MAX_QUEUE, STATUS_LABEL, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { Mono, useTone } from '@/components/ui';
import { PhysicianMenu } from '@/components/PhysicianMenu';
import { DesignNote } from '@/notes/DesignNote';
import { DETAIL_HEADING_ID, useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { StepsPanel } from './StepsPanel';
import { CriteriaLine } from './criteria';
import { FLEXIBLE_NOTE, StageStepper, useConsequences, WhyBox, WhyNot } from './cards';
import { holdersOf, otherSlotsFor, pronoun, slotWord, whyAlternate, whyRecommended } from './reasons';
import { Badge, Card, DecisionButton, expiryText, MoreMenu, Muted, Pager, Row, SectionLabel, SlotLink, slotsText, type MoreItem } from './parts';

// The detail pane, By Patient (the boss's Dec 10 mockups): who the patient is in one line, the
// five-stage stepper, one card for the slot the plan gives them (or why they have none) with the
// reason in plain sentences, then every other open slot they fit with what matching them there
// would do to everyone else. After Finish the decision buttons stay visible but disabled (SR18).

export function PatientDetail({ patientId }: { patientId: string }) {
  const { board } = useStore();
  const pv = board.patientById[patientId];
  if (!pv) return null;
  const g = pv.group;
  const fx = pv.fixedPairing;
  const pendingFx = fx && board.isPending(fx);
  const inPlay = !!pv.agenda && g !== 'leaving' && g !== 'removed' && g !== 'left';
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <DetailHeader pv={pv} />
      {pv.stage !== undefined ? (
        <Row sx={{ gap: 0.5 }}>
          <StageStepper stage={pv.stage} />
          <DesignNote id="SR35" />
        </Row>
      ) : null}
      {g === 'leaving' ? <LeavingCard pv={pv} /> : null}
      {g === 'removed' || g === 'left' ? <OffListCard pv={pv} /> : null}
      {pv.dismissedHere.length && inPlay ? <DeclinedCard pv={pv} /> : null}
      {inPlay && pv.rec && !fx ? <MatchCard pv={pv} openingId={pv.rec.openingId} /> : null}
      {fx && g !== 'leaving' ? <MatchCard pv={pv} openingId={fx.openingId} /> : null}
      {fx && !pendingFx && g !== 'leaving' ? <StepsPanel pv={pv} /> : null}
      {g === 'alternate' ? <AlternateCard pv={pv} /> : null}
      {g === 'no_slot' ? <NoSlotCard pv={pv} /> : null}
      {g === 'other_fit' ? <OtherFitCard pv={pv} /> : null}
      {!pv.agenda ? <Muted>Not on this week's list: {pv.patient.status === 'not_seeking' ? 'not seeking' : 'nothing to discuss'}.</Muted> : null}
      {inPlay && (!fx || pendingFx) ? <OtherSlots pv={pv} /> : null}
    </Box>
  );
}

// ── Header: name, MRN, Patient N of M; the clinical line with the main physician ──

function DetailHeader({ pv }: { pv: PatientView }) {
  const { me } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const amber = useTone('amber');
  const [physMenu, setPhysMenu] = useState<HTMLElement | null>(null);
  const p = pv.patient;
  const name = ui.nameOf(p.id);
  // Patient N of M counts over the frozen walk order (SR16, SR44); previous / next walk what the list shows
  const n = ui.fullOrder.indexOf(p.id);
  const i = ui.order.indexOf(p.id);
  const g = pv.group;
  const canRemove = !!pv.agenda && g !== 'leaving' && g !== 'removed' && g !== 'left';
  const canSet = canSetMainPhysician(me) && !ui.locked;
  const more: MoreItem[] = canRemove
    ? [{ key: 'remove', label: 'Remove from review…', decision: true, icon: <PersonOffOutlinedIcon fontSize="small" />, onClick: () => act.remove(p.id) }]
    : [];
  const physician = p.mainPhysicianId ? member(p.mainPhysicianId).short : 'No physician assigned';
  const none = !p.mainPhysicianId;

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 220, display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
          <Typography
            component="h2"
            id={DETAIL_HEADING_ID}
            tabIndex={-1}
            sx={{ fontSize: 26, fontWeight: 700, lineHeight: 1.25, outline: 'none', '&:focus-visible': { textDecoration: 'underline' } }}
          >
            {name}
            <Mono sx={{ ml: 1.25, fontSize: 15, fontWeight: 500, color: 'text.secondary' }}>MRN {ui.mrnOf(p.id)}</Mono>
          </Typography>
          <Tooltip title="Open chart">
            <IconButton component={RouterLink} to={`/patients/${p.id}?tab=options`} aria-label={`Open chart: ${name}`} size="small" sx={{ color: 'text.secondary' }}>
              <OpenInNewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
        <Pager
          label="Patient"
          n={n}
          of={ui.fullOrder.length}
          prevLabel="Previous patient"
          nextLabel="Next patient"
          onStep={ui.step}
          canPrev={i > 0}
          canNext={i >= 0 && i < ui.order.length - 1}
        />
        <MoreMenu label={`More for ${name}`} tooltip="More" items={more} />
        {canRemove ? <DesignNote id="SR14" /> : null}
      </Box>
      <Box sx={{ mt: 0.5, fontSize: 16, color: 'text.secondary', display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 0.75 }}>
        <span>{clinicalLine(p)}</span>
        <span aria-hidden="true">·</span>
        {canSet ? (
          <Tooltip title={none ? 'Assign a main physician' : 'Main physician: change'}>
            <ButtonBase
              aria-haspopup="menu"
              aria-label={none ? `Assign a main physician to ${name}` : `Main physician: ${physician}. Change`}
              onClick={(e) => setPhysMenu(e.currentTarget)}
              sx={{
                fontFamily: 'inherit',
                fontSize: 16,
                fontWeight: none ? 700 : 600,
                color: none ? amber.fg : 'text.primary',
                borderRadius: 1,
                px: 0.5,
                mx: -0.5,
                '&:hover': { bgcolor: 'action.hover' },
                '&.Mui-focusVisible': { outline: `2px solid ${amber.solid}` },
              }}
            >
              {physician}
              <ArrowDropDownIcon aria-hidden="true" sx={{ fontSize: 22 }} />
            </ButtonBase>
          </Tooltip>
        ) : (
          <Box component="span" sx={{ fontWeight: 600, color: none ? amber.fg : 'text.primary' }}>
            {physician}
          </Box>
        )}
        <DesignNote id="SR12" />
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

// ── The slot the plan gives them: recommended, provisionally matched or confirmed ──

function MatchCard({ pv, openingId }: { pv: PatientView; openingId: string }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const ov = board.openingById[openingId];
  const pid = pv.patient.id;
  const name = ui.nameOf(pid);
  const fx = pv.fixedPairing?.openingId === openingId ? pv.fixedPairing : undefined;
  const pending = !!fx && board.isPending(fx);
  const atThisMeeting = pv.agenda?.status === 'committed_now' || pv.agenda?.status === 'placed_now';
  const kind = !fx ? 'recommended' : pending ? 'provisional' : fx.status === 'pre_screening' ? 'accepted' : fx.status === 'screening' ? 'screening' : 'confirmed';
  const meta = {
    recommended: { tone: 'blue', badge: `Recommended for ${name}`, filled: false },
    provisional: { tone: 'amber', badge: 'Slot Provisionally Matched', filled: true },
    confirmed: { tone: 'green', badge: 'Confirmed', filled: true },
    accepted: { tone: 'purple', badge: 'Patient Accepted', filled: true },
    screening: { tone: 'indigo', badge: 'Screening', filled: true },
  }[kind] as { tone: 'blue' | 'amber' | 'green' | 'purple' | 'indigo'; badge: string; filled: boolean };
  const why = whyRecommended({ board, state, nameOf: ui.nameOf }, pid, openingId, 'patient');
  const expires = ov.opening.expiresOn;
  const plan = defaultPlan();
  const consent = fx?.steps.find((s) => s.kind === 'consent_call');
  const labs = fx?.steps.find((s) => s.kind === 'prescreen_labs');
  const showWhy = kind === 'recommended' || kind === 'provisional' || atThisMeeting;
  return (
    <Card tone={meta.tone}>
      <Row sx={{ gap: 1.25, alignItems: 'baseline' }}>
        <SlotLink openingId={openingId} size={20} />
        <Muted size={15.5}>{slotsText(ov)}</Muted>
        {expires && kind === 'recommended' ? <ExpiryNote on={expires} /> : null}
        <Box sx={{ flex: 1 }} />
        <Box sx={{ alignSelf: 'center', display: 'flex', alignItems: 'center' }}>
          <Badge label={meta.badge} tone={meta.tone} filled={meta.filled} />
          <DesignNote id="SR37" />
        </Box>
      </Row>
      <CriteriaLine match={pv.matchById[openingId]} title={`${ov.short}: criteria for ${name}`} />
      {showWhy ? <WhyBox title={why.title} why={why.why} alternates={why.alternates} /> : null}
      {kind === 'provisional' ? (
        <Muted size={14.5}>
          After Confirm Matches: consent call by {member(consent?.assignee ?? plan.consentBy).short}, due {fmtWeekday(consent?.due ?? plan.consentDue)}; labs by{' '}
          {member(labs?.assignee ?? plan.labsBy).short} after consent.
        </Muted>
      ) : null}
      {kind === 'recommended' || kind === 'provisional' ? (
        <Row sx={{ gap: 1, pt: 0.5, borderTop: 1, borderColor: 'divider' }}>
          <Muted size={13.5} sx={{ flex: 1, minWidth: 220, pt: 0.5 }}>
            {ui.locked ? 'The meeting finished: this recommendation stays until the next snapshot.' : FLEXIBLE_NOTE}
          </Muted>
          {kind === 'recommended' ? (
            <>
              <DecisionButton variant="outlined" color="inherit" onClick={() => act.decline({ patientId: pid, openingId })} aria-label={`Decline Recommendation: ${name} for ${ov.short}`}>
                Decline Recommendation
              </DecisionButton>
              <DecisionButton variant="contained" color="warning" onClick={() => act.match({ patientId: pid, openingId })} aria-label={`Provisionally Match ${name} to ${ov.short}`}>
                Provisionally Match
              </DecisionButton>
              <DesignNote id="SR40" />
            </>
          ) : (
            <DecisionButton variant="outlined" color="inherit" onClick={() => act.undo(fx!)} aria-label={`Remove Match: ${name} from ${ov.short}`}>
              Remove Match
            </DecisionButton>
          )}
        </Row>
      ) : null}
    </Card>
  );
}

function ExpiryNote({ on }: { on: string }) {
  const orange = useTone('orange');
  return (
    <Box component="span" sx={{ fontSize: 15, fontWeight: 600, color: orange.fg }}>
      Expires {expiryText(on)}
    </Box>
  );
}

// ── Remove from review, pending until Finish (SR14) ─────────────────────

function LeavingCard({ pv }: { pv: PatientView }) {
  const { state } = useStore();
  const act = useBoardActions();
  const r = pv.removing!;
  const p = pv.patient;
  const freed = [
    ...state.pairings.filter((pr) => pr.patientId === p.id && pr.status !== 'dismissed').map((pr) => pr.openingId),
    ...state.snapshot.proposals.filter((x) => x.patientId === p.id).map((x) => x.openingId),
  ];
  const released = [...new Set(freed)].map((oid) => labelFor(state.trials, oid));
  return (
    <Card tone="grey">
      <Row sx={{ gap: 1 }}>
        <Box sx={{ fontSize: 17, fontWeight: 700, flex: 1, minWidth: 220 }}>Leaving the review at Finish</Box>
        <DecisionButton variant="outlined" color="inherit" onClick={() => act.undoRemove(p.id)}>
          Undo remove
        </DecisionButton>
      </Row>
      <Box sx={{ fontSize: 15.5, lineHeight: 1.55 }}>
        {released.length ? `This frees ${released.join(', ')} for the meeting. ` : ''}
        Removed at {fmtTime(r.at)} by {member(r.by).short}. At Finish they become Not seeking, removed at the meeting{p.queue.length ? ', and their queued trials are released' : ''}.
        Only their main physician{p.mainPhysicianId ? ` (${member(p.mainPhysicianId).short})` : ''} can set them back.
      </Box>
    </Card>
  );
}

function OffListCard({ pv }: { pv: PatientView }) {
  const p = pv.patient;
  const removed = pv.group === 'removed';
  return (
    <Card tone="grey">
      <Box sx={{ fontSize: 17, fontWeight: 700 }}>{removed ? 'Removed at the meeting' : 'Off the list'}</Box>
      <Box sx={{ fontSize: 15.5 }}>
        {removed
          ? `Not seeking. Only ${p.mainPhysicianId ? member(p.mainPhysicianId).short : 'their main physician'} can set them back.`
          : `${STATUS_LABEL[p.status]} since ${fmtShort(p.statusSince)}, changed outside the meeting.`}
      </Box>
    </Card>
  );
}

// ── A recommendation declined at this meeting (SR17) ────────────────────

function DeclinedCard({ pv }: { pv: PatientView }) {
  const { state } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  return (
    <Card tone="grey">
      {pv.dismissedHere.map((pr) => (
        <Row key={pr.id} sx={{ gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 220, fontSize: 16 }}>
            <Box component="b">Recommendation declined</Box> · {labelFor(state.trials, pr.openingId)} · {dismissReasonLabel(pr.dismissReason)}
            {pr.dismissNote ? `: ${pr.dismissNote}` : ''}
          </Box>
          <DecisionButton variant="outlined" color="inherit" onClick={() => act.undo(pr)} aria-label={`Undo the decline of ${ui.nameOf(pr.patientId)} for ${labelFor(state.trials, pr.openingId)}`}>
            Undo decline
          </DecisionButton>
        </Row>
      ))}
      <DesignNote id="SR17" />
    </Card>
  );
}

// ── No slot this week: an alternate, nothing open that fits, or not in the plan ──

function AlternateCard({ pv }: { pv: PatientView }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const same = pv.lines.every((l) => l.n === pv.lines[0]?.n);
  const title = pv.lines.length
    ? same
      ? `${pv.lines[0].n === 1 ? '1st' : pv.lines[0].n === 2 ? '2nd' : `${pv.lines[0].n}th`} alternate · ${[...new Set(pv.lines.map((l) => slotWord(board, l.openingId)))].join(', ')}`
      : 'Alternate'
    : 'Slot given to another patient';
  return (
    <Card tone="grey">
      <Box sx={{ fontSize: 18, fontWeight: 700 }}>{title}</Box>
      <WhyBox title="Why no slot" why={whyAlternate({ board, state, nameOf: ui.nameOf }, pv.patient.id)} />
    </Card>
  );
}

function NoSlotCard({ pv }: { pv: PatientView }) {
  const { state, board, actions } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const navigate = useNavigate();
  const b = pv.blocked;
  const pid = pv.patient.id;
  const later = b?.openingIds ?? [];
  const first = later[0];
  const ov = first ? board.openingById[first] : undefined;
  const watching = !!first && pv.patient.watches.find((w) => w.reason === 'slot' && w.openingId === first);
  const why =
    b?.reason === 'no_longer_eligible'
      ? b.detail
      : ov
        ? `${ui.nameOf(pid)} fits ${list2(later.map((oid) => board.openingById[oid]?.short ?? oid))}, ${
            ov.opening.state === 'on_hold'
              ? ov.opening.opensOn
                ? `paused by the sponsor until ${fmtShort(ov.opening.opensOn)} (${ov.opening.slotsTotal} slots when it reopens)`
                : `paused by the sponsor with no reopen date (${ov.opening.slotsTotal} slot${ov.opening.slotsTotal === 1 ? '' : 's'} when it reopens)`
              : 'with no open slot now'
          }. No open slot fits ${pronoun(pv) === 'he' ? 'him' : pronoun(pv) === 'she' ? 'her' : 'them'} this week.`
        : `No open or paused slot fits ${ui.nameOf(pid)} this week.`;
  return (
    <Card tone="red">
      <Box sx={{ fontSize: 18, fontWeight: 700 }}>No open slot fits this week</Box>
      <Box sx={{ fontSize: 16, lineHeight: 1.55 }}>
        {why}
        {watching ? ` Watching ${ov!.short} for a slot since ${fmtShort(watching.since)}.` : ''}
      </Box>
      <Row sx={{ gap: 1 }}>
        {first && !watching && b?.reason !== 'no_longer_eligible' ? (
          <Button
            variant="outlined"
            onClick={() => {
              const t = ov!.trial;
              actions.addWatch(pid, { trialId: t.id, openingId: first, reason: 'slot', reviewEveryDays: 30 });
              toast(`${ui.nameOf(pid)} is watching ${labelFor(state.trials, first)} for a slot.`);
            }}
          >
            Watch for a slot
          </Button>
        ) : null}
        {first ? (
          <Button variant="outlined" color="inherit" onClick={() => ui.openSlot(first)}>
            See {ov?.short ?? 'the slot'}
          </Button>
        ) : null}
        {b?.reason === 'no_longer_eligible' ? (
          <Button variant="outlined" onClick={() => navigate(`/patients/${pid}?tab=options`)}>
            Review the queue
          </Button>
        ) : null}
      </Row>
    </Card>
  );
}

const list2 = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function OtherFitCard({ pv }: { pv: PatientView }) {
  const { state, actions } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const pid = pv.patient.id;
  const canQueue = pv.patient.queue.length < MAX_QUEUE && pv.patient.status !== 'not_seeking';
  const queueable = pv.possibleNow.filter((oid) => !pv.patient.queue.some((e) => e.openingId === oid));
  const nothingQueued = pv.patient.queue.length === 0;
  return (
    <Card tone="grey" dashed>
      <Box sx={{ fontSize: 18, fontWeight: 700 }}>Fits an open slot · not in the plan</Box>
      <Box sx={{ fontSize: 16, lineHeight: 1.55 }}>
        {nothingQueued
          ? `${ui.nameOf(pid)} is not queued for Optimized Match, so the plan did not consider them.`
          : `A slot ${ui.nameOf(pid)} fits is free, but the plan does not rank them for it.`}{' '}
        Matching them below overrides the plan; queueing makes the next snapshot consider them.
      </Box>
      {canQueue && queueable.length ? (
        <Row sx={{ gap: 1 }}>
          {queueable.map((oid) => (
            <Button
              key={oid}
              variant="outlined"
              onClick={() => {
                const r = actions.queue(pid, oid);
                toast(r.ok ? `Queued ${ui.nameOf(pid)} for ${labelFor(state.trials, oid)}. The next snapshot considers them.` : r.message);
              }}
            >
              Queue for {labelFor(state.trials, oid)}
            </Button>
          ))}
        </Row>
      ) : null}
    </Card>
  );
}

// ── Every other open slot they fit, and what matching them there does (SR39) ──

function OtherSlots({ pv }: { pv: PatientView }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const pid = pv.patient.id;
  const rows = otherSlotsFor(board, pid);
  const { combined, each } = useConsequences(pid, rows);
  const has = !!pv.rec || !!pv.fixedPairing;
  if (!rows.length) return null;
  const he = pronoun(pv);
  const name = ui.nameOf(pid);
  return (
    <Box component="section" aria-label={`${has ? 'Other slots' : 'Slots'} ${he} fits`}>
      <SectionLabel sx={{ mb: 0.5 }}>
        {has ? 'Other slots' : 'Slots'} {he} fits ({rows.length})
        <DesignNote id="SR39" />
      </SectionLabel>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rows.map((oid) => {
          const ov = board.openingById[oid];
          const holders = holdersOf(board, oid).filter((h) => h.patientId !== pid);
          const free = Math.max(0, ov.openAtSnapshot - holders.length);
          const holderText = [
            ...holders.map((h) => `${h.matched ? (h.pending ? 'Provisionally matched to' : 'Confirmed for') : 'Recommended for'} ${ui.nameOf(h.patientId)}`),
            ...(free ? [`${free} free`] : []),
          ].join(' · ');
          const check = placeCheck(board, pid, oid);
          const button = (
            <DecisionButton
              variant="outlined"
              color="warning"
              disabled={!check.ok}
              onClick={() => act.tryPlace(pid, oid)}
              aria-label={`Provisionally Match ${name} to ${ov.short}`}
              sx={{ whiteSpace: 'nowrap' }}
            >
              Provisionally Match {name}
            </DecisionButton>
          );
          return (
            <Box component="li" key={oid} sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              <Row sx={{ gap: 1.25 }}>
                <Box sx={{ flex: 1, minWidth: 240, display: 'flex', alignItems: 'baseline', columnGap: 1.25, flexWrap: 'wrap' }}>
                  <SlotLink openingId={oid} size={17} />
                  <Muted size={15}>
                    {slotsText(ov)}
                    {holderText ? ` · ${holderText}` : ''}
                  </Muted>
                </Box>
                {check.ok ? button : <WhyNot reason={check.reason}>{button}</WhyNot>}
              </Row>
              {!combined && each[oid] && rows.length > 1 ? (
                <Muted size={15}>
                  If matched to {slotWord(board, oid)}: {each[oid]}
                </Muted>
              ) : null}
            </Box>
          );
        })}
      </Box>
      {combined || (rows.length === 1 && each[rows[0]]) ? (
        <Box sx={{ mt: 1, fontSize: 16, lineHeight: 1.55 }}>{combined ?? each[rows[0]]}</Box>
      ) : null}
    </Box>
  );
}
