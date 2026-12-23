import { containsSecretFields, redactStringSecrets, sanitizeForPersistence } from '../securitySanitizer';
import { TelegramDeliveryRecord } from './telegramNotificationTypes';

const DELIVERY_STORAGE_KEY = 'sbatomic_telegram_delivery_v1';
const MAX_HISTORY_RECORDS = 150;
const MAX_PENDING_QUEUE = 100;
const MAX_DELIVERED_KEYS = 500;

export interface PersistedTelegramDeliveryState {
  pendingQueue: TelegramDeliveryRecord[];
  history: TelegramDeliveryRecord[];
  deliveredKeys: string[];
  totalRetryAttempts: number;
  lastSuccessfulDeliveryAt: number | null;
  lastFailedDeliveryAt: number | null;
  lastError: string | null;
}

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export class TelegramNotificationStore {
  private storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage = getSafeStorage(storage);
  }

  public createEmptyState(): PersistedTelegramDeliveryState {
    return {
      pendingQueue: [],
      history: [],
      deliveredKeys: [],
      totalRetryAttempts: 0,
      lastSuccessfulDeliveryAt: null,
      lastFailedDeliveryAt: null,
      lastError: null,
    };
  }

  public load(): PersistedTelegramDeliveryState {
    if (!this.storage) return this.createEmptyState();
    try {
      const raw = this.storage.getItem(DELIVERY_STORAGE_KEY);
      if (!raw) return this.createEmptyState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return this.createEmptyState();
      const clean = sanitizeForPersistence(parsed) as Partial<PersistedTelegramDeliveryState>;
      return {
        pendingQueue: Array.isArray(clean.pendingQueue) ? clean.pendingQueue.slice(0, MAX_PENDING_QUEUE) : [],
        history: Array.isArray(clean.history) ? clean.history.slice(0, MAX_HISTORY_RECORDS) : [],
        deliveredKeys: Array.isArray(clean.deliveredKeys) ? clean.deliveredKeys.slice(-MAX_DELIVERED_KEYS) : [],
        totalRetryAttempts: Number.isFinite(clean.totalRetryAttempts) ? Number(clean.totalRetryAttempts) : 0,
        lastSuccessfulDeliveryAt: clean.lastSuccessfulDeliveryAt ?? null,
        lastFailedDeliveryAt: clean.lastFailedDeliveryAt ?? null,
        lastError: clean.lastError ? redactStringSecrets(clean.lastError) : null,
      };
    } catch {
      return this.createEmptyState();
    }
  }

  public save(state: PersistedTelegramDeliveryState): void {
    if (!this.storage) return;
    try {
      const bounded: PersistedTelegramDeliveryState = {
        pendingQueue: state.pendingQueue.slice(0, MAX_PENDING_QUEUE),
        history: state.history.slice(0, MAX_HISTORY_RECORDS),
        deliveredKeys: state.deliveredKeys.slice(-MAX_DELIVERED_KEYS),
        totalRetryAttempts: state.totalRetryAttempts,
        lastSuccessfulDeliveryAt: state.lastSuccessfulDeliveryAt,
        lastFailedDeliveryAt: state.lastFailedDeliveryAt,
        lastError: state.lastError ? redactStringSecrets(state.lastError) : null,
      };
      const sanitized = sanitizeForPersistence(bounded);
      if (containsSecretFields(sanitized)) {
        return;
      }
      this.storage.setItem(DELIVERY_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Non-fatal: never interrupt trading on storage quota errors
    }
  }
}
