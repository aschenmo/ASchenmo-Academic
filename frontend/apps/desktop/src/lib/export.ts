import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { logger } from './logger';

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

/** Copy both plain text and HTML (for rich paste into docs). */
export async function copyRendered(
  plainText: string,
  html: string,
): Promise<void> {
  try {
    const item = new ClipboardItem({
      'text/plain': new Blob([plainText], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
    });
    await navigator.clipboard.write([item]);
  } catch {
    // fallback
    await navigator.clipboard.writeText(plainText);
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadText(text: string, filename: string, mime = 'text/plain'): void {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), filename);
}

export async function elementToPngBlob(
  el: HTMLElement,
  opts?: { backgroundColor?: string; scale?: number },
): Promise<Blob> {
  const canvas = await html2canvas(el, {
    backgroundColor: opts?.backgroundColor ?? '#FEFCF8',
    scale: opts?.scale ?? 2,
    useCORS: true,
    logging: false,
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('toBlob failed'))),
      'image/png',
    );
  });
}

export async function downloadElementPng(
  el: HTMLElement,
  filename: string,
  backgroundColor = '#FFFFFF',
): Promise<void> {
  const blob = await elementToPngBlob(el, { backgroundColor });
  downloadBlob(blob, filename);
  logger.info('export', `png ${filename}`);
}

export async function downloadElementPdf(
  el: HTMLElement,
  filename: string,
): Promise<void> {
  const canvas = await html2canvas(el, {
    backgroundColor: '#FFFFFF',
    scale: 2,
    useCORS: true,
    logging: false,
  });
  const img = canvas.toDataURL('image/png');
  const pdf = new jsPDF({
    orientation: canvas.width > canvas.height ? 'l' : 'p',
    unit: 'pt',
    format: 'a4',
  });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 24;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;
  const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
  const w = canvas.width * ratio;
  const h = canvas.height * ratio;

  // multi-page if tall
  if (h <= maxH) {
    pdf.addImage(img, 'PNG', margin, margin, w, h);
  } else {
    const sliceH = maxH / ratio;
    let y = 0;
    let page = 0;
    while (y < canvas.height) {
      if (page > 0) pdf.addPage();
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = Math.min(sliceH, canvas.height - y);
      const ctx = sliceCanvas.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        y,
        canvas.width,
        sliceCanvas.height,
        0,
        0,
        canvas.width,
        sliceCanvas.height,
      );
      const sliceImg = sliceCanvas.toDataURL('image/png');
      const sh = sliceCanvas.height * ratio;
      pdf.addImage(sliceImg, 'PNG', margin, margin, w, sh);
      y += sliceH;
      page++;
    }
  }
  pdf.save(filename);
  logger.info('export', `pdf ${filename}`);
}

/** HTML table → GitHub-flavored markdown */
export function htmlTableToMarkdown(table: HTMLTableElement): string {
  const rows = Array.from(table.querySelectorAll('tr'));
  if (!rows.length) return '';
  const lines: string[] = [];
  rows.forEach((tr, i) => {
    const cells = Array.from(tr.querySelectorAll('th,td')).map((c) =>
      (c.textContent ?? '').replace(/\|/g, '\\|').trim(),
    );
    lines.push(`| ${cells.join(' | ')} |`);
    if (i === 0) {
      lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
    }
  });
  return lines.join('\n');
}

export function toastCopyFeedback(btn: HTMLElement, okText = '已复制'): void {
  const orig = btn.innerHTML;
  btn.innerHTML = `<i class="bi bi-check2"></i> ${okText}`;
  setTimeout(() => {
    btn.innerHTML = orig;
  }, 1400);
}
