import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { HelpCircle, RotateCcw } from 'lucide-react';
import { ACOUSTIC_GLOSSARY, type GlossaryTerm } from '../../utils/acousticGlossary';

export type AccentTone = 'ink' | 'copper' | 'sage' | 'crimson';

const ACCENT_MAP: Record<
  AccentTone,
  { fill: string; thumb: string; ring: string; textClass: string; switchStyle: string }
> = {
  ink: {
    fill: 'var(--bg-ink)',
    thumb: 'var(--bg-ink)',
    ring: 'var(--bg-hover)',
    textClass: 'text-[var(--text-primary)]',
    switchStyle: 'bg-[var(--bg-ink)]',
  },
  copper: {
    fill: 'var(--accent-copper)',
    thumb: 'var(--accent-copper)',
    ring: 'var(--accent-copper-soft)',
    textClass: 'text-[var(--accent-copper-text)]',
    switchStyle: 'bg-[var(--accent-copper)]',
  },
  sage: {
    fill: 'var(--accent-sage)',
    thumb: 'var(--accent-sage)',
    ring: 'var(--accent-sage-soft)',
    textClass: 'text-[var(--accent-sage)]',
    switchStyle: 'bg-[var(--accent-sage)]',
  },
  crimson: {
    fill: 'var(--accent-crimson)',
    thumb: 'var(--accent-crimson)',
    ring: 'var(--accent-crimson-soft)',
    textClass: 'text-[var(--accent-crimson)]',
    switchStyle: 'bg-[var(--accent-crimson)]',
  },
};

export function useAnimatedPresence(isOpen: boolean, exitMs = 150) {
  const [rendered, setRendered] = useState(isOpen);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (rendered) {
      setClosing(true);
      const id = window.setTimeout(() => {
        setRendered(false);
        setClosing(false);
      }, exitMs);
      return () => window.clearTimeout(id);
    }
  }, [isOpen, exitMs, rendered]);

  return { rendered, closing };
}

export const SmoothCollapse: React.FC<{
  open: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ open, children, className = '' }) => (
  <div className={`collapse-grid ${className}`} data-open={open ? 'true' : 'false'}>
    <div className="collapse-inner">{children}</div>
  </div>
);

export const InfoTip: React.FC<{
  term: GlossaryTerm;
  align?: 'left' | 'right';
}> = ({ term, align = 'left' }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const entry = ACOUSTIC_GLOSSARY[term];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!entry) return null;

  return (
    <span ref={wrapRef} className="relative inline-flex items-center align-middle">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Explication : ${entry.term}`}
        aria-expanded={open}
        title={entry.term}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="tooltip"
          className={`studio-popover animate-popover-in absolute top-[calc(100%+6px)] z-50 w-64 rounded-lg p-3 text-left shadow-lg ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="text-[11.5px] font-semibold text-[var(--text-primary)] mb-1">
            {entry.term}
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {entry.summary}
          </p>
        </div>
      )}
    </span>
  );
};

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  tone?: AccentTone;
  size?: 'sm' | 'md';
  label?: string;
  title?: string;
  disabled?: boolean;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  tone = 'ink',
  size = 'md',
  label,
  title,
  disabled = false,
}) => {
  const [pressed, setPressed] = useState(false);
  const palette = ACCENT_MAP[tone];

  const isSm = size === 'sm';
  const trackClass = isSm ? 'w-8 h-[18px]' : 'w-9 h-[20px]';
  const baseThumb = isSm ? 14 : 16;
  const squishDelta = isSm ? 3 : 3.5;
  const travel = isSm ? 14 : 16;

  const thumbWidth = pressed ? baseThumb + squishDelta : baseThumb;
  const thumbX = checked ? travel - (pressed ? squishDelta : 0) : 0;

  const thumbBg =
    checked && tone === 'ink'
      ? 'bg-[var(--text-on-ink)]'
      : checked && tone === 'copper'
      ? 'bg-[var(--text-on-copper)]'
      : 'bg-[#FFFFFF]';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label || title || 'Activer ou désactiver'}
      title={title}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      onPointerDown={() => !disabled && setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      className={`toggle-track relative inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] ${trackClass} ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      } ${
        checked
          ? palette.switchStyle
          : 'bg-[var(--switch-off-bg)] hover:bg-[var(--switch-off-hover)]'
      }`}
    >
      <span
        style={{
          width: `${thumbWidth}px`,
          height: `${baseThumb}px`,
          transform: `translateX(${thumbX}px)`,
        }}
        className={`toggle-thumb pointer-events-none block rounded-full shadow-sm ${thumbBg}`}
      />
    </button>
  );
};

