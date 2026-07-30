/**
 * Table column alignment policy (handoff P0 product decision):
 * 1. Respect explicit GFM / HTML align (left | center | right).
 * 2. Else numeric-majority columns → right.
 * 3. Else long-text columns → left.
 * 4. Else default → center (research tables read better centered).
 */

export type ColAlign = 'left' | 'center' | 'right';

const NUMERIC_RE =
  /^[±+\-–—(~]?\s*\$?-?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?\s*\)?$|^[±+\-]?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?%?$|^\d+\/\d+$|^(n\/a|n\.a\.|na)$|^—$|^-$|^–$/i;

export function isNumericCell(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return false;
  // strip common wrappers
  const inner = t.replace(/^[\[(]|[\])]$/g, '').trim();
  return NUMERIC_RE.test(inner);
}

export function normalizeExplicitAlign(
  raw: string | null | undefined,
): ColAlign | null {
  if (!raw) return null;
  const v = raw.toLowerCase().trim();
  if (v === 'left' || v === 'start') return 'left';
  if (v === 'right' || v === 'end') return 'right';
  if (v === 'center' || v === 'middle') return 'center';
  return null;
}

/** Infer one column alignment from body cell texts (header excluded). */
export function inferColumnAlign(cells: string[]): ColAlign {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return 'center';

  const numericCount = nonEmpty.filter(isNumericCell).length;
  if (numericCount / nonEmpty.length >= 0.6) return 'right';

  const avgLen =
    nonEmpty.reduce((s, c) => s + c.length, 0) / Math.max(nonEmpty.length, 1);
  if (avgLen >= 24) return 'left';

  return 'center';
}

export type CellAlignPlan = {
  /** per-column resolved align */
  columns: ColAlign[];
  /** explicit flags from header/separator if any (same length) */
  explicit: Array<ColAlign | null>;
};

/**
 * Build alignment plan for a table matrix.
 * `rows[0]` is header, rest body. Empty matrix → empty plan.
 */
export function planTableAlign(rows: string[][]): CellAlignPlan {
  if (!rows.length) return { columns: [], explicit: [] };
  const colCount = Math.max(...rows.map((r) => r.length), 0);
  const explicit: Array<ColAlign | null> = Array(colCount).fill(null);
  const columns: ColAlign[] = Array(colCount).fill('center');

  const body = rows.slice(1);
  for (let c = 0; c < colCount; c++) {
    const colCells = body.map((r) => r[c] ?? '');
    columns[c] = inferColumnAlign(colCells);
  }

  return { columns, explicit };
}

/** Apply plan onto a live HTMLTableElement (mutates DOM). */
export function applySmartTableAlignment(table: HTMLTableElement): void {
  const rows = Array.from(table.rows);
  if (!rows.length) return;

  const matrix = rows.map((tr) =>
    Array.from(tr.cells).map((td) => td.textContent ?? ''),
  );
  const { columns } = planTableAlign(matrix);
  const colCount = columns.length;

  // Collect explicit aligns from first row that has any
  const explicit: Array<ColAlign | null> = Array(colCount).fill(null);
  for (const tr of rows) {
    Array.from(tr.cells).forEach((cell, i) => {
      if (i >= colCount) return;
      const fromAttr = normalizeExplicitAlign(cell.getAttribute('align'));
      const styleAlign = normalizeExplicitAlign(
        (cell as HTMLElement).style?.textAlign,
      );
      const hit = fromAttr ?? styleAlign;
      if (hit) explicit[i] = hit;
    });
  }

  rows.forEach((tr) => {
    Array.from(tr.cells).forEach((cell, i) => {
      if (i >= colCount) return;
      const align = explicit[i] ?? columns[i] ?? 'center';
      cell.setAttribute('align', align);
      (cell as HTMLElement).style.textAlign = align;
      cell.classList.remove('ta-left', 'ta-center', 'ta-right', 'ta-num');
      cell.classList.add(`ta-${align}`);
      if (align === 'right' && isNumericCell(cell.textContent ?? '')) {
        cell.classList.add('ta-num');
      }
    });
  });
}
