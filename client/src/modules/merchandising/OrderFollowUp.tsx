import { FormEvent, useState } from 'react';
import { StatusBadge, WorkButton } from '../../components/common/Workspace';
import { getOrderFormatters } from './orderPresentation';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../services/api';
import { BuyerPurchaseOrder, OrderAction } from '../../types/merchandising';

interface OrderFollowUpProps {
  order: BuyerPurchaseOrder;
  editable: boolean;
  onChange: (order: BuyerPurchaseOrder) => void;
}

const emptyDraft = { title: '', owner: '', dueDate: '' };
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' });

export function OrderFollowUp({ order, editable, onChange }: OrderFollowUpProps) {
  const { language } = useLanguage();
  const isBangla = language === 'bn';
  const { date } = getOrderFormatters(language);
  const label = (en: string, bn: string) => isBangla ? bn : en;
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const today = dateFormat.format(new Date());
  const actions = [...(order.actions ?? [])].sort((first, second) =>
    Number(Boolean(first.completedAt)) - Number(Boolean(second.completedAt)) || first.dueDate.localeCompare(second.dueDate));

  const saveAction = async (action: typeof draft | OrderAction, completed: boolean) => {
    setSaving(true);
    setError(false);
    try {
      const token = api.getToken();
      const response = await fetch(`/api/v1/orders/po/${encodeURIComponent(order.id)}/actions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...action, completed })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error('Save failed');
      onChange(result.data);
      if (!('id' in action)) setDraft(emptyDraft);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void saveAction(draft, false);
  };

  return (
    <section aria-labelledby="order-follow-up-heading" className="work-panel space-y-4 p-4 sm:p-5">
      <h3 id="order-follow-up-heading" className="text-base font-extrabold">{label('Order Follow-up', 'অর্ডার ফলো-আপ')}</h3>

      {actions.length ? (
        <ul className="divide-y divide-slate-100">
          {actions.map(action => {
            const overdue = !action.completedAt && action.dueDate < today;
            return (
              <li key={action.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="font-medium">{action.title}</p>
                  <p className="text-slate-600">{action.owner} · <time dateTime={action.dueDate}>{date(action.dueDate)}</time></p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge tone={action.completedAt ? 'success' : overdue ? 'warning' : 'neutral'}>
                    {action.completedAt ? label('Complete', 'সম্পন্ন') : overdue ? label('Overdue', 'সময়সীমা পেরিয়েছে') : label('Open', 'বাকি')}
                  </StatusBadge>
                  {editable && <WorkButton disabled={saving} onClick={() => void saveAction(action, !action.completedAt)}>
                    {action.completedAt ? label('Reopen', 'আবার খুলুন') : label('Complete', 'সম্পন্ন করুন')}
                  </WorkButton>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-slate-600">{label('No follow-up actions yet.', 'এখনো কোনো ফলো-আপ কাজ যোগ করা হয়নি।')}</p>}

      {editable && <form onSubmit={submit} className="grid gap-2 sm:grid-cols-2 sm:items-end">
        <label className="text-sm font-medium">{label('Action', 'কাজ')}
          <input className="work-input mt-1" required maxLength={100}
            value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />
        </label>
        <label className="text-sm font-medium">{label('Owner', 'দায়িত্বপ্রাপ্ত ব্যক্তি')}
          <input className="work-input mt-1" required maxLength={100}
            value={draft.owner} onChange={event => setDraft({ ...draft, owner: event.target.value })} />
        </label>
        <label className="text-sm font-medium">{label('Due date', 'শেষ তারিখ')}
          <input type="date" className="work-input mt-1" required
            value={draft.dueDate} onChange={event => setDraft({ ...draft, dueDate: event.target.value })} />
        </label>
        <WorkButton type="submit" variant="primary" disabled={saving}>
          {label('Add action', 'কাজ যোগ করুন')}
        </WorkButton>
      </form>}
      {error && <p role="alert" className="text-sm text-red-700">{label('Could not save this action. Check the details and try again.', 'কাজটি সংরক্ষণ করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।')}</p>}
    </section>
  );
}
