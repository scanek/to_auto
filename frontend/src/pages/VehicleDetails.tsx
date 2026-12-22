import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { QuickMileageModal } from '../components/QuickMileageModal';
import { QrBookletModal } from '../components/QrBookletModal';
import { StarLineModal } from '../components/StarLineModal';
import { ConsumablesTab } from '../components/ConsumablesTab';
import { ConsumableModal } from '../components/ConsumableModal';
import { TyreRotationWidget } from '../components/TyreRotationWidget';
import { TyreSwapModal } from '../components/TyreSwapModal';
import { PublicShareModal } from '../components/PublicShareModal';
import { DocumentAttachmentViewer, formatFileSize, isImageAttachment } from '../components/DocumentAttachmentViewer';
import { StoreBadge } from '../components/StoreBadge';
import { PartArticleBadge } from '../components/PartArticleBadge';
import { calculateDailyMileage, getPredictiveDueDate } from '../utils/predictiveMaintenance';
import { BottomNav, MobileNavSection } from '../components/BottomNav';

const KnowledgeBaseTab = React.lazy(() =>
  import('../components/KnowledgeBaseTab').then((m) => ({ default: m.KnowledgeBaseTab }))
);
import { CHANGAN_CS55_PLUS_SCHEDULE } from '../data/factorySchedulesData';
import { parseDotCode } from '../utils/tyreAnalytics';
import { downloadIcsReminder } from '../utils/qrcodeHelper';
import {
  Zap,
  Wrench,
  Fuel,
  CalendarClock,
  RotateCcw,
  Share2,
  BarChart3,
  FileText,
  Plus,
  ArrowLeft,
  Printer,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Satellite,
  BatteryCharging,
  Check,
  Copy,
  Disc,
  ExternalLink,
  FileSpreadsheet,
  ShieldCheck,
  CheckCircle,
  RefreshCw,
  FileJson,
  Download,
  Eye,
  Globe,
  Lock,
  User as UserIcon,
  Search,
  X,
  CircleDot,
  QrCode,
  CalendarPlus,
  Thermometer,
  CreditCard,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Unlock,
  Power,
  Volume2,
  MapPin,
  Signal,
  Navigation,
  Key,
  BookOpen,
  Settings,
  LayoutDashboard,
  History,
  ArrowRight,
  Package,
  Gauge,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Vehicle,
  ServiceRecord,
  FuelLog,
  MaintenancePlan,
  DocumentNote,
  DocumentAttachment,
  VehicleAnalytics,
  TyreSet,
  TyreActivatePayload,
  VehicleConsumable,
} from '../types';
import { api } from '../services/api';
import { localDB } from '../services/localDatabase';
import { notificationService } from '../services/notificationService';
import { ProgressBar } from '../components/ProgressBar';
import { VehicleToolsModal } from '../components/VehicleToolsModal';
import TireIcon from '../components/TireIcon';
import { getConsumableItemIcon } from '../utils/consumableIcons';
import { AppearancePrefs, DEFAULT_TAB_ORDER } from '../utils/appearance';

interface VehicleDetailsProps {
  vehicle: Vehicle;
  isAuthenticated: boolean;
  onBack: () => void;
  onRefreshVehicle: () => Promise<void>;
  onEditVehicle?: () => void;
  onDeleteVehicle?: () => void;
  onOpenServiceModal: (type?: 'service' | 'repair' | 'upgrade', record?: ServiceRecord) => void;
  onOpenFuelModal: (log?: FuelLog) => void;
  onOpenReminderModal: (plan?: MaintenancePlan) => void;
  onOpenDocModal: (doc?: DocumentNote) => void;
  onOpenTyreModal: (tyre?: TyreSet) => void;
  appearance?: AppearancePrefs;
}

