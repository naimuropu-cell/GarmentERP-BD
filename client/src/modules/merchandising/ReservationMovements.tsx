import { FormEvent, useRef } from 'react';
import { WorkButton } from '../../components/common/Workspace';
import { getOrderFormatters } from './orderPresentation';

interface MovementEntry {
  id: string;
  transactionNumber: string;
  quantity: number;
  performedBy: string;
  timestamp: string;
}

interface ProductionIssue extends MovementEntry {
  lineName: string;
  returnedQty: number;
  returnableQty: number;
  returns: MovementEntry[];
}

export interface Reservation {
  id: string;
  warehouseName: string;
  lotNumber: string;
  binCode: string;
  shadeBand?: string;
  quantity: number;
  reservedAt: string;
  reservedBy: string;
  releasedAt?: string;
  releasedBy?: string;
  releasedQty?: number;
  remainingReservedQty?: number;
  issues?: ProductionIssue[];
}

export type IssueLine = { id: string; name: string; department: string };
type Label = (en: string, bn: string) => string;
type Save = (path: string, method: 'PUT', body?: object) => Promise<boolean>;

interface ReservationMovementsProps {
  reservation: Reservation;
  language: 'en' | 'bn';
  unit: string;
  lines: IssueLine[];
  canIssue: boolean;
  canReturn: boolean;
  canRelease: boolean;
  disabled: boolean;
  save: Save;
}

export function ReservationMovements({ reservation, language, unit, lines, canIssue, canReturn, canRelease, disabled, save }:
  ReservationMovementsProps) {
  const label: Label = (en, bn) => language === 'bn' ? bn : en;
  const display = getOrderFormatters(language);
  const amount = (value: number) => `${display.number(value)} ${unit}`;
  const base = `/material-reservations/${reservation.id}`;
  const held = reservation.remainingReservedQty ?? (reservation.releasedAt ? 0 : reservation.quantity);
  const location = [reservation.lotNumber, reservation.binCode, reservation.shadeBand, reservation.warehouseName]
    .filter(Boolean).join(' · ');

  return <li className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="break-words font-semibold">{location}</p>
        <p className="mt-1 text-xs text-slate-600">
          {held > 0
            ? <>{label('Still reserved', 'অবশিষ্ট বরাদ্দ')} · {amount(held)} · {reservation.reservedBy} · {display.date(reservation.reservedAt)}</>
            : <>{label('Original reservation', 'মূল বরাদ্দ')} · {amount(reservation.quantity)}</>}
        </p>
        {reservation.releasedAt && <p className="mt-1 text-xs text-slate-600">
          {label('Released', 'বরাদ্দ ছাড় করা হয়েছে')} · {amount(reservation.releasedQty ?? reservation.quantity)}
          {' · '}{reservation.releasedBy} · {display.date(reservation.releasedAt)}
        </p>}
      </div>
      {canRelease && held > 0 && <WorkButton disabled={disabled} onClick={() => void save(base + '/release', 'PUT')}>
        {label('Release stock', 'বরাদ্দ ছাড়ুন')}
      </WorkButton>}
    </div>
    {canIssue && held > 0 && (lines.length > 0
      ? <MovementForm path={base + '/issues'} lines={lines} limit={held} amount={amount}
          label={label} disabled={disabled} save={save} />
      : <p className="text-xs text-slate-600">{label('Set up an active cutting or sewing line in this factory to issue stock.',
        'মজুত ইস্যু করতে এই কারখানায় একটি সক্রিয় কাটিং বা সেলাই লাইন সেট করুন।')}</p>)}
    {Boolean(reservation.issues?.length) && <ul className="space-y-2 border-t border-slate-200 pt-3">
      {reservation.issues?.map(issue => <li key={issue.id} className="space-y-2 rounded-lg bg-slate-50 p-3">
        <div>
          <p className="font-semibold">{label('Issued', 'ইস্যু হয়েছে')} · {amount(issue.quantity)} · {issue.lineName}</p>
          <p className="mt-1 break-words text-xs text-slate-600">
            {issue.performedBy} · {display.date(issue.timestamp)} · {issue.transactionNumber}
          </p>
        </div>
        {issue.returns.length > 0 && <details>
          <summary className="cursor-pointer text-xs font-semibold">
            {label('Returned', 'ফেরত এসেছে')} · {amount(issue.returnedQty)}
          </summary>
          <ul className="mt-1 space-y-1 break-words text-xs text-slate-600">
            {issue.returns.map(entry => <li key={entry.id}>
              {amount(entry.quantity)} · {entry.performedBy} · {display.date(entry.timestamp)} · {entry.transactionNumber}
            </li>)}
          </ul>
        </details>}
        {canReturn && issue.returnableQty > 0 && <MovementForm path={`${base}/issues/${issue.id}/returns`}
          limit={issue.returnableQty} amount={amount} label={label} disabled={disabled} save={save} />}
      </li>)}
    </ul>}
  </li>;
}

