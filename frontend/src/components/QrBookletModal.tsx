import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  QrCode,
  Printer,
  Copy,
  Check,
  Calendar,
  Share2,
  ShieldCheck,
  Edit3,
  Tag,
} from 'lucide-react';
import { Vehicle, MaintenancePlan, ServiceRecord } from '../types';
import { generateQrUrl, downloadIcsReminder } from '../utils/qrcodeHelper';
import { useModalA11y } from '../utils/useModalA11y';

interface QrBookletModalProps {
  isOpen: boolean;
  onClose: () => void;
  vehicle: Vehicle;
  reminders: MaintenancePlan[];
  records?: ServiceRecord[];
}

const TO_TAG_PRESETS = ['ТО-0', 'ТО-1', 'ТО-2', 'ТО-3', 'ТО-4', 'ТО-5', 'ТО-6', 'Вне ТО'];

const formatStickerDate = (isoDate: string): string => {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (match) {
    return `${match[3]}.${match[2]}.${match[1]}`;
  }
  const d = new Date(isoDate);
  return isNaN(d.getTime()) ? isoDate : d.toLocaleDateString('ru-RU');
};

const suggestNextToTag = (lastTag?: string | null): string => {
  if (!lastTag) return '';
  const trimmed = lastTag.trim();
  const numMatch = /^(ТО|TO)[\s-]?(\d+)$/i.exec(trimmed);
  if (numMatch) {
    return `ТО-${parseInt(numMatch[2], 10) + 1}`;
  }
  return trimmed;
};

