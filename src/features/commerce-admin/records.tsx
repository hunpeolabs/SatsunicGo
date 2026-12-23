import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  commerceWriteRoles,
  commerceReadRoles,
  financeRoles,
  type CommerceKind,
} from "../../../packages/domain/commerce";
import { auth, callService } from "../../shared/firebase";
import { csvCell } from "../../../packages/domain";

export type CommerceRow = {
  id: string;
  version: number;
  name: string;
  status?: string;
} & Record<string, unknown>;
type Cursor = { after: string; nameAfter?: string };
export type RecordPage = { rows: CommerceRow[]; next: Cursor | null };
export type Field = {
  name: string;
  label: string;
  type?: "number" | "date" | "email" | "checkbox" | "textarea" | "list";
  options?: [string, string][];
  reference?: CommerceKind;
  optional?: boolean;
  initial?: string | number | boolean;
};
type Group = { name: string; label: string; fields: Field[] };
type FormSpec = {
  action: string;
  label: string;
  fields: Field[];
  groups?: Group[];
  values?: Record<string, unknown>;
  master?: boolean;
  create?: boolean;
  roles?: readonly string[];
};
export type Column = { key: string; label: string; money?: boolean };
export type RecordSpec = {
  kind: CommerceKind;
  title: string;
  singular: string;
  description: string;
  columns: Column[];
  create?: FormSpec;
  edit?: FormSpec;
};
const col = (key: string, label: string, money = false): Column => ({
  key,
  label,
  money,
});
const f = (name: string, label: string, extra: Partial<Field> = {}): Field => ({
  name,
  label,
  ...extra,
});
const num = (name: string, label: string, initial = 0) =>
  f(name, label, { type: "number", initial });
const ref = (
  name: string,
  label: string,
  reference: CommerceKind,
  optional = false,
) => f(name, label, { reference, optional });
const note = (name = "notes", label = "Ghi chú", optional = true) =>
  f(name, label, { type: "textarea", optional, initial: "" });
const choice = (name: string, label: string, options: [string, string][]) =>
  f(name, label, { options });
