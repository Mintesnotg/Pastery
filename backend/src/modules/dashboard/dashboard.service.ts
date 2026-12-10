import type { OrderChannel, Prisma } from "#prisma/client";
import { prisma } from "../../db/index.js";
import { findBusinessAccountByUserId } from "../business-accounts/businessAccount.repository.js";
import type { DashboardRangeInput } from "./dashboard.validator.js";

function utcDayStart(ymd: string) {
  return new Date(`${ymd}T00:00:00.000Z`);
}

function utcDayEndExclusive(ymd: string) {
  const d = utcDayStart(ymd);
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

function todayYmdLondon() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysYmd(ymd: string, delta: number) {
  const d = utcDayStart(ymd);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function rangeDayCount(from: string, to: string) {
  const fromMs = utcDayStart(from).getTime();
  const toMs = utcDayStart(to).getTime();
  return Math.floor((toMs - fromMs) / 86_400_000) + 1;
}

function previousEqualWindow(from: string, to: string) {
  const days = rangeDayCount(from, to);
  const prevTo = addDaysYmd(from, -1);
  const prevFrom = addDaysYmd(prevTo, -(days - 1));
  return { from: prevFrom, to: prevTo };
}

function ymdFromDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

function fillDailySeries(
  from: string,
  to: string,
  points: Map<string, number>,
): { date: string; value: number }[] {
  const out: { date: string; value: number }[] = [];
  let cursor = from;
  while (cursor <= to) {
    out.push({ date: cursor, value: points.get(cursor) ?? 0 });
    cursor = addDaysYmd(cursor, 1);
  }
  return out;
}

function channelFilter(channel?: "retail" | "wholesale"): OrderChannel | undefined {
  return channel;
}

async function sumPrepaidRevenue(from: string, to: string, channel?: "retail" | "wholesale") {
  const where: Prisma.OrderWhereInput = {
    prepaidPaidAt: {
      gte: utcDayStart(from),
      lt: utcDayEndExclusive(to),
    },
    status: { not: "cancelled" },
  };
  const ch = channelFilter(channel);
  if (ch) where.channel = ch;

  const agg = await prisma.order.aggregate({
    where,
    _sum: { total: true },
    _count: { _all: true },
  });
  return {
    revenue: Number(agg._sum.total ?? 0),
    prepaid_order_count: agg._count._all,
  };
}

async function countOrdersCreated(from: string, to: string, channel?: "retail" | "wholesale") {
  const where: Prisma.OrderWhereInput = {
    createdAt: {
      gte: utcDayStart(from),
      lt: utcDayEndExclusive(to),
    },
    status: { not: "cancelled" },
  };
  const ch = channelFilter(channel);
  if (ch) where.channel = ch;
  return prisma.order.count({ where });
}

async function revenueByDay(from: string, to: string, channel?: "retail" | "wholesale") {
  const where: Prisma.OrderWhereInput = {
    prepaidPaidAt: {
      gte: utcDayStart(from),
      lt: utcDayEndExclusive(to),
    },
    status: { not: "cancelled" },
  };
  const ch = channelFilter(channel);
  if (ch) where.channel = ch;

  const rows = await prisma.order.findMany({
    where,
    select: { prepaidPaidAt: true, total: true },
  });
  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row.prepaidPaidAt) continue;
    const key = ymdFromDate(row.prepaidPaidAt);
    map.set(key, (map.get(key) ?? 0) + Number(row.total));
  }
  return fillDailySeries(from, to, map);
}

async function ordersByChannel(from: string, to: string) {
  const groups = await prisma.order.groupBy({
    by: ["channel"],
    where: {
      createdAt: {
        gte: utcDayStart(from),
        lt: utcDayEndExclusive(to),
      },
      status: { not: "cancelled" },
    },
    _count: { _all: true },
  });
  return groups.map((g) => ({
    channel: g.channel,
    count: g._count._all,
  }));
}

