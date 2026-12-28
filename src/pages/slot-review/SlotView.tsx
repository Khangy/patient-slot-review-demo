import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { placeCheck, type OpeningView } from '@/domain/board';
import { isFit, keyCriteria, keyCriterion } from '@/domain/matching';
import { daysBetween, fmtShort, TODAY } from '@/domain/dates';
import { member, ordinal } from '@/domain/names';
import { clinicalShort } from '@/domain/summary';
import { useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { Mono, useTone, type ToneName } from '@/components/ui';
import { GROUP } from '@/components/statusMeta';
import { DesignNote } from '@/notes/DesignNote';
import { DETAIL_HEADING_ID, useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { CriteriaLine } from './criteria';
import { FLEXIBLE_NOTE, useConsequence, WhyBox, WhyNot } from './cards';
import { EXPIRING_DAYS } from './rail';
import { consequenceSentence, freeSlots, holdersOf, holdOf, inPlay, slotWord, whyRecommended } from './reasons';
import { Card, CardLabel, DecisionButton, expiryText, HoldNote, holdInfo, Muted, Pager, PatientLink, Row, SectionLabel, slotsText } from './parts';

// By Slot (the boss's Dec 10 mockup "most urgent first"): one cohort in the pane, picked in the
// slot rail, with Cohort N of M. The header says what the cohort is about in words (its key
// criteria, phase, PI); an orange banner when the sponsor releases the slot soon (SR42); one card
// per patient the slot is recommended to or matched with, the reason in plain sentences; then the
// other patients on this week's list who fit it, each with what matching them would do. The
// clinical team sets or changes the release date here until sponsors can (Dec 18 answer, SR42).
// Patients watching a trial are not part of the meeting (Dec 18 answer, A8): no watch lines here.

export function SlotView({ openingId }: { openingId: string }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const ov = board.openingById[openingId];
  if (!ov) return null;
  const t = ov.trial;
  const o = ov.opening;
  const n = ui.slotOrder.indexOf(openingId);
  const open = o.state === 'open';
  const holders = open ? holdersOf(board, openingId) : [];
  const free = open ? freeSlots(board, openingId, holders) : 0;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography
            component="h2"
            id={DETAIL_HEADING_ID}
            tabIndex={-1}
            sx={{ flex: 1, minWidth: 220, fontSize: 26, fontWeight: 700, lineHeight: 1.25, outline: 'none', '&:focus-visible': { textDecoration: 'underline' } }}
          >
            {ov.short}
            <Mono sx={{ ml: 1.25, fontSize: 15, fontWeight: 500, color: 'text.secondary' }}>{t.nct}</Mono>
          </Typography>
          <Pager
            label="Cohort"
            n={n}
            of={ui.slotOrder.length}
            prevLabel="Previous cohort"
            nextLabel="Next cohort"
            onStep={ui.stepSlot}
            canPrev={n > 0}
            canNext={n >= 0 && n < ui.slotOrder.length - 1}
          />
        </Box>
        <Box sx={{ mt: 0.5, fontSize: 16, color: 'text.secondary' }}>
          {[keyCriteria(openingId).join(', '), t.phase, `PI ${member(t.pi).short}`].filter(Boolean).join(' · ')}
          <DesignNote id="SR41" />
        </Box>
        <Box sx={{ mt: 0.25, fontSize: 14, color: 'text.secondary' }}>{o.population}</Box>
      </Box>
      {ui.cameFromPatient ? (
        <Row>
          <Button size="small" variant="outlined" startIcon={<ArrowBackIcon />} onClick={ui.backToPatient}>
            Back to {ui.nameOf(ui.cameFromPatient)}
          </Button>
          <Muted size={13.5}>or Esc</Muted>
        </Row>
      ) : null}

      <Banner ov={ov} />

      {holders.map((h) => (
        <HolderCard key={h.patientId} ov={ov} patientId={h.patientId} />
      ))}
      {free ? (
        <Card dashed>
          <Box sx={{ fontSize: 17, fontWeight: 700 }}>
            {free} slot{free === 1 ? '' : 's'} free · nobody is recommended
          </Box>
          <Muted size={15}>Match someone below by hand, or leave it for the next snapshot.</Muted>
        </Card>
      ) : null}

      {open ? <OtherFitters ov={ov} exclude={holders.map((h) => h.patientId)} /> : <WaitingFitters ov={ov} />}
    </Box>
  );
}

/** The orange deadline banner (SR42), or the cohort's state in one line. */
function Banner({ ov }: { ov: OpeningView }) {
  const [editing, setEditing] = useState(false);
  const o = ov.opening;
  const days = o.expiresOn ? daysBetween(TODAY, o.expiresOn) : undefined;
  const tone: ToneName = o.state !== 'open' ? (o.opensOn ? 'teal' : 'grey') : days !== undefined && days <= EXPIRING_DAYS ? 'orange' : 'blue';
  const t = useTone(tone);
  let lead: string;
  let middle: string;
  let right: string;
  if (o.state !== 'open') {
    lead = o.opensOn ? `Reopens ${fmtShort(o.opensOn)}` : 'Paused by sponsor';
    middle = o.opensOn ? 'On hold until then.' : 'No reopen date. Nobody can be matched until the sponsor reopens it.';
    right = `${o.slotsTotal} slot${o.slotsTotal === 1 ? '' : 's'} when it reopens`;
  } else if (o.expiresOn) {
    lead = `Slot expires ${expiryText(o.expiresOn)}`;
    middle = 'If not filled by then, the sponsor releases it to another site.';
    right = slotsText(ov);
  } else {
    lead = 'Open · no deadline';
    middle = '';
    right = slotsText(ov);
  }
  return (
    <Box
      role="note"
      sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 0.5, flexWrap: 'wrap', px: 2, py: 1.25, borderRadius: 2, border: '1.5px solid', borderColor: t.solid, bgcolor: t.bg }}
    >
      <Box sx={{ fontSize: 17, fontWeight: 800, color: t.fg }}>{lead}</Box>
      {middle ? <Box sx={{ fontSize: 15.5, flex: 1, minWidth: 220 }}>{middle}</Box> : <Box sx={{ flex: 1 }} />}
      <Box sx={{ fontSize: 15.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{right}</Box>
      {o.state === 'open' ? (
        <Button size="small" color="inherit" variant="outlined" onClick={() => setEditing(true)} sx={{ whiteSpace: 'nowrap' }}>
          {o.expiresOn ? 'Change date…' : 'Set release date…'}
        </Button>
      ) : null}
      <DesignNote id="SR42" />
      {editing ? <ExpiryDialog ov={ov} onClose={() => setEditing(false)} /> : null}
    </Box>
  );
}

/**
 * The date the sponsor releases an unfilled slot to another site. The sponsor ideally keeps it
 * up to date; for now the clinical team enters it (Dec 18 answer, SR42). Not a meeting decision:
 * anyone on the team, any time.
 */
function ExpiryDialog({ ov, onClose }: { ov: OpeningView; onClose: () => void }) {
  const { actions } = useStore();
  const toast = useToast();
  const was = ov.opening.expiresOn;
  const [date, setDate] = useState(was ?? '');
  const save = (to: string | null) => {
    actions.setExpiry(ov.opening.id, to);
    onClose();
    toast(to ? `${ov.short}: the sponsor releases the slot ${fmtShort(to)} if it is not filled.` : `${ov.short}: no release date.`, {
      actionLabel: 'Undo',
      onAction: () => actions.setExpiry(ov.opening.id, was ?? null),
    });
  };
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>{was ? 'Change the release date' : 'Set a release date'}</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 15, mb: 2 }}>
          {ov.short}: the date the sponsor releases the open slot to another site if it is not filled. The clinical team keeps it up to date from what the sponsor says.
        </Typography>
        <TextField
          type="date"
          label="Release date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          fullWidth
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: TODAY } }}
        />
      </DialogContent>
      <DialogActions>
        {was ? (
          <Button color="inherit" onClick={() => save(null)} sx={{ mr: 'auto' }}>
            Remove date
          </Button>
        ) : null}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!date || date < TODAY || date === was} onClick={() => save(date)}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** One patient the slot is recommended to or matched with: RECOMMENDED  Marcus Bell  Dr. Patel · NSCLC, Stage IVB, KRAS G12C. */
