import { useRef, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../services/api';
import { BuyerPurchaseOrder } from '../../types/merchandising';
import { ColumnMapping, downloadPurchaseOrderWorkbook, purchaseOrderColumns, readPurchaseOrderWorkbook, WorkbookColumnsError, WorkbookError } from './purchaseOrderWorkbook';

type ImportRows = Awaited<ReturnType<typeof readPurchaseOrderWorkbook>>;
type PreviewOrder = Omit<BuyerPurchaseOrder, 'id' | 'createdAt' | 'updatedAt'>;
type ImportError = { row: number; field?: string; message: string };
interface Preview<Order extends PreviewOrder = PreviewOrder> {
  orders: Order[];
  errors: ImportError[];
}

interface ImportPurchaseOrdersProps {
  factoryId: string;
  onClose: () => void;
  onSave: (orders: BuyerPurchaseOrder[]) => void;
}

async function submitWorkbook<Order extends PreviewOrder>(factoryId: string, mode: 'preview' | 'save', rows: ImportRows) {
  const token = api.getToken();
  const response = await fetch('/api/v1/orders/po/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ mode, factoryId, rows })
  });
  const result = await response.json();
  if ((!response.ok && response.status !== 422) || !result.data) {
    throw new Error(result.error?.message || 'Could not validate the workbook.');
  }
  return result.data as Preview<Order>;
}

