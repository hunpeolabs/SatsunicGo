import { describe, expect, it } from "vitest";
import { commerceSalesSeries } from "../../packages/domain/commerce-reporting";

describe("commerce report charts", () => {
  const from = Date.parse("2026-12-20T17:00:00Z"),
    to = Date.parse("2026-12-22T17:00:00Z");
  it("groups by Vietnam calendar date while preserving money and current order status", () => {
    const report = commerceSalesSeries(
      [
        {
          createdAt: from - 1,
          status: "delivered",
          paymentStatus: "reconciled",
          totalVnd: 999,
        },
        {
          createdAt: from,
          status: "delivered",
          paymentStatus: "reconciled",
          totalVnd: 150000,
          refundedVnd: 10000,
        },
        {
          createdAt: Date.parse("2026-12-21T17:00:00Z"),
          status: "reserved",
          paymentStatus: "unpaid",
          totalVnd: 83000,
        },
        {
          createdAt: to - 1,
          status: "cancelled",
          paymentStatus: "refunded",
          totalVnd: 60000,
          refundedVnd: 60000,
        },
        {
          createdAt: to,
          status: "reserved",
          paymentStatus: "unpaid",
          totalVnd: 1,
        },
      ],
      from,
      to,
    );
    expect(report.daily).toEqual([
      {
        day: "2026-12-21",
        orders: 1,
        delivered: 1,
        reconciledVnd: 150000,
        refundedVnd: 10000,
      },
      {
        day: "2026-12-22",
        orders: 2,
        delivered: 0,
        reconciledVnd: 60000,
        refundedVnd: 60000,
      },
    ]);
    expect(report.statuses).toEqual([
      { status: "delivered", orders: 1 },
      { status: "reserved", orders: 1 },
      { status: "cancelled", orders: 1 },
    ]);
  });
  it("reports zero values for actual empty intervals without manufacturing events", () => {
    const report = commerceSalesSeries([], from, to);
    expect(report.daily.map((day) => day.orders)).toEqual([0, 0]);
    expect(report.statuses).toEqual([]);
  });
});
