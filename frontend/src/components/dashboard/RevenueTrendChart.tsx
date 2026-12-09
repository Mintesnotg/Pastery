"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Point = { date: string; value: number };

type RevenueTrendChartProps = {
  current: Point[];
  previous?: Point[];
  valueLabel?: string;
};

export function RevenueTrendChart({
  current,
  previous,
  valueLabel = "Current",
}: RevenueTrendChartProps) {
  const data = current.map((p, i) => ({
    date: p.date.slice(5),
    current: p.value,
    previous: previous?.[i]?.value ?? null,
  }));

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#EADBC8" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#8B7355" />
          <YAxis tick={{ fontSize: 11 }} stroke="#8B7355" width={48} />
          <Tooltip
            contentStyle={{
              borderRadius: 12,
              borderColor: "#EADBC8",
              fontSize: 12,
            }}
          />
          <Legend />
          <Line
            type="monotone"
            dataKey="current"
            name={valueLabel}
            stroke="#8B4513"
            strokeWidth={2}
            dot={false}
          />
          {previous ? (
            <Line
              type="monotone"
              dataKey="previous"
              name="Prior period"
              stroke="#C4A484"
              strokeWidth={2}
              strokeDasharray="4 4"
              dot={false}
            />
          ) : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