const master = (label: string, fields: Field[]): FormSpec => ({
  action: "saveMaster",
  label,
  fields,
  master: true,
  create: true,
});
const create = (
  action: string,
  label: string,
  fields: Field[],
  groups?: Group[],
): FormSpec => ({ action, label, fields, groups, create: true });
const statusNames: Record<string, string> = {
  draft: "Nháp",
  sent: "Đã gửi",
  partial: "Nhận một phần",
  received: "Đã nhận",
  cancelled: "Đã hủy",
  planned: "Đã lên lịch",
  dispatched: "Đã xuất",
  scheduled: "Chờ kiểm đếm",
  counting: "Đang kiểm đếm",
  completed: "Hoàn tất",
  reserved: "Đã giữ hàng",
  picked: "Đã lấy hàng",
  packed: "Đã đóng gói",
  delivered: "Đã giao",
  requested: "Chờ kiểm tra",
  inspected: "Đã kiểm tra",
  released: "Có thể bán",
  held: "Cách ly",
  "in-qa": "Chờ kiểm tra",
  unpaid: "Chưa đối soát",
  reconciled: "Đã đối soát",
  refunded: "Đã đối soát hoàn tiền",
  business: "Doanh nghiệp",
  shopper: "Cá nhân",
  retail: "Bán lẻ",
  wholesale: "Bán sỉ",
  studio: "Studio",
  unreviewed: "Chờ xem xét",
  "not-eligible": "Không đủ điều kiện",
  fulfilled: "Đã xuất hàng",
  quarantine: "Cách ly",
  restock: "Nhập lại kho",
  reject: "Từ chối",
  supplier: "Nhà cung cấp",
  production: "Sản xuất",
  return: "Hàng trả",
};
export const labels: Record<string, string> = {
  name: "Tên",
  code: "Mã",
  version: "Phiên bản",
  id: "Mã hồ sơ",
  createdAt: "Ngày tạo",
  updatedAt: "Cập nhật",
  status: "Trạng thái",
  skuId: "Mã hàng",
  locationId: "Kho",
  bin: "Ô kệ",
  lotId: "Lô hàng",
  onHand: "Tồn thực tế",
  reserved: "Đã giữ",
  available: "Khả dụng",
  quarantined: "Cách ly",
  quantity: "Số lượng",
  notes: "Ghi chú",
  reason: "Lý do",
  supplierId: "Nhà cung cấp",
  contactId: "Khách hàng",
  email: "Email",
  phone: "Điện thoại",
  segment: "Phân khúc",
  lines: "Dòng hàng",
  receipts: "Nhập kho",
  totalVnd: "Tổng đơn (₫)",
  paymentStatus: "Đối soát",
  unit: "Đơn vị",
  category: "Danh mục",
  expiresAt: "Hạn sử dụng",
  leadDays: "Ngày cung ứng",
  purchaseStats: "Kết quả cung ứng",
  sampleRecords: "Đơn đã đọc",
  receivedOrders: "Đơn đã nhận",
  onTime: "Nhận đúng hẹn",
  measured: "Đơn có ngày dự kiến và dữ liệu nhận",
  truncated: "Còn hồ sơ ngoài mẫu",
  channel: "Kênh",
  sourceBalanceId: "Tồn nguồn",
  destinationLocationId: "Kho đích",
  destinationBin: "Ô kệ đích",
  assigneeId: "Người phụ trách",
  disposition: "Xử lý",
  refundStatus: "Hoàn tiền",
  onHandDelta: "Thay đổi tồn",
  reservedDelta: "Thay đổi giữ chỗ",
  balanceId: "Mã tồn",
  qaChecklist: "Hạng mục kiểm tra",
  reorderLevel: "Ngưỡng đặt lại",
  reorderQuantity: "Số lượng đặt lại",
  costVnd: "Chi phí (₫)",
  unitCostVnd: "Đơn giá mua (₫)",
  unitPriceVnd: "Đơn giá bán (₫)",
  received: "Đã nhận",
  expected: "Tồn lúc lập phiếu",
  actual: "Đã đếm",
  linkedUserId: "Tài khoản liên kết",
  payment: "Chứng từ đối soát",
  manufacturedAt: "Ngày sản xuất",
  source: "Nguồn",
  productId: "Sản phẩm danh mục",
  variant: "Phân loại",
  address: "Địa chỉ",
  capacity: "Sức chứa",
  contact: "Người liên hệ",
  favorite: "Ưu tiên",
  tags: "Nhãn",
  components: "Vật tư",
  recipeId: "Công thức",
  outputQuantity: "Số lượng thành phẩm",
  completedChecks: "Đã kiểm tra",
  eta: "Ngày dự kiến",
  reference: "Mã chứng từ",
  evidence: "Bằng chứng đối soát",
  amount: "Số tiền",
  actor: "Người thao tác",
  expiryAlertDays: "Cảnh báo trước (ngày)",
  revenueGoalVnd: "Mục tiêu doanh thu (₫)",
};
const skuFields = [
  f("name", "Tên hàng"),
  f("code", "Mã SKU"),
  f("unit", "Đơn vị"),
  f("category", "Danh mục"),
  f("productId", "Mã sản phẩm danh mục", { optional: true }),
  f("variant", "Phân loại", { optional: true }),
  num("reorderLevel", "Ngưỡng đặt lại"),
  ref("supplierId", "Nhà cung cấp", "suppliers", true),
  num("reorderQuantity", "Số lượng đặt lại", 1),
];
const supplierFields = [
  f("name", "Tên nhà cung cấp"),
  f("contact", "Người liên hệ"),
  f("email", "Email", { type: "email", optional: true }),
  f("phone", "Điện thoại", { optional: true }),
  num("leadDays", "Thời gian cung ứng (ngày)"),
  f("favorite", "Nhà cung cấp ưu tiên", { type: "checkbox" }),
  note(),
];
const locationFields = [
  f("name", "Tên kho"),
  f("code", "Mã kho"),
  note("address", "Địa chỉ"),
  num("capacity", "Sức chứa (0 nếu chưa cấu hình)"),
];
const contactFields = [
  f("name", "Tên khách hàng"),
  choice("segment", "Phân khúc", [
    ["business", "Doanh nghiệp"],
    ["shopper", "Cá nhân"],
  ]),
  f("email", "Email", { type: "email", optional: true }),
  f("phone", "Điện thoại", { optional: true }),
  f("linkedUserId", "ID tài khoản liên kết", { optional: true }),
  f("tags", "Nhãn (mỗi dòng một nhãn)", { type: "list", optional: true }),
  note(),
];
const masterRecord = (
  kind: CommerceKind,
  title: string,
  singular: string,
  description: string,
  columns: Column[],
  fields: Field[],
): RecordSpec => ({
  kind,
  title,
  singular,
  description,
  columns,
  create: master(`Thêm ${singular}`, fields),
  edit: { ...master(`Sửa ${singular}`, fields), create: false },
});
export const recordSpecs: Partial<Record<CommerceKind, RecordSpec>> = {
  skus: masterRecord(
    "skus",
    "Mã hàng tồn kho",
    "mã hàng",
    "Quản lý mã hàng vật lý, đơn vị và định mức đặt lại.",
    [
      col("name", "Tên hàng"),
      col("code", "SKU"),
      col("unit", "Đơn vị"),
      col("category", "Danh mục"),
      col("reorderLevel", "Ngưỡng đặt lại"),
    ],
    skuFields,
  ),
  locations: masterRecord(
    "locations",
    "Vị trí kho",
    "kho",
    "Quản lý điểm lưu kho và sức chứa được cấu hình.",
    [
      col("name", "Tên kho"),
      col("code", "Mã kho"),
      col("capacity", "Sức chứa"),
      col("address", "Địa chỉ"),
    ],
    locationFields,
  ),
  suppliers: masterRecord(
    "suppliers",
    "Nhà cung cấp",
    "nhà cung cấp",
    "Danh bạ và điều kiện cung ứng.",
    [
      col("name", "Tên"),
      col("contact", "Liên hệ"),
      col("leadDays", "Ngày cung ứng"),
      col("favorite", "Ưu tiên"),
    ],
    supplierFields,
  ),
  materials: masterRecord(
    "materials",
    "Vật tư",
    "vật tư",
    "Các vật tư và mã hàng do nhà cung cấp quản lý.",
    [
      col("name", "Tên"),
      col("skuId", "SKU"),
      col("unit", "Đơn vị"),
      col("costVnd", "Đơn giá", true),
    ],
    [
      f("name", "Tên vật tư"),
      ref("skuId", "Mã hàng", "skus"),
      ref("supplierId", "Nhà cung cấp", "suppliers"),
      f("unit", "Đơn vị"),
      num("costVnd", "Chi phí (₫)"),
    ],
  ),
  contacts: masterRecord(
    "contacts",
    "Hồ sơ liên hệ",
    "khách hàng",
    "Hồ sơ do nhân viên quản lý và liên kết tài khoản được xác minh.",
    [
      col("name", "Tên"),
      col("segment", "Phân khúc"),
      col("email", "Email"),
      col("phone", "Điện thoại"),
    ],
    contactFields,
  ),
  settings: masterRecord(
    "settings",
    "Cấu hình hàng tồn",
    "cấu hình",
    "Ngưỡng cảnh báo và mục tiêu hoạt động.",
    [
      col("name", "Tên"),
      col("expiryAlertDays", "Cảnh báo trước (ngày)"),
      col("revenueGoalVnd", "Mục tiêu", true),
    ],
    [
      f("name", "Tên cấu hình"),
      choice("currency", "Tiền tệ", [["VND", "VND"]]),
      choice("timezone", "Múi giờ", [["Asia/Ho_Chi_Minh", "Việt Nam (UTC+7)"]]),
      num("expiryAlertDays", "Cảnh báo trước (ngày)", 30),
      num("revenueGoalVnd", "Mục tiêu doanh thu (₫)"),
    ],
  ),
  balances: {
    kind: "balances",
    title: "Tồn theo vị trí",
    singular: "số dư",
    description:
      "Tồn thực tế, số lượng giữ chỗ và hàng khả dụng theo mã hàng, kho, ô kệ và lô.",
    columns: [
      col("name", "Mã hàng"),
      col("locationId", "Kho"),
      col("bin", "Ô kệ"),
      col("onHand", "Tồn"),
      col("reserved", "Giữ chỗ"),
      col("available", "Khả dụng"),
      col("quarantined", "Cách ly"),
    ],
    create: create("openingBalance", "Nhập số dư đầu kỳ", [
      ref("skuId", "Mã hàng", "skus"),
      ref("locationId", "Kho", "locations"),
      f("bin", "Mã ô kệ"),
      ref("lotId", "Lô hàng", "lots", true),
      num("quantity", "Số lượng", 1),
      note("reason", "Nguồn xác nhận số dư", false),
    ]),
  },
  movements: {
    kind: "movements",
    title: "Biến động tồn kho",
    singular: "biến động",
    description: "Lịch sử ghi nhận từ các thao tác kho.",
    columns: [
      col("name", "Nghiệp vụ"),
      col("skuId", "SKU"),
      col("locationId", "Kho"),
      col("onHandDelta", "Tồn ±"),
      col("reservedDelta", "Giữ chỗ ±"),
      col("createdAt", "Thời điểm"),
    ],
  },
  lots: {
    kind: "lots",
    title: "Lô hàng",
    singular: "lô hàng",
    description:
      "Theo dõi hạn sử dụng, kiểm tra chất lượng và tình trạng khả dụng.",
    columns: [
      col("name", "Lô hàng"),
      col("skuId", "SKU"),
      col("expiresAt", "Hạn sử dụng"),
      col("status", "Trạng thái"),
    ],
    create: create(
      "createLot",
      "Tạo lô hàng",
      [
        f("name", "Tên lô"),
        ref("skuId", "Mã hàng", "skus"),
        ref("locationId", "Kho", "locations"),
        f("bin", "Mã ô kệ"),
        f("manufacturedAt", "Ngày sản xuất", { type: "date", optional: true }),
        f("expiresAt", "Hạn sử dụng", { type: "date", optional: true }),
        f("qaChecklist", "Hạng mục kiểm tra (mỗi dòng một mục)", {
          type: "list",
        }),
        choice("source", "Nguồn", [
          ["supplier", "Nhà cung cấp"],
          ["production", "Sản xuất"],
        ]),
        ref("recipeId", "Công thức sản xuất", "recipes", true),
        num("outputQuantity", "Số thành phẩm sản xuất"),
      ],
      [
        {
          name: "consumes",
          label: "Vật tư sử dụng (chỉ khi sản xuất)",
          fields: [
            ref("balanceId", "Mã tồn vật tư", "balances"),
            num("quantity", "Số lượng", 1),
          ],
        },
      ],
    ),
  },
  recipes: {
    kind: "recipes",
    title: "Công thức vật tư",
    singular: "công thức",
    description: "Định mức vật tư trên mỗi đơn vị thành phẩm.",
    columns: [
      col("name", "Tên"),
      col("skuId", "Thành phẩm"),
      col("version", "Phiên bản"),
    ],
    create: {
      ...master("Thêm công thức", [
        f("name", "Tên"),
        ref("skuId", "Mã thành phẩm", "skus"),
      ]),
      groups: [
        {
          name: "components",
          label: "Vật tư mỗi thành phẩm",
          fields: [
            ref("skuId", "Mã vật tư", "skus"),
            num("quantity", "Số lượng", 1),
          ],
        },
      ],
    },
  },
  purchaseOrders: {
    kind: "purchaseOrders",
    title: "Đơn mua hàng",
    singular: "đơn mua",
    description: "Lập đơn theo nhà cung cấp, gửi và ghi nhận nhập từng phần.",
    columns: [
      col("name", "Đơn mua"),
      col("supplierId", "Nhà cung cấp"),
      col("eta", "Dự kiến"),
      col("status", "Trạng thái"),
    ],
    create: create(
      "createPurchase",
      "Lập đơn mua",
      [
        f("name", "Tên đơn"),
        ref("supplierId", "Nhà cung cấp", "suppliers"),
        f("eta", "Ngày nhận dự kiến", { type: "date", optional: true }),
        note(),
      ],
      [
        {
          name: "lines",
          label: "Hàng đặt mua",
          fields: [
            ref("skuId", "Mã hàng", "skus"),
            num("quantity", "Số lượng", 1),
            num("unitCostVnd", "Đơn giá mua (₫)"),
          ],
        },
      ],
    ),
  },
  transfers: {
    kind: "transfers",
    title: "Điều chuyển kho",
    singular: "phiếu chuyển",
    description: "Theo dõi xuất kho nguồn và nhận tại kho đích.",
    columns: [
      col("name", "Phiếu chuyển"),
      col("sourceBalanceId", "Nguồn"),
      col("destinationLocationId", "Kho đích"),
      col("quantity", "Số lượng"),
      col("status", "Trạng thái"),
    ],
    create: create("createTransfer", "Lập phiếu chuyển", [
      f("name", "Tên phiếu"),
      ref("sourceBalanceId", "Mã tồn nguồn", "balances"),
      ref("destinationLocationId", "Kho đích", "locations"),
      f("destinationBin", "Ô kệ đích"),
      num("quantity", "Số lượng", 1),
    ]),
  },
  counts: {
    kind: "counts",
    title: "Kiểm kê kho",
    singular: "phiếu kiểm kê",
    description:
      "Ghi số đếm thực tế và đối chiếu với ảnh chụp tồn khi lập phiếu.",
    columns: [
      col("name", "Phiếu"),
      col("locationId", "Kho"),
      col("assigneeId", "Người kiểm đếm"),
      col("status", "Trạng thái"),
    ],
    create: create("createCount", "Lập phiếu kiểm kê", [
      f("name", "Tên phiếu"),
      ref("locationId", "Kho", "locations"),
      f("assigneeId", "ID nhân viên"),
      f("balanceIds", "Mã tồn cần đếm (mỗi dòng một mã)", { type: "list" }),
    ]),
  },
  sales: {
    kind: "sales",
    title: "Đơn bán từ kho",
    singular: "đơn bán",
    description:
      "Giữ hàng, lấy hàng, đóng gói, đối soát và giao hàng từ tồn vật lý.",
    columns: [
      col("name", "Đơn bán"),
      col("contactId", "Khách hàng"),
      col("channel", "Kênh"),
      col("totalVnd", "Tổng đơn", true),
      col("paymentStatus", "Thanh toán"),
      col("status", "Trạng thái"),
    ],
    create: {
      ...create(
        "createSale",
        "Tạo đơn bán",
        [
          f("name", "Tên đơn"),
          ref("contactId", "Khách hàng", "contacts"),
          choice("channel", "Kênh", [
            ["retail", "Bán lẻ"],
            ["wholesale", "Bán sỉ"],
            ["studio", "Studio"],
          ]),
        ],
        [
          {
            name: "lines",
            label: "Hàng bán",
            fields: [
              ref("balanceId", "Mã tồn", "balances"),
              num("quantity", "Số lượng", 1),
              num("unitPriceVnd", "Đơn giá bán (₫)"),
            ],
          },
        ],
      ),
      roles: ["OWNER", "OPERATIONS_MANAGER"],
    },
  },
  returns: {
    kind: "returns",
    title: "Hàng trả từ kho",
    singular: "hồ sơ trả",
    description:
      "Kiểm tra hàng trả và ghi nhận xử lý vật lý; đối soát tài chính cần xử lý riêng.",
    columns: [
      col("name", "Hồ sơ trả"),
      col("quantity", "Số lượng"),
      col("status", "Trạng thái"),
      col("refundStatus", "Tài chính"),
    ],
    create: create("createReturn", "Tạo hồ sơ trả", [
      f("name", "Tên hồ sơ"),
      ref("saleId", "Đơn bán", "sales"),
      num("line", "Số thứ tự dòng hàng (từ 0)"),
      num("quantity", "Số lượng", 1),
      note("reason", "Lý do", false),
    ]),
  },
};
const action = (
  action: string,
  label: string,
  fields: Field[],
  values: Record<string, unknown> = {},
  groups?: Group[],
  roles?: readonly string[],
): FormSpec => ({ action, label, fields, values, groups, roles });
function actionsFor(kind: CommerceKind, row: CommerceRow): FormSpec[] {
  const s = row.status;
  if (kind === "lots")
    return [
      action(
        "lotDecision",
        "Duyệt lô",
        [
          choice("status", "Kết quả", [
            ["released", "Cho phép bán"],
            ["held", "Cách ly"],
          ]),
          note("reason", "Lý do", false),
          f("completedChecks", "Hạng mục đã kiểm tra (mỗi dòng một mục)", {
            type: "list",
            optional: true,
          }),
        ],
        {},
      ),
    ];
  if (kind === "purchaseOrders")
    return [
      ...(s === "draft"
        ? [
            action(
              "purchaseState",
              "Đánh dấu đã gửi",
              [note("reason", "Ghi chú")],
              { status: "sent" },
            ),
          ]
        : []),
      ...(["sent", "partial"].includes(s ?? "")
        ? [
            action("receivePurchase", "Ghi nhận nhập kho", [
              num("line", "Số thứ tự dòng hàng (từ 0)"),
              ref("locationId", "Kho nhận", "locations"),
              f("bin", "Ô kệ"),
              ref("lotId", "Lô hàng", "lots", true),
              num("quantity", "Số nhận", 1),
            ]),
          ]
        : []),
      ...(["draft", "sent", "partial"].includes(s ?? "")
        ? [
            action(
              "purchaseState",
              "Hủy phần còn lại",
              [note("reason", "Lý do", false)],
              { status: "cancelled" },
            ),
          ]
        : []),
    ];
  if (kind === "transfers")
    return s === "planned"
      ? [
          action("transferState", "Xuất kho nguồn", [], {
            status: "dispatched",
          }),
          action("transferState", "Hủy phiếu", [], { status: "cancelled" }),
        ]
      : s === "dispatched"
        ? [
            action("transferState", "Xác nhận đã nhận", [], {
              status: "received",
            }),
          ]
        : [];
  if (kind === "counts")
    return ["scheduled", "counting"].includes(s ?? "")
      ? [
          action("recordCount", "Ghi số đếm", [], {}, [
            {
              name: "actual",
              label: "Kết quả kiểm đếm",
              fields: [
                ref("balanceId", "Mã tồn", "balances"),
                num("quantity", "Số đã đếm"),
              ],
            },
          ]),
          action(
            "cancelCount",
            "Hủy phiếu",
            [note("reason", "Lý do", false)],
            {},
            undefined,
            ["OWNER", "OPERATIONS_MANAGER"],
          ),
          ...(s === "counting"
            ? [
                action(
                  "completeCount",
                  "Đối chiếu và hoàn tất",
                  [note("reason", "Ghi chú đối chiếu", false)],
                  {},
                  undefined,
                  ["OWNER", "OPERATIONS_MANAGER"],
                ),
              ]
            : []),
        ]
      : [];
  if (kind === "sales") {
    const next: Record<string, [string, string]> = {
      reserved: ["picked", "Xác nhận lấy hàng"],
      picked: ["packed", "Xác nhận đóng gói"],
      packed: ["dispatched", "Xuất giao hàng"],
      dispatched: ["delivered", "Xác nhận giao hàng"],
    };
    const step = next[s ?? ""];
    return [
      ...(step && (s !== "packed" || row.paymentStatus === "reconciled")
        ? [action("saleState", step[1], [], { status: step[0] })]
        : []),
      ...(["reserved", "picked", "packed"].includes(s ?? "") &&
      row.paymentStatus === "unpaid"
        ? [
            action(
              "confirmSalePayment",
              "Xác nhận đối soát",
              [
                num("amount", "Số tiền (₫)", Number(row.totalVnd ?? 0)),
                f("reference", "Mã chứng từ thực tế"),
                note("evidence", "Nguồn xác nhận đã thu tiền", false),
              ],
              {},
              undefined,
              financeRoles,
            ),
            action("saleState", "Hủy và nhả hàng", [], { status: "cancelled" }),
          ]
        : []),
      ...(["reserved", "picked", "packed"].includes(s ?? "") &&
      row.paymentStatus === "reconciled"
        ? [
            action(
              "recordSaleCancellationRefund",
              "Đối soát hoàn tiền trước khi hủy",
              [
                num(
                  "amount",
                  "Số tiền thực hoàn (₫)",
                  Number(row.totalVnd ?? 0) - Number(row.refundedVnd ?? 0),
                ),
                f("reference", "Mã chứng từ"),
                note("evidence", "Bằng chứng đã hoàn tiền", false),
              ],
              {},
              undefined,
              financeRoles,
            ),
          ]
        : []),
      ...(["reserved", "picked", "packed"].includes(s ?? "") &&
      row.paymentStatus === "refunded"
        ? [action("saleState", "Hủy và nhả hàng", [], { status: "cancelled" })]
        : []),
    ];
  }
  if (
    kind === "returns" &&
    s === "inspected" &&
    row.refundStatus === "unreviewed"
  )
    return [
      action(
        "recordStockRefund",
        "Đối soát hoàn tiền đã thực hiện",
        [
          num("amount", "Số tiền thực hoàn (₫)"),
          f("reference", "Mã chứng từ"),
          note("evidence", "Bằng chứng đã hoàn tiền", false),
        ],
        {},
        undefined,
        financeRoles,
      ),
    ];
  if (kind === "returns" && s === "requested")
    return [
      action("inspectReturn", "Kiểm tra và xử lý", [
        choice("disposition", "Kết quả", [
          ["restock", "Nhập lại kho"],
          ["quarantine", "Cách ly"],
          ["reject", "Từ chối"],
        ]),
        note("notes", "Tình trạng hàng", false),
      ]),
    ];
  return [];
}
function format(value: unknown, key = "", money = false): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") {
    if ((key.endsWith("At") || key === "eta") && value > 0)
      return new Date(value).toLocaleString("vi-VN");
    return money
      ? `${value.toLocaleString("vi-VN")} ₫`
      : value.toLocaleString("vi-VN");
  }
  if (typeof value === "string") return statusNames[value] ?? value;
  if (Array.isArray(value)) return value.map((item) => format(item)).join(", ");
  if (typeof value === "object")
    return Object.entries(value)
      .map(([k, v]) => `${labels[k] ?? k}: ${format(v, k)}`)
      .join(" · ");
  return String(value);
}
function FieldInput({
  field,
  prefix = "",
  value,
}: {
  field: Field;
  prefix?: string;
  value?: unknown;
}) {
  const [refs, setRefs] = useState<CommerceRow[]>([]);
  useEffect(() => {
    let active = true;
    if (field.reference)
      void callService<RecordPage>(
        "listCommerceRecords",
        { kind: field.reference },
        "inline",
      ).then(
        (data) => {
          if (active) setRefs(data.rows);
        },
        () => {},
      );
    return () => {
      active = false;
    };
  }, [field.reference]);
  const name = prefix + field.name,
    raw = value ?? field.initial ?? "",
    id = `commerce-${name}`;
  const initial =
    field.type === "date" && typeof raw === "number"
      ? raw > 0
        ? new Date(raw).toISOString().slice(0, 10)
        : ""
      : Array.isArray(raw)
        ? raw.join("\n")
        : String(raw);
  return (
    <label className="commerceField" htmlFor={id}>
      <span>
        {field.label}{" "}
        {!field.optional && (
          <span className="requiredMark" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {field.options ? (
        <select
          name={name}
          id={id}
          defaultValue={initial || field.options[0][0]}
        >
          {field.options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ) : field.type === "textarea" || field.type === "list" ? (
        <textarea
          id={id}
          name={name}
          required={!field.optional}
          defaultValue={initial}
          rows={3}
        />
      ) : field.type === "checkbox" ? (
        <input
          id={id}
          name={name}
          type="checkbox"
          defaultChecked={Boolean(raw)}
        />
      ) : (
        <input
          id={id}
          name={name}
          type={field.type || "text"}
          required={!field.optional}
          defaultValue={initial}
          min={field.type === "number" ? 0 : undefined}
          step={field.type === "number" ? 1 : undefined}
          list={field.reference ? `${id}-choices` : undefined}
        />
      )}
      {field.reference && (
        <datalist id={`${id}-choices`}>
          {refs.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </datalist>
      )}
    </label>
  );
}
function parseField(data: FormData, field: Field, prefix = ""): unknown {
  const raw = String(data.get(prefix + field.name) ?? "");
  if (field.type === "checkbox") return data.has(prefix + field.name);
  if (field.type === "number") return Number(raw);
  if (field.type === "date")
    return raw ? new Date(`${raw}T00:00:00+07:00`).getTime() : 0;
  if (field.type === "list")
    return raw
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
  return raw;
}
function RecordForm({
  kind,
  spec,
  row,
  onClose,
  onSaved,
}: {
  kind: CommerceKind;
  spec: FormSpec;
  row?: CommerceRow;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [counts, setCounts] = useState<Record<string, number>>(() =>
      Object.fromEntries(
        (spec.groups ?? []).map((group) => [
          group.name,
          Array.isArray(spec.values?.[group.name])
            ? Math.min(20, (spec.values![group.name] as unknown[]).length)
            : group.name === "consumes"
              ? 0
              : 1,
        ]),
      ),
    );
  const pending = useRef<{
    fingerprint: string;
    operationId: string;
    id: string;
  } | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const data = new FormData(event.currentTarget),
      payload: Record<string, unknown> = { ...spec.values };
    for (const field of spec.fields)
      payload[field.name] = parseField(data, field);
    for (const group of spec.groups ?? [])
      payload[group.name] = Array.from(
        { length: counts[group.name] },
        (_, index) =>
          Object.fromEntries(
            group.fields.map((field) => [
              field.name,
              parseField(data, field, `${group.name}-${index}-`),
            ]),
          ),
      );
    lock.current = true;
    setBusy(true);
    setError("");
    let storageKey = "";
    try {
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(payload)),
      );
      const fingerprint = Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      storageKey = `commerce-command:${auth?.currentUser?.uid ?? "staff"}:${kind}:${spec.action}:${spec.create ? "new" : row!.id}:${spec.create ? 0 : row!.version}:${fingerprint}`;
      // Only identifiers and a digest are persisted to allow replay after closing or reloading.
      if (!pending.current || pending.current.fingerprint !== fingerprint) {
        let saved: typeof pending.current = null;
        try {
          const raw = sessionStorage.getItem(storageKey);
          if (raw) saved = JSON.parse(raw);
        } catch {
          /* The in-memory identity still supports retries. */
        }
        pending.current = saved ?? {
          fingerprint,
          operationId: crypto.randomUUID(),
          id: spec.create
            ? kind === "settings"
              ? "company"
              : crypto.randomUUID()
            : row!.id,
        };
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(pending.current));
        } catch {
          /* Storage may be unavailable. */
        }
      }
      const result = await callService<{ id: string }>(
        "commerceCommand",
        {
          action: spec.action,
          id: pending.current.id,
          operationId: pending.current.operationId,
          expectedVersion: spec.create ? 0 : row!.version,
          ...(spec.master ? { kind } : {}),
          payload,
        },
        "inline",
      );
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* The server still deduplicates the operation. */
      }
      pending.current = null;
      onSaved(result.id);
    } catch (e) {
      const code = (e as { code?: string }).code?.replace(/^functions\//, "");
      if (
        [
          "invalid-argument",
          "permission-denied",
          "failed-precondition",
          "not-found",
          "aborted",
          "unauthenticated",
          "already-exists",
        ].includes(code ?? "")
      ) {
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          /* Ignore unavailable storage. */
        }
        pending.current = null;
        setError((e as Error).message);
      } else {
        setError(
          `${(e as Error).message} Giữ nguyên nội dung để thử lại với cùng mã thao tác.`,
        );
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="commerceDialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form onSubmit={submit}>
        <header>
          <h2>{spec.label}</h2>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            disabled={busy}
          >
            ×
          </button>
        </header>
        {row && !spec.create && (
          <p className="commerceMuted">
            {row.name} · Phiên bản {row.version}
          </p>
        )}
        <fieldset disabled={busy}>
          {spec.fields.map((field) => (
            <FieldInput
              key={field.name}
              field={field}
              value={
                spec.master && !spec.create
                  ? row?.[field.name]
                  : spec.values?.[field.name]
              }
            />
          ))}
          {(spec.groups ?? []).map((group) => (
            <section className="commerceGroup" key={group.name}>
              <h3>{group.label}</h3>
              {Array.from({ length: counts[group.name] }, (_, index) => (
                <fieldset key={index} className="commerceGroupLine">
                  <legend>Dòng {index + 1}</legend>
                  {group.fields.map((field) => (
                    <FieldInput
                      key={field.name}
                      field={field}
                      prefix={`${group.name}-${index}-`}
                      value={
                        (
                          spec.values?.[group.name] as
                            Record<string, unknown>[] | undefined
                        )?.[index]?.[field.name]
                      }
                    />
                  ))}
                </fieldset>
              ))}
              <button
                type="button"
                disabled={counts[group.name] >= 20}
                onClick={() =>
                  setCounts((current) => ({
                    ...current,
                    [group.name]: current[group.name] + 1,
                  }))
                }
              >
                + Thêm dòng
              </button>{" "}
              {counts[group.name] > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setCounts((current) => ({
                      ...current,
                      [group.name]: current[group.name] - 1,
                    }))
                  }
                >
                  Bỏ dòng cuối
                </button>
              )}
            </section>
          ))}
        </fieldset>
        {error && (
          <p role="alert" className="commerceError">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose} disabled={busy}>
            Đóng
          </button>
          <button className="commercePrimary" disabled={busy} type="submit">
            {busy ? "Đang lưu…" : spec.label}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
const navigable: Partial<Record<CommerceKind, string>> = {
  skus: "products/stock",
  locations: "warehouses/locations",
  balances: "warehouses/inventory",
  lots: "products/batches",
  movements: "warehouses/movements",
  recipes: "products/recipes",
  suppliers: "purchasing/suppliers",
  materials: "purchasing/materials",
  purchaseOrders: "purchasing/purchase-orders",
  transfers: "warehouses/transfers",
  counts: "warehouses/counts",
  contacts: "customers/contacts",
  sales: "orders/stock-sales",
  returns: "orders/stock-returns",
};
const refKinds: Record<string, CommerceKind> = {
  skuId: "skus",
  supplierId: "suppliers",
  locationId: "locations",
  destinationLocationId: "locations",
  lotId: "lots",
  balanceId: "balances",
  sourceBalanceId: "balances",
  saleId: "sales",
  contactId: "contacts",
  recipeId: "recipes",
};
const related: Partial<
  Record<CommerceKind, { kind: CommerceKind; field: string; label: string }[]>
> = {
  skus: [
    { kind: "balances", field: "skuId", label: "Tồn theo vị trí" },
    { kind: "lots", field: "skuId", label: "Lô hàng" },
    { kind: "movements", field: "skuId", label: "Biến động" },
    { kind: "materials", field: "skuId", label: "Vật tư" },
    { kind: "recipes", field: "skuId", label: "Công thức" },
  ],
  locations: [
    { kind: "balances", field: "locationId", label: "Tồn kho" },
    { kind: "movements", field: "locationId", label: "Biến động" },
    { kind: "counts", field: "locationId", label: "Kiểm kê" },
    {
      kind: "transfers",
      field: "destinationLocationId",
      label: "Điều chuyển đến",
    },
  ],
  suppliers: [
    { kind: "purchaseOrders", field: "supplierId", label: "Đơn mua" },
    { kind: "skus", field: "supplierId", label: "Mã hàng" },
    { kind: "materials", field: "supplierId", label: "Vật tư" },
  ],
  lots: [
    { kind: "balances", field: "lotId", label: "Tồn của lô" },
    { kind: "movements", field: "lotId", label: "Biến động của lô" },
  ],
  balances: [
    { kind: "movements", field: "balanceId", label: "Biến động" },
    { kind: "transfers", field: "sourceBalanceId", label: "Phiếu chuyển" },
  ],
  contacts: [{ kind: "sales", field: "contactId", label: "Đơn bán từ kho" }],
  sales: [{ kind: "returns", field: "saleId", label: "Hồ sơ trả hàng" }],
};
function RelatedLinks({
  kind,
  row,
  roles,
}: {
  kind: CommerceKind;
  row: CommerceRow;
  roles: string[];
}) {
  const links = (related[kind] ?? []).filter((item) =>
    commerceReadRoles[item.kind].some((role) => roles.includes(role)),
  );
  if (!links.length && !(kind === "contacts" && row.linkedUserId)) return null;
  return (
    <section className="commerceCard commerceRelated">
      <h2>Hồ sơ liên quan</h2>
      <div className="commerceTools">
        {links.map((link) => (
          <Link
            key={`${link.kind}-${link.field}`}
            to={`/crm/${navigable[link.kind]}?relation=${link.field}&value=${encodeURIComponent(row.id)}`}
          >
            {link.label}
          </Link>
        ))}
        {kind === "materials" &&
          typeof row.skuId === "string" &&
          commerceReadRoles.recipes.some((role) => roles.includes(role)) && (
            <Link
              to={`/crm/products/recipes?relation=componentSkuIds&value=${encodeURIComponent(row.skuId)}`}
            >
              Công thức sử dụng vật tư
            </Link>
          )}
        {kind === "contacts" &&
          typeof row.linkedUserId === "string" &&
          row.linkedUserId && (
            <Link
              to={`/crm/customers/shoppers/${encodeURIComponent(row.linkedUserId)}`}
            >
              Tài khoản khách hàng
            </Link>
          )}
        {kind === "suppliers" &&
          commerceWriteRoles.purchaseOrders.some((role) =>
            roles.includes(role),
          ) && (
            <Link
              to={`/crm/purchasing/purchase-orders?new=1&supplierId=${encodeURIComponent(row.id)}`}
            >
              Lập đơn mua
            </Link>
          )}
      </div>
    </section>
  );
}
function DetailValue({
  name,
  value,
  roles,
}: {
  name: string;
  value: unknown;
  roles: string[];
}) {
  const target = refKinds[name],
    path = target && navigable[target];
  return path &&
    typeof value === "string" &&
    value &&
    commerceReadRoles[target].some((role) => roles.includes(role)) ? (
    <Link to={`/crm/${path}?record=${encodeURIComponent(value)}`}>
      {format(value, name)}
    </Link>
  ) : (
    <>{format(value, name, name.endsWith("Vnd"))}</>
  );
}
export function Records({
  spec,
  roles,
  segment,
}: {
  spec: RecordSpec;
  roles: string[];
  segment?: string;
}) {
  const [params, setParams] = useSearchParams(),
    search = params.get("search") ?? "",
    selected = params.get("record"),
    wantsCreate = params.get("new") === "1",
    relation = segment ? "segment" : (params.get("relation") ?? ""),
    relatedValue = segment ?? params.get("value") ?? "";
  const [query, setQuery] = useState(search),
    [page, setPage] = useState<RecordPage | null>(null),
    [cursor, setCursor] = useState<Cursor | undefined>(),
    [history, setHistory] = useState<(Cursor | undefined)[]>([]),
    [detail, setDetail] = useState<CommerceRow | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    [form, setForm] = useState<FormSpec | null>(null);
  const canWrite = commerceWriteRoles[spec.kind].some((role) =>
    roles.includes(role),
  );
  const canCreate =
    spec.create &&
    !(spec.kind === "settings" && (page?.rows.length ?? 0) > 0) &&
    (spec.create.roles ?? commerceWriteRoles[spec.kind]).some((role) =>
      roles.includes(role),
    );
  const [stateFilter, setStateFilter] = useState("");
  function patch(name: string, value: string | null) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next);
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setPage(null);
    setDetail(null);
    void callService<RecordPage>(
      "listCommerceRecords",
      selected
        ? { kind: spec.kind, id: selected }
        : {
            kind: spec.kind,
            search: relation && relation !== "segment" ? "" : search,
            ...cursor,
            ...(relation ? { relation, value: relatedValue } : {}),
          },
      "inline",
    )
      .then(
        (result) => {
          if (active) {
            setPage(result);
            if (selected) setDetail(result.rows[0] ?? null);
          }
        },
        (e) => {
          if (active) setError((e as Error).message);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [spec.kind, selected, search, cursor, revision, relation, relatedValue]);
  const rows = (page?.rows ?? []).filter(
    (row) =>
      (!segment || row.segment === segment) &&
      (!stateFilter || row.status === stateFilter),
  );
  function exportPage() {
    const quote = csvCell;
    const csv = [
      spec.columns.map((c) => quote(c.label)).join(","),
      ...rows.map((row) =>
        spec.columns
          .map((c) => quote(format(row[c.key], c.key, c.money)))
          .join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${spec.kind}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  let reorderLines: { skuId: string; quantity: number }[] | undefined;
  if (spec.kind === "purchaseOrders" && params.get("draftLines"))
    try {
      const parsed = JSON.parse(params.get("draftLines")!);
      if (
        Array.isArray(parsed) &&
        parsed.length > 0 &&
        parsed.length <= 20 &&
        parsed.every(
          (line) =>
            line &&
            typeof line.skuId === "string" &&
            Number.isInteger(line.quantity) &&
            line.quantity > 0,
        )
      )
        reorderLines = parsed.map((line) => ({
          skuId: line.skuId,
          quantity: line.quantity,
        }));
    } catch {
      /* User can create a draft with manually entered lines. */
    }
  const prefill = reorderLines
    ? {
        supplierId: params.get("supplierId") ?? "",
        name: "Bổ sung tồn kho",
        lines: reorderLines,
      }
    : spec.kind === "purchaseOrders" &&
        params.get("supplierId") &&
        params.get("skuId")
      ? {
          supplierId: params.get("supplierId"),
          name: "Bổ sung tồn kho",
          lines: [
            {
              skuId: params.get("skuId"),
              quantity: Number(params.get("quantity") ?? 1),
            },
          ],
        }
      : undefined;
  const activeForm =
    form ??
    (wantsCreate && canCreate && spec.create
      ? {
          ...spec.create,
          values: {
            ...spec.create.values,
            ...prefill,
            ...(segment ? { segment } : {}),
            ...(spec.kind === "skus" && params.get("productId")
              ? {
                  productId: params.get("productId"),
                  name: params.get("name") ?? "",
                }
              : {}),
            ...(spec.kind === "sales" && params.get("contactId")
              ? { contactId: params.get("contactId") }
              : {}),
            ...(spec.kind === "purchaseOrders" && params.get("supplierId")
              ? { supplierId: params.get("supplierId") }
              : {}),
          },
        }
      : null);
  const closeForm = () => {
    setForm(null);
    if (wantsCreate) patch("new", null);
  };
  return (
    <section className="commerceRecords">
      <div className="commercePageTitle">
        <div>
          <h1>{detail?.name ?? spec.title}</h1>
          <p>{spec.description}</p>
        </div>
        <div className="commerceTools">
          {selected ? (
            <button type="button" onClick={() => patch("record", null)}>
              Về danh sách
            </button>
          ) : (
            <>
              {rows.length > 0 && (
                <button type="button" onClick={exportPage}>
                  Xuất trang CSV
                </button>
              )}
              {canCreate && (
                <button
                  className="commercePrimary"
                  type="button"
                  onClick={() => patch("new", "1")}
                >
                  {spec.create!.label}
                </button>
              )}
            </>
          )}
          <button type="button" onClick={() => setRevision((v) => v + 1)}>
            Tải lại
          </button>
        </div>
      </div>
      {loading ? (
        <p role="status" className="commerceEmpty">
          Đang tải dữ liệu…
        </p>
      ) : error ? (
        <div className="commerceEmpty">
          <p role="alert">{error}</p>
          <button type="button" onClick={() => setRevision((v) => v + 1)}>
            Thử lại
          </button>
        </div>
      ) : selected ? (
        detail ? (
          <>
            <div className="commerceCard">
              <div className="commerceTools">
                {canWrite && spec.edit && (
                  <button type="button" onClick={() => setForm(spec.edit!)}>
                    {spec.edit.label}
                  </button>
                )}
                {actionsFor(spec.kind, detail)
                  .filter((item) =>
                    (item.roles ?? commerceWriteRoles[spec.kind]).some((role) =>
                      roles.includes(role),
                    ),
                  )
                  .map((item) => (
                    <button
                      type="button"
                      key={`${item.action}-${item.label}`}
                      onClick={() => setForm(item)}
                    >
                      {item.label}
                    </button>
                  ))}
              </div>
              <dl className="commerceDetails">
                {Object.entries(detail)
                  .filter(
                    ([key]) =>
                      !["searchName", "changedBy", "name"].includes(key),
                  )
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt>{labels[key] ?? key}</dt>
                      <dd>
                        <DetailValue name={key} value={value} roles={roles} />
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
            <RelatedLinks kind={spec.kind} row={detail} roles={roles} />
          </>
        ) : (
          <p className="commerceEmpty">Không tìm thấy hồ sơ.</p>
        )
      ) : (
        <div className="commerceCard">
          <form
            className="commerceFilter"
            onSubmit={(event) => {
              event.preventDefault();
              setCursor(undefined);
              setHistory([]);
              patch("search", query.trim());
            }}
          >
            {relation && relation !== "segment" ? (
              <span>
                Hồ sơ liên kết{" "}
                <button
                  type="button"
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    next.delete("relation");
                    next.delete("value");
                    setCursor(undefined);
                    setHistory([]);
                    setParams(next);
                  }}
                >
                  Xóa bộ lọc
                </button>
              </span>
            ) : (
              <>
                <input
                  aria-label="Tìm theo tên"
                  placeholder="Tìm theo tên…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <button type="submit">Tìm kiếm</button>
              </>
            )}
            {page?.rows.some((row) => row.status) && (
              <select
                aria-label="Lọc trạng thái của trang"
                value={stateFilter}
                onChange={(event) => setStateFilter(event.target.value)}
              >
                <option value="">Mọi trạng thái</option>
                {[
                  ...new Set(
                    page.rows
                      .map((row) => row.status)
                      .filter((value): value is string => !!value),
                  ),
                ].map((value) => (
                  <option key={value} value={value}>
                    {format(value)}
                  </option>
                ))}
              </select>
            )}
          </form>
          {rows.length ? (
            <div className="commerceTableScroll">
              <table>
                <thead>
                  <tr>
                    {spec.columns.map((column) => (
                      <th key={column.key}>{column.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      {spec.columns.map((column, index) => (
                        <td key={column.key}>
                          {index === 0 ? (
                            <button
                              className="commerceRecordLink"
                              type="button"
                              onClick={() => patch("record", row.id)}
                            >
                              {format(
                                row[column.key],
                                column.key,
                                column.money,
                              )}
                            </button>
                          ) : column.key === "status" ? (
                            <span className="commerceStatus">
                              {format(row.status)}
                            </span>
                          ) : (
                            format(row[column.key], column.key, column.money)
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="commerceEmpty">Chưa có hồ sơ phù hợp.</p>
          )}
          <footer className="commercePagination">
            <span>{rows.length} hồ sơ trên trang</span>
            <button
              type="button"
              disabled={!history.length}
              onClick={() => {
                setCursor(history.at(-1));
                setHistory((current) => current.slice(0, -1));
              }}
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={!page?.next}
              onClick={() => {
                setHistory((current) => [...current, cursor]);
                setCursor(page?.next ?? undefined);
              }}
            >
              Trang sau
            </button>
          </footer>
        </div>
      )}
      {activeForm && (
        <RecordForm
          key={`${activeForm.action}-${activeForm.label}`}
          kind={spec.kind}
          spec={activeForm}
          row={detail ?? undefined}
          onClose={closeForm}
          onSaved={(id) => {
            setForm(null);
            const next = new URLSearchParams(params);
            next.delete("new");
            next.set("record", id);
            setParams(next);
            setRevision((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}
