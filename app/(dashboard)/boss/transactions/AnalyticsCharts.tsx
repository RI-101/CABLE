"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar
} from "recharts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

const PALETTE = ["#6366F1", "#10B981", "#F59E0B", "#EF4444", "#06B6D4", "#A855F7"];

export function AnalyticsCharts({
  revenueSeries,
  networkNames,
  byMethod,
  jobStatus,
  networkDistribution
}: {
  revenueSeries: Array<Record<string, number | string>>;
  networkNames: string[];
  byMethod: Record<string, number>;
  jobStatus: Record<string, number>;
  networkDistribution: Array<{ name: string; value: number; total: number; expiring: number }>;
}) {
  const methodData = Object.entries(byMethod).map(([k, v]) => ({ name: k, value: v }));
  const jobData = Object.entries(jobStatus).map(([k, v]) => ({ name: k, value: v }));

  const hasRevenue = revenueSeries.some((r) => Number(r.total ?? 0) > 0);

  return (
    <div className="grid lg:grid-cols-3 gap-6">
      <Card className="lg:col-span-2">
        <CardHeader>
          <h2 className="text-sm font-medium">Revenue · last 6 months</h2>
        </CardHeader>
        <CardBody>
          {hasRevenue ? (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={revenueSeries}>
                <CartesianGrid stroke="#1E1E2E" strokeDasharray="3 3" />
                <XAxis dataKey="period" stroke="#94A3B8" tick={{ fontSize: 11 }} />
                <YAxis stroke="#94A3B8" tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ background: "#12121A", border: "1px solid #1E1E2E", borderRadius: 8 }}
                  labelStyle={{ color: "#F8F8FF" }}
                />
                <Legend />
                {networkNames.map((name, i) => (
                  <Line
                    key={name}
                    type="monotone"
                    dataKey={name}
                    stroke={PALETTE[i % PALETTE.length]}
                    strokeWidth={2}
                    dot={false}
                  />
                ))}
                <Line type="monotone" dataKey="total" stroke="#F8F8FF" strokeWidth={2} strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[280px] flex items-center justify-center text-sm text-text-muted">
              No payments recorded yet. Once you record a payment from a customer page,
              the chart will fill in.
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Active subscribers by network</h2>
        </CardHeader>
        <CardBody>
          {networkDistribution.some((d) => d.value > 0) ? (
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={networkDistribution}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={50}
                  outerRadius={90}
                  paddingAngle={3}
                >
                  {networkDistribution.map((_, i) => (
                    <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ background: "#12121A", border: "1px solid #1E1E2E", borderRadius: 8 }}
                  formatter={(v) => (typeof v === "number" ? v.toLocaleString("en-IN") : String(v))}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[280px] flex items-center justify-center text-sm text-text-muted">
              Sync from Hathway first.
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Payments by method</h2>
        </CardHeader>
        <CardBody>
          {methodData.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={methodData}>
                <CartesianGrid stroke="#1E1E2E" strokeDasharray="3 3" />
                <XAxis dataKey="name" stroke="#94A3B8" tick={{ fontSize: 11 }} />
                <YAxis stroke="#94A3B8" tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ background: "#12121A", border: "1px solid #1E1E2E", borderRadius: 8 }}
                  formatter={(v) => (typeof v === "number" ? `₹${v.toLocaleString("en-IN")}` : String(v))}
                />
                <Bar dataKey="value" fill="#6366F1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[220px] flex items-center justify-center text-sm text-text-muted">
              No payment data yet.
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Automation jobs status</h2>
        </CardHeader>
        <CardBody>
          {jobData.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={jobData}>
                <CartesianGrid stroke="#1E1E2E" strokeDasharray="3 3" />
                <XAxis dataKey="name" stroke="#94A3B8" tick={{ fontSize: 11 }} />
                <YAxis stroke="#94A3B8" tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ background: "#12121A", border: "1px solid #1E1E2E", borderRadius: 8 }}
                />
                <Bar dataKey="value" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[220px] flex items-center justify-center text-sm text-text-muted">
              No automation jobs yet.
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-medium">Network capacity</h2>
        </CardHeader>
        <CardBody>
          {networkDistribution.some((d) => d.total > 0) ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={networkDistribution} layout="vertical">
                <CartesianGrid stroke="#1E1E2E" strokeDasharray="3 3" />
                <XAxis type="number" stroke="#94A3B8" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" stroke="#94A3B8" tick={{ fontSize: 10 }} width={100} />
                <Tooltip
                  contentStyle={{ background: "#12121A", border: "1px solid #1E1E2E", borderRadius: 8 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="value" name="Active" stackId="a" fill="#10B981" />
                <Bar dataKey="expiring" name="Expiring 7d" stackId="a" fill="#F59E0B" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[220px] flex items-center justify-center text-sm text-text-muted">
              No metrics synced.
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
