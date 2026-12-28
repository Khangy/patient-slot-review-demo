import { Box, Button, IconButton, Link, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip, Typography, type ButtonProps, type SxProps, type Theme } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useId, useState, type ReactNode } from 'react';
import type { Pairing, Step } from '@/domain/types';
import { daysBetween, fmtWeekday, TODAY } from '@/domain/dates';
import type { OpeningView } from '@/domain/board';
import { useStore } from '@/state/store';
import { useTone, useTones, type ToneName } from '@/components/ui';
import { dueInfo, useBoardUi } from './boardUi';

// Building blocks shared by the patient list, the patient detail, By Slot and the matrix.
// Sizes are for a projected screen: body text 14-16px, nothing that matters below 13px.

/**
 * A decision button (Provisionally Match, Decline Recommendation, Remove Match, Remove from
 * review). After Finish the board is read-only (SR18): the button stays visible, disabled, and
 * its tooltip says why.
 *
 * A decision swaps its button in place (Provisionally Match becomes Remove Match on the same
 * spot), so the second click of a double click would undo the first. Any decision click within
 * DOUBLE_CLICK_MS of the previous one is ignored.
 */
const DOUBLE_CLICK_MS = 600;
let lastDecisionAt = 0;

export function DecisionButton({ disabled, onClick, ...props }: ButtonProps) {
  const ui = useBoardUi();
  const guarded: ButtonProps['onClick'] = (e) => {
    const now = Date.now();
    if (now - lastDecisionAt < DOUBLE_CLICK_MS) return;
    lastDecisionAt = now;
    onClick?.(e);
  };
  if (!ui.locked) return <Button disabled={disabled} onClick={guarded} {...props} />;
  return (
    <Tooltip title={ui.lockReason}>
      <Box component="span" sx={{ display: 'inline-flex' }}>
        <Button {...props} disabled />
      </Box>
    </Tooltip>
  );
}