async function invoiceSnapshot() {
  const today = todayYmdLondon();
  const open = await prisma.invoice.findMany({
    where: { status: "open" },
    select: {
      id: true,
      invoiceNumber: true,
      dueDate: true,
      subtotal: true,
      amountPaid: true,
      businessAccount: { select: { id: true, businessName: true } },
    },
    orderBy: { dueDate: "asc" },
  });

  let outstanding = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let openCount = 0;
  const overdueList: {
    id: number;
    invoice_number: string;
    due_date: string;
    amount_due: number;
    business_name: string;
  }[] = [];

  for (const inv of open) {
    const due = Math.max(0, Number(inv.subtotal) - Number(inv.amountPaid));
    outstanding += due;
    openCount += 1;
    const dueYmd = ymdFromDate(inv.dueDate);
    if (dueYmd < today) {
      overdueAmount += due;
      overdueCount += 1;
      if (overdueList.length < 8) {
        overdueList.push({
          id: inv.id,
          invoice_number: inv.invoiceNumber,
          due_date: dueYmd,
          amount_due: due,
          business_name: inv.businessAccount.businessName,
        });
      }
    }
  }

  const [paidCount, voidCount] = await Promise.all([
    prisma.invoice.count({ where: { status: "paid" } }),
    prisma.invoice.count({ where: { status: "void" } }),
  ]);

  return {
    outstanding_ar: outstanding,
    overdue_ar: overdueAmount,
    overdue_count: overdueCount,
    invoice_counts: {
      open: openCount - overdueCount,
      overdue: overdueCount,
      paid: paidCount,
      void: voidCount,
    },
    overdue_invoices: overdueList,
  };
}

async function productionToday(channel?: "retail" | "wholesale") {
  const today = todayYmdLondon();
  const where: Prisma.OrderWhereInput = {
    pickupDate: today,
    status: { not: "cancelled" },
  };
  const ch = channelFilter(channel);
  if (ch) where.channel = ch;

  const groups = await prisma.order.groupBy({
    by: ["status"],
    where,
    _count: { _all: true },
  });

  const byStatus: Record<string, number> = {};
  let total = 0;
  for (const g of groups) {
    byStatus[g.status] = g._count._all;
    total += g._count._all;
  }
  return { date: today, total, by_status: byStatus };
}

export async function getAdminDashboard(input: DashboardRangeInput) {
  const prev = previousEqualWindow(input.from, input.to);
  const channel = input.channel;

  const [
    currentRevenue,
    previousRevenue,
    orderCount,
    previousOrderCount,
    revenueSeries,
    previousRevenueSeries,
    channelBreakdown,
    invoices,
    production,
    openCollections,
    pendingStanding,
  ] = await Promise.all([
    sumPrepaidRevenue(input.from, input.to, channel),
    sumPrepaidRevenue(prev.from, prev.to, channel),
    countOrdersCreated(input.from, input.to, channel),
    countOrdersCreated(prev.from, prev.to, channel),
    revenueByDay(input.from, input.to, channel),
    revenueByDay(prev.from, prev.to, channel),
    ordersByChannel(input.from, input.to),
    invoiceSnapshot(),
    productionToday(channel),
    prisma.collectionTask.count({ where: { status: "open" } }),
    prisma.standingOrder.findMany({
      where: { approvalStatus: "pending", active: true },
      take: 8,
      orderBy: { id: "desc" },
      include: {
        businessAccount: { select: { businessName: true } },
        user: { select: { email: true } },
      },
    }),
  ]);

  const revenueDeltaPct =
    previousRevenue.revenue === 0
      ? currentRevenue.revenue > 0
        ? 100
        : 0
      : ((currentRevenue.revenue - previousRevenue.revenue) / previousRevenue.revenue) * 100;

  const ordersDeltaPct =
    previousOrderCount === 0
      ? orderCount > 0
        ? 100
        : 0
      : ((orderCount - previousOrderCount) / previousOrderCount) * 100;

  return {
    range: { from: input.from, to: input.to, channel: channel ?? "all" },
    previous_range: prev,
    timezone_note: "Europe/London",
    kpis: {
      prepaid_revenue: currentRevenue.revenue,
      prepaid_revenue_previous: previousRevenue.revenue,
      prepaid_revenue_delta_pct: Math.round(revenueDeltaPct * 10) / 10,
      orders: orderCount,
      orders_previous: previousOrderCount,
      orders_delta_pct: Math.round(ordersDeltaPct * 10) / 10,
      outstanding_ar: invoices.outstanding_ar,
      overdue_ar: invoices.overdue_ar,
      overdue_count: invoices.overdue_count,
      open_collection_tasks: openCollections,
    },
    series: {
      prepaid_revenue_by_day: revenueSeries,
      prepaid_revenue_by_day_previous: previousRevenueSeries,
      orders_by_channel: channelBreakdown,
    },
    invoice_counts: invoices.invoice_counts,
    production_today: production,
    pending_standing_orders: pendingStanding.map((s) => ({
      id: s.id,
      business_name: s.businessAccount.businessName,
      contact_email: s.user.email,
      preferred_time: s.preferredTime,
    })),
    overdue_invoices: invoices.overdue_invoices,
  };
}

