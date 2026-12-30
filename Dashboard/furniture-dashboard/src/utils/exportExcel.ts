import type { Cell } from "write-excel-file/browser";

export type ExcelColumn<Row> = {
  header: string;
  width: number;
  kind?: "text" | "number" | "money" | "date" | "datetime" | "status";
  value: (row: Row) => string | number | null | undefined;
};

type Colors = { textColor: string; backgroundColor: string };
const GREEN: Colors = { textColor: "#166534", backgroundColor: "#dcfce7" };
const AMBER: Colors = { textColor: "#92400e", backgroundColor: "#fef3c7" };
const RED: Colors = { textColor: "#991b1b", backgroundColor: "#fee2e2" };
const BLUE: Colors = { textColor: "#1e40af", backgroundColor: "#dbeafe" };

const STATUS_COLORS: Record<string, Colors> = {
  paid: GREEN, success: GREEN, completed: GREEN, delivered: GREEN, approved: GREEN, active: GREEN,
  pending: AMBER, "order placed": AMBER, "pending review": AMBER, "return requested": AMBER, "not shipped": AMBER,
  failed: RED, cancelled: RED, canceled: RED, returned: RED, rto: RED, "returned to origin": RED, inactive: RED,
  refunded: BLUE, processing: BLUE, "order confirmed": BLUE, packaging: BLUE, "ready to ship": BLUE,
  dispatched: BLUE, shipped: BLUE, "in transit": BLUE, "out for delivery": BLUE,
};

const FORMATS = { number: "#,##0", money: "#,##0.00", date: "dd mmm yyyy", datetime: "dd mmm yyyy, hh:mm AM/PM" };
const BASE = { borderColor: "#d1d5db", borderStyle: "thin", alignVertical: "center" } as const;

const statusText = (value: string) =>
  value.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

// Excel has no time zones and the library writes UTC, so shift to the local clock first.
const localDate = (value: string | number) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
};

const toCell = (value: string | number | null | undefined, kind: ExcelColumn<never>["kind"] = "text"): Cell => {
  const text = String(value ?? "");
  if (kind === "money" || kind === "number") {
    return { value: Number(value) || 0, type: Number, format: FORMATS[kind], ...BASE };
  }
  if (kind === "date" || kind === "datetime") {
    const date = text ? localDate(value!) : null;
    if (date) return { value: date, type: Date, format: FORMATS[kind], align: "left", ...BASE };
    return { value: "", type: String, ...BASE };
  }
  if (kind === "status") {
    const label = statusText(text);
    return { value: label, type: String, align: "center", ...BASE, ...STATUS_COLORS[label.toLowerCase()] };
  }
  return { value: text, type: String, wrap: true, ...BASE };
};

// Downloads the rows as a formatted .xlsx file. Totals go under the first money column.
export async function exportExcel<Row>({ name, sheet, columns, rows, totals = [] }: {
  name: string;
  sheet: string;
  columns: ExcelColumn<Row>[];
  rows: Row[];
  totals?: [label: string, amount: number][];
}) {
  try {
    const { default: writeExcelFile } = await import("write-excel-file/browser");
    const moneyIndex = columns.findIndex((column) => column.kind === "money");
    const bold = { ...BASE, fontWeight: "bold", backgroundColor: "#f3f4f6" } as const;

    const data: Cell[][] = [
      columns.map(({ header, kind }): Cell => ({
        value: header, type: String, ...BASE, fontWeight: "bold", textColor: "#ffffff", backgroundColor: "#15803d",
        align: kind === "money" || kind === "number" ? "right" : kind === "status" ? "center" : "left",
      })),
      ...rows.map((row) => columns.map((column) => toCell(column.value(row), column.kind))),
      ...totals.map(([label, amount]) => columns.map((_, index): Cell =>
        index === moneyIndex
          ? { value: amount, type: Number, format: FORMATS.money, ...bold }
          : { value: index === 0 ? label : "", type: String, ...bold })),
    ];

    await writeExcelFile(data, {
      sheet,
      columns: columns.map(({ width }) => ({ width })),
      stickyRowsCount: 1,
    }).toFile(`${name}-${new Date().toLocaleDateString("en-CA")}.xlsx`);
  } catch (error) {
    console.error("Excel export failed:", error);
    window.alert("Could not create the Excel file. Please try again.");
  }
}
