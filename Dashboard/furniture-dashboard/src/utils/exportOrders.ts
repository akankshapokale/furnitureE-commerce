import type { OrderRow } from "../hooks/useOrderRows";
import { exportExcel } from "./exportExcel";

export const exportOrders = (rows: OrderRow[], name: string) =>
  exportExcel({
    name,
    sheet: "Orders",
    rows,
    columns: [
      { header: "Order ID", width: 26, value: (row) => row.id.replace(/^#/, "") },
      { header: "Customer", width: 24, value: (row) => row.customer },
      { header: "Product", width: 38, value: (row) => row.product },
      { header: "Amount (₹)", width: 16, kind: "money", value: (row) => row.amountValue },
      { header: "Status", width: 18, kind: "status", value: (row) => row.status },
      { header: "Payment", width: 14, kind: "status", value: (row) => row.payment },
      { header: "Order Date", width: 23, kind: "datetime", value: (row) => row.createdAt },
      { header: "Courier", width: 18, value: (row) => (row.courier === "-" ? "" : row.courier) },
      { header: "Tracking ID", width: 24, value: (row) => (row.trackingId === "-" ? "" : row.trackingId) },
    ],
    totals: [["Total", rows.reduce((sum, row) => sum + row.amountValue, 0)]],
  });
