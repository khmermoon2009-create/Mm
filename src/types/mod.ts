export interface ZipPackageMeta {
  storedName: string;
  originalName: string;
  sizeBytes: number;
  sizeFormatted: string;
  entryCount: number;
  entriesPreview: string[];
  uploadedAt: number;
}

export type ModBadge = 'NEW' | 'TRENDING' | 'FEATURED' | 'POPULAR';

export interface ModItem {
  id: number;
  title: string;
  game: string;
  category: string;
  desc: string;
  img: string;
  images: string[];
  author: string;
  version: string;
  size: string;
  badge?: ModBadge;
  features: string[];
  youtubeUrl?: string;
  downloadUrl: string;
  zipFile?: ZipPackageMeta | null;
}

export interface CategoryItem {
  id: string;
  name: string;
  icon: string;
}

export interface CommunityLink {
  id?: string;
  name: string;
  url: string;
  icon?: string;
  color?: string;
  image?: string;
}

export interface SiteSettings {
  maintenance: boolean;
  registrationOpen: boolean;
  downloadsEnabled: boolean;
  adminPanelEnabled: boolean;
  announcement: string;
  logoText: string;
  heroTitle: string;
  heroSubtitle: string;
  loaderTitle: string;
  loaderSubtitle: string;
  loaderImage?: string;
  safePromise: string;
  safeRules: string;
  categories: CategoryItem[];
  communityLinks: CommunityLink[];
}

export interface ModStatsEntry {
  downloads: number;
  loves: number;
  ratings: number;
}

export interface ActivityLogItem {
  type: 'download' | 'love' | 'rating' | 'visit' | 'login' | 'register' | 'upload';
  time: string;
  msg: string;
}

export interface StatsData {
  visits: number;
  global_downloads: number;
  global_loves: number;
  global_ratings: number;
  total_users: number;
  mods: Record<string, ModStatsEntry>;
  logs: ActivityLogItem[];
}

export interface UserDevice {
  id: string;
  deviceId: string;
  name: string;
  country: string;
  device: string;
  version: string;
  online: boolean;
  isBlocked: boolean;
  lastSeen: number;
}

export interface HardwareInfo {
  os: string;
  version: string;
  device: string;
  browser: string;
}

export type ToastType = 'rating' | 'love' | 'download' | 'share' | 'error' | 'success';

export interface ToastMessage {
  id: number;
  type: ToastType;
  message: string;
}
