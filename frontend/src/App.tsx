import { useState, useEffect, useCallback, useRef } from 'react';
import { Vehicle, ServiceRecord, FuelLog, MaintenancePlan, DocumentNote, TyreSet, User, SystemAnnouncement } from './types';
import { api, removeAuthToken } from './services/api';
import { localDB } from './services/localDatabase';
import { offlineStorage } from './services/offlineStorage';
import { notificationService } from './services/notificationService';
import { Navbar } from './components/Navbar';
import { Garage } from './pages/Garage';
import { VehicleDetails } from './pages/VehicleDetails';
import { VehicleModal } from './components/VehicleModal';
import { ServiceModal } from './components/ServiceModal';
import { FuelModal } from './components/FuelModal';
import { ReminderModal } from './components/ReminderModal';
import { DocumentModal } from './components/DocumentModal';
import { TyreModal } from './components/TyreModal';
import { ImportBackupModal } from './components/ImportBackupModal';
import { InstallAppModal } from './components/InstallAppModal';
import { AuthModal } from './components/AuthModal';
import { NotificationSettingsModal } from './components/NotificationSettingsModal';
import { SettingsModal } from './components/SettingsModal';
import { AppearancePrefs, applyAppearanceToDocument, getSkinMeta, loadAppearancePrefs, saveAppearancePrefs } from './utils/appearance';
import { QuickActionFab } from './components/QuickActionFab';
import { QuickOdometerModal } from './components/QuickOdometerModal';
import { PublicServiceBooklet } from './pages/PublicServiceBooklet';
import { Github, ZapOff, RefreshCw, CheckCircle2, AlertTriangle, ShieldAlert, Info, X } from 'lucide-react';
import packageJson from '../package.json';

