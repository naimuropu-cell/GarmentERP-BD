import React, { useState, useEffect } from 'react';
import { 
  Award, 
  CheckCircle2, 
  XCircle, 
  Calculator, 
  FileText, 
  X,
  ShieldCheck,
  Building,
  Printer
} from 'lucide-react';
import { AqlSamplingInspection } from '../../types/qa';

import { emptyQualitySetup, qualityPath } from './qualitySetup';

export const AqlSamplingView: React.FC<{ factoryId: string; canApprove: boolean }> = ({ factoryId, canApprove }) => {
  const [setup, setSetup] = useState(emptyQualitySetup);
  const [inspections, setInspections] = useState<AqlSamplingInspection[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [selectedCert, setSelectedCert] = useState<AqlSamplingInspection | null>(null);

  // AQL Calculator Form
  const [poNumber, setPoNumber] = useState('');
  const [buyerPo, setBuyerPo] = useState('');
  const [totalLotSize, setTotalLotSize] = useState(1);
  const [generalInspectionLevel, setGeneralInspectionLevel] = useState<'LEVEL_I' | 'LEVEL_II' | 'LEVEL_III'>('LEVEL_II');
  const [criticalDefectsFound, setCriticalDefectsFound] = useState(0);
  const [majorDefectsFound, setMajorDefectsFound] = useState(0);
  const [minorDefectsFound, setMinorDefectsFound] = useState(0);

  const fetchData = async () => {
    try {
      const token = localStorage.getItem('garment_access_token');
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const [settings, json] = await Promise.all([
        fetch(qualityPath(factoryId, 'setup'), { headers }).then(response => response.json()),
        fetch(qualityPath(factoryId, 'aql'), { headers }).then(response => response.json())
      ]);
      if (settings.success) setSetup(settings.data);
      if (json.success) {
        setInspections(json.data);
      }
    } catch (err) {
      console.error('Failed to load AQL inspections', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [factoryId]);

  const [lotReference, setLotReference] = useState('');
  const [plan, setPlan] = useState({ reference: '', code: '', sampleSize: '', majorAc: '', minorAc: '' });
  const isCalculatedPass = criticalDefectsFound === 0 &&
    majorDefectsFound <= Number(plan.majorAc) && minorDefectsFound <= Number(plan.minorAc);

  const handleFinalizeAql = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const token = localStorage.getItem('garment_access_token');
      const res = await fetch(qualityPath(factoryId, 'aql/calculate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          poNumber,
          lotReference,
          samplingPlan: {
            ...plan, sampleSize: Number(plan.sampleSize), majorAc: Number(plan.majorAc), minorAc: Number(plan.minorAc)
          },
          buyerPo,
          totalLotSize: Number(totalLotSize),
          generalInspectionLevel,
          criticalDefectsFound: Number(criticalDefectsFound),
          majorDefectsFound: Number(majorDefectsFound),
          minorDefectsFound: Number(minorDefectsFound)
        })
      });

      const json = await res.json();
      if (json.success) {
        setShowModal(false);
        setSelectedCert(json.data);
        fetchData();
      } else {
        alert(json.error?.message || 'Failed to finalize AQL audit');
      }
    } catch (err) {
      console.error('Error finalizing AQL audit', err);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12 text-slate-500">
        <Award className="w-5 h-5 animate-spin mr-2 text-emerald-700" />
        <span>Loading final inspections…</span>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Award className="h-6 w-6 text-emerald-700" />
            Final Lot Inspection
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Record the sampling plan and final inspection for a shipment lot.
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          disabled={!canApprove || !setup.orders.length}
          className="flex items-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl shadow-md transition-all cursor-pointer shrink-0"
        >
          <Calculator className="h-4 w-4" />
          <span>Record final inspection</span>
        </button>
      </div>

      {/* AQL Certificates History */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Final inspection records</h2>
          <span className="text-xs text-slate-500">Total Audited Orders: {inspections.length}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-semibold text-[10px]">
              <tr>
                <th className="py-3 px-4">Certificate Number</th>
                <th className="py-3 px-4">Buyer & Order</th>
                <th className="py-3 px-4">Style Number</th>
                <th className="py-3 px-4 text-center">Lot Size</th>
                <th className="py-3 px-4 text-center">Sample Size</th>
                <th className="py-3 px-4 text-center">Critical (0.0)</th>
                <th className="py-3 px-4 text-center">Major (Ac/Re)</th>
                <th className="py-3 px-4 text-center">Minor (Ac/Re)</th>
                <th className="py-3 px-4 text-center">Audit Verdict</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {inspections.map((cert) => {
                const isPass = cert.overallResult === 'ACCEPTED_PASS';

                return (
                  <tr key={cert.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-4 font-mono font-bold text-emerald-800">
                      {cert.certificateNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{cert.buyerName}</div>
                      <div className="text-[10px] text-slate-500 font-mono">{cert.buyerPo} ({cert.poNumber})</div>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      {cert.styleNumber}
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-slate-900">
                      {cert.totalLotSize.toLocaleString()} pcs
                    </td>
                    <td className="py-3 px-4 text-center font-mono font-bold text-emerald-800">
                      {cert.sampleSize} pcs ({cert.sampleSizeCodeLetter})
                    </td>
                    <td className="py-3 px-4 text-center font-mono">
                      <span className={cert.criticalDefectsFound > 0 ? 'text-rose-600 font-bold' : 'text-slate-700'}>
                        {cert.criticalDefectsFound}
                      </span> / 0
                    </td>
                    <td className="py-3 px-4 text-center font-mono">
                      <span className="font-bold text-emerald-700">{cert.majorDefectsFound}</span> / {cert.majorAc}
                    </td>
                    <td className="py-3 px-4 text-center font-mono">
                      <span className="font-bold text-emerald-700">{cert.minorDefectsFound}</span> / {cert.minorAc}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                        isPass 
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}>
                        {isPass ? <CheckCircle2 className="w-3 h-3 text-emerald-700" /> : <XCircle className="w-3 h-3 text-rose-600" />}
                        {isPass ? 'PASS (RELEASED)' : 'REJECT (HOLD)'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => setSelectedCert(cert)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold rounded cursor-pointer transition flex items-center gap-1 mx-auto"
                      >
                        <FileText className="w-3 h-3 text-emerald-700" />
                        <span>View Certificate</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: AQL Calculator & Audit Execution */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl p-6 shadow-2xl relative space-y-4 max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => setShowModal(false)} 
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
              <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200">
                <Award className="h-6 w-6 text-emerald-700" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Record final inspection</h2>
                <p className="text-xs text-slate-500">Enter the thresholds from the approved buyer plan.</p>
              </div>
            </div>

            <form onSubmit={handleFinalizeAql} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-slate-700">Internal factory PO
                  <select aria-label="Internal factory PO" required value={poNumber}
                    onChange={event => setPoNumber(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                    <option value="">Select a buyer PO</option>
                    {setup.orders.map(order => <option key={order.id} value={order.poNumber}>{order.poNumber} · {order.styleNumber} · {order.buyerName}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700">Buyer PO number
                  <input required value={buyerPo} onChange={event => setBuyerPo(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Order Lot Size (Total Pcs)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={totalLotSize}
                    onChange={(e) => setTotalLotSize(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">General Inspection Level</label>
                  <select
                    value={generalInspectionLevel}
                    onChange={(e) => setGeneralInspectionLevel(e.target.value as any)}
                    className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="LEVEL_II">Level II</option>
                    <option value="LEVEL_I">Level I</option>
                    <option value="LEVEL_III">Level III</option>
                  </select>
                </div>
              </div>

              <fieldset className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 p-3">
                <legend className="px-1 text-xs font-semibold">Approved buyer sampling plan</legend>
                <label className="text-xs font-medium">Lot reference
                  <input required value={lotReference} onChange={event => setLotReference(event.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 p-2" />
                </label>
                {([
                  ['reference', 'Plan reference or revision', 'text'], ['code', 'Sample code', 'text'],
                  ['sampleSize', 'Sample size', 'number'], ['majorAc', 'Major acceptance limit', 'number'],
                  ['minorAc', 'Minor acceptance limit', 'number']
                ] as const).map(([key, title, type]) => (
                  <label key={key} className="text-xs font-medium">{title}
                    <input required type={type} min={key === 'sampleSize' ? 1 : 0} value={plan[key]}
                      onChange={event => setPlan({ ...plan, [key]: event.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 p-2" />
                  </label>
                ))}
              </fieldset>

              {/* Actual Defects Found Inputs */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <span className="text-[11px] font-bold text-slate-800 uppercase">Defects Found in {plan.sampleSize || "—"} Pcs Sample</span>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] text-rose-700 font-bold">Critical (Max 0)</label>
                    <input
                      type="number"
                      min="0"
                      value={criticalDefectsFound}
                      onChange={(e) => setCriticalDefectsFound(Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900 font-mono text-center font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-700 font-bold">Major (Max {plan.majorAc})</label>
                    <input
                      type="number"
                      min="0"
                      value={majorDefectsFound}
                      onChange={(e) => setMajorDefectsFound(Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900 font-mono text-center font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-700 font-bold">Minor (Max {plan.minorAc})</label>
                    <input
                      type="number"
                      min="0"
                      value={minorDefectsFound}
                      onChange={(e) => setMinorDefectsFound(Number(e.target.value))}
                      className="mt-0.5 w-full px-2 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900 font-mono text-center font-bold"
                    />
                  </div>
                </div>

                {/* Instant Calculated Verdict */}
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs text-slate-600">Audit Outcome Verdict:</span>
                  <span className={`px-3 py-1 rounded-full text-xs font-extrabold border ${
                    isCalculatedPass 
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300' 
                      : 'bg-rose-100 text-rose-900 border-rose-300'
                  }`}>
                    {isCalculatedPass ? 'ACCEPTED — READY FOR SHIPMENT' : 'REJECTED — INITIATE 100% RE-SCREENING'}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold rounded-lg shadow-md flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Issue Official Inspection Certificate</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Official Export Certificate View */}
      {selectedCert && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-6 shadow-2xl relative space-y-4">
            <button 
              onClick={() => setSelectedCert(null)} 
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Printable Certificate Header */}
            <div className="text-center border-b border-slate-200 pb-4 space-y-1">
              <div className="flex items-center justify-center gap-2">
                <Building className="w-5 h-5 text-emerald-800" />
                <span className="font-extrabold text-base tracking-tight text-slate-900">Apex Garments Holdings BD</span>
              </div>
              <p className="text-[11px] text-slate-500">Quality Assurance Department • Savar Dhaka Complex</p>
              <div className="inline-block px-3 py-1 mt-1 bg-emerald-50 border border-emerald-200 rounded-full text-xs font-mono font-bold text-emerald-800">
                {selectedCert.certificateNumber}
              </div>
            </div>

            {/* Certificate Details */}
            <div className="space-y-3 text-xs text-slate-700">
              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>Buyer: <strong className="text-slate-900">{selectedCert.buyerName}</strong></div>
                <div>Buyer PO: <strong className="text-slate-900 font-mono">{selectedCert.buyerPo}</strong></div>
                <div>Style: <strong className="text-slate-900 font-mono">{selectedCert.styleNumber}</strong></div>
                <div>Internal PO: <strong className="text-slate-900 font-mono">{selectedCert.poNumber}</strong></div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-bold block">Total Lot Size</span>
                  <span className="font-extrabold text-slate-900 font-mono">{selectedCert.totalLotSize.toLocaleString()} pcs</span>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-bold block">Sample Inspected</span>
                  <span className="font-extrabold text-emerald-800 font-mono">{selectedCert.sampleSize} pcs</span>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-bold block">Sampling Plan</span>
                  <span className="font-extrabold text-slate-900 font-mono">{selectedCert.generalInspectionLevel}</span>
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Critical (AQL 0.0, Max 0):</span>
                  <strong className={selectedCert.criticalDefectsFound > 0 ? 'text-rose-600' : 'text-slate-900 font-mono'}>
                    {selectedCert.criticalDefectsFound} Defect(s)
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Major (max {selectedCert.majorAc}):</span>
                  <strong className="text-slate-900 font-mono">{selectedCert.majorDefectsFound} Defect(s)</strong>
                </div>
                <div className="flex justify-between">
                  <span>Minor (max {selectedCert.minorAc}):</span>
                  <strong className="text-slate-900 font-mono">{selectedCert.minorDefectsFound} Defect(s)</strong>
                </div>
              </div>

              {/* Final Verdict Banner */}
              <div className={`p-3 rounded-xl border text-center font-extrabold text-sm ${
                selectedCert.overallResult === 'ACCEPTED_PASS'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-rose-50 text-rose-900 border-rose-200'
              }`}>
                FINAL VERDICT: {selectedCert.overallResult.replace(/_/g, ' ')}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                <span>Audited on: {new Date(selectedCert.inspectionDate).toLocaleDateString()}</span>
                <span className="font-medium text-emerald-800">Sign-off: {selectedCert.qaManagerSignoff}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Certificate</span>
              </button>
              <button
                onClick={() => setSelectedCert(null)}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
