/**
 * A small dependency-free A4 PDF layout writer: text in Helvetica (WinAnsi), filled and stroked boxes, lines, circles,
 * and a flowing cursor for headings, label/value grids and tables that break across pages. Enough for a document a
 * person reads in the viewer (a form response, a statement, a report) without a PDF library on the server. Every
 * string is real text in the file, so the viewer's search and the panel's "show" links find it.
 */

export type RGB = [number, number, number];
export const INK: RGB = [0.06, 0.09, 0.16];
export const MUTED: RGB = [0.39, 0.45, 0.55];
export const RULE: RGB = [0.89, 0.91, 0.94];
export const SOFT: RGB = [0.97, 0.98, 0.99];

const W = 595, H = 842;
const ascii = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/·/g, '\xb7').replace(/[^\x20-\x7e\xa0-\xff]/g, '');
const esc = (s: string) => ascii(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const c3 = (c: RGB) => c.map((v) => v.toFixed(3)).join(' ');

/** Helvetica widths (per 1000 em) for the printable ASCII range, so text can be measured, wrapped and right-aligned. */
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
export function width(s: string, size: number, bold = false): number {
  const t = bold ? HELVB : HELV;
  let w = 0;
  for (const ch of ascii(s)) { const i = ch.charCodeAt(0) - 32; w += i >= 0 && i < t.length ? t[i] : 556; }
  return (w * size) / 1000;
}

export function wrap(s: string, size: number, max: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of s.split('\n')) {
    let cur = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && width(next, size, bold) > max) { out.push(cur); cur = w; } else cur = next;
    }
    out.push(cur);
  }
  return out;
}

type TextOpts = { size?: number; bold?: boolean; color?: RGB; align?: 'left' | 'right' | 'center'; mono?: boolean };

export class PdfDoc {
  private pages: string[][] = [[]];
  /** The flowing cursor: where the next block goes, from the top. */
  y = 0;
  readonly margin = 48;
  readonly width = W;
  readonly height = H;
  /** Drawn on every page when the document is finished (a header band, a footer). */
  private chrome: Array<(d: PdfDoc, page: number, pages: number) => void> = [];
  private top: number;

  constructor(opts: { top?: number } = {}) { this.top = opts.top ?? 56; this.y = this.top; }

  private put(op: string) { this.pages[this.pages.length - 1].push(op); }
  onEveryPage(f: (d: PdfDoc, page: number, pages: number) => void) { this.chrome.push(f); }

  newPage() { this.pages.push([]); this.y = this.top; }
  /** The page the cursor is on, counted from 1. */
  pageCount() { return this.pages.length; }
  /** Room for h points more on this page, or a new page. */
  need(h: number) { if (this.y + h > H - 56) this.newPage(); }

  text(x: number, yTop: number, s: string, o: TextOpts = {}) {
    const size = o.size ?? 10, font = o.mono ? 'F3' : o.bold ? 'F2' : 'F1';
    const w = o.mono ? ascii(s).length * size * 0.6 : width(s, size, o.bold);
    const xx = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    this.put(`BT ${c3(o.color ?? INK)} rg /${font} ${size} Tf ${xx.toFixed(1)} ${(H - yTop - size).toFixed(1)} Td (${esc(s)}) Tj ET`);
  }
  rect(x: number, yTop: number, w: number, h: number, o: { fill?: RGB; stroke?: RGB; lineWidth?: number; radius?: number } = {}) {
    const y = H - yTop - h;
    const path = o.radius ? this.rounded(x, y, w, h, o.radius) : `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re`;
    const op = o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S';
    this.put(`q ${o.fill ? `${c3(o.fill)} rg ` : ''}${o.stroke ? `${c3(o.stroke)} RG ${o.lineWidth ?? 0.75} w ` : ''}${path} ${op} Q`);
  }
  private rounded(x: number, y: number, w: number, h: number, r: number) {
    const k = r * 0.5523;
    return `${x + r} ${y} m ${x + w - r} ${y} l ${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r} c ${x + w} ${y + h - r} l ${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h} c ${x + r} ${y + h} l ${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r} c ${x} ${y + r} l ${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y} c h`;
  }
  /** Draw inside a rectangle only, until the matching restore(). */
  clip(x: number, yTop: number, w: number, h: number) { this.put(`q ${x.toFixed(1)} ${(H - yTop - h).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re W n`); }
  restore() { this.put('Q'); }
  line(x1: number, y1: number, x2: number, y2: number, color: RGB = RULE, w = 0.75) {
    this.put(`q ${c3(color)} RG ${w} w ${x1.toFixed(1)} ${(H - y1).toFixed(1)} m ${x2.toFixed(1)} ${(H - y2).toFixed(1)} l S Q`);
  }
  /** An ellipse centred at (cx, cy from the top). */
  ellipse(cx: number, cyTop: number, rx: number, ry: number, o: { fill?: RGB; stroke?: RGB } = {}) {
    const cy = H - cyTop, kx = rx * 0.5523, ky = ry * 0.5523;
    const p = `${cx + rx} ${cy} m ${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry} c ${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy} c ${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry} c ${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy} c h`;
    this.put(`q ${o.fill ? `${c3(o.fill)} rg ` : ''}${o.stroke ? `${c3(o.stroke)} RG ` : ''}${p} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`);
  }

