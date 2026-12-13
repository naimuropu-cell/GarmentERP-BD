import { FormEvent, useState } from 'react';
import { api } from '../../services/api';
import { Shipment } from '../../types/shipment';

const inputClass = 'mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-2 font-normal';
const invoiceFields = [
  ['lcNumber', 'L/C or contract reference'], ['issuingBank', 'Bank'],
  ['portOfLoading', 'Port of loading'], ['portOfDischarge', 'Port of discharge'],
  ['paymentTerms', 'Payment terms']
] as const;
const packingFields = [
  ['containerNumber', 'Container reference'], ['sealNumber', 'Seal number'],
  ['cartonRange', 'Carton range'], ['sizeRatio', 'Size assortment'], ['dimensionsCm', 'Dimensions (L × W × H in cm)']
] as const;
const gateFields = [
  ['vehicleNumber', 'Truck registration'], ['driverName', 'Driver name'],
  ['driverPhone', 'Driver phone'], ['destination', 'Destination']
] as const;

interface ShipmentDocumentsProps {
  shipment: Shipment;
  signatory: string;
  onClose: () => void;
  onSaved: () => void;
}

export function ShipmentDocuments({ shipment, signatory, onClose, onSaved }: ShipmentDocumentsProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [cancel, setCancel] = useState(false);
  const invoice = shipment.commercialInvoice;
  const packingList = shipment.packingList;
  const gatePass = shipment.gatePass;
  const step = !invoice ? 'invoice' : !packingList ? 'packing' : !gatePass ? 'gate' : 'complete';
  const title = { invoice: 'Commercial invoice', packing: 'Packing list', gate: 'Factory gate pass', complete: 'Documents ready' }[step];

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const fields = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields);
    const number = (key: string) => Number(fields.get(key));
    const linkage = { shipmentId: shipment.id, poId: shipment.poId, poNumber: shipment.poNumber };
    const numericFields = {
      pcsPerCarton: number('pcsPerCarton'), totalCartons: number('totalCartons'),
      grossWeightKg: number('grossWeightKg'), netWeightKg: number('netWeightKg')
    };
    const carton = { cartonRange: values.cartonRange, sizeRatio: values.sizeRatio, ...numericFields,
      totalPcs: numericFields.pcsPerCarton * numericFields.totalCartons,
      dimensionsCm: String(values.dimensionsCm ?? '').replace(/×/g, 'x') };
    const entries: Record<string, { path: string; body: object }> = {
      invoice: { path: '/docs/invoices', body: { ...values, ...linkage, buyerId: shipment.buyerId,
        buyerName: shipment.buyerName, styleNumber: shipment.styleNumber, invoicedQuantity: shipment.shippedQuantity,
        unitPrice: number('unitPrice'), commercialOfficerSignoff: signatory } },
      packing: { path: '/docs/packing-lists', body: { ...values, ...linkage, invoiceNumber: invoice?.invoiceNumber,
        cartonBreakdown: [carton] } },
      gate: { path: '/gate-passes', body: { ...values, ...linkage, invoiceNumber: invoice?.invoiceNumber,
        containerSealNumber: packingList?.sealNumber, securityOfficer: signatory } }
    };
    try {
      const item = entries[step];
      const token = api.getToken();
      const response = await fetch(`/api/v1/shipments${cancel ? `/${shipment.id}/status` : item.path}`, {
        method: cancel ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(cancel ? { status: 'CANCELLED' } : item.body)
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.message || 'Could not save the shipment document.');
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the shipment document.');
    } finally {
      setSaving(false);
    }
  };

  const textFields = step === 'invoice' ? invoiceFields : step === 'packing' ? packingFields : gateFields;

  return (
    <section aria-label="Shipment documents" className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
      <header className="mb-4 flex justify-between gap-4">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-slate-600">{shipment.poNumber} · {shipment.lotReference ?? 'Legacy inspection'} · {shipment.shippedQuantity} pcs</p>
        </div>
        <button type="button" onClick={onClose} className="self-start rounded-md border border-slate-300 px-3 py-2 text-sm">Close</button>
      </header>
      <form key={step} onSubmit={save} className="space-y-3">
        {step === 'complete' && !cancel && <p className="text-sm">Open Gate Pass to record factory exit.</p>}
        {cancel ? <p className="text-sm">Cancel this shipment plan? Its existing documents will remain in the ledger.</p>
          : step !== 'complete' && <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {textFields.map(([name, label]) => (
            <label key={name} className="font-medium">{label}<input name={name} required className={inputClass} /></label>
          ))}
          {step === 'invoice' && <>
            <label className="font-medium">Unit price<input name="unitPrice" type="number" min="0.01" step="0.01" required className={inputClass} /></label>
            <label className="font-medium">Currency<select name="currency" className={inputClass}><option>USD</option><option>EUR</option><option>GBP</option><option>BDT</option></select></label>
            <label className="font-medium">Incoterm<select name="incoterms" className={inputClass}><option>FOB</option><option>CIF</option><option>CFR</option><option>DDP</option><option>EXW</option></select></label>
          </>}
          {step === 'packing' && <>
            <label className="font-medium">Container type<select name="containerType" className={inputClass}><option>LCL</option><option>20FT_FCL</option><option>40FT_FCL</option><option>40FT_HQ</option></select></label>
            {([['pcsPerCarton', 'Pieces per carton', '1'], ['totalCartons', 'Total cartons', '1'],
              ['grossWeightKg', 'Total gross weight (kg)', '0.01'], ['netWeightKg', 'Total net weight (kg)', '0.01']] as const)
              .map(([name, label, precision]) => (
                <label key={name} className="font-medium">{label}
                  <input name={name} type="number" min={precision} step={precision} required className={inputClass} />
                </label>
              ))}
          </>}
        </div>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {(step !== 'complete' || cancel) && <button disabled={saving} className="rounded-md bg-emerald-800 px-3 py-2 text-sm text-white disabled:opacity-50">
            {saving ? 'Saving…' : cancel ? 'Confirm cancellation' : 'Save document'}
          </button>}
          <button type="button" onClick={() => setCancel(current => !current)} disabled={saving}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm">{cancel ? 'Keep shipment' : 'Cancel shipment plan'}</button>
        </div>
      </form>
    </section>
  );
}
