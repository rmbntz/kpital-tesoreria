import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useSystemConfig } from '../../context/SystemConfigContext';
import { cashService } from '../../services/cashService';
import type { Category, CreateMovementInput, MovementType } from '../../types/cash';
import { getCasillaColorStyle, getCasillaIcon } from '../../utils/casillaStyle';
import { formatCurrency, formatWithSymbol, toUsdByRate } from '../../utils/format';
import { handleFormEnterAsTab } from '../../utils/enterAsTab';
import { prepareReceiptAttachment } from '../../utils/imageCompression';
import { serializeReceiptPaths } from '../../utils/receiptPaths';
import { ConfirmOperationModal } from '../ui/ConfirmOperationModal';
import { CasillaBadge, TypeBadge } from '../ui/Badge';

interface MovementModalProps {
  open: boolean;
  initialType: MovementType;
  categories: Category[];
  exchangeRate: number;
  canEditCategories: boolean;
  onClose: () => void;
  onSubmit: (input: CreateMovementInput) => Promise<void>;
  onOpenCategoryManager: () => void;
}

interface PendingReceipt {
  id: string;
  file: File;
  isPdf: boolean;
  previewUrl: string | null;
}

export function MovementModal({
  open,
  initialType,
  categories,
  exchangeRate,
  canEditCategories,
  onClose,
  onSubmit,
  onOpenCategoryManager,
}: MovementModalProps) {
  const { role } = useAuth();
  const { activeCasillas, getCurrencyByCode, simulatedRole } = useSystemConfig();
  const effectiveRole = simulatedRole ?? role;

  const [type, setType] = useState<MovementType>(initialType);
  const [casillaId, setCasillaId] = useState<string>('');
  const [amountRaw, setAmountRaw] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [thirdParty, setThirdParty] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [pendingReceipts, setPendingReceipts] = useState<PendingReceipt[]>([]);
  const [showPickerMenu, setShowPickerMenu] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const selectableCasillas = useMemo(() => {
    if (effectiveRole === 'ADMIN' || type === 'ENTRADA') return activeCasillas;
    return activeCasillas.filter((c) => c.operadorPuedeSacar);
  }, [activeCasillas, effectiveRole, type]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive && c.id !== 'cat-ajuste-arqueo' && c.id !== 'cat-traslado'),
    [categories]
  );

  useEffect(() => {
    if (open) {
      setType(initialType);
      setAmountRaw('');
      setThirdParty('');
      setReference('');
      setNote('');
      setPendingReceipts((prev) => {
        prev.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
        return [];
      });
      setShowPickerMenu(false);
      setConfirmOpen(false);
      setError(null);

      const defaultCat =
        activeCategories.find((c) => c.suggestedType === initialType) ?? activeCategories[0];
      setCategoryId(defaultCat?.id ?? '');
    }
  }, [open, initialType]);

  useEffect(() => {
    if (!open) return;
    if (!selectableCasillas.some((c) => c.id === casillaId)) {
      setCasillaId(selectableCasillas[0]?.id ?? '');
    }
  }, [open, selectableCasillas, casillaId]);

  useEffect(() => {
    if (!open) return;
    const current = activeCategories.find((c) => c.id === categoryId);
    if (current?.suggestedType && current.suggestedType !== type) {
      const match = activeCategories.find((c) => c.suggestedType === type);
      if (match) setCategoryId(match.id);
    }
  }, [type]);

  if (!open) return null;

  const selectedCasilla = selectableCasillas.find((c) => c.id === casillaId);
  const selectedCurrency = getCurrencyByCode(selectedCasilla?.monedaCodigo);
  const currencySymbol = selectedCurrency?.simbolo ?? '$';
  const currencyCode = selectedCasilla?.monedaCodigo ?? 'USD';
  const currencyRate =
    currencyCode === 'VES'
      ? exchangeRate
      : selectedCurrency?.tasaPorUsd ?? 1;

  const parsedAmount = Number(amountRaw.replace(',', '.'));
  const usdPreview =
    Number.isFinite(parsedAmount) && parsedAmount > 0 && currencyCode !== 'USD'
      ? toUsdByRate(parsedAmount, currencyCode, currencyRate)
      : null;

  const handleFilesSelected = (fileList: FileList | null) => {
    setShowPickerMenu(false);
    if (!fileList || fileList.length === 0) return;

    const added: PendingReceipt[] = [];
    for (const file of Array.from(fileList)) {
      const isPdf = file.type === 'application/pdf';
      const isImage = file.type.startsWith('image/');
      if (!isPdf && !isImage) {
        setError('Solo se permiten imágenes (JPG, PNG, WebP) o PDF.');
        continue;
      }
      if (isPdf && file.size > 5 * 1024 * 1024) {
        setError(`El PDF "${file.name}" supera el límite de 5 MB.`);
        continue;
      }
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        isPdf,
        previewUrl: isImage ? URL.createObjectURL(file) : null,
      });
    }

    if (added.length > 0) {
      setError(null);
      setPendingReceipts((prev) => [...prev, ...added]);
    }
  };

  const removeReceipt = (id: string) => {
    setPendingReceipts((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedCasilla) {
      setError('No hay una casilla disponible para este tipo de movimiento.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Ingresa un monto válido mayor a 0.');
      return;
    }
    if (!categoryId) {
      setError('Selecciona una categoría.');
      return;
    }
    if (!thirdParty.trim()) {
      setError(
        type === 'ENTRADA'
          ? 'Indica quién entrega el dinero.'
          : 'Indica quién recibe el dinero.'
      );
      return;
    }

    setConfirmOpen(true);
  };

  const executeSubmit = async () => {
    if (!selectedCasilla) return;
    setError(null);
    setSubmitting(true);
    try {
      let receiptPath: string | undefined;
      if (pendingReceipts.length > 0) {
        const uploadedPaths: string[] = [];
        for (const item of pendingReceipts) {
          const prepared = await prepareReceiptAttachment(item.file);
          uploadedPaths.push(
            await cashService.uploadReceipt(
              prepared.blob,
              prepared.contentType,
              prepared.extension
            )
          );
        }
        receiptPath = serializeReceiptPaths(uploadedPaths);
      }

      await onSubmit({
        type,
        amount: parsedAmount,
        casillaId: selectedCasilla.id,
        categoryId,
        thirdParty: thirdParty.trim(),
        reference: reference.trim() || undefined,
        note: note.trim(),
        receiptPath,
      });
      setConfirmOpen(false);
      onClose();
    } catch (err) {
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : 'No se pudo guardar el movimiento.');
    } finally {
      setSubmitting(false);
    }
  };

  const isIn = type === 'ENTRADA';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-modal-in flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                isIn ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF1F2] text-[#E11D48]'
              }`}
            >
              {isIn ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isIn ? 'Registrar Entrada' : 'Registrar Salida'}
              </h2>
              <p className="text-xs text-slate-500">El saldo se actualiza en tiempo real</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          onKeyDown={handleFormEnterAsTab}
          className="overflow-y-auto px-6 py-5 space-y-4"
        >
          {/* Type switch */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F8FAFC] p-1 border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setType('ENTRADA')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition-all ${
                isIn ? 'bg-[#059669] text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <ArrowDownLeft className="h-4 w-4" />
              Entrada
            </button>
            <button
              type="button"
              onClick={() => setType('SALIDA')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition-all ${
                !isIn ? 'bg-[#E11D48] text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              Salida
            </button>
          </div>

          {/* Dynamic Casilla selector */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Casilla y Moneda
            </label>
            {selectableCasillas.length === 0 ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
                No tienes casillas habilitadas para registrar {isIn ? 'entradas' : 'salidas'}.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {selectableCasillas.map((cas) => {
                  const selected = cas.id === casillaId;
                  const Icon = getCasillaIcon(cas.icono);
                  const style = getCasillaColorStyle(cas.color);
                  return (
                    <button
                      key={cas.id}
                      type="button"
                      onClick={() => setCasillaId(cas.id)}
                      className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-all ${
                        selected
                          ? style.selectedRing
                          : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="truncate max-w-full text-xs font-semibold leading-tight">
                        {cas.nombre}
                      </span>
                      <span className="text-[10px] font-bold opacity-65">
                        {cas.monedaCodigo}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Amount */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="mov-amount" className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Monto ({currencyCode})
              </label>
              {usdPreview !== null && (
                <span className="text-xs font-medium text-[#008575] tabular-nums">
                  ≈ {formatCurrency(usdPreview, 'USD')} eq.
                </span>
              )}
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400">
                {currencySymbol}
              </span>
              <input
                id="mov-amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amountRaw}
                onChange={(e) => {
                  if (/^[0-9]*[.,]?[0-9]{0,2}$/.test(e.target.value)) setAmountRaw(e.target.value);
                }}
                autoFocus
                className="w-full rounded-xl border border-[#E2E8F0] bg-white py-3 pl-16 pr-4 text-2xl font-bold tracking-tight text-slate-900 tabular-nums placeholder:text-slate-300 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
              />
            </div>
          </div>

          {/* Category */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="mov-category" className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Categoría
              </label>
              {canEditCategories && (
                <button
                  type="button"
                  onClick={onOpenCategoryManager}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#008575] hover:underline"
                >
                  <Settings2 className="h-3 w-3" />
                  Editar catálogo
                </button>
              )}
            </div>
            <select
              id="mov-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
            >
              {activeCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          {/* Third Party + Reference */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mov-third" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                {isIn ? 'Quién entrega *' : 'Quién recibe *'}
              </label>
              <input
                id="mov-third"
                type="text"
                placeholder={isIn ? 'Cliente o responsable' : 'Proveedor o beneficiario'}
                value={thirdParty}
                onChange={(e) => setThirdParty(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
              />
            </div>

            <div>
              <label htmlFor="mov-ref" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Referencia <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                id="mov-ref"
                type="text"
                placeholder="Ej. FAC-042"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
              />
            </div>
          </div>

          {/* Note */}
          <div>
            <label htmlFor="mov-note" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Nota / Motivo
            </label>
            <textarea
              id="mov-note"
              rows={2}
              placeholder="Detalle breve del movimiento..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-none rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
            />
          </div>

          {/* Receipts */}
          <div className="space-y-2">
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => handleFilesSelected(e.target.files)} />
            <input ref={galleryInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => handleFilesSelected(e.target.files)} />
            <input ref={pdfInputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => handleFilesSelected(e.target.files)} />

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Comprobantes <span className="font-normal text-slate-400">(opcional)</span>
              </span>
              <button
                type="button"
                onClick={() => setShowPickerMenu((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#99E0D7] hover:bg-[#E6F7F5] hover:text-[#008575]"
              >
                <Paperclip className="h-3.5 w-3.5" />
                Adjuntar
                <Plus className="h-3 w-3" />
              </button>
            </div>

            {showPickerMenu && (
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                <button type="button" onClick={() => cameraInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-lg bg-white py-2 text-[11px] font-semibold text-slate-700 hover:bg-[#E6F7F5]">
                  <Camera className="h-4 w-4 text-[#008575]" />
                  Cámara
                </button>
                <button type="button" onClick={() => galleryInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-lg bg-white py-2 text-[11px] font-semibold text-slate-700 hover:bg-[#E6F7F5]">
                  <ImageIcon className="h-4 w-4 text-sky-600" />
                  Fotos
                </button>
                <button type="button" onClick={() => pdfInputRef.current?.click()} className="flex flex-col items-center gap-1 rounded-lg bg-white py-2 text-[11px] font-semibold text-slate-700 hover:bg-[#E6F7F5]">
                  <FileText className="h-4 w-4 text-rose-600" />
                  PDF
                </button>
              </div>
            )}

            {pendingReceipts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingReceipts.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs">
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt="preview" className="h-7 w-7 rounded object-cover" />
                    ) : (
                      <FileText className="h-4 w-4 text-rose-500" />
                    )}
                    <span className="max-w-[120px] truncate text-slate-700">{item.file.name}</span>
                    <button type="button" onClick={() => removeReceipt(item.id)} className="text-slate-400 hover:text-rose-500">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E2E8F0] px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedCasilla}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60 ${
                isIn ? 'bg-[#00B19D] hover:bg-[#009B89]' : 'bg-[#E11D48] hover:bg-[#BE123C]'
              }`}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isIn ? 'Guardar Entrada' : 'Guardar Salida'}
            </button>
          </div>
        </form>
      </div>

      <ConfirmOperationModal
        open={confirmOpen}
        title={isIn ? 'Confirmar registro de Entrada' : 'Confirmar registro de Salida'}
        tone={isIn ? 'emerald' : 'rose'}
        isSubmitting={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={executeSubmit}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
          <TypeBadge type={type} />
          {selectedCasilla && (
            <CasillaBadge
              label={selectedCasilla.nombre}
              icon={selectedCasilla.icono}
              color={selectedCasilla.color}
            />
          )}
        </div>

        <div className="py-1 text-center">
          <p className={`text-2xl font-extrabold tabular-nums ${isIn ? 'text-[#059669]' : 'text-[#E11D48]'}`}>
            {isIn ? '+' : '-'}
            {formatWithSymbol(parsedAmount || 0, currencySymbol)}
          </p>
          {usdPreview !== null && (
            <p className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
              ≈ {formatCurrency(usdPreview, 'USD')} eq.
            </p>
          )}
        </div>

        <div className="space-y-1.5 border-t border-[#E2E8F0] pt-2.5">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Categoría</span>
            <strong className="text-slate-900">
              {activeCategories.find((c) => c.id === categoryId)?.name ?? '—'}
            </strong>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{isIn ? 'Entrega' : 'Recibe'}</span>
            <strong className="truncate text-slate-900">{thirdParty.trim()}</strong>
          </div>
          {reference.trim() && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Referencia</span>
              <strong className="text-slate-900">{reference.trim()}</strong>
            </div>
          )}
          {note.trim() && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Nota</span>
              <span className="text-right font-medium text-slate-700">{note.trim()}</span>
            </div>
          )}
          {pendingReceipts.length > 0 && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Comprobantes</span>
              <strong className="text-[#008575]">{pendingReceipts.length} adjunto(s)</strong>
            </div>
          )}
        </div>
      </ConfirmOperationModal>
    </div>
  );
}
