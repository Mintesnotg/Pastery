type ProgressMeterProps = {
  label: string;
  value: number;
  max: number;
  helper?: string;
};

export function ProgressMeter({ label, value, max, helper }: ProgressMeterProps) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 1000) / 10) : 0;
  const over = max > 0 && value > max;

  return (
    <div className="rounded-2xl border border-crust/10 bg-white p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-crust-deep">{label}</p>
        <p className="text-sm text-crust/70">
          {value.toFixed(2)} / {max.toFixed(2)} ({pct}%)
        </p>
      </div>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-cream">
        <div
          className={`h-full rounded-full ${over ? "bg-red-600" : "bg-crust"}`}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      {helper ? <p className="mt-2 text-xs text-crust/60">{helper}</p> : null}
    </div>
  );
}
