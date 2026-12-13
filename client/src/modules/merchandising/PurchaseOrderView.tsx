import { useEffect, useState } from 'react';
import { ArrowDownToLine, ChevronRight, FileSpreadsheet, Layers3, Package, Plus, Search } from 'lucide-react';
import { Metric, PageHeading, StatusBadge, WorkButton, WorkState } from '../../components/common/Workspace';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { BuyerPurchaseOrder, POStatus } from '../../types/merchandising';
import { exportToCsv } from '../../utils/exportCsv';
import { ImportPurchaseOrders } from './ImportPurchaseOrders';
import { NewPurchaseOrder } from './NewPurchaseOrder';
import { OrderFollowUp } from './OrderFollowUp';
import { getOrderFormatters, isOpenOrder, orderStatuses } from './orderPresentation';

interface PurchaseOrderViewProps {
  canManageOrders: boolean;
  factoryId: string;
  factoryName?: string;
}

export function PurchaseOrderView({ canManageOrders, factoryId, factoryName }: PurchaseOrderViewProps) {
  const { language } = useLanguage();
  const toast = useToast();
  const label = (en: string, bn: string) => language === 'bn' ? bn : en;
  const display = getOrderFormatters(language);
  const [orderForm, setOrderForm] = useState<'new' | 'import'>();
  const [section, setSection] = useState<'followUp' | 'quantities' | 'materials'>('followUp');
  const [orders, setOrders] = useState<BuyerPurchaseOrder[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [result, setResult] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<POStatus | 'all'>('all');
  const [savingStatus, setSavingStatus] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setResult('loading');
    void api.request<BuyerPurchaseOrder[]>('/orders/po', { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      if (response.success && response.data) {
        setOrders(response.data.filter(order => order.factoryId === factoryId));
        setResult('ready');
      } else {
        setResult('error');
      }
    });
    return () => controller.abort();
  }, [factoryId, retry]);

  const updateOrder = (updated: BuyerPurchaseOrder) => setOrders(current => current.map(order => order.id === updated.id ? updated : order));

  const handleStatus = async (order: BuyerPurchaseOrder, status: POStatus) => {
    setSavingStatus(true);
    try {
      const response = await api.request<BuyerPurchaseOrder>(`/orders/po/${encodeURIComponent(order.id)}/status`, {
        method: 'PUT', body: JSON.stringify({ status })
      });
      if (response.success && response.data) {
        updateOrder(response.data);
        toast.success(label('Order status updated.', 'অর্ডারের অবস্থা আপডেট হয়েছে।'));
      } else {
        toast.error(response.error?.message || label('Could not update order status.', 'অর্ডারের অবস্থা আপডেট করা যায়নি।'));
      }
    } finally {
      setSavingStatus(false);
    }
  };

  const onCreated = (created: BuyerPurchaseOrder[]) => {
    setOrders(current => [...created, ...current.filter(order => !created.some(item => item.id === order.id))]);
    setSelectedId(created[0].id);
    setSearch('');
    setStatusFilter('all');
    setSection('followUp');
    setOrderForm(undefined);
    setResult('ready');
  };

  const query = search.trim().toLowerCase();
  const filtered = orders.filter(order => (statusFilter === 'all' || order.status === statusFilter) &&
    [order.poNumber, order.buyerName, order.styleNumber, order.styleName].some(value => value.toLowerCase().includes(query)));
  const selected = filtered.find(order => order.id === selectedId) ?? filtered[0];
  const open = orders.filter(isOpenOrder);
  const shortages = open.filter(order => order.bom.some(item => item.shortageQty > 0)).length;

  const exportVisible = () => {
    const headers = ['PO Number', 'Buyer', 'Style', 'Total Qty', 'Unit Price USD', 'Total Revenue USD', 'Ex-factory Date', 'Status'];
    exportToCsv('Buyer_Purchase_Orders', headers, filtered.map(order => [
      order.poNumber, order.buyerName, order.styleNumber, order.orderQuantity, order.unitPriceUsd,
      order.totalOrderValueUsd, order.exFactoryDeliveryDate, order.status
    ]));
  };

  const sections = [
    ['followUp', label('Follow-up', 'ফলো-আপ')],
    ['quantities', label('Color & size', 'রং ও সাইজ')],
    ['materials', label('Materials', 'উপকরণ')]
  ] as const;

  return (
    <div className="workspace-page">
      <PageHeading title={label('Buyer orders', 'বায়ার অর্ডার')} description={factoryName}
        actions={<>
          <WorkButton disabled={!filtered.length || result !== 'ready'} onClick={exportVisible}><ArrowDownToLine />{label('Export CSV', 'CSV রপ্তানি')}</WorkButton>
          {canManageOrders && factoryId && <>
            <WorkButton aria-expanded={orderForm === 'import'} onClick={() => setOrderForm(current => current === 'import' ? undefined : 'import')}>
              <FileSpreadsheet />{label('Import Excel', 'Excel আমদানি')}
            </WorkButton>
            <WorkButton variant="primary" aria-expanded={orderForm === 'new'} onClick={() => setOrderForm(current => current === 'new' ? undefined : 'new')}>
              <Plus />{label('New order', 'নতুন অর্ডার')}
            </WorkButton>
          </>}
        </>} />

      {orderForm === 'new' && <NewPurchaseOrder factoryId={factoryId} onSave={order => onCreated([order])} onCancel={() => setOrderForm(undefined)} />}
      {orderForm === 'import' && <ImportPurchaseOrders factoryId={factoryId} onSave={onCreated} onClose={() => setOrderForm(undefined)} />}

      {result === 'ready' && orders.length > 0 && <dl className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3 sm:gap-3">
        <Metric label={label('Open orders', 'চলমান অর্ডার')} value={display.number(open.length)} icon={<Layers3 />} tone="info" />
        <Metric label={label('In production', 'উৎপাদনে')} value={display.number(orders.filter(order => order.status === 'IN_PRODUCTION').length)} icon={<Package />} tone="success" />
        <Metric label={label('Orders with shortages', 'উপকরণে ঘাটতি থাকা অর্ডার')} value={display.number(shortages)} tone={shortages ? 'warning' : 'neutral'} />
      </dl>}

      {result === 'loading' ? <div className="work-panel"><WorkState title={label('Loading orders…', 'অর্ডার লোড হচ্ছে…')} loading /></div> :
        result === 'error' ? <div className="work-panel"><WorkState title={label('Could not load orders', 'অর্ডার লোড করা যায়নি')} error
          action={<WorkButton onClick={() => setRetry(value => value + 1)}>{label('Retry', 'আবার চেষ্টা করুন')}</WorkButton>} /></div> :
        !orders.length ? <div className="work-panel"><WorkState title={label('No orders for this factory', 'এই কারখানায় কোনো অর্ডার নেই')}
          detail={canManageOrders && factoryId ? label('Create an order or import a buyer workbook.', 'অর্ডার তৈরি করুন অথবা বায়ারের ওয়ার্কবুক আমদানি করুন।') : undefined} /></div> :
        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(245px,300px)_minmax(0,1fr)]">
          <section className="work-panel overflow-hidden" aria-labelledby="po-register-heading">
            <div className="space-y-3 border-b border-[#e6ede9] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 id="po-register-heading" className="text-sm font-extrabold">{label('Order register', 'অর্ডার তালিকা')}</h2>
                <span className="text-xs font-semibold text-slate-600">{display.number(filtered.length)} / {display.number(orders.length)}</span>
              </div>
              <label className="relative block">
                <Search aria-hidden="true" className="absolute start-3 top-3.5 size-4 text-slate-500" />
                <input value={search} onChange={event => setSearch(event.target.value)} className="work-input work-input--search" type="search"
                  aria-label={label('Search orders', 'অর্ডার খুঁজুন')} placeholder={label('Search PO, style or buyer', 'পিও, স্টাইল বা বায়ার খুঁজুন')} />
              </label>
              <select className="work-input" aria-label={label('Filter by status', 'অবস্থা দিয়ে খুঁজুন')} value={statusFilter}
                onChange={event => setStatusFilter(event.target.value as POStatus | 'all')}>
                <option value="all">{label('All statuses', 'সব অবস্থা')}</option>
                {Object.entries(orderStatuses).map(([key, status]) => <option value={key} key={key}>{status[language]}</option>)}
              </select>
            </div>
            {!filtered.length ? <WorkState title={label('No matching orders', 'মিল আছে এমন অর্ডার নেই')}
              action={<WorkButton onClick={() => { setSearch(''); setStatusFilter('all'); }}>{label('Clear filters', 'ফিল্টার মুছুন')}</WorkButton>} /> :
              <ul className="max-h-64 divide-y divide-[#e6ede9] overflow-y-auto xl:max-h-[36rem]">
                {filtered.map(order => {
                  const status = orderStatuses[order.status];
                  return (
                    <li key={order.id}>
                      <button type="button" aria-current={selected?.id === order.id ? 'true' : undefined}
                        onClick={() => { setSelectedId(order.id); setSection('followUp'); }}
                        className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 border-s-4 p-3 text-left hover:bg-[#f4f8f6] ${selected?.id === order.id ? 'border-emerald-700 bg-[#eaf5ee]' : 'border-transparent'}`}>
                        <span className="truncate text-sm font-extrabold" title={order.poNumber}>{order.poNumber}</span>
                        <StatusBadge tone={status.tone}>{status[language]}</StatusBadge>
                        <span className="mt-1 truncate text-xs text-slate-600">{order.buyerName} · {order.styleNumber}</span>
                        <ChevronRight aria-hidden="true" className="mt-0.5 size-4 justify-self-end text-slate-500" />
                        <span className="col-span-2 mt-1 text-xs tabular-nums text-slate-600">{display.number(order.orderQuantity)} {label('pcs', 'পিস')} · {display.date(order.exFactoryDeliveryDate)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>}
          </section>

          {selected && <div className="grid min-w-0 gap-3">
            <section className="work-panel overflow-hidden" aria-labelledby="selected-order-heading">
              <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="selected-order-heading" className="break-all text-xl font-extrabold tracking-tight">{selected.poNumber}</h2>
                    <StatusBadge tone={orderStatuses[selected.status].tone}>{orderStatuses[selected.status][language]}</StatusBadge>
                  </div>
                  <p className="mt-1 break-words text-sm font-semibold">{selected.styleName} · {selected.styleNumber}</p>
                  <p className="mt-1 text-sm text-slate-600">{selected.buyerName}</p>
                </div>
                {canManageOrders && <label className="text-xs font-semibold text-slate-600">{label('Order status', 'অর্ডারের অবস্থা')}
                  <select className="work-input mt-1" aria-label={label('Order status', 'অর্ডারের অবস্থা')}
                    value={selected.status} disabled={savingStatus || !isOpenOrder(selected)}
                    onChange={event => void handleStatus(selected, event.target.value as POStatus)}>
                    {Object.entries(orderStatuses).map(([key, status]) => <option key={key} value={key}
                      disabled={['SHIPPED', 'COMPLETED'].includes(key)}>{status[language]}</option>)}
                  </select>
                </label>}
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t border-[#e6ede9] bg-[#f8faf9] p-4 sm:grid-cols-3 sm:px-5">
                {[
                  [label('Order quantity', 'অর্ডারের পরিমাণ'), `${display.number(selected.orderQuantity)} ${label('pcs', 'পিস')}`],
                  [label('Order value (USD)', 'অর্ডারের মূল্য (USD)'), display.usd(selected.totalOrderValueUsd)],
                  [label('Ex-factory date', 'কারখানা ছাড়ার তারিখ'), display.date(selected.exFactoryDeliveryDate)]
                ].map(([title, value]) => <div className="min-w-0" key={title}>
                  <dt className="text-xs font-semibold text-slate-600">{title}</dt>
                  <dd className="mt-1 break-words text-base font-extrabold tabular-nums">{value}</dd>
                </div>)}
              </dl>
            </section>
            <div className="flex flex-wrap gap-1" role="group" aria-label={label('Order details', 'অর্ডারের বিস্তারিত')}>
              {sections.map(([key, title]) => <WorkButton key={key} variant={section === key ? 'secondary' : 'quiet'}
                aria-pressed={section === key} onClick={() => setSection(key)} className={section === key ? 'text-emerald-800' : undefined}>
                {title}
              </WorkButton>)}
            </div>

            {section === 'followUp' && <OrderFollowUp key={selected.id} order={selected} editable={canManageOrders} onChange={updateOrder} />}
            {section === 'quantities' && <section className="work-panel overflow-hidden">
              <h3 className="p-4 text-sm font-extrabold">{label('Color & size breakdown', 'রং ও সাইজ অনুযায়ী পরিমাণ')}</h3>
              <div className="overflow-x-auto"><table className="work-table">
                <thead><tr><th scope="col">{label('Color', 'রং')}</th><th scope="col">{label('Size', 'সাইজ')}</th><th scope="col" className="text-right">{label('Pieces', 'পিস')}</th></tr></thead>
                <tbody>{selected.colorSizeBreakdown.map((entry, index) => <tr key={index}>
                  <td>{entry.color}</td><td>{entry.size}</td><td className="text-right tabular-nums">{display.number(entry.quantity)}</td>
                </tr>)}</tbody>
              </table></div>
            </section>}
            {section === 'materials' && <section className="work-panel overflow-hidden">
              <h3 className="p-4 text-sm font-extrabold">{label('Material requirements', 'উপকরণের প্রয়োজন')}</h3>
              {!selected.bom.length ? <WorkState title={label('No bill of materials yet', 'বিওএম যোগ করা হয়নি')} /> :
                <div className="overflow-x-auto"><table className="work-table min-w-[480px]">
                  <thead><tr>{[label('Material', 'উপকরণ'), label('Required', 'প্রয়োজন'), label('Available', 'মজুত'), label('Shortage', 'ঘাটতি')].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
                  <tbody>{selected.bom.map(item => <tr key={item.id}>
                    <td><p className="font-semibold">{item.itemName}</p><p className="mt-0.5 text-xs text-slate-600">{item.specification}</p></td>
                    <td className="tabular-nums">{display.number(item.totalRequiredQty)} {item.unit}</td>
                    <td className="tabular-nums">{display.number(item.availableStockQty)} {item.unit}</td>
                    <td><StatusBadge tone={item.shortageQty ? 'warning' : 'success'}>{display.number(item.shortageQty)} {item.unit}</StatusBadge></td>
                  </tr>)}</tbody>
                </table></div>}
            </section>}
          </div>}
        </div>}
    </div>
  );
}
