import { Box, Button, IconButton, Link, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip, Typography, type ButtonProps, type SxProps, type Theme } from '@mui/material';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import { useId, useState, type ReactNode } from 'react';
import type { Step } from '@/domain/types';
import { isOpeningSoon, type NearFutureItem } from '@/domain/board';
import { fmtShort } from '@/domain/dates';
import { useStore } from '@/state/store';
import { useTone, useTones, type ToneName } from '@/components/ui';
import { dueInfo, useBoardUi } from './boardUi';

// Building blocks shared by the agenda, the patient detail, the trial view and the matrix.
// Sizes are for a projected screen: body text 14-15px, nothing that matters below 13px.

/**
 * A decision button (Commit, Place, Dismiss, Remove, Assign physician). After Finish meeting the
 * board is read-only (SR18): the button stays visible, disabled, and its tooltip says why.
 */
export function DecisionButton({ disabled, ...props }: ButtonProps) {
  const ui = useBoardUi();
  if (!ui.locked) return <Button disabled={disabled} {...props} />;
  return (
    <Tooltip title={ui.lockReason}>
      <Box component="span" sx={{ display: 'inline-flex' }}>
        <Button {...props} disabled />
      </Box>
    </Tooltip>
  );
}

/**
 * Near future chips (SR23): "Opening soon" only for a dated opening in the next 4 weeks; the rest
 * is "On hold"; a committed slot that may reopen is "Held for consent".
 */
export function nearFutureChip(n: NearFutureItem): { label: string; tone: ToneName } {
  switch (n.kind) {
    case 'opens_on':
      return isOpeningSoon(n) ? { label: `opening soon · ${fmtShort(n.date!)}`, tone: 'amber' } : { label: `on hold until ${fmtShort(n.date!)}`, tone: 'grey' };
    case 'no_date':
      return { label: 'on hold, no date', tone: 'grey' };
    case 'consent':
      return { label: 'held for consent', tone: 'blue' };
    case 'may_return':
      return { label: `may reopen ${fmtShort(n.date!)}`, tone: 'blue' };
  }
}

export type Outcome = 'gets' | 'without' | 'unaffected';

const OUTCOME: Record<Outcome, { tone: ToneName; label: string }> = {
  gets: { tone: 'green', label: 'gets a slot' },
  without: { tone: 'red', label: 'no slot' },
  unaffected: { tone: 'grey', label: 'unaffected' },
};

export interface ConsequenceLine {
  outcome: Outcome;
  text: ReactNode;
}

/** A patient name inside a consequence line: bold, so the room finds who it is about. */
export function Who({ children }: { children: ReactNode }) {
  return (
    <Box component="b" sx={{ fontWeight: 700 }}>
      {children}
    </Box>
  );
}

/**
 * What a decision means for everyone else (SR21): the line the room argues about. One line per
 * patient, 17 to 18px, names in bold, an icon and a color per outcome (gets a slot, no slot,
 * unaffected) so it reads without the color too.
 */
