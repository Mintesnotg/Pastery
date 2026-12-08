"use client";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minutesForStep(step: number): string[] {
  const safe = step > 0 && 60 % step === 0 ? step : 15;
  return Array.from({ length: 60 / safe }, (_, i) => String(i * safe).padStart(2, "0"));
}

function parseValue(value: string): { hour: string; minute: string } {
  const match = HHMM.exec(value.trim());
  if (!match) return { hour: "", minute: "" };
  return { hour: match[1], minute: match[2] };
}

/** Snap a minute string to the nearest allowed step (ties round down). */
function snapMinute(minute: string, allowed: string[]): string {
  if (!minute || allowed.includes(minute)) return minute || allowed[0] || "00";
  const n = Number(minute);
  if (!Number.isFinite(n)) return allowed[0] || "00";
  let best = allowed[0] || "00";
  let bestDiff = Infinity;
  for (const m of allowed) {
    const diff = Math.abs(Number(m) - n);
    if (diff < bestDiff) {
      best = m;
      bestDiff = diff;
    }
  }
  return best;
}

type TimeSelect24Props = {
  value: string;
  onChange: (next: string) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
  /** Visual shell. `crust` matches place-order fields; `plain` matches dashboard forms. */
  variant?: "crust" | "plain";
  /** Minute increment. Default 15 (00, 15, 30, 45). */
  minuteStep?: 5 | 10 | 15 | 30;
  /** Show a muted "24h" hint inside the field. Default true. */
  showHint?: boolean;
};

/**
 * Compact 24-hour HH:mm picker: one bordered field, two borderless selects.
 * Value is always stored/emitted as HH:mm.
 */
export function TimeSelect24({
  value,
  onChange,
  id,
  disabled,
  className = "",
  variant = "plain",
  minuteStep = 15,
  showHint = true,
}: TimeSelect24Props) {
  const minutes = minutesForStep(minuteStep);
  const parsed = parseValue(value);
  const hour = parsed.hour;
  const minute = parsed.minute ? snapMinute(parsed.minute, minutes) : "";

  const emit = (nextHour: string, nextMinute: string) => {
    if (!nextHour) {
      onChange("");
      return;
    }
    const m = nextMinute ? snapMinute(nextMinute, minutes) : "00";
    onChange(`${nextHour}:${m}`);
  };

  const shell =
    variant === "crust"
      ? "h-[42px] w-full rounded-xl border border-crust/15 bg-cream/50 px-3"
      : "h-10 w-full rounded-lg border border-gray-200 bg-white px-3";

  const selectClass =
    "h-8 min-w-[3.25rem] appearance-none border-0 bg-transparent py-0 pl-1 pr-5 text-sm tabular-nums outline-none focus:ring-0 disabled:opacity-60 " +
    (variant === "crust" ? "text-crust-deep" : "text-gray-900");

  return (
    <div
      className={`inline-flex items-center gap-1 ${shell} ${disabled ? "opacity-60" : ""} ${className}`.trim()}
    >
      <label className="sr-only" htmlFor={id ? `${id}-hour` : undefined}>
        Hour (24h)
      </label>
      <select
        id={id ? `${id}-hour` : undefined}
        disabled={disabled}
        className={selectClass}
        value={hour}
        onChange={(e) => emit(e.target.value, minute || "00")}
        aria-label="Hour (00–23)"
      >
        <option value="">HH</option>
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>

      <span className="select-none text-sm font-medium text-gray-400" aria-hidden>
        :
      </span>

      <label className="sr-only" htmlFor={id ? `${id}-minute` : undefined}>
        Minute
      </label>
      <select
        id={id ? `${id}-minute` : undefined}
        disabled={disabled}
        className={selectClass}
        value={minute}
        onChange={(e) => emit(hour || "00", e.target.value)}
        aria-label={`Minute (step ${minuteStep})`}
      >
        <option value="">mm</option>
        {minutes.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>

      {showHint ? (
        <span className="ml-auto pl-2 text-[10px] font-medium uppercase tracking-wide text-gray-400">
          24h
        </span>
      ) : null}
    </div>
  );
}
