import { Badge, Box, ButtonBase, Chip, Divider, IconButton, InputAdornment, Link, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FilterListIcon from '@mui/icons-material/FilterList';
import SearchIcon from '@mui/icons-material/Search';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { dismissReasonLabel, type PatientView } from '@/domain/board';
import type { UserId } from '@/domain/types';
import { TEAM } from '@/domain/seed';
import { fmtShort } from '@/domain/dates';
import { labelFor, member } from '@/domain/names';
import { STATUS_LABEL, useStore } from '@/state/store';
import { Mono, PersonAvatar, ToneChip, useTone, useTones } from '@/components/ui';
import { AGENDA_BUCKET_LABEL, AGENDA_STATUS, BLOCKED } from '@/components/statusMeta';
import { PhysicianMenu } from '@/components/PhysicianMenu';
import { DesignNote } from '@/notes/DesignNote';
import { currentStep, dueInfo, dueThisWeek, openStepsFor, useBoardUi, type AgendaFilter } from './boardUi';
import { useBoardActions } from './BoardActions';
import type { AgendaGroup } from './agenda';
import { AddToReviewDialog } from './dialogs';
import { DecisionButton, Muted } from './parts';

// The agenda (SR11, SR12, SR16): grouped by main physician in the order frozen at the snapshot,
// collapsible groups with sticky headers, "No physician" last in a warning tone. Each row: name,
// status chip, and one line saying what the room decides, why they are blocked, or what was
// decided. Its header (SR25): the title with one progress line under it, then three icons:
// search (opens the field; "/" too), filter (the five buckets with counts, and Next steps
// assigned to once anyone has open steps; a dot while a filter is on) and Add. None of them
// changes the view.

export function AgendaList({ groups }: { groups: AgendaGroup[] }) {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const sel = ui.patientId;
  const showSearch = searchOpen || !!ui.query;

  // the selected patient's group opens, and their row scrolls into view
  useEffect(() => {
    if (!sel) return;
    const g = groups.find((x) => x.items.some((v) => v.patient.id === sel));
    if (g && collapsed.has(g.key)) {
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(g.key);
        return next;
      });
    }
    window.requestAnimationFrame(() => listRef.current?.querySelector(`[data-pid="${sel}"]`)?.scrollIntoView({ block: 'nearest' }));
    // only when the selection moves: collapsing the selected patient's group afterwards stays collapsed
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

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Up / Down inside the list walk the agenda like J / K, and focus follows.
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

  const stepsSummary = (() => {
    if (ui.stepsFor === 'everyone') return null;
    const who = ui.stepsFor;
    const steps = state.pairings.filter((p) => p.status !== 'dismissed').flatMap((p) => openStepsFor(p, who));
    const week = steps.filter(dueThisWeek).length;
    return steps.length ? `${steps.length} step${steps.length === 1 ? '' : 's'} for ${member(who).short} · ${week} due this week` : `No open steps for ${member(who).short}.`;
  })();
  const shown = groups.reduce((n, g) => n + g.items.length, 0);
  const c = board.counts;
  // B2: one short progress line under the title
  const progress = [`${c.decide} to decide`, c.blocked ? `${c.blocked} blocked` : '', c.progress ? `${c.progress} in progress` : '', `${c.decided} decided`]
    .filter(Boolean)
    .join(' · ');

  return (
    <Box
      component="section"
      aria-label="Agenda"
      sx={{ flex: 1, width: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', overflow: 'hidden' }}
    >
      <Box sx={{ p: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: -0.75 }}>
          <Typography component="h2" sx={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.3 }}>
            Agenda
            <DesignNote id="SR11" />
            <DesignNote id="SR16" />
            <DesignNote id="SR25" />
            <DesignNote id="SR32" />
          </Typography>
          <Tooltip title="Search name or MRN ( / )">
            <IconButton
              ref={searchButtonRef}
              aria-label="Search the agenda"
              aria-expanded={showSearch}
              aria-controls="agenda-search"
              aria-keyshortcuts="/"
              onClick={() => (showSearch && !ui.query ? closeSearch() : openSearch())}
              sx={{ color: showSearch ? 'primary.main' : undefined }}
            >
              <SearchIcon />
            </IconButton>
          </Tooltip>
          <FilterMenu />
          <Tooltip title="Add a patient to the review">
            <IconButton aria-label="Add a patient to the review" onClick={() => setAddOpen(true)}>
              <AddIcon />
            </IconButton>
          </Tooltip>
        </Box>
        <Box aria-live="polite" sx={{ fontSize: 13.5, color: 'text.secondary', lineHeight: 1.4 }}>
          {progress}
        </Box>
        {showSearch ? (
          <TextField
            id="agenda-search"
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
              htmlInput: { 'aria-label': 'Search the agenda by name or MRN' },
            }}
          />
        ) : null}
        {ui.filter !== 'all' ? (
          <Box>
            <Chip
              size="small"
              label={`Showing ${AGENDA_BUCKET_LABEL[ui.filter].label} only`}
              onDelete={() => ui.setFilter('all')}
              deleteIcon={<CloseIcon aria-label={`Show all, not only ${AGENDA_BUCKET_LABEL[ui.filter].label}`} />}
              sx={{ fontWeight: 600 }}
            />
          </Box>
        ) : null}
        {stepsSummary ? (
          <Box sx={{ fontSize: 13.5, fontWeight: 600 }}>
            {stepsSummary}{' '}
            <Link component="button" type="button" onClick={() => ui.setStepsFor('everyone')} sx={{ fontSize: 13.5 }}>
              Show everyone
            </Link>
          </Box>
        ) : null}
      </Box>
      <Box ref={listRef} data-scroll-col="" onKeyDown={onKeyDown} sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {shown === 0 ? (
          <Box sx={{ p: 2 }}>
            <Muted>{ui.query ? `No patient on the agenda matches "${ui.query}".` : 'Nobody here for this filter.'}</Muted>
          </Box>
        ) : null}
        {groups.map((g) => (
          <Group key={g.key} group={g} open={!collapsed.has(g.key)} onToggle={() => toggle(g.key)} />
        ))}
      </Box>
      <AddToReviewDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </Box>
  );
}

