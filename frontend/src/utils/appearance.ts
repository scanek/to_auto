export type ThemeSkin = 'classic' | 'carbon' | 'amber' | 'emerald' | 'workshop';
export type DesktopLayout = 'top' | 'sidebar';
export type MobileLayout = 'grid' | 'list';
export type CardStyle = 'elevated' | 'flat';
export type VehicleTabId =
  | 'service'
  | 'fuel'
  | 'reminders'
  | 'analytics'
  | 'specs'
  | 'tyres'
  | 'documents'
  | 'wiki';

export interface AppearancePrefs {
  skin: ThemeSkin;
  desktopLayout: DesktopLayout;
  mobileLayout: MobileLayout;
  cardStyle: CardStyle;
  tabOrder: VehicleTabId[];
}

export const APPEARANCE_STORAGE_KEY = 'autotracker_appearance_v1';

export const DEFAULT_TAB_ORDER: VehicleTabId[] = [
  'service',
  'fuel',
  'reminders',
  'tyres',
  'specs',
  'analytics',
  'documents',
  'wiki',
];

export const TAB_META: Record<VehicleTabId, { label: string; shortLabel: string }> = {
  service: { label: 'ТО и работы', shortLabel: 'ТО' },
  fuel: { label: 'Топливо', shortLabel: 'Топливо' },
  reminders: { label: 'Регламент', shortLabel: 'План' },
  analytics: { label: 'Аналитика', shortLabel: 'Отчет' },
  specs: { label: 'Расходники', shortLabel: 'Детали' },
  tyres: { label: 'Шины', shortLabel: 'Шины' },
  documents: { label: 'Документы', shortLabel: 'Документы' },
  wiki: { label: 'База знаний', shortLabel: 'Wiki' },
};

export interface ThemeSkinMeta {
  id: ThemeSkin;
  name: string;
  subtitle: string;
  isDark: boolean;
  previewBg: string;
  previewAccent: string;
  metaThemeColor: string;
}

export const THEME_SKINS: ThemeSkinMeta[] = [
  {
    id: 'classic',
    name: 'Classic',
    subtitle: 'Синяя (стандарт)',
    isDark: true,
    previewBg: '#090d16',
    previewAccent: '#0ea5e9',
    metaThemeColor: '#0284c7',
  },
  {
    id: 'carbon',
    name: 'Carbon Sport',
    subtitle: 'Карбон + красный',
    isDark: true,
    previewBg: '#121215',
    previewAccent: '#ef4444',
    metaThemeColor: '#dc2626',
  },
  {
    id: 'amber',
    name: 'Night Amber',
    subtitle: 'Янтарная приборка',
    isDark: true,
    previewBg: '#15110d',
    previewAccent: '#f59e0b',
    metaThemeColor: '#d97706',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    subtitle: 'AMG / Touring',
    isDark: true,
    previewBg: '#0c1815',
    previewAccent: '#10b981',
    metaThemeColor: '#059669',
  },
  {
    id: 'workshop',
    name: 'Workshop',
    subtitle: 'Светлая строгая',
    isDark: false,
    previewBg: '#ffffff',
    previewAccent: '#1d4ed8',
    metaThemeColor: '#1d4ed8',
  },
];

export function getSkinMeta(skin: ThemeSkin): ThemeSkinMeta {
  return THEME_SKINS.find((s) => s.id === skin) || THEME_SKINS[0];
}

export function isValidSkin(value: unknown): value is ThemeSkin {
  return THEME_SKINS.some((s) => s.id === value);
}

export function normalizeTabOrder(order: unknown): VehicleTabId[] {
  const validSet = new Set<VehicleTabId>(DEFAULT_TAB_ORDER);
  const result: VehicleTabId[] = [];
  if (Array.isArray(order)) {
    for (const item of order) {
      if (typeof item === 'string' && validSet.has(item as VehicleTabId) && !result.includes(item as VehicleTabId)) {
        result.push(item as VehicleTabId);
      }
    }
  }
  for (const id of DEFAULT_TAB_ORDER) {
    if (!result.includes(id)) {
      result.push(id);
    }
  }
  return result;
}

export function getDefaultAppearancePrefs(): AppearancePrefs {
  let legacyTheme: string | null = null;
  try {
    legacyTheme = localStorage.getItem('theme');
  } catch {
    legacyTheme = null;
  }
  // Preserve previous light/dark choice for existing users
  const defaultSkin: ThemeSkin = legacyTheme === 'dark' ? 'classic' : 'workshop';
  return {
    skin: defaultSkin,
    desktopLayout: 'top',
    mobileLayout: 'grid',
    cardStyle: 'elevated',
    tabOrder: [...DEFAULT_TAB_ORDER],
  };
}

export function loadAppearancePrefs(): AppearancePrefs {
  const defaults = getDefaultAppearancePrefs();
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      skin: isValidSkin(parsed.skin) ? parsed.skin : defaults.skin,
      desktopLayout: parsed.desktopLayout === 'sidebar' ? 'sidebar' : 'top',
      mobileLayout: parsed.mobileLayout === 'list' ? 'list' : 'grid',
      cardStyle: parsed.cardStyle === 'flat' ? 'flat' : 'elevated',
      tabOrder: normalizeTabOrder(parsed.tabOrder),
    };
  } catch {
    return defaults;
  }
}

export function saveAppearancePrefs(prefs: AppearancePrefs): void {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(prefs));
    const meta = getSkinMeta(prefs.skin);
    localStorage.setItem('theme', meta.isDark ? 'dark' : 'light');
  } catch {
    // Ignore storage quota errors
  }
}

export function applyAppearanceToDocument(prefs: AppearancePrefs): void {
  const root = document.documentElement;
  const meta = getSkinMeta(prefs.skin);

  root.setAttribute('data-skin', prefs.skin);
  root.setAttribute('data-card-style', prefs.cardStyle);

  if (meta.isDark) {
    root.classList.add('dark');
    root.classList.remove('light');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }

  const themeMetaTag = document.querySelector('meta[name="theme-color"]');
  if (themeMetaTag) {
    themeMetaTag.setAttribute('content', meta.metaThemeColor);
  }
}
