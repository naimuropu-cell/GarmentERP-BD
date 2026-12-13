import React, { useState, useEffect } from 'react';
import { 
  Package, 
  Sparkles, 
  Plus, 
  Box, 
  ShieldCheck, 
  X
} from 'lucide-react';
import { FinishingBatch, CartonPackingRecord } from '../../types/production';

import { emptySetup, productionPath } from './productionSetup';

export const FinishingPackingView: React.FC<{ factoryId: string; canFinish: boolean; canPack: boolean }> = ({ factoryId, canFinish, canPack }) => {
  const [setup, setSetup] = useState(emptySetup);
  const [batches, setBatches] = useState<FinishingBatch[]>([]);
  const [cartons, setCartons] = useState<CartonPackingRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [showPackModal, setShowPackModal] = useState(false);
  const [cartonNumber, setCartonNumber] = useState(`CTN-2026-${Date.now().toString().slice(-4)}`);
  const [poNumber, setPoNumber] = useState('');
  const [buyerPo, setBuyerPo] = useState('');
  const [color, setColor] = useState('');
  const [sizeRatio, setSizeRatio] = useState<Record<string, number>>({});
  const selectedOrder = setup.orders.find(order => order.poNumber === poNumber);
  const colors = [...new Set(selectedOrder?.colorSizeBreakdown.map(row => row.color))];
  const sizes = [...new Set(selectedOrder?.colorSizeBreakdown.filter(row => row.color === color).map(row => row.size))];
  const [grossWeightKg, setGrossWeightKg] = useState(13.9);
  const [netWeightKg, setNetWeightKg] = useState(12.6);
  const [cartonDimensionsCm, setCartonDimensionsCm] = useState('60 x 40 x 30');

  const fetchData = async () => {
    try {
      const token = localStorage.getItem('garment_access_token');
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

      const [setupRes, finRes, ctnRes] = await Promise.all([
        fetch(productionPath(factoryId, 'setup'), { headers }).then(r => r.json()),
        fetch(productionPath(factoryId, 'finishing'), { headers }).then(r => r.json()),
        fetch(productionPath(factoryId, 'packing'), { headers }).then(r => r.json())
      ]);

      if (setupRes.success) setSetup(setupRes.data);
      if (finRes.success) setBatches(finRes.data);
      if (ctnRes.success) setCartons(ctnRes.data);
    } catch (err) {
      console.error('Failed to load finishing/packing data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [factoryId]);

  const handleAdvanceStage = async (batchId: string, stage: string) => {
    try {
      const token = localStorage.getItem('garment_access_token');
      const res = await fetch(productionPath(factoryId, `finishing/${batchId}/stage`), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ stage, quantity: 50 })
      });

      const json = await res.json();
      if (json.success) {
        fetchData();
      } else {
        alert(json.error?.message || 'Failed to advance stage');
      }
    } catch (err) {
      console.error('Error advancing stage', err);
    }
  };

  const handlePackCarton = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const token = localStorage.getItem('garment_access_token');
      const res = await fetch(productionPath(factoryId, 'packing'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          cartonNumber,
          poNumber,
          buyerPo: buyerPo || undefined,
          color,
          sizeRatio: Object.fromEntries(sizes.map(size => [size, sizeRatio[size] ?? 0])),
          grossWeightKg: Number(grossWeightKg),
          netWeightKg: Number(netWeightKg),
          cartonDimensionsCm
        })
      });

      const json = await res.json();
      if (json.success) {
        setShowPackModal(false);
        fetchData();
      } else {
        alert(json.error?.message || 'Failed to pack carton');
      }
    } catch (err) {
      console.error('Error packing carton', err);
    }
  };

  const totalCartons = cartons.length;
  const totalPackedPcs = cartons.reduce((sum, c) => sum + c.totalPcsPerCarton, 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12 text-slate-400">
        <Box className="w-5 h-5 animate-spin mr-2 text-emerald-400" />
        <span>Loading Finishing & Packing registry...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
            <Box className="h-6 w-6 text-emerald-400" />
            Finishing & Export Carton Ratio Packing
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            4-Stage Finishing Pipeline (Trimming, Steam Iron, Metal Detection & Polybag) and Ratio Assortment Carton Auditing.
          </p>
        </div>

        <button
          onClick={() => setShowPackModal(true)}
          disabled={!canPack || !setup.orders.length}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow-lg shadow-emerald-600/20 transition cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" />
          Pack Export Carton
        </button>
      </div>

      {/* Finishing Pipeline Tracker */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-indigo-400" />
            <h2 className="text-base font-bold text-white">4-Stage Garment Finishing Pipeline</h2>
          </div>
          <span className="text-xs text-slate-400">100% Needle Detector Scanned for Safety Compliance</span>
        </div>

        {loading ? (
          <div className="text-center py-8 text-slate-500 text-sm">Loading finishing pipeline...</div>
        ) : (
          <div className="space-y-4">
            {batches.map((batch) => {
              const total = batch.totalReceivedPcs;
              const trimPct = Math.round((batch.threadTrimmedPcs / total) * 100);
              const ironPct = Math.round((batch.steamIronedPcs / total) * 100);
              const metalPct = Math.round((batch.metalDetectedPcs / total) * 100);
              const polyPct = Math.round((batch.polybaggedPcs / total) * 100);

              return (
                <div key={batch.id} className="p-5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="text-base font-bold text-white font-mono">{batch.batchNumber}</span>
                      <span className="px-2 py-0.5 rounded text-[11px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
                        {batch.styleNumber} | {batch.poNumber}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">
                      Total Received: <strong className="text-white font-mono text-sm">{total.toLocaleString()} pcs</strong> | Defect Rejections: <strong className="text-rose-400 font-mono">{batch.rejectedPcs} pcs</strong>
                    </div>
                  </div>

                  {/* 4 Pipeline Stages */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* Stage 1: Thread Trimming */}
                    <div className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-300 font-semibold">1. Thread Trimming</span>
                        <span className="font-mono text-emerald-400 font-bold">{trimPct}%</span>
                      </div>
                      <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div className="bg-indigo-500 h-full rounded-full" style={{ width: `${trimPct}%` }} />
                      </div>
                      <div className="flex justify-between items-center text-[11px] text-slate-400">
                        <span>{batch.threadTrimmedPcs} / {total} pcs</span>
                        <button 
                          onClick={() => handleAdvanceStage(batch.id, 'threadTrimmedPcs')}
                          disabled={!canFinish}
                          className="text-indigo-400 hover:text-indigo-300 cursor-pointer font-semibold"
                        >
                          +50 pcs
                        </button>
                      </div>
                    </div>

                    {/* Stage 2: Steam Iron Press */}
                    <div className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-300 font-semibold">2. Steam Pressing</span>
                        <span className="font-mono text-emerald-400 font-bold">{ironPct}%</span>
                      </div>
                      <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div className="bg-indigo-500 h-full rounded-full" style={{ width: `${ironPct}%` }} />
                      </div>
                      <div className="flex justify-between items-center text-[11px] text-slate-400">
                        <span>{batch.steamIronedPcs} / {total} pcs</span>
                        <button 
                          onClick={() => handleAdvanceStage(batch.id, 'steamIronedPcs')}
                          disabled={!canFinish}
                          className="text-indigo-400 hover:text-indigo-300 cursor-pointer font-semibold"
                        >
                          +50 pcs
                        </button>
                      </div>
                    </div>

                    {/* Stage 3: Metal Detector Audit */}
                    <div className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-300 font-semibold flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3 text-emerald-400" />
                          3. Metal Detection
                        </span>
                        <span className="font-mono text-emerald-400 font-bold">{metalPct}%</span>
                      </div>
                      <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${metalPct}%` }} />
                      </div>
                      <div className="flex justify-between items-center text-[11px] text-slate-400">
                        <span>{batch.metalDetectedPcs} / {total} pcs</span>
                        <button 
                          onClick={() => handleAdvanceStage(batch.id, 'metalDetectedPcs')}
                          disabled={!canFinish}
                          className="text-emerald-400 hover:text-emerald-300 cursor-pointer font-semibold"
                        >
                          +50 pcs
                        </button>
                      </div>
                    </div>

                    {/* Stage 4: Polybagging */}
                    <div className="p-3 bg-slate-800/40 rounded-xl border border-slate-800 space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-300 font-semibold">4. Polybag & Tag</span>
                        <span className="font-mono text-emerald-400 font-bold">{polyPct}%</span>
                      </div>
                      <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${polyPct}%` }} />
                      </div>
                      <div className="flex justify-between items-center text-[11px] text-slate-400">
                        <span>{batch.polybaggedPcs} / {total} pcs</span>
                        <button 
                          onClick={() => handleAdvanceStage(batch.id, 'polybaggedPcs')}
                          disabled={!canFinish}
                          className="text-emerald-400 hover:text-emerald-300 cursor-pointer font-semibold"
                        >
                          +50 pcs
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Export Carton Ratio Packing Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden shadow-xl space-y-3">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Export Carton Ratio Packing Registry</h2>
          </div>
          <span className="text-xs text-slate-400 font-mono">
            Packed: {totalCartons} Cartons ({totalPackedPcs} pcs)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] font-semibold tracking-wider">
              <tr>
                <th className="p-3">Carton No.</th>
                <th className="p-3">Style & Buyer PO</th>
                <th className="p-3">Size Ratio Breakdown</th>
                <th className="p-3 text-right">Total Pcs</th>
                <th className="p-3 text-right">Weight (Gross/Net)</th>
                <th className="p-3">Dimensions & CBM</th>
                <th className="p-3">Barcode</th>
                <th className="p-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {cartons.map((ctn) => (
                <tr key={ctn.id} className="hover:bg-slate-800/30 transition">
                  <td className="p-3">
                    <span className="font-mono font-bold text-white text-sm">{ctn.cartonNumber}</span>
                    <div className="text-[10px] text-slate-500">{new Date(ctn.packedAt).toLocaleDateString()}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-semibold text-white">{ctn.styleNumber}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{ctn.buyerPo} | {ctn.color}</div>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {Object.entries(ctn.sizeRatio).map(([sz, qty]) => (
                        <span key={sz} className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono border border-slate-700/60">
                          {sz}: <strong className="text-emerald-400">{qty}</strong>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="p-3 text-right font-mono font-bold text-sm text-white">
                    {ctn.totalPcsPerCarton} pcs
                  </td>
                  <td className="p-3 text-right font-mono">
                    <div className="text-white font-bold">{ctn.grossWeightKg} KG</div>
                    <div className="text-slate-400 text-[10px]">{ctn.netWeightKg} KG Net</div>
                  </td>
                  <td className="p-3">
                    <div className="text-slate-300 font-mono">{ctn.cartonDimensionsCm} cm</div>
                    <div className="text-slate-500 text-[10px] font-mono">{ctn.cbm} CBM</div>
                  </td>
                  <td className="p-3 font-mono text-slate-400 text-[11px]">
                    {ctn.barcode}
                  </td>
                  <td className="p-3 text-center">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      READY FOR SHIPMENT
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Pack Export Carton */}
      {showPackModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl relative space-y-4">
            <button onClick={() => setShowPackModal(false)} className="absolute right-4 top-4 text-slate-400 hover:text-white">
              <X className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
              <Box className="h-6 w-6 text-emerald-400" />
              <div>
                <h2 className="text-lg font-bold text-white">Pack Export Carton (Ratio Assortment)</h2>
                <p className="text-xs text-slate-400">Record solid or ratio pack with weight scale audit</p>
              </div>
            </div>

            <form onSubmit={handlePackCarton} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-300">Carton Number</label>
                  <input
                    type="text"
                    required
                    value={cartonNumber}
                    onChange={(e) => setCartonNumber(e.target.value)}
                    className="mt-1 w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-300">Buyer PO Number</label>
                  <input
                    type="text"
                    required
                    value={buyerPo}
                    onChange={(e) => setBuyerPo(e.target.value)}
                    className="mt-1 w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-300">Internal PO
                  <select required value={poNumber} onChange={e => { setPoNumber(e.target.value); setColor(''); setSizeRatio({}); }}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                    <option value="">Select a buyer PO</option>
                    {setup.orders.map(order => <option key={order.id} value={order.poNumber}>{order.poNumber} · {order.styleNumber}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-300">Color
                  <select required value={color} onChange={e => { setColor(e.target.value); setSizeRatio({}); }}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
                    <option value="">Select a color</option>
                    {colors.map(value => <option key={value}>{value}</option>)}
                  </select>
                </label>
              </div>
              {sizes.length > 0 && <fieldset className="grid grid-cols-3 gap-2 text-xs text-slate-300">
                <legend className="mb-1 font-semibold">Pieces per size</legend>
                {sizes.map(size => <label key={size}>{size}
                  <input type="number" min={0} step={1} value={sizeRatio[size] ?? 0}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-white"
                    onChange={e => setSizeRatio(current => ({ ...current, [size]: Number(e.target.value) }))} />
                </label>)}
              </fieldset>}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-300">Gross Wt (KG)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={grossWeightKg}
                    onChange={(e) => setGrossWeightKg(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-300">Net Wt (KG)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={netWeightKg}
                    onChange={(e) => setNetWeightKg(Number(e.target.value))}
                    className="mt-1 w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-300">Dimensions (cm)</label>
                  <input
                    type="text"
                    value={cartonDimensionsCm}
                    onChange={(e) => setCartonDimensionsCm(e.target.value)}
                    className="mt-1 w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowPackModal(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-lg shadow cursor-pointer"
                >
                  Save carton
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