// ── The filter menu (SR25): the five buckets with counts (SR17), and Next steps assigned to ──

function FilterMenu() {
  const { state, board, me } = useStore();
  const ui = useBoardUi();
  const tones = useTones();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const c = board.counts;
  const buckets: { f: AgendaFilter; label: string; count: number; tone?: keyof typeof tones }[] = [
    { f: 'all', label: 'All', count: c.agenda },
    { f: 'decide', ...AGENDA_BUCKET_LABEL.decide, count: c.decide },
    { f: 'blocked', ...AGENDA_BUCKET_LABEL.blocked, count: c.blocked },
    { f: 'progress', ...AGENDA_BUCKET_LABEL.progress, count: c.progress },
    { f: 'decided', ...AGENDA_BUCKET_LABEL.decided, count: c.decided },
  ];
  // SR3: whose next steps, shown once anyone has an open step
  const live = state.pairings.filter((p) => p.status !== 'dismissed');
  const people = [me, ...TEAM.filter((x) => x.id !== me.id)]
    .map((m) => ({ m, n: live.flatMap((p) => openStepsFor(p, m.id)).length }))
    .filter((x) => x.n > 0 || ui.stepsFor === x.m.id);
  const anySteps = people.some((x) => x.n > 0);
  const active = ui.filter !== 'all' || ui.stepsFor !== 'everyone';
  const close = () => setAnchor(null);
  const pickSteps = (s: 'everyone' | UserId) => {
    ui.setStepsFor(s);
    close();
  };

  const stepItems = anySteps
    ? [
        <Divider key="d" />,
        <ListSubheader key="h" sx={{ lineHeight: '32px', fontWeight: 700 }}>
          Next steps assigned to
        </ListSubheader>,
        <MenuItem key="everyone" role="menuitemradio" aria-checked={ui.stepsFor === 'everyone'} selected={ui.stepsFor === 'everyone'} onClick={() => pickSteps('everyone')}>
          <ListItemText primary="Everyone" />
          {ui.stepsFor === 'everyone' ? <CheckIcon fontSize="small" sx={{ ml: 2 }} /> : null}
        </MenuItem>,
        ...people.map(({ m, n }) => (
          <MenuItem key={m.id} role="menuitemradio" aria-checked={ui.stepsFor === m.id} selected={ui.stepsFor === m.id} onClick={() => pickSteps(m.id)}>
            <ListItemIcon>
              <PersonAvatar userId={m.id} size={24} />
            </ListItemIcon>
            <ListItemText primary={m.id === me.id ? `Me (${m.short})` : m.short} secondary={`${n} open step${n === 1 ? '' : 's'}`} />
            {ui.stepsFor === m.id ? <CheckIcon fontSize="small" sx={{ ml: 2 }} /> : null}
          </MenuItem>
        )),
      ]
    : [];

  return (
    <>
      <Tooltip title="Filter the agenda">
        <IconButton
          aria-label={active ? 'Filter the agenda (a filter is on)' : 'Filter the agenda'}
          aria-haspopup="menu"
          aria-expanded={anchor ? 'true' : undefined}
          aria-controls={anchor ? 'agenda-filter-menu' : undefined}
          onClick={(e) => setAnchor(e.currentTarget)}
          sx={{ color: active ? 'primary.main' : undefined }}
        >
          <Badge variant="dot" color="primary" invisible={!active} overlap="circular">
            <FilterListIcon />
          </Badge>
        </IconButton>
      </Tooltip>
      <Menu
        id="agenda-filter-menu"
        anchorEl={anchor}
        open={!!anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 240 } } }}
      >
        <ListSubheader sx={{ lineHeight: '32px', fontWeight: 700 }}>
          Show
          <DesignNote id="SR17" />
        </ListSubheader>
        {buckets.map((x) => (
          <MenuItem
            key={x.f}
            role="menuitemradio"
            aria-checked={ui.filter === x.f}
            selected={ui.filter === x.f}
            onClick={() => {
              ui.setFilter(x.f);
              close();
            }}
          >
            <ListItemText primary={x.label} />
            <Box component="span" sx={{ ml: 2, fontWeight: 700, fontSize: 14.5, color: x.tone && x.count ? tones[x.tone].fg : 'text.secondary' }}>
              {x.count}
            </Box>
            <Box component="span" sx={{ width: 28, display: 'inline-flex', justifyContent: 'flex-end' }}>
              {ui.filter === x.f ? <CheckIcon fontSize="small" /> : null}
            </Box>
          </MenuItem>
        ))}
        {stepItems}
      </Menu>
    </>
  );
}

