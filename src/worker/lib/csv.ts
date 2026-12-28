import type { LogType } from "../../shared/types";

export interface CsvExportRow {
  subject: string;
  topic: string;
  studiedOn: string;
  type: LogType;
  minutes: number;
}

const FORMULA_INJECTION_PATTERN = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const NEEDS_QUOTING_PATTERN = /[",\n\r]|^'/;

export function escapeCsvCell(value: string | number): string {
  let cell = String(value);

  if (FORMULA_INJECTION_PATTERN.test(cell)) {
    cell = "'" + cell;
  }

  if (NEEDS_QUOTING_PATTERN.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }

  return cell;
}

export function serializeStudyLogsCsv(rows: readonly CsvExportRow[]): string {
  const lines = ["subject,topic,studied_on,type,minutes"];
  for (const row of rows) {
    lines.push(
      [
        escapeCsvCell(row.subject),
        escapeCsvCell(row.topic),
        escapeCsvCell(row.studiedOn),
        escapeCsvCell(row.type),
        escapeCsvCell(row.minutes),
      ].join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
