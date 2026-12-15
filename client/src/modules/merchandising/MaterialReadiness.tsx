import { FormEvent, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { StatusBadge, WorkButton, WorkState } from '../../components/common/Workspace';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { getOrderFormatters } from './orderPresentation';
import { IssueLine, Reservation, ReservationMovements } from './ReservationMovements';

interface MaterialLot {
  id: string;
  warehouseName: string;
  lotNumber: string;
  binCode: string;
  shadeBand?: string;
  availableQty: number;
}

interface Material {
  id: string;
  sku?: string;
  itemName: string;
  specification: string;
  unit: string;
  requiredQty: number;
  reservedQty: number;
  issuedQty?: number;
  returnedQty?: number;
  availableQty: number;
  remainingQty: number;
  qcHoldQty: number;
  shortageQty: number | null;
  supplierDue: { spoNumber: string; supplierName: string; expectedDeliveryDate: string; quantity: number }[];
  lots: MaterialLot[];
  reservations: Reservation[];
}

interface Readiness { closed: boolean; issueOpen?: boolean; issueLines?: IssueLine[]; materials: Material[] }
type Save = (path: string, method: 'POST' | 'PUT', body?: object) => Promise<boolean>;
type Label = (english: string, bangla: string) => string;
const field = 'work-input mt-1 font-normal';

export function MaterialReadiness({ orderId, canManageOrders, canReserveMaterials, canMoveMaterials, onMaterialsChange }:
  { orderId: string; canManageOrders: boolean; canReserveMaterials: boolean; canMoveMaterials: boolean;
    onMaterialsChange: (orderId: string) => void }) {
  const { language } = useLanguage();
  const label: Label = (en, bn) => language === 'bn' ? bn : en;
  const toast = useToast();
  const [readiness, setReadiness] = useState<Readiness>();
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const readVersion = useRef(0);
  const base = `/orders/po/${encodeURIComponent(orderId)}`;

  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      if (saving.current) return;
      const version = ++readVersion.current;
      const response = await api.request<Readiness>(`${base}/material-readiness`, { signal: controller.signal });
      if (controller.signal.aborted || readVersion.current !== version) return;
      if (response.success && response.data) setReadiness(response.data);
      setStale(!response.success);
      setLoading(false);
    };
    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 20_000);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [base, revision]);

  const save: Save = async (path, method, body) => {
    if (saving.current) return false;
    saving.current = true;
    readVersion.current += 1;
    setBusy(true);
    try {
      const response = await api.request<Readiness>(base + path, { method, body: body && JSON.stringify(body) });
      if (response.success && response.data) {
        setReadiness(response.data);
        setStale(false);
        toast.success(label('Material readiness updated.', 'উপকরণের তথ্য হালনাগাদ হয়েছে।'));
        return true;
      }
      const failure = response.error?.code === 'STOCK_CHANGED'
        ? label('Stock has changed. Check the refreshed lot balance and try again.', 'মজুতের পরিমাণ বদলেছে। হালনাগাদ পরিমাণ দেখে আবার চেষ্টা করুন।')
        : label('Could not save the change. Check the details and try again.', 'পরিবর্তন সেভ করা যায়নি। তথ্য দেখে আবার চেষ্টা করুন।');
      toast.error(language === 'en' && response.error?.code !== 'STOCK_CHANGED' ? response.error?.message || failure : failure);
      setRevision(current => current + 1);
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const refresh = () => setRevision(current => current + 1);
  return <section className="work-panel overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <h3 className="text-base font-extrabold">{label('Material readiness', 'উপকরণের প্রস্তুতি')}</h3>
        <p className="mt-1 text-sm text-slate-600">{label('Factory stock, quality holds and supplier deliveries for this order.', 'এই অর্ডারের কারখানার মজুত, মান পরীক্ষায় থাকা উপকরণ ও সরবরাহের তথ্য।')}</p>
      </div>
      <WorkButton onClick={refresh} disabled={busy}><RefreshCw />{label('Refresh stock', 'মজুত হালনাগাদ')}</WorkButton>
    </div>
    {loading && <WorkState loading title={label('Checking material balances', 'উপকরণের পরিমাণ দেখা হচ্ছে')} />}
    {stale && <p role="alert" className="mx-4 mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {label('Stock could not be refreshed. Try refreshing again.', 'মজুত হালনাগাদ হয়নি। আবার চেষ্টা করুন।')}
    </p>}
    {readiness && <>
      {canManageOrders && !readiness.closed && <NewMaterialForm label={label} disabled={busy || stale}
        onSave={async body => {
          const saved = await save('/materials', 'POST', body);
          if (saved) onMaterialsChange(orderId);
          return saved;
        }} />}
      {!readiness.materials.length && <WorkState title={label('No material requirements yet', 'উপকরণের চাহিদা যোগ করা হয়নি')} />}
      <div className="divide-y divide-slate-200">
        {readiness.materials.map(material => <MaterialCard key={material.id} material={material} label={label}
          language={language} canLink={canManageOrders && !readiness.closed} canReserve={canReserveMaterials && !readiness.closed}
          issueLines={readiness.issueLines ?? []} canIssue={canMoveMaterials && Boolean(readiness.issueOpen)}
          canReturn={canMoveMaterials} canRelease={canReserveMaterials} disabled={busy || stale} save={save} />)}
      </div>
    </>}
  </section>;
}

function NewMaterialForm({ label, disabled, onSave }:
  { label: Label; disabled: boolean; onSave: (body: object) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const saved = await onSave({ ...Object.fromEntries(data), totalRequiredQty: Number(data.get('totalRequiredQty')) });
    if (saved) setOpen(false);
  }

  return <div className="border-t border-slate-200 p-4">
    <WorkButton onClick={() => setOpen(!open)} aria-expanded={open}><Plus />{label('Add material', 'উপকরণ যোগ করুন')}</WorkButton>
    {open && <form onSubmit={submit} className="mt-3">
      <fieldset disabled={disabled} className="grid gap-3 text-sm font-semibold sm:grid-cols-2">
        <label>{label('Inventory SKU', 'ইনভেন্টরি SKU')}<input name="sku" required maxLength={100} className={field} /></label>
        <label>{label('Material name', 'উপকরণের নাম')}<input name="itemName" required maxLength={150} className={field} /></label>
        <label>{label('Material type', 'উপকরণের ধরন')}<select name="itemType" className={field}>
          <option value="FABRIC">{label('Fabric', 'কাপড়')}</option>
          <option value="TRIM">{label('Trim', 'ট্রিম')}</option>
          <option value="ACCESSORY">{label('Accessory', 'অ্যাকসেসরিজ')}</option>
          <option value="PACKAGING">{label('Packaging', 'প্যাকেজিং')}</option>
        </select></label>
        <label>{label('Stock unit', 'মজুতের একক')}<input name="unit" required maxLength={20} placeholder="KG / PCS / M" className={field} /></label>
        <label>{label('Required quantity incl. wastage', 'অপচয়সহ প্রয়োজনীয় পরিমাণ')}
          <input type="number" name="totalRequiredQty" required min=".001" max="1000000000" step=".001" className={field} />
        </label>
        <label>{label('Specification', 'স্পেসিফিকেশন')}<input name="specification" maxLength={250} className={field} /></label>
        <div><WorkButton variant="primary" type="submit">{label('Save material', 'উপকরণ সেভ করুন')}</WorkButton></div>
      </fieldset>
    </form>}
  </div>;
}

function MaterialCard({ material, label, language, canLink, canReserve, canIssue, canReturn, canRelease, issueLines, disabled, save }:
  { material: Material; label: Label; language: 'en' | 'bn'; canLink: boolean; canReserve: boolean;
    canIssue: boolean; canReturn: boolean; canRelease: boolean; issueLines: IssueLine[]; disabled: boolean; save: Save }) {
  const display = getOrderFormatters(language);
  const amount = (value: number) => `${display.number(value)} ${material.unit}`;
  const active = material.reservations.filter(item => !item.releasedAt || item.issues?.length);
  const released = material.reservations.filter(item => item.releasedAt && !item.issues?.length);
  const location = (lot: Pick<MaterialLot, 'warehouseName' | 'lotNumber' | 'binCode' | 'shadeBand'>) =>
    [lot.lotNumber, lot.binCode, lot.shadeBand, lot.warehouseName].filter(Boolean).join(' · ');
  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save(`/materials/${encodeURIComponent(material.id)}/sku`, 'PUT', { sku: form.get('sku') });
  }

  const figures = [
    [label('Required', 'প্রয়োজন'), material.requiredQty],
    [label('Reserved for this PO', 'এই অর্ডারে বরাদ্দ'), material.reservedQty],
    [label('Net issued to production', 'উৎপাদনে নিট ইস্যু'), material.issuedQty ?? 0],
    [label('Returned from production', 'উৎপাদন থেকে ফেরত'), material.returnedQty ?? 0],
    [label('Free stock', 'বরাদ্দযোগ্য মজুত'), material.availableQty],
    [label('QC hold', 'মান পরীক্ষায়'), material.qcHoldQty]
  ] as const;

  return <article className="space-y-3 p-4">
    <header className="flex flex-wrap justify-between gap-2">
      <div className="min-w-0 break-words">
        <h4 className="font-extrabold">{material.itemName}</h4>
        <p className="text-xs text-slate-600">{[material.sku, material.specification].filter(Boolean).join(' · ')}</p>
      </div>
      <div>{material.shortageQty === null
        ? <StatusBadge tone="neutral">{label('SKU link needed', 'SKU যুক্ত করুন')}</StatusBadge>
        : <StatusBadge tone={material.shortageQty > 0 ? 'warning' : 'success'}>
          {label('Shortage', 'ঘাটতি')} · {amount(material.shortageQty)}
        </StatusBadge>}</div>
    </header>
    <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
      {figures.map(([title, value]) => <div key={title}>
        <dt className="text-xs font-semibold text-slate-600">{title}</dt>
        <dd className="mt-1 text-sm font-bold">{!material.sku && title !== figures[0][0] ? '—' : amount(value)}</dd>
      </div>)}
    </dl>
    {!material.sku && canLink && <form onSubmit={link} className="flex flex-wrap items-end gap-2">
      <label className="text-xs font-semibold">{label('Inventory SKU', 'ইনভেন্টরি SKU')}
        <input name="sku" className={field} required disabled={disabled} maxLength={100} />
      </label>
      <WorkButton type="submit" disabled={disabled}>{label('Link SKU', 'SKU যুক্ত করুন')}</WorkButton>
    </form>}
    {material.sku && <div className="text-sm">
      <p className="font-semibold">{label('Supplier deliveries due', 'সরবরাহকারীর বাকি ডেলিভারি')}</p>
      {material.supplierDue.length ? <ul className="mt-1 space-y-1 text-slate-700">
        {material.supplierDue.map(delivery => <li key={delivery.spoNumber}>
          {delivery.spoNumber} · {delivery.supplierName} · {display.date(delivery.expectedDeliveryDate)} · {amount(delivery.quantity)}
        </li>)}
      </ul> : <p className="mt-1 text-slate-600">{label('No outstanding supplier deliveries linked to this material.', 'এই উপকরণের সাথে বাকি কোনো সরবরাহ ডেলিভারি যুক্ত নেই।')}</p>}
    </div>}
    {canReserve && material.remainingQty >= 0.001 && material.lots.some(lot => lot.availableQty >= 0.001) &&
      <ReserveLotForm material={material} label={label} disabled={disabled} amount={amount} location={location} save={save} />}
    {active.length > 0 && <div>
      <p className="text-sm font-semibold">{label('Reservations and production movements', 'বরাদ্দ, ইস্যু ও ফেরত')}</p>
      <ul className="mt-1 space-y-2">
        {active.map(item => <ReservationMovements key={item.id} reservation={item} unit={material.unit}
          language={language} lines={issueLines} canIssue={canIssue} canReturn={canReturn} canRelease={canRelease}
          disabled={disabled} save={save} />)}
      </ul>
    </div>}
    {released.length > 0 && <details className="text-sm">
      <summary className="cursor-pointer font-semibold">{label('Released reservations', 'ছাড় করা বরাদ্দ')}</summary>
      <ul className="mt-2 space-y-1 text-slate-700">
        {released.map(item => <li key={item.id}>
          {amount(item.releasedQty ?? item.quantity)} · {location(item)} · {item.releasedBy} · {display.date(item.releasedAt ?? '')}
        </li>)}
      </ul>
    </details>}
  </article>;
}