function HolderCard({ ov, patientId }: { ov: OpeningView; patientId: string }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const pv = board.patientById[patientId];
  if (!pv) return null;
  const oid = ov.opening.id;
  const name = ui.nameOf(patientId);
  const fx = pv.fixedPairing?.openingId === oid ? pv.fixedPairing : undefined;
  const pending = !!fx && board.isPending(fx);
  const kind = !fx ? 'recommended' : pending ? 'provisional' : fx.status === 'pre_screening' ? 'prescreening' : fx.status === 'screening' ? 'accepted' : 'confirmed';
  const meta = {
    recommended: { tone: 'blue', label: 'Recommended' },
    provisional: { tone: 'amber', label: 'Provisionally matched' },
    confirmed: { tone: 'green', label: 'Confirmed' },
    prescreening: { tone: 'green', label: 'Confirmed · pre-screening' },
    accepted: { tone: 'purple', label: 'Patient accepted · screening' },
  }[kind] as { tone: ToneName; label: string };
  const hold = fx && !pending ? holdInfo(fx) : undefined;
  const why = whyRecommended({ board, state, nameOf: ui.nameOf }, patientId, oid, 'slot');
  const p = pv.patient;
  return (
    <Card tone={meta.tone}>
      <Row sx={{ gap: 1.25, alignItems: 'baseline' }}>
        <CardLabel tone={meta.tone}>{meta.label}</CardLabel>
        <PatientLink patientId={patientId} size={22} bold={700} />
        <Muted size={15.5}>
          {p.mainPhysicianId ? member(p.mainPhysicianId).short : 'No physician assigned'} · {clinicalShort(p)}
        </Muted>
        {hold?.flagged ? <HoldNote hold={hold} /> : null}
      </Row>
      <CriteriaLine match={pv.matchById[oid]} title={`${ov.short}: criteria for ${name}`} />
      {kind === 'recommended' || kind === 'provisional' ? <WhyBox title={why.title} why={why.why} alternates={why.alternates} inline /> : null}
      {kind === 'recommended' || kind === 'provisional' ? (
        <Row sx={{ gap: 1, pt: 0.5, borderTop: 1, borderColor: 'divider' }}>
          <Muted size={13.5} sx={{ flex: 1, minWidth: 220, pt: 0.5 }}>
            {board.meetingFinished ? 'The meeting finished: this recommendation stays until the next snapshot.' : FLEXIBLE_NOTE}
          </Muted>
          {kind === 'recommended' ? (
            <>
              <DecisionButton variant="outlined" color="inherit" onClick={() => act.decline({ patientId, openingId: oid })} aria-label={`Decline Recommendation: ${name} for ${ov.short}`}>
                Decline Recommendation
              </DecisionButton>
              <DecisionButton variant="contained" color="warning" onClick={() => act.match({ patientId, openingId: oid })}>
                Provisionally Match {name}
              </DecisionButton>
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

/** "1st alternate", "Recommended for Trial B", "No open slot fits this week": where a patient stands, for a row. */
function standing(patientId: string, openingId: string): (b: ReturnType<typeof useStore>['board']) => string {
  return (board) => {
    const pv = board.patientById[patientId];
    const h = holdOf(board, patientId);
    if (h && h.openingId !== openingId) return `${h.label} ${slotWord(board, h.openingId)}`;
    const line = pv?.lines.find((l) => l.openingId === openingId);
    if (line) return `${ordinal(line.n)} alternate`;
    if (pv?.dismissedHere.some((pr) => pr.openingId === openingId)) return 'Declined here';
    return pv?.group ? GROUP[pv.group].chip : '';
  };
}

/** OTHER PATIENTS WHO FIT (n), each with Provisionally Match and what it would do. */
function OtherFitters({ ov, exclude }: { ov: OpeningView; exclude: string[] }) {
  const { board } = useStore();
  const oid = ov.opening.id;
  const fitters = inPlay(board).filter((v) => !exclude.includes(v.patient.id) && isFit(v.matchById[oid]));
  const key = keyCriterion(oid);
  const by = ov.opening.expiresOn ? ` before ${fmtShort(ov.opening.expiresOn)}` : '';
  return (
    <Box component="section" aria-label="Other patients who fit">
      <SectionLabel sx={{ mb: 0.5 }}>Other patients who fit ({fitters.length})</SectionLabel>
      {fitters.length === 0 ? (
        <Box sx={{ fontSize: 16, lineHeight: 1.55 }}>
          No other patient this week has {key}. Ask doctors to flag any new {key} patients{by}.
        </Box>
      ) : (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {fitters.map((v) => (
            <FitterRow key={v.patient.id} patientId={v.patient.id} openingId={oid} />
          ))}
        </Box>
      )}
    </Box>
  );
}

function FitterRow({ patientId, openingId }: { patientId: string; openingId: string }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const c = useConsequence(patientId, openingId);
  const p = board.patientById[patientId].patient;
  const name = ui.nameOf(patientId);
  const check = placeCheck(board, patientId, openingId);
  const button = (
    <DecisionButton variant="outlined" color="warning" disabled={!check.ok} onClick={() => act.tryPlace(patientId, openingId)} sx={{ whiteSpace: 'nowrap' }}>
      Provisionally Match {name}
    </DecisionButton>
  );
  return (
    <Box component="li" sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Row sx={{ gap: 1.25 }}>
        <Box sx={{ flex: 1, minWidth: 240, display: 'flex', alignItems: 'baseline', columnGap: 1, flexWrap: 'wrap' }}>
          <PatientLink patientId={patientId} size={17} bold={700} />
          <Muted size={15}>
            · {p.mainPhysicianId ? member(p.mainPhysicianId).short : 'No physician assigned'} · {standing(patientId, openingId)(board)}
          </Muted>
        </Box>
        {check.ok ? button : <WhyNot reason={check.reason}>{button}</WhyNot>}
      </Row>
      {c ? <Muted size={15}>{consequenceSentence(c)}</Muted> : null}
    </Box>
  );
}

/** A paused or reopening cohort: who on this week's list fits it when it reopens. */
function WaitingFitters({ ov }: { ov: OpeningView }) {
  const { board } = useStore();
  const oid = ov.opening.id;
  const fitters = inPlay(board).filter((v) => isFit(v.matchById[oid]));
  return (
    <Box component="section" aria-label="Patients who fit when it reopens">
      <SectionLabel sx={{ mb: 0.5 }}>Patients who fit when it reopens ({fitters.length})</SectionLabel>
      {fitters.length === 0 ? <Muted size={15}>Nobody on this week's list fits it.</Muted> : null}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {fitters.map((v) => {
          const p = v.patient;
          return (
            <Box component="li" key={p.id} sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
              <Row sx={{ gap: 1.25 }}>
                <Box sx={{ flex: 1, minWidth: 240, display: 'flex', alignItems: 'baseline', columnGap: 1, flexWrap: 'wrap' }}>
                  <PatientLink patientId={p.id} size={17} bold={700} />
                  <Muted size={15}>
                    · {p.mainPhysicianId ? member(p.mainPhysicianId).short : 'No physician assigned'} · {standing(p.id, oid)(board)}
                  </Muted>
                </Box>
              </Row>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
