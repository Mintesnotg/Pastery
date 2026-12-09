"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { DashboardSection } from "@/components/dashboard/DashboardSection";
import { DateRangeFilter } from "@/components/dashboard/DateRangeFilter";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { ProgressMeter } from "@/components/dashboard/ProgressMeter";
import { RevenueTrendChart } from "@/components/dashboard/RevenueTrendChart";
import { SimpleBarChart } from "@/components/dashboard/SimpleBarChart";
import { Toast, useToast } from "@/components/ui/Toast";
import { apiFetch, apiUrl, withPermission } from "@/lib/api";
import { defaultRangeDays, formatGbp } from "@/lib/dashboardDates";

type MeResponse = {
  permissions?: string[];
  user?: { roles?: string[] };
  roles?: string[];
};

type AdminDashboard = {
  range: { from: string; to: string; channel: string };
  previous_range: { from: string; to: string };
  timezone_note: string;
  kpis: {
    prepaid_revenue: number;
    prepaid_revenue_previous: number;
    prepaid_revenue_delta_pct: number;
    orders: number;
    orders_previous: number;
    orders_delta_pct: number;
    outstanding_ar: number;
    overdue_ar: number;
    overdue_count: number;
    open_collection_tasks: number;
  };
  series: {
    prepaid_revenue_by_day: { date: string; value: number }[];
    prepaid_revenue_by_day_previous: { date: string; value: number }[];
    orders_by_channel: { channel: string; count: number }[];
  };
  invoice_counts: { open: number; overdue: number; paid: number; void: number };
  production_today: { date: string; total: number; by_status: Record<string, number> };
  pending_standing_orders: {
    id: number;
    business_name: string;
    contact_email: string;
    preferred_time: string;
  }[];
  overdue_invoices: {
    id: number;
    invoice_number: string;
    due_date: string;
    amount_due: number;
    business_name: string;
  }[];
};

type MyDashboard = {
  range: { from: string; to: string };
  tier: "retail" | "cafe_credit" | "cafe_prepaid" | "cafe_pending";
  business: {
    id: number;
    business_name: string;
    approval_status: string;
    credit_tier: number;
    credit_limit: number;
    credit_balance: number;
    overdue_paused: boolean;
  } | null;
  kpis: {
    order_count: number;
    pending_count: number;
    completed_count: number;
    unpaid_prepaid_count: number;
    credit_limit: number | null;
    credit_balance: number | null;
    credit_available: number | null;
    outstanding_balance: number | null;
    overdue_amount: number | null;
    overdue_count: number | null;
  };
  series: { spend_by_day: { date: string; value: number }[] };
  top_products: { product_id: number | null; name: string; quantity: number }[];
  recent_orders: {
    id: number;
    total: number;
    status: string;
    channel: string;
    pickup_date: string;
    pickup_time: string;
    created_at: string;
  }[];
  invoices: {
    id: number;
    invoice_number: string;
    due_date: string;
    amount_due: number;
    display_status: "open" | "overdue";
  }[];
  standing: {
    total: number;
    active: number;
    pending: number;
    approved: number;
    rejected: number;
  } | null;
};

function rolesFromMe(me: MeResponse): string[] {
  return me.user?.roles ?? me.roles ?? [];
}

