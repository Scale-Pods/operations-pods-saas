export interface ParsedGstResult {
  records: Array<Record<string, unknown>>;
  filingPeriod: string;
  recipientGstin: string;
  sheetsUsed: string[];
}

export function normalizePeriodString(raw: unknown): string;
export function mapGstRowAliases(row: Record<string, unknown>): Record<string, unknown>;
export function flattenPortalB2B(b2bList: unknown[]): Array<Record<string, unknown>>;
export function parseGstJsonPayload(parsed: unknown): ParsedGstResult;
export function parseGstWorkbook(XLSX: unknown, wb: unknown): ParsedGstResult;
