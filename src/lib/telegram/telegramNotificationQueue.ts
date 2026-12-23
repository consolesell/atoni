import { redactStringSecrets } from '../securitySanitizer';
import { telegramApiClient, TelegramSendResponse } from './telegramApiClient';
import { PersistedTelegramDeliveryState, TelegramNotificationStore } from './telegramNotificationStore';
import {
  TelegramDeliveryRecord,
  TelegramDeliveryTelemetry,
} from './telegramNotificationTypes';

export type TelegramTransport = (payload: { html: string; chatId?: string }) => Promise<TelegramSendResponse>;

const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 1500;
const MAX_BACKOFF_MS = 60_000;

export class TelegramNotificationQueue {
  private store: TelegramNotificationStore;
  private state: PersistedTelegramDeliveryState;
  private transport: TelegramTransport;
  private deliveredKeySet: Set<string>;
  private listeners: Set<(telemetry: TelegramDeliveryTelemetry) => void> = new Set();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isDispatching = false;

  constructor(deps?: {
    store?: TelegramNotificationStore;
    transport?: TelegramTransport;
  }) {
    this.store = deps?.store ?? new TelegramNotificationStore();
    this.transport = deps?.transport ?? ((payload) => telegramApiClient.sendMessage(payload));
    this.state = this.store.load();
    this.deliveredKeySet = new Set(this.state.deliveredKeys);
  }

  public isKeyDeliveredOrQueued(idempotencyKey: string): boolean {
    if (this.deliveredKeySet.has(idempotencyKey)) return true;
    return this.state.pendingQueue.some(
      (item) => item.idempotencyKey === idempotencyKey && item.status !== 'DEAD_LETTER'
    );
  }

  public markKeysSeen(keys: string[]): void {
    let changed = false;
    for (const k of keys) {
      if (k && !this.deliveredKeySet.has(k)) {
        this.deliveredKeySet.add(k);
        this.state.deliveredKeys.push(k);
        changed = true;
      }
    }
    if (changed) {
      if (this.state.deliveredKeys.length > 500) {
        const overflow = this.state.deliveredKeys.length - 500;
        const removed = this.state.deliveredKeys.splice(0, overflow);
        for (const oldKey of removed) {
          this.deliveredKeySet.delete(oldKey);
        }
      }
      this.store.save(this.state);
    }
  }

  public enqueue(record: Omit<TelegramDeliveryRecord, 'id' | 'status' | 'attempts' | 'maxAttempts' | 'createdAt' | 'updatedAt' | 'nextAttemptAt' | 'deliveredAt' | 'lastError'>): TelegramDeliveryRecord {
    const now = Date.now();
    const item: TelegramDeliveryRecord = {
      ...record,
      id: `tg_${now}_${Math.random().toString(36).slice(2, 8)}`,
      status: 'PENDING',
      attempts: 0,
      maxAttempts: MAX_ATTEMPTS,
      createdAt: now,
      updatedAt: now,
      nextAttemptAt: now,
      deliveredAt: null,
      lastError: null,
    };

    this.state.pendingQueue.push(item);
    if (this.state.pendingQueue.length > 100) {
      this.state.pendingQueue = this.state.pendingQueue.slice(-100);
    }
    this.upsertHistory(item);
    this.store.save(this.state);
    this.notify();
    this.scheduleFlush(0);
    return item;
  }

