// Makes one survey report file. The Survey panel's Report button and the Share
// menu's "Export survey report…" both run this, so the file is the same.
import { reportKitFor } from './reportKits/index.js';

/**
 * The report layout comes from the live Template: it is an output choice, not
 * part of the version a document keeps.
 */
export function surveyReportKit(template, templates = []) {
  return reportKitFor((templates || []).find((one) => one.id === template?.id) || template);
}

/** people: names the assignee in each item's follow-up (marker tracking). Returns the saved file's name. */
export async function downloadSurveyReportAs(format, { template, templates, markers, pdfFile, people }) {
  const input = { template, markers, documentName: pdfFile?.name || '', kit: surveyReportKit(template, templates), people };
  // The PDF puts a crop of the plan beside each issue.
  if (format === 'pdf') return (await import('./surveyReportPdf.js')).downloadSurveyReportPdf({ ...input, planFile: pdfFile });
  if (format === 'xlsx') return (await import('./surveyReportXlsx.js')).downloadSurveyReportXlsx(input);
  if (format === 'csv') return (await import('./surveyReportCsv.js')).downloadSurveyReportCsv(input);
  return (await import('./surveyReportPptx.js')).downloadSurveyReport(input);
}
