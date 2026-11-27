import { Box, Tooltip, useTheme, type SxProps, type Theme } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import type { ReactNode } from 'react';
import { isCategory, type CheckResult, type CriterionKind, type CriterionTag, type Match } from '@/domain/matching';
import { categoryColors, type CategoryColor } from '@/theme/tokens';
import { useTones } from '@/components/ui';
import { TIP_SLOT } from './parts';

// SR26: one chip for every criterion on the board, so the room sees at a glance what a trial or
// cohort is about and why a patient fits it. Two category colors (tumour type, biomarker);
// everything else is neutral. Four states, and the glyph carries the state, never the color
// alone:
// - plain: a trial or cohort with no patient, outlined in its category color;
// - met: filled, with ✓ (an exclusion such as "EGFR/ALK neg" stays outlined, never a target);
// - not met: red, with ✗;
// - unknown (the result is missing): amber, with ?.

export type ChipState = 'plain' | 'met' | 'not_met' | 'unknown';
type Family = 'tumour' | 'biomarker' | 'neutral';

/** Tumour type and stage share the tumour color; biomarkers have theirs; the rest is neutral. */
const familyOf = (kind: CriterionKind): Family => (kind === 'tumour' || kind === 'stage' ? 'tumour' : kind === 'biomarker' ? 'biomarker' : 'neutral');

export function useCategoryColor(kind: CriterionKind): CategoryColor {
  return categoryColors[useTheme().palette.mode === 'dark' ? 'dark' : 'light'][familyOf(kind)];
}

const GLYPH: Record<ChipState, string> = { plain: '', met: '✓', not_met: '✗', unknown: '?' };
const STATE_WORD: Record<ChipState, string> = { plain: '', met: 'met', not_met: 'not met', unknown: 'result missing' };

export function CritChip({
  kind,
  label,
  state = 'plain',
  exclusion = false,
  size = 'md',
  tip,
  tone,
  glyph,
  focusable = false,
  sx,
}: {
  kind: CriterionKind;
  label: ReactNode;
  state?: ChipState;
  exclusion?: boolean;
  size?: 'md' | 'sm';
  /** tooltip, for the evidence ("Trial wants X · patient has Y") */
  tip?: ReactNode;
  /** a blocked reason (not a criterion) may be amber or grey instead of red */
  tone?: 'red' | 'amber' | 'grey';
  /** overrides the state's glyph ("⚠" on a cost chip); '' for none */
  glyph?: string;
  /** reachable by Tab, so its tooltip opens from the keyboard too */
  focusable?: boolean;
  sx?: SxProps<Theme>;
}) {
  const tones = useTones();
  const fam = useCategoryColor(kind);
  const sm = size === 'sm';
  let fg = fam.fg;
  let bg = 'transparent';
  let border = fam.border;
  if (state === 'not_met' || state === 'unknown') {
    const t = tones[tone ?? (state === 'not_met' ? 'red' : 'amber')];
    fg = t.fg;
    bg = t.bg;
    border = t.solid;
  } else if (state === 'met' && !exclusion) {
    fg = fam.onSolid;
    bg = fam.solid;
    border = fam.solid;
  } else if (tone) {
    const t = tones[tone];
    fg = t.fg;
    bg = t.bg;
    border = t.border;
  }
  const g = glyph ?? GLYPH[state];
  const chip = (
    <Box
      component="span"
      tabIndex={focusable ? 0 : undefined}
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          gap: sm ? 0.375 : 0.5,
          height: sm ? 22 : 28,
          px: sm ? 0.75 : 1.125,
          borderRadius: 999,
          border: `${sm ? 1 : 1.5}px solid ${border}`,
          bgcolor: bg,
          color: fg,
          fontSize: sm ? 12.5 : 14,
          fontWeight: 600,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          maxWidth: '100%',
          cursor: tip ? 'help' : 'default',
          '&:focus-visible': { outline: `2px solid ${border}`, outlineOffset: 2 },
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {g ? (
        <Box component="span" aria-hidden="true" sx={{ fontWeight: 800, fontSize: sm ? 12.5 : 14.5 }}>
          {g}
        </Box>
      ) : null}
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {label}
      </Box>
      {STATE_WORD[state] ? <Box component="span" sx={visuallyHidden}>{`, ${STATE_WORD[state]}`}</Box> : null}
    </Box>
  );
  return tip ? (
    <Tooltip title={tip} describeChild slotProps={TIP_SLOT}>
      {chip}
    </Tooltip>
  ) : (
    chip
  );
}

