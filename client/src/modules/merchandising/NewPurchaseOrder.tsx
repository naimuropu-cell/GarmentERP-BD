import { FormEvent, useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../services/api';
import { Buyer, BuyerPurchaseOrder, GarmentStyle } from '../../types/merchandising';

interface NewPurchaseOrderProps {
  factoryId: string;
  onSave: (order: BuyerPurchaseOrder) => void;
  onCancel: () => void;
}

const control = 'mt-1 work-input font-normal';
const emptyRow = () => ({ color: '', size: '', quantity: 1 });

export function NewPurchaseOrder({ factoryId, onSave, onCancel }: NewPurchaseOrderProps) {
  const { language } = useLanguage();
  const label = (en: string, bn: string) => language === 'bn' ? bn : en;
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [styles, setStyles] = useState<GarmentStyle[]>([]);
  const [buyerId, setBuyerId] = useState('');
  const [styleId, setStyleId] = useState('');
  const [lines, setLines] = useState([emptyRow()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const token = api.getToken();
    void Promise.all(['buyers', 'styles'].map(async resource => {
      const response = await fetch(`/api/v1/${resource}`, {
        signal: controller.signal, headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error('Could not load master data');
      return result.data;
    })).then(([buyerRecords, styleRecords]) => {
      setBuyers(buyerRecords);
      setStyles(styleRecords);
    }).catch(() => {
      if (!controller.signal.aborted) setError(language === 'bn' ? 'বায়ার বা স্টাইল লোড করা যায়নি।' : 'Could not load buyers or styles.');
    });
    return () => controller.abort();
  }, [language]);

  const selectedStyle = styles.find(style => style.id === styleId);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const fields = new FormData(event.currentTarget);
    try {
      const token = api.getToken();
      const response = await fetch('/api/v1/orders/po', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          factoryId, buyerId, styleId, poNumber: String(fields.get('poNumber')).trim(),
          exFactoryDeliveryDate: fields.get('exFactoryDeliveryDate'), unitPriceUsd: Number(fields.get('unitPriceUsd')),
          colorSizeBreakdown: lines
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? 'Could not create the order.');
      onSave(result.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : label('Could not create the order.', 'অর্ডার তৈরি করা যায়নি।'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="work-panel p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{label('New buyer order', 'নতুন বায়ার অর্ডার')}</h2>
        <button type="button" onClick={onCancel} className="rounded-md border border-slate-300 px-3 py-2 text-sm">{label('Close', 'বন্ধ করুন')}</button>
      </div>
      <form onSubmit={submit} className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="font-medium">{label('PO number', 'পিও নম্বর')}<input name="poNumber" minLength={2} required className={control} /></label>
          <label className="font-medium">{label('Buyer', 'বায়ার')}
            <select name="buyerId" aria-label={label('Buyer', 'বায়ার')} required value={buyerId} onChange={event => { setBuyerId(event.target.value); setStyleId(''); setLines([emptyRow()]); }} className={control}>
              <option value="">{label('Select buyer', 'বায়ার নির্বাচন করুন')}</option>
              {buyers.map(buyer => <option key={buyer.id} value={buyer.id}>{buyer.name}</option>)}
            </select>
          </label>
          <label className="font-medium">{label('Style', 'স্টাইল')}
            <select name="styleId" aria-label={label('Style', 'স্টাইল')} required value={styleId} onChange={event => { setStyleId(event.target.value); setLines([emptyRow()]); }} className={control}>
              <option value="">{label('Select style', 'স্টাইল নির্বাচন করুন')}</option>
              {styles.filter(style => style.buyerId === buyerId).map(style => <option key={style.id} value={style.id}>{style.styleNumber} · {style.styleName}</option>)}
            </select>
          </label>
          <label className="font-medium">{label('Ex-factory date', 'কারখানা থেকে ছাড়ার তারিখ')}<input name="exFactoryDeliveryDate" type="date" required className={control} /></label>
          <label className="font-medium">{label('Unit price (USD)', 'প্রতি পিসের মূল্য (মার্কিন ডলার)')}<input name="unitPriceUsd" type="number" min="0.0001" step="0.0001" required className={control} /></label>
        </div>
        <fieldset className="space-y-2">
          <legend className="font-semibold">{label('Color and size breakdown', 'রং ও সাইজ অনুযায়ী পরিমাণ')}</legend>
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4">
              {(['color', 'size'] as const).map(key => (
                <label key={key} className="font-medium">{key === 'color' ? label('Color', 'রং') : label('Size', 'সাইজ')}
                  <select aria-label={key === 'color' ? label('Color', 'রং') : label('Size', 'সাইজ')} required value={line[key]} className={control}
                    onChange={event => setLines(current => current.map((row, position) => position === index ? { ...row, [key]: event.target.value } : row))}>
                    <option value="">—</option>
                    {(key === 'color' ? selectedStyle?.availableColors : selectedStyle?.availableSizes)?.map(value => <option key={value}>{value}</option>)}
                  </select>
                </label>
              ))}
              <label className="font-medium">{label('Pieces', 'পিস')}
                <input type="number" min={1} step={1} required value={line.quantity} className={control}
                  onChange={event => setLines(current => current.map((row, position) => position === index ? { ...row, quantity: Number(event.target.value) } : row))} />
              </label>
              {lines.length > 1 && <button type="button" className="min-h-10 rounded border border-slate-300"
                onClick={() => setLines(current => current.filter((_, position) => position !== index))}>{label('Remove', 'সরান')}</button>}
            </div>
          ))}
          <button type="button" className="rounded border border-slate-300 px-3 py-2"
            onClick={() => setLines(current => [...current, emptyRow()])}>{label('Add color / size', 'রং / সাইজ যোগ করুন')}</button>
        </fieldset>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button disabled={saving || !factoryId || !selectedStyle} className="min-h-10 rounded-md bg-emerald-800 px-4 text-white disabled:opacity-50">
          {saving ? label('Saving…', 'সংরক্ষণ হচ্ছে…') : label('Create order', 'অর্ডার তৈরি করুন')}
        </button>
      </form>
    </section>
  );
}