function ReserveLotForm({ material, label, disabled, amount, location, save }:
  { material: Material; label: Label; disabled: boolean; amount: (value: number) => string;
    location: (lot: MaterialLot) => string; save: Save }) {
  const [stockId, setStockId] = useState('');
  const request = useRef<{ id: string; stockId: string; quantity: number }>();
  const lots = material.lots.filter(lot => lot.availableQty >= 0.001);
  const lot = lots.find(item => item.id === stockId);
  const limit = lot ? Math.floor(Number((Math.min(lot.availableQty, material.remainingQty) * 1000).toPrecision(15))) / 1000 : 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const quantity = Number(new FormData(form).get('quantity'));
    if (!lot || quantity > limit) return;
    if (!request.current || request.current.stockId !== lot.id || request.current.quantity !== quantity) {
      request.current = { id: crypto.randomUUID(), stockId: lot.id, quantity };
    }
    if (await save(`/material-reservations/${request.current.id}`, 'PUT', { materialId: material.id, stockId: lot.id, quantity })) {
      request.current = undefined;
      form.reset();
      setStockId('');
    }
  }

  return <details className="rounded-lg border border-slate-200 p-3 text-sm">
    <summary className="cursor-pointer font-semibold">{label('Reserve a lot', 'লট বরাদ্দ করুন')}</summary>
    <form onSubmit={submit} className="mt-3">
      <fieldset disabled={disabled} className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-56 text-xs font-semibold">{label('Lot, bin and shade', 'লট, বিন ও শেড')}
          <select required className={field} value={lot?.id ?? ''} onChange={event => setStockId(event.target.value)}>
            <option value="">{label('Choose a lot and bin', 'লট ও বিন বেছে নিন')}</option>
            {lots.map(item => <option value={item.id} key={item.id}>{location(item)} · {amount(item.availableQty)}</option>)}
          </select>
        </label>
        <label className="w-32 text-xs font-semibold">{label('Reserve quantity', 'বরাদ্দের পরিমাণ')}
          <input name="quantity" className={field} type="number" required min=".001" max={limit} step=".001" disabled={!lot} />
        </label>
        <WorkButton variant="primary" type="submit" disabled={!lot}>{label('Reserve stock', 'মজুত বরাদ্দ করুন')}</WorkButton>
      </fieldset>
      {lot && <p className="mt-2 text-xs text-slate-600">{label('Maximum for this lot and order', 'এই লট ও অর্ডারে সর্বোচ্চ বরাদ্দ')} · {amount(limit)}</p>}
    </form>
  </details>;
}