export function ImportPurchaseOrders({ factoryId, onClose, onSave }: ImportPurchaseOrdersProps) {
  const { language, formatNumber } = useLanguage();
  const label = (en: string, bn: string) => language === 'bn' ? bn : en;
  const [preview, setPreview] = useState<Preview>();
  const [rows, setRows] = useState<ImportRows>();
  const [columns, setColumns] = useState<WorkbookColumnsError>();
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const actionClass = 'work-button';

  const runPreview = async () => {
    const file = input.current?.files?.[0];
    if (!file) return;
    setBusy(true);
    setProblem('');
    setPreview(undefined);
    setRows(undefined);
    try {
      const parsed = await readPurchaseOrderWorkbook(file, columns ? mapping : undefined);
      setPreview(await submitWorkbook(factoryId, 'preview', parsed));
      setRows(parsed);
    } catch (error) {
      if (error instanceof WorkbookColumnsError) {
        setColumns(error);
        setMapping(error.suggested);
        return;
      }
      const messages = {
        size: label('Choose a workbook under 2 MB.', '২ মেগাবাইটের মধ্যে ওয়ার্কবুক নির্বাচন করুন।'),
        format: label('Choose an Excel .xlsx file.', 'Excel .xlsx ফাইল নির্বাচন করুন।'),
        empty: label('The purchase order sheet is empty.', 'ক্রয়াদেশের শিট খালি।'),
        rows: label('Use a maximum of 200 data rows starting below the header.', 'শিরোনামের নিচে সর্বোচ্চ ২০০টি ডাটা সারি দিন।')
      };
      setProblem(error instanceof WorkbookError
        ? messages[error.kind]
        : label('Could not read or validate the workbook. Check the file and connection.', 'ওয়ার্কবুক যাচাই করা যায়নি। ফাইল ও সংযোগ যাচাই করুন।'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!rows || !preview?.orders.length || preview.errors.length) return;
    setBusy(true);
    setProblem('');
    try {
      const result = await submitWorkbook<BuyerPurchaseOrder>(factoryId, 'save', rows);
      if (result.errors.length) setPreview(result);
      else onSave(result.orders);
    } catch {
      setProblem(label('Could not confirm the save. Check the order list before retrying.', 'সংরক্ষণ নিশ্চিত করা যায়নি। আবার চেষ্টা করার আগে অর্ডার তালিকা দেখুন।'));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    try {
      await downloadPurchaseOrderWorkbook();
    } catch {
      setProblem(label('Could not download the template.', 'টেমপ্লেট ডাউনলোড করা যায়নি।'));
    }
  };

  return (
    <section aria-labelledby="po-import-title" className="work-panel space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="po-import-title" className="font-semibold">{label('Import purchase orders from Excel', 'Excel থেকে ক্রয়াদেশ আমদানি')}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {label('Use one row per color and size. Use YYYY-MM-DD for dates. Orders are saved as drafts in the selected factory.',
              'প্রতি রং ও সাইজের জন্য একটি সারি দিন। তারিখ YYYY-MM-DD ফরম্যাটে লিখুন। নির্বাচিত কারখানায় অর্ডার খসড়া হিসেবে সংরক্ষিত হবে।')}
          </p>
        </div>
        <button type="button" disabled={busy} className={actionClass} onClick={onClose}>{label('Close', 'বন্ধ করুন')}</button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium">{label('Excel workbook', 'Excel ওয়ার্কবুক')}
          <input type="file" accept=".xlsx" ref={input} disabled={busy} className="mt-1 block max-w-full text-sm"
            onChange={() => { setPreview(undefined); setRows(undefined); setColumns(undefined); setMapping({}); setProblem(''); }} />
        </label>
        <button type="button" disabled={busy} className={actionClass} onClick={() => void download()}>{label('Download template', 'টেমপ্লেট ডাউনলোড')}</button>
        <button type="button" disabled={busy || (Boolean(columns) && new Set(Object.values(mapping).filter(Boolean)).size !== purchaseOrderColumns.length)}
          className={actionClass} onClick={() => void runPreview()}>{label('Preview workbook', 'ওয়ার্কবুক যাচাই করুন')}</button>
      </div>

      {columns && (
        <fieldset className="rounded-lg border border-slate-200 p-3 text-sm">
          <legend className="px-1 font-medium">{label('Match workbook columns', 'ওয়ার্কবুকের কলাম মিলিয়ে নিন')}</legend>
          <p className="mb-3 text-slate-600">{label('Select a different workbook column for each field, then preview again.',
            'প্রতিটি ফিল্ডের জন্য আলাদা কলাম নির্বাচন করে আবার যাচাই করুন।')}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {purchaseOrderColumns.map(([key, title]) => (
              <label key={key} className="font-medium">{title}
                <select aria-label={title} disabled={busy} value={mapping[key] ?? ''}
                  onChange={event => {
                    setMapping(current => ({ ...current, [key]: Number(event.target.value) || undefined }));
                    setPreview(undefined);
                    setRows(undefined);
                  }}
                  className="work-input mt-1 font-normal">
                  <option value="">{label('Choose column', 'কলাম নির্বাচন করুন')}</option>
                  {columns.headers.map(header => <option key={header.index} value={header.index}>{header.label} ({header.index})</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {busy && <p role="status" className="text-sm text-slate-600">{label('Processing workbook…', 'ওয়ার্কবুক প্রক্রিয়া চলছে…')}</p>}
      {problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
      {preview?.errors.length ? (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-900" role="alert">
          <p className="font-medium">{label('Fix these rows in Excel, then upload the file again.', 'Excel-এ সারিগুলো ঠিক করে আবার ফাইল আপলোড করুন।')}</p>
          <ul className="mt-2 max-h-56 list-disc space-y-1 overflow-auto pl-5">
            {preview.errors.map((error, index) => <li key={index}>
              {label('Row', 'সারি')} {formatNumber(error.row)}{error.field ? ` · ${error.field}` : ''} — {error.message}
            </li>)}
          </ul>
        </div>
      ) : preview?.orders.length ? (
        <>
          <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-slate-700">
                <tr>{[label('PO number', 'পিও নম্বর'), label('Buyer / style', 'বায়ার / স্টাইল'), label('Ex-factory', 'কারখানা ছাড়ার তারিখ'), label('Pieces', 'পিস'), 'USD'].map(column =>
                  <th key={column} scope="col" className="p-2">{column}</th>)}</tr>
              </thead>
              <tbody>{preview.orders.map(order => <tr key={order.poNumber} className="border-t border-slate-100">
                <td className="p-2 font-medium">{order.poNumber}</td>
                <td className="p-2">{order.buyerName} · {order.styleNumber}</td>
                <td className="p-2">{order.exFactoryDeliveryDate}</td>
                <td className="p-2">
                  {formatNumber(order.orderQuantity)}
                  <details className="mt-1 text-xs text-slate-600">
                    <summary className="cursor-pointer">{label('Color and size', 'রং ও সাইজ')}</summary>
                    <ul>{order.colorSizeBreakdown.map(line => (
                      <li key={JSON.stringify([line.color, line.size])}>{line.color} · {line.size} · {formatNumber(line.quantity)}</li>
                    ))}</ul>
                  </details>
                </td>
                <td className="p-2">{formatNumber(order.totalOrderValueUsd.toFixed(2))}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <button type="button" disabled={busy} onClick={() => void save()} className="min-h-10 rounded-md bg-emerald-800 px-4 text-sm font-medium text-white disabled:opacity-50">
            {label('Save draft orders', 'খসড়া অর্ডার সংরক্ষণ করুন')} ({formatNumber(preview.orders.length)})
          </button>
        </>
      ) : null}
    </section>
  );
}