export const VehicleDetails: React.FC<VehicleDetailsProps> = ({
  vehicle,
  isAuthenticated,
  onBack,
  onRefreshVehicle,
  onEditVehicle,
  onDeleteVehicle,
  onOpenServiceModal,
  onOpenFuelModal,
  onOpenReminderModal,
  onOpenDocModal,
  onOpenTyreModal,
  appearance,
}) => {
  const [activeTab, setActiveTab] = useState<
    'service' | 'repairs' | 'upgrades' | 'fuel' | 'reminders' | 'analytics' | 'specs' | 'tyres' | 'documents' | 'wiki'
  >('service');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'service' | 'repair' | 'upgrade'>('all');
  const [mobileSection, setMobileSection] = useState<MobileNavSection>('dashboard');

  const handleSelectMobileSection = (section: MobileNavSection) => {
    if (section === 'settings') {
      setIsToolsModalOpen(true);
    } else if (section === 'dashboard') {
      setMobileSection('dashboard');
    } else if (section === 'timeline') {
      window.history.pushState({ section: 'timeline' }, '');
      setMobileSection('timeline');
      if (!['service', 'repairs', 'upgrades', 'fuel'].includes(activeTab)) {
        setActiveTab('service');
      }
    } else if (section === 'analytics') {
      window.history.pushState({ section: 'analytics' }, '');
      setMobileSection('analytics');
      setActiveTab('analytics');
    } else if (section === 'parts') {
      window.history.pushState({ section: 'parts' }, '');
      setMobileSection('parts');
      if (!['specs', 'tyres', 'reminders', 'wiki'].includes(activeTab)) {
        setActiveTab('specs');
      }
    } else {
      window.history.pushState({ section }, '');
      setMobileSection(section);
    }
  };

  const handleOpenMobileSection = (tab: typeof activeTab) => {
    setActiveTab(tab);
    window.history.pushState({ section: tab }, '');
    if (tab === 'analytics') {
      setMobileSection('analytics');
    } else if (['service', 'repairs', 'upgrades', 'fuel'].includes(tab)) {
      setMobileSection('timeline');
    } else {
      setMobileSection('parts');
    }
  };

  const isOwner = isAuthenticated && vehicle.is_owner !== false;
  const isChangan = `${vehicle.make} ${vehicle.model}`.toLowerCase().includes('changan');

  const [serviceRecords, setServiceRecords] = useState<ServiceRecord[]>([]);
  const [expandedRecords, setExpandedRecords] = useState<Record<number, boolean>>({});
  const [fuelLogs, setFuelLogs] = useState<FuelLog[]>([]);
  const [reminders, setReminders] = useState<MaintenancePlan[]>([]);
  const [documents, setDocuments] = useState<DocumentNote[]>([]);
  const [tyres, setTyres] = useState<TyreSet[]>([]);
  const [consumables, setConsumables] = useState<VehicleConsumable[]>([]);
  const [isConsumableModalOpen, setIsConsumableModalOpen] = useState(false);
  const [editingConsumable, setEditingConsumable] = useState<VehicleConsumable | null>(null);
  const [analytics, setAnalytics] = useState<VehicleAnalytics | null>(null);

  const [editingOdometer, setEditingOdometer] = useState(false);
  const [newOdometerVal, setNewOdometerVal] = useState(vehicle.current_odometer);

  const [editingHours, setEditingHours] = useState(false);
  const [newHoursVal, setNewHoursVal] = useState(vehicle.current_engine_hours || 0);

  const [isQuickMileageOpen, setIsQuickMileageOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isPublicShareModalOpen, setIsPublicShareModalOpen] = useState(false);
  const [isStarLineModalOpen, setIsStarLineModalOpen] = useState(false);
  const [isToolsModalOpen, setIsToolsModalOpen] = useState(false);
  const [isSyncingStarLine, setIsSyncingStarLine] = useState(false);
  const [showFuelInLitres, setShowFuelInLitres] = useState(true);
  const [recordsSearchQuery, setRecordsSearchQuery] = useState('');
  const [hideTelematicsPrompt, setHideTelematicsPrompt] = useState<boolean>(() => {
    return localStorage.getItem(`hide_telematics_prompt_${vehicle.id}`) === 'true';
  });
  const [isTelematicsCollapsed, setIsTelematicsCollapsed] = useState<boolean>(() => {
    return localStorage.getItem(`collapse_telematics_${vehicle.id}`) === 'true';
  });
  const [copiedTpmsId, setCopiedTpmsId] = useState<number | null>(null);
  const [expandedTpmsId, setExpandedTpmsId] = useState<number | null>(null);
  const [isRotationWidgetOpen, setIsRotationWidgetOpen] = useState<boolean>(false);
  const [swappingTyre, setSwappingTyre] = useState<TyreSet | null>(null);
  const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
  const [viewingDocAttachment, setViewingDocAttachment] = useState<{ docId: number; attachment: DocumentAttachment } | null>(null);

  // Intercept physical / browser Back Button: returns to car hub instead of exiting the app
  useEffect(() => {
    const onPopState = () => {
      // 1. Close modals if any are open
      if (isSwapModalOpen) { setIsSwapModalOpen(false); setSwappingTyre(null); return; }
      if (isToolsModalOpen) { setIsToolsModalOpen(false); return; }
      if (isQuickMileageOpen) { setIsQuickMileageOpen(false); return; }
      if (isQrModalOpen) { setIsQrModalOpen(false); return; }
      if (isPublicShareModalOpen) { setIsPublicShareModalOpen(false); return; }
      if (isStarLineModalOpen) { setIsStarLineModalOpen(false); return; }
      if (isConsumableModalOpen) { setIsConsumableModalOpen(false); return; }

      // 2. If in a sub-section on mobile, return to the car's dashboard hub
      if (mobileSection !== 'dashboard') {
        setMobileSection('dashboard');
      } else {
        // 3. If already on dashboard, return to garage
        onBack();
      }
    };

    window.addEventListener('popstate', onPopState);

    let backListenerHandle: any = null;
    try {
      if (Capacitor.isPluginAvailable('App')) {
        App.addListener('backButton', () => {
          if (isToolsModalOpen) { setIsToolsModalOpen(false); return; }
          if (isQuickMileageOpen) { setIsQuickMileageOpen(false); return; }
          if (isQrModalOpen) { setIsQrModalOpen(false); return; }
          if (isPublicShareModalOpen) { setIsPublicShareModalOpen(false); return; }
          if (isStarLineModalOpen) { setIsStarLineModalOpen(false); return; }
          if (isConsumableModalOpen) { setIsConsumableModalOpen(false); return; }

          if (mobileSection !== 'dashboard') {
            setMobileSection('dashboard');
          } else {
            onBack();
          }
        }).then((handle) => {
          backListenerHandle = handle;
        }).catch(() => {});
      }
    } catch {
      // fallback
    }

    return () => {
      window.removeEventListener('popstate', onPopState);
      if (backListenerHandle && typeof backListenerHandle.remove === 'function') {
        backListenerHandle.remove();
      }
    };
  }, [
    mobileSection,
    isToolsModalOpen,
    isQuickMileageOpen,
    isQrModalOpen,
    isPublicShareModalOpen,
    isStarLineModalOpen,
    isConsumableModalOpen,
    onBack,
  ]);

  const dailyMileage = useMemo(() => {
    return calculateDailyMileage(vehicle, fuelLogs, serviceRecords);
  }, [vehicle, fuelLogs, serviceRecords]);

  const formatSyncTime = (timestamp?: string | null) => {
    if (!timestamp) return 'Только что';
    try {
      const iso = timestamp.endsWith('Z') || timestamp.includes('+') ? timestamp : `${timestamp}Z`;
      const date = new Date(iso);
      if (isNaN(date.getTime())) return 'Только что';
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Только что';
    }
  };

  const handleSyncStarLine = async () => {
    if (isSyncingStarLine) return;
    setIsSyncingStarLine(true);
    try {
      const res = await api.syncTelematics(vehicle.id);
      if (res.data?.odometer) {
        setNewOdometerVal(res.data.odometer);
      }
      if (res.data?.engine_hours) {
        setNewHoursVal(res.data.engine_hours);
      }
      await onRefreshVehicle();
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Ошибка синхронизации со StarLine');
    } finally {
      setIsSyncingStarLine(false);
    }
  };

  const handleQuickChangeOdometer = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsQuickMileageOpen(true);
  };

  const handleQuickChangeEngineHours = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsQuickMileageOpen(true);
  };

  const handleQuickChangeTankCapacity = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const current = vehicle.fuel_tank_capacity || 55;
    const input = prompt('Укажите объем топливного бака автомобиля (в литрах):', String(current));
    if (input !== null) {
      const val = parseFloat(input.trim().replace(',', '.'));
      if (!isNaN(val) && val > 0) {
        try {
          await api.updateVehicle(vehicle.id, { fuel_tank_capacity: val });
          await onRefreshVehicle();
        } catch (err: any) {
          alert('Ошибка при сохранении объема бака: ' + (err.message || ''));
        }
      }
    }
  };

  const handleExportVehicleBackup = async () => {
    try {
      const cleanName = `${vehicle.make}_${vehicle.model}`.replace(/\s+/g, '_');
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `backup_${cleanName}_${dateStr}.json`;

      if (localDB.isStandalone()) {
        const jsonStr = await localDB.exportVehicleBackup(vehicle.id);
        const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      } else {
        await api.downloadVehicleBackup(vehicle.id, filename);
      }
    } catch (err: any) {
      alert('Ошибка при экспорте бэкапа: ' + (err.message || ''));
    }
  };

  const loadData = async () => {
    try {
      const results = await Promise.allSettled([
        api.getServiceRecords(vehicle.id),
        api.getFuelLogs(vehicle.id),
        api.getReminders(vehicle.id),
        api.getDocuments(vehicle.id),
        api.getAnalytics(vehicle.id),
        api.getTyreSets(vehicle.id),
        api.getConsumables(vehicle.id),
      ]);
      if (results[0].status === 'fulfilled') setServiceRecords(results[0].value);
      if (results[1].status === 'fulfilled') setFuelLogs(results[1].value);
      if (results[2].status === 'fulfilled') setReminders(results[2].value);
      if (results[3].status === 'fulfilled') setDocuments(results[3].value);
      if (results[4].status === 'fulfilled') setAnalytics(results[4].value);
      if (results[5].status === 'fulfilled') setTyres(results[5].value);
      if (results[6].status === 'fulfilled') setConsumables(results[6].value);

      const rem = results[2].status === 'fulfilled' ? results[2].value : [];
      const docs = results[3].status === 'fulfilled' ? results[3].value : [];
      notificationService.checkAndNotifyVehicle(vehicle, rem, docs).catch(() => {});
    } catch (err) {
      console.error('Error loading vehicle data', err);
    }
  };

  const handleSaveConsumable = async (data: Partial<VehicleConsumable>) => {
    if (editingConsumable) {
      await api.updateConsumable(editingConsumable.id, data);
    } else {
      await api.createConsumable(vehicle.id, data);
    }
    await loadData();
  };

  useEffect(() => {
    loadData();
    setNewOdometerVal(vehicle.current_odometer);
    setNewHoursVal(vehicle.current_engine_hours || 0);
  }, [
    vehicle.id,
    vehicle.updated_at,
    vehicle.current_odometer,
    vehicle.current_engine_hours,
    vehicle.total_fuel_cost,
    vehicle.total_service_cost,
    vehicle.total_cost,
  ]);

  const handleUpdateOdometer = async () => {
    try {
      await api.updateVehicle(vehicle.id, { current_odometer: newOdometerVal });
      setEditingOdometer(false);
      await onRefreshVehicle();
      await loadData();
    } catch (err) {
      alert('Ошибка обновления одометра');
    }
  };

  const handleUpdateHours = async () => {
    try {
      await api.updateVehicle(vehicle.id, { current_engine_hours: newHoursVal });
      setEditingHours(false);
      await onRefreshVehicle();
      await loadData();
    } catch (err) {
      alert('Ошибка обновления моточасов');
    }
  };

  const handleMarkReminderDone = async (id: number) => {
    try {
      await api.markReminderDone(id, vehicle.current_odometer, vehicle.current_engine_hours);
      await onRefreshVehicle();
      await loadData();
    } catch (err) {
      alert('Ошибка при отметке напоминания');
    }
  };

  const handleOpenSwapModal = (target: TyreSet) => {
    setSwappingTyre(target);
    setIsSwapModalOpen(true);
  };

  const handleSeasonSwap = (targetSeason: 'summer' | 'winter') => {
    const target = Array.isArray(tyres) ? tyres.find((t) => t?.season === targetSeason) : undefined;
    if (!target) {
      alert(`Комплект ${targetSeason === 'summer' ? 'летних' : 'зимних'} шин еще не добавлен`);
      return;
    }
    handleOpenSwapModal(target);
  };

  const handleConfirmTyreSwap = async (payload: TyreActivatePayload) => {
    if (!swappingTyre) return;
    try {
      await api.activateTyreSet(swappingTyre.id, payload);
      await onRefreshVehicle();
      await loadData();
    } catch (err) {
      console.error(err);
      throw err;
    }
  };

  const handleDeleteService = async (id: number) => {
    if (!confirm('Удалить эту запись?')) return;
    await api.deleteServiceRecord(id);
    await onRefreshVehicle();
    await loadData();
  };

  const handleDeleteFuel = async (id: number) => {
    if (!confirm('Удалить эту заправку?')) return;
    await api.deleteFuelLog(id);
    await onRefreshVehicle();
    await loadData();
  };

  const handleDeleteReminder = async (id: number) => {
    if (!confirm('Удалить это напоминание?')) return;
    await api.deleteReminder(id);
    await onRefreshVehicle();
    await loadData();
  };

  const handleDeleteTyre = async (id: number) => {
    if (!confirm('Удалить этот комплект шин?')) return;
    await api.deleteTyreSet(id);
    await loadData();
  };

  const handleDeleteDoc = async (id: number) => {
    if (!confirm('Удалить этот документ?')) return;
    await api.deleteDocument(id);
    await onRefreshVehicle();
    await loadData();
  };

  // Filter service records safely by tab and service filter
  const baseFilteredServiceRecords = useMemo(() => {
    if (!Array.isArray(serviceRecords)) return [];
    if (activeTab === 'repairs') return serviceRecords.filter((r) => r && r.record_type === 'repair');
    if (activeTab === 'upgrades') return serviceRecords.filter((r) => r && r.record_type === 'upgrade');
    if (serviceFilter === 'all') return serviceRecords;
    return serviceRecords.filter((r) => r && r.record_type === serviceFilter);
  }, [serviceRecords, activeTab, serviceFilter]);

  const displayedServiceRecords = useMemo(() => {
    if (!recordsSearchQuery || !recordsSearchQuery.trim()) return baseFilteredServiceRecords;
    const q = recordsSearchQuery.toLowerCase().trim();
    return baseFilteredServiceRecords.filter((rec) => {
      if (!rec) return false;
      const inTitle = rec.title ? String(rec.title).toLowerCase().includes(q) : false;
      const inTag = rec.to_tag ? String(rec.to_tag).toLowerCase().includes(q) : false;
      const inStore = rec.store ? String(rec.store).toLowerCase().includes(q) : false;
      const inDesc = rec.description ? String(rec.description).toLowerCase().includes(q) : false;
      const inNotes = rec.notes ? String(rec.notes).toLowerCase().includes(q) : false;
      const inItems = Array.isArray(rec.items) ? rec.items.some(
        (it) =>
          (it?.name && String(it.name).toLowerCase().includes(q)) ||
          (it?.brand && String(it.brand).toLowerCase().includes(q)) ||
          (it?.part_number && String(it.part_number).toLowerCase().includes(q)) ||
          (it?.store && String(it.store).toLowerCase().includes(q))
      ) : false;
      return inTitle || inTag || inStore || inDesc || inNotes || inItems;
    });
  }, [baseFilteredServiceRecords, recordsSearchQuery]);

  const activeTyre = Array.isArray(tyres) ? tyres.find((t) => t?.is_active) : undefined;
  const activeInsurances = Array.isArray(documents)
    ? documents.filter((d) => d?.is_active && (d.doc_type === 'insurance' || d.doc_type === 'osago' || d.doc_type === 'kasko'))
    : [];

  const COLORS = ['#0284c7', '#e11d48', '#059669', '#d97706', '#7c3aed', '#0891b2'];

  // Clean Custom Tooltip for Pie Chart
  const CustomPieTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0];
      return (
        <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-700 p-3 rounded-xl shadow-xl text-xs space-y-1">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: data.payload.fill || data.color }} />
            <span className="font-bold text-slate-900 dark:text-white">{data.name}</span>
          </div>
          <div className="font-mono text-sm font-extrabold text-brand-600 dark:text-brand-400">
            {Number(data.value).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Доля: <strong className="text-slate-800 dark:text-slate-200">{data.payload.percentage}%</strong>
          </div>
        </div>
      );
    }
    return null;
  };

  // Clean Custom Tooltip for Bar Chart
  const CustomBarTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const totalMonth = payload.reduce((sum: number, p: any) => sum + (Number(p.value) || 0), 0);
      return (
        <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-700 p-3 rounded-xl shadow-xl text-xs space-y-1.5 min-w-[190px]">
          <div className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-dark-750 pb-1">
            {label}
          </div>
          {payload.map((entry: any, index: number) => {
            if (!entry.value || entry.value === 0) return null;
            return (
              <div key={`item-${index}`} className="flex items-center justify-between space-x-2">
                <span className="flex items-center space-x-1.5 text-slate-600 dark:text-slate-300 text-[11px]">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span>{entry.name}:</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {Number(entry.value).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                </span>
              </div>
            );
          })}
          <div className="pt-1.5 border-t border-slate-100 dark:border-dark-750 flex items-center justify-between font-bold text-xs">
            <span className="text-slate-700 dark:text-slate-300">Итого:</span>
            <span className="text-brand-600 dark:text-brand-400 font-mono">
              {totalMonth.toLocaleString('ru-RU')} {vehicle.currency || '₽'}
            </span>
          </div>
        </div>
      );
    }
    return null;
  };

  const enabledTabsList = useMemo(() => {
    const raw = vehicle.enabled_tabs;
    if (!raw || typeof raw !== 'string') {
      return ['service', 'fuel', 'reminders', 'analytics', 'specs', 'tyres', 'documents', 'wiki'];
    }
    const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
    return list.length > 0 ? list : ['service'];
  }, [vehicle.enabled_tabs]);

  const allNavTabs = [
    { id: 'service', label: 'ТО и работы', shortLabel: 'ТО', icon: Wrench, count: Array.isArray(serviceRecords) ? serviceRecords.length : 0 },
    { id: 'fuel', label: 'Топливо', shortLabel: 'Топливо', icon: Fuel, count: Array.isArray(fuelLogs) ? fuelLogs.length : 0 },
    { id: 'reminders', label: 'Регламент', shortLabel: 'План', icon: CalendarClock, count: Array.isArray(reminders) ? reminders.length : 0 },
    { id: 'analytics', label: 'Аналитика', shortLabel: 'Отчет', icon: BarChart3 },
    { id: 'specs', label: 'Расходники', shortLabel: 'Детали', icon: Package, count: Array.isArray(consumables) ? consumables.length : 0 },
    { id: 'tyres', label: 'Шины', shortLabel: 'Шины', icon: TireIcon, count: Array.isArray(tyres) ? tyres.length : 0 },
    { id: 'documents', label: 'Документы', shortLabel: 'Документы', icon: FileText, count: Array.isArray(documents) ? documents.length : 0 },
    { id: 'wiki', label: 'База знаний', shortLabel: 'Wiki', icon: BookOpen },
  ];

  const effectiveTabOrder = appearance?.tabOrder?.length ? appearance.tabOrder : DEFAULT_TAB_ORDER;
  const desktopLayout = appearance?.desktopLayout || 'top';
  const mobileLayout = appearance?.mobileLayout || 'grid';

  const navTabs = useMemo(() => {
    const filtered = allNavTabs.filter((tab) => enabledTabsList.includes(tab.id));
    return [...filtered].sort((a, b) => {
      const ia = effectiveTabOrder.indexOf(a.id as any);
      const ib = effectiveTabOrder.indexOf(b.id as any);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  }, [allNavTabs, enabledTabsList, effectiveTabOrder]);

  // If currently active tab was hidden by user settings, fallback to first visible tab
  useEffect(() => {
    if (navTabs.length > 0 && !navTabs.some((t) => t.id === activeTab)) {
      setActiveTab(navTabs[0].id as any);
    }
  }, [navTabs, activeTab]);

  const currentTabMeta = useMemo(() => {
    switch (activeTab) {
      case 'service':
      case 'repairs':
      case 'upgrades':
        return {
          title: 'ТО и ремонты',
          icon: <Wrench className="w-4 h-4 text-brand-500" />,
          badge: `${serviceRecords.length}`,
          actionButton: isOwner ? (
            <button
              type="button"
              onClick={() => onOpenServiceModal('service')}
              className="px-2.5 py-1.5 bg-gradient-to-r from-brand-500 to-sky-600 text-white font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Запись</span>
            </button>
          ) : null,
        };
      case 'fuel':
        return {
          title: 'Заправки',
          icon: <Fuel className="w-4 h-4 text-emerald-500" />,
          badge: `${fuelLogs.length}`,
          actionButton: isOwner ? (
            <button
              type="button"
              onClick={() => onOpenFuelModal()}
              className="px-2.5 py-1.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Заправить</span>
            </button>
          ) : null,
        };
      case 'reminders':
        return {
          title: 'Регламент ТО',
          icon: <CalendarClock className="w-4 h-4 text-amber-500" />,
          badge: `${reminders.length}`,
          actionButton: isOwner ? (
            <button
              type="button"
              onClick={() => onOpenReminderModal()}
              className="px-2.5 py-1.5 bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Пункт</span>
            </button>
          ) : null,
        };
      case 'tyres':
        return {
          title: 'Шины и колёса',
          icon: <TireIcon className="w-4 h-4 text-sky-500" />,
          badge: `${tyres.length}`,
          actionButton: isOwner ? (
            <button
              type="button"
              onClick={() => onOpenTyreModal()}
              className="px-2.5 py-1.5 bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Комплект</span>
            </button>
          ) : null,
        };
      case 'specs':
        return {
          title: 'Расходники и ТО',
          icon: <BookOpen className="w-4 h-4 text-amber-500" />,
          badge: `${consumables.length}`,
          actionButton: isOwner ? (
            <button
              type="button"
              onClick={() => {
                setEditingConsumable(null);
                setIsConsumableModalOpen(true);
              }}
              className="px-2.5 py-1.5 bg-gradient-to-r from-amber-500 to-yellow-500 text-white font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Деталь</span>
            </button>
          ) : null,
        };
      case 'analytics':
        return {
          title: 'Аналитика',
          icon: <BarChart3 className="w-4 h-4 text-indigo-500" />,
          badge: null,
          actionButton: (
            <button
              type="button"
              onClick={() => setIsToolsModalOpen(true)}
              className="p-1.5 rounded-xl bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-300 active:scale-95 border border-slate-200 dark:border-dark-700"
              title="Экспорт отчетов"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </button>
          ),
        };
      case 'documents':
        return {
          title: 'Документы',
          icon: <FileText className="w-4 h-4 text-rose-500" />,
          badge: `${documents.length}`,
          actionButton: isOwner ? (
            <button
              type="button"
              onClick={() => onOpenDocModal()}
              className="px-2.5 py-1.5 bg-gradient-to-r from-rose-500 to-pink-600 text-white font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Документ</span>
            </button>
          ) : null,
        };
      case 'wiki':
        return {
          title: 'База знаний Wiki',
          icon: <Zap className="w-4 h-4 text-amber-500" />,
          badge: null,
          actionButton: null,
        };
      default:
        return {
          title: 'Раздел',
          icon: <BookOpen className="w-4 h-4 text-brand-500" />,
          badge: null,
          actionButton: null,
        };
    }
  }, [activeTab, isOwner, serviceRecords.length, fuelLogs.length, reminders.length, tyres.length, consumables.length, documents.length, onOpenServiceModal, onOpenFuelModal, onOpenReminderModal, onOpenTyreModal, onOpenDocModal]);

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 md:pb-8 space-y-4 sm:space-y-6 animate-fadeIn">
      {/* Mobile Sticky Section Header when inside any section (md:hidden) */}
      {mobileSection !== 'dashboard' && (
        <div className="md:hidden sticky top-0 z-30 -mx-2 -mt-4 mb-3 p-3 bg-white/95 dark:bg-[#090d16]/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-[#27354f]/80 shadow-xs flex items-center justify-between gap-2 transition-all">
          <button
            type="button"
            onClick={() => setMobileSection('dashboard')}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-dark-800 dark:hover:bg-dark-750 text-slate-700 dark:text-slate-200 font-bold text-xs active:scale-95 transition shadow-xs flex-shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>В меню</span>
          </button>

          <div className="flex items-center space-x-1.5 min-w-0 px-1">
            <span className="flex-shrink-0">{currentTabMeta.icon}</span>
            <span className="font-black text-xs sm:text-sm text-slate-900 dark:text-white truncate">
              {currentTabMeta.title}
            </span>
            {currentTabMeta.badge && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-300 flex-shrink-0">
                {currentTabMeta.badge}
              </span>
            )}
          </div>

          <div className="flex items-center space-x-1 flex-shrink-0">
            {currentTabMeta.actionButton}
            <button
              type="button"
              onClick={() => setIsToolsModalOpen(true)}
              className="p-1.5 rounded-xl text-slate-500 hover:text-slate-700 dark:hover:text-white bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-dark-700 active:scale-95 transition"
              title="Опции"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Top Navigation & Vehicle Header (Desktop Only) */}
      <div className="hidden md:block relative overflow-hidden bg-white dark:bg-dark-850/95 backdrop-blur-xl border border-slate-200/80 dark:border-white/[0.08] rounded-3xl p-4 sm:p-6 shadow-sm dark:shadow-2xl shadow-slate-900/5 space-y-4 sm:space-y-6 transition-all">
        {/* Subtle Ambient Decorative Glows */}
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-brand-500/10 dark:bg-brand-500/[0.07] rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-sky-500/10 dark:bg-sky-500/[0.05] rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          {/* Left: Car Title & Clean Passport Info */}
          <div className="flex items-center space-x-3 min-w-0">
            <button
              onClick={onBack}
              className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-dark-800 dark:hover:bg-dark-750 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl transition-colors border border-slate-200 dark:border-dark-700 flex-shrink-0"
              title="Назад в гараж"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {vehicle.name || `${vehicle.make} ${vehicle.model}`}
                </h1>
                {isOwner && vehicle.license_plate && (
                  <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-gradient-to-b from-white to-slate-100 dark:from-dark-800 dark:to-dark-900 text-slate-900 dark:text-white font-mono font-black text-xs tracking-wider shadow-sm select-none flex-shrink-0">
                    <span className="text-[9px] text-slate-400 font-extrabold mr-0.5 tracking-tighter">RUS</span>
                    <span>{vehicle.license_plate}</span>
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 font-medium">
                {vehicle.year && <span>{vehicle.year} г.</span>}
                {vehicle.engine && <span>• {vehicle.engine}</span>}
                {isOwner && vehicle.vin && (
                  <span className="font-mono text-slate-400 dark:text-slate-500" title={`VIN: ${vehicle.vin}`}>
                    • VIN: {vehicle.vin}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Primary Action Buttons (2 buttons + Options Button) */}
          <div className="flex items-center space-x-1.5 sm:space-x-2 flex-shrink-0">
            {isOwner && (
              <>
                <button
                  onClick={() => onOpenServiceModal('service')}
                  className="px-3 sm:px-3.5 py-2 bg-gradient-to-r from-brand-500 to-sky-600 hover:from-brand-600 hover:to-sky-700 active:scale-95 text-white font-bold rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-brand-500/20 transition-all"
                  title="Добавить выполненное ТО или ремонт"
                >
                  <Plus className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>Запись ТО</span>
                </button>

                <button
                  onClick={() => onOpenFuelModal()}
                  className="px-3 sm:px-3.5 py-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 active:scale-95 text-white font-bold rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-emerald-500/20 transition-all"
                  title="Добавить новую заправку"
                >
                  <Fuel className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>Заправка</span>
                </button>
              </>
            )}

            {/* Tools and Settings Button (⚙️ Инструменты) */}
            <button
              onClick={() => setIsToolsModalOpen(true)}
              className="px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition-all border shadow-sm bg-slate-100 hover:bg-slate-200 dark:bg-dark-800 dark:hover:bg-dark-750 text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08] active:scale-95"
              title="Инструменты, экспорт, бирка под капот и управление авто"
              aria-label="Инструменты автомобиля"
            >
              <Settings className="w-4 h-4 text-slate-500 flex-shrink-0" />
              <span className="hidden sm:inline">Инструменты</span>
            </button>
          </div>
        </div>

        {/* Read-only Banner for foreign public cars */}
        {!isOwner && (
          <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 rounded-xl p-3 sm:p-3.5 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center flex-shrink-0">
                <Eye className="w-4 h-4" />
              </div>
              <div className="min-w-0 text-slate-700 dark:text-slate-300">
                <span className="font-bold text-slate-900 dark:text-white">Режим просмотра:</span>{' '}
                Автомобиль пользователя{' '}
                <span className="font-semibold text-blue-600 dark:text-blue-400">
                  {vehicle.owner_name || 'Владелец'}
                </span>
                . Вы можете просматривать всю историю ТО, заправок и аналитики.
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30 whitespace-nowrap">
              Только чтение
            </span>
          </div>
        )}

        {/* StarLine S96 Live Telematics Dashboard */}
        {vehicle.telematics_provider === 'starline' ? (
          <div className="relative overflow-hidden p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-sky-500/[0.08] via-slate-900/[0.02] to-brand-500/[0.04] dark:from-sky-950/25 dark:via-dark-900/50 dark:to-brand-950/25 border border-sky-500/25 dark:border-sky-500/20 shadow-sm dark:shadow-xl space-y-3 sm:space-y-4 transition-all">
            {/* Header: Device Info & Sync Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 pb-2 border-b border-sky-500/15 dark:border-dark-750">
              <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-sky-600 to-sky-400 text-white flex items-center justify-center flex-shrink-0 shadow-md shadow-sky-500/20">
                  <Satellite className="w-4 h-4 sm:w-5 sm:h-5 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center space-x-1.5 sm:space-x-2">
                    <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white tracking-tight truncate">
                      {vehicle.starline_device_alias || 'StarLine S96'}
                    </span>
                    <span className="inline-flex items-center space-x-1 text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex-shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      <span>CAN/OBD</span>
                    </span>
                  </div>
                  <div className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1 mt-0.5">
                    <span className="hidden sm:inline">Синхронизация:</span>
                    <strong className="text-slate-700 dark:text-slate-200">
                      {formatSyncTime(vehicle.starline_last_sync)}
                    </strong>
                    {vehicle.starline_auto_sync_interval_minutes && vehicle.starline_auto_sync_interval_minutes > 0 ? (
                      <span className="text-[10px] text-sky-600 dark:text-sky-400 font-medium">
                        • авто {vehicle.starline_auto_sync_interval_minutes >= 60 ? `${vehicle.starline_auto_sync_interval_minutes / 60} ч.` : `${vehicle.starline_auto_sync_interval_minutes} мин.`}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Actions */}
              {isOwner && (
                <div className="flex items-center space-x-1.5 sm:space-x-2 flex-shrink-0">
                  <button
                    onClick={handleSyncStarLine}
                    disabled={isSyncingStarLine}
                    className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-gradient-to-r from-sky-500 to-sky-600 hover:from-sky-600 hover:to-sky-700 active:scale-95 text-white font-bold rounded-xl text-xs flex items-center space-x-1.5 shadow-md shadow-sky-500/25 transition disabled:opacity-50"
                    title="Запросить актуальный пробег и состояние авто со StarLine"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingStarLine ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">{isSyncingStarLine ? 'Синхронизация...' : 'Обновить со StarLine'}</span>
                    <span className="sm:hidden">{isSyncingStarLine ? '...' : 'Обновить'}</span>
                  </button>
                  <button
                    onClick={() => setIsStarLineModalOpen(true)}
                    className="p-1.5 sm:p-2 bg-white/80 dark:bg-dark-800 hover:bg-slate-100 dark:hover:bg-dark-750 text-slate-600 dark:text-slate-300 rounded-xl text-xs transition border border-slate-200 dark:border-dark-700 shadow-sm"
                    title="Настройки телематики StarLine"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      const next = !isTelematicsCollapsed;
                      setIsTelematicsCollapsed(next);
                      localStorage.setItem(`collapse_telematics_${vehicle.id}`, String(next));
                    }}
                    className="p-1.5 sm:p-2 bg-white/80 dark:bg-dark-800 hover:bg-slate-100 dark:hover:bg-dark-750 text-slate-600 dark:text-slate-300 rounded-xl text-xs transition border border-slate-200 dark:border-dark-700 shadow-sm"
                    title={isTelematicsCollapsed ? 'Развернуть виджет StarLine' : 'Свернуть виджет StarLine'}
                  >
                    {isTelematicsCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}
            </div>

            {/* Live State Badges */}
            {!isTelematicsCollapsed && (
              <div className="flex flex-wrap items-center gap-1 sm:gap-2 pt-0.5">
                {/* Security Arm Status */}
                {vehicle.starline_is_armed !== null && vehicle.starline_is_armed !== undefined ? (
                  vehicle.starline_is_armed ? (
                    <span className="inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] sm:text-xs border border-emerald-500/30 shadow-sm">
                      <Lock className="w-3 h-3 text-emerald-500" />
                      <span>В охране</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-[11px] sm:text-xs border border-amber-500/30 shadow-sm">
                      <Unlock className="w-3 h-3 text-amber-500" />
                      <span>Снята с охраны</span>
                    </span>
                  )
                ) : (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-300 font-semibold text-[11px] sm:text-xs border border-slate-200 dark:border-dark-700">
                    <Lock className="w-3 h-3 text-slate-400" />
                    <span>Охрана StarLine</span>
                  </span>
                )}

                {/* Engine Running Status */}
                {vehicle.starline_is_running ? (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] sm:text-xs border border-emerald-500/30 shadow-sm animate-pulse">
                    <Power className="w-3 h-3 text-emerald-500" />
                    <span>ДВС Работает</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 font-medium text-[11px] sm:text-xs border border-slate-200 dark:border-dark-700">
                    <Power className="w-3 h-3 text-slate-400" />
                    <span>ДВС Заглушен</span>
                  </span>
                )}

                {/* Handbrake */}
                {vehicle.starline_is_handbrake !== null && vehicle.starline_is_handbrake !== undefined && (
                  <span className={`inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl font-bold text-[11px] sm:text-xs border shadow-sm ${
                    vehicle.starline_is_handbrake 
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                      : 'bg-slate-100 dark:bg-dark-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-dark-700'
                  }`}>
                    <span>{vehicle.starline_is_handbrake ? '🛑 Ручник' : '⚪ Ручник опущен'}</span>
                  </span>
                )}

                {/* Perimeter / Doors */}
                {vehicle.starline_is_doors_closed !== null && vehicle.starline_is_doors_closed !== undefined && (
                  <span className={`inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl font-bold text-[11px] sm:text-xs border shadow-sm ${
                    vehicle.starline_is_doors_closed === false
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 animate-pulse'
                      : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-dark-700'
                  }`}>
                    {vehicle.starline_is_doors_closed === false ? (
                      <><ShieldAlert className="w-3 h-3 text-rose-500" /><span>Дверь</span></>
                    ) : (
                      <><ShieldCheck className="w-3 h-3 text-emerald-500" /><span>Периметр</span></>
                    )}
                  </span>
                )}

                {/* GSM Signal */}
                <span className="inline-flex items-center space-x-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg sm:rounded-xl bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 font-mono text-[11px] sm:text-xs border border-slate-200 dark:border-dark-700 ml-auto">
                  <Signal className="w-3 h-3 text-sky-500" />
                  <span>{vehicle.starline_gsm_level || 28}/31</span>
                </span>
              </div>
            )}

            {/* Telemetry Metric Cards: 2-Row Hierarchical Grid on Mobile, Full Grid on Desktop (No horizontal scroll) */}
            {!isTelematicsCollapsed && (
              <div className="grid grid-cols-12 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 sm:gap-2.5 animate-fadeIn">
                {/* 1. Odometer (Row 1 on mobile: 4 cols) */}
                <div
                  onClick={handleQuickChangeOdometer}
                  className="col-span-4 sm:col-span-1 lg:col-span-1 cursor-pointer bg-white/80 dark:bg-dark-800/90 hover:bg-sky-50/50 dark:hover:bg-dark-750 backdrop-blur-md p-2 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm transition group select-none"
                  title="Нажмите для быстрой корректировки общего пробега"
                >
                  <div className="text-[9.5px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                    <span className="group-hover:text-sky-500 transition-colors truncate">Пробег</span>
                    <Gauge className="w-3 h-3 text-sky-500 flex-shrink-0 ml-1" />
                  </div>
                  <div className="text-xs sm:text-base font-black text-slate-900 dark:text-white font-mono mt-0.5 sm:mt-1 flex items-baseline space-x-0.5 sm:space-x-1">
                    <span className="truncate">{Math.round(vehicle.current_odometer).toLocaleString('ru-RU')}</span>
                    <span className="text-[9px] sm:text-xs font-semibold text-slate-500">{vehicle.distance_unit || 'км'}</span>
                  </div>
                </div>

                {/* 2. Engine Hours (Row 1 on mobile: 3 cols) */}
                <div
                  onClick={handleQuickChangeEngineHours}
                  className="col-span-3 sm:col-span-1 lg:col-span-1 cursor-pointer bg-white/80 dark:bg-dark-800/90 hover:bg-amber-50/50 dark:hover:bg-dark-750 backdrop-blur-md p-2 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm transition group select-none"
                  title="Нажмите для быстрой корректировки моточасов"
                >
                  <div className="text-[9.5px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                    <span className="group-hover:text-amber-500 transition-colors truncate">Моточасы</span>
                    <CalendarClock className="w-3 h-3 text-amber-500 flex-shrink-0 ml-1" />
                  </div>
                  <div className="text-xs sm:text-base font-black text-amber-600 dark:text-amber-400 font-mono mt-0.5 sm:mt-1 flex items-baseline space-x-0.5 sm:space-x-1">
                    {vehicle.current_engine_hours && vehicle.current_engine_hours > 0 ? (
                      <>
                        <span>{vehicle.current_engine_hours}</span>
                        <span className="text-[9px] sm:text-xs font-semibold text-slate-500">м/ч</span>
                      </>
                    ) : (
                      <span className="text-[10px] sm:text-xs text-amber-500 dark:text-amber-400 font-semibold group-hover:underline">
                        0 м/ч (задать)
                      </span>
                    )}
                  </div>
                </div>

                {/* 3. Fuel Level (Row 1 on mobile: 5 cols for wider progress bar) */}
                <div
                  onClick={() => setShowFuelInLitres(!showFuelInLitres)}
                  className="col-span-5 sm:col-span-1 lg:col-span-1 cursor-pointer bg-white/80 dark:bg-dark-800/90 hover:bg-sky-50/50 dark:hover:bg-dark-750 backdrop-blur-md p-2 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm transition group select-none"
                  title="Нажмите, чтобы переключить Литры / Проценты"
                >
                  <div className="text-[9.5px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                    <span className="group-hover:text-sky-500 transition-colors truncate">Бак ({showFuelInLitres ? 'л' : '%'})</span>
                    <Fuel className="w-3 h-3 text-sky-500 flex-shrink-0 ml-1" />
                  </div>
                  <div className="space-y-0.5 sm:space-y-1 mt-0.5 sm:mt-1">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs sm:text-base font-black text-sky-600 dark:text-sky-400 font-mono">
                        {vehicle.starline_fuel_percent !== null && vehicle.starline_fuel_percent !== undefined ? (
                          showFuelInLitres ? (
                            <>{((vehicle.fuel_tank_capacity || 55) * (vehicle.starline_fuel_percent / 100)).toFixed(1)} <span className="text-[9px] sm:text-xs font-semibold text-slate-500">л</span></>
                          ) : (
                            `${Math.round(vehicle.starline_fuel_percent)}%`
                          )
                        ) : '—'}
                      </span>
                      {vehicle.starline_fuel_percent !== null && vehicle.starline_fuel_percent !== undefined && (
                        <span className="text-[8.5px] sm:text-[10px] text-slate-400 font-mono font-bold">
                          {showFuelInLitres
                            ? `${Math.round(vehicle.starline_fuel_percent)}%`
                            : `${((vehicle.fuel_tank_capacity || 55) * (vehicle.starline_fuel_percent / 100)).toFixed(1)} л`}
                        </span>
                      )}
                    </div>
                    {vehicle.starline_fuel_percent !== null && vehicle.starline_fuel_percent !== undefined && (
                      <div className="w-full bg-slate-200 dark:bg-dark-700 h-1 sm:h-1.5 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            vehicle.starline_fuel_percent <= 15
                              ? 'bg-rose-500 animate-pulse'
                              : vehicle.starline_fuel_percent <= 30
                              ? 'bg-amber-500'
                              : 'bg-sky-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, vehicle.starline_fuel_percent))}%` }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. Battery Voltage (Row 2 on mobile: 3 cols) */}
                {(() => {
                  const volt = vehicle.starline_battery ?? 12.4;
                  const isGood = volt >= 12.4;
                  const isWarn = volt >= 11.9 && volt < 12.4;
                  const isCrit = volt < 11.9;
                  const voltColor = isCrit
                    ? 'text-rose-600 dark:text-rose-400'
                    : isWarn
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400';

                  return (
                    <div className="col-span-3 sm:col-span-1 lg:col-span-1 bg-white/80 dark:bg-dark-800/90 backdrop-blur-md p-1.5 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm">
                      <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                        <span className="truncate">АКБ</span>
                        <BatteryCharging className={`w-3 h-3 flex-shrink-0 ${isCrit ? 'text-rose-500 animate-pulse' : isWarn ? 'text-amber-500' : 'text-emerald-500'}`} />
                      </div>
                      <div className={`text-xs sm:text-base font-black font-mono mt-0.5 sm:mt-1 flex items-baseline space-x-0.5 sm:space-x-1 ${voltColor}`}>
                        <span>{volt.toFixed(1)}</span>
                        <span className="text-[9px] sm:text-xs font-semibold text-slate-500">В</span>
                      </div>
                    </div>
                  );
                })()}

                {/* 5. Engine Temp (Row 2 on mobile: 3 cols) */}
                <div className="col-span-3 sm:col-span-1 lg:col-span-1 bg-white/80 dark:bg-dark-800/90 backdrop-blur-md p-1.5 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm">
                  <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                    <span className="truncate">ДВС</span>
                    <Thermometer className="w-3 h-3 text-rose-500 flex-shrink-0" />
                  </div>
                  <div className="text-xs sm:text-base font-black font-mono mt-0.5 sm:mt-1 text-slate-800 dark:text-slate-200">
                    {vehicle.starline_engine_temp !== null && vehicle.starline_engine_temp !== undefined
                      ? `${Math.round(vehicle.starline_engine_temp)}°C`
                      : '—'}
                  </div>
                </div>

                {/* 6. Cabin / Interior Temp (Row 2 on mobile: 3 cols) */}
                <div className="col-span-3 sm:col-span-1 lg:col-span-1 bg-white/80 dark:bg-dark-800/90 backdrop-blur-md p-1.5 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm">
                  <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                    <span className="truncate">Салон</span>
                    <Thermometer className="w-3 h-3 text-sky-500 flex-shrink-0" />
                  </div>
                  <div className="text-xs sm:text-base font-black font-mono mt-0.5 sm:mt-1 text-sky-600 dark:text-sky-400">
                    {vehicle.starline_interior_temp !== null && vehicle.starline_interior_temp !== undefined
                      ? `${Math.round(vehicle.starline_interior_temp)}°C`
                      : '—'}
                  </div>
                </div>

                {/* 7. SIM Balance (Row 2 on mobile: 3 cols) */}
                <div className="col-span-3 sm:col-span-1 lg:col-span-1 bg-white/80 dark:bg-dark-800/90 backdrop-blur-md p-1.5 sm:p-3 rounded-xl border border-sky-500/20 dark:border-dark-700 flex flex-col justify-between shadow-sm">
                  <div className="text-[9px] sm:text-[10px] uppercase font-bold text-slate-400 dark:text-slate-400 flex items-center justify-between">
                    <span className="truncate">SIM</span>
                    <CreditCard className="w-3 h-3 text-brand-500 flex-shrink-0" />
                  </div>
                  <div className="text-xs sm:text-base font-black font-mono mt-0.5 sm:mt-1 text-slate-800 dark:text-slate-200 truncate">
                    {vehicle.starline_balance !== null && vehicle.starline_balance !== undefined
                      ? `${Math.round(vehicle.starline_balance)} ₽`
                      : '143 ₽'}
                  </div>
                </div>
              </div>
            )}

            {/* GPS / LBS Location & Parking Map Link (Visible ONLY to Owner) */}
            {!isTelematicsCollapsed && isOwner && (
              <div className="p-2.5 sm:p-3 rounded-xl bg-white/70 dark:bg-dark-800/70 border border-sky-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 animate-fadeIn">
                <div className="flex items-center space-x-2 text-xs min-w-0">
                  <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center flex-shrink-0">
                    <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 dark:text-white text-[11px] sm:text-xs">Парковка:</span>
                      {vehicle.starline_is_spoofed ? (
                        <span className="px-1.5 py-0.2 rounded text-[9px] sm:text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 flex items-center space-x-1" title="Спутники GPS передают ложные координаты (глушение). Сервер автоматически применил координаты сотовой вышки.">
                          <span>🛡️ Анти-спуфинг (LBS)</span>
                        </span>
                      ) : (
                        <span className={`px-1.5 py-0.2 rounded text-[9px] sm:text-[10px] font-bold ${
                          vehicle.starline_gps_type === 'lbs'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        }`}>
                          {vehicle.starline_gps_type === 'lbs' ? '📶 Вышка LBS' : '🛰️ GPS'}
                        </span>
                      )}
                    </div>
                    {vehicle.starline_gps_lat && vehicle.starline_gps_lon ? (
                      <div className="text-slate-500 dark:text-slate-400 font-mono text-[10px] sm:text-[11px] mt-0.5 truncate">
                        <span>{vehicle.starline_gps_lat.toFixed(4)}, {vehicle.starline_gps_lon.toFixed(4)}</span>
                      </div>
                    ) : (
                      <span className="text-slate-400 italic text-[10px] sm:text-[11px] block mt-0.5">
                        Нажмите «Обновить»
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 self-end sm:self-center flex-shrink-0">
                  {vehicle.starline_gps_lat && vehicle.starline_gps_lon ? (
                    <>
                      <a
                        href={`https://yandex.ru/maps/?pt=${vehicle.starline_gps_lon},${vehicle.starline_gps_lat}&z=16&l=map`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-yellow-500/15 hover:bg-yellow-500/25 text-yellow-700 dark:text-yellow-400 font-bold text-[11px] border border-yellow-500/30 transition"
                        title="Открыть точку стоянки в Яндекс.Картах"
                      >
                        <Navigation className="w-3 h-3 text-red-500" />
                        <span>Яндекс</span>
                      </a>
                      <a
                        href={`https://2gis.ru/search/${vehicle.starline_gps_lat}%2C${vehicle.starline_gps_lon}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 font-bold text-[11px] border border-emerald-500/30 transition"
                        title="Открыть точку стоянки в 2ГИС"
                      >
                        <Navigation className="w-3 h-3 text-emerald-500" />
                        <span>2ГИС</span>
                      </a>
                    </>
                  ) : (
                    <button
                      onClick={handleSyncStarLine}
                      disabled={isSyncingStarLine}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 font-bold text-[11px] border border-sky-500/30 transition active:scale-95 disabled:opacity-50"
                      title="Запросить координаты GPS/LBS со StarLine"
                    >
                      <RefreshCw className={`w-3 h-3 ${isSyncingStarLine ? 'animate-spin' : ''}`} />
                      <span>Обновить GPS</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : isOwner && !hideTelematicsPrompt ? (
          <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-dark-900/60 border border-slate-200 dark:border-dark-750 flex items-center justify-between gap-2 animate-fadeIn">
            <div className="flex items-center space-x-2 text-xs text-slate-600 dark:text-slate-400 min-w-0">
              <Satellite className="w-4 h-4 text-sky-500 flex-shrink-0" />
              <span className="truncate sm:whitespace-normal">Подключите <strong>StarLine S96</strong> для автоматического получения пробега и данных авто.</span>
            </div>
            <div className="flex items-center space-x-1.5 flex-shrink-0">
              <button
                onClick={() => setIsStarLineModalOpen(true)}
                className="px-2.5 py-1 bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 font-bold rounded-lg text-xs transition whitespace-nowrap border border-sky-500/30 active:scale-95"
              >
                🛰️ Подключить
              </button>
              <button
                onClick={() => {
                  setHideTelematicsPrompt(true);
                  localStorage.setItem(`hide_telematics_prompt_${vehicle.id}`, 'true');
                }}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-200 dark:hover:bg-dark-800 transition"
                title="Скрыть эту плашку для данного авто"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Vehicle Stats Bar (5 modern glassmorphic cards with icons) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3 pt-3 sm:pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
          {/* 1. Odometer */}
          <div className="bg-slate-50/80 dark:bg-dark-900/60 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl border border-slate-200/70 dark:border-white/[0.05] hover:border-sky-500/30 dark:hover:border-sky-500/30 transition-all group flex flex-col justify-between shadow-sm">
            <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
              <span>Пробег</span>
              <Gauge className="w-3.5 h-3.5 text-sky-500/70 group-hover:text-sky-500 transition-colors" />
            </div>
            {editingOdometer && isOwner ? (
              <div className="flex items-center space-x-1 mt-1.5">
                <input
                  type="number"
                  value={newOdometerVal}
                  onChange={(e) => setNewOdometerVal(parseFloat(e.target.value) || 0)}
                  className="w-full bg-white dark:bg-dark-800 border border-brand-500 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-white font-mono focus:outline-none"
                />
                <button
                  onClick={handleUpdateOdometer}
                  className="p-1.5 bg-brand-500 text-white rounded-lg hover:bg-brand-600 text-xs flex-shrink-0 transition"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div
                onClick={() => isOwner && setEditingOdometer(true)}
                className={`flex items-baseline space-x-1 mt-1.5 ${isOwner ? 'cursor-pointer' : ''}`}
              >
                <span className="text-sm sm:text-base font-black text-slate-900 dark:text-white font-mono tracking-tight group-hover:text-sky-500 transition-colors">
                  {Math.round(vehicle.current_odometer).toLocaleString('ru-RU')}
                </span>
                <span className="text-[11px] font-semibold text-slate-400">{vehicle.distance_unit || 'км'}</span>
                {isOwner && (
                  <Edit2 className="w-3 h-3 text-slate-300 dark:text-slate-600 group-hover:text-sky-500 transition-colors ml-auto" />
                )}
              </div>
            )}
          </div>

          {/* 2. Engine Hours / Ownership Stat */}
          {vehicle.track_engine_hours !== false ? (
            <div className="bg-slate-50/80 dark:bg-dark-900/60 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl border border-slate-200/70 dark:border-white/[0.05] hover:border-amber-500/30 dark:hover:border-amber-500/30 transition-all group flex flex-col justify-between shadow-sm">
              <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
                <span>Моточасы</span>
                <CalendarClock className="w-3.5 h-3.5 text-amber-500/70 group-hover:text-amber-500 transition-colors" />
              </div>
              <div
                onClick={() => isOwner && setIsQuickMileageOpen(true)}
                className={`flex items-baseline space-x-1 mt-1.5 ${isOwner ? 'cursor-pointer' : ''}`}
              >
                <span className="text-sm sm:text-base font-black text-amber-600 dark:text-amber-400 font-mono tracking-tight">
                  {vehicle.current_engine_hours ? Math.round(vehicle.current_engine_hours) : '0'}
                </span>
                <span className="text-[11px] font-semibold text-slate-400">м/ч</span>
                {isOwner && (
                  <Edit2 className="w-3 h-3 text-slate-300 dark:text-slate-600 group-hover:text-amber-500 transition-colors ml-auto" />
                )}
              </div>
            </div>
          ) : (
            <div className="bg-slate-50/80 dark:bg-dark-900/60 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl border border-slate-200/70 dark:border-white/[0.05] flex flex-col justify-between shadow-sm">
              <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
                Записей в истории
              </div>
              <span className="text-sm sm:text-base font-black text-slate-900 dark:text-white font-mono mt-1.5">
                {serviceRecords.length} ТО / работ
              </span>
            </div>
          )}

          {/* 3. Fuel Consumption */}
          <div className="bg-slate-50/80 dark:bg-dark-900/60 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl border border-slate-200/70 dark:border-white/[0.05] hover:border-emerald-500/30 dark:hover:border-emerald-500/30 transition-all group flex flex-col justify-between shadow-sm">
            <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
              <span>Ср. расход</span>
              <Fuel className="w-3.5 h-3.5 text-emerald-500/70 group-hover:text-emerald-500 transition-colors" />
            </div>
            <div className="mt-1.5">
              <span className="text-sm sm:text-base font-black text-emerald-600 dark:text-emerald-400 font-mono tracking-tight">
                {analytics?.avg_fuel_consumption != null ? (
                  `${typeof analytics.avg_fuel_consumption === 'number' ? analytics.avg_fuel_consumption.toFixed(1) : analytics.avg_fuel_consumption} л`
                ) : fuelLogs.length === 1 ? (
                  <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold" title="Первая заправка служит базовой точкой отсчета. При следующей заправке будет рассчитан расход">
                    Точка отсчета 📍
                  </span>
                ) : (
                  '—'
                )}
              </span>
              {analytics?.avg_fuel_consumption != null && (
                <span className="text-[10px] font-semibold text-slate-400 ml-1">/ 100 км</span>
              )}
            </div>
          </div>

          {/* 4. Total Spent */}
          <div className="bg-slate-50/80 dark:bg-dark-900/60 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl border border-slate-200/70 dark:border-white/[0.05] hover:border-brand-500/30 dark:hover:border-brand-500/30 transition-all group flex flex-col justify-between shadow-sm">
            <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
              <span>Все расходы</span>
              <CreditCard className="w-3.5 h-3.5 text-brand-500/70 group-hover:text-brand-500 transition-colors" />
            </div>
            <div className="mt-1.5 flex items-baseline space-x-1">
              <span className="text-sm sm:text-base font-black text-brand-600 dark:text-brand-400 font-mono tracking-tight">
                {Math.round(analytics?.total_spend || 0).toLocaleString('ru-RU')}
              </span>
              <span className="text-[11px] font-semibold text-slate-400">{vehicle.currency || '₽'}</span>
            </div>
          </div>

          {/* 5. Cost Per Distance */}
          <div className="bg-slate-50/80 dark:bg-dark-900/60 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl border border-slate-200/70 dark:border-white/[0.05] hover:border-amber-500/30 dark:hover:border-amber-500/30 transition-all group flex flex-col justify-between shadow-sm col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
              <span>Стоимость 1 км</span>
              <BarChart3 className="w-3.5 h-3.5 text-amber-500/70 group-hover:text-amber-500 transition-colors" />
            </div>
            <div className="mt-1.5 flex items-baseline space-x-1">
              <span className="text-sm sm:text-base font-black text-amber-600 dark:text-amber-400 font-mono tracking-tight">
                {analytics?.cost_per_distance_unit != null && analytics.cost_per_distance_unit > 0
                  ? `${typeof analytics.cost_per_distance_unit === 'number' ? analytics.cost_per_distance_unit.toFixed(2) : analytics.cost_per_distance_unit}`
                  : '—'}
              </span>
              {analytics?.cost_per_distance_unit != null && analytics.cost_per_distance_unit > 0 && (
                <span className="text-[10px] font-semibold text-slate-400">{vehicle.currency || '₽'}/{vehicle.distance_unit || 'км'}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modern Dynamic Segmented Tab Bar (Adaptive Capsule Design) - Desktop Only (Top layout) */}
      <div className={`${desktopLayout === 'sidebar' ? 'hidden' : 'hidden md:flex'} flex-wrap sm:flex-nowrap items-stretch gap-1 sm:gap-1.5 p-1.5 bg-slate-100/90 dark:bg-dark-900/90 backdrop-blur-xl border border-slate-200/80 dark:border-white/[0.06] rounded-2xl shadow-inner`}>
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id || (tab.id === 'service' && ['service', 'repairs', 'upgrades'].includes(activeTab));
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex-1 min-w-[65px] relative flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 py-1.5 sm:py-2 px-1 sm:px-2 rounded-xl font-bold transition-all duration-200 ${
                isActive
                  ? 'bg-gradient-to-b from-brand-500 to-brand-600 text-white shadow-md shadow-brand-500/25 scale-[1.01]'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-white/[0.04]'
              }`}
              title={tab.label}
            >
              <Icon className="w-4 h-4 sm:w-4 sm:h-4 flex-shrink-0" />
              <span className="hidden sm:inline text-xs truncate font-bold">{tab.label}</span>
              <span className="sm:hidden text-[9.5px] leading-tight truncate max-w-full text-center mt-0.5 font-bold">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile Dashboard App Hub (when mobileSection === 'dashboard') */}
      {mobileSection === 'dashboard' && (
        <div className="md:hidden space-y-4 animate-fadeIn pb-6">
          {/* 1. Native Vehicle AppBar (Ultra-compact, takes ~48px) */}
          <div className="flex items-center justify-between gap-2 p-2.5 bg-white dark:bg-dark-850 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] shadow-xs">
            <button
              type="button"
              onClick={onBack}
              className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-dark-800 hover:bg-slate-200 dark:hover:bg-dark-750 text-slate-700 dark:text-slate-200 text-xs font-bold active:scale-95 transition flex-shrink-0"
              title="Назад в гараж"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>В гараж</span>
            </button>

            <div className="flex items-center space-x-1.5 min-w-0 flex-1 justify-center px-1">
              <span className="text-sm font-black text-slate-900 dark:text-white truncate text-center">
                {vehicle.name || `${vehicle.make} ${vehicle.model}`}
              </span>
              {vehicle.license_plate && (
                <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-dark-900 text-slate-900 dark:text-white font-mono font-black text-[10px] tracking-wider shadow-2xs flex-shrink-0">
                  <span className="text-[7.5px] text-slate-400 font-extrabold mr-0.5 tracking-tighter">RUS</span>
                  <span>{vehicle.license_plate}</span>
                </span>
              )}
            </div>

            <div className="flex items-center space-x-1 flex-shrink-0">
              {vehicle.telematics_provider === 'starline' && (
                <button
                  type="button"
                  onClick={handleSyncStarLine}
                  disabled={isSyncingStarLine}
                  className="p-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 border border-sky-500/20 active:scale-95 transition disabled:opacity-50"
                  title="Синхронизировать со StarLine"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncingStarLine ? 'animate-spin' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsToolsModalOpen(true)}
                className="p-1.5 rounded-xl bg-slate-100 dark:bg-dark-800 hover:bg-slate-200 dark:hover:bg-dark-750 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] active:scale-95 transition"
                title="Опции и инструменты"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2. Vital Telemetry Status Strip (3 micro-cards) */}
          <div className="grid grid-cols-2 gap-2">
            {/* Odometer */}
            <div
              onClick={handleQuickChangeOdometer}
              className="p-3 rounded-2xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.06] shadow-xs flex flex-col justify-between cursor-pointer active:scale-95 transition-all"
            >
              <div className="text-[9.5px] uppercase font-bold text-slate-400 flex items-center justify-between">
                <span>Пробег</span>
                <Gauge className="w-3 h-3 text-sky-500" />
              </div>
              <div className="mt-1">
                <div className="text-sm font-black text-slate-900 dark:text-white font-mono leading-tight">
                  {Math.round(vehicle.current_odometer).toLocaleString('ru-RU')}
                </div>
                <div className="text-[9px] text-slate-400 font-medium">{vehicle.distance_unit || 'км'}</div>
              </div>
            </div>

            {/* Engine Hours / Records Count */}
            {vehicle.track_engine_hours !== false ? (
              <div
                onClick={handleQuickChangeEngineHours}
                className="p-3 rounded-2xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.06] shadow-xs flex flex-col justify-between cursor-pointer active:scale-95 transition-all"
              >
                <div className="text-[9.5px] uppercase font-bold text-slate-400 flex items-center justify-between">
                  <span>Моточасы</span>
                  <CalendarClock className="w-3 h-3 text-amber-500" />
                </div>
                <div className="mt-1">
                  <div className="text-sm font-black text-amber-600 dark:text-amber-400 font-mono leading-tight">
                    {vehicle.current_engine_hours ? Math.round(vehicle.current_engine_hours) : '0'}
                  </div>
                  <div className="text-[9px] text-slate-400 font-medium">м/ч</div>
                </div>
              </div>
            ) : (
              <div
                onClick={() => handleOpenMobileSection('service')}
                className="p-3 rounded-2xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.06] shadow-xs flex flex-col justify-between cursor-pointer active:scale-95 transition-all"
              >
                <div className="text-[9.5px] uppercase font-bold text-slate-400 flex items-center justify-between">
                  <span>Журнал</span>
                  <Wrench className="w-3 h-3 text-brand-500" />
                </div>
                <div className="mt-1">
                  <div className="text-sm font-black text-brand-600 dark:text-brand-400 font-mono leading-tight">
                    {serviceRecords.length}
                  </div>
                  <div className="text-[9px] text-slate-400 font-medium">записей</div>
                </div>
              </div>
            )}

            {/* Avg Fuel Consumption */}
            <div
              onClick={() => handleOpenMobileSection('fuel')}
              className="p-3 rounded-2xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.06] shadow-xs flex flex-col justify-between cursor-pointer active:scale-95 transition-all"
            >
              <div className="text-[9.5px] uppercase font-bold text-slate-400 flex items-center justify-between">
                <span>Расход</span>
                <Fuel className="w-3 h-3 text-emerald-500" />
              </div>
              <div className="mt-1">
                <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono leading-tight truncate">
                  {analytics?.avg_fuel_consumption != null
                    ? `${typeof analytics.avg_fuel_consumption === 'number' ? analytics.avg_fuel_consumption.toFixed(1) : analytics.avg_fuel_consumption}`
                    : '—'}
                </div>
                <div className="text-[9px] text-slate-400 font-medium">л / 100 км</div>
              </div>
            </div>
          </div>

          {/* StarLine Live Telematics Mini-Widget (if StarLine connected) */}
          {vehicle.telematics_provider === 'starline' && (
            <div
              onClick={() => setIsStarLineModalOpen(true)}
              className="p-3 rounded-2xl bg-gradient-to-r from-sky-500/[0.08] via-sky-500/[0.04] to-transparent border border-sky-500/25 dark:border-sky-500/20 shadow-xs cursor-pointer active:scale-[0.99] transition-all space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-5 h-5 rounded-lg bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                    <Satellite className="w-3 h-3 animate-pulse" />
                  </div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {vehicle.starline_device_alias || 'StarLine S96'}
                  </span>
                  <span className="inline-flex items-center space-x-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                    <span>Live</span>
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {formatSyncTime(vehicle.starline_last_sync)}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 pt-1 text-center font-mono">
                <div className="p-1.5 rounded-xl bg-white/70 dark:bg-dark-800/70 border border-sky-500/10">
                  <div className="text-[8.5px] uppercase font-bold text-slate-400">АКБ</div>
                  <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                    {vehicle.starline_battery != null ? `${vehicle.starline_battery.toFixed(1)}В` : '—'}
                  </div>
                </div>
                <div className="p-1.5 rounded-xl bg-white/70 dark:bg-dark-800/70 border border-sky-500/10">
                  <div className="text-[8.5px] uppercase font-bold text-slate-400">Бак</div>
                  <div className="text-xs font-black text-sky-600 dark:text-sky-400">
                    {vehicle.starline_fuel_percent != null ? `${Math.round(vehicle.starline_fuel_percent)}%` : '—'}
                  </div>
                </div>
                <div className="p-1.5 rounded-xl bg-white/70 dark:bg-dark-800/70 border border-sky-500/10">
                  <div className="text-[8.5px] uppercase font-bold text-slate-400">Салон</div>
                  <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                    {vehicle.starline_interior_temp != null ? `${Math.round(vehicle.starline_interior_temp)}°` : '—'}
                  </div>
                </div>
                <div className="p-1.5 rounded-xl bg-white/70 dark:bg-dark-800/70 border border-sky-500/10">
                  <div className="text-[8.5px] uppercase font-bold text-slate-400">Статус</div>
                  <div className="text-[10.5px] font-black text-emerald-600 dark:text-emerald-400 truncate">
                    {vehicle.starline_is_armed ? 'Охрана' : 'Снята'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. Fast Action Row (Speed Buttons for Thumb) */}
          {isOwner && (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onOpenFuelModal()}
                className="py-2.5 px-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 active:scale-95 text-white font-bold text-xs flex flex-col items-center justify-center space-y-1 shadow-sm shadow-emerald-600/20 transition-transform"
              >
                <Fuel className="w-4 h-4" />
                <span className="leading-none">Заправить</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenServiceModal('service')}
                className="py-2.5 px-2 rounded-2xl bg-gradient-to-r from-brand-600 to-sky-600 active:scale-95 text-white font-bold text-xs flex flex-col items-center justify-center space-y-1 shadow-sm shadow-brand-600/20 transition-transform"
              >
                <Plus className="w-4 h-4" />
                <span className="leading-none">Запись ТО</span>
              </button>

              </div>
          )}

          {/* 4. Urgent / Upcoming Maintenance Alert Banner */}
          {reminders.some((r) => r.status === 'overdue' || r.status === 'due_soon') && (
            <div className="p-3.5 rounded-3xl bg-gradient-to-br from-amber-500/10 via-rose-500/5 to-transparent border border-amber-500/30 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                    <AlertTriangle className="w-3.5 h-3.5 animate-bounce" />
                  </div>
                  <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    Внимание: Требуется ТО ({reminders.filter((r) => r.status === 'overdue' || r.status === 'due_soon').length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenMobileSection('reminders')}
                  className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center space-x-0.5"
                >
                  <span>Все</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-1.5">
                {reminders
                  .filter((r) => r.status === 'overdue' || r.status === 'due_soon')
                  .slice(0, 2)
                  .map((rem) => {
                    const isOverdue = rem.status === 'overdue';
                    return (
                      <div
                        key={rem.id}
                        onClick={() => handleOpenMobileSection('reminders')}
                        className="flex items-center justify-between p-2 rounded-xl bg-white/90 dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.06] shadow-xs active:scale-[0.98] transition-transform cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {rem.title}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            {rem.remaining_distance !== null && rem.remaining_distance !== undefined ? (
                              <span className={isOverdue ? 'text-rose-500 font-bold' : 'text-amber-600 dark:text-amber-400 font-bold'}>
                                {isOverdue
                                  ? `Просрочено на ${Math.abs(Math.round(rem.remaining_distance)).toLocaleString('ru-RU')} ${vehicle.distance_unit || 'км'}`
                                  : `Осталось ${Math.round(rem.remaining_distance).toLocaleString('ru-RU')} ${vehicle.distance_unit || 'км'}`}
                              </span>
                            ) : (
                              <span className="text-amber-500 font-medium">По сроку</span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded border flex-shrink-0 ${
                            isOverdue
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                          }`}
                        >
                          {isOverdue ? 'Срочно' : 'Скоро'}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* 5. Mobile App Hub (respects tabOrder, enabled_tabs, and grid/list layout) */}
          <div className="space-y-2">
            <div className="text-[11px] uppercase font-black text-slate-400 tracking-wider px-1">
              Разделы автомобиля
            </div>
            {(() => {
              const tileConfigs = [
                {
                  id: 'service',
                  title: 'ТО и работы',
                  subtitle: 'История обслуживания',
                  badge: String(serviceRecords.length),
                  badgeAlert: false,
                  gradient: 'from-brand-600 to-brand-500 shadow-brand-500/25',
                  icon: Wrench,
                },
                {
                  id: 'fuel',
                  title: 'Заправки',
                  subtitle: 'Топливо и расход',
                  badge: String(fuelLogs.length),
                  badgeAlert: false,
                  gradient: 'from-emerald-600 to-teal-500 shadow-emerald-500/25',
                  icon: Fuel,
                },
                {
                  id: 'reminders',
                  title: 'Регламент ТО',
                  subtitle: 'Планы и напоминания',
                  badge: String(reminders.length),
                  badgeAlert: reminders.some((r) => r.status === 'overdue'),
                  gradient: 'from-amber-500 to-orange-500 shadow-amber-500/25',
                  icon: CalendarClock,
                },
                {
                  id: 'tyres',
                  title: 'Шины & Колёса',
                  subtitle: 'Сезоны, TPMS, износ',
                  badge: String(tyres.length),
                  badgeAlert: false,
                  gradient: 'from-sky-500 to-cyan-500 shadow-sky-500/25',
                  icon: TireIcon,
                },
                {
                  id: 'specs',
                  title: 'Расходники & ТО',
                  subtitle: 'Артикулы, фильтры, масло',
                  badge: String(consumables.length),
                  badgeAlert: false,
                  gradient: 'from-purple-600 to-violet-500 shadow-purple-500/25',
                  icon: Package,
                },
                {
                  id: 'analytics',
                  title: 'Аналитика',
                  subtitle: `${Math.round(analytics?.total_spend || 0).toLocaleString('ru-RU')} ${vehicle.currency || '₽'}`,
                  badge: vehicle.currency || '₽',
                  badgeAlert: false,
                  gradient: 'from-indigo-600 to-blue-500 shadow-indigo-500/25',
                  icon: BarChart3,
                },
                {
                  id: 'documents',
                  title: 'Документы',
                  subtitle: 'ОСАГО, КАСКО, чеки',
                  badge: String(documents.length),
                  badgeAlert: false,
                  gradient: 'from-rose-500 to-pink-500 shadow-rose-500/25',
                  icon: FileText,
                },
                {
                  id: 'wiki',
                  title: 'База знаний',
                  subtitle: 'Мануалы и регламент',
                  badge: 'Wiki',
                  badgeAlert: false,
                  gradient: 'from-teal-600 to-emerald-500 shadow-teal-500/25',
                  icon: BookOpen,
                },
              ];

              const orderedTiles = tileConfigs
                .filter((tile) => enabledTabsList.includes(tile.id))
                .sort((a, b) => {
                  const ia = effectiveTabOrder.indexOf(a.id as any);
                  const ib = effectiveTabOrder.indexOf(b.id as any);
                  return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
                });

              if (mobileLayout === 'list') {
                return (
                  <div className="rounded-2xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.08] shadow-xs overflow-hidden divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                    {orderedTiles.map((tile) => {
                      const TileIcon = tile.icon;
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => handleOpenMobileSection(tile.id as any)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-dark-800/70 active:bg-slate-100 dark:active:bg-dark-800 transition-colors"
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            <div className={`w-9 h-9 rounded-xl bg-gradient-to-tr ${tile.gradient} text-white flex items-center justify-center shadow-sm flex-shrink-0`}>
                              <TileIcon className="w-4 h-4 stroke-[2.2]" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-slate-900 dark:text-white truncate">{tile.title}</div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">{tile.subtitle}</div>
                            </div>
                          </div>
                          <div className="flex items-center space-x-2 flex-shrink-0">
                            <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                              tile.badgeAlert
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-300'
                            }`}>
                              {tile.badge}
                            </span>
                            <span className="text-slate-400 text-base leading-none">›</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-2 gap-2.5">
                  {orderedTiles.map((tile) => {
                    const TileIcon = tile.icon;
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => handleOpenMobileSection(tile.id as any)}
                        className="p-3.5 rounded-2xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.08] shadow-xs text-left space-y-2 active:scale-95 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <div className={`w-10 h-10 rounded-2xl bg-gradient-to-tr ${tile.gradient} text-white flex items-center justify-center shadow-md group-hover:scale-110 transition-transform flex-shrink-0`}>
                            <TileIcon className="w-5 h-5 stroke-[2.2]" />
                          </div>
                          <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                            tile.badgeAlert
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-300'
                          }`}>
                            {tile.badge}
                          </span>
                        </div>
                        <div>
                          <div className="text-xs font-black text-slate-900 dark:text-white">{tile.title}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {tile.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          {/* 6. Recent Activity (Timeline Preview) */}
          <div className="p-4 rounded-3xl bg-white dark:bg-dark-850/90 border border-slate-200/80 dark:border-white/[0.08] shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className="w-7 h-7 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                  <History className="w-4 h-4" />
                </div>
                <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  Последние события
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleOpenMobileSection('service')}
                className="text-[11px] font-bold text-brand-600 dark:text-brand-400 hover:underline flex items-center space-x-0.5"
              >
                <span>Журнал ({serviceRecords.length})</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {serviceRecords.length === 0 && fuelLogs.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400">
                Записей пока нет. Добавьте первое ТО или заправку!
              </div>
            ) : (
              <div className="space-y-2">
                {serviceRecords.slice(0, 3).map((rec) => (
                  <div
                    key={rec.id}
                    onClick={() => handleOpenMobileSection('service')}
                    className="flex items-center justify-between p-2.5 rounded-2xl bg-slate-50 dark:bg-dark-900/60 border border-slate-200/60 dark:border-white/[0.04] active:scale-[0.98] transition-transform cursor-pointer"
                  >
                    <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                      <div className="w-8 h-8 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center flex-shrink-0">
                        <Wrench className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {rec.title}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                          {new Date(rec.date).toLocaleDateString('ru-RU')} • {rec.odometer.toLocaleString('ru-RU')} {vehicle.distance_unit || 'км'}
                        </div>
                      </div>
                    </div>
                    {((rec.total_cost ?? 0) > 0 || ((rec.cost_parts || 0) + (rec.cost_labor || 0)) > 0) && (
                      <div className="text-xs font-mono font-black text-slate-900 dark:text-white flex-shrink-0">
                        {Math.round(rec.total_cost ?? ((rec.cost_parts || 0) + (rec.cost_labor || 0))).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content (with optional Desktop Sidebar layout) */}
      <div className={`${desktopLayout === 'sidebar' ? 'md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-5 md:items-start' : ''} ${mobileSection === 'dashboard' ? 'hidden md:block' : 'block'}`}>
        {desktopLayout === 'sidebar' && (
          <aside className="hidden md:block sticky top-4 bg-white dark:bg-dark-850/95 border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-2.5 shadow-sm space-y-1">
            <div className="px-2.5 pt-1 pb-2 mb-1 border-b border-slate-200/70 dark:border-white/[0.06] text-[10px] font-black uppercase tracking-wider text-slate-400">
              Разделы
            </div>
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id || (tab.id === 'service' && ['service', 'repairs', 'upgrades'].includes(activeTab));
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                    isActive
                      ? 'bg-brand-500/15 text-brand-600 dark:text-brand-400 border border-brand-500/30'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-dark-800 border border-transparent'
                  }`}
                >
                  <span className="flex items-center space-x-2 min-w-0">
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </span>
                  {typeof tab.count === 'number' && (
                    <span className="text-[10px] font-mono opacity-75 flex-shrink-0">{tab.count}</span>
                  )}
                </button>
              );
            })}
          </aside>
        )}
        <div className="space-y-4 min-w-0">
        {/* Service / Repairs / Upgrades Combined Tab */}
        {['service', 'repairs', 'upgrades'].includes(activeTab) && (
          <div className="space-y-3.5">
            {/* Filter Chips + Search and Action Bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              {/* Filter Chips */}
              <div className="flex items-center space-x-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                <button
                  onClick={() => setServiceFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    serviceFilter === 'all'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                      : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Все ({serviceRecords.length})
                </button>
                <button
                  onClick={() => setServiceFilter('service')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    serviceFilter === 'service'
                      ? 'bg-brand-500 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  ТО ({serviceRecords.filter(r => r?.record_type === 'service').length})
                </button>
                <button
                  onClick={() => setServiceFilter('repair')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    serviceFilter === 'repair'
                      ? 'bg-rose-500 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Ремонт ({serviceRecords.filter(r => r?.record_type === 'repair').length})
                </button>
                <button
                  onClick={() => setServiceFilter('upgrade')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    serviceFilter === 'upgrade'
                      ? 'bg-amber-500 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-dark-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Тюнинг ({serviceRecords.filter(r => r?.record_type === 'upgrade').length})
                </button>
              </div>

              {/* Search & Add Record & Expand All */}
              <div className="flex items-center space-x-2">
                <div className="relative flex-1 md:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={recordsSearchQuery}
                    onChange={(e) => setRecordsSearchQuery(e.target.value)}
                    placeholder="Поиск по названию, артикулу..."
                    className="w-full bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-xl pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-brand-500 shadow-sm"
                  />
                  {recordsSearchQuery && (
                    <button
                      onClick={() => setRecordsSearchQuery('')}
                      className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {displayedServiceRecords.some(r => r.description || r.notes || (Array.isArray(r.items) && r.items.length > 0)) && (
                  <button
                    onClick={() => {
                      const recordsWithDetails = displayedServiceRecords.filter(r => r.description || r.notes || (Array.isArray(r.items) && r.items.length > 0));
                      const allOpen = recordsWithDetails.length > 0 && recordsWithDetails.every(r => expandedRecords[r.id]);
                      if (allOpen) {
                        setExpandedRecords({});
                      } else {
                        const next: Record<number, boolean> = {};
                        recordsWithDetails.forEach(r => { next[r.id] = true; });
                        setExpandedRecords(next);
                      }
                    }}
                    className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-white dark:bg-dark-850 hover:bg-slate-100 dark:hover:bg-dark-750 border border-slate-200 dark:border-dark-750 rounded-lg text-xs font-semibold shadow-sm transition flex-shrink-0"
                    title={displayedServiceRecords.some(r => expandedRecords[r.id]) ? 'Свернуть подробности всех записей' : 'Развернуть подробности всех записей'}
                  >
                    {displayedServiceRecords.length > 0 && displayedServiceRecords.filter(r => r.description || r.notes || (Array.isArray(r.items) && r.items.length > 0)).every(r => expandedRecords[r.id]) ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                {isOwner && (
                  <button
                    onClick={() => onOpenServiceModal(serviceFilter === 'all' ? 'service' : serviceFilter as any)}
                    className="hidden md:flex items-center space-x-1.5 text-xs font-bold text-brand-500 hover:text-brand-600 bg-brand-500/10 border border-brand-500/20 px-3 py-1.5 rounded-lg transition-colors flex-shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Добавить запись</span>
                  </button>
                )}
              </div>
            </div>

            {displayedServiceRecords.length === 0 ? (
              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <Wrench className="w-10 h-10 text-slate-400 dark:text-slate-600 mx-auto" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">Записей пока нет</div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Зафиксируйте выполненные работы, замену расходников или ремонт с ценами и запчастями.
                </p>
                {isOwner && (
                  <button
                    onClick={() => onOpenServiceModal(activeTab as any)}
                    className="inline-flex items-center space-x-1.5 bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Добавить запись</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {displayedServiceRecords.map((rec) => {
                  const hasDetails = Boolean(rec.description || rec.notes || (Array.isArray(rec.items) && rec.items.length > 0));
                  const isExpanded = Boolean(expandedRecords[rec.id]);

                  return (
                    <div
                      key={rec.id}
                      className="bg-white dark:bg-dark-850/90 backdrop-blur-md border border-slate-200/80 dark:border-white/[0.07] hover:border-brand-500/30 dark:hover:border-white/15 rounded-2xl p-3.5 sm:p-4 shadow-sm hover:shadow-md transition-all space-y-2.5 group"
                    >
                      {/* Compact Header: Date, Mileage, Title, Tags, Price, Actions */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0 flex-1">
                          {/* Thematic Icon Box */}
                          {rec.record_type === 'upgrade' ? (
                            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-br from-amber-500/15 to-purple-500/15 border border-amber-500/25 flex items-center justify-center text-amber-600 dark:text-amber-400 flex-shrink-0 shadow-sm">
                              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>
                          ) : rec.record_type === 'repair' ? (
                            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-rose-500/10 dark:bg-rose-500/15 border border-rose-500/25 flex items-center justify-center text-rose-600 dark:text-rose-400 flex-shrink-0 shadow-sm">
                              <Wrench className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>
                          ) : (rec.to_tag && /^ТО-\d+$/i.test(String(rec.to_tag).trim())) ? (
                            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-brand-500/10 dark:bg-brand-500/20 border border-brand-500/30 flex items-center justify-center text-brand-600 dark:text-brand-400 flex-shrink-0 shadow-sm">
                              <span className="font-mono text-xs font-black tracking-tight">{String(rec.to_tag).trim()}</span>
                            </div>
                          ) : (
                            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-brand-500/10 dark:bg-brand-500/20 border border-brand-500/30 flex items-center justify-center text-brand-600 dark:text-brand-400 flex-shrink-0 shadow-sm">
                              <Wrench className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>
                          )}

                          {/* Title & Tags */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                              {rec.to_tag ? (
                                String(rec.to_tag).trim().toLowerCase() === 'вне то' ? (
                                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-dark-750 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-dark-700 shrink-0">
                                    Вне ТО
                                  </span>
                                ) : rec.record_type === 'upgrade' ? (
                                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 shrink-0">
                                    <Sparkles className="w-2.5 h-2.5" />
                                    <span>{String(rec.to_tag)}</span>
                                  </span>
                                ) : rec.record_type === 'repair' ? (
                                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25 shrink-0">
                                    <span>{String(rec.to_tag)}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[9.5px] sm:text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-md bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/25 shrink-0">
                                    <span>{String(rec.to_tag)}</span>
                                  </span>
                                )
                              ) : null}
                              <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white break-words leading-snug">
                                {rec.title}
                              </h4>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
                              <span>📅 {new Date(rec.date).toLocaleDateString('ru-RU')}</span>
                              <span>• 🛣️ {Math.round(rec.odometer).toLocaleString('ru-RU')} {vehicle.distance_unit || 'км'}</span>
                              {rec.engine_hours ? (
                                <span>• ⏱️ {rec.engine_hours} м/ч</span>
                              ) : null}
                              {(rec.store || rec.url) ? (
                                <StoreBadge store={rec.store} url={rec.url} size="xs" />
                              ) : null}
                            </div>
                          </div>
                        </div>

                        {/* Price & Action Buttons */}
                        <div className="flex items-center justify-between sm:justify-end space-x-2.5 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-dark-750 flex-shrink-0">
                          <div className="text-left sm:text-right">
                            <div className="text-sm sm:text-base font-extrabold text-brand-600 dark:text-brand-400 font-mono">
                              {(rec.total_cost || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                            </div>
                            {(rec.cost_parts > 0 || rec.cost_labor > 0) && (
                              <div className="text-[9.5px] sm:text-[10px] text-slate-400">
                                {rec.cost_parts > 0 && `Детали: ${rec.cost_parts} `}
                                {rec.cost_labor > 0 && `Работа: ${rec.cost_labor}`}
                              </div>
                            )}
                          </div>

                          {isOwner && (
                            <div className="flex items-center space-x-1 pl-2 border-l border-slate-200 dark:border-dark-750">
                              <button
                                onClick={() => onOpenServiceModal(rec.record_type, rec)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-dark-750 rounded-lg transition"
                                title="Редактировать запись"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteService(rec.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition"
                                title="Удалить запись"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Collapsible Spoiler Trigger */}
                      {hasDetails && (
                        <div className="pt-1.5 border-t border-slate-100 dark:border-dark-750">
                          <button
                            onClick={() => setExpandedRecords(prev => ({ ...prev, [rec.id]: !prev[rec.id] }))}
                            className="w-full flex items-center justify-between text-left text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 transition-colors py-0.5 group"
                          >
                            <div className="flex items-center space-x-1.5 text-[11px] font-medium truncate">
                              {Array.isArray(rec.items) && rec.items.length > 0 ? (
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                  Запчасти и материалы ({rec.items.length})
                                </span>
                              ) : (
                                <span>Подробности и примечания</span>
                              )}
                              {(rec.description || rec.notes) && (
                                <span className="text-[10px] text-slate-400 hidden sm:inline">
                                  {rec.description ? '• описание' : ''} {rec.notes ? '• заметки' : ''}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center space-x-1 text-[11px] font-bold text-brand-500 dark:text-brand-400 group-hover:underline flex-shrink-0 ml-2">
                              <span>{isExpanded ? 'Скрыть' : 'Детали'}</span>
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </div>
                          </button>
                        </div>
                      )}

                      {/* Collapsible Content */}
                      {hasDetails && isExpanded && (
                        <div className="space-y-2.5 pt-1 animate-fadeIn">
                          {(rec.description || rec.notes) && (
                            <div className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-dark-900/60 p-2.5 rounded-xl border border-slate-200 dark:border-dark-750/60 space-y-1">
                              {rec.description && <p>{rec.description}</p>}
                              {rec.notes && <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">📝 {rec.notes}</p>}
                            </div>
                          )}

                          {Array.isArray(rec.items) && rec.items.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
                                Позиции и артикулы ({rec.items.length}):
                              </span>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {rec.items.map((it, idx) => (
                                  <div
                                    key={idx}
                                    className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs bg-slate-50 dark:bg-dark-900 p-2.5 sm:p-3 rounded-xl border border-slate-200 dark:border-dark-750 text-slate-700 dark:text-slate-300 transition-all hover:border-slate-300 dark:hover:border-dark-700"
                                  >
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <div className="flex flex-wrap items-baseline gap-1.5">
                                        <span className="font-semibold text-slate-900 dark:text-white break-words leading-snug">
                                          {it.name}
                                        </span>
                                        {it.brand && (
                                          <span className="text-[10px] text-brand-600 dark:text-brand-400 font-semibold shrink-0">
                                            ({it.brand})
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                        {it.part_number && (
                                          <PartArticleBadge article={it.part_number} brand={it.brand} name={it.name} />
                                        )}
                                        {(it.store || it.url) && (
                                          <StoreBadge store={it.store} url={it.url} size="xs" />
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start shrink-0 font-mono text-right pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-200/60 dark:border-dark-750">
                                      <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap text-xs font-bold">
                                        {Math.round(it.total_price || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                                      </span>
                                      {it.quantity > 1 && it.unit_price > 0 && (
                                        <span className="text-[9.5px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                          {it.quantity} {it.unit || 'шт'} × {Math.round(it.unit_price).toLocaleString('ru-RU')}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Reminders / Planner Tab */}
        {activeTab === 'reminders' && (
          <div className="space-y-4">
            {/* Mobile Header Toolbar (md:hidden) */}
            <div className="md:hidden flex items-center justify-between p-2.5 rounded-2xl bg-white dark:bg-dark-850 border border-slate-200/80 dark:border-white/[0.06] shadow-xs text-xs">
              <div className="flex items-center space-x-1.5 text-slate-600 dark:text-slate-400 font-bold text-[11px]">
                <span>{reminders.length} регламентов</span>
                <span>•</span>
                <span className="text-brand-600 dark:text-brand-400">~{dailyMileage} км/день</span>
              </div>
              {isOwner && isChangan && (
                <button
                  type="button"
                  onClick={async () => {
                    if (window.confirm('Применить заводскую сетку ТО Changan CS55 Plus?')) {
                      try {
                        for (const item of CHANGAN_CS55_PLUS_SCHEDULE) {
                          await api.createReminder(vehicle.id, {
                            title: item.title,
                            category: item.category,
                            icon: item.icon,
                            interval_distance: item.interval_distance,
                            interval_months: item.interval_months,
                            notify_before_distance: item.notify_before_distance,
                            notify_before_days: item.notify_before_days,
                            description: `${item.description}\n\nСпецификация: ${item.spec || 'OEM'}\nАртикул: ${item.article || 'OEM'}\nЗаметка: ${item.notes}`,
                            last_service_odometer: vehicle.current_odometer || 0,
                            last_service_date: new Date().toISOString(),
                          });
                        }
                        const updated = await api.getReminders(vehicle.id);
                        setReminders(updated);
                        await onRefreshVehicle();
                        alert('Заводской регламент ТО Changan CS55 Plus успешно применен!');
                      } catch (err) {
                        alert('Ошибка применения заводских регламентов');
                      }
                    }
                  }}
                  className="px-2 py-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold rounded-lg text-[10.5px] border border-amber-500/20 active:scale-95"
                >
                  ⚡ Сетка ТО
                </button>
              )}
            </div>

            {/* Desktop Toolbar (hidden md:flex) */}
            <div className="hidden md:flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  План регламентов ТО и износа ({reminders.length})
                </span>
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full bg-brand-500/10 text-brand-600 dark:text-brand-400 font-bold border border-brand-500/20"
                  title="Расчетный средний пробег автомобиля для прогноза ТО"
                >
                  ~{dailyMileage} км/день
                </span>
              </div>
              {isOwner && (
                <div className="flex items-center space-x-2">
                  {isChangan && (
                    <button
                      onClick={async () => {
                        if (window.confirm('Применить заводскую сервисную сетку ТО Changan CS55 Plus (7 регламентов с OEM допусками, артикулами и интервалами: масло 0W-20, салонный PM2.5, воздушный, тормозная DOT4 Class 6, свечи иридий, 7DCT, антифриз)?')) {
                          try {
                            for (const item of CHANGAN_CS55_PLUS_SCHEDULE) {
                              await api.createReminder(vehicle.id, {
                                title: item.title,
                                category: item.category,
                                icon: item.icon,
                                interval_distance: item.interval_distance,
                                interval_months: item.interval_months,
                                notify_before_distance: item.notify_before_distance,
                                notify_before_days: item.notify_before_days,
                                description: `${item.description}\n\nСпецификация: ${item.spec || 'OEM'}\nАртикул: ${item.article || 'OEM'}\nЗаметка: ${item.notes}`,
                                last_service_odometer: vehicle.current_odometer || 0,
                                last_service_date: new Date().toISOString(),
                              });
                            }
                            const updated = await api.getReminders(vehicle.id);
                            setReminders(updated);
                            await onRefreshVehicle();
                            alert('Заводской регламент ТО Changan CS55 Plus успешно применен!');
                          } catch (err) {
                            console.error(err);
                            alert('Ошибка применения заводских регламентов');
                          }
                        }
                      }}
                      className="flex items-center space-x-1.5 text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-3 py-1.5 rounded-xl transition-all shadow-sm"
                      title="Загрузить сервисный регламент Changan CS55 Plus"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      <span>⚡ Регламент Changan</span>
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      if (window.confirm('Применить пакет стандартных регламентов (масло ДВС, фильтры, свечи, трансмиссия, антифриз, тормозная жидкость)?')) {
                        try {
                          const updated = await api.applyDefaultReminders(vehicle.id);
                          setReminders(updated);
                          await onRefreshVehicle();
                          alert('Пакет регламентов ТО успешно добавлен!');
                        } catch (err) {
                          alert('Ошибка применения регламентов');
                        }
                      }
                    }}
                    className="flex items-center space-x-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400 bg-slate-100 dark:bg-dark-800 hover:bg-slate-200 dark:hover:bg-dark-750 border border-slate-200 dark:border-dark-700 px-3 py-1.5 rounded-xl transition-all shadow-sm"
                    title="Создать стандартные регламенты ТО"
                  >
                    <span>📋 Стандартный пакет ТО</span>
                  </button>
                  <button
                    onClick={() => onOpenReminderModal()}
                    className="flex items-center space-x-1.5 text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-500 bg-amber-500/10 border border-amber-500/20 px-3 py-1.5 rounded-xl transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Новый регламент</span>
                  </button>
                </div>
              )}
            </div>

            {reminders.length === 0 ? (
              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <CalendarClock className="w-10 h-10 text-slate-400 dark:text-slate-600 mx-auto" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">Регламенты не настроены</div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Добавьте регламент замены масла, фильтров, свечей или колодок, и система заранее предупредит о необходимости ТО.
                </p>
                {isOwner && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    {isChangan && (
                      <button
                        onClick={async () => {
                          if (window.confirm('Применить заводскую сервисную сетку ТО Changan CS55 Plus (7 регламентов с OEM допусками и интервалами)?')) {
                            try {
                              for (const item of CHANGAN_CS55_PLUS_SCHEDULE) {
                                await api.createReminder(vehicle.id, {
                                  title: item.title,
                                  category: item.category,
                                  icon: item.icon,
                                  interval_distance: item.interval_distance,
                                  interval_months: item.interval_months,
                                  notify_before_distance: item.notify_before_distance,
                                  notify_before_days: item.notify_before_days,
                                  description: `${item.description}\n\nСпецификация: ${item.spec || 'OEM'}\nАртикул: ${item.article || 'OEM'}\nЗаметка: ${item.notes}`,
                                  last_service_odometer: vehicle.current_odometer || 0,
                                  last_service_date: new Date().toISOString(),
                                });
                              }
                              const updated = await api.getReminders(vehicle.id);
                              setReminders(updated);
                              await onRefreshVehicle();
                              alert('Заводской регламент ТО Changan CS55 Plus успешно применен!');
                            } catch (err) {
                              console.error(err);
                              alert('Ошибка применения регламентов');
                            }
                          }
                        }}
                        className="inline-flex items-center space-x-1.5 bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-all"
                      >
                        <Zap className="w-4 h-4 fill-white" />
                        <span>⚡ Применить регламент Changan</span>
                      </button>
                    )}
                    <button
                      onClick={() => onOpenReminderModal()}
                      className="inline-flex items-center space-x-1.5 bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-all"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Создать вручную</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                {reminders.map((rem) => {
                  const isOverdue = rem.status === 'overdue';
                  const isDueSoon = rem.status === 'due_soon';
                  const prediction = getPredictiveDueDate(rem, dailyMileage);

                  return (
                    <div
                      key={rem.id}
                      className={`bg-white dark:bg-dark-850 border rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5 transition-all ${
                        isOverdue
                          ? 'border-rose-500/50 shadow-rose-500/5'
                          : isDueSoon
                          ? 'border-amber-500/50'
                          : 'border-slate-200 dark:border-dark-750'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start space-x-2.5 min-w-0">
                          <div className={`w-9 h-9 rounded-xl ${getConsumableItemIcon(rem.title, '').bg} flex items-center justify-center text-lg flex-shrink-0 shadow-2xs`}>
                            {getConsumableItemIcon(rem.title, '').icon}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">{rem.title}</h4>
                            {isOverdue && (
                              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                                Просрочено
                              </span>
                            )}
                            {isDueSoon && (
                              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                Скоро ТО
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Интервал:{' '}
                            {rem.interval_distance ? `${rem.interval_distance.toLocaleString('ru-RU')} ${vehicle.distance_unit || 'км'}` : ''}
                            {rem.interval_distance && rem.interval_hours ? ' / ' : ''}
                            {rem.interval_hours ? `${rem.interval_hours} м/ч` : ''}
                            {(rem.interval_distance || rem.interval_hours) && rem.interval_months ? ' / ' : ''}
                            {rem.interval_months ? `${rem.interval_months} мес.` : ''}
                          </div>

                          {(rem.brand || rem.article || rem.spec) && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mt-1.5 font-mono">
                              {rem.brand && <span className="font-semibold text-slate-700 dark:text-slate-300">{rem.brand}</span>}
                              {rem.spec && <span className="text-slate-400">({rem.spec})</span>}
                              {rem.article && <PartArticleBadge article={rem.article} brand={rem.brand} />}
                            </div>
                          )}
                        </div>
                      </div>

                        {isOwner && (
                          <div className="flex items-center space-x-1 flex-shrink-0">
                            <button
                              onClick={() => onOpenReminderModal(rem)}
                              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-dark-750"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteReminder(rem.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Progress bar */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 dark:text-slate-400">
                            Осталось:{' '}
                            {rem.remaining_distance !== null && rem.remaining_distance !== undefined && (
                              <span
                                className={`font-mono font-bold ${
                                  rem.remaining_distance <= 0 ? 'text-rose-500' : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {Math.round(rem.remaining_distance).toLocaleString('ru-RU')} {vehicle.distance_unit || 'км'}
                              </span>
                            )}
                            {rem.remaining_distance !== null && rem.remaining_hours !== null && ' / '}
                            {rem.remaining_hours !== null && rem.remaining_hours !== undefined && (
                              <span
                                className={`font-mono font-bold ${
                                  rem.remaining_hours <= 0 ? 'text-rose-500' : 'text-cyan-600 dark:text-cyan-400'
                                }`}
                              >
                                {Math.round(rem.remaining_hours)} м/ч
                              </span>
                            )}
                            {rem.remaining_days !== null && rem.remaining_days !== undefined && !rem.remaining_hours && (
                              <span
                                className={`font-bold ${
                                  rem.remaining_days <= 0 ? 'text-rose-500' : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {rem.remaining_days} дн.
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 font-bold">
                            {rem.progress_percentage}%
                          </span>
                        </div>
                        <ProgressBar percentage={rem.progress_percentage} status={rem.status} />

                        {prediction && (
                          <div className="flex items-center space-x-1.5 text-[11px] font-semibold text-brand-600 dark:text-brand-400 pt-0.5">
                            <Sparkles className="w-3.5 h-3.5 flex-shrink-0 animate-pulse text-brand-500" />
                            <span>Прогноз ТО: {prediction.humanDescription}</span>
                          </div>
                        )}
                      </div>

                      {/* Last done baseline, Calendar and Mark Done button */}
                      <div className="flex items-center justify-between pt-2.5 border-t border-slate-200 dark:border-dark-750/70 text-xs">
                        <div className="text-[11px] text-slate-500 truncate mr-2">
                          Было: {Math.round(rem.last_service_odometer).toLocaleString('ru-RU')} {vehicle.distance_unit || 'км'}
                          {rem.last_service_hours ? ` (${rem.last_service_hours} м/ч)` : ''}
                        </div>

                        <div className="flex items-center space-x-1.5 flex-shrink-0">
                          <button
                            onClick={() => {
                              const targetDate = new Date();
                              targetDate.setMonth(targetDate.getMonth() + (rem.interval_months || 6));
                              downloadIcsReminder({
                                title: rem.title,
                                carName: `${vehicle.make} ${vehicle.model}`,
                                licensePlate: vehicle.license_plate,
                                targetDate,
                                odometerTarget: (rem.last_service_odometer || vehicle.current_odometer) + (rem.interval_distance || 7500),
                                distanceUnit: vehicle.distance_unit,
                                oilSpec: vehicle.oil_spec,
                                bookletUrl: `${window.location.origin}/?vehicle=${vehicle.id}`,
                              });
                            }}
                            className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-amber-500/10 rounded-lg transition-colors"
                            title="Добавить напоминание в календарь телефона (.ics)"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                          </button>

                          {isOwner && (
                            <button
                              onClick={() => handleMarkReminderDone(rem.id)}
                              className="flex items-center space-x-1 bg-slate-100 hover:bg-emerald-600 hover:text-white dark:bg-dark-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-dark-700 transition-all"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              <span>Выполнено</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Fuel Logs Tab */}
        {activeTab === 'fuel' && (
          <div className="space-y-4">
            <div className="hidden md:flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Журнал заправок ({fuelLogs.length})
              </span>
              {isOwner && (
                <button
                  onClick={() => onOpenFuelModal()}
                  className="flex items-center space-x-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Добавить заправку</span>
                </button>
              )}
            </div>

            {fuelLogs.length === 0 ? (
              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <Fuel className="w-10 h-10 text-slate-400 dark:text-slate-600 mx-auto" />
                <div className="text-sm font-bold text-slate-900 dark:text-white">Нет записей о заправках</div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Вносите данные о заправках полного бака для точного расчета расхода топлива и стоимости 1 км.
                </p>
                {isOwner && (
                  <button
                    onClick={() => onOpenFuelModal()}
                    className="inline-flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Добавить заправку</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {fuelLogs.length === 1 && !fuelLogs[0].consumption && (
                  <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 p-3.5 rounded-2xl text-xs flex items-start space-x-2.5">
                    <Fuel className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Первая заправка зафиксирована как точка отсчета!</div>
                      <div className="text-[11px] opacity-90 mt-0.5">
                        Расход рассчитывается между заправками методом «от полного до полного». При добавлении <strong>следующей заправки</strong> система автоматически рассчитает точный средний расход (л/100 км) и построит график динамики расхода!
                      </div>
                    </div>
                  </div>
                )}

                {/* Mobile Fuel Cards Feed (md:hidden - no horizontal scroll tables!) */}
                <div className="md:hidden space-y-2.5">
                  {fuelLogs.map((f) => (
                    <div
                      key={f.id}
                      className="p-3.5 rounded-2xl bg-white dark:bg-dark-850 border border-slate-200/80 dark:border-white/[0.06] shadow-xs space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                            <Fuel className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {f.gas_station || 'Заправка'} {f.fuel_grade ? `• ${f.fuel_grade}` : ''}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {new Date(f.date).toLocaleDateString('ru-RU')}
                            </div>
                          </div>
                        </div>

                        <div className="text-right flex-shrink-0">
                          <div className="text-sm font-black font-mono text-brand-600 dark:text-brand-400">
                            {Math.round(f.total_cost || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {f.unit_price} {vehicle.currency || '₽'}/л
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/[0.04] text-[11px] font-mono">
                        <div className="flex items-center space-x-2.5">
                          <span className="text-slate-800 dark:text-slate-200 font-bold">
                            {f.fuel_amount} {vehicle.fuel_unit}
                          </span>
                          <span className="text-slate-400">
                            {Math.round(f.odometer).toLocaleString('ru-RU')} {vehicle.distance_unit || 'км'}
                          </span>
                        </div>

                        <div className="flex items-center space-x-2">
                          {f.consumption ? (
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              {f.consumption} л/100
                            </span>
                          ) : (
                            <span className="text-[9px] text-slate-400 font-semibold">
                              Точка отсчета
                            </span>
                          )}

                          {isOwner && (
                            <div className="flex items-center space-x-1 pl-1">
                              <button
                                type="button"
                                onClick={() => onOpenFuelModal(f)}
                                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                title="Редактировать"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteFuel(f.id)}
                                className="p-1 text-slate-400 hover:text-rose-500"
                                title="Удалить"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Fuel Table (hidden md:block) */}
                <div className="hidden md:block bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto w-full">
                  <table className="w-full text-left text-xs min-w-[620px]">
                    <thead className="bg-slate-100 dark:bg-dark-900 border-b border-slate-200 dark:border-dark-750 text-slate-600 dark:text-slate-400 font-bold uppercase text-[10px]">
                      <tr>
                        <th className="p-3">Дата</th>
                        <th className="p-3">Пробег</th>
                        <th className="p-3">Объем</th>
                        <th className="p-3">Цена/л</th>
                        <th className="p-3">Расход</th>
                        <th className="p-3">Сумма</th>
                        <th className="p-3">АЗС / Топливо</th>
                        {isOwner && <th className="p-3 text-right">Действия</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-dark-750 text-slate-700 dark:text-slate-300">
                      {fuelLogs.map((f) => (
                        <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-dark-800/60 transition-colors">
                          <td className="p-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                            {new Date(f.date).toLocaleDateString('ru-RU')}
                          </td>
                          <td className="p-3 font-mono whitespace-nowrap">
                            {Math.round(f.odometer).toLocaleString('ru-RU')} {vehicle.distance_unit || 'км'}
                          </td>
                          <td className="p-3 font-mono whitespace-nowrap">
                            {f.fuel_amount} {vehicle.fuel_unit}
                          </td>
                          <td className="p-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {f.unit_price} {vehicle.currency || '₽'}
                          </td>
                          <td className="p-3 font-mono font-bold whitespace-nowrap">
                            {f.consumption ? (
                              <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                                {f.consumption} л/100км
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-dark-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-dark-700" title="Первая заправка является точкой отсчета. Расход будет рассчитан на следующей заправке.">
                                Точка отсчёта
                              </span>
                            )}
                          </td>
                          <td className="p-3 font-mono font-extrabold text-brand-600 dark:text-brand-400 whitespace-nowrap">
                            {(f.total_cost || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                          </td>
                          <td className="p-3 text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                            {f.gas_station || f.fuel_grade ? (
                              <span>
                                {f.gas_station} {f.fuel_grade && `(${f.fuel_grade})`}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          {isOwner && (
                            <td className="p-3 text-right whitespace-nowrap">
                              <button
                                onClick={() => onOpenFuelModal(f)}
                                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white mr-1"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteFuel(f.id)}
                                className="p-1 text-slate-400 hover:text-rose-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Analytics Tab (All Costs Breakdown & History) */}
        {activeTab === 'analytics' && analytics && (
          <div className="space-y-4 sm:space-y-6">
            {/* Cost per 1 km Breakdown Banner */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-emerald-500/10 border border-emerald-500/25 p-3.5 rounded-2xl">
                <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300 block">
                  ⛽ Топливо / 1 км
                </span>
                <div className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono mt-0.5">
                  {analytics.fuel_cost_per_distance != null && analytics.fuel_cost_per_distance > 0
                    ? `${Number(analytics.fuel_cost_per_distance).toFixed(2)} ${vehicle.currency || '₽'}/км`
                    : '—'}
                </div>
                <span className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80 block mt-0.5">
                  Только прямые затраты на топливо
                </span>
              </div>

              <div className="bg-brand-500/10 border border-brand-500/25 p-3.5 rounded-2xl">
                <span className="text-[10px] uppercase font-bold text-brand-700 dark:text-brand-300 block">
                  🔧 ТО и запчасти / 1 км
                </span>
                <div className="text-base sm:text-lg font-black text-brand-600 dark:text-brand-400 font-mono mt-0.5">
                  {analytics.service_cost_per_distance != null && analytics.service_cost_per_distance > 0
                    ? `${Number(analytics.service_cost_per_distance).toFixed(2)} ${vehicle.currency || '₽'}/км`
                    : '—'}
                </div>
                <span className="text-[11px] text-brand-600/80 dark:text-brand-400/80 block mt-0.5">
                  Обслуживание, расходники и ремонты
                </span>
              </div>

              <div className="bg-amber-500/10 border border-amber-500/25 p-3.5 rounded-2xl">
                <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-300 block">
                  💰 Полная себестоимость / 1 км
                </span>
                <div className="text-base sm:text-lg font-black text-amber-600 dark:text-amber-400 font-mono mt-0.5">
                  {analytics.cost_per_distance_unit != null && analytics.cost_per_distance_unit > 0
                    ? `${Number(analytics.cost_per_distance_unit).toFixed(2)} ${vehicle.currency || '₽'}/${vehicle.distance_unit || 'км'}`
                    : '—'}
                </div>
                <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80 block mt-0.5">
                  Все расходы: топливо, ТО, шины, страховки
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-3.5 sm:p-4 rounded-2xl shadow-sm">
                <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                  ТО и Ремонты
                </span>
                <div className="text-base sm:text-lg font-extrabold text-brand-600 dark:text-brand-400 mt-1 font-mono">
                  {(((analytics?.total_service_spend || 0) + (analytics?.total_repair_spend || 0))).toLocaleString('ru-RU')}{' '}
                  <span className="text-xs font-sans text-slate-400">{vehicle.currency || '₽'}</span>
                </div>
              </div>

              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-3.5 sm:p-4 rounded-2xl shadow-sm">
                <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                  Топливо
                </span>
                <div className="text-base sm:text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 font-mono">
                  {(analytics?.total_fuel_spend || 0).toLocaleString('ru-RU')}{' '}
                  <span className="text-xs font-sans text-slate-400">{vehicle.currency || '₽'}</span>
                </div>
              </div>

              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-3.5 sm:p-4 rounded-2xl shadow-sm">
                <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                  Тюнинг & Допы
                </span>
                <div className="text-base sm:text-lg font-extrabold text-amber-600 dark:text-amber-400 mt-1 font-mono">
                  {(analytics?.total_upgrade_spend || 0).toLocaleString('ru-RU')}{' '}
                  <span className="text-xs font-sans text-slate-400">{vehicle.currency || '₽'}</span>
                </div>
              </div>

              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-3.5 sm:p-4 rounded-2xl shadow-sm">
                <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                  Шины и Колеса
                </span>
                <div className="text-base sm:text-lg font-extrabold text-cyan-600 dark:text-cyan-400 mt-1 font-mono">
                  {(analytics?.total_tyre_spend || 0).toLocaleString('ru-RU')}{' '}
                  <span className="text-xs font-sans text-slate-400">{vehicle.currency || '₽'}</span>
                </div>
              </div>

              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-3.5 sm:p-4 rounded-2xl shadow-sm col-span-2 sm:col-span-1">
                <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                  Страховки
                </span>
                <div className="text-base sm:text-lg font-extrabold text-purple-600 dark:text-purple-400 mt-1 font-mono">
                  {(analytics?.total_document_spend || 0).toLocaleString('ru-RU')}{' '}
                  <span className="text-xs font-sans text-slate-400">{vehicle.currency || '₽'}</span>
                </div>
              </div>
            </div>

            {/* TCO & Cost of Ownership Forecast - App Standard Theme Style */}
            {(() => {
              const startDate = vehicle.purchase_date || vehicle.created_at;
              const days = startDate
                ? Math.max(1, Math.round((new Date().getTime() - new Date(startDate).getTime()) / (1000 * 3600 * 24)))
                : 30;
              const costPerDay = Math.round((analytics?.total_spend || 0) / days);
              const costPerMonth = Math.round(costPerDay * 30.5);
              const forecastYear = Math.round(costPerDay * 365);

              return (
                <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-sm space-y-3.5 transition-colors">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center space-x-2.5">
                      <div className="w-9 h-9 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-base border border-brand-100 dark:border-brand-500/20">
                        💰
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                            TCO: Стоимость владения автомобилем
                          </h4>
                          <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-md bg-brand-50 dark:bg-brand-500/15 text-brand-600 dark:text-brand-400 border border-brand-200 dark:border-brand-500/25">
                            Прогноз
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Все расходы (топливо, ТО, ремонты, шины, документы) за {days} {days === 1 ? 'день' : days < 5 ? 'дня' : 'дней'}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-dark-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-dark-700">
                      Итого: <span className="text-brand-600 dark:text-brand-400 font-extrabold">{(analytics?.total_spend || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-0.5">
                    <div className="bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 p-3.5 rounded-xl sm:rounded-2xl space-y-1 transition-colors">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">В день</span>
                        <span className="text-[10px] text-brand-600 dark:text-brand-400 font-mono font-semibold">24 часа</span>
                      </div>
                      <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white font-mono">
                        ~{costPerDay.toLocaleString('ru-RU')} <span className="text-xs font-sans text-brand-600 dark:text-brand-400 font-bold">{vehicle.currency || '₽'}/день</span>
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Среднесуточный расход</span>
                    </div>

                    <div className="bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 p-3.5 rounded-xl sm:rounded-2xl space-y-1 transition-colors">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">В месяц</span>
                        <span className="text-[10px] text-sky-600 dark:text-sky-400 font-mono font-semibold">~30.5 дн.</span>
                      </div>
                      <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white font-mono">
                        ~{costPerMonth.toLocaleString('ru-RU')} <span className="text-xs font-sans text-sky-600 dark:text-sky-400 font-bold">{vehicle.currency || '₽'}/мес</span>
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">При текущем темпе</span>
                    </div>

                    <div className="bg-slate-50 dark:bg-dark-900 border border-slate-200 dark:border-dark-750 p-3.5 rounded-xl sm:rounded-2xl space-y-1 transition-colors">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">Прогноз на 1 год</span>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-semibold">365 дн.</span>
                      </div>
                      <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white font-mono">
                        ~{forecastYear.toLocaleString('ru-RU')} <span className="text-xs font-sans text-emerald-600 dark:text-emerald-400 font-bold">{vehicle.currency || '₽'}/год</span>
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Ориентир на 12 месяцев</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-4 sm:p-5 rounded-2xl space-y-4 shadow-sm">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Структура всех расходов</h4>
                {analytics.categories.length > 0 ? (
                  <div className="h-60 sm:h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analytics.categories}
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={85}
                          paddingAngle={3}
                          dataKey="amount"
                          nameKey="category"
                        >
                          {analytics.categories.map((_, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip content={<CustomPieTooltip />} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-60 flex items-center justify-center text-xs text-slate-400">
                    Недостаточно данных для графика
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 p-4 sm:p-5 rounded-2xl space-y-4 shadow-sm">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">Расходы по месяцам</h4>
                {analytics.monthly_costs.length > 0 ? (
                  <div className="h-60 sm:h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.monthly_costs}>
                        <XAxis dataKey="month" stroke="#718096" fontSize={10} />
                        <YAxis stroke="#718096" fontSize={10} />
                        <Tooltip content={<CustomBarTooltip />} />
                        <Legend />
                        <Bar dataKey="service_cost" name="ТО" stackId="a" fill="#0284c7" />
                        <Bar dataKey="repair_cost" name="Ремонт" stackId="a" fill="#e11d48" />
                        <Bar dataKey="upgrade_cost" name="Тюнинг" stackId="a" fill="#059669" />
                        <Bar dataKey="fuel_cost" name="Топливо" stackId="a" fill="#d97706" />
                        <Bar dataKey="tyre_cost" name="Шины" stackId="a" fill="#0891b2" />
                        <Bar dataKey="document_cost" name="Страховки" stackId="a" fill="#7c3aed" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-60 flex items-center justify-center text-xs text-slate-400">
                    Недостаточно данных для графика
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Consumables Tab */}
        {activeTab === 'specs' && (
          <ConsumablesTab
            vehicle={vehicle}
            consumables={consumables}
            isOwner={isOwner}
            onRefresh={loadData}
            onOpenModal={(item) => {
              setEditingConsumable(item || null);
              setIsConsumableModalOpen(true);
            }}
          />
        )}

        {/* Tyres Tab */}
        {activeTab === 'tyres' && (
              <div className="space-y-4">
                <div className="hidden md:flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Комплекты шин и дисков ({tyres.length})
                  </span>
                  {isOwner && (
                    <button
                      onClick={() => onOpenTyreModal()}
                      className="flex items-center space-x-1.5 text-xs font-bold text-brand-500 hover:text-brand-600 bg-brand-500/10 border border-brand-500/20 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Добавить комплект</span>
                    </button>
                  )}
                </div>

                {/* Quick Season Swap Banner */}
                {isOwner && (
                  <div className="bg-white dark:bg-dark-850 border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-2.5 sm:p-3 shadow-xs flex items-center justify-between gap-2">
                    <div className="flex items-center space-x-2 min-w-0">
                      <RefreshCw className="w-3.5 h-3.5 text-brand-500 flex-shrink-0" />
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                        Сезонная переобувка:
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSeasonSwap('summer')}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-bold text-xs shadow-2xs transition"
                      >
                        ☀️ Лето
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSeasonSwap('winter')}
                        className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold text-xs shadow-2xs transition"
                      >
                        ❄️ Зима
                      </button>
                    </div>
                  </div>
                )}

                {tyres.length === 0 ? (
                  <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl p-8 sm:p-10 text-center space-y-3">
                    <TireIcon className="w-10 h-10 text-slate-400 dark:text-slate-600 mx-auto" />
                    <div className="text-sm font-bold text-slate-900 dark:text-white">Комплекты шин не добавлены</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Ведите учет летнего и зимнего комплектов резины, глубины остатка протектора в мм и пробега.
                    </p>
                    {isOwner && (
                      <button
                        onClick={() => onOpenTyreModal()}
                        className="inline-flex items-center space-x-1.5 bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl text-xs font-bold"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Добавить комплект</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                    {tyres.map((t) => (
                      <div
                        key={t.id}
                        className={`bg-white dark:bg-dark-850 border rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5 transition-all ${
                          t.is_active ? 'border-brand-500/60 bg-brand-500/5 dark:bg-dark-850/90' : 'border-slate-200 dark:border-dark-750'
                        }`}
                      >
                        <div className="flex items-start justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">{t.name}</h4>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                  t.season === 'summer'
                                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                                    : 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20'
                                }`}
                              >
                                {t.season === 'summer' ? '☀️ Летние' : '❄️ Зимние'}
                              </span>
                              {t.is_active && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                  На авто
                                </span>
                              )}
                            </div>
                            {t.brand_model && (
                              <div className="text-xs text-slate-700 dark:text-slate-300 font-semibold mt-1 truncate">
                                {t.brand_model} {t.size && <span className="font-mono text-slate-400">({t.size})</span>}
                              </div>
                            )}
                            {(t.purchase_date || t.dot_code) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5 font-medium">
                                {t.purchase_date && (
                                  <span>📅 Куплены: {new Date(t.purchase_date).toLocaleDateString('ru-RU')}</span>
                                )}
                                {t.dot_code && (() => {
                                  const dotInfo = parseDotCode(t.dot_code);
                                  if (!dotInfo) {
                                    return <span className="font-mono text-slate-400">• DOT {t.dot_code}</span>;
                                  }
                                  return (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${dotInfo.badgeBg} ${dotInfo.badgeColor} ${dotInfo.badgeBorder}`}
                                      title={dotInfo.recommendation}
                                    >
                                      DOT {dotInfo.raw} ({dotInfo.statusLabel})
                                    </span>
                                  );
                                })()}
                              </div>
                            )}

                            {(t.install_date || (t.service_cost && t.service_cost > 0)) && (
                              <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1.5 flex flex-wrap items-center gap-1.5 font-medium bg-slate-50/90 dark:bg-dark-900/90 px-2.5 py-1 rounded-xl border border-slate-200/70 dark:border-dark-750">
                                {t.install_date && (
                                  <span className="flex items-center space-x-1">
                                    <span className="text-brand-500 font-bold">🔄 Смена:</span>
                                    <span>{new Date(t.install_date).toLocaleDateString('ru-RU')}</span>
                                  </span>
                                )}
                                {t.install_mileage ? (
                                  <span className="text-slate-400 font-mono text-[10.5px]">
                                    (на {Math.round(t.install_mileage).toLocaleString('ru-RU')} км)
                                  </span>
                                ) : null}
                                {t.service_cost && t.service_cost > 0 ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-bold font-mono text-[10.5px]">
                                    • Шиномонтаж: {Math.round(t.service_cost).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </div>

                          {isOwner && (
                            <div className="flex items-center space-x-1 flex-shrink-0">
                              <button
                                onClick={() => onOpenTyreModal(t)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-dark-750"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteTyre(t.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-500/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Wheel Rims & TPMS Block (Collapsible on mobile to eliminate clutter) */}
                        {(t.has_separate_rims || t.tpms_has_sensors || t.tpms_fl_id || t.tpms_fr_id || t.tpms_rl_id || t.tpms_rr_id || t.tpms_sensors) && (
                          <div className="space-y-2">
                            {/* Mobile Toggle Button */}
                            <button
                              type="button"
                              onClick={() => setExpandedTpmsId(expandedTpmsId === t.id ? null : t.id)}
                              className="md:hidden w-full flex items-center justify-between py-1.5 px-2.5 rounded-xl bg-slate-100/80 dark:bg-dark-800/80 hover:bg-slate-200/80 text-[11px] font-bold text-slate-700 dark:text-slate-300 transition"
                            >
                              <span className="flex items-center gap-1.5">
                                <CircleDot className="w-3.5 h-3.5 text-cyan-500" />
                                <span>Параметры дисков и датчики TPMS</span>
                              </span>
                              {expandedTpmsId === t.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>

                            {/* Details (always shown on desktop, toggle on mobile) */}
                            <div className={`${expandedTpmsId === t.id ? 'block' : 'hidden'} md:block space-y-2`}>
                              {/* Wheel Rims Info (if set) */}
                              {t.has_separate_rims && (
                                <div className="bg-slate-100 dark:bg-dark-900/60 p-2 sm:p-2.5 rounded-xl border border-slate-200 dark:border-dark-750 text-xs space-y-1">
                                  <div className="flex items-center justify-between text-slate-800 dark:text-slate-200 font-semibold text-[11px]">
                                    <span className="flex items-center gap-1 truncate mr-2">
                                      <CircleDot className="w-3 h-3 text-amber-500 flex-shrink-0" />
                                      Диски: {t.rims_brand_model || 'Отдельные диски'}
                                      {t.rims_size && <span className="font-mono text-slate-500 font-normal"> ({t.rims_size})</span>}
                                    </span>
                                    {t.rims_price > 0 && (
                                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400 flex-shrink-0">
                                        {(t.rims_price || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                                      </span>
                                    )}
                                  </div>
                                  {t.rims_purchase_date && (
                                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                      📅 Покупка: {new Date(t.rims_purchase_date).toLocaleDateString('ru-RU')}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* TPMS Sensors Block (if configured) */}
                              {(t.tpms_has_sensors || t.tpms_fl_id || t.tpms_fr_id || t.tpms_rl_id || t.tpms_rr_id || t.tpms_sensors) && (
                                <div className="bg-cyan-500/5 dark:bg-cyan-950/20 p-2.5 rounded-xl border border-cyan-500/20 dark:border-cyan-500/30 text-xs space-y-2">
                                  <div className="flex items-center justify-between text-slate-800 dark:text-slate-200 font-semibold text-[11px]">
                                    <span className="flex items-center gap-1 text-cyan-700 dark:text-cyan-400 font-bold">
                                      <CircleDot className="w-3.5 h-3.5 text-cyan-500 flex-shrink-0" />
                                      <span>Датчики TPMS {t.tpms_frequency ? `(${t.tpms_frequency})` : ''}</span>
                                      {t.tpms_brand && <span className="font-normal text-slate-500 dark:text-slate-400">• {t.tpms_brand}</span>}
                                    </span>
                                    {t.tpms_pressure_bar && (
                                      <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 font-bold">
                                        {t.tpms_pressure_bar} бар
                                      </span>
                                    )}
                                  </div>

                                  {/* 4 Wheels IDs */}
                                  {(t.tpms_fl_id || t.tpms_fr_id || t.tpms_rl_id || t.tpms_rr_id) ? (
                                    <div className="space-y-1.5">
                                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono">
                                        <div className="bg-white/90 dark:bg-dark-900/90 px-2 py-1 rounded border border-slate-200 dark:border-dark-750 flex items-center justify-between">
                                          <span className="text-slate-400 text-[10px]">FL (ПЛ):</span>
                                          <span className="font-bold text-slate-800 dark:text-slate-200">{t.tpms_fl_id || '—'}</span>
                                        </div>
                                        <div className="bg-white/90 dark:bg-dark-900/90 px-2 py-1 rounded border border-slate-200 dark:border-dark-750 flex items-center justify-between">
                                          <span className="text-slate-400 text-[10px]">FR (ПП):</span>
                                          <span className="font-bold text-slate-800 dark:text-slate-200">{t.tpms_fr_id || '—'}</span>
                                        </div>
                                        <div className="bg-white/90 dark:bg-dark-900/90 px-2 py-1 rounded border border-slate-200 dark:border-dark-750 flex items-center justify-between">
                                          <span className="text-slate-400 text-[10px]">RL (ЗЛ):</span>
                                          <span className="font-bold text-slate-800 dark:text-slate-200">{t.tpms_rl_id || '—'}</span>
                                        </div>
                                        <div className="bg-white/90 dark:bg-dark-900/90 px-2 py-1 rounded border border-slate-200 dark:border-dark-750 flex items-center justify-between">
                                          <span className="text-slate-400 text-[10px]">RR (ЗП):</span>
                                          <span className="font-bold text-slate-800 dark:text-slate-200">{t.tpms_rr_id || '—'}</span>
                                        </div>
                                      </div>
                                      <div className="flex justify-end">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const parts = [];
                                            if (t.tpms_fl_id) parts.push(`FL: ${t.tpms_fl_id}`);
                                            if (t.tpms_fr_id) parts.push(`FR: ${t.tpms_fr_id}`);
                                            if (t.tpms_rl_id) parts.push(`RL: ${t.tpms_rl_id}`);
                                            if (t.tpms_rr_id) parts.push(`RR: ${t.tpms_rr_id}`);
                                            if (parts.length) {
                                              navigator.clipboard.writeText(parts.join(' | '));
                                              setCopiedTpmsId(t.id);
                                              setTimeout(() => setCopiedTpmsId(null), 1500);
                                            }
                                          }}
                                          className="text-[10px] text-cyan-600 dark:text-cyan-400 hover:text-cyan-700 dark:hover:text-cyan-300 flex items-center gap-1 font-semibold transition"
                                          title="Скопировать все 4 ID колес"
                                        >
                                          {copiedTpmsId === t.id ? (
                                            <>
                                              <Check className="w-3 h-3 text-emerald-500" />
                                              <span className="text-emerald-500 font-bold">Скопировано!</span>
                                            </>
                                          ) : (
                                            <>
                                              <Copy className="w-3 h-3" />
                                              <span>Скопировать все ID</span>
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    t.tpms_sensors && (
                                      <div className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                                        📡 {t.tpms_sensors}
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-dark-900/80 p-2.5 sm:p-3 rounded-xl border border-slate-200 dark:border-dark-750 text-xs">
                          <div>
                            <span className="text-[10px] text-slate-500 uppercase font-bold block">
                              Пробег
                            </span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                              {Math.round(t.current_km).toLocaleString('ru-RU')} км
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 uppercase font-bold block">
                              Протектор
                            </span>
                            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                              {t.tread_depth_mm} мм
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2.5 border-t border-slate-200 dark:border-dark-750/70 text-xs">
                          <div className="text-slate-500 dark:text-slate-400 truncate mr-2">
                            {t.storage_location && <span>📍 {t.storage_location}</span>}
                            {(t.total_price > 0 || (t.rims_price && t.rims_price > 0) || (t.service_cost && t.service_cost > 0)) && (
                              <span
                                className="block font-mono text-brand-600 dark:text-brand-400 font-bold text-[11px]"
                                title={`Шины: ${t.total_price || 0} ${vehicle.currency || '₽'}${t.rims_price ? ` + Диски: ${t.rims_price} ${vehicle.currency || '₽'}` : ''}${t.service_cost ? ` + Шиномонтаж: ${t.service_cost} ${vehicle.currency || '₽'}` : ''}`}
                              >
                                Итого: {(t.total_price + (t.rims_price || 0) + (t.service_cost || 0)).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                              </span>
                            )}
                          </div>

                          {!t.is_active ? (
                            isOwner ? (
                              <button
                                type="button"
                                onClick={() => handleOpenSwapModal(t)}
                                className="flex items-center space-x-1.5 bg-brand-500/10 hover:bg-brand-500 text-brand-600 dark:text-brand-400 hover:text-white px-2.5 py-1 rounded-xl text-xs font-bold border border-brand-500/20 hover:border-brand-500 transition-all flex-shrink-0 active:scale-95 shadow-2xs"
                              >
                                <TireIcon className="w-3.5 h-3.5" />
                                <span>На авто</span>
                              </button>
                            ) : null
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[11px] flex items-center gap-1 flex-shrink-0">
                              <CheckCircle className="w-3.5 h-3.5" />
                              Активен
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Intelligent Tyre Rotation Widget for active tyre set */}
                {(() => {
                  const activeTyre = tyres.find((t) => t.is_active) || tyres[0];
                  if (!activeTyre) return null;
                  return (
                    <div className="pt-2">
                      <div className="bg-white dark:bg-dark-850 border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-3 shadow-xs">
                        <button
                          type="button"
                          onClick={() => setIsRotationWidgetOpen(!isRotationWidgetOpen)}
                          className="w-full flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200"
                        >
                          <span className="flex items-center gap-2">
                            <RotateCcw className="w-4 h-4 text-brand-500" />
                            <span>Схема ротации и перестановки колёс</span>
                          </span>
                          {isRotationWidgetOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                        </button>
                        {isRotationWidgetOpen && (
                          <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] mt-3">
                            <TyreRotationWidget
                              tyre={activeTyre}
                              vehicle={vehicle}
                              onRotated={async () => {
                                await loadData();
                                await onRefreshVehicle();
                              }}
                              onUpdateTyre={(updated) => {
                                setTyres((prev) =>
                                  prev.map((item) => (String(item.id) === String(activeTyre.id) ? { ...item, ...updated } : item))
                                );
                              }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

        {/* Documents Tab */}
        {activeTab === 'documents' && (
              <div className="space-y-4">
                <div className="hidden md:flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Документы, страховки и сроки ({documents.length})
                  </span>
                  {isOwner && (
                    <button
                      onClick={() => onOpenDocModal()}
                      className="flex items-center space-x-1.5 text-xs font-bold text-brand-500 hover:text-brand-600 bg-brand-500/10 border border-brand-500/20 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Добавить документ</span>
                    </button>
                  )}
                </div>

                {documents.length === 0 ? (
                  <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750 rounded-2xl p-8 sm:p-10 text-center space-y-3">
                    <FileText className="w-10 h-10 text-slate-400 dark:text-slate-600 mx-auto" />
                    <div className="text-sm font-bold text-slate-900 dark:text-white">Документы не добавлены</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Сохраняйте полисы ОСАГО/КАСКО, диагностические карты техосмотра и важные заметки с напоминанием о сроках окончания.
                    </p>
                    {isOwner && (
                      <button
                        onClick={() => onOpenDocModal()}
                        className="inline-flex items-center space-x-1.5 bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl text-xs font-bold"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Добавить документ</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                    {documents.map((doc) => (
                      <div
                        key={doc.id}
                        className={`bg-white dark:bg-dark-850 border rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 ${
                          doc.is_expired
                            ? 'border-rose-500/50'
                            : doc.days_until_expiration && doc.days_until_expiration <= 30
                            ? 'border-amber-500/50'
                            : 'border-slate-200 dark:border-dark-750'
                        }`}
                      >
                        <div className="flex items-start justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white">{doc.title}</h4>
                              {doc.company && (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-dark-800 text-brand-600 dark:text-brand-400 border border-slate-200 dark:border-brand-500/20">
                                  {doc.company}
                                </span>
                              )}
                            </div>
                            {doc.document_number && (
                              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono block mt-0.5">
                                № {doc.document_number}
                              </span>
                            )}
                          </div>

                          {isOwner && (
                            <div className="flex items-center space-x-1 flex-shrink-0">
                              <button
                                onClick={() => onOpenDocModal(doc)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-dark-750"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteDoc(doc.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-500/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {doc.expiration_date && (
                          <div className="flex items-center justify-between bg-slate-50 dark:bg-dark-900/80 p-2.5 sm:p-3 rounded-xl border border-slate-200 dark:border-dark-750">
                            <span className="text-xs text-slate-600 dark:text-slate-400">
                              Действует до: {new Date(doc.expiration_date).toLocaleDateString('ru-RU')}
                            </span>
                            {doc.is_expired ? (
                              <span className="text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                                Истёк!
                              </span>
                            ) : (
                              <span
                                className={`text-xs font-bold px-2 py-0.5 rounded ${
                                  doc.days_until_expiration && doc.days_until_expiration <= 30
                                    ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20'
                                    : 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20'
                                }`}
                              >
                                Осталось {doc.days_until_expiration} дн.
                              </span>
                            )}
                          </div>
                        )}

                        {doc.attachments && doc.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {doc.attachments.map((att) => {
                              const isImg = isImageAttachment(att);
                              return (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() => setViewingDocAttachment({ docId: doc.id, attachment: att })}
                                  className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-dark-800 hover:bg-brand-500/15 hover:text-brand-600 dark:hover:text-brand-400 border border-slate-200 dark:border-dark-700 hover:border-brand-500/40 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition max-w-full"
                                  title={`Открыть: ${att.file_name}`}
                                >
                                  <span className="flex-shrink-0">{isImg ? '🖼' : '📄'}</span>
                                  <span className="truncate max-w-[140px]">{att.file_name}</span>
                                  <span className="text-[10px] font-mono text-slate-400 flex-shrink-0">
                                    {formatFileSize(att.file_size)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200 dark:border-dark-750/60">
                          {doc.price > 0 && (
                            <span className="font-mono text-brand-600 dark:text-brand-400 font-bold">
                              {(doc.price || 0).toLocaleString('ru-RU')} {vehicle.currency || '₽'}
                            </span>
                          )}
                          {doc.notes && (
                            <span className="text-slate-500 dark:text-slate-400 italic text-[11px] truncate max-w-[180px]">
                              {doc.notes}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

        {/* Knowledge Base / Wiki Tab (Lazy Loaded) */}
        {activeTab === 'wiki' && (
          <Suspense
            fallback={
              <div className="flex flex-col items-center justify-center p-16 text-slate-400 bg-white dark:bg-dark-900 rounded-2xl border border-slate-200 dark:border-dark-800 shadow-sm">
                <RefreshCw className="w-8 h-8 animate-spin text-brand-500 mb-3" />
                <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  Загрузка базы знаний Changan...
                </span>
              </div>
            }
          >
            <KnowledgeBaseTab
              vehicleMake={vehicle.make}
              vehicleModel={vehicle.model}
            />
          </Suspense>
        )}
        </div>
      </div>

      {/* Quick Mileage Update Modal */}
      {isQuickMileageOpen && (
        <QuickMileageModal
          isOpen={isQuickMileageOpen}
          onClose={() => setIsQuickMileageOpen(false)}
          vehicle={vehicle}
          onSave={async (odo, hours) => {
            const updatePayload: any = { current_odometer: odo };
            if (hours !== undefined && !isNaN(hours) && hours >= 0) {
              updatePayload.current_engine_hours = hours;
            }
            await api.updateVehicle(vehicle.id, updatePayload);
            await onRefreshVehicle();
            await loadData();
          }}
        />
      )}

      {/* QR Booklet & Under-hood Sticker Modal */}
      {isQrModalOpen && (
        <QrBookletModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
          vehicle={vehicle}
          reminders={reminders}
          records={serviceRecords}
        />
      )}

      {/* Public Digital Booklet Share Modal */}
      {isPublicShareModalOpen && (
        <PublicShareModal
          vehicle={vehicle}
          isOpen={isPublicShareModalOpen}
          onClose={() => setIsPublicShareModalOpen(false)}
          onUpdateVehicle={async (updated) => {
            await api.updateVehicle(vehicle.id, updated as any);
            await onRefreshVehicle();
            await loadData();
          }}
        />
      )}

      {/* StarLine S96 Telematics Modal */}
      {isStarLineModalOpen && (
        <StarLineModal
          isOpen={isStarLineModalOpen}
          onClose={() => setIsStarLineModalOpen(false)}
          vehicle={vehicle}
          onSuccess={async () => {
            await onRefreshVehicle();
            await loadData();
          }}
        />
      )}

      {/* Vehicle Consumable Modal */}
      {isConsumableModalOpen && (
        <ConsumableModal
          isOpen={isConsumableModalOpen}
          onClose={() => {
            setIsConsumableModalOpen(false);
            setEditingConsumable(null);
          }}
          onSave={handleSaveConsumable}
          consumable={editingConsumable}
          vehicle={vehicle}
        />
      )}


      {/* Tyre Swap Modal */}
      {isSwapModalOpen && swappingTyre && (
        <TyreSwapModal
          isOpen={isSwapModalOpen}
          onClose={() => {
            setIsSwapModalOpen(false);
            setSwappingTyre(null);
          }}
          targetTyre={swappingTyre}
          vehicle={vehicle}
          onConfirm={handleConfirmTyreSwap}
        />
      )}

      {viewingDocAttachment && (
        <DocumentAttachmentViewer
          isOpen={Boolean(viewingDocAttachment)}
          onClose={() => setViewingDocAttachment(null)}
          docId={viewingDocAttachment.docId}
          attachment={viewingDocAttachment.attachment}
        />
      )}

      {/* Vehicle Tools & Options Modal */}
      <VehicleToolsModal
        isOpen={isToolsModalOpen}
        onClose={() => setIsToolsModalOpen(false)}
        vehicle={vehicle}
        isOwner={isOwner}
        onEditVehicle={onEditVehicle}
        onDeleteVehicle={onDeleteVehicle}
        onOpenStarLineModal={() => setIsStarLineModalOpen(true)}
        onOpenQrModal={() => setIsQrModalOpen(true)}
        onOpenPublicShareModal={() => setIsPublicShareModalOpen(true)}
        onExportVehicleBackup={handleExportVehicleBackup}
        onDownloadExcel={() => api.downloadExcelFile(vehicle.id)}
        onDownloadPdf={() => api.downloadServiceBooklet(vehicle.id)}
      />

      {/* Mobile Fixed Bottom Navigation Bar (5 columns with central raised + button) */}
      <BottomNav
        activeSection={
          isToolsModalOpen
            ? 'settings'
            : mobileSection === 'dashboard'
            ? 'dashboard'
            : activeTab === 'analytics' || mobileSection === 'analytics'
            ? 'analytics'
            : activeTab === 'service' || activeTab === 'repairs' || activeTab === 'upgrades' || activeTab === 'fuel' || mobileSection === 'timeline'
            ? 'timeline'
            : 'dashboard'
        }
        onSelectSection={handleSelectMobileSection}
        attentionCount={reminders.filter((r) => r.status === 'overdue' || r.status === 'due_soon').length}
        onAddFuel={() => onOpenFuelModal()}
        onAddService={() => onOpenServiceModal('service')}
        onUpdateOdometer={() => setIsQuickMileageOpen(true)}
      />
    </div>
  );
};
