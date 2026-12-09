"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type SimpleBarChartProps = {
  data: { name: string; value: number }[];
  color?: string;
};

export function SimpleBarChart({ data, color = "#8B4513" }: SimpleBarChartProps) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#EADBC8" />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#8B7355" interval={0} angle={-20} textAnchor="end" height={50} />
          <YAxis tick={{ fontSize: 11 }} stroke="#8B7355" width={40} allowDecimals={false} />
          <Tooltip
            contentStyle={{
              borderRadius: 12,
              borderColor: "#EADBC8",
              fontSize: 12,
            }}
          />
          <Bar dataKey="value" fill={color} radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
