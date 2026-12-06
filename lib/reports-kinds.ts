/** The fixed list of report kinds, shared by the browser form and the server (safe to show publicly). */
export const REPORT_KINDS = ['difficulty or wait is wrong', 'a step is wrong or outdated', 'scopes or setup kit', 'a dead or wrong source', 'something else'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]
