'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import SectionHeading from '@/components/ui/SectionHeading';
import Modal from '@/components/ui/Modal';
import { useConfirmation } from '@/components/ui/useConfirmation';
import { ADVICE_SEED_LABELS } from '@/utils/tips/autoTips';
import { HIGH_RISK_REFERENCES } from '@/utils/tips/references';
import { HeartPulse, Leaf, Pencil, Plus, Save, Trash2 } from 'lucide-react';

export type AdviceCell = { id: string; indicator_label: string; month: number; content: string };
export type HighAdviceLink = { adviceId: string; referenceId: string };
export type LowTip = { id: string; month: number; monthLabel: string; content: string };
export type LowTipLink = { tipId: string; referenceId: string };
export type TipReference = { id: string; position: number; citation: string };

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/* Brief citation text for the low-risk table and checklist. */
function shortCitation(citation: string): string {
  const bare = citation.replace(/^\[\d+\]\s*/, '');
  return bare.length > 90 ? `${bare.slice(0, 90)}…` : bare;
}

export default function TipsContentLibrary({
  advice,
  highLinks,
  lowTips,
  lowLinks,
  references,
  refsManaged,
}: {
  advice: AdviceCell[];
  highLinks: HighAdviceLink[];
  lowTips: LowTip[];
  lowLinks: LowTipLink[];
  references: TipReference[];
  refsManaged: boolean;
}) {
  const router = useRouter();
  const { confirm, confirmation } = useConfirmation();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [cellRefs, setCellRefs] = useState<string[]>([]);
  const [editingRef, setEditingRef] = useState<number | null>(null);
  const [refDraft, setRefDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lowMonth, setLowMonth] = useState<number | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [tipDraft, setTipDraft] = useState('');
  const [checkedRefs, setCheckedRefs] = useState<string[]>([]);
  const [addedRefs, setAddedRefs] = useState<TipReference[]>([]);
  const [newRefDraft, setNewRefDraft] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [lowError, setLowError] = useState('');

  const labels = useMemo(() => {
    const seen = new Set(advice.map((cell) => cell.indicator_label));
    return [
      ...ADVICE_SEED_LABELS.filter((label) => seen.has(label)),
      ...[...seen].filter((label) => !ADVICE_SEED_LABELS.includes(label)).sort(),
    ];
  }, [advice]);

  const adviceFor = (label: string, month: number) =>
    advice.find((cell) => cell.indicator_label === label && cell.month === month) ?? null;
  const cellFor = (label: string, month: number) => adviceFor(label, month)?.content ?? null;
  const lowFor = (month: number) => lowTips.find((tip) => tip.month === month) ?? null;
  const shownRefs: TipReference[] = references.length
    ? references
    : HIGH_RISK_REFERENCES.map((citation, index) => ({ id: `fallback-${index + 1}`, position: index + 1, citation }));

  /* Reference pool plus citations added during this edit session. */
  const pool = useMemo(() => {
    const seen = new Set(references.map((ref) => ref.id));
    return [...references, ...addedRefs.filter((ref) => !seen.has(ref.id))]
      .sort((a, b) => a.position - b.position);
  }, [references, addedRefs]);

  const refsForTip = (tipId: string | undefined) => {
    if (!tipId) return [] as TipReference[];
    const wanted = new Set(lowLinks.filter((link) => link.tipId === tipId).map((link) => link.referenceId));
    return pool.filter((ref) => wanted.has(ref.id));
  };

  const refsForAdvice = (adviceId: string | undefined) => {
    if (!adviceId) return [] as TipReference[];
    const wanted = new Set(highLinks.filter((link) => link.adviceId === adviceId).map((link) => link.referenceId));
    return pool.filter((ref) => wanted.has(ref.id));
  };

  async function saveRef(position: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/tips/references', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position, citation: refDraft }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Save failed.');
      setEditingRef(null);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function saveCell(label: string, month: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/tips/advice', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ indicatorLabel: label, month, content: draft, referenceIds: cellRefs }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Save failed.');
      setEditing(null);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  function openLowTip(month: number) {
    const tip = lowFor(month);
    setLowMonth(month);
    setLabelDraft(tip?.monthLabel ?? '');
    setTipDraft(tip?.content ?? '');
    setCheckedRefs(tip ? refsForTip(tip.id).map((ref) => ref.id) : []);
    setAddedRefs([]);
    setNewRefDraft('');
    setModalError('');
  }

  function closeLowTip() {
    setLowMonth(null);
    setAddedRefs([]);
    setModalError('');
  }

  function toggleRef(id: string) {
    setCheckedRefs((current) => (current.includes(id) ? current.filter((kept) => kept !== id) : [...current, id]));
  }

  function toggleCellRef(id: string) {
    setCellRefs((current) => (current.includes(id) ? current.filter((kept) => kept !== id) : [...current, id]));
  }

  async function addReference() {
    if (modalBusy || !newRefDraft.trim()) return;
    setModalBusy(true);
    setModalError('');
    try {
      const response = await fetch('/api/tips/references', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ citation: newRefDraft }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Save failed.');
      const created = result.reference as TipReference;
      setAddedRefs((current) => [...current, created]);
      setCheckedRefs((current) => (current.includes(created.id) ? current : [...current, created.id]));
      setNewRefDraft('');
    } catch (failure) {
      setModalError(failure instanceof Error ? failure.message : 'Save failed.');
    } finally {
      setModalBusy(false);
    }
  }

  async function saveLowTip(month: number) {
    if (modalBusy) return;
    setModalBusy(true);
    setModalError('');
    try {
      const response = await fetch('/api/tips/month-tips', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month, monthLabel: labelDraft, content: tipDraft, referenceIds: checkedRefs }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Save failed.');
      closeLowTip();
      router.refresh();
    } catch (failure) {
      setModalError(failure instanceof Error ? failure.message : 'Save failed.');
    } finally {
      setModalBusy(false);
    }
  }

  async function deleteLowTip(month: number) {
    if (busy) return;
    const confirmed = await confirm({
      title: 'Delete health tip?',
      description: `Month ${month}'s low-risk tip and its reference links will be removed. The month slot stays and can be edited again.`,
      confirmText: 'Delete',
    });
    if (!confirmed) return;
    setBusy(true);
    setLowError('');
    try {
      const response = await fetch('/api/tips/month-tips', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Delete failed.');
      router.refresh();
    } catch (failure) {
      setLowError(failure instanceof Error ? failure.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="card p-6">
        <SectionHeading title="Advised sa mga High Risk per Month" icon={HeartPulse} />
        {error && <p role="alert" className="error-message my-3">{error}</p>}
        {advice.length === 0 ? (
          <p className="text-sm text-neutral-500">Advice content is unavailable until the content update is applied.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <caption className="sr-only">High-risk advice per indicator and pregnancy month</caption>
              <thead>
                <tr>
                  <th scope="col">Risk Indicator</th>
                  {MONTHS.map((month) => <th key={month} scope="col">Month {month}</th>)}
                </tr>
              </thead>
              <tbody>
                {labels.map((label) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {MONTHS.map((month) => {
                      const key = `${label}:${month}`;
                      const cell = adviceFor(label, month);
                      const content = cellFor(label, month);
                      const linked = refsForAdvice(cell?.id);
                      return (
                        <td key={month} className="min-w-48 align-top">
                          {editing === key ? (
                            <div className="space-y-2">
                              <textarea
                                aria-label={`Advice for ${label}, month ${month}`}
                                className="form-textarea w-full"
                                rows={4}
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                              />
                              {refsManaged ? (
                                <fieldset>
                                  <legend className="form-label">References</legend>
                                  <div className="space-y-1">
                                    {pool.map((ref) => (
                                      <label key={ref.id} className="flex items-start gap-2 text-xs">
                                        <input type="checkbox" checked={cellRefs.includes(ref.id)} onChange={() => toggleCellRef(ref.id)} />
                                        <span>[{ref.position}] {shortCitation(ref.citation)}</span>
                                      </label>
                                    ))}
                                  </div>
                                </fieldset>
                              ) : (
                                <p className="text-xs text-neutral-500">References are unavailable until the content update is applied.</p>
                              )}
                              <div className="flex gap-2">
                                <button className="btn-primary" disabled={busy} onClick={() => saveCell(label, month)}>
                                  <Save size={15} aria-hidden="true" />{busy ? 'Saving…' : 'Save'}
                                </button>
                                <button className="btn-secondary" disabled={busy} onClick={() => setEditing(null)}>
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-sm whitespace-pre-wrap">{content ?? '—'}</p>
                              {linked.length > 0 && (
                                <p className="text-xs text-neutral-500">Ref: {linked.map((ref) => `[${ref.position}]`).join(', ')}</p>
                              )}
                              <button
                                className="action-link"
                                aria-label={`Edit advice for ${label}, month ${month}`}
                                onClick={() => { setEditing(key); setDraft(content ?? ''); setCellRefs(linked.map((ref) => ref.id)); setError(''); }}
                              >
                                <Pencil size={15} aria-hidden="true" />Edit
                              </button>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="font-bold text-sm text-neutral-800 mt-6 mb-2">References:</p>
        <div className="rounded-2xl border border-neutral-200 p-4">
          <ol className="space-y-2 text-sm text-neutral-700 list-none pl-0">
            {shownRefs.map((ref) => (
              <li key={ref.position}>
                {editingRef === ref.position ? (
                  <div className="space-y-2">
                    <textarea
                      aria-label={`Reference ${ref.position}`}
                      className="form-textarea w-full"
                      rows={2}
                      value={refDraft}
                      onChange={(e) => setRefDraft(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <button className="btn-primary" disabled={busy} onClick={() => saveRef(ref.position)}>
                        <Save size={15} aria-hidden="true" />{busy ? 'Saving…' : 'Save'}
                      </button>
                      <button className="btn-secondary" disabled={busy} onClick={() => setEditingRef(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <span>{ref.citation}</span>
                    {refsManaged && (
                      <button
                        className="action-link shrink-0"
                        aria-label={`Edit reference ${ref.position}`}
                        onClick={() => { setEditingRef(ref.position); setRefDraft(ref.citation); setError(''); }}
                      >
                        <Pencil size={15} aria-hidden="true" />Edit
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="card p-6">
        <SectionHeading title="Health Tips for Low Risk" icon={Leaf} />
        {lowError && <p role="alert" className="error-message my-3">{lowError}</p>}
        <div className="overflow-x-auto">
          <table className="data-table">
            <caption className="sr-only">Low-risk health tips per pregnancy month</caption>
            <thead>
              <tr>
                <th scope="col">MONTHS</th>
                <th scope="col">Health tips</th>
                <th scope="col">References</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {MONTHS.map((month) => {
                const tip = lowFor(month);
                const linked = refsForTip(tip?.id);
                return (
                  <tr key={month}>
                    <th scope="row">{tip?.monthLabel ?? ''}</th>
                    <td className="whitespace-pre-wrap">{tip?.content ?? '—'}</td>
                    <td>
                      {linked.length === 0 ? '—' : (
                        <ul className="space-y-1 text-sm">
                          {linked.map((ref) => (
                            <li key={ref.id}>[{ref.position}] {shortCitation(ref.citation)}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>
                      <div className="flex gap-2">
                        <button
                          className="action-link"
                          aria-label={`Edit health tip for month ${month}`}
                          onClick={() => openLowTip(month)}
                        >
                          <Pencil size={15} aria-hidden="true" />Edit
                        </button>
                        <button
                          className="action-link"
                          aria-label={`Delete health tip for month ${month}`}
                          disabled={!tip || busy}
                          onClick={() => deleteLowTip(month)}
                        >
                          <Trash2 size={15} aria-hidden="true" />Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        isOpen={lowMonth !== null}
        onClose={closeLowTip}
        title={lowMonth === null ? 'Edit health tip' : `Edit health tip — Month ${lowMonth}`}
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div>
            <label className="form-label" htmlFor="low-tip-month">Months</label>
            <input
              id="low-tip-month"
              className="form-input w-full"
              value={labelDraft}
              maxLength={120}
              onChange={(e) => setLabelDraft(e.target.value)}
              placeholder="Blank until filled in"
            />
          </div>
          <div>
            <label className="form-label" htmlFor="low-tip-content">Health tip</label>
            <textarea
              id="low-tip-content"
              className="form-textarea w-full"
              rows={5}
              value={tipDraft}
              onChange={(e) => setTipDraft(e.target.value)}
            />
          </div>
          <fieldset>
            <legend className="form-label">References</legend>
            {!refsManaged ? (
              <p className="text-sm text-neutral-500">References are unavailable until the content update is applied.</p>
            ) : (
              <div className="space-y-2">
                {pool.map((ref) => (
                  <label key={ref.id} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={checkedRefs.includes(ref.id)} onChange={() => toggleRef(ref.id)} />
                    <span>[{ref.position}] {shortCitation(ref.citation)}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          {refsManaged && (
            <div className="space-y-2">
              <label className="form-label" htmlFor="low-tip-new-ref">Add new reference</label>
              <textarea
                id="low-tip-new-ref"
                className="form-textarea w-full"
                rows={2}
                value={newRefDraft}
                onChange={(e) => setNewRefDraft(e.target.value)}
                placeholder="New citation text"
              />
              <button className="btn-secondary" disabled={modalBusy || !newRefDraft.trim()} onClick={addReference}>
                <Plus size={15} aria-hidden="true" />Add reference
              </button>
            </div>
          )}
          {modalError && <p role="alert" className="error-message">{modalError}</p>}
          <div className="flex gap-2">
            <button
              className="btn-primary"
              disabled={modalBusy || lowMonth === null}
              onClick={() => lowMonth !== null && saveLowTip(lowMonth)}
            >
              <Save size={15} aria-hidden="true" />{modalBusy ? 'Saving…' : 'Save'}
            </button>
            <button className="btn-secondary" disabled={modalBusy} onClick={closeLowTip}>
              Cancel
            </button>
          </div>
        </div>
      </Modal>
      {confirmation}
    </div>
  );
}