export interface SoftSliderProps {
  label?: string;
  ariaLabel?: string;
  valueText?: string;
  unit?: string;
  displayScale?: number;
  infoTerm?: GlossaryTerm;
  min: number;
  max: number;
  step: number;
  value: number;
  defaultValue?: number;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
  onDragStart?: () => void;
  tone?: AccentTone;
  bipolar?: boolean;
  disabled?: boolean;
  compact?: boolean;
  leftHint?: string;
  rightHint?: string;
  title?: string;
}

function roundToPrecision(val: number, step: number): number {
  const decimals = Math.max(0, (step.toString().split('.')[1] || '').length + 1);
  return Number(val.toFixed(Math.min(4, decimals)));
}

export const SoftSlider: React.FC<SoftSliderProps> = ({
  label,
  ariaLabel,
  valueText,
  unit,
  displayScale = 1,
  infoTerm,
  min,
  max,
  step,
  value,
  defaultValue,
  onChange,
  onCommit,
  onDragStart,
  tone = 'ink',
  bipolar = false,
  disabled = false,
  compact = false,
  leftHint,
  rightHint,
  title,
}) => {
  const inputId = useId();
  const palette = ACCENT_MAP[tone];
  const span = max - min || 1;
  const clamped = Math.min(max, Math.max(min, value));
  const pct = ((clamped - min) / span) * 100;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const numberInputRef = useRef<HTMLInputElement | null>(null);
  const draggingRef = useRef(false);

  const isModified =
    defaultValue !== undefined && Math.abs(clamped - defaultValue) > Math.max(step * 0.4, 1e-4);

  let fillLeft = 0;
  let fillWidth = pct;
  if (bipolar && min < 0 && max > 0) {
    const zeroPct = ((0 - min) / span) * 100;
    fillLeft = Math.min(zeroPct, pct);
    fillWidth = Math.abs(pct - zeroPct);
  }

  const handleReset = () => {
    if (defaultValue !== undefined && !disabled) {
      const next = Math.min(max, Math.max(min, defaultValue));
      onChange(next);
      onCommit?.(next);
    }
  };

  const openEditor = () => {
    if (disabled) return;
    const scaledStep = step * displayScale;
    const dec = scaledStep >= 1 ? 0 : Math.max(0, (scaledStep.toString().split('.')[1] || '').length);
    setDraft((clamped * displayScale).toFixed(dec));
    setEditing(true);
  };

  useEffect(() => {
    if (editing && numberInputRef.current) {
      numberInputRef.current.focus();
      numberInputRef.current.select();
    }
  }, [editing]);

  const commitDraft = () => {
    setEditing(false);
    const parsed = Number(draft.replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    const raw = parsed / displayScale;
    const next = Math.min(max, Math.max(min, roundToPrecision(raw, step)));
    onChange(next);
    onCommit?.(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if ((e.key === 'Backspace' || e.key === 'Delete') && defaultValue !== undefined) {
      e.preventDefault();
      handleReset();
      return;
    }

    let delta = 0;
    const fineStep = Math.max(step * 0.2, step >= 1 ? 0.5 : step);
    const coarseStep = Math.min(span * 0.25, step * 10);

    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      if (e.shiftKey) {
        delta = fineStep;
      } else {
        return; // let native input handle normal step; commit on keyUp
      }
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      if (e.shiftKey) {
        delta = -fineStep;
      } else {
        return;
      }
    } else if (e.key === 'PageUp') {
      delta = coarseStep;
    } else if (e.key === 'PageDown') {
      delta = -coarseStep;
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
      onCommit?.(min);
      return;
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
      onCommit?.(max);
      return;
    }

    if (delta !== 0) {
      e.preventDefault();
      const next = Math.min(max, Math.max(min, roundToPrecision(clamped + delta, fineStep)));
      onChange(next);
      onCommit?.(next);
    }
  };

  const displayValue =
    valueText ?? (unit ? `${clamped} ${unit}` : String(clamped));

  const resolvedTitle =
    title ||
    (defaultValue !== undefined
      ? 'Double-clic pour réinitialiser · Cliquer sur la valeur pour saisir au clavier'
      : 'Cliquer sur la valeur pour saisir au clavier');

  return (
    <div
      className={`flex flex-col transition-opacity duration-150 ${compact ? 'gap-0.5' : 'gap-1'} ${
        disabled ? 'opacity-45 pointer-events-none' : ''
      }`}
      title={resolvedTitle}
    >
      {(label || valueText || unit) && (
        <div className="flex items-center justify-between gap-1.5 min-h-[18px]">
          <div className="flex items-center gap-1 min-w-0">
            {label && (
              <label
                htmlFor={inputId}
                onDoubleClick={handleReset}
                className={`${compact ? 'text-[11px]' : 'text-xs'} font-medium text-[var(--text-secondary)] truncate ${
                  defaultValue !== undefined ? 'cursor-pointer hover:text-[var(--text-primary)] transition-colors' : ''
                }`}
              >
                {label}
              </label>
            )}
            {isModified && (
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: palette.fill }}
                title="Valeur modifiée par rapport au défaut"
              />
            )}
            {infoTerm && <InfoTip term={infoTerm} />}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isModified && (
              <button
                type="button"
                onClick={handleReset}
                aria-label={`Réinitialiser ${label || 'le paramètre'}`}
                title="Réinitialiser à la valeur par défaut"
                className="inline-flex h-4 w-4 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}

            {editing ? (
              <input
                ref={numberInputRef}
                type="number"
                min={min * displayScale}
                max={max * displayScale}
                step="any"
                aria-label={`Saisie directe : ${label || ariaLabel || 'valeur'}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitDraft();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditing(false);
                  }
                }}
                className="font-technical w-16 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-right text-[11px] font-medium text-[var(--text-primary)]"
              />
            ) : (
              <button
                type="button"
                onClick={openEditor}
                onDoubleClick={handleReset}
                aria-label={`Modifier numériquement ${label || ariaLabel || 'la valeur'} (${displayValue})`}
                title="Cliquer pour saisir une valeur exacte"
                className={`${compact ? 'text-[10.5px]' : 'text-[11px]'} font-technical font-medium rounded px-1 py-0.5 -mr-1 hover:bg-[var(--bg-hover)] cursor-text transition-colors ${palette.textClass}`}
              >
                {displayValue}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative flex items-center h-5">
        <div className="pointer-events-none absolute inset-x-0 h-[3px] rounded-full bg-[var(--slider-track)] overflow-hidden">
          {bipolar && min < 0 && max > 0 && (
            <div
              className="absolute top-0 bottom-0 w-px bg-[var(--slider-zero)]"
              style={{ left: `${((0 - min) / span) * 100}%` }}
            />
          )}
          <div
            className="absolute top-0 bottom-0 rounded-full"
            style={{
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
              backgroundColor: palette.fill,
            }}
          />
        </div>

        <input
          id={inputId}
          type="range"
          min={min}
          max={max}
          step={step}
          value={clamped}
          disabled={disabled}
          aria-label={ariaLabel || label}
          aria-valuetext={displayValue}
          onPointerDown={() => {
            draggingRef.current = true;
            onDragStart?.();
          }}
          onPointerUp={() => {
            if (draggingRef.current) {
              draggingRef.current = false;
              onCommit?.(clamped);
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => {
            if (
              e.key === 'ArrowLeft' ||
              e.key === 'ArrowRight' ||
              e.key === 'ArrowUp' ||
              e.key === 'ArrowDown'
            ) {
              onCommit?.(Number((e.target as HTMLInputElement).value));
            }
          }}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={handleReset}
          style={
            {
              '--thumb-color': palette.thumb,
              '--thumb-ring': palette.ring,
            } as React.CSSProperties
          }
          className="soft-range relative z-10"
        />
      </div>

      {(leftHint || rightHint) && (
        <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)] -mt-0.5">
          <span>{leftHint}</span>
          <span>{rightHint}</span>
        </div>
      )}
    </div>
  );
};

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  title?: string;
  activeTone?: 'default' | 'sage' | 'copper' | 'crimson';
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
  ariaLabel?: string;
  role?: 'radiogroup' | 'tablist';
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
  fullWidth = false,
  className = '',
  ariaLabel,
  role = 'radiogroup',
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const [animateSlide, setAnimateSlide] = useState(false);

  const measure = () => {
    const activeBtn = btnRefs.current[value];
    if (!activeBtn) return;
    setIndicator((prev) => {
      const next = { left: activeBtn.offsetLeft, width: activeBtn.offsetWidth, ready: true };
      if (prev.ready && (prev.left !== next.left || prev.width !== next.width)) {
        setAnimateSlide(true);
      }
      return next;
    });
  };

  useLayoutEffect(() => {
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.map((o) => `${o.value}:${o.label}:${o.badge ?? ''}`).join('|')]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const pad =
    size === 'xs'
      ? 'px-2.5 py-1 text-[11.5px]'
      : size === 'sm'
      ? 'px-3 py-1 text-xs'
      : 'px-3.5 py-1.5 text-[12.5px]';

  const getActiveTextClass = (tone?: SegmentedOption<T>['activeTone']) => {
    switch (tone) {
      case 'sage':
        return 'text-[var(--accent-sage)]';
      case 'copper':
        return 'text-[var(--accent-copper-text)]';
      case 'crimson':
        return 'text-[var(--accent-crimson)]';
      default:
        return 'text-[var(--text-primary)]';
    }
  };

  const handleOptionKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % options.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + options.length) % options.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = options.length - 1;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      const nextOpt = options[nextIdx];
      onChange(nextOpt.value);
      btnRefs.current[nextOpt.value]?.focus();
    }
  };

  const itemRole = role === 'tablist' ? 'tab' : 'radio';

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      className={`relative inline-flex items-center rounded-[9px] bg-[var(--bg-well)] p-[3px] gap-0.5 ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
    >
      {indicator.ready && (
        <span
          aria-hidden="true"
          style={{
            transform: `translateX(${indicator.left - 3}px)`,
            width: `${indicator.width}px`,
            boxShadow: 'var(--segment-shadow)',
            transition: animateSlide
              ? 'transform 165ms var(--ease-snappy), width 155ms var(--ease-snappy)'
              : 'none',
          }}
          className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-[6.5px] bg-[var(--bg-elevated)] will-change-transform"
        />
      )}

      {options.map((opt, idx) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              btnRefs.current[opt.value] = node;
            }}
            type="button"
            role={itemRole}
            aria-selected={role === 'tablist' ? isActive : undefined}
            aria-checked={role === 'radiogroup' ? isActive : undefined}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleOptionKeyDown(e, idx)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[6.5px] font-medium transition-[color,transform] duration-140 active:scale-[0.97] cursor-pointer whitespace-nowrap ${pad} ${
              fullWidth ? 'flex-1' : ''
            } ${
              isActive
                ? getActiveTextClass(opt.activeTone)
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={`font-technical rounded px-1 py-[1px] text-[10.5px] font-medium leading-none transition-colors duration-140 ${
                  isActive
                    ? 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                }`}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
