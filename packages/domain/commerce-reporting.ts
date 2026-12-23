const dayMs = 86400000;
const vietnamOffset = 7 * 3600000;

export type CommerceTrendDay = {
  day: string;
  orders: number;
  delivered: number;
  reconciledVnd: number;
  refundedVnd: number;
};

type CommerceReportOrder = {
  createdAt: number;
  status: string;
  paymentStatus: string;
  totalVnd: number;
  refundedVnd?: number;
};

/** Cohort totals are grouped by order creation date in Vietnam. */
export function commerceSalesSeries(
  orders: readonly CommerceReportOrder[],
  from: number,
  to: number,
) {
  const firstDay = Math.floor((from + vietnamOffset) / dayMs);
  const lastDay = Math.floor((to - 1 + vietnamOffset) / dayMs);
  const daily: CommerceTrendDay[] = Array.from(
    { length: lastDay - firstDay + 1 },
    (_, index) => ({
      day: new Date((firstDay + index) * dayMs).toISOString().slice(0, 10),
      orders: 0,
      delivered: 0,
      reconciledVnd: 0,
      refundedVnd: 0,
    }),
  );
  const statusCounts = new Map<string, number>();
  for (const order of orders) {
    if (order.createdAt < from || order.createdAt >= to) continue;
    const day =
      daily[Math.floor((order.createdAt + vietnamOffset) / dayMs) - firstDay];
    day.orders++;
    if (order.status === "delivered") day.delivered++;
    if (["reconciled", "refunded"].includes(order.paymentStatus)) {
      day.reconciledVnd += order.totalVnd;
      day.refundedVnd += order.refundedVnd ?? 0;
    }
    statusCounts.set(order.status, (statusCounts.get(order.status) ?? 0) + 1);
  }
  return {
    daily,
    statuses: [...statusCounts].map(([status, orders]) => ({ status, orders })),
  };
}
