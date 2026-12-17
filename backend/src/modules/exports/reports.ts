import { existsSync } from 'node:fs';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import {
  AlignmentType,
  Document,
  Packer,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType
} from 'docx';

/**
 * F（R19）报表导出：采购 / 生产 / 质检 / 发货，支持 xlsx、docx、pdf。
 * 三种格式共用同一份列定义与数据，保证口径一致。
 */

export interface ReportColumn {
  header: string;
  key: string;
  width?: number;
}

export interface ReportRow {
  [key: string]: string | number | undefined;
}

export interface ReportSpec {
  key: string;
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
}

export type ExportFormat = 'xlsx' | 'docx' | 'pdf';

export function isExportFormat(value: string): value is ExportFormat {
  return value === 'xlsx' || value === 'docx' || value === 'pdf';
}

/**
 * 生成 PDF 需要“单字体文件”（.ttf/.otf）。PDFKit 不支持 .ttc 字体集合，
 * 因此这里只接受单字体文件，并支持 CJK_FONT_PATH 显式指定。
 * 找不到时返回 null，由调用方给出明确错误（而不是让 PDFKit 抛底层异常）。
 */
export function resolveCjkFont(): string | null {
  const explicit = process.env.CJK_FONT_PATH;
  if (explicit && existsSync(explicit) && /\.(ttf|otf)$/i.test(explicit)) return explicit;

  const windir = process.env.WINDIR ?? 'C:\\Windows';
  const windowsCandidates = [
    join(windir, 'Fonts', 'simhei.ttf'),
    join(windir, 'Fonts', 'Deng.ttf'),
    join(windir, 'Fonts', 'simkai.ttf')
  ];
  const linuxCandidates = [
    '/usr/share/fonts/truetype/noto/NotoSansCJKsc-Regular.otf',
    '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf',
    '/usr/share/fonts/truetype/wqy/wqy-microhei.ttf',
    '/usr/share/fonts/truetype/arphic/uming.ttf'
  ];
  const macCandidates = [
    '/System/Library/Fonts/Supplemental/Songti.ttc',
    '/Library/Fonts/Arial Unicode.ttf'
  ];
  const candidates = [...windowsCandidates, ...linuxCandidates, ...macCandidates];
  for (const absolute of candidates) {
    if (/\.(ttf|otf)$/i.test(absolute) && existsSync(absolute)) return absolute;
  }
  return null;
}

function cellText(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return String(value);
}

export async function buildXlsx(spec: ReportSpec): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = '厂序 FactoryFlow';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(spec.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = spec.columns.map((column) => ({
    header: column.header,
    key: column.key,
    width: column.width ?? Math.max(12, column.header.length * 2 + 4)
  }));
  for (const row of spec.rows) {
    const record: Record<string, string | number> = {};
    for (const column of spec.columns) record[column.key] = row[column.key] ?? '';
    sheet.addRow(record);
  }
  sheet.getRow(1).font = { bold: true };
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function buildDocx(spec: ReportSpec): Promise<Buffer> {
  // A4 横向可用宽度（twips）：16838 - 左右页边距 720 * 2；与 PDF 版式保持一致
  const usableWidth = 15398;
  const weightSum = spec.columns.reduce((sum, column) => sum + (column.width ?? 12), 0);
  const columnWidths = spec.columns.map((column) =>
    Math.max(900, Math.round(((column.width ?? 12) / weightSum) * usableWidth))
  );
  const widthDelta = usableWidth - columnWidths.reduce((sum, width) => sum + width, 0);
  columnWidths[columnWidths.length - 1] = (columnWidths[columnWidths.length - 1] ?? 720) + widthDelta;
  const bodyFontSize = spec.columns.length > 8 ? 16 : 18;
  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: spec.columns.map(
      (column, index) =>
        new TableCell({
          width: { size: columnWidths[index] ?? 720, type: WidthType.DXA },
          children: [new Paragraph({ children: [new TextRun({ text: column.header, bold: true, size: 18 })] })]
        })
    )
  });
  const bodyRows = spec.rows.map(
    (row) =>
      new TableRow({
        cantSplit: true,
        children: spec.columns.map(
          (column, index) =>
            new TableCell({
              width: { size: columnWidths[index] ?? 720, type: WidthType.DXA },
              children: [
                new Paragraph({ children: [new TextRun({ text: cellText(row[column.key]), size: bodyFontSize })] })
              ]
            })
        )
      })
  );
  const document = new Document({
    creator: '厂序 FactoryFlow',
    title: spec.title,
    sections: [
      {
        properties: {
          page: {
            // docx 会按 orientation 交换宽高，这里传纵向尺寸，最终得到 A4 横向
            size: { orientation: PageOrientation.LANDSCAPE, width: 11906, height: 16838 },
            margin: { top: 720, bottom: 720, left: 720, right: 720 }
          }
        },
        children: [
          new Paragraph({
            children: [new TextRun({ text: spec.title, bold: true, size: 32, color: '111111' })],
            spacing: { after: 120 }
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `导出时间：${new Intl.DateTimeFormat('zh-CN', {
                  timeZone: 'Asia/Shanghai',
                  dateStyle: 'medium',
                  timeStyle: 'short'
                }).format(new Date())}　共 ${spec.rows.length} 行`,
                size: 18,
                color: '666666'
              })
            ],
            alignment: AlignmentType.LEFT
          }),
          new Table({
            width: { size: usableWidth, type: WidthType.DXA },
            columnWidths,
            layout: TableLayoutType.FIXED,
            rows: [headerRow, ...bodyRows]
          })
        ]
      }
    ]
  });
  const buffer = await Packer.toBuffer(document);
  return Buffer.from(buffer);
}