export function App() {
  // Public service booklet route (Avito / Auto.ru sharing)
  const isBookletRoute = typeof window !== 'undefined' && (
    window.location.pathname.includes('/booklet/') ||
    window.location.hash.includes('/booklet/') ||
    new URLSearchParams(window.location.search).has('booklet') ||
    Boolean(new URLSearchParams(window.location.search).get('p')?.includes('/booklet/'))
  );
  if (isBookletRoute) {
    return <PublicServiceBooklet />;
  }

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [loading, setLoading] = useState(true);
  const isInitialVehicleRoutedRef = useRef<boolean>(false);

  // Authentication state (Multi-User)
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsModalTab, setSettingsModalTab] = useState<'tools' | 'profile' | 'admin'>('tools');

  const handleOpenSettingsModal = (tab: 'tools' | 'profile' | 'admin' = 'tools') => {
    setSettingsModalTab(tab);
    setIsSettingsModalOpen(true);
  };

  // Offline & Synchronization state
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [syncToast, setSyncToast] = useState<{ message: string; type: 'success' | 'info' | 'warning' } | null>(null);

  // System Announcement Banner state
  const [announcement, setAnnouncement] = useState<SystemAnnouncement | null>(null);
  const [isAnnouncementDismissed, setIsAnnouncementDismissed] = useState<boolean>(false);

  const loadAnnouncement = useCallback(async () => {
    try {
      const data = await api.getSystemAnnouncement();
      setAnnouncement(data);
      if (data && data.is_active && data.text) {
        const lastDismissed = sessionStorage.getItem('dismissed_announcement_time');
        if (lastDismissed && lastDismissed === (data.updated_at || 'dismissed')) {
          setIsAnnouncementDismissed(true);
        } else {
          setIsAnnouncementDismissed(false);
        }
      }
    } catch (err) {
      console.error('Failed to load system announcement', err);
    }
  }, []);

  const loadVehicles = async (isInitialLanding: boolean = false) => {
    try {
      setVehiclesError(null);
      const data = await api.getVehicles();
      setVehicles(data);

      // Senior UX: Filter by vehicles owned by current user (or all vehicles in standalone mode)
      const myVehicles = data.filter((v) => v.is_owner !== false);

      // If user has exactly 1 vehicle of their own on initial landing/login, immediately open that vehicle!
      if ((isInitialLanding || !isInitialVehicleRoutedRef.current) && myVehicles.length === 1 && !selectedVehicle) {
        isInitialVehicleRoutedRef.current = true;
        setSelectedVehicle(myVehicles[0]);
      } else if (myVehicles.length > 1) {
        isInitialVehicleRoutedRef.current = true;
      }

      if (selectedVehicle) {
        const updated = data.find((v) => v.id === selectedVehicle.id);
        if (updated) {
          setSelectedVehicle({ ...updated, updated_at: new Date().toISOString() });
        }
      }
    } catch (err: any) {
      console.error('Failed to load vehicles', err);
      setVehiclesError(err?.message || 'Не удалось связаться с сервером для загрузки автомобилей');
    } finally {
      setLoading(false);
    }
  };

  const checkAuthStatus = useCallback(async () => {
    // In standalone mobile mode, the user is always the owner of their device
    if (localDB.isStandalone()) {
      try {
        const user = await api.getMe();
        setCurrentUser(user);
        setIsAuthenticated(true);
        await Promise.all([loadVehicles(true), loadAnnouncement()]);
      } catch (err) {
        console.error('Failed to init local user', err);
      } finally {
        setLoading(false);
      }
      return;
    }

    const token = localStorage.getItem('autotracker_admin_token');
    if (token) {
      try {
        const user = await api.getMe();
        setCurrentUser(user);
        setIsAuthenticated(true);
        await Promise.all([loadVehicles(true), loadAnnouncement()]);
        return;
      } catch (err) {
        console.warn('Invalid or expired token', err);
        removeAuthToken();
        await offlineStorage.clearAllCache().catch(() => {});
        await localDB.clearDatabase().catch(() => {});
      }
    }

    setCurrentUser(null);
    setIsAuthenticated(false);
    await Promise.all([loadVehicles(true), loadAnnouncement()]);
    setLoading(false);
  }, [loadAnnouncement]);

  useEffect(() => {
    checkAuthStatus();
    // Record privacy-preserving visit
    api.recordHit(window.location.pathname || '/');
  }, [checkAuthStatus]);

  // Listen to custom announcement update event from Admin modal
  useEffect(() => {
    const handleUpdate = () => {
      loadAnnouncement();
    };
    window.addEventListener('system_announcement_updated', handleUpdate);
    return () => window.removeEventListener('system_announcement_updated', handleUpdate);
  }, [loadAnnouncement]);

  // Subscribe to Offline Storage Engine events
  useEffect(() => {
    const unsubscribe = offlineStorage.subscribe((online, count) => {
      setIsOnline(online);
      setPendingSyncCount(count);
    });
    return unsubscribe;
  }, []);

  // Full appearance state (5 skins + desktop/mobile layout + card style + tab order)
  const [appearance, setAppearance] = useState<AppearancePrefs>(() => loadAppearancePrefs());
  const theme: 'dark' | 'light' = getSkinMeta(appearance.skin).isDark ? 'dark' : 'light';

  useEffect(() => {
    saveAppearancePrefs(appearance);
    applyAppearanceToDocument(appearance);
  }, [appearance]);

  const handleUpdateAppearance = (patch: Partial<AppearancePrefs>) => {
    setAppearance((prev) => ({ ...prev, ...patch }));
  };

  const handleToggleTheme = () => {
    setAppearance((prev) => ({
      ...prev,
      skin: getSkinMeta(prev.skin).isDark ? 'workshop' : 'classic',
    }));
  };

  // PWA Install Prompt State
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIosDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIosDevice);

    const handleBeforeInstall = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  // Update page title dynamically
  useEffect(() => {
    if (selectedVehicle) {
      document.title = `Бортовой Журнал Автомобиля ${selectedVehicle.make} ${selectedVehicle.model}`;
    } else {
      document.title = 'Бортовой Журнал Автомобиля';
    }
  }, [selectedVehicle]);

  const handleOpenInstall = () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choiceResult: any) => {
        if (choiceResult.outcome === 'accepted') {
          setDeferredPrompt(null);
        }
      });
    } else {
      setIsInstallModalOpen(true);
    }
  };

  const handleNativeInstall = () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choiceResult: any) => {
        if (choiceResult.outcome === 'accepted') {
          setDeferredPrompt(null);
        }
      });
    }
  };

  // Modals state
  const [isVehicleModalOpen, setIsVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);

  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [serviceModalType, setServiceModalType] = useState<'service' | 'repair' | 'upgrade'>('service');
  const [editingServiceRecord, setEditingServiceRecord] = useState<ServiceRecord | null>(null);

  const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
  const [editingFuelLog, setEditingFuelLog] = useState<FuelLog | null>(null);

  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<MaintenancePlan | null>(null);

  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentNote | null>(null);

  const [isTyreModalOpen, setIsTyreModalOpen] = useState(false);
  const [editingTyre, setEditingTyre] = useState<TyreSet | null>(null);

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isOdometerModalOpen, setIsOdometerModalOpen] = useState(false);

  // PWA Shortcut Actions Listener (/?action=fuel, /?action=odometer, /?action=service)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (!action) return;

    if (!loading && vehicles.length > 0) {
      if (action === 'fuel') {
        handleOpenFuelModal();
      } else if (action === 'odometer') {
        handleOpenOdometerModal();
      } else if (action === 'service') {
        handleOpenServiceModal('service');
      }

      // Clear query params without page reload
      const newUrl = window.location.pathname;
      window.history.replaceState({}, document.title, newUrl);
    }
  }, [loading, vehicles]);

    // Manual & Automatic Sync Handler
  const handleSyncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) {
      setSyncToast({
        message: '⚠️ Нет подключения к интернету для синхронизации',
        type: 'warning',
      });
      return;
    }

    try {
      const { processed, failed } = await api.syncOfflineQueue();
      if (processed > 0) {
        setSyncToast({
          message: `Синхронизировано ${processed} ${processed === 1 ? 'действие' : 'действий'} с сервером!`,
          type: 'success',
        });
        await loadVehicles();
      } else if (failed > 0) {
        setSyncToast({
          message: `⚠️ Не удалось отправить ${failed} действий. Повторим при следующем подключении`,
          type: 'warning',
        });
      }
    } catch {
      setSyncToast({
        message: '⚠️ Ошибка синхронизации с сервером',
        type: 'warning',
      });
    } finally {
      setTimeout(() => setSyncToast(null), 4000);
    }
  }, [selectedVehicle]);

  // Online / Offline Window Events
  useEffect(() => {
    const handleOnlineEvent = () => {
      offlineStorage.setOnline(true);
      handleSyncOfflineQueue();
    };

    const handleOfflineEvent = () => {
      offlineStorage.setOnline(false);
    };

    window.addEventListener('online', handleOnlineEvent);
    window.addEventListener('offline', handleOfflineEvent);

    return () => {
      window.removeEventListener('online', handleOnlineEvent);
      window.removeEventListener('offline', handleOfflineEvent);
    };
  }, [handleSyncOfflineQueue]);

  // Auth Handlers
  const handleAuthSuccess = (user: User) => {
    setCurrentUser(user);
    setIsAuthenticated(true);
    isInitialVehicleRoutedRef.current = false;
    loadVehicles(true);
  };

  const handleLogout = async () => {
    if (localDB.isStandalone()) {
      return; // No-op in standalone mode
    }
    removeAuthToken();
    setCurrentUser(null);
    setIsAuthenticated(false);
    setVehicles([]);
    setVehiclesError(null);
    setSelectedVehicle(null);
    isInitialVehicleRoutedRef.current = false;
    await offlineStorage.clearAllCache().catch(() => {});
    await localDB.clearDatabase().catch(() => {});
    setIsAuthModalOpen(true);
  };

  // Handlers for Vehicle Modal
  const handleOpenAddVehicle = () => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    setEditingVehicle(null);
    setIsVehicleModalOpen(true);
  };

  const handleOpenEditVehicle = (v: Vehicle) => {
    setEditingVehicle(v);
    setIsVehicleModalOpen(true);
  };

  const handleSaveVehicle = async (data: Partial<Vehicle>) => {
    if (editingVehicle) {
      const updated = await api.updateVehicle(editingVehicle.id, data);
      await loadVehicles();
      if (selectedVehicle?.id === editingVehicle.id) {
        setSelectedVehicle({ ...updated, updated_at: new Date().toISOString() });
      }
    } else {
      const created = await api.createVehicle(data);
      await loadVehicles();
      setSelectedVehicle(created);
    }
  };

  const handleDeleteVehicle = async (id: number) => {
    if (confirm('Вы уверены, что хотите удалить этот автомобиль и всю его историю?')) {
      await api.deleteVehicle(id);
      if (selectedVehicle?.id === id) {
        setSelectedVehicle(null);
      }
      await loadVehicles();
    }
  };

  // Handlers for Service Modal
  const handleOpenServiceModal = (type: 'service' | 'repair' | 'upgrade' = 'service', record?: ServiceRecord) => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!selectedVehicle && vehicles.length > 0) {
      setSelectedVehicle(vehicles[0]);
    }
    setServiceModalType(type);
    setEditingServiceRecord(record || null);
    setIsServiceModalOpen(true);
  };

  const handleSaveServiceRecord = async (data: Partial<ServiceRecord>) => {
    if (!selectedVehicle) return;
    if (editingServiceRecord && editingServiceRecord.id) {
      await api.updateServiceRecord(editingServiceRecord.id, data);
    } else {
      await api.createServiceRecord(selectedVehicle.id, data);
    }
    await loadVehicles();
  };

  // Handlers for Fuel Modal
  const handleOpenFuelModal = (log?: FuelLog) => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!selectedVehicle && vehicles.length > 0) {
      setSelectedVehicle(vehicles[0]);
    }
    setEditingFuelLog(log || null);
    setIsFuelModalOpen(true);
  };

  const handleSaveFuelLog = async (data: Partial<FuelLog>) => {
    if (!selectedVehicle) return;
    if (editingFuelLog && editingFuelLog.id) {
      await api.updateFuelLog(editingFuelLog.id, data);
    } else {
      await api.createFuelLog(selectedVehicle.id, data);
    }
    await loadVehicles();
  };

  // Handlers for Reminder Modal
  const handleOpenReminderModal = (plan?: MaintenancePlan) => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    setEditingReminder(plan || null);
    setIsReminderModalOpen(true);
  };

  const handleSaveReminder = async (data: Partial<MaintenancePlan>) => {
    if (!selectedVehicle) return;
    if (editingReminder) {
      await api.updateReminder(editingReminder.id, data);
    } else {
      await api.createReminder(selectedVehicle.id, data);
    }
    await loadVehicles();
  };

  const handleOpenOdometerModal = () => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!selectedVehicle && vehicles.length > 0) {
      setSelectedVehicle(vehicles[0]);
    }
    setIsOdometerModalOpen(true);
  };

    // Handlers for Tyre Modal
  const handleOpenTyreModal = (tyre?: TyreSet) => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    setEditingTyre(tyre || null);
    setIsTyreModalOpen(true);
  };

  const handleSaveTyre = async (data: Partial<TyreSet>) => {
    if (!selectedVehicle) return;
    if (editingTyre) {
      await api.updateTyreSet(editingTyre.id, data);
    } else {
      await api.createTyreSet(selectedVehicle.id, data);
    }
    await loadVehicles();
  };

  // Handlers for Document Modal
  const handleOpenDocModal = (doc?: DocumentNote) => {
    if (!currentUser && !localDB.isStandalone()) {
      setIsAuthModalOpen(true);
      return;
    }
    setEditingDoc(doc || null);
    setIsDocModalOpen(true);
  };

  const handleSaveDocument = async (data: Partial<DocumentNote>): Promise<DocumentNote | void> => {
    if (!selectedVehicle) return;
    const saved = editingDoc
      ? await api.updateDocument(editingDoc.id, data)
      : await api.createDocument(selectedVehicle.id, data);
    await loadVehicles();
    return saved;
  };

  const handleImportSuccess = async (newVehicleId: number) => {
    await loadVehicles();
    const data = await api.getVehicles();
    const found = data.find((v) => v.id === newVehicleId);
    if (found) {
      setSelectedVehicle(found);
    }
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 transition-colors flex flex-col selection:bg-brand-500 selection:text-white">
      <Navbar
        vehicles={vehicles}
        selectedVehicle={selectedVehicle}
        currentUser={currentUser}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        onSelectVehicle={setSelectedVehicle}
        onOpenSettingsModal={handleOpenSettingsModal}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onAddVehicle={handleOpenAddVehicle}
        onLogout={handleLogout}
        onSyncNow={handleSyncOfflineQueue}
      />

      {/* Offline Alert Banner */}
      {!isOnline && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 text-amber-800 dark:text-amber-300 px-4 py-2 text-xs font-semibold flex items-center justify-between animate-fade-in">
          <div className="flex items-center space-x-2">
            <ZapOff className="w-4 h-4 text-amber-500 flex-shrink-0" />
            <span>
              <strong>Автономный режим (Офлайн)</strong> — все изменения сохраняются на телефоне и будут автоматически отправлены на сервер при подключении.
            </span>
          </div>
          {pendingSyncCount > 0 && (
            <span className="bg-amber-500/20 px-2 py-0.5 rounded text-[11px] font-bold">
              В очереди: {pendingSyncCount}
            </span>
          )}
        </div>
      )}

      {/* Sync Notification Toast */}
      {syncToast && (
        <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-50 bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-700 shadow-2xl rounded-2xl p-3.5 flex items-center space-x-2.5 text-xs font-bold animate-slide-up">
          {syncToast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
          ) : (
            <RefreshCw className="w-4 h-4 text-blue-500 flex-shrink-0" />
          )}
          <span className="text-slate-800 dark:text-slate-200">{syncToast.message}</span>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 flex-1 w-full">
        {/* System Announcement Banner (e.g. Server Maintenance, Updates) */}
        {announcement && announcement.is_active && announcement.text && !isAnnouncementDismissed && (
          <div
            className={`mb-4 sm:mb-5 p-3.5 sm:p-4 rounded-2xl border flex items-start justify-between gap-3 shadow-sm animate-fadeIn ${
              announcement.type === 'danger'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-950 dark:text-rose-200'
                : announcement.type === 'warning'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-950 dark:text-amber-200'
                : announcement.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-950 dark:text-emerald-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-950 dark:text-sky-200'
            }`}
          >
            <div className="flex items-start space-x-3 min-w-0">
              <div
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
                  announcement.type === 'danger'
                    ? 'bg-rose-500 text-white'
                    : announcement.type === 'warning'
                    ? 'bg-amber-500 text-white'
                    : announcement.type === 'success'
                    ? 'bg-emerald-500 text-white'
                    : 'bg-sky-500 text-white'
                }`}
              >
                {announcement.type === 'danger' ? (
                  <ShieldAlert className="w-4 h-4" />
                ) : announcement.type === 'warning' ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : announcement.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Info className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                {announcement.title && (
                  <div className="font-extrabold text-xs sm:text-sm tracking-tight mb-0.5">
                    {announcement.title}
                  </div>
                )}
                <div className="text-xs font-medium leading-relaxed whitespace-pre-line text-slate-800 dark:text-slate-200">
                  {announcement.text}
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                setIsAnnouncementDismissed(true);
                sessionStorage.setItem('dismissed_announcement_time', announcement.updated_at || 'dismissed');
              }}
              aria-label="Закрыть объявление"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition flex-shrink-0"
              title="Скрыть объявление на время сессии"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-4 animate-pulse max-w-5xl mx-auto py-2">
            {/* Skeleton Header Card */}
            <div className="bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750/80 rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-200 dark:bg-dark-750" />
                  <div className="space-y-2">
                    <div className="w-36 sm:w-48 h-5 bg-slate-200 dark:bg-dark-750 rounded-lg" />
                    <div className="w-24 h-3 bg-slate-100 dark:bg-dark-800 rounded" />
                  </div>
                </div>
                <div className="flex space-x-2">
                  <div className="w-20 h-9 bg-slate-200 dark:bg-dark-750 rounded-xl" />
                  <div className="w-20 h-9 bg-slate-200 dark:bg-dark-750 rounded-xl" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div className="h-16 bg-slate-100 dark:bg-dark-800 rounded-2xl" />
                <div className="h-16 bg-slate-100 dark:bg-dark-800 rounded-2xl" />
                <div className="h-16 bg-slate-100 dark:bg-dark-800 rounded-2xl" />
                <div className="h-16 bg-slate-100 dark:bg-dark-800 rounded-2xl" />
              </div>
            </div>

            {/* Skeleton List Items */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
              <div className="h-28 bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750/80 rounded-2xl p-4 space-y-2" />
              <div className="h-28 bg-white dark:bg-dark-850 border border-slate-200 dark:border-dark-750/80 rounded-2xl p-4 space-y-2" />
            </div>
          </div>
        ) : selectedVehicle ? (
          <VehicleDetails
            vehicle={selectedVehicle}
            onBack={() => setSelectedVehicle(null)}
            onEditVehicle={() => handleOpenEditVehicle(selectedVehicle)}
            onDeleteVehicle={() => handleDeleteVehicle(selectedVehicle.id)}
            onOpenServiceModal={handleOpenServiceModal}
            onOpenFuelModal={handleOpenFuelModal}
            onOpenReminderModal={handleOpenReminderModal}
            onOpenDocModal={handleOpenDocModal}
            onOpenTyreModal={handleOpenTyreModal}
            onRefreshVehicle={loadVehicles}
            isAuthenticated={isAuthenticated}
            appearance={appearance}
          />
        ) : (
          <Garage
            vehicles={vehicles}
            onSelectVehicle={setSelectedVehicle}
            onAddVehicle={handleOpenAddVehicle}
            onEditVehicle={handleOpenEditVehicle}
            onDeleteVehicle={handleDeleteVehicle}
            onOpenImportModal={() => setIsImportModalOpen(true)}
            error={vehiclesError}
            onRetry={() => loadVehicles()}
            onOpenServiceModal={(type) => {
              if (vehicles.length > 0) {
                setSelectedVehicle(vehicles[0]);
                handleOpenServiceModal(type);
              }
            }}
            onOpenFuelModal={() => {
              if (vehicles.length > 0) {
                setSelectedVehicle(vehicles[0]);
                handleOpenFuelModal();
              }
            }}
            onOpenReminderModal={() => {
              if (vehicles.length > 0) {
                setSelectedVehicle(vehicles[0]);
                handleOpenReminderModal();
              }
            }}
            isAuthenticated={isAuthenticated}
          />
        )}
      </main>

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        currentUser={currentUser}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        appearance={appearance}
        onUpdateAppearance={handleUpdateAppearance}
        isNotificationsEnabled={notificationService.areNotificationsEnabled()}
        onOpenNotificationModal={() => setIsNotificationModalOpen(true)}
        onOpenImportModal={() => setIsImportModalOpen(true)}
        onOpenInstallModal={handleOpenInstall}
        onAddVehicle={handleOpenAddVehicle}
        vehicles={vehicles}
        selectedVehicle={selectedVehicle}
        onLogout={handleLogout}
        onRefreshVehicles={loadVehicles}
        onSelectVehicle={setSelectedVehicle}
        initialTab={settingsModalTab}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      <NotificationSettingsModal
        isOpen={isNotificationModalOpen}
        onClose={() => setIsNotificationModalOpen(false)}
        currentUser={currentUser}
      />

      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        isIOS={isIOS}
        hasNativePrompt={!!deferredPrompt}
        onNativeInstall={handleNativeInstall}
      />

      <VehicleModal
        isOpen={isVehicleModalOpen}
        onClose={() => setIsVehicleModalOpen(false)}
        onSave={handleSaveVehicle}
        vehicle={editingVehicle}
      />

      <ImportBackupModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={handleImportSuccess}
        vehicles={vehicles}
        selectedVehicle={selectedVehicle}
        currentUser={currentUser}
      />

      {selectedVehicle && (
        <>
          <ServiceModal
            isOpen={isServiceModalOpen}
            onClose={() => setIsServiceModalOpen(false)}
            onSave={handleSaveServiceRecord}
            record={editingServiceRecord}
            vehicle={selectedVehicle}
            defaultType={serviceModalType}
          />

          <FuelModal
            isOpen={isFuelModalOpen}
            onClose={() => setIsFuelModalOpen(false)}
            onSave={handleSaveFuelLog}
            log={editingFuelLog}
            vehicle={selectedVehicle}
          />

          <ReminderModal
            isOpen={isReminderModalOpen}
            onClose={() => setIsReminderModalOpen(false)}
            onSave={handleSaveReminder}
            plan={editingReminder}
            vehicle={selectedVehicle}
          />

          <TyreModal
            isOpen={isTyreModalOpen}
            onClose={() => setIsTyreModalOpen(false)}
            onSave={handleSaveTyre}
            tyre={editingTyre}
            vehicle={selectedVehicle}
          />

          <DocumentModal
            isOpen={isDocModalOpen}
            onClose={() => setIsDocModalOpen(false)}
            onSave={handleSaveDocument}
            onAttachmentsChanged={loadVehicles}
            doc={editingDoc}
            vehicle={selectedVehicle}
          />
        </>
      )}

      {/* Floating Action Button for 1-tap quick actions */}
      {vehicles.length > 0 && (
        <QuickActionFab
          vehicle={selectedVehicle || vehicles[0]}
          onAddFuel={() => handleOpenFuelModal()}
          onUpdateOdometer={handleOpenOdometerModal}
          onAddService={() => handleOpenServiceModal('service')}
          onAddExpense={() => handleOpenServiceModal('repair')}
        />
      )}

      {/* Quick Odometer Update Dialog */}
      <QuickOdometerModal
        isOpen={isOdometerModalOpen}
        onClose={() => setIsOdometerModalOpen(false)}
        vehicle={selectedVehicle || (vehicles.length > 0 ? vehicles[0] : null)}
        onSuccess={async (newOdometer) => {
          await loadVehicles();
        }}
      />

            {/* Single Unified Footer */}
      <footer className="w-full border-t border-slate-200 dark:border-dark-800 bg-white/60 dark:bg-dark-900/60 backdrop-blur-sm pt-4 pb-24 sm:pb-4 px-3 sm:px-6 mt-auto text-center transition-colors">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 font-medium">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <span>Бортовой Журнал</span>
            <span>•</span>
            <span className="text-slate-700 dark:text-slate-300 font-medium">
              Разработчик: <strong className="font-bold">Александр Щеголев</strong>
            </span>
            <span>•</span>
            <a
              href="https://github.com/scanek/to_auto"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center space-x-1.5 text-slate-700 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400 font-bold bg-slate-100 hover:bg-slate-200 dark:bg-dark-800 dark:hover:bg-dark-750 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-dark-700 transition-all shadow-sm active:scale-95"
            >
              <Github className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
          </div>
          <div className="flex items-center space-x-2 font-mono text-[11px]">
            <span className="px-2.5 py-1 rounded-full bg-brand-500/10 text-brand-600 dark:text-brand-400 font-bold border border-brand-500/25 shadow-sm">
              Версия программы: v{packageJson.version}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