export const QrBookletModal: React.FC<QrBookletModalProps> = ({
  isOpen,
  onClose,
  vehicle,
  reminders,
  records = [],
}) => {
  useModalA11y({ isOpen, onClose });

  const [activeTab, setActiveTab] = useState<'qr' | 'sticker'>('sticker');
  const [stickerTemplate, setStickerTemplate] = useState<'dealer' | 'compact'>('dealer');
  const [isBwMode, setIsBwMode] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);

  // Helper to strictly exclude transmission / gearbox / axle / ATF oils
  const isTransmission = (str: string) => {
    const s = (str || '').toLowerCase();
    return (
      s.includes('кпп') ||
      s.includes('акпп') ||
      s.includes('мкпп') ||
      s.includes('коробк') ||
      s.includes('трансмис') ||
      s.includes('вариатор') ||
      s.includes('cvt') ||
      s.includes('atf') ||
      s.includes('редуктор') ||
      s.includes('раздатк') ||
      s.includes('мост') ||
      s.includes('гур') ||
      s.includes('75w') ||
      s.includes('80w') ||
      s.includes('85w')
    );
  };

  // Helper to strictly identify MOTOR / ENGINE oil (ДВС)
  const isMotorOil = (str: string) => {
    const s = (str || '').toLowerCase();
    if (isTransmission(s)) return false;
    return (
      s.includes('двс') ||
      s.includes('моторн') ||
      s.includes('двигател') ||
      s.includes('то-') ||
      s.includes('масло') ||
      s.includes('0w') ||
      s.includes('5w') ||
      s.includes('10w')
    );
  };

  // 1. Detect latest real ENGINE oil change from records
  const latestOilRecord = useMemo(() => {
    if (!records || records.length === 0) return null;
    const sorted = [...records].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    const engineRecord = sorted.find((r) => {
      const t = (r.title || '').toLowerCase();
      const d = (r.description || '').toLowerCase();
      if (isTransmission(t) || isTransmission(d)) return false;

      const hasMotorOilItem = r.items?.some(
        (it) => isMotorOil(it.name) || (it.category === 'oil' && !isTransmission(it.name))
      );

      return (
        t.includes('моторн') ||
        t.includes('двс') ||
        t.includes('то-') ||
        (t.includes('масло') && !isTransmission(t)) ||
        (d.includes('масло') && !isTransmission(d)) ||
        hasMotorOilItem
      );
    });

    return engineRecord || null;
  }, [records]);

  // Extract specifically ENGINE oil item from the latest record
  const latestOilItem = useMemo(() => {
    if (!latestOilRecord?.items) return null;
    return (
      latestOilRecord.items.find(
        (it) =>
          !isTransmission(it.name) &&
          (it.name.toLowerCase().includes('мотор') ||
            it.name.toLowerCase().includes('двс') ||
            it.name.toLowerCase().includes('0w') ||
            it.name.toLowerCase().includes('5w') ||
            it.name.toLowerCase().includes('10w') ||
            it.category === 'oil')
      ) ||
      latestOilRecord.items.find(
        (it) => !isTransmission(it.name) && it.name.toLowerCase().includes('масло')
      ) ||
      null
    );
  }, [latestOilRecord]);

  // 2. Detect ENGINE oil reminder plan (strictly exclude transmission/gearbox)
  const oilReminder = useMemo(() => {
    const explicitEngine = reminders.find((r) => {
      const t = (r.title || '').toLowerCase();
      return !isTransmission(t) && (t.includes('моторн') || t.includes('двс') || t.includes('двигател'));
    });
    if (explicitEngine) return explicitEngine;

    const generalEngine = reminders.find((r) => {
      const t = (r.title || '').toLowerCase();
      return !isTransmission(t) && (t.includes('масло') || t.includes('то-') || r.category === 'oil');
    });
    if (generalEngine) return generalEngine;

    return reminders.find((r) => !isTransmission(r.title || '')) || reminders[0];
  }, [reminders]);

  const defaultIntervalKm = oilReminder?.interval_distance || 7500;
  const defaultIntervalHours = oilReminder?.interval_hours || 250;
  const defaultIntervalMonths = oilReminder?.interval_months || 12;

  const prevServiceOdo = useMemo(() => {
    if (latestOilRecord?.odometer && latestOilRecord.odometer > 0) {
      return latestOilRecord.odometer;
    }
    if (oilReminder?.last_service_odometer && oilReminder.last_service_odometer > 0) {
      return oilReminder.last_service_odometer;
    }
    return 0;
  }, [latestOilRecord, oilReminder]);

  const initialNextOdo = useMemo(() => {
    let baseOdo = 0;
    if (prevServiceOdo > 0) {
      baseOdo = prevServiceOdo;
    } else if (vehicle.starting_odometer && vehicle.starting_odometer > 0) {
      baseOdo = vehicle.starting_odometer;
    } else {
      baseOdo = vehicle.current_odometer;
    }
    return baseOdo + defaultIntervalKm;
  }, [prevServiceOdo, defaultIntervalKm, vehicle.starting_odometer, vehicle.current_odometer]);

  const initialNextHours = useMemo(() => {
    let baseHours = 0;
    if (latestOilRecord?.engine_hours && latestOilRecord.engine_hours > 0) {
      baseHours = latestOilRecord.engine_hours;
    } else if (oilReminder?.last_service_hours && oilReminder.last_service_hours > 0) {
      baseHours = oilReminder.last_service_hours;
    } else {
      baseHours = vehicle.current_engine_hours || 0;
    }
    return baseHours + defaultIntervalHours;
  }, [latestOilRecord, oilReminder, defaultIntervalHours, vehicle.current_engine_hours]);

  const initialNextDate = useMemo(() => {
    let baseDate = new Date();
    if (latestOilRecord?.date) {
      const d = new Date(latestOilRecord.date);
      if (!isNaN(d.getTime())) baseDate = d;
    } else if (oilReminder?.last_service_date) {
      const d = new Date(oilReminder.last_service_date);
      if (!isNaN(d.getTime())) baseDate = d;
    }

    const targetDate = new Date(baseDate);
    targetDate.setMonth(targetDate.getMonth() + defaultIntervalMonths);
    return targetDate.toISOString().split('T')[0];
  }, [latestOilRecord, oilReminder, defaultIntervalMonths]);

  const initialOilSpec = useMemo(() => {
    if (latestOilItem?.brand && latestOilItem?.name) {
      const brandLower = latestOilItem.brand.toLowerCase();
      if (latestOilItem.name.toLowerCase().includes(brandLower)) {
        return latestOilItem.name;
      }
      return `${latestOilItem.brand} ${latestOilItem.name}`;
    }
    if (latestOilItem?.name) return latestOilItem.name;
    if (oilReminder?.brand && oilReminder?.spec) {
      return `${oilReminder.brand} ${oilReminder.spec}`;
    }
    if (oilReminder?.brand) return oilReminder.brand;
    if (oilReminder?.spec) return oilReminder.spec;
    if (vehicle.oil_spec) return vehicle.oil_spec;
    if (vehicle.engine) return `По мануалу (${vehicle.engine})`;
    return 'По регламенту ТО';
  }, [latestOilItem, oilReminder, vehicle.oil_spec, vehicle.engine]);

  const initialToTag = useMemo(() => {
    return suggestNextToTag(latestOilRecord?.to_tag);
  }, [latestOilRecord]);

  const nearestOtherReminder = useMemo(() => {
    const others = reminders.filter((r) => r.id !== oilReminder?.id);
    if (others.length === 0) return null;
    return others.sort((a, b) => (a.remaining_distance || 999999) - (b.remaining_distance || 999999))[0];
  }, [reminders, oilReminder]);

  // Interactive Editable States
  const [customToTag, setCustomToTag] = useState<string>(initialToTag);
  const [customNextOdo, setCustomNextOdo] = useState<number>(initialNextOdo);
  const [customNextHours, setCustomNextHours] = useState<number>(initialNextHours);
  const [customNextDate, setCustomNextDate] = useState<string>(initialNextDate);
  const [customOilSpec, setCustomOilSpec] = useState<string>(initialOilSpec);
  const [customServiceCenter, setCustomServiceCenter] = useState<string>(
    latestOilRecord?.store || 'Автосервис / СТО'
  );
  const [showHours, setShowHours] = useState<boolean>(Boolean(vehicle.track_engine_hours));
  const [showNearestReminder, setShowNearestReminder] = useState<boolean>(true);
  const [isEditingSticker, setIsEditingSticker] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setCustomToTag(initialToTag);
      setCustomNextOdo(initialNextOdo);
      setCustomNextHours(initialNextHours);
      setCustomNextDate(initialNextDate);
      setCustomOilSpec(initialOilSpec);
      setCustomServiceCenter(latestOilRecord?.store || 'Автосервис / СТО');
      setShowHours(Boolean(vehicle.track_engine_hours));
    }
  }, [
    isOpen,
    initialToTag,
    initialNextOdo,
    initialNextHours,
    initialNextDate,
    initialOilSpec,
    latestOilRecord,
    vehicle.track_engine_hours,
  ]);

  if (!isOpen) return null;

  const shareUrl = `${window.location.origin}/?vehicle=${vehicle.id}`;
  const qrSvgUrl = generateQrUrl(shareUrl, 300);

  const badgeLabel = customToTag.trim() || 'ТО';
  const distanceUnit = vehicle.distance_unit || 'km';
  const formattedOdo = Math.round(customNextOdo || 0).toLocaleString('ru-RU');
  const formattedHours = Math.round(customNextHours || 0).toLocaleString('ru-RU');
  const formattedDate = formatStickerDate(customNextDate);
  const formattedCurrentOdo = Math.round(vehicle.current_odometer || 0).toLocaleString('ru-RU');
  const formattedPrevOdo = prevServiceOdo > 0 ? Math.round(prevServiceOdo).toLocaleString('ru-RU') : null;
  const printWidthMm = stickerTemplate === 'compact' ? '90mm' : '95mm';

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Электронная сервисная книжка — ${vehicle.make} ${vehicle.model}`,
          text: `История обслуживания, пробег и регламенты ТО автомобиля ${vehicle.make} ${vehicle.model}:`,
          url: shareUrl,
        });
      } catch {
        // User cancelled share
      }
    } else {
      handleCopyLink();
    }
  };

  const handleAddToCalendar = () => {
    const targetDate = new Date(customNextDate);

    downloadIcsReminder({
      title: `${badgeLabel}: ${oilReminder ? oilReminder.title : 'Замена моторного масла и фильтров'}`,
      carName: `${vehicle.make} ${vehicle.model}`,
      licensePlate: vehicle.license_plate,
      targetDate,
      odometerTarget: customNextOdo,
      distanceUnit,
      oilSpec: customOilSpec,
      bookletUrl: shareUrl,
    });
  };

  const handlePrintSticker = () => {
    window.print();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-booklet-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
    >
      {/* Dedicated Print Stylesheet for Sticker (Strict 1-Page Exact-Color Output) */}
      <style>{`
        @media print {
          @page {
            size: auto;
            margin: 0mm;
          }
          html, body {
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: hidden !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden !important;
          }
          #printable-service-sticker, #printable-service-sticker * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #printable-service-sticker {
            position: absolute !important;
            left: 50% !important;
            top: 10mm !important;
            transform: translateX(-50%) !important;
            width: ${printWidthMm} !important;
            max-width: ${printWidthMm} !important;
            margin: 0 !important;
            box-shadow: none !important;
            border: 1.5px solid #0f172a !important;
            page-break-before: avoid !important;
            page-break-after: avoid !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl transition-colors max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-dark-750 bg-slate-50 dark:bg-dark-900/60 flex-shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-brand-500/10 text-brand-500 flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h2 id="qr-booklet-title" className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Сервисная бирка и QR-код ТО
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {vehicle.make} {vehicle.model} {vehicle.license_plate ? `(${vehicle.license_plate})` : ''}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Закрыть"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-dark-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="p-3 bg-slate-100 dark:bg-dark-900/40 border-b border-slate-200 dark:border-dark-750 flex items-center justify-center gap-2">
          <button
            onClick={() => setActiveTab('sticker')}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'sticker'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/20'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            🏷️ Наклейка под капот
          </button>
          <button
            onClick={() => setActiveTab('qr')}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'qr'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/20'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            📱 QR-код книжки
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {activeTab === 'sticker' ? (
            <div className="space-y-4">
              {/* Template & Print Color Switchers */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="flex-1 flex items-center gap-1 p-1 bg-slate-100 dark:bg-dark-900 rounded-xl border border-slate-200 dark:border-dark-750 text-xs">
                  <button
                    type="button"
                    onClick={() => setStickerTemplate('dealer')}
                    className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition-all flex items-center justify-center space-x-1.5 ${
                      stickerTemplate === 'dealer'
                        ? 'bg-white dark:bg-dark-800 text-brand-600 dark:text-brand-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Сервисная карта</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStickerTemplate('compact')}
                    className={`flex-1 py-1.5 px-2 rounded-lg font-bold transition-all flex items-center justify-center space-x-1.5 ${
                      stickerTemplate === 'compact'
                        ? 'bg-white dark:bg-dark-800 text-brand-600 dark:text-brand-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>Компактная</span>
                  </button>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-dark-900 rounded-xl border border-slate-200 dark:border-dark-750 text-xs flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsBwMode(false)}
                    className={`py-1.5 px-2.5 rounded-lg font-bold transition-all ${
                      !isBwMode
                        ? 'bg-white dark:bg-dark-800 text-brand-600 dark:text-brand-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Цвет
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBwMode(true)}
                    className={`py-1.5 px-2.5 rounded-lg font-bold transition-all ${
                      isBwMode
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Ч/Б
                  </button>
                </div>
              </div>

              {/* Sticker Customizer Bar */}
              <div className="bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center space-x-1.5">
                    <Edit3 className="w-3.5 h-3.5 text-brand-500" />
                    <span>Параметры бирки</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsEditingSticker(!isEditingSticker)}
                    className="text-[11px] text-brand-600 dark:text-brand-400 font-bold hover:underline"
                  >
                    {isEditingSticker ? 'Свернуть' : 'Настроить значения'}
                  </button>
                </div>

                {/* Quick TO Tag Bar always visible */}
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="text"
                    value={customToTag}
                    onChange={(e) => setCustomToTag(e.target.value)}
                    aria-label="Номер ТО"
                    className="w-20 bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 rounded-lg px-2 py-1 text-xs font-mono font-black text-brand-600 dark:text-brand-400 focus:outline-none focus:border-brand-500"
                  />
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none flex-1 min-w-0">
                    {TO_TAG_PRESETS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setCustomToTag(customToTag === tag ? '' : tag)}
                        className={`text-[10.5px] font-bold px-2 py-1 rounded-lg border transition-all flex-shrink-0 whitespace-nowrap ${
                          customToTag === tag
                            ? 'bg-brand-500 text-white border-brand-500'
                            : 'bg-white dark:bg-dark-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-dark-700 hover:bg-slate-100 dark:hover:bg-dark-750'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                {isEditingSticker && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs animate-fadeIn">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Следующий пробег ({distanceUnit})
                      </label>
                      <input
                        type="number"
                        value={customNextOdo}
                        onChange={(e) => setCustomNextOdo(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 rounded-lg px-2.5 py-1.5 font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Дата следующего ТО
                      </label>
                      <input
                        type="date"
                        value={customNextDate}
                        onChange={(e) => setCustomNextDate(e.target.value)}
                        className="w-full bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 rounded-lg px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Следующие моточасы (м/ч)
                      </label>
                      <input
                        type="number"
                        value={customNextHours}
                        onChange={(e) => setCustomNextHours(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 rounded-lg px-2.5 py-1.5 font-mono font-bold text-cyan-600 dark:text-cyan-400 focus:outline-none focus:border-brand-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Автосервис / СТО / Мастер
                      </label>
                      <input
                        type="text"
                        value={customServiceCenter}
                        onChange={(e) => setCustomServiceCenter(e.target.value)}
                        className="w-full bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 rounded-lg px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                        Масло и спецификация
                      </label>
                      <input
                        type="text"
                        value={customOilSpec}
                        onChange={(e) => setCustomOilSpec(e.target.value)}
                        className="w-full bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 rounded-lg px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                      />
                    </div>

                    <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
                      <label className="inline-flex items-center space-x-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showHours}
                          onChange={(e) => setShowHours(e.target.checked)}
                          className="rounded border-slate-300 text-brand-500 focus:ring-0"
                        />
                        <span>Показывать моточасы</span>
                      </label>

                      {stickerTemplate === 'dealer' && nearestOtherReminder && (
                        <label className="inline-flex items-center space-x-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showNearestReminder}
                            onChange={(e) => setShowNearestReminder(e.target.checked)}
                            className="rounded border-slate-300 text-brand-500 focus:ring-0"
                          />
                          <span>Показывать ближайший регламент</span>
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* ========================================================================= */}
              {/* OPTION 1: REDESIGNED DEALER SERVICE CARD (95 x 62 mm)                     */}
              {/* ========================================================================= */}
              {stickerTemplate === 'dealer' ? (
                <div className="p-2 flex justify-center">
                  <div
                    id="printable-service-sticker"
                    className="bg-white text-slate-900 rounded-2xl border-[1.5px] border-slate-900 shadow-lg w-full max-w-[430px] font-sans overflow-hidden"
                  >
                    {/* Top Accent Bar */}
                    <div
                      className={`h-2 ${
                        isBwMode
                          ? 'bg-slate-900'
                          : 'bg-gradient-to-r from-slate-900 via-blue-700 to-sky-600'
                      }`}
                    />

                    {/* Header */}
                    <div className="px-4 pt-3 pb-2.5 flex items-start justify-between gap-3 border-b-2 border-slate-900">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`font-black text-base font-mono tabular-nums px-2.5 py-1.5 rounded-lg leading-none flex-shrink-0 tracking-tight ${
                            isBwMode ? 'bg-slate-900 text-white' : 'bg-blue-700 text-white'
                          }`}
                        >
                          {badgeLabel}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9.5px] font-black uppercase tracking-[0.12em] text-slate-500 leading-none">
                            Сервисная карта ТО
                          </div>
                          <div className="text-[15px] font-black text-slate-900 leading-tight mt-1 truncate">
                            {vehicle.make} {vehicle.model}{' '}
                            {vehicle.year ? (
                              <span className="text-slate-500 font-bold text-xs">{vehicle.year}</span>
                            ) : null}
                          </div>
                          <div className="text-[10.5px] font-semibold text-slate-500 truncate mt-0.5">
                            {customServiceCenter}
                            {formattedPrevOdo ? ` · пред. ТО: ${formattedPrevOdo} ${distanceUnit}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex-shrink-0 text-right">
                        {vehicle.license_plate && (
                          <div className="font-mono tabular-nums text-[11px] font-black px-2 py-0.5 rounded border-[1.5px] border-slate-900 bg-slate-50 tracking-wider leading-tight">
                            {vehicle.license_plate}
                          </div>
                        )}
                        <div className="text-[9.5px] font-semibold text-slate-500 mt-1 font-mono tabular-nums whitespace-nowrap">
                          сейчас {formattedCurrentOdo} {distanceUnit}
                        </div>
                      </div>
                    </div>

                    {/* Core 3-Metric Strip */}
                    <div className="px-4 pt-3 pb-2.5 space-y-2.5">
                      <div className="text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-slate-500 leading-none">
                        Следующее обслуживание (что наступит раньше)
                      </div>

                      <div className={`grid gap-2 ${showHours ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        <div
                          className={`rounded-xl px-2 py-2 text-center border-[1.5px] ${
                            isBwMode
                              ? 'bg-slate-50 border-slate-900'
                              : 'bg-blue-50 border-blue-300'
                          }`}
                        >
                          <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                            Пробег
                          </div>
                          <div
                            className={`font-mono tabular-nums text-[16px] sm:text-[17px] font-black leading-tight mt-0.5 whitespace-nowrap ${
                              isBwMode ? 'text-slate-900' : 'text-blue-700'
                            }`}
                          >
                            {formattedOdo}
                          </div>
                          <div className="text-[9px] font-bold text-slate-500 leading-none mt-0.5">
                            {distanceUnit}
                          </div>
                        </div>

                        {showHours && (
                          <div
                            className={`rounded-xl px-2 py-2 text-center border-[1.5px] ${
                              isBwMode
                                ? 'bg-slate-50 border-slate-900'
                                : 'bg-cyan-50 border-cyan-300'
                            }`}
                          >
                            <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                              Моточасы
                            </div>
                            <div
                              className={`font-mono tabular-nums text-[16px] sm:text-[17px] font-black leading-tight mt-0.5 whitespace-nowrap ${
                                isBwMode ? 'text-slate-900' : 'text-cyan-700'
                              }`}
                            >
                              {formattedHours}
                            </div>
                            <div className="text-[9px] font-bold text-slate-500 leading-none mt-0.5">
                              м/ч
                            </div>
                          </div>
                        )}

                        <div
                          className={`rounded-xl px-2 py-2 text-center border-[1.5px] ${
                            isBwMode
                              ? 'bg-slate-50 border-slate-900'
                              : 'bg-slate-50 border-slate-400'
                          }`}
                        >
                          <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                            До даты
                          </div>
                          <div className="font-mono tabular-nums text-[13.5px] sm:text-[14.5px] font-black text-slate-900 leading-tight mt-1 whitespace-nowrap">
                            {formattedDate}
                          </div>
                          <div className="text-[9px] font-bold text-slate-500 leading-none mt-1">
                            календарно
                          </div>
                        </div>
                      </div>

                      {/* Full-width Oil Box (NO truncate!) */}
                      <div
                        className={`rounded-xl px-3 py-2 border ${
                          isBwMode
                            ? 'bg-white border-slate-900'
                            : 'bg-slate-50 border-slate-300'
                        }`}
                      >
                        <div className="text-[9px] font-extrabold uppercase tracking-[0.1em] text-slate-500">
                          Залитое масло / спецификация
                        </div>
                        <div className="text-[12.5px] sm:text-[13px] font-extrabold text-slate-900 leading-snug mt-0.5 break-words">
                          {customOilSpec || 'По регламенту ТО'}
                        </div>
                      </div>

                      {/* Nearest Other Reminder Strip */}
                      {showNearestReminder && nearestOtherReminder && (
                        <div
                          className={`rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] border ${
                            isBwMode
                              ? 'bg-slate-100 border-slate-500 text-slate-900'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                          }`}
                        >
                          <span className="font-bold truncate">
                            Ближайший регламент: {nearestOtherReminder.title}
                          </span>
                          <span className="font-mono tabular-nums font-black whitespace-nowrap">
                            {Math.round(
                              (nearestOtherReminder.last_service_odometer || vehicle.current_odometer) +
                                (nearestOtherReminder.interval_distance || 15000)
                            ).toLocaleString('ru-RU')}{' '}
                            {distanceUnit}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Footer with QR */}
                    <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[11px] font-extrabold text-slate-900">
                          Онлайн сервисная книжка
                        </div>
                        <div className="text-[9.5px] text-slate-500 leading-snug">
                          Наведите камеру телефона, чтобы открыть полную историю ТО, заправок и шин.
                        </div>
                      </div>
                      <div className="w-[62px] h-[62px] flex-shrink-0 bg-white border-[1.5px] border-slate-900 rounded-lg p-1 flex items-center justify-center">
                        <img src={qrSvgUrl} alt="QR" className="w-full h-full object-contain" />
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* ========================================================================= */
                /* OPTION 2: REDESIGNED COMPACT STICKER (90 x 50 mm)                         */
                /* ========================================================================= */
                <div className="p-2 flex justify-center">
                  <div
                    id="printable-service-sticker"
                    className="bg-white text-slate-900 rounded-xl border-[1.5px] border-slate-900 shadow-md overflow-hidden w-full max-w-[396px] font-sans"
                  >
                    {/* Dark Contrast Header */}
                    <div className="bg-slate-900 text-white px-3.5 py-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-xs font-black px-2 py-0.5 rounded font-mono tabular-nums tracking-wide whitespace-nowrap flex-shrink-0 ${
                            isBwMode ? 'bg-white text-slate-900' : 'bg-blue-600 text-white'
                          }`}
                        >
                          {badgeLabel}
                        </span>
                        <span className="text-xs font-extrabold tracking-tight truncate uppercase">
                          {vehicle.make} {vehicle.model}
                        </span>
                      </div>
                      {vehicle.license_plate && (
                        <span className="font-mono tabular-nums text-[11px] font-black px-2 py-0.5 rounded bg-white text-slate-900 border border-slate-300 whitespace-nowrap tracking-wider flex-shrink-0">
                          {vehicle.license_plate}
                        </span>
                      )}
                    </div>

                    {/* 3 Equal Large KPI Strip */}
                    <div className="px-3.5 pt-2.5 pb-2">
                      <div className={`grid gap-1.5 ${showHours ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        <div
                          className={`rounded-lg px-2 py-1.5 text-center border ${
                            isBwMode
                              ? 'bg-slate-50 border-slate-900'
                              : 'bg-blue-50 border-blue-200'
                          }`}
                        >
                          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                            Пробег
                          </div>
                          <div
                            className={`font-mono tabular-nums text-[14.5px] font-black leading-tight mt-0.5 whitespace-nowrap ${
                              isBwMode ? 'text-slate-900' : 'text-blue-700'
                            }`}
                          >
                            {formattedOdo}
                            <span className="text-[9.5px] font-bold ml-0.5">{distanceUnit}</span>
                          </div>
                        </div>

                        {showHours && (
                          <div
                            className={`rounded-lg px-2 py-1.5 text-center border ${
                              isBwMode
                                ? 'bg-slate-50 border-slate-900'
                                : 'bg-cyan-50 border-cyan-200'
                            }`}
                          >
                            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                              Моточасы
                            </div>
                            <div
                              className={`font-mono tabular-nums text-[14.5px] font-black leading-tight mt-0.5 whitespace-nowrap ${
                                isBwMode ? 'text-slate-900' : 'text-cyan-700'
                              }`}
                            >
                              {formattedHours}
                              <span className="text-[9.5px] font-bold ml-0.5">м/ч</span>
                            </div>
                          </div>
                        )}

                        <div
                          className={`rounded-lg px-2 py-1.5 text-center border ${
                            isBwMode
                              ? 'bg-slate-50 border-slate-900'
                              : 'bg-slate-50 border-slate-300'
                          }`}
                        >
                          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                            До даты
                          </div>
                          <div className="font-mono tabular-nums text-[13px] font-black text-slate-900 leading-tight mt-0.5 whitespace-nowrap">
                            {formattedDate}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Full-width Oil Name (NO truncate!) + QR */}
                    <div className="px-3.5 pb-2.5 flex items-stretch gap-2.5">
                      <div
                        className={`flex-1 min-w-0 rounded-lg px-2.5 py-1.5 flex flex-col justify-between border ${
                          isBwMode
                            ? 'bg-white border-slate-900'
                            : 'bg-slate-50 border-slate-300'
                        }`}
                      >
                        <div>
                          <div className="text-[8.5px] font-extrabold uppercase tracking-wider text-slate-500 leading-none">
                            Масло ДВС и спецификация
                          </div>
                          <div className="text-[11.5px] font-extrabold text-slate-900 leading-[1.28] mt-1 break-words">
                            {customOilSpec || 'По регламенту ТО'}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[9px] text-slate-500 font-semibold mt-1 pt-1 border-t border-slate-200">
                          <span className="truncate">СТО: {customServiceCenter}</span>
                          <span className="whitespace-nowrap ml-2">AutoTracker</span>
                        </div>
                      </div>

                      <div className="w-[68px] h-[68px] flex-shrink-0 self-center bg-white border-[1.5px] border-slate-900 rounded-lg p-1 flex items-center justify-center">
                        <img src={qrSvgUrl} alt="QR" className="w-full h-full object-contain" />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Print CTA */}
              <div className="flex items-center justify-between gap-3 pt-2">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Формат {stickerTemplate === 'compact' ? '90×50 мм' : '95×62 мм'} · подходит для самоклеящейся бумаги и термопринтера.
                </p>
                <button
                  type="button"
                  onClick={handlePrintSticker}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-blue-600/25 transition-all flex-shrink-0"
                >
                  <Printer className="w-4 h-4" />
                  <span>Печать</span>
                </button>
              </div>
            </div>
          ) : (
            /* ========================================================================= */
            /* QR TAB                                                                    */
            /* ========================================================================= */
            <div className="space-y-4 text-center">
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-inner w-56 h-56 mx-auto flex items-center justify-center">
                <img
                  src={qrSvgUrl}
                  alt={`QR-код для ${vehicle.make} ${vehicle.model}`}
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Отсканируйте камерой телефона
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                  QR-код мгновенно открывает электронную сервисную книжку автомобиля со всей историей обслуживания, заменами масла и остатком шин.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  onClick={handleCopyLink}
                  className="flex items-center justify-center space-x-2 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-dark-800 hover:bg-slate-200 dark:hover:bg-dark-750 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-dark-700 transition-all active:scale-95 shadow-sm"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4 text-brand-500" />}
                  <span>{copied ? 'Ссылка скопирована!' : 'Скопировать ссылку'}</span>
                </button>

                <button
                  onClick={handleShare}
                  className="flex items-center justify-center space-x-2 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-dark-800 hover:bg-slate-200 dark:hover:bg-dark-750 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-dark-700 transition-all active:scale-95 shadow-sm"
                >
                  <Share2 className="w-4 h-4 text-blue-500" />
                  <span>Поделиться</span>
                </button>
              </div>

              <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/15 to-brand-500/10 border border-amber-500/25 rounded-2xl p-3.5 text-left flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center space-x-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Напоминание о замене масла</span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    Добавить событие следующего ТО ({formattedOdo} {distanceUnit}) в календарь смартфона (Apple / Google / Outlook)
                  </div>
                </div>

                <button
                  onClick={handleAddToCalendar}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-amber-500/25 flex-shrink-0 flex items-center space-x-1"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>В календарь (.ics)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