// ── Groups and rows ─────────────────────────────────────────────────────

function Group({ group: g, open, onToggle }: { group: AgendaGroup; open: boolean; onToggle: () => void }) {
  const amber = useTone('amber');
  const none = !g.physicianId;
  const id = `agenda-group-${g.key}`;
  const n = g.items.length;
  return (
    <Box component="section" aria-labelledby={`${id}-h`}>
      <Typography component="h3" id={`${id}-h`} sx={{ position: 'sticky', top: 0, zIndex: 2, m: 0 }}>
        <ButtonBase
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={id}
          sx={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            px: 1.25,
            py: 0.875,
            textAlign: 'left',
            fontFamily: 'inherit',
            bgcolor: none ? amber.bg : 'background.paper',
            color: none ? amber.fg : 'text.primary',
            borderTop: 1,
            borderBottom: 1,
            borderColor: none ? amber.border : 'divider',
            '&:hover': { filter: 'brightness(0.97)' },
            '&.Mui-focusVisible': { outline: '2px solid', outlineOffset: -2 },
          }}
        >
          <ExpandMoreIcon aria-hidden="true" sx={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s', fontSize: 22, flexShrink: 0 }} />
          {none ? <WarningAmberIcon aria-hidden="true" sx={{ fontSize: 18, flexShrink: 0 }} /> : null}
          <Box component="span" sx={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap' }}>
            {g.title}
          </Box>
          <Box component="span" sx={{ flex: 1 }} />
          {/* fits the fixed 300px column: "2 · 1 to decide" when something is left, else "2 patients" */}
          <Box
            component="span"
            aria-label={`${n} patient${n === 1 ? '' : 's'}${g.toDecide ? `, ${g.toDecide} to decide` : ''}`}
            sx={{ fontSize: 13.5, color: none ? amber.fg : 'text.secondary', fontWeight: 500, whiteSpace: 'nowrap' }}
          >
            {g.toDecide ? `${n} · ${g.toDecide} to decide` : `${n} patient${n === 1 ? '' : 's'}`}
          </Box>
        </ButtonBase>
      </Typography>
      {open ? (
        <Box component="ul" id={id} sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {g.items.map((v) => (
            <AgendaRow key={v.patient.id} view={v} />
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

/** What the room decides for this patient, why they wait, or what was decided, in one line. */
function rowLine(v: PatientView, label: (oid: string) => string): string {
  const a = v.agenda!;
  switch (a.status) {
    case 'proposed':
      return `→ ${label(v.decision!.openingId)}`;
    case 'slot_free':
      return `Free slot: ${a.freeOpeningIds.map(label).join(', ')}`;
    case 'not_queued':
      return `Not queued · fits ${v.possibleNow.length} open slot${v.possibleNow.length === 1 ? '' : 's'}`;
    case 'blocked':
      return v.blocked?.short ?? 'Blocked';
    case 'dismissed': {
      const pr = v.dismissedHere[0];
      return `Dismissed from ${label(pr.openingId)}: ${dismissReasonLabel(pr.dismissReason).toLowerCase()}`;
    }
    case 'removing':
      return 'Leaves the review when the meeting finishes';
    case 'removed':
      return 'Not seeking · removed at the meeting';
    case 'left':
      return `${STATUS_LABEL[v.patient.status]} since ${fmtShort(v.patient.statusSince)} · changed outside the meeting`;
    case 'committed_now':
      return `→ ${label(v.fixedPairing!.openingId)} · committed at this meeting`;
    case 'placed_now':
      return `→ ${label(v.fixedPairing!.openingId)} · placed by hand`;
    default: {
      const fx = v.fixedPairing!;
      const s = currentStep(fx);
      const due = dueInfo(s);
      return `→ ${label(fx.openingId)}${s ? ` · ${s.label.toLowerCase()}${s.assignee ? `, ${member(s.assignee).short}` : ''}${due ? `, ${due.text}` : ''}` : ''}`;
    }
  }
}

function AgendaRow({ view: v }: { view: PatientView }) {
  const { state } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const tones = useTones();
  const rowRef = useRef<HTMLLIElement>(null);
  const [physMenu, setPhysMenu] = useState<HTMLElement | null>(null);
  const p = v.patient;
  const selected = ui.patientId === p.id;
  const status = AGENDA_STATUS[v.agenda!.status];
  const label = (oid: string) => labelFor(state.trials, oid);
  const line = rowLine(v, label);
  const blockedTone = v.agenda!.bucket === 'blocked' && v.blocked ? tones[BLOCKED[v.blocked.reason].tone] : undefined;
  const t = tones.teal;
  // listed under one physician, given another (or a first one) during the meeting: the row says so (SR16)
  const listed = v.listedGroup === undefined ? p.mainPhysicianId : v.listedGroup;
  const physicianNow = p.mainPhysicianId && p.mainPhysicianId !== listed ? p.mainPhysicianId : null;
  const needsPhysician = !p.mainPhysicianId && !v.removing && v.agenda!.status !== 'removed';
  return (
    <Box
      component="li"
      ref={rowRef}
      sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: selected ? t.bg : 'background.paper', borderLeft: `4px solid ${selected ? t.solid : 'transparent'}` }}
    >
      <ButtonBase
        data-pid={p.id}
        aria-current={selected ? 'true' : undefined}
        onClick={() => ui.selectPatient(p.id)}
        sx={{
          width: '100%',
          display: 'block',
          textAlign: 'left',
          px: 1.25,
          py: 1,
          fontFamily: 'inherit',
          color: 'text.primary',
          '&:hover': { bgcolor: selected ? 'transparent' : 'action.hover' },
          '&.Mui-focusVisible': { outline: `2px solid ${t.solid}`, outlineOffset: -2 },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <Box component="span" sx={{ fontWeight: 700, fontSize: 15, textDecoration: v.agenda!.status === 'removed' ? 'line-through' : 'none' }}>
              {ui.nameOf(p.id)}
            </Box>
            <Mono sx={{ ml: 0.75, fontSize: 12.5, color: 'text.secondary' }}>{ui.mrnOf(p.id)}</Mono>
          </Box>
          <ToneChip tone={status.tone} label={status.label} size="tiny" variant={v.agenda!.status === 'removing' ? 'outline' : 'soft'} sx={{ fontSize: 12, height: 22 }} />
        </Box>
        <Box
          sx={{
            mt: 0.25,
            fontSize: 13.5,
            lineHeight: 1.4,
            color: blockedTone ? blockedTone.fg : 'text.secondary',
            fontWeight: blockedTone ? 600 : 400,
            // two lines at most: a patient in line for two trials names both
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
          title={line}
        >
          {line}
        </Box>
        {physicianNow ? (
          <Box sx={{ mt: 0.25, fontSize: 13, color: 'text.secondary' }}>
            Main physician now: <b>{member(physicianNow).short}</b>
          </Box>
        ) : null}
      </ButtonBase>
      {needsPhysician ? (
        <Box sx={{ display: 'flex', gap: 1, px: 1.25, pb: 1, flexWrap: 'wrap' }}>
          <DecisionButton
            size="small"
            variant="outlined"
            onClick={() => setPhysMenu(rowRef.current)}
            aria-haspopup="menu"
            aria-label={`Assign a main physician to ${ui.nameOf(p.id)}`}
          >
            Assign physician
          </DecisionButton>
          <DecisionButton
            size="small"
            color="inherit"
            onClick={() => {
              // the room sees who is being removed: the row's patient opens first
              ui.selectPatient(p.id);
              act.remove(p.id);
            }}
            aria-label={`Remove ${ui.nameOf(p.id)} from the review`}
          >
            Remove…
          </DecisionButton>
          {/* opens beside the row, over the detail pane, so it never covers the patient's own row */}
          <PhysicianMenu
            patientId={p.id}
            patientName={ui.nameOf(p.id)}
            anchorEl={physMenu}
            onClose={() => setPhysMenu(null)}
            meeting
            anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            onChanged={() => window.setTimeout(() => document.querySelector<HTMLElement>(`[data-pid="${p.id}"]`)?.focus(), 120)}
          />
        </Box>
      ) : null}
    </Box>
  );
}