/** Mid-sentence: "After platinum…" reads "after platinum…"; "Stage IV", "NSCLC", "HR-positive" keep their capitals. */
const midSentence = (s: string) => (/^(?!Stage\b)[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** "Trial wants Stage IV · patient has Stage IVA": the evidence for one check. */
export const evidence = (c: CheckResult) => `Trial wants ${midSentence(c.trialWants)} · patient has ${c.patientHas}`;

/** The label of a check that is not met or unknown: "Stage IIIC (needs IV)", "KRAS G12C". */
export function checkLabel(c: CheckResult): string {
  if (c.isStage && c.outcome === 'not_met') return `${c.patientHas} (needs ${c.trialWants.replace(/^Stage /, '')})`;
  return c.short;
}

/** One check as a chip, in its state for this patient. */
export function CheckChip({ check: c, size = 'md' }: { check: CheckResult; size?: 'md' | 'sm' }) {
  const state: ChipState = c.outcome;
  return <CritChip kind={c.kind} label={checkLabel(c)} state={state} exclusion={c.exclusion} size={size} tip={evidence(c)} />;
}

/** "+3 more met": the neutral checks the patient meets, each listed in its tooltip. */
export function MoreMetChip({ checks, size = 'md' }: { checks: CheckResult[]; size?: 'md' | 'sm' }) {
  if (!checks.length) return null;
  return (
    <CritChip
      kind="other"
      label={`+${checks.length} more met`}
      state="plain"
      tone="grey"
      size={size}
      focusable
      tip={
        <Box component="ul" sx={{ m: 0, pl: 2, py: 0.25 }}>
          {checks.map((c) => (
            <li key={c.label + c.short}>{evidence(c)}</li>
          ))}
        </Box>
      }
    />
  );
}

/**
 * Why the patient fits this slot, at a glance (SR26, SR27): the cohort's tumour type and
 * biomarker chips in their state for this patient, any other check not met or unknown, and
 * (with `more`) the rest of what they meet folded into "+N more met".
 */
export function MatchChips({ match, size = 'md', more = true, sx }: { match?: { checks: Match['checks'] }; size?: 'md' | 'sm'; more?: boolean; sx?: SxProps<Theme> }) {
  if (!match) return null;
  const cat = match.checks.filter((c) => isCategory(c.kind));
  const open = match.checks.filter((c) => !isCategory(c.kind) && c.outcome !== 'met');
  const met = match.checks.filter((c) => !isCategory(c.kind) && c.outcome === 'met');
  return (
    <Box component="span" sx={[{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: size === 'sm' ? 0.5 : 0.75, minWidth: 0 }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}>
      {cat.map((c) => (
        <CheckChip key={c.label + c.short} check={c} size={size} />
      ))}
      {open.map((c) => (
        <CheckChip key={c.label + c.short} check={c} size={size} />
      ))}
      {more ? <MoreMetChip checks={met} size={size} /> : null}
    </Box>
  );
}

/** A trial's or a cohort's chips, with no patient: outlined in their category color. */
export function TagChips({ tags, size = 'md', sx }: { tags: CriterionTag[]; size?: 'md' | 'sm'; sx?: SxProps<Theme> }) {
  if (!tags.length) return null;
  return (
    <Box component="span" sx={[{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: size === 'sm' ? 0.5 : 0.75, minWidth: 0 }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}>
      {tags.map((t) => (
        <CritChip key={t.short} kind={t.kind} label={t.short} exclusion={t.exclusion} size={size} tip={t.wants !== t.short ? t.wants : undefined} />
      ))}
    </Box>
  );
}