async function userOrderStats(userId: string, from: string, to: string) {
  const where: Prisma.OrderWhereInput = {
    userId,
    createdAt: {
      gte: utcDayStart(from),
      lt: utcDayEndExclusive(to),
    },
    status: { not: "cancelled" },
  };

  const orders = await prisma.order.findMany({
    where,
    select: {
      id: true,
      total: true,
      status: true,
      channel: true,
      paymentTerms: true,
      prepaidPaidAt: true,
      pickupDate: true,
      pickupTime: true,
      createdAt: true,
      items: {
        select: {
          quantity: true,
          productId: true,
          productName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const spendMap = new Map<string, number>();
  const productMap = new Map<string, { product_id: number | null; name: string; quantity: number }>();
  let pending = 0;
  let completed = 0;
  let unpaidPrepaid = 0;

  for (const o of orders) {
    const day = ymdFromDate(o.createdAt);
    spendMap.set(day, (spendMap.get(day) ?? 0) + Number(o.total));
    if (o.status === "completed") completed += 1;
    else if (o.status !== "cancelled") pending += 1;
    if (o.paymentTerms === "prepaid" && !o.prepaidPaidAt) unpaidPrepaid += 1;

    for (const item of o.items) {
      const key = item.productId != null ? `id:${item.productId}` : `name:${item.productName}`;
      const existing = productMap.get(key);
      if (existing) existing.quantity += item.quantity;
      else {
        productMap.set(key, {
          product_id: item.productId,
          name: item.productName,
          quantity: item.quantity,
        });
      }
    }
  }

  const topProducts = [...productMap.values()]
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 8);

  const recent = orders.slice(0, 8).map((o) => ({
    id: o.id,
    total: Number(o.total),
    status: o.status,
    channel: o.channel,
    pickup_date: o.pickupDate,
    pickup_time: o.pickupTime,
    created_at: o.createdAt.toISOString(),
  }));

  return {
    order_count: orders.length,
    pending_count: pending,
    completed_count: completed,
    unpaid_prepaid_count: unpaidPrepaid,
    spend_by_day: fillDailySeries(from, to, spendMap),
    top_products: topProducts,
    recent_orders: recent,
  };
}

async function cafeInvoiceSummary(businessAccountId: number) {
  const today = todayYmdLondon();
  const open = await prisma.invoice.findMany({
    where: { businessAccountId, status: "open" },
    select: {
      id: true,
      invoiceNumber: true,
      dueDate: true,
      subtotal: true,
      amountPaid: true,
    },
    orderBy: { dueDate: "asc" },
  });

  let outstanding = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  const highlight: {
    id: number;
    invoice_number: string;
    due_date: string;
    amount_due: number;
    display_status: "open" | "overdue";
  }[] = [];

  for (const inv of open) {
    const due = Math.max(0, Number(inv.subtotal) - Number(inv.amountPaid));
    outstanding += due;
    const dueYmd = ymdFromDate(inv.dueDate);
    const overdue = dueYmd < today;
    if (overdue) {
      overdueAmount += due;
      overdueCount += 1;
    }
    if (highlight.length < 8) {
      highlight.push({
        id: inv.id,
        invoice_number: inv.invoiceNumber,
        due_date: dueYmd,
        amount_due: due,
        display_status: overdue ? "overdue" : "open",
      });
    }
  }

  return {
    outstanding_balance: outstanding,
    overdue_amount: overdueAmount,
    overdue_count: overdueCount,
    invoices: highlight,
  };
}

async function standingSummary(userId: string) {
  const rows = await prisma.standingOrder.findMany({
    where: { userId },
    select: { id: true, active: true, approvalStatus: true },
  });
  return {
    total: rows.length,
    active: rows.filter((r) => r.active).length,
    pending: rows.filter((r) => r.approvalStatus === "pending").length,
    approved: rows.filter((r) => r.approvalStatus === "approved").length,
    rejected: rows.filter((r) => r.approvalStatus === "rejected").length,
  };
}

export async function getMyDashboard(userId: string, input: DashboardRangeInput) {
  const account = await findBusinessAccountByUserId(userId);
  const orderStats = await userOrderStats(userId, input.from, input.to);

  let tier: "retail" | "cafe_credit" | "cafe_prepaid" | "cafe_pending" = "retail";
  let business: {
    id: number;
    business_name: string;
    approval_status: string;
    credit_tier: number;
    credit_limit: number;
    credit_balance: number;
    overdue_paused: boolean;
  } | null = null;
  let invoices: Awaited<ReturnType<typeof cafeInvoiceSummary>> | null = null;
  let standing: Awaited<ReturnType<typeof standingSummary>> | null = null;

  if (!account || account.approvalStatus !== "approved") {
    if (account) {
      tier = "cafe_pending";
      business = {
        id: account.id,
        business_name: account.businessName,
        approval_status: account.approvalStatus,
        credit_tier: account.creditTier,
        credit_limit: Number(account.creditLimit),
        credit_balance: Number(account.creditBalance),
        overdue_paused: account.overduePaused,
      };
    }
  } else {
    business = {
      id: account.id,
      business_name: account.businessName,
      approval_status: account.approvalStatus,
      credit_tier: account.creditTier,
      credit_limit: Number(account.creditLimit),
      credit_balance: Number(account.creditBalance),
      overdue_paused: account.overduePaused,
    };
    tier = account.creditTier >= 1 ? "cafe_credit" : "cafe_prepaid";
    invoices = await cafeInvoiceSummary(account.id);
    standing = await standingSummary(userId);
  }

  // Cafe role without BA still gets retail history (tier stays retail / cafe_pending).
  return {
    range: { from: input.from, to: input.to },
    timezone_note: "Europe/London",
    tier,
    business,
    kpis: {
      order_count: orderStats.order_count,
      pending_count: orderStats.pending_count,
      completed_count: orderStats.completed_count,
      unpaid_prepaid_count: orderStats.unpaid_prepaid_count,
      credit_limit: business?.credit_limit ?? null,
      credit_balance: business?.credit_balance ?? null,
      credit_available:
        business && business.approval_status === "approved"
          ? Math.max(0, business.credit_limit - business.credit_balance)
          : null,
      outstanding_balance: invoices?.outstanding_balance ?? null,
      overdue_amount: invoices?.overdue_amount ?? null,
      overdue_count: invoices?.overdue_count ?? null,
    },
    series: {
      spend_by_day: orderStats.spend_by_day,
    },
    top_products: orderStats.top_products,
    recent_orders: orderStats.recent_orders,
    invoices: invoices?.invoices ?? [],
    standing,
  };
}
