type DateRangeFilterProps = {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  channel?: "all" | "retail" | "wholesale";
  onChannelChange?: (channel: "all" | "retail" | "wholesale") => void;
};

export function DateRangeFilter({
  from,
  to,
  onChange,
  channel,
  onChannelChange,
}: DateRangeFilterProps) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div>
        <label className="mb-1 block text-xs font-medium text-crust/70">From</label>
        <input
          type="date"
          value={from}
          onChange={(e) => onChange({ from: e.target.value, to })}
          className="rounded-lg border border-gray-200 px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-crust/70">To</label>
        <input
          type="date"
          value={to}
          onChange={(e) => onChange({ from, to: e.target.value })}
          className="rounded-lg border border-gray-200 px-3 py-2 text-sm"
        />
      </div>
      {onChannelChange ? (
        <div>
          <label className="mb-1 block text-xs font-medium text-crust/70">Channel</label>
          <select
            value={channel ?? "all"}
            onChange={(e) =>
              onChannelChange(e.target.value as "all" | "retail" | "wholesale")
            }
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm"
          >
            <option value="all">All</option>
            <option value="retail">Retail</option>
            <option value="wholesale">Wholesale</option>
          </select>
        </div>
      ) : null}
    </div>
  );
}
