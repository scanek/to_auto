import React, { useEffect, useState } from 'react';
import { X, Download, ExternalLink, Loader2, AlertCircle, FileText } from 'lucide-react';
import { DocumentAttachment } from '../types';
import { api } from '../services/api';
import { useModalA11y } from '../utils/useModalA11y';

interface DocumentAttachmentViewerProps {
  isOpen: boolean;
  onClose: () => void;
  docId: number;
  attachment: DocumentAttachment | null;
}

export const formatFileSize = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
};

export const isImageAttachment = (att: DocumentAttachment): boolean => {
  if (att.content_type && att.content_type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp)$/i.test(att.file_name || '');
};

export const isPdfAttachment = (att: DocumentAttachment): boolean => {
  if (att.content_type === 'application/pdf') return true;
  return /\.pdf$/i.test(att.file_name || '');
};

export const DocumentAttachmentViewer: React.FC<DocumentAttachmentViewerProps> = ({
  isOpen,
  onClose,
  docId,
  attachment,
}) => {
  useModalA11y({ isOpen, onClose });

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !attachment) {
      setObjectUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setObjectUrl(null);

    api
      .fetchDocumentAttachmentBlob(docId, attachment.id, false)
      .then(({ blob }) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err?.message || 'Не удалось загрузить файл');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isOpen, docId, attachment?.id]);

  if (!isOpen || !attachment) return null;

  const isImage = isImageAttachment(attachment);
  const isPdf = isPdfAttachment(attachment);

  const handleDownload = async () => {
    try {
      const { blob } = await api.fetchDocumentAttachmentBlob(docId, attachment.id, true);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.file_name || 'document';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      alert(err?.message || 'Не удалось скачать файл');
    }
  };

  const handleOpenInTab = () => {
    if (objectUrl) {
      window.open(objectUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={attachment.file_name}
      className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-5 bg-black/85 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-900/70 flex-shrink-0">
          <div className="flex items-center space-x-2 min-w-0">
            <FileText className="w-4 h-4 text-brand-500 flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                {attachment.file_name}
              </div>
              <div className="text-[10.5px] text-slate-500 font-mono">
                {formatFileSize(attachment.file_size)}
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 flex-shrink-0">
            {objectUrl && (
              <button
                type="button"
                onClick={handleOpenInTab}
                title="Открыть в новой вкладке"
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-dark-800 hover:bg-slate-200 dark:hover:bg-dark-750 text-slate-700 dark:text-slate-200 flex items-center space-x-1 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Открыть</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-brand-500 hover:bg-brand-600 text-white flex items-center space-x-1 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Скачать</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-dark-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 bg-slate-100 dark:bg-dark-950 flex items-center justify-center overflow-auto p-3">
          {loading ? (
            <div className="flex flex-col items-center space-y-2 text-slate-500">
              <Loader2 className="w-8 h-8 animate-spin text-brand-500" />
              <span className="text-xs font-semibold">Загрузка файла...</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center space-y-2 text-rose-500 text-center max-w-sm">
              <AlertCircle className="w-8 h-8" />
              <span className="text-xs font-semibold">{error}</span>
            </div>
          ) : objectUrl && isImage ? (
            <img
              src={objectUrl}
              alt={attachment.file_name}
              className="max-w-full max-h-full object-contain rounded-lg shadow-md"
            />
          ) : objectUrl && isPdf ? (
            <iframe
              src={objectUrl}
              title={attachment.file_name}
              className="w-full h-full rounded-lg border border-slate-200 dark:border-dark-750 bg-white"
            />
          ) : (
            <div className="text-center space-y-3">
              <FileText className="w-12 h-12 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500">Предпросмотр недоступен для этого формата.</p>
              <button
                type="button"
                onClick={handleDownload}
                className="px-4 py-2 rounded-xl bg-brand-500 text-white text-xs font-bold"
              >
                Скачать файл
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