  // ── flowing blocks ──
  /** Wrapped text at the cursor; returns its height. */
  para(s: string, o: TextOpts & { x?: number; w?: number; gap?: number; lead?: number } = {}) {
    const size = o.size ?? 10, x = o.x ?? this.margin, w = o.w ?? W - 2 * this.margin, lead = o.lead ?? size * 1.4;
    this.y += o.gap ?? 0;
    for (const l of wrap(s, size, w, o.bold)) { this.need(lead); this.text(x, this.y, l, o); this.y += lead; }
  }
  heading(s: string, o: { size?: number; gap?: number; color?: RGB } = {}) {
    this.y += o.gap ?? 14;
    this.need(28);
    this.text(this.margin, this.y, s, { size: o.size ?? 12, bold: true, color: o.color });
    this.y += (o.size ?? 12) * 1.5;
  }
  rule(gap = 8) { this.y += gap; this.line(this.margin, this.y, W - this.margin, this.y); this.y += gap; }

  /** Label / value pairs in columns (two by default), each value wrapped under its label. */
  fields(pairs: Array<[string, string]>, cols = 2) {
    const gutter = 18, cw = (W - 2 * this.margin - gutter * (cols - 1)) / cols;
    for (let i = 0; i < pairs.length; i += cols) {
      const row = pairs.slice(i, i + cols);
      const hs = row.map(([, v]) => 12 + wrap(v || '-', 10, cw).length * 13);
      const h = Math.max(...hs) + 6;
      this.need(h);
      row.forEach(([k, v], j) => {
        const x = this.margin + j * (cw + gutter);
        this.text(x, this.y, k.toUpperCase(), { size: 7, bold: true, color: MUTED });
        wrap(v || '-', 10, cw).forEach((l, n) => this.text(x, this.y + 11 + n * 13, l, { size: 10 }));
      });
      this.y += h;
    }
  }

  /** A table with a shaded header; cells wrap, rows break across pages with the header repeated. */
  table(cols: Array<{ label: string; w: number; align?: 'left' | 'right'; mono?: boolean }>, rows: Array<Array<string | { t: string; color?: RGB; bold?: boolean }>>, o: { size?: number; zebra?: boolean } = {}) {
    const size = o.size ?? 9, total = cols.reduce((a, c) => a + c.w, 0), scale = (W - 2 * this.margin) / total;
    const ws = cols.map((c) => c.w * scale), pad = 5;
    const header = () => {
      this.need(20 + size * 2);
      this.rect(this.margin, this.y, W - 2 * this.margin, size + 10, { fill: SOFT });
      let x = this.margin;
      cols.forEach((c, i) => { this.text(c.align === 'right' ? x + ws[i] - pad : x + pad, this.y + 5, c.label, { size: size - 1, bold: true, color: MUTED, align: c.align === 'right' ? 'right' : 'left' }); x += ws[i]; });
      this.y += size + 10;
    };
    header();
    rows.forEach((r, n) => {
      const cells = r.map((c) => (typeof c === 'string' ? { t: c } : c));
      const lines = cells.map((c, i) => (cols[i].mono ? [c.t] : wrap(c.t, size, ws[i] - 2 * pad, c.bold)));
      const h = Math.max(...lines.map((l) => l.length)) * (size * 1.35) + 8;
      if (this.y + h > H - 56) { this.newPage(); header(); }
      if (o.zebra && n % 2) this.rect(this.margin, this.y, W - 2 * this.margin, h, { fill: [0.985, 0.988, 0.992] });
      let x = this.margin;
      cells.forEach((c, i) => {
        lines[i].forEach((l, k) => this.text(cols[i].align === 'right' ? x + ws[i] - pad : x + pad, this.y + 4 + k * size * 1.35, l, { size, bold: c.bold, color: c.color, align: cols[i].align === 'right' ? 'right' : 'left', mono: cols[i].mono }));
        x += ws[i];
      });
      this.y += h;
      this.line(this.margin, this.y, W - this.margin, this.y);
    });
  }

  /** A coloured pill (a status), drawn at (x, yTop); returns its width. */
  pill(x: number, yTop: number, s: string, fill: RGB, ink: RGB, size = 8) {
    const w = width(s, size, true) + 14;
    this.rect(x, yTop, w, size + 8, { fill, radius: (size + 8) / 2 });
    this.text(x + 7, yTop + 4, s, { size, bold: true, color: ink });
    return w;
  }

  finish(title: string): Buffer {
    const n = this.pages.length;
    const body = this.pages;
    // Each page's chrome (a header band, a footer) goes under its content.
    const finalPages = body.map((ops, i) => {
      this.pages = [[]];
      this.chrome.forEach((f) => f(this, i + 1, n));
      return [...this.pages[0], ...ops];
    });
    this.pages = body;
    const objs: string[] = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = `<< /Type /Pages /Kids [${finalPages.map((_, i) => `${7 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`;
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    objs[5] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
    objs[6] = `<< /Title (${esc(title)}) /Producer (CONVEYi) >>`;
    finalPages.forEach((ops, i) => {
      const stream = ops.join('\n');
      objs[7 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${8 + i * 2} 0 R >>`;
      objs[8 + i * 2] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
    });
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    for (let k = 1; k < objs.length; k++) { offsets[k] = Buffer.byteLength(out, 'latin1'); out += `${k} 0 obj\n${objs[k]}\nendobj\n`; }
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  }
}