export async function buildPdf(spec: ReportSpec): Promise<Buffer> {
  const fontPath = resolveCjkFont();
  if (!fontPath) throw new Error('NO_CJK_FONT');
  const margin = 28;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  doc.registerFont('cn', fontPath);
  doc.font('cn');

  const pageWidth = doc.page.width - margin * 2;
  const weightSum = spec.columns.reduce((sum, column) => sum + (column.width ?? 12), 0);
  const widths = spec.columns.map((column) => ((column.width ?? 12) / weightSum) * pageWidth);
  const rowHeight = 16;
  const fontSize = spec.columns.length > 8 ? 7 : 8;

  const drawHeader = () => {
    // 固定行基线：text() 会推进 doc.y，若不保存会导致同一行的单元格逐列下移
    const rowY = doc.y;
    let x = margin;
    for (let index = 0; index < spec.columns.length; index += 1) {
      const columnWidth = widths[index] ?? 0;
      doc.rect(x, rowY, columnWidth, rowHeight).strokeColor('#cccccc').stroke();
      doc
        .fontSize(fontSize)
        .fillColor('#222222')
        .text(spec.columns[index]!.header, x + 2, rowY + 4, {
          width: columnWidth - 4,
          align: 'left',
          ellipsis: true,
          lineBreak: false
        });
      x += columnWidth;
    }
    doc.y = rowY + rowHeight;
  };

  doc.fontSize(16).fillColor('#111111').text(spec.title, margin, doc.y, { width: pageWidth });
  doc
    .fontSize(8)
    .fillColor('#666666')
    .text(
      `导出时间：${new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(new Date())}　共 ${spec.rows.length} 行`,
      margin,
      doc.y + 2,
      { width: pageWidth }
    );
  doc.y += 10;
  drawHeader();

  for (const row of spec.rows) {
    if (doc.y + rowHeight > doc.page.height - margin - 12) {
      doc.addPage();
      drawHeader();
    }
    const rowY = doc.y;
    let x = margin;
    for (let index = 0; index < spec.columns.length; index += 1) {
      const columnWidth = widths[index] ?? 0;
      doc.rect(x, rowY, columnWidth, rowHeight).strokeColor('#e5e5e5').stroke();
      doc
        .fontSize(fontSize)
        .fillColor('#333333')
        .text(cellText(row[spec.columns[index]!.key]), x + 2, rowY + 4, {
          width: columnWidth - 4,
          align: 'left',
          ellipsis: true,
          lineBreak: false
        });
      x += columnWidth;
    }
    doc.y = rowY + rowHeight;
  }

  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    doc
      .fontSize(7)
      .fillColor('#888888')
      .text(`第 ${index + 1} / ${range.count} 页`, margin, doc.page.height - margin - 8, {
        width: pageWidth,
        align: 'right'
      });
  }

  const finished = new Promise<void>((resolve) => doc.on('end', () => resolve()));
  doc.end();
  await finished;
  return Buffer.concat(chunks);
}

export async function buildExport(spec: ReportSpec, format: ExportFormat): Promise<Buffer> {
  if (format === 'xlsx') return buildXlsx(spec);
  if (format === 'docx') return buildDocx(spec);
  return buildPdf(spec);
}

export const EXPORT_CONTENT_TYPES: Record<ExportFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf'
};
