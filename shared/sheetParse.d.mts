export interface ParsedTab {
  name: string;
  headers: string[];
  rows: Record<string, string>[];
  headerRow: number;
}

export function matrixToTable(matrix: string[][]): Omit<ParsedTab, 'name'>;

export function parseWorkbook(
  XLSX: unknown,
  data: ArrayBuffer | Uint8Array | string,
  options?: { isText?: boolean }
): ParsedTab[];
