import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  FileText,
  Paperclip,
  Upload,
  Trash2,
  Eye,
  Download,
  Image as ImageIcon,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { DocumentAttachment, DocumentNote, Vehicle } from '../types';
import { api } from '../services/api';
import { useModalA11y } from '../utils/useModalA11y';
import {
  DocumentAttachmentViewer,
  formatFileSize,
  isImageAttachment,
} from './DocumentAttachmentViewer';

interface DocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<DocumentNote>) => Promise<DocumentNote | void>;
  onAttachmentsChanged?: () => Promise<void>;
  doc?: DocumentNote | null;
  vehicle: Vehicle;
}

const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf';
const MAX_SIZE_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXT_REGEX = /\.(jpe?g|png|webp|pdf)$/i;

export const DocumentModal: React.FC<DocumentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onAttachmentsChanged,
  doc,
  vehicle,
}) => {
  useModalA11y({ isOpen, onClose });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    title: '',
    doc_type: 'insurance',
    company: '',
    document_number: '',
    price: 0,
    issue_date: new Date().toISOString().split('T')[0],
    expiration_date: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    file_url: '',
    notes: '',
  });

  const [existingAttachments, setExistingAttachments] = useState<DocumentAttachment[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [deletingAttId, setDeletingAttId] = useState<number | null>(null);
  const [viewingAttachment, setViewingAttachment] = useState<DocumentAttachment | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (doc) {
      setFormData({
        title: doc.title,
        doc_type: doc.doc_type,
        company: doc.company || '',
        document_number: doc.document_number || '',
        price: doc.price || 0,
        issue_date: doc.issue_date ? doc.issue_date.split('T')[0] : '',
        expiration_date: doc.expiration_date ? doc.expiration_date.split('T')[0] : '',
        file_url: doc.file_url || '',
        notes: doc.notes || '',
      });
      setExistingAttachments(doc.attachments ? [...doc.attachments] : []);
    } else {
      setFormData({
        title: 'Полис ОСАГО',
        doc_type: 'insurance',
        company: '',
        document_number: '',
        price: 0,
        issue_date: new Date().toISOString().split('T')[0],
        expiration_date: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        file_url: '',
        notes: '',
      });
      setExistingAttachments([]);
    }
    setPendingFiles([]);
    setUploadStatus(null);
    setViewingAttachment(null);
  }, [doc, isOpen, vehicle]);

  if (!isOpen) return null;

  const addFiles = (fileList: FileList | File[]) => {
    const valid: File[] = [];
    const errors: string[] = [];
    Array.from(fileList).forEach((file) => {
      if (!ALLOWED_EXT_REGEX.test(file.name)) {
        errors.push(`«${file.name}»: поддерживаются только JPG, PNG, WEBP и PDF`);
        return;
      }
      if (file.size > MAX_SIZE_BYTES) {
        errors.push(`«${file.name}»: превышает лимит 15 МБ`);
        return;
      }
      if (file.size === 0) {
        errors.push(`«${file.name}»: пустой файл`);
        return;
      }
      valid.push(file);
    });
    if (errors.length > 0) {
      alert(errors.join('\n'));
    }
    if (valid.length > 0) {
      setPendingFiles((prev) => [...prev, ...valid]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  };

  const removePendingFile = (idx: number) => {
    setPendingFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleDeleteExisting = async (att: DocumentAttachment) => {
    if (!doc) return;
    if (!window.confirm(`Удалить файл «${att.file_name}»?`)) return;
    setDeletingAttId(att.id);
    try {
      await api.deleteDocumentAttachment(doc.id, att.id);
      setExistingAttachments((prev) => prev.filter((item) => item.id !== att.id));
      if (onAttachmentsChanged) {
        await onAttachmentsChanged();
      }
    } catch (err: any) {
      alert(err?.message || 'Ошибка удаления файла');
    } finally {
      setDeletingAttId(null);
    }
  };

  const handleDownloadExisting = async (att: DocumentAttachment) => {
    if (!doc) return;
    try {
      const { blob } = await api.fetchDocumentAttachmentBlob(doc.id, att.id, true);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = att.file_name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      alert(err?.message || 'Ошибка скачивания файла');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setUploadStatus(null);
    try {
      const saved = await onSave({
        ...formData,
        price: parseFloat(String(formData.price)) || 0,
        issue_date: formData.issue_date ? new Date(formData.issue_date).toISOString() : undefined,
        expiration_date: formData.expiration_date ? new Date(formData.expiration_date).toISOString() : undefined,
      });

      const targetDocId = (saved && typeof saved === 'object' ? saved.id : undefined) || doc?.id;
      if (pendingFiles.length > 0 && targetDocId) {
        const failed: string[] = [];
        for (let i = 0; i < pendingFiles.length; i++) {
          const f = pendingFiles[i];
          setUploadStatus(`Загрузка файла ${i + 1} из ${pendingFiles.length}: ${f.name}`);
          try {
            await api.uploadDocumentAttachment(targetDocId, f);
          } catch (err: any) {
            failed.push(`${f.name}: ${err?.message || 'ошибка'}`);
          }
        }
        if (onAttachmentsChanged) {
          await onAttachmentsChanged();
        }
        if (failed.length > 0) {
          alert(`Документ сохранён, но не удалось загрузить часть файлов:\n${failed.join('\n')}`);
        }
      }

      onClose();
    } catch (err: any) {
      alert(err?.message || 'Ошибка при сохранении документа');
    } finally {
      setLoading(false);
      setUploadStatus(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="document-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-fadeIn"
    >
      <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl transition-colors">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-dark-750">
          <div className="flex items-center space-x-2">
            <FileText className="w-5 h-5 text-brand-500" />
            <h2 id="document-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
              {doc ? 'Редактировать документ' : 'Добавить документ / Срок'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-dark-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Тип документа *
              </label>
              <select
                value={formData.doc_type}
                onChange={(e) => setFormData({ ...formData, doc_type: e.target.value })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-brand-500 font-semibold"
              >
                <option value="insurance">🛡️ Страховка (ОСАГО / КАСКО)</option>
                <option value="inspection">📋 Техосмотр / Диагност. карта</option>
                <option value="registration">🚗 СТС / ПТС</option>
                <option value="warranty">📜 Гарантия / Сервисный договор</option>
                <option value="note">📌 Заметка / Памятка</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Номер документа
              </label>
              <input
                type="text"
                value={formData.document_number}
                onChange={(e) => setFormData({ ...formData, document_number: e.target.value })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:border-brand-500 font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Название документа *
              </label>
              <input
                type="text"
                required
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-brand-500 font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Компания / Кем выдан
              </label>
              <input
                type="text"
                value={formData.company}
                onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Дата выдачи / Начало
              </label>
              <input
                type="date"
                value={formData.issue_date}
                onChange={(e) => setFormData({ ...formData, issue_date: e.target.value })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-brand-500 font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-rose-600 dark:text-rose-400 mb-1">
                Окончание (дедлайн) *
              </label>
              <input
                type="date"
                required
                value={formData.expiration_date}
                onChange={(e) => setFormData({ ...formData, expiration_date: e.target.value })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-rose-300 dark:border-rose-500/40 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-rose-500 font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Стоимость ({vehicle.currency})
              </label>
              <input
                type="number"
                step="any"
                value={formData.price || ''}
                onChange={(e) => setFormData({ ...formData, price: parseFloat(e.target.value) || 0 })}
                className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white font-mono font-semibold focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {/* Private Attachments Section */}
          <div className="space-y-2.5 bg-slate-50 dark:bg-dark-900/70 border border-slate-200 dark:border-dark-750 rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5">
                <Paperclip className="w-3.5 h-3.5 text-brand-500" />
                <span>Файлы и сканы (фото, PDF)</span>
              </label>
              <span className="inline-flex items-center space-x-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="w-3 h-3" />
                <span>Приватно</span>
              </span>
            </div>

            {/* Existing saved attachments */}
            {existingAttachments.length > 0 && (
              <div className="space-y-1.5">
                {existingAttachments.map((att) => {
                  const isImg = isImageAttachment(att);
                  return (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-700 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setViewingAttachment(att)}
                        className="flex items-center space-x-2 min-w-0 flex-1 text-left hover:text-brand-500 transition"
                      >
                        {isImg ? (
                          <ImageIcon className="w-4 h-4 text-sky-500 flex-shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-rose-500 flex-shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {att.file_name}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {formatFileSize(att.file_size)}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center space-x-1 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => setViewingAttachment(att)}
                          title="Просмотреть"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-brand-500 hover:bg-slate-100 dark:hover:bg-dark-800 transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadExisting(att)}
                          title="Скачать"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-brand-500 hover:bg-slate-100 dark:hover:bg-dark-800 transition"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExisting(att)}
                          disabled={deletingAttId === att.id}
                          title="Удалить файл"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition disabled:opacity-40"
                        >
                          {deletingAttId === att.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pending new files queued for upload */}
            {pendingFiles.length > 0 && (
              <div className="space-y-1.5">
                {pendingFiles.map((file, idx) => (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-brand-500/5 border border-brand-500/30 text-xs"
                  >
                    <div className="flex items-center space-x-2 min-w-0">
                      <Upload className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {file.name}
                        </div>
                        <div className="text-[10px] text-brand-600 dark:text-brand-400 font-mono">
                          {formatFileSize(file.size)} · к загрузке
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePendingFile(idx)}
                      aria-label="Убрать файл"
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition flex-shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Dropzone / Upload Trigger */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_TYPES}
              onChange={handleFileInputChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`w-full py-3 px-3 rounded-xl border-2 border-dashed text-center transition flex flex-col items-center justify-center space-y-1 ${
                isDragging
                  ? 'border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-400'
                  : 'border-slate-300 dark:border-dark-700 hover:border-brand-500/60 bg-white dark:bg-dark-850 text-slate-600 dark:text-slate-400'
              }`}
            >
              <Upload className="w-4 h-4 text-brand-500" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Прикрепить фото или PDF
              </span>
              <span className="text-[10px] text-slate-400">
                JPG, PNG, WEBP, PDF · до 15 МБ · можно несколько файлов
              </span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Заметки / Контакты агента
            </label>
            <textarea
              rows={2}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
            />
          </div>

          {uploadStatus && (
            <div className="flex items-center space-x-2 text-xs font-semibold text-brand-600 dark:text-brand-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
              <span className="truncate">{uploadStatus}</span>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-dark-750 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-dark-800 transition-colors"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-brand-500 hover:bg-brand-600 active:scale-95 text-white transition-all shadow-md shadow-brand-500/20 disabled:opacity-50"
            >
              {loading ? 'Сохранение...' : doc ? 'Сохранить изменения' : 'Добавить документ'}
            </button>
          </div>
        </form>
      </div>

      {doc && viewingAttachment && (
        <DocumentAttachmentViewer
          isOpen={Boolean(viewingAttachment)}
          onClose={() => setViewingAttachment(null)}
          docId={doc.id}
          attachment={viewingAttachment}
        />
      )}
    </div>
  );
};
