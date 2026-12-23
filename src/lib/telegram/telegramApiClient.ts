import {
  TelegramPublicServerConfig,
} from './telegramNotificationTypes';

export interface TelegramConfigSavePayload {
  enabled?: boolean;
  botToken?: string;
  chatId?: string;
  destinationLabel?: string;
}

export interface TelegramSendResponse {
  ok: boolean;
  statusCode: number;
  messageIds: number[];
  chunkCount: number;
  error?: string;
  errorCode?: number;
  retryAfterMs?: number;
  transient?: boolean;
  permanentCredentialError?: boolean;
  timestamp: number;
  config?: TelegramPublicServerConfig;
}

export const telegramApiClient = {
  async getConfig(): Promise<{ success: boolean; config?: TelegramPublicServerConfig; error?: string }> {
    try {
      const res = await fetch('/api/telegram/config', { method: 'GET' });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to load Telegram configuration.' };
    }
  },

  async saveConfig(payload: TelegramConfigSavePayload): Promise<{
    success: boolean;
    config?: TelegramPublicServerConfig;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to save Telegram configuration.' };
    }
  },

  async disconnect(): Promise<{
    success: boolean;
    config?: TelegramPublicServerConfig;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/telegram/config', { method: 'DELETE' });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to disconnect Telegram integration.' };
    }
  },

  async testConnection(botToken?: string): Promise<{
    success: boolean;
    botUsername?: string | null;
    botFirstName?: string | null;
    error?: string;
    config?: TelegramPublicServerConfig;
  }> {
    try {
      const res = await fetch('/api/telegram/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(botToken ? { botToken } : {}),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error testing Telegram connection.' };
    }
  },

  async verifyChat(params?: { botToken?: string; chatId?: string }): Promise<{
    success: boolean;
    chatId?: string;
    title?: string | null;
    type?: string | null;
    error?: string;
    config?: TelegramPublicServerConfig;
  }> {
    try {
      const res = await fetch('/api/telegram/verify-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params || {}),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error verifying Telegram Chat ID.' };
    }
  },

  async sendTestNotification(params?: { botToken?: string; chatId?: string }): Promise<TelegramSendResponse> {
    try {
      const res = await fetch('/api/telegram/send-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params || {}),
      });
      return await res.json();
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        messageIds: [],
        chunkCount: 0,
        error: err?.message || 'Network error sending test notification.',
        transient: true,
        timestamp: Date.now(),
      };
    }
  },

  async sendMessage(payload: { html: string; chatId?: string }): Promise<TelegramSendResponse> {
    try {
      const res = await fetch('/api/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (typeof data?.ok === 'boolean') {
        return data as TelegramSendResponse;
      }
      return {
        ok: res.ok,
        statusCode: res.status,
        messageIds: [],
        chunkCount: 0,
        error: data?.error || `HTTP ${res.status}`,
        transient: res.status >= 500 || res.status === 429,
        permanentCredentialError: res.status === 401 || res.status === 403 || res.status === 404,
        timestamp: Date.now(),
      };
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        messageIds: [],
        chunkCount: 0,
        error: err?.message || 'Telegram delivery endpoint unreachable.',
        transient: true,
        timestamp: Date.now(),
      };
    }
  },
};
