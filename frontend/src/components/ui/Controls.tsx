import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type AccentTone = 'ink' | 'copper' | 'sage' | 'crimson';

const ACCENT_MAP: Record<
  AccentTone,
  { fill: string; thumb: string; ring: string; text: string; switchBg: string }
> = {
  ink: {
    fill: '#181A1F',
    thumb: '#181A1F',
    ring: 'rgba(24, 26, 31, 0.09)',
    text: 'text-[#15171A]',
    switchBg: 'bg-[#181A1F]',
  },
  copper: {
    fill: '#C2591A',
    thumb: '#C2591A',
    ring: 'rgba(194, 89, 26, 0.14)',
    text: 'text-[#A84A12]',
    switchBg: 'bg-[#C2591A]',
  },
  sage: {
    fill: '#2B7A52',
    thumb: '#2B7A52',
    ring: 'rgba(43, 122, 82, 0.14)',
    text: 'text-[#236744]',
    switchBg: 'bg-[#2B7A52]',
  },
  crimson: {
    fill: '#B83232',
    thumb: '#B83232',
    ring: 'rgba(184, 50, 50, 0.14)',
    text: 'text-[#A62828]',
    switchBg: 'bg-[#B83232]',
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

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  tone?: AccentTone;
  size?: 'sm' | 'md';
  label?: string;
  title?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  tone = 'ink',
  size = 'md',
  label,
  title,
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

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label || title}
      title={title}
      onClick={() => onChange(!checked)}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      className={`toggle-track relative inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#181A1F]/25 ${trackClass} ${
        checked ? palette.switchBg : 'bg-[#D6D3CB] hover:bg-[#C9C5BB]'
      }`}
    >
      <span
        style={{
          width: `${thumbWidth}px`,
          height: `${baseThumb}px`,
          transform: `translateX(${thumbX}px)`,
        }}
        className="toggle-thumb pointer-events-none block rounded-full bg-white shadow-[0_1px_2px_rgba(21,23,26,0.24)]"
      />
    </button>
  );
};

export interface SoftSliderProps {
  label?: string;
  valueText?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  defaultValue?: number;
  onChange: (val: number) => void;
  tone?: AccentTone;
  bipolar?: boolean;
  disabled?: boolean;
  compact?: boolean;
  leftHint?: string;
  rightHint?: string;
  title?: string;
}

export const SoftSlider: React.FC<SoftSliderProps> = ({
  label,
  valueText,
  min,
  max,
  step,
  value,
  defaultValue,
  onChange,
  tone = 'ink',
  bipolar = false,
  disabled = false,
  compact = false,
  leftHint,
  rightHint,
  title,
}) => {
  const palette = ACCENT_MAP[tone];
  const span = max - min || 1;
  const clamped = Math.min(max, Math.max(min, value));
  const pct = ((clamped - min) / span) * 100;

  let fillLeft = 0;
  let fillWidth = pct;
  if (bipolar && min < 0 && max > 0) {
    const zeroPct = ((0 - min) / span) * 100;
    fillLeft = Math.min(zeroPct, pct);
    fillWidth = Math.abs(pct - zeroPct);
  }

  const handleReset = () => {
    if (defaultValue !== undefined && !disabled) {
      onChange(defaultValue);
    }
  };

  const resolvedTitle =
    title ||
    (defaultValue !== undefined ? 'Double-clic pour réinitialiser la valeur par défaut' : undefined);

  return (
    <div
      className={`flex flex-col transition-opacity duration-150 ${compact ? 'gap-0.5' : 'gap-1'} ${
        disabled ? 'opacity-40 pointer-events-none' : ''
      }`}
      title={resolvedTitle}
    >
      {(label || valueText) && (
        <div className="flex items-baseline justify-between gap-2">
          {label && (
            <span
              onDoubleClick={handleReset}
              className={`${compact ? 'text-[11px]' : 'text-xs'} font-medium text-[#5C6069] truncate ${
                defaultValue !== undefined ? 'cursor-pointer hover:text-[#15171A] transition-colors' : ''
              }`}
            >
              {label}
            </span>
          )}
          {valueText && (
            <span
              onDoubleClick={handleReset}
              className={`${compact ? 'text-[10.5px]' : 'text-[11px]'} font-technical font-medium shrink-0 ${palette.text} ${
                defaultValue !== undefined ? 'cursor-pointer' : ''
              }`}
            >
              {valueText}
            </span>
          )}
        </div>
      )}

      <div className="relative flex items-center h-5">
        <div className="pointer-events-none absolute inset-x-0 h-[3px] rounded-full bg-[#E1DFD8] overflow-hidden">
          {bipolar && min < 0 && max > 0 && (
            <div
              className="absolute top-0 bottom-0 w-px bg-[#B4B0A6]"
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
          type="range"
          min={min}
          max={max}
          step={step}
          value={clamped}
          disabled={disabled}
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
        <div className="flex items-center justify-between text-[10px] text-[#8E929B] -mt-0.5">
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
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
  fullWidth = false,
  className = '',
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
      ? 'px-2.5 py-1 text-[11px]'
      : size === 'sm'
      ? 'px-3 py-1 text-xs'
      : 'px-3.5 py-1.5 text-[12.5px]';

  const getActiveTextClass = (tone?: SegmentedOption<T>['activeTone']) => {
    switch (tone) {
      case 'sage':
        return 'text-[#236744]';
      case 'copper':
        return 'text-[#A84A12]';
      case 'crimson':
        return 'text-[#A62828]';
      default:
        return 'text-[#15171A]';
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center rounded-[9px] bg-[#E9E7E0] p-[3px] gap-0.5 ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
    >
      {indicator.ready && (
        <span
          aria-hidden="true"
          style={{
            transform: `translateX(${indicator.left - 3}px)`,
            width: `${indicator.width}px`,
            transition: animateSlide
              ? 'transform 175ms var(--ease-snappy), width 165ms var(--ease-snappy)'
              : 'none',
          }}
          className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-[6.5px] bg-white shadow-[0_1px_2px_rgba(21,23,26,0.09),0_0_0_0.5px_rgba(21,23,26,0.05)] will-change-transform"
        />
      )}

      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              btnRefs.current[opt.value] = node;
            }}
            type="button"
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[6.5px] font-medium transition-[color,transform] duration-150 active:scale-[0.97] cursor-pointer whitespace-nowrap ${pad} ${
              fullWidth ? 'flex-1' : ''
            } ${
              isActive
                ? getActiveTextClass(opt.activeTone)
                : 'text-[#666A73] hover:text-[#15171A]'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={`font-technical rounded px-1 py-[1px] text-[10px] font-medium leading-none transition-colors duration-150 ${
                  isActive ? 'bg-[#F3F2EE] text-[#15171A]' : 'bg-black/6 text-[#5C6069]'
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
