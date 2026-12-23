/** Legacy paths retain the same order, ticket, filter, or detail target. */
const legacy: Record<string, string> = {
  overview: "dashboard/overview",
  activity: "dashboard/activity",
  orders: "orders/all",
  changes: "orders/changes",
  purchasing: "purchasing/sourcing",
  warehouse: "warehouses/receiving",
  shipping: "warehouses/shipping",
  returns: "orders/returns",
  refunds: "settings/refunds",
  finance: "settings/billing",
  documents: "settings/documents",
  customers: "customers/registered",
  "follow-ups": "customers/follow-ups",
  support: "help/tickets",
  content: "products/editor",
  campaigns: "products/campaigns",
  membership: "settings/membership",
  staff: "settings/team",
  "shipping-rates": "settings/shipping-rates",
  settings: "settings/company",
};
export function commerceLegacyTarget(pathname: string, search = "", hash = "") {
  const path = pathname.replace(/^\/(?:crm|staff)\/?/, "").replace(/\/$/, "");
  if (
    path.startsWith("customers/") &&
    path.split("/").length === 2 &&
    !["stockists", "shoppers", "registered", "contacts", "follow-ups"].includes(
      path.split("/")[1],
    )
  )
    return `/crm/customers/shoppers/${path.split("/")[1]}${search}${hash}`;
  const target = legacy[path];
  return target ? `/crm/${target}${search}${hash}` : null;
}