export default function DashboardHomePage() {
  const { toast, showToast, dismiss } = useToast();
  const [loadingMe, setLoadingMe] = useState(true);
  const [roles, setRoles] = useState<string[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/api/auth/me");
        if (!res.ok) {
          showToast("Could not load session", "error");
          return;
        }
        const data = (await res.json()) as MeResponse;
        if (cancelled) return;
        setRoles(rolesFromMe(data));
        setPermissions(data.permissions ?? []);
      } finally {
        if (!cancelled) setLoadingMe(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  const isAdmin = roles.includes("admin") || permissions.includes("view.orders");
  const isCafe = roles.includes("cafe");

  if (loadingMe) {
    return (
      <section className="flex items-center justify-center rounded-2xl border border-crust/10 bg-white p-12 shadow-sm">
        <Loader2 className="h-6 w-6 animate-spin text-crust" />
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <Toast toast={toast} onDismiss={dismiss} />
      {isAdmin ? (
        <AdminDashboardView showToast={showToast} />
      ) : (
        <CustomerDashboardView isCafe={isCafe} showToast={showToast} />
      )}
    </div>
  );
}

function AdminDashboardView({
  showToast,
}: {
  showToast: (msg: string, type?: "success" | "error") => void;
}) {
  const defaults = useMemo(() => defaultRangeDays(30), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [channel, setChannel] = useState<"all" | "retail" | "wholesale">("all");
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      if (channel !== "all") params.set("channel", channel);
      const res = await fetch(
        apiUrl(`/api/dashboard/admin?${params}`),
        withPermission("view.orders", { credentials: "include" }),
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast((json as { error?: string }).error ?? "Failed to load dashboard", "error");
        return;
      }
      setData(json as AdminDashboard);
    } finally {
      setLoading(false);
    }
  }, [from, to, channel, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const channelBars = useMemo(
    () =>
      (data?.series.orders_by_channel ?? []).map((c) => ({
        name: c.channel,
        value: c.count,
      })),
    [data],
  );

  const invoiceBars = useMemo(() => {
    if (!data) return [];
    return [
      { name: "Open", value: data.invoice_counts.open },
      { name: "Overdue", value: data.invoice_counts.overdue },
      { name: "Paid", value: data.invoice_counts.paid },
      { name: "Void", value: data.invoice_counts.void },
    ];
  }, [data]);

  const productionEntries = Object.entries(data?.production_today.by_status ?? {});
  const productionTotal = data?.production_today.total ?? 0;

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-crust/10 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-crust-deep">Dashboard</h1>
            <p className="mt-1 text-sm text-crust/70">
              Ops overview. Prepaid revenue uses captured payments; AR is current open invoices.
              Dates as of {data?.timezone_note ?? "Europe/London"}.
            </p>
          </div>
          <DateRangeFilter
            from={from}
            to={to}
            channel={channel}
            onChange={({ from: f, to: t }) => {
              setFrom(f);
              setTo(t);
            }}
            onChannelChange={setChannel}
          />
        </div>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-crust" />
        </div>
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard
              label="Prepaid revenue"
              value={formatGbp(data.kpis.prepaid_revenue)}
              deltaPct={data.kpis.prepaid_revenue_delta_pct}
              href="/dashboard/prepaid-orders"
            />
            <KpiCard
              label="Orders"
              value={String(data.kpis.orders)}
              deltaPct={data.kpis.orders_delta_pct}
              href="/dashboard/production"
            />
            <KpiCard
              label="Outstanding AR"
              value={formatGbp(data.kpis.outstanding_ar)}
              href="/dashboard/invoices"
            />
            <KpiCard
              label="Overdue AR"
              value={formatGbp(data.kpis.overdue_ar)}
              hint={`${data.kpis.overdue_count} invoice(s)`}
              href="/dashboard/invoices"
            />
            <KpiCard
              label="Open collections"
              value={String(data.kpis.open_collection_tasks)}
              href="/dashboard/collections"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DashboardSection
              title="Prepaid revenue trend"
              description={`Current vs prior ${data.previous_range.from} → ${data.previous_range.to}`}
            >
              <RevenueTrendChart
                current={data.series.prepaid_revenue_by_day}
                previous={data.series.prepaid_revenue_by_day_previous}
                valueLabel="Prepaid"
              />
            </DashboardSection>
            <DashboardSection title="Orders by channel">
              <SimpleBarChart data={channelBars} />
            </DashboardSection>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DashboardSection title="Invoice status" description="Current snapshot">
              <SimpleBarChart data={invoiceBars} color="#A0522D" />
            </DashboardSection>
            <DashboardSection
              title={`Production today (${data.production_today.date})`}
              description={`${productionTotal} non-cancelled order(s)`}
              action={
                <Link
                  href="/dashboard/production"
                  className="text-sm font-medium text-crust hover:underline"
                >
                  Open board
                </Link>
              }
            >
              {productionTotal === 0 ? (
                <p className="text-sm text-crust/60">No orders due for pickup today.</p>
              ) : (
                <div className="space-y-3">
                  {productionEntries.map(([status, count]) => (
                    <div key={status}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span className="capitalize text-crust-deep">{status}</span>
                        <span className="text-crust/70">
                          {count} ({productionTotal ? Math.round((count / productionTotal) * 100) : 0}
                          %)
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-cream">
                        <div
                          className="h-full rounded-full bg-crust"
                          style={{
                            width: `${productionTotal ? (count / productionTotal) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </DashboardSection>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DashboardSection
              title="Pending standing approvals"
              action={
                <Link
                  href="/dashboard/standing-orders-admin"
                  className="text-sm font-medium text-crust hover:underline"
                >
                  Review
                </Link>
              }
            >
              {data.pending_standing_orders.length === 0 ? (
                <p className="text-sm text-crust/60">No pending templates.</p>
              ) : (
                <ul className="divide-y divide-crust/10 text-sm">
                  {data.pending_standing_orders.map((row) => (
                    <li key={row.id} className="flex justify-between gap-2 py-2">
                      <span>
                        <span className="font-medium text-crust-deep">{row.business_name}</span>
                        <span className="block text-xs text-crust/55">{row.contact_email}</span>
                      </span>
                      <span className="text-crust/70">#{row.id} · {row.preferred_time}</span>
                    </li>
                  ))}
                </ul>
              )}
            </DashboardSection>
            <DashboardSection
              title="Overdue invoices"
              action={
                <Link
                  href="/dashboard/invoices"
                  className="text-sm font-medium text-crust hover:underline"
                >
                  All invoices
                </Link>
              }
            >
              {data.overdue_invoices.length === 0 ? (
                <p className="text-sm text-crust/60">No overdue invoices.</p>
              ) : (
                <ul className="divide-y divide-crust/10 text-sm">
                  {data.overdue_invoices.map((inv) => (
                    <li key={inv.id} className="flex justify-between gap-2 py-2">
                      <span>
                        <Link
                          href={`/dashboard/invoices/${inv.id}`}
                          className="font-medium text-crust-deep hover:underline"
                        >
                          {inv.invoice_number}
                        </Link>
                        <span className="block text-xs text-crust/55">{inv.business_name}</span>
                      </span>
                      <span className="text-right">
                        <span className="block font-medium text-red-700">
                          {formatGbp(inv.amount_due)}
                        </span>
                        <span className="text-xs text-crust/55">due {inv.due_date}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </DashboardSection>
          </div>
        </>
      ) : null}
    </section>
  );
}

function CustomerDashboardView({
  isCafe,
  showToast,
}: {
  isCafe: boolean;
  showToast: (msg: string, type?: "success" | "error") => void;
}) {
  const defaults = useMemo(() => defaultRangeDays(90), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [data, setData] = useState<MyDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to });
      const res = await apiFetch(`/api/dashboard/me?${params}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast((json as { error?: string }).error ?? "Failed to load dashboard", "error");
        return;
      }
      setData(json as MyDashboard);
    } finally {
      setLoading(false);
    }
  }, [from, to, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const productBars = useMemo(
    () =>
      (data?.top_products ?? []).map((p) => ({
        name: p.name.length > 18 ? `${p.name.slice(0, 16)}…` : p.name,
        value: p.quantity,
      })),
    [data],
  );

  const showBaStatus =
    isCafe || data?.tier === "cafe_pending" || data?.tier === "cafe_credit" || data?.tier === "cafe_prepaid";
  const approvedCafe = data?.tier === "cafe_credit" || data?.tier === "cafe_prepaid";

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-crust/10 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-crust-deep">Dashboard</h1>
            <p className="mt-1 text-sm text-crust/70">
              Your orders and account at a glance.
            </p>
          </div>
          <DateRangeFilter
            from={from}
            to={to}
            onChange={({ from: f, to: t }) => {
              setFrom(f);
              setTo(t);
            }}
          />
        </div>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-crust" />
        </div>
      ) : data ? (
        <>
          {showBaStatus && !approvedCafe ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <p className="font-medium text-amber-950">
                {data.business
                  ? `Business account: ${data.business.approval_status}`
                  : "No business account yet"}
              </p>
              <p className="mt-1 text-sm text-amber-900/80">
                {data.business?.approval_status === "rejected"
                  ? data.business.business_name + " was not approved yet."
                  : "Wholesale credit and standing orders unlock after approval."}
              </p>
              <Link
                href="/dashboard/business-account"
                className="mt-3 inline-block text-sm font-semibold text-crust hover:underline"
              >
                Open business account
              </Link>
            </div>
          ) : null}

          {data.tier === "cafe_credit" && data.business ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <ProgressMeter
                label="Credit used"
                value={data.business.credit_balance}
                max={data.business.credit_limit}
                helper={
                  data.business.overdue_paused
                    ? "Ordering paused due to overdue invoices"
                    : `Available ${formatGbp(data.kpis.credit_available ?? 0)}`
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <KpiCard
                  label="Outstanding"
                  value={formatGbp(data.kpis.outstanding_balance ?? 0)}
                  href="/dashboard/my-invoices"
                />
                <KpiCard
                  label="Overdue"
                  value={formatGbp(data.kpis.overdue_amount ?? 0)}
                  hint={`${data.kpis.overdue_count ?? 0} invoice(s)`}
                  href="/dashboard/my-invoices"
                />
              </div>
            </div>
          ) : null}

          {data.tier === "cafe_prepaid" ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <KpiCard
                label="Unpaid prepaid orders"
                value={String(data.kpis.unpaid_prepaid_count)}
                href="/dashboard/my-orders"
              />
              <KpiCard
                label="Outstanding invoices"
                value={formatGbp(data.kpis.outstanding_balance ?? 0)}
                href="/dashboard/my-invoices"
              />
              <KpiCard
                label="Standing orders"
                value={String(data.standing?.active ?? 0)}
                hint={`${data.standing?.pending ?? 0} pending approval`}
                href="/dashboard/standing-orders"
              />
            </div>
          ) : null}

          {approvedCafe && data.standing ? (
            <DashboardSection
              title="Standing orders"
              action={
                <Link
                  href="/dashboard/standing-orders"
                  className="text-sm font-medium text-crust hover:underline"
                >
                  Manage
                </Link>
              }
            >
              <div className="flex flex-wrap gap-2 text-sm">
                <span className="rounded-full bg-cream px-3 py-1">Active {data.standing.active}</span>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-900">
                  Pending {data.standing.pending}
                </span>
                <span className="rounded-full bg-green-100 px-3 py-1 text-green-800">
                  Approved {data.standing.approved}
                </span>
                <span className="rounded-full bg-red-100 px-3 py-1 text-red-800">
                  Rejected {data.standing.rejected}
                </span>
              </div>
            </DashboardSection>
          ) : null}

          {approvedCafe && data.invoices.length > 0 ? (
            <DashboardSection
              title="Open invoices"
              action={
                <Link
                  href="/dashboard/my-invoices"
                  className="text-sm font-medium text-crust hover:underline"
                >
                  All invoices
                </Link>
              }
            >
              <ul className="divide-y divide-crust/10 text-sm">
                {data.invoices.map((inv) => (
                  <li key={inv.id} className="flex justify-between py-2">
                    <Link
                      href={`/dashboard/my-invoices/${inv.id}`}
                      className="font-medium text-crust-deep hover:underline"
                    >
                      {inv.invoice_number}
                    </Link>
                    <span
                      className={
                        inv.display_status === "overdue" ? "font-medium text-red-700" : "text-crust/70"
                      }
                    >
                      {formatGbp(inv.amount_due)} · due {inv.due_date}
                    </span>
                  </li>
                ))}
              </ul>
            </DashboardSection>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-3">
            <KpiCard label="Orders in range" value={String(data.kpis.order_count)} href="/dashboard/my-orders" />
            <KpiCard label="In progress" value={String(data.kpis.pending_count)} />
            <KpiCard label="Completed" value={String(data.kpis.completed_count)} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DashboardSection title="Spend over time">
              <RevenueTrendChart current={data.series.spend_by_day} valueLabel="Spend" />
            </DashboardSection>
            <DashboardSection title="Most ordered items">
              {productBars.length === 0 ? (
                <p className="text-sm text-crust/60">No items in this range.</p>
              ) : (
                <SimpleBarChart data={productBars} />
              )}
            </DashboardSection>
          </div>

          <DashboardSection
            title="Recent orders"
            action={
              <Link
                href="/dashboard/my-orders"
                className="text-sm font-medium text-crust hover:underline"
              >
                View all
              </Link>
            }
          >
            {data.recent_orders.length === 0 ? (
              <p className="text-sm text-crust/60">No orders in this range.</p>
            ) : (
              <ul className="divide-y divide-crust/10 text-sm">
                {data.recent_orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium text-crust-deep">#{o.id}</span>
                      <span className="ml-2 capitalize text-crust/60">
                        {o.status} · {o.channel}
                      </span>
                    </span>
                    <span className="text-crust/70">
                      {o.pickup_date} {o.pickup_time} · {formatGbp(o.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DashboardSection>
        </>
      ) : null}
    </section>
  );
}