  public scheduleFlush(delayMs = 0): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush().catch(() => {});
    }, Math.max(0, delayMs));
  }

  public async flush(now = Date.now()): Promise<{ delivered: number; failed: number }> {
    if (this.isDispatching || this.state.pendingQueue.length === 0) {
      return { delivered: 0, failed: 0 };
    }

    this.isDispatching = true;
    this.notify();

    let delivered = 0;
    let failed = 0;
    let earliestNextAttempt: number | null = null;
    const remaining: TelegramDeliveryRecord[] = [];

    try {
      for (const item of this.state.pendingQueue) {
        if (item.nextAttemptAt > now) {
          remaining.push(item);
          earliestNextAttempt =
            earliestNextAttempt === null ? item.nextAttemptAt : Math.min(earliestNextAttempt, item.nextAttemptAt);
          continue;
        }

        const attemptNum = item.attempts + 1;
        let res: TelegramSendResponse;
        try {
          res = await this.transport({ html: item.htmlPayload });
        } catch (err: any) {
          res = {
            ok: false,
            statusCode: 503,
            messageIds: [],
            chunkCount: 0,
            error: err?.message || 'Telegram transport error',
            transient: true,
            timestamp: Date.now(),
          };
        }

        const finishedAt = Date.now();

        if (res.ok) {
          delivered += 1;
          const successItem: TelegramDeliveryRecord = {
            ...item,
            status: 'DELIVERED',
            attempts: attemptNum,
            updatedAt: finishedAt,
            deliveredAt: finishedAt,
            lastError: null,
            telegramMessageIds: res.messageIds,
          };
          this.markKeysSeen([item.idempotencyKey]);
          this.state.lastSuccessfulDeliveryAt = finishedAt;
          this.state.lastError = null;
          this.upsertHistory(successItem);
          continue;
        }

        failed += 1;
        this.state.totalRetryAttempts += 1;
        const safeErr = redactStringSecrets(res.error || `HTTP ${res.statusCode}`);
        this.state.lastFailedDeliveryAt = finishedAt;
        this.state.lastError = safeErr;

        // Do NOT keep retrying forever on invalid/revoked credentials or disabled state
        if (res.permanentCredentialError || attemptNum >= item.maxAttempts) {
          const deadItem: TelegramDeliveryRecord = {
            ...item,
            status: res.permanentCredentialError ? 'FAILED' : 'DEAD_LETTER',
            attempts: attemptNum,
            updatedAt: finishedAt,
            lastError: safeErr,
            permanentFailure: Boolean(res.permanentCredentialError),
          };
          this.upsertHistory(deadItem);
          continue;
        }

        const backoff =
          typeof res.retryAfterMs === 'number' && res.retryAfterMs > 0
            ? res.retryAfterMs
            : Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attemptNum - 1));
        const nextAt = finishedAt + backoff;
        earliestNextAttempt = earliestNextAttempt === null ? nextAt : Math.min(earliestNextAttempt, nextAt);

        const retryingItem: TelegramDeliveryRecord = {
          ...item,
          status: 'RETRYING',
          attempts: attemptNum,
          updatedAt: finishedAt,
          nextAttemptAt: nextAt,
          lastError: safeErr,
        };
        remaining.push(retryingItem);
        this.upsertHistory(retryingItem);
      }

      this.state.pendingQueue = remaining;
      this.store.save(this.state);
      return { delivered, failed };
    } finally {
      this.isDispatching = false;
      this.notify();
      if (earliestNextAttempt !== null && this.state.pendingQueue.length > 0) {
        const waitMs = Math.max(250, earliestNextAttempt - Date.now());
        this.scheduleFlush(waitMs);
      }
    }
  }

  public retryRecord(id: string): boolean {
    const existingPending = this.state.pendingQueue.find((p) => p.id === id);
    if (existingPending) {
      existingPending.nextAttemptAt = Date.now();
      existingPending.status = 'PENDING';
      this.upsertHistory(existingPending);
      this.store.save(this.state);
      this.notify();
      this.scheduleFlush(0);
      return true;
    }

    const hist = this.state.history.find((h) => h.id === id);
    if (!hist || hist.status === 'DELIVERED') return false;

    const requeued: TelegramDeliveryRecord = {
      ...hist,
      status: 'PENDING',
      attempts: 0,
      nextAttemptAt: Date.now(),
      updatedAt: Date.now(),
      permanentFailure: false,
      lastError: null,
    };
    this.state.pendingQueue.push(requeued);
    this.upsertHistory(requeued);
    this.store.save(this.state);
    this.notify();
    this.scheduleFlush(0);
    return true;
  }

  public retryAllFailed(): number {
    const failedItems = this.state.history.filter(
      (h) => (h.status === 'FAILED' || h.status === 'DEAD_LETTER') &&
        !this.state.pendingQueue.some((p) => p.id === h.id)
    );
    let count = 0;
    const now = Date.now();
    for (const h of failedItems) {
      const requeued: TelegramDeliveryRecord = {
        ...h,
        status: 'PENDING',
        attempts: 0,
        nextAttemptAt: now,
        updatedAt: now,
        permanentFailure: false,
        lastError: null,
      };
      this.state.pendingQueue.push(requeued);
      this.upsertHistory(requeued);
      count += 1;
    }
    if (count > 0) {
      this.store.save(this.state);
      this.notify();
      this.scheduleFlush(0);
    }
    return count;
  }

  public clearHistory(): void {
    this.state.history = [...this.state.pendingQueue];
    this.store.save(this.state);
    this.notify();
  }

  public resetAll(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.state = this.store.createEmptyState();
    this.deliveredKeySet.clear();
    this.store.save(this.state);
    this.notify();
  }

  private upsertHistory(record: TelegramDeliveryRecord): void {
    const idx = this.state.history.findIndex((h) => h.id === record.id);
    if (idx !== -1) {
      this.state.history[idx] = { ...record };
    } else {
      this.state.history.unshift({ ...record });
      if (this.state.history.length > 150) {
        this.state.history = this.state.history.slice(0, 150);
      }
    }
  }

  public getTelemetry(): TelegramDeliveryTelemetry {
    const pendingCount = this.state.pendingQueue.filter((q) => q.status === 'PENDING').length;
    const retryingCount = this.state.pendingQueue.filter((q) => q.status === 'RETRYING').length;
    const deliveredCount = this.state.history.filter((h) => h.status === 'DELIVERED').length;
    const failedCount = this.state.history.filter((h) => h.status === 'FAILED').length;
    const deadLetterCount = this.state.history.filter((h) => h.status === 'DEAD_LETTER').length;

    return {
      pendingCount,
      retryingCount,
      deliveredCount,
      failedCount,
      deadLetterCount,
      totalRetryAttempts: this.state.totalRetryAttempts,
      lastSuccessfulDeliveryAt: this.state.lastSuccessfulDeliveryAt,
      lastFailedDeliveryAt: this.state.lastFailedDeliveryAt,
      lastError: this.state.lastError,
      isDispatching: this.isDispatching,
      history: this.state.history.map((h) => ({ ...h })),
    };
  }

  public subscribe(listener: (telemetry: TelegramDeliveryTelemetry) => void): () => void {
    this.listeners.add(listener);
    listener(this.getTelemetry());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getTelemetry();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