function MovementForm({ path, lines, limit, amount, label, disabled, save }:
  { path: string; lines?: IssueLine[]; limit: number; amount: (value: number) => string;
    label: Label; disabled: boolean; save: Save }) {
  const details = useRef<HTMLDetailsElement>(null);
  const request = useRef<{ id: string; lineId: string; quantity: number }>();
  const action = lines ? label('Issue to production', 'উৎপাদনে ইস্যু করুন') : label('Return unused stock', 'অব্যবহৃত মজুত ফেরত নিন');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const quantity = Number(data.get('quantity'));
    const lineId = String(data.get('lineId') ?? '');
    if (!request.current || request.current.lineId !== lineId || request.current.quantity !== quantity) {
      request.current = { id: crypto.randomUUID(), lineId, quantity };
    }
    const saved = await save(`${path}/${request.current.id}`, 'PUT', lines ? { lineId, quantity } : { quantity });
    if (saved) {
      request.current = undefined;
      form.reset();
      if (details.current) details.current.open = false;
    }
  }

  return <details ref={details} className="rounded-lg border border-slate-200 bg-white p-2">
    <summary className="cursor-pointer font-semibold">{action}</summary>
    <form onSubmit={submit} className="mt-2 space-y-2">
      <fieldset disabled={disabled} className="flex flex-wrap items-end gap-2">
        {lines && <label className="min-w-0 flex-1 basis-44 text-xs font-semibold">
          {label('Cutting or sewing line', 'কাটিং বা সেলাই লাইন')}
          <select name="lineId" className="work-input mt-1 font-normal" required>
            <option value="">{label('Choose a line', 'লাইন বেছে নিন')}</option>
            {lines.map(line => <option key={line.id} value={line.id}>{line.name}</option>)}
          </select>
        </label>}
        <label className="w-32 text-xs font-semibold">
          {lines ? label('Issue quantity', 'ইস্যুর পরিমাণ') : label('Return quantity', 'ফেরতের পরিমাণ')}
          <input name="quantity" className="work-input mt-1 font-normal" type="number" required min=".001" step=".001" max={limit} />
        </label>
        <WorkButton type="submit" variant="primary">
          {lines ? label('Confirm issue', 'ইস্যু নিশ্চিত করুন') : label('Confirm return', 'ফেরত নিশ্চিত করুন')}
        </WorkButton>
      </fieldset>
      <p className="text-xs text-slate-600">
        {label('Maximum', 'সর্বোচ্চ পরিমাণ')} · {amount(limit)}
        {!lines && <>{' · '}{label('Reusable stock goes back to the original lot and bin as free stock.',
          'ব্যবহারযোগ্য উপকরণ মূল লট ও বিনে বরাদ্দযোগ্য মজুত হিসেবে ফেরত যাবে।')}</>}
      </p>
    </form>
  </details>;
}
