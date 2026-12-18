export type SpotStatus = 'want' | 'visited';

export type MapStyleId = 'standard' | 'minimal' | 'gsi_pale' | 'outdoor' | 'dark';

export interface Community {
  id: string;
  slug: string;
  parentId?: string;
  name: string;
  description?: string;
  color: string;
  mapStyle: MapStyleId;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export type SpotCategory =
  | 'gourmet'
  | 'scenic'
  | 'culture'
  | 'stay'
  | 'shopping'
  | 'activity'
  | 'other';

export type SpotImportance = 'high' | 'medium' | 'low';

export type SpotPriority = SpotImportance;

export type RevisitIntent = 'definitely' | 'maybe' | 'satisfied';

export interface VisitLog {
  id: string;
  date: string;
  rating: number;
  memo: string;
  revisitIntent: RevisitIntent;
  createdAt: string;
}

export interface SpotPhoto {
  id: string;
  source: 'local' | 'spot_upload' | 'spot_existing';
  spotPath?: string;
  localKey?: string;
  filename: string;
  caption?: string;
  createdAt: string;
}

export interface Spot {
  id: string;
  communityId?: string;
  name: string;
  status: SpotStatus;
  category: SpotCategory;
  area: string;
  address?: string;
  lat?: number;
  lng?: number;
  url?: string;
  memo: string;
  importance?: SpotImportance;
  isFrequent?: boolean;
  priority?: SpotPriority;
  tags: string[];
  visits: VisitLog[];
  photos: SpotPhoto[];
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface AndiamoData {
  version: 1;
  updatedAt: string;
  communities?: Community[];
  spots: Spot[];
}

export interface SyncStatus {
  configured: boolean;
  connected: boolean;
  source?: 'file' | 'env';
  baseUrl: string;
  tokenHint: string;
  connection: {
    label?: string;
    name?: string;
    expires?: number;
  } | null;
  limits?: {
    previewSizes?: number[];
    maxPreviewSourceBytes?: number;
  } | null;
  scopes: string[];
  canWrite: boolean;
  writeBlockedReason?: 'missing_scope' | 'folder_readonly' | null;
  staticMode?: boolean;
  error: string | null;
}

export interface SpotDirectoryEntry {
  name: string;
  path: string;
  dir: boolean;
  kind: string;
  size: number;
  mtime: number;
  thumb: boolean;
}