/** A section heading inside the detail pane: "OTHER SLOTS HE FITS (2)". */
export function SectionLabel({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Typography
      component="h3"
      sx={[
        { fontSize: 13, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {children}
    </Typography>
  );
}

export function Row({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Box sx={[{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', minWidth: 0 }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}>
      {children}
    </Box>
  );
}

export function Muted({ children, size = 14, sx }: { children: ReactNode; size?: number; sx?: SxProps<Theme> }) {
  return (
    <Box component="span" sx={[{ fontSize: size, color: 'text.secondary', lineHeight: 1.5 }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}>
      {children}
    </Box>
  );
}

/** Tooltips on the board carry evidence the room reads: larger than the app's 12px default. */
export const TIP_SLOT = { tooltip: { sx: { fontSize: 13.5, lineHeight: 1.45, maxWidth: 380, py: 0.75 } } } as const;

/** A slot name that opens By Slot on that cohort (SR2). Its tooltip is the cohort's population. */
export function SlotLink({ openingId, size = 15, bold = true }: { openingId: string; size?: number; bold?: boolean }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const ov = board.openingById[openingId];
  if (!ov) return null;
  return (
    <Tooltip title={ov.opening.population} describeChild slotProps={TIP_SLOT}>
      <Link
        component="button"
        type="button"
        underline="hover"
        onClick={() => ui.openSlot(openingId)}
        sx={{ fontSize: size, fontWeight: bold ? 700 : 500, color: 'text.primary', textAlign: 'left', verticalAlign: 'baseline', textDecorationColor: 'currentColor' }}
      >
        {ov.short}
      </Link>
    </Tooltip>
  );
}

/** "Slots: 1 of 3 open": open when the snapshot ran, of the cohort's site allocation (SR33). */
export const slotsText = (ov: OpeningView) => `Slots: ${ov.openAtSnapshot} of ${ov.opening.slotsTotal} open`;

/** "Mon Dec 14 · 4 days" for a sponsor deadline (SR42). */
export function expiryText(on: string): string {
  const n = daysBetween(TODAY, on);
  return `${fmtWeekday(on)} · ${n === 0 ? 'today' : n === 1 ? '1 day' : n < 0 ? 'passed' : `${n} days`}`;
}

/**
 * The consent hold (Dec 18 answers): a match is held 14 days for consent; in the last week the
 * meeting sees it flagged, no Renew. Consent (the consent visit) ends the hold.
 */
export const HOLD_FLAG_DAYS = 7;
export interface HoldInfo {
  until: string;
  /** days left */
  days: number;
  /** in its last week: the meeting sees it */
  flagged: boolean;
}
export function holdInfo(pr: Pairing): HoldInfo | undefined {
  if (!pr.holdUntil || pr.status === 'screening' || pr.status === 'dismissed') return undefined;
  const days = daysBetween(TODAY, pr.holdUntil);
  return { until: pr.holdUntil, days, flagged: days <= HOLD_FLAG_DAYS };
}
/** "Hold ends Thu Dec 17 · 7 days", in the deadline color, beside a match still waiting for consent. */
export function HoldNote({ hold, size = 15 }: { hold: HoldInfo; size?: number }) {
  const orange = useTone('orange');
  return (
    <Box component="span" sx={{ fontSize: size, fontWeight: 600, color: orange.fg }}>
      Hold ends {expiryText(hold.until)}
    </Box>
  );
}
/** "Consent not reached yet: 1 week left on the hold. The slot is released Thu Dec 17 if ..." */
export function holdSentence(h: HoldInfo): string {
  const left = h.days <= 0 ? 'the hold ends today' : h.days === 7 ? '1 week left on the hold' : `${h.days} day${h.days === 1 ? '' : 's'} left on the hold`;
  return `Consent not reached yet: ${left}. The slot is released ${fmtWeekday(h.until)} if the patient has not consented by then.`;
}

/** A card's kind, before its name: "RECOMMENDED  Marcus Bell". */
export function CardLabel({ children, tone }: { children: ReactNode; tone: ToneName }) {
  const t = useTone(tone);
  return (
    <Box component="span" sx={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: t.fg, whiteSpace: 'nowrap' }}>
      {children}
    </Box>
  );
}

/** A status badge on a card: outlined ("Recommended for Marcus Bell") or filled ("Slot Provisionally Matched"). */
export function Badge({ label, tone, filled = false }: { label: ReactNode; tone: ToneName; filled?: boolean }) {
  const t = useTone(tone);
  return (
    <Box
      component="span"
      sx={(theme) => ({
        display: 'inline-flex',
        alignItems: 'center',
        height: 28,
        px: 1.25,
        borderRadius: 999,
        border: `1.5px solid ${filled ? t.solid : t.border}`,
        bgcolor: filled ? t.solid : 'transparent',
        color: filled ? (theme.palette.mode === 'dark' ? '#0F172A' : '#fff') : t.fg,
        fontSize: 13.5,
        fontWeight: 700,
        whiteSpace: 'nowrap',
      })}
    >
      {label}
    </Box>
  );
}

/** One bordered card in the detail pane, its border in its group's color (the boss's mockups). */
export function Card({ tone, dashed = false, children, sx }: { tone?: ToneName; dashed?: boolean; children: ReactNode; sx?: SxProps<Theme> }) {
  const tones = useTones();
  const t = tone ? tones[tone] : undefined;
  return (
    <Box
      sx={[
        {
          p: 2,
          borderRadius: 2,
          border: '1.5px solid',
          borderStyle: dashed ? 'dashed' : 'solid',
          borderColor: t ? t.solid : 'divider',
          bgcolor: 'background.paper',
          display: 'flex',
          flexDirection: 'column',
          gap: 1.25,
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {children}
    </Box>
  );
}

/** "Patient 1 of 6 ‹ ›" or "Cohort 1 of 5 ‹ ›". */
export function Pager({ label, n, of, prevLabel, nextLabel, onStep, canPrev, canNext }: {
  label: string;
  n: number;
  of: number;
  prevLabel: string;
  nextLabel: string;
  onStep: (dir: -1 | 1) => void;
  canPrev: boolean;
  canNext: boolean;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
      <Typography sx={{ fontSize: 14.5, color: 'text.secondary', mr: 0.25, whiteSpace: 'nowrap' }} aria-live="polite">
        {n >= 0 ? `${label} ${n + 1} of ${of}` : `${of} on the list`}
      </Typography>
      <Tooltip title={`${prevLabel} (K or Left arrow)`}>
        <span>
          <IconButton aria-label={prevLabel} disabled={!canPrev} onClick={() => onStep(-1)} sx={{ border: 1, borderColor: 'divider' }}>
            <ChevronLeftIcon />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={`${nextLabel} (J or Right arrow)`}>
        <span>
          <IconButton aria-label={nextLabel} disabled={!canNext} onClick={() => onStep(1)} sx={{ border: 1, borderColor: 'divider' }}>
            <ChevronRightIcon />
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  );
}

export interface MoreItem {
  key: string;
  label: string;
  onClick: () => void;
  /** a meeting decision: disabled after Finish, with the reason (SR18) */
  decision?: boolean;
  disabled?: boolean;
  hint?: string;
  icon?: ReactNode;
}

/** A ⋯ menu for the secondary actions (SR24). Renders nothing without items. */
export function MoreMenu({ label, items, tooltip = 'More actions', size = 'medium' }: { label: string; items: MoreItem[]; tooltip?: string; size?: 'small' | 'medium' }) {
  const ui = useBoardUi();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  if (!items.length) return null;
  return (
    <>
      <Tooltip title={tooltip}>
        <IconButton
          size={size}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={anchor ? 'true' : undefined}
          aria-controls={anchor ? id : undefined}
          onClick={(e) => setAnchor(e.currentTarget)}
          sx={{ border: 1, borderColor: 'divider', flexShrink: 0 }}
        >
          <MoreHorizIcon fontSize={size === 'small' ? 'small' : 'medium'} />
        </IconButton>
      </Tooltip>
      <Menu
        id={id}
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {items.map((it) => {
          const locked = !!it.decision && ui.locked;
          return (
            <MenuItem
              key={it.key}
              disabled={it.disabled || locked}
              onClick={() => {
                setAnchor(null);
                it.onClick();
              }}
            >
              {it.icon ? <ListItemIcon>{it.icon}</ListItemIcon> : null}
              <ListItemText primary={it.label} secondary={locked ? ui.lockShort : it.hint} />
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}

/** A patient name that opens their detail. */
export function PatientLink({ patientId, size = 14.5, bold = 600 }: { patientId: string; size?: number; bold?: number }) {
  const ui = useBoardUi();
  return (
    <Link
      component="button"
      type="button"
      underline="hover"
      onClick={() => ui.selectPatient(patientId)}
      sx={{ fontSize: size, fontWeight: bold, color: 'text.primary', textAlign: 'left', verticalAlign: 'baseline' }}
    >
      {ui.nameOf(patientId)}
    </Link>
  );
}

export function DueText({ step, size = 13.5 }: { step?: Step; size?: number }) {
  const tones = useTones();
  const due = dueInfo(step);
  if (!due) return null;
  return (
    <Box component="span" sx={{ fontSize: size, fontWeight: due.tone === 'grey' ? 400 : 600, color: due.tone === 'grey' ? 'text.secondary' : tones[due.tone].fg }}>
      {due.text}
    </Box>
  );
}
