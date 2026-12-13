"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface DailyAttendancePoint {
    date: string;
    attended: number;
    missed: number;
    percentage: number | null;
}

/**
 * Sessions attended vs missed, one bar per day. Kept in its own file so the
 * report page loads recharts only when the chart is shown.
 */
export default function StudentAttendanceChart({ data }: { data: DailyAttendancePoint[] }) {
    return (
        <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip
                        contentStyle={{ borderRadius: 12, borderColor: "#cbd5e1", fontSize: 12 }}
                        formatter={(v, name) => [String(v), name === "attended" ? "উপস্থিত" : "অনুপস্থিত"]}
                    />
                    <Legend
                        wrapperStyle={{ fontSize: 12, color: "#475569" }}
                        formatter={(v) => (v === "attended" ? "উপস্থিত (Present/Late/Field)" : "অনুপস্থিত")}
                    />
                    <Bar dataKey="attended" stackId="a" fill="#10B981" isAnimationActive={false} />
                    <Bar dataKey="missed" stackId="a" fill="#EF4444" isAnimationActive={false} />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}
