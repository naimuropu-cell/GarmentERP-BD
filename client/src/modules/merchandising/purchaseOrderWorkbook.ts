import type { CellValue } from 'exceljs';

export const purchaseOrderColumns = [
  ['poNumber', 'PO Number'],
  ['buyerCode', 'Buyer Code'],
  ['styleNumber', 'Style Number'],
  ['exFactoryDeliveryDate', 'Ex-factory Date'],
  ['unitPriceUsd', 'Unit Price USD'],
  ['color', 'Color'],
  ['size', 'Size'],
  ['quantity', 'Quantity']
] as const;

type Column = typeof purchaseOrderColumns[number][0];
export type ColumnMapping = Partial<Record<Column, number>>;
type SheetColumn = { index: number; label: string };

export class WorkbookColumnsError extends Error {
  constructor(public readonly headers: SheetColumn[], public readonly suggested: ColumnMapping) {
    super('Map the required purchase order columns.');
  }
}

type WorkbookRow = Record<Column, string | number | null> & { row: number };
export const maxOrderRows = 200;
export const maxWorkbookSize = 2 * 1024 * 1024;

export class WorkbookError extends Error {
  constructor(public readonly kind: 'size' | 'format' | 'empty' | 'rows') {
    super(kind);
  }
}

function plainText(value: CellValue): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (value && typeof value === 'object' && 'richText' in value) {
    return value.richText.map(part => part.text).join('').trim();
  }
  return '';
}

function numericCell(value: CellValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = plainText(value).replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09E6));
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return null;
  const result = Number(text.replace(/,/g, ''));
  return Number.isFinite(result) ? result : null;
}

const headerKey = (value: string) => value.toLowerCase().replace(/[^a-z]/g, '');

export async function readPurchaseOrderWorkbook(file: File, mapping?: ColumnMapping): Promise<WorkbookRow[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new WorkbookError('format');
  if (file.size > maxWorkbookSize) throw new WorkbookError('size');

  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.getWorksheet('Purchase Orders') ?? workbook.worksheets[0];
  if (!sheet) throw new WorkbookError('empty');

  const headers: SheetColumn[] = [];
  sheet.getRow(1).eachCell((cell, index) => {
    const label = plainText(cell.value);
    if (label) headers.push({ index, label });
  });
  if (!headers.length) throw new WorkbookError('empty');

  const suggested: ColumnMapping = {};
  for (const [key, label] of purchaseOrderColumns) {
    const matches = headers.filter(header => headerKey(header.label) === headerKey(label));
    if (matches.length === 1) suggested[key] = matches[0].index;
  }
  const positions = mapping ?? suggested;
  const mapped = purchaseOrderColumns.map(([key]) => positions[key]);
  if (mapped.some(index => !headers.some(header => header.index === index)) || new Set(mapped).size !== mapped.length) {
    throw new WorkbookColumnsError(headers, suggested);
  }

  const rows: WorkbookRow[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const values = purchaseOrderColumns.map(([key]) => [key, row.getCell(positions[key]!).value] as const);
    if (values.every(([, value]) => value == null || value === '')) return;
    if (rows.length >= maxOrderRows || index > 10000) throw new WorkbookError('rows');
    const data = Object.fromEntries(values.map(([key, value]) => {
      if (key === 'quantity' || key === 'unitPriceUsd') return [key, numericCell(value)];
      if (key === 'exFactoryDeliveryDate' && value instanceof Date && Number.isFinite(value.getTime())) {
        return [key, value.toISOString().slice(0, 10)];
      }
      return [key, plainText(value)];
    })) as Record<Column, string | number | null>;
    rows.push({ ...data, row: index });
  });

  if (!rows.length) throw new WorkbookError('empty');
  return rows;
}

export async function downloadPurchaseOrderWorkbook() {
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Purchase Orders', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = purchaseOrderColumns.map(([key, header]) => ({
    key, header, width: 22,
    style: { numFmt: key === 'unitPriceUsd' ? '0.0000' : key === 'quantity' ? '0' : '@' }
  }));
  sheet.getRow(1).font = { bold: true };
  const example = workbook.addWorksheet('Example');
  example.addRow(purchaseOrderColumns.map(([, header]) => header)).font = { bold: true };
  example.columns.forEach(column => { column.width = 22; });
  example.addRow(['PO-EXAMPLE-01', 'BUYER-CODE', 'STYLE-01', '2027-01-31', 7.25, 'Black', 'M', 1200]);
  example.addRow(['PO-EXAMPLE-01', 'BUYER-CODE', 'STYLE-01', '2027-01-31', 7.25, 'Black', 'L', 800]);
  example.addRow([]);
  example.addRow(['Fill in Purchase Orders. Replace the example codes with values from your ERP.']);
  const contents = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([new Uint8Array(contents)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'GarmentERP-PO-Import.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
