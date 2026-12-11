export interface UploadIssue {
  severity: 'error' | 'warning' | 'info';
  file: string;
  title: string;
  reason: string;
  steps: string[];
}

export function makeIssue(
  severity: UploadIssue['severity'],
  file: string,
  title: string,
  reason: string,
  steps?: string[]
): UploadIssue;

export const fileIssues: {
  unsupported(file: string, ext: string): UploadIssue;
  empty(file: string): UploadIssue;
  pdfTooLarge(file: string, mb: string): UploadIssue;
  protected(file: string): UploadIssue;
  unreadable(file: string): UploadIssue;
  badJson(file: string): UploadIssue;
  noRows(file: string): UploadIssue;
  manyTabs(file: string, names: string[]): UploadIssue;
  tooManyRows(file: string, rows: number, limit: number): UploadIssue;
};

export function explainError(file: string, message?: string): UploadIssue;