export function Consequence({ lines, size = 17.5, label = 'What this means for others' }: { lines: ConsequenceLine[]; size?: number; label?: string }) {
  const tones = useTones();
  if (!lines.length) return null;
  return (
    <Box component="ul" aria-label={label} sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {lines.map((l, i) => {
        const t = tones[OUTCOME[l.outcome].tone];
        const Icon = l.outcome === 'gets' ? CheckCircleOutlineIcon : l.outcome === 'without' ? CancelOutlinedIcon : RadioButtonUncheckedIcon;
        return (
          <Box component="li" key={i} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, fontSize: size, lineHeight: 1.45 }}>
            <Icon aria-label={OUTCOME[l.outcome].label} sx={{ color: l.outcome === 'unaffected' ? 'text.secondary' : t.solid, fontSize: size + 3, mt: '2px', flexShrink: 0 }} />
            <Box component="span" sx={{ color: l.outcome === 'unaffected' ? 'text.secondary' : 'text.primary' }}>
              {l.text}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

/** A section heading inside the detail pane: "PROPOSED SLOT", "OTHER SLOTS FOR THIS PATIENT". */
export function SectionLabel({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Typography
      component="h3"
      sx={[
        { fontSize: 12.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 },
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

/**
 * A patient's relation to a slot ("Queued for Optimized Match · proposed to Nair"): a colored
 * dot and short text, not a chip, because it is not a control. From the Nov 21 Slots column
 * refinement, now used wherever the board lists slots for a patient.
 */
export function RelationLine({ text, tone, nowrap = false, size = 13.5 }: { text: string; tone: ToneName; nowrap?: boolean; size?: number }) {
  const t = useTone(tone);
  return (
    <Box
      component="span"
      title={nowrap ? text : undefined}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0, maxWidth: '100%', fontSize: size, fontWeight: 600, color: t.fg, lineHeight: 1.4 }}
    >
      <Box component="span" aria-hidden="true" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: t.solid, flexShrink: 0 }} />
      <Box component="span" sx={nowrap ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 } : undefined}>
        {text}
      </Box>
    </Box>
  );
}

/** Tooltips on the board carry evidence the room reads: larger than the app's 12px default. */
export const TIP_SLOT = { tooltip: { sx: { fontSize: 13.5, lineHeight: 1.45, maxWidth: 380, py: 0.75 } } } as const;

/** A slot name that opens By trial on that slot (SR2). Its tooltip is the cohort's population (SR27). */
export function OpeningLink({ openingId, full = false, size = 15, bold = true }: { openingId: string; full?: boolean; size?: number; bold?: boolean }) {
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
        onClick={() => ui.openTrial(ov.trial.id, openingId)}
        sx={{ fontSize: size, fontWeight: bold ? 700 : 500, color: 'text.primary', textAlign: 'left', verticalAlign: 'baseline', textDecorationColor: 'currentColor' }}
      >
        {full ? ov.full : ov.short}
      </Link>
    </Tooltip>
  );
}

/** A card's kind, before its name: "PROPOSED · Trial B › Cohort 1". */
export function CardLabel({ children, tone }: { children: ReactNode; tone: ToneName }) {
  const t = useTone(tone);
  return (
    <Box component="span" sx={{ fontSize: 12.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: t.fg, whiteSpace: 'nowrap' }}>
      {children}
    </Box>
  );
}

/** An ⓘ that explains something in a tooltip; reachable by Tab. */
export function InfoTip({ title, label, size = 20 }: { title: ReactNode; label: string; size?: number }) {
  return (
    <Tooltip title={title} describeChild slotProps={TIP_SLOT}>
      <IconButton size="small" aria-label={label} sx={{ p: 0.25, color: 'text.secondary' }}>
        <InfoOutlinedIcon sx={{ fontSize: size }} />
      </IconButton>
    </Tooltip>
  );
}

export interface MoreItem {
  key: string;
  label: string;
  onClick: () => void;
  /** a meeting decision: disabled after Finish meeting, with the reason (SR18) */
  decision?: boolean;
  disabled?: boolean;
  hint?: string;
  icon?: ReactNode;
}

/**
 * A ⋯ menu for the secondary actions of a card or a row (SR24): one obvious action stays on the
 * card, the rest live here. Renders nothing without items.
 */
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
              <ListItemText primary={it.label} secondary={locked ? 'Read-only: the meeting finished' : it.hint} />
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}

/** A patient name that opens their detail. */
export function PatientLink({ patientId, size = 14.5 }: { patientId: string; size?: number }) {
  const ui = useBoardUi();
  return (
    <Link
      component="button"
      type="button"
      underline="hover"
      onClick={() => ui.selectPatient(patientId)}
      sx={{ fontSize: size, fontWeight: 600, color: 'text.primary', textAlign: 'left', verticalAlign: 'baseline' }}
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

/** One bordered block in the detail pane (a slot, a blocked reason). */
export function Block({ tone, dashed = false, children, sx }: { tone?: ToneName; dashed?: boolean; children: ReactNode; sx?: SxProps<Theme> }) {
  const tones = useTones();
  const t = tone ? tones[tone] : undefined;
  return (
    <Box
      sx={[
        {
          p: 1.75,
          borderRadius: 2,
          border: '1px solid',
          borderStyle: dashed ? 'dashed' : 'solid',
          borderColor: t ? t.border : 'divider',
          borderLeft: t ? `4px solid ${t.solid}` : undefined,
          bgcolor: 'background.paper',
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {children}
    </Box>
  );
}
