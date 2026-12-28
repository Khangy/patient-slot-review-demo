import { Badge, Box, ButtonBase, Divider, IconButton, InputAdornment, Link, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { dismissReasonLabel, type Board, type PatientView } from '@/domain/board';
import type { UserId } from '@/domain/types';
import { TEAM } from '@/domain/seed';
import { fmtShort } from '@/domain/dates';
import { member, ordinal } from '@/domain/names';
import { STATUS_LABEL, useStore } from '@/state/store';
import { PersonAvatar, useTone, useTones } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { dueThisWeek, openStepsFor, useBoardUi } from './boardUi';
import { liveSteps, type ListGroup } from './agenda';
import { AddToReviewDialog } from './dialogs';
import { HoldNote, holdInfo, Muted } from './parts';
import { slotWord } from './reasons';

// The patient list (SR34), By Patient's left column: "6 patients", then the live groups the boss
// drew (Recommended - not yet matched, Provisionally matched, Alternate · slot given to another
// patient, No open slot fits this week, ...), each with a count and its color. Each row: the name
// and the main physician on one line, where the patient stands on the next, in the group's color.
// The selected row has a border in its group's color. Search ("/") and Add are small icons by the
// title; "Next steps assigned to" joins them once a confirmed match has open steps.

export function PatientList({ groups }: { groups: ListGroup[] }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const [addOpen, setAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const sel = ui.patientId;
  const showSearch = searchOpen || !!ui.query;
  const total = board.counts.agenda;

  // the selected row scrolls into view
  useEffect(() => {
    if (!sel) return;
    window.requestAnimationFrame(() => listRef.current?.querySelector(`[data-pid="${sel}"]`)?.scrollIntoView({ block: 'nearest' }));
  }, [sel]);

  // synchronously, so the field has focus before the next key: nothing typed right after "/" is lost
  const openSearch = () => {
    flushSync(() => setSearchOpen(true));
    searchRef.current?.focus();
  };
  const closeSearch = () => {
    ui.setQuery('');
    setSearchOpen(false);
    window.requestAnimationFrame(() => searchButtonRef.current?.focus());
  };

  // "/" opens the search from anywhere on the page, unless focus is in a field, a menu or a dialog
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
      if (document.querySelector('.MuiDialog-root, .MuiPopover-root, .MuiMenu-root')) return;
      e.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Up / Down inside the list walk it like J / K, and focus follows.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    e.preventDefault();
    const i = ui.order.indexOf(sel ?? '');
    const next = ui.order[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), ui.order.length - 1)];
    if (!next) return;
    ui.selectPatient(next);
    window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-pid="${next}"]`)?.focus());
  };

  const shown = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <Box
      component="section"
      aria-label="Patients"
      sx={{ flex: 1, width: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', overflow: 'hidden' }}
    >
      <Box sx={{ px: 1.5, py: 1, display: 'flex', flexDirection: 'column', gap: 0.75, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <Typography component="h2" sx={{ flex: 1, minWidth: 0, fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>
            {total} patient{total === 1 ? '' : 's'}
            <DesignNote id="SR34" />
            <DesignNote id="SR44" />
          </Typography>
          <Tooltip title="Search name or MRN ( / )">
            <IconButton
              ref={searchButtonRef}
              size="small"
              aria-label="Search the list"
              aria-expanded={showSearch}
              aria-controls="patient-search"
              aria-keyshortcuts="/"
              onClick={() => (showSearch && !ui.query ? closeSearch() : openSearch())}
              sx={{ color: showSearch ? 'primary.main' : 'text.secondary' }}
            >
              <SearchIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <StepsMenu />
          <Tooltip title="Add a patient to the review">
            <IconButton size="small" aria-label="Add a patient to the review" onClick={() => setAddOpen(true)} sx={{ color: 'text.secondary' }}>
              <AddIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
        {showSearch ? (
          <TextField
            id="patient-search"
            size="small"
            placeholder="Search name or MRN"
            value={ui.query}
            inputRef={searchRef}
            onChange={(e) => ui.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              if (ui.query) ui.setQuery('');
              else closeSearch();
            }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton size="small" aria-label="Close the search" onClick={closeSearch} edge="end">
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ),
              },
              htmlInput: { 'aria-label': 'Search the list by name or MRN' },
            }}
          />
        ) : null}
        <StepsSummary />
      </Box>
      <Box ref={listRef} data-scroll-col="" onKeyDown={onKeyDown} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 1, pb: 1 }}>
        {shown === 0 ? (
          <Box sx={{ p: 1.5 }}>
            <Muted>{ui.query ? `Nobody on the list matches "${ui.query}".` : 'Nobody here.'}</Muted>
          </Box>
        ) : null}
        {groups.map((g) => (
          <Group key={g.key} group={g} />
        ))}
      </Box>
      <AddToReviewDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </Box>
  );
}

// ── Next steps assigned to (SR3): only once a confirmed match has open steps ──

function StepsMenu() {
  const { state, board, me } = useStore();
  const ui = useBoardUi();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const live = liveSteps(board, state.pairings);
  const people = [me, ...TEAM.filter((x) => x.id !== me.id)]
    .map((m) => ({ m, n: live.flatMap((p) => openStepsFor(p, m.id)).length }))
    .filter((x) => x.n > 0 || ui.stepsFor === x.m.id);
  if (!people.some((x) => x.n > 0) && ui.stepsFor === 'everyone') return null;
  const active = ui.stepsFor !== 'everyone';
  const pick = (s: 'everyone' | UserId) => {
    ui.setStepsFor(s);
    setAnchor(null);
  };
  return (
    <>
      <Tooltip title="Next steps assigned to">
        <IconButton
          size="small"
          aria-label={active ? `Next steps assigned to ${member(ui.stepsFor as UserId).short}` : 'Next steps assigned to'}
          aria-haspopup="menu"
          aria-expanded={anchor ? 'true' : undefined}
          onClick={(e) => setAnchor(e.currentTarget)}
          sx={{ color: active ? 'primary.main' : 'text.secondary' }}
        >
          <Badge variant="dot" color="primary" invisible={!active} overlap="circular">
            <AssignmentIndOutlinedIcon fontSize="small" />
          </Badge>
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <ListSubheader sx={{ lineHeight: '32px', fontWeight: 700 }}>Next steps assigned to</ListSubheader>
        <MenuItem role="menuitemradio" aria-checked={!active} selected={!active} onClick={() => pick('everyone')}>
          <ListItemText primary="Everyone" />
          {!active ? <CheckIcon fontSize="small" sx={{ ml: 2 }} /> : null}
        </MenuItem>
        <Divider />
        {people.map(({ m, n }) => (
          <MenuItem key={m.id} role="menuitemradio" aria-checked={ui.stepsFor === m.id} selected={ui.stepsFor === m.id} onClick={() => pick(m.id)}>
            <ListItemIcon>
              <PersonAvatar userId={m.id} size={24} />
            </ListItemIcon>
            <ListItemText primary={m.id === me.id ? `Me (${m.short})` : m.short} secondary={`${n} open step${n === 1 ? '' : 's'}`} />
            {ui.stepsFor === m.id ? <CheckIcon fontSize="small" sx={{ ml: 2 }} /> : null}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

function StepsSummary() {
  const { state, board } = useStore();
  const ui = useBoardUi();
  if (ui.stepsFor === 'everyone') return null;
  const who = ui.stepsFor;
  const steps = liveSteps(board, state.pairings).flatMap((p) => openStepsFor(p, who));
  const week = steps.filter(dueThisWeek).length;
  return (
    <Box sx={{ fontSize: 13.5, fontWeight: 600 }}>
      {steps.length ? `${steps.length} step${steps.length === 1 ? '' : 's'} for ${member(who).short} · ${week} due this week` : `No open steps for ${member(who).short}.`}{' '}
      <Link component="button" type="button" onClick={() => ui.setStepsFor('everyone')} sx={{ fontSize: 13.5 }}>
        Show everyone
      </Link>
    </Box>
  );
}

// ── Groups and rows ─────────────────────────────────────────────────────

function Group({ group: g }: { group: ListGroup }) {
  const t = useTone(g.tone);
  const id = `list-group-${g.key}`;
  return (
    <Box component="section" aria-labelledby={id} sx={{ mt: 1.25 }}>
      <Typography
        component="h3"
        id={id}
        sx={{ px: 0.75, pb: 0.5, fontSize: 12.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: g.tone === 'grey' ? 'text.secondary' : t.fg, lineHeight: 1.35 }}
      >
        {g.title} ({g.items.length})
      </Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {g.items.map((v) => (
          <PatientRow key={v.patient.id} view={v} group={g} />
        ))}
      </Box>
    </Box>
  );
}

/** Where the patient stands, in one line: "Recommended → Trial C · Cohort 1", "1st alternate → Trial A, Trial B". */
export function rowLine(board: Board, v: PatientView): string {
  const label = (oid: string) => board.openingById[oid]?.short ?? oid;
  const fx = v.fixedPairing;
  switch (v.group) {
    case 'recommended':
      return `Recommended → ${label(v.rec!.openingId)}${v.rec!.via === 'line' ? ' (1st alternate)' : ''}`;
    case 'provisional':
      return `Provisionally Matched → ${label(fx!.openingId)}`;
    case 'confirmed':
      return `${fx!.status === 'pre_screening' ? 'Pre-screening' : 'Confirmed'} → ${label(fx!.openingId)}`;
    case 'progress':
      return `Patient accepted, screening → ${label(fx!.openingId)}`;
    case 'alternate': {
      if (!v.lines.length) return v.blocked?.short ?? 'Slot given to another patient';
      const same = v.lines.every((l) => l.n === v.lines[0].n);
      const slots = [...new Set(v.lines.map((l) => slotWord(board, l.openingId)))];
      return same ? `${ordinal(v.lines[0].n)} alternate → ${slots.join(', ')}` : `Alternate → ${v.lines.map((l) => `${slotWord(board, l.openingId)} (${ordinal(l.n)})`).join(', ')}`;
    }
    case 'other_fit':
      return v.agenda?.freeOpeningIds.length ? `Fits free slot → ${v.agenda.freeOpeningIds.map(label).join(', ')}` : `Fits ${v.possibleNow.map(label).join(', ')} · not queued`;
    case 'declined': {
      const pr = v.dismissedHere[0] ?? v.blocked?.pairing;
      return pr ? `Declined → ${label(pr.openingId)} · ${dismissReasonLabel(pr.dismissReason).toLowerCase()}` : 'Recommendation declined';
    }
    case 'no_slot':
      return v.blocked?.short ?? 'No open slot fits this week';
    case 'leaving':
      return 'Leaving the review at Finish';
    case 'removed':
      return 'Removed at the meeting · Not seeking';
    case 'left':
      return `${STATUS_LABEL[v.patient.status]} since ${fmtShort(v.patient.statusSince)} · changed outside the meeting`;
    default:
      return '';
  }
}

function PatientRow({ view: v, group: g }: { view: PatientView; group: ListGroup }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const tones = useTones();
  const t = tones[g.tone];
  const amber = tones.amber;
  const p = v.patient;
  const selected = ui.patientId === p.id;
  const line = rowLine(board, v);
  const lineColor = g.tone === 'grey' ? 'text.secondary' : t.fg;
  // a match still waiting for consent in the last week of its hold (Dec 18 answers)
  const hold = v.fixedPairing && !board.isPending(v.fixedPairing) ? holdInfo(v.fixedPairing) : undefined;
  return (
    <Box component="li">
      <ButtonBase
        data-pid={p.id}
        aria-current={selected ? 'true' : undefined}
        onClick={() => ui.selectPatient(p.id)}
        sx={{
          width: '100%',
          display: 'block',
          textAlign: 'left',
          px: 1.25,
          py: 0.875,
          borderRadius: 1.5,
          border: '2px solid',
          borderColor: selected ? t.solid : 'transparent',
          bgcolor: selected ? t.bg : 'transparent',
          fontFamily: 'inherit',
          color: 'text.primary',
          '&:hover': { bgcolor: selected ? t.bg : 'action.hover' },
          '&.Mui-focusVisible': { outline: `2px solid ${t.solid}`, outlineOffset: 1 },
        }}
      >
        <Box sx={{ fontSize: 15.5, lineHeight: 1.35, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          <Box component="span" sx={{ fontWeight: 700, textDecoration: v.group === 'removed' ? 'line-through' : 'none' }}>
            {ui.nameOf(p.id)}
          </Box>
          <Box component="span" sx={{ color: p.mainPhysicianId ? 'text.secondary' : amber.fg, fontWeight: p.mainPhysicianId ? 400 : 600 }}>
            {' · '}
            {p.mainPhysicianId ? member(p.mainPhysicianId).short : 'No physician assigned'}
          </Box>
        </Box>
        <Box
          title={line}
          sx={{
            mt: 0.125,
            fontSize: 14,
            lineHeight: 1.4,
            fontWeight: 600,
            color: lineColor,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {line}
        </Box>
        {hold?.flagged ? (
          <Box sx={{ mt: 0.125, lineHeight: 1.4 }}>
            <HoldNote hold={hold} size={13.5} />
          </Box>
        ) : null}
      </ButtonBase>
    </Box>
  );
}
