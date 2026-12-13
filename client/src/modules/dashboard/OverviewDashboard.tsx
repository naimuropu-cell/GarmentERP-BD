import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, ClipboardList, Factory, Layers3, PackageCheck, Scissors, ShieldCheck, Truck } from 'lucide-react';
import { Metric, PageHeading, StatusBadge, WorkButton, WorkState } from '../../components/common/Workspace';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../services/api';
import { BuyerPurchaseOrder } from '../../types/merchandising';
import { SewingLineSummary } from '../../types/production';
import { getOrderFormatters, isOpenOrder, orderStatuses } from '../merchandising/orderPresentation';

interface OverviewDashboardProps {
  factoryId: string;
  factoryName?: string;
  onNavigate: (tabId: string, subTab?: string) => void;
}

export function OverviewDashboard({ factoryId, factoryName, onNavigate }: OverviewDashboardProps) {
  const { language } = useLanguage();
  const label = (en: string, bn: string) => language === 'bn' ? bn : en;
  const format = getOrderFormatters(language);
  const [orders, setOrders] = useState<BuyerPurchaseOrder[]>();
  const [lines, setLines] = useState<SewingLineSummary[]>();
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    if (!factoryId) {
      setOrders([]);
      setLines([]);
      setLoading(false);
    } else {
      const options = { signal: controller.signal };
      void Promise.all([
        api.request<BuyerPurchaseOrder[]>('/orders/po', options),
        api.request<SewingLineSummary[]>(`/production/sewing/lines-summary?factoryId=${encodeURIComponent(factoryId)}`, options)
      ]).then(([orderResponse, lineResponse]) => {
        if (controller.signal.aborted) return;
        setOrders(orderResponse.success ? orderResponse.data?.filter(order => order.factoryId === factoryId) : undefined);
        setLines(lineResponse.success ? lineResponse.data : undefined);
        setLoading(false);
      });
    }
    return () => controller.abort();
  }, [factoryId, retry]);

  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const open = orders?.filter(isOpenOrder);
  const deadlines = open?.filter(order => order.exFactoryDeliveryDate).sort((a, b) =>
    a.exFactoryDeliveryDate.localeCompare(b.exFactoryDeliveryDate)).slice(0, 6);
  const overdue = open?.filter(order => order.exFactoryDeliveryDate && order.exFactoryDeliveryDate.slice(0, 10) < today).length;
  const output = lines?.reduce((sum, line) => sum + line.todayActualTotal, 0);
  const metric = (value: number | undefined) => loading || value === undefined ? '—' : format.number(value);
  const sections = [
    { tab: 'orders', label: label('Buyer orders', 'বায়ার অর্ডার'), icon: ClipboardList },
    { tab: 'cutting', label: label('Cutting', 'কাটিং'), icon: Scissors },
    { tab: 'sewing-qc', label: label('Sewing quality', 'সুইংয়ের মান'), icon: ShieldCheck },
    { tab: 'shipment', label: label('Shipments', 'শিপমেন্ট'), icon: Truck }
  ];

  return (
    <div className="workspace-page">
      <PageHeading title={label('Factory overview', 'কারখানার সারসংক্ষেপ')}
        actions={<div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><CalendarDays aria-hidden="true" className="size-4" /><time dateTime={today}>{format.date(today)}</time></div>} />

      <section className="relative overflow-hidden rounded-2xl bg-[#073c31] px-5 py-6 text-white sm:px-7 sm:py-7" aria-label={label('Selected factory', 'নির্বাচিত কারখানা')}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(110deg,#073c31_35%,#105843_100%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -end-14 -top-36 size-[25rem] rounded-full border border-white/20 sm:-end-7" />
        <div aria-hidden="true" className="pointer-events-none absolute -end-6 -top-32 size-[21rem] rounded-full border border-white/15 sm:end-4" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="rounded-xl border border-white/20 bg-white/10 p-3"><Factory aria-hidden="true" className="size-5" /></span>
            <h2 className="text-lg font-extrabold leading-snug sm:text-2xl">{factoryName ?? label('No factory assigned', 'কোনো কারখানা নির্ধারিত নেই')}</h2>
          </div>
          {factoryId && <WorkButton onClick={() => onNavigate('orders')}>
            {label('Open buyer orders', 'বায়ার অর্ডার দেখুন')} <ArrowUpRight />
          </WorkButton>}
        </div>
      </section>

      {factoryId && <>
        <dl className="grid grid-cols-2 gap-2.5 xl:grid-cols-4 sm:gap-3" aria-label={label('Factory indicators', 'কারখানার সূচক')}>
          <Metric label={label('Open orders', 'চলমান অর্ডার')} value={metric(open?.length)} icon={<ClipboardList />} tone="info" />
          <Metric label={label('Overdue orders', 'সময়সীমা পেরিয়েছে')} value={metric(overdue)} icon={<CalendarDays />} tone={overdue ? 'warning' : 'neutral'} />
          <Metric label={label('Configured sewing lines', 'সক্রিয় সুইং লাইন')} value={metric(lines?.length)} icon={<Layers3 />} tone="success" />
          <Metric label={label('Sewn today (pcs)', 'আজ সুইং হয়েছে (পিস)')} value={metric(output)} icon={<PackageCheck />} tone="success" />
        </dl>

        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
          <section className="work-panel overflow-hidden" aria-labelledby="factory-deadlines">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
              <h2 id="factory-deadlines" className="text-sm font-extrabold">{label('Ex-factory schedule', 'কারখানা ছাড়ার সময়সূচি')}</h2>
              <WorkButton variant="quiet" onClick={() => onNavigate('orders')}>{label('All orders', 'সব অর্ডার')}<ArrowUpRight /></WorkButton>
            </div>
            {loading ? <WorkState title={label('Loading schedule…', 'সময়সূচি লোড হচ্ছে…')} loading /> :
              !deadlines ? <WorkState title={label('Could not load orders', 'অর্ডার লোড করা যায়নি')} error
                action={<WorkButton onClick={() => setRetry(value => value + 1)}>{label('Retry', 'আবার চেষ্টা করুন')}</WorkButton>} /> :
                !deadlines.length ? <WorkState title={label('No open orders scheduled', 'চলমান অর্ডারের সময়সূচি নেই')} /> :
                <ul className="divide-y divide-[#e6ede9] border-t border-[#e6ede9]">
                  {deadlines.map(order => {
                    const overdueOrder = order.exFactoryDeliveryDate.slice(0, 10) < today;
                    const status = orderStatuses[order.status];
                    return <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-extrabold">{order.poNumber}</p>
                        <p className="truncate text-xs text-slate-600">{order.buyerName} · {order.styleNumber}</p>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <time dateTime={order.exFactoryDeliveryDate} className="text-xs font-semibold tabular-nums">{format.date(order.exFactoryDeliveryDate)}</time>
                        <StatusBadge tone={overdueOrder ? 'warning' : status.tone}>{overdueOrder ? label('Overdue', 'বিলম্বিত') : status[language]}</StatusBadge>
                      </div>
                    </li>;
                  })}
                </ul>}
          </section>

          <section className="work-panel overflow-hidden" aria-labelledby="factory-output">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
              <h2 id="factory-output" className="text-sm font-extrabold">{label('Sewing output today', 'আজকের সুইং উৎপাদন')}</h2>
              <WorkButton variant="quiet" onClick={() => onNavigate('sewing')}>{label('Live sewing floor', 'সুইং ফ্লোর')}<ArrowUpRight /></WorkButton>
            </div>
            {loading ? <WorkState title={label('Loading lines…', 'লাইন লোড হচ্ছে…')} loading /> :
              !lines ? <WorkState title={label('Could not load sewing lines', 'সুইং লাইন লোড করা যায়নি')} error
                action={<WorkButton onClick={() => setRetry(value => value + 1)}>{label('Retry', 'আবার চেষ্টা করুন')}</WorkButton>} /> :
                !lines.length ? <WorkState title={label('No active lines configured', 'সক্রিয় লাইন কনফিগার করা হয়নি')} /> :
                <ul className="divide-y divide-[#e6ede9] border-t border-[#e6ede9]">
                  {lines.slice(0, 6).map(line => (
                    <li key={line.lineId} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 px-4 py-3">
                      <span className="min-w-0 truncate text-sm font-bold" title={line.lineNumber}>{line.lineNumber}</span>
                      <span className="text-xs font-semibold tabular-nums text-slate-700">
                        {line.todayTargetTotal ? `${format.number(line.todayActualTotal)} / ${format.number(line.todayTargetTotal)}` : label('No output logged', 'উৎপাদন রেকর্ড নেই')}
                      </span>
                      {line.todayTargetTotal > 0 && <progress aria-label={label('Pieces against target', 'লক্ষ্যমাত্রার বিপরীতে পিস')}
                        className="work-progress col-span-2 mt-2 h-1.5 w-full" value={Math.min(line.todayActualTotal, line.todayTargetTotal)} max={line.todayTargetTotal} />}
                    </li>
                  ))}
                </ul>}
          </section>
        </div>

        <nav className="flex flex-wrap gap-2" aria-label={label('Factory shortcuts', 'কারখানার শর্টকাট')}>
          {sections.map(({ tab, label: title, icon: Icon }) => <WorkButton key={tab} onClick={() => onNavigate(tab)}><Icon />{title}</WorkButton>)}
        </nav>
      </>}
    </div>
  );
}
