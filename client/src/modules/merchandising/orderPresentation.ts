import { StatusTone } from '../../components/common/Workspace';
import { BuyerPurchaseOrder, POStatus } from '../../types/merchandising';

export const orderStatuses: Record<POStatus, { en: string; bn: string; tone: StatusTone }> = {
  DRAFT: { en: 'Draft', bn: 'খসড়া', tone: 'neutral' },
  SUBMITTED: { en: 'Submitted', bn: 'জমা হয়েছে', tone: 'info' },
  APPROVED: { en: 'Approved', bn: 'অনুমোদিত', tone: 'success' },
  IN_PRODUCTION: { en: 'In production', bn: 'উৎপাদন চলছে', tone: 'info' },
  PACKED: { en: 'Packed', bn: 'প্যাকিং সম্পন্ন', tone: 'success' },
  SHIPPED: { en: 'Shipped', bn: 'রপ্তানি হয়েছে', tone: 'success' },
  COMPLETED: { en: 'Completed', bn: 'সম্পন্ন', tone: 'success' },
  CANCELLED: { en: 'Cancelled', bn: 'বাতিল', tone: 'danger' }
};

export function isOpenOrder(order: BuyerPurchaseOrder) {
  return !['SHIPPED', 'COMPLETED', 'CANCELLED'].includes(order.status);
}

export function getOrderFormatters(language: 'en' | 'bn') {
  const locale = language === 'bn' ? 'bn-BD' : 'en-GB';
  const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2 });
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return {
    number: numbers.format,
    usd: money.format,
    date: (value: string) => {
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? dates.format(parsed) : '—';
    }
  };
}
