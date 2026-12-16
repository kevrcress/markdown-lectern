/** Pure helpers for "Export as PDF": the suggested file name, the paper size and the page footer. */

/** A file name from a document title: no path separators or characters Windows refuses, never empty. */
export function pdfFileName(title: unknown): string {
  const raw = typeof title === 'string' ? title : '';
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .trim();
  return `${cleaned || 'Document'}.pdf`;
}

/** Countries that use US Letter paper; everywhere else uses A4. */
const LETTER = new Set(['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'GT', 'PR', 'CR', 'PA', 'DO', 'SV', 'NI', 'BZ']);

export function pageSizeFor(countryCode: string): 'Letter' | 'A4' {
  return LETTER.has(countryCode.toUpperCase()) ? 'Letter' : 'A4';
}

/** Page numbers, small and grey, centred in the bottom margin. Chromium fills in the two spans. */
export const PDF_FOOTER =
  '<div style="width:100%;font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;font-size:8px;color:#8a8f98;text-align:center">' +
  '<span class="pageNumber"></span> / <span class="totalPages"></span></div>';
