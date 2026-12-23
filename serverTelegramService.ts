import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { redactSecrets } from './serverDerivOAuth.ts';

export type TelegramStorageMode = 'ENV' | 'ENCRYPTED_FILE' | 'MEMORY_ONLY';

export interface StoredTelegramSecretRecord {
  enabled: boolean;
  botToken: string;
  chatId: string;
  destinationLabel?: string;
  botUsername?: string | null;
  verifiedChatTitle?: string | null;
  verifiedChatType?: string | null;
  lastConnectedAt?: number | null;
  lastSuccessfulDeliveryAt?: number | null;
  lastFailedDeliveryAt?: number | null;
  lastError?: string | null;
  updatedAt: number;
}

export interface PublicTelegramServerConfig {
  enabled: boolean;
  configured: boolean;
  hasBotToken: boolean;
  maskedBotToken: string | null;
  chatId: string;
  chatIdMasked: string | null;
  destinationLabel: string;
  botUsername: string | null;
  verifiedChatTitle: string | null;
  verifiedChatType: string | null;
  connectionStatus: 'DISCONNECTED' | 'CONFIGURED' | 'CONNECTED' | 'ERROR';
  storageMode: TelegramStorageMode;
  persistenceNotice: string;
  lastConnectedAt: number | null;
  lastSuccessfulDeliveryAt: number | null;
  lastFailedDeliveryAt: number | null;
  lastError: string | null;
  updatedAt: number;
}

export interface TelegramSendResult {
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
}

export type FetchLike = typeof fetch;

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const MAX_TELEGRAM_MESSAGE_LEN = 4000;
const REQUEST_TIMEOUT_MS = 10_000;

export function maskTelegramToken(token?: string | null): string | null {
  const raw = String(token || '').trim();
  if (!raw) return null;
  if (raw.length <= 10) return '****';
  return `${raw.slice(0, 5)}****${raw.slice(-4)}`;
}

export function maskChatId(chatId?: string | null): string | null {
  const raw = String(chatId || '').trim();
  if (!raw) return null;
  if (raw.length <= 4) return '****';
  return `${raw.slice(0, 2)}***${raw.slice(-3)}`;
}

export function scrubTelegramError(input: unknown, knownToken?: string): string {
  let msg = redactSecrets(String((input as any)?.message || input || 'Unknown Telegram error'));
  if (knownToken && knownToken.trim().length >= 6) {
    msg = msg.split(knownToken.trim()).join('[REDACTED_TOKEN]');
  }
  msg = msg.replace(/(https:\/\/api\.telegram\.org\/bot)[^/\s]+/gi, '$1[REDACTED]');
  msg = msg.replace(/\b\d{6,15}:[A-Za-z0-9_-]{25,}\b/g, '[REDACTED_TOKEN]');
  return msg;
}

export function splitTelegramHtmlChunks(html: string, maxLen = MAX_TELEGRAM_MESSAGE_LEN): string[] {
  const normalized = String(html || '').trim();
  if (!normalized) return [];
  if (normalized.length <= maxLen) return [normalized];

  const lines = normalized.split('\n');
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim().length > 0) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const line of lines) {
    if (line.length > maxLen) {
      pushCurrent();
      let remaining = line;
      while (remaining.length > maxLen) {
        let cut = remaining.lastIndexOf(' ', maxLen);
        if (cut < Math.floor(maxLen * 0.5)) cut = maxLen;
        chunks.push(remaining.slice(0, cut).trim());
        remaining = remaining.slice(cut).trim();
      }
      if (remaining) current = remaining;
      continue;
    }

    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      pushCurrent();
      current = line;
    } else {
      current = candidate;
    }
  }
  pushCurrent();
  return chunks;
}

export function stripHtmlTagsForFallback(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:b|strong|i|em|code|pre|u|s|a)(?:\s+[^>]*)?>/gi, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"');
}

export class ServerTelegramGateway {
  private workspaceRoot: string;
  private configFilePath: string;
  private encryptionKey: Buffer;
  private hasDurableEnvKey: boolean;
  private fetchImpl: FetchLike;
  private record: StoredTelegramSecretRecord;
  private lastWriteDurable = false;

  constructor(options?: {
    workspaceRoot?: string;
    configFileName?: string;
    encryptionSecret?: string;
    fetchImpl?: FetchLike;
  }) {
    this.workspaceRoot = path.resolve(options?.workspaceRoot || process.cwd());
    const fileName = options?.configFileName || '.telegram-config.enc.json';
    const resolved = path.resolve(this.workspaceRoot, fileName);
    if (!resolved.startsWith(this.workspaceRoot + path.sep) && resolved !== path.join(this.workspaceRoot, fileName)) {
      throw new Error('Invalid Telegram secret store path.');
    }
    this.configFilePath = resolved;
    this.fetchImpl = options?.fetchImpl || fetch;

    const rawSecret =
      options?.encryptionSecret ||
      process.env.TELEGRAM_ENCRYPTION_KEY ||
      process.env.SESSION_SIGNING_SECRET ||
      '';
    this.hasDurableEnvKey = Boolean(rawSecret.trim());
    this.encryptionKey = this.hasDurableEnvKey
      ? crypto.createHash('sha256').update(rawSecret.trim()).digest()
      : crypto.randomBytes(32);

    this.record = this.loadInitialRecord();
  }

  private encryptPayload(plainJson: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(plainJson, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      v: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    });
  }

  private decryptPayload(rawEnvelope: string): StoredTelegramSecretRecord | null {
    try {
      const parsed = JSON.parse(rawEnvelope);
      if (!parsed || parsed.v !== 1 || !parsed.iv || !parsed.tag || !parsed.data) {
        return null;
      }
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.encryptionKey,
        Buffer.from(parsed.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(parsed.data, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const obj = JSON.parse(decrypted);
      if (!obj || typeof obj !== 'object') return null;
      return obj as StoredTelegramSecretRecord;
    } catch {
      return null;
    }
  }

  private loadInitialRecord(): StoredTelegramSecretRecord {
    const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const envChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();

    if (fs.existsSync(this.configFilePath) && this.hasDurableEnvKey) {
      try {
        const raw = fs.readFileSync(this.configFilePath, 'utf8');
        const decoded = this.decryptPayload(raw);
        if (decoded) {
          this.lastWriteDurable = true;
          return {
            enabled: Boolean(decoded.enabled),
            botToken: String(decoded.botToken || envToken || '').trim(),
            chatId: String(decoded.chatId || envChatId || '').trim(),
            destinationLabel: decoded.destinationLabel || '',
            botUsername: decoded.botUsername ?? null,
            verifiedChatTitle: decoded.verifiedChatTitle ?? null,
            verifiedChatType: decoded.verifiedChatType ?? null,
            lastConnectedAt: decoded.lastConnectedAt ?? null,
            lastSuccessfulDeliveryAt: decoded.lastSuccessfulDeliveryAt ?? null,
            lastFailedDeliveryAt: decoded.lastFailedDeliveryAt ?? null,
            lastError: decoded.lastError ? scrubTelegramError(decoded.lastError) : null,
            updatedAt: decoded.updatedAt || Date.now(),
          };
        }
      } catch {
        // Fall through to env/empty state
      }
    }

    return {
      enabled: Boolean(envToken && envChatId),
      botToken: envToken,
      chatId: envChatId,
      destinationLabel: envToken ? 'Environment Configured Bot' : '',
      botUsername: null,
      verifiedChatTitle: null,
      verifiedChatType: null,
      lastConnectedAt: null,
      lastSuccessfulDeliveryAt: null,
      lastFailedDeliveryAt: null,
      lastError: null,
      updatedAt: Date.now(),
    };
  }

  private persistRecord(): void {
    if (!this.hasDurableEnvKey) {
      this.lastWriteDurable = false;
      return;
    }
    try {
      const payload = this.encryptPayload(JSON.stringify(this.record));
      const tmpPath = `${this.configFilePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.configFilePath);
      this.lastWriteDurable = true;
    } catch {
      this.lastWriteDurable = false;
    }
  }

  public getStorageMode(): { mode: TelegramStorageMode; notice: string } {
    const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    if (envToken && this.record.botToken === envToken) {
      return {
        mode: 'ENV',
        notice: 'Credentials loaded from server environment variables.',
      };
    }
    if (this.hasDurableEnvKey && this.lastWriteDurable) {
      return {
        mode: 'ENCRYPTED_FILE',
        notice: 'Encrypted server-side AES-256-GCM vault active on this host.',
      };
    }
    return {
      mode: 'MEMORY_ONLY',
      notice:
        'Stored exclusively in server RAM. Set TELEGRAM_BOT_TOKEN / TELEGRAM_ENCRYPTION_KEY in server env for survival across container restarts.',
    };
  }

  public getPublicConfig(): PublicTelegramServerConfig {
    const hasBotToken = Boolean(this.record.botToken);
    const hasChatId = Boolean(this.record.chatId);
    const configured = hasBotToken && hasChatId;
    const storage = this.getStorageMode();

    let connectionStatus: PublicTelegramServerConfig['connectionStatus'] = 'DISCONNECTED';
    if (this.record.lastError && !this.record.lastConnectedAt) {
      connectionStatus = 'ERROR';
    } else if (configured && this.record.enabled && this.record.lastConnectedAt) {
      connectionStatus = this.record.lastError &&
        (this.record.lastFailedDeliveryAt || 0) > (this.record.lastSuccessfulDeliveryAt || 0) &&
        (this.record.lastFailedDeliveryAt || 0) > this.record.lastConnectedAt
        ? 'ERROR'
        : 'CONNECTED';
    } else if (configured) {
      connectionStatus = 'CONFIGURED';
    }

    return {
      enabled: Boolean(this.record.enabled),
      configured,
      hasBotToken,
      maskedBotToken: maskTelegramToken(this.record.botToken),
      chatId: this.record.chatId || '',
      chatIdMasked: maskChatId(this.record.chatId),
      destinationLabel: this.record.destinationLabel || '',
      botUsername: this.record.botUsername ?? null,
      verifiedChatTitle: this.record.verifiedChatTitle ?? null,
      verifiedChatType: this.record.verifiedChatType ?? null,
      connectionStatus,
      storageMode: storage.mode,
      persistenceNotice: storage.notice,
      lastConnectedAt: this.record.lastConnectedAt ?? null,
      lastSuccessfulDeliveryAt: this.record.lastSuccessfulDeliveryAt ?? null,
      lastFailedDeliveryAt: this.record.lastFailedDeliveryAt ?? null,
      lastError: this.record.lastError ? scrubTelegramError(this.record.lastError, this.record.botToken) : null,
      updatedAt: this.record.updatedAt,
    };
  }

  public saveConfig(input: {
    enabled?: boolean;
    botToken?: string;
    chatId?: string;
    destinationLabel?: string;
  }): PublicTelegramServerConfig {
    const nextToken =
      typeof input.botToken === 'string' && input.botToken.trim().length > 0
        ? input.botToken.trim()
        : this.record.botToken;
    const tokenChanged =
      typeof input.botToken === 'string' &&
      input.botToken.trim().length > 0 &&
      input.botToken.trim() !== this.record.botToken;

    const nextChatId =
      typeof input.chatId === 'string' ? input.chatId.trim() : this.record.chatId;
    const chatChanged =
      typeof input.chatId === 'string' && input.chatId.trim() !== this.record.chatId;

    this.record = {
      ...this.record,
      enabled: typeof input.enabled === 'boolean' ? input.enabled : this.record.enabled,
      botToken: nextToken,
      chatId: nextChatId,
      destinationLabel:
        typeof input.destinationLabel === 'string'
          ? input.destinationLabel.trim().slice(0, 80)
          : this.record.destinationLabel,
      botUsername: tokenChanged ? null : this.record.botUsername,
      verifiedChatTitle: chatChanged ? null : this.record.verifiedChatTitle,
      verifiedChatType: chatChanged ? null : this.record.verifiedChatType,
      lastConnectedAt: tokenChanged ? null : this.record.lastConnectedAt,
      lastError: tokenChanged || chatChanged ? null : this.record.lastError,
      updatedAt: Date.now(),
    };

    this.persistRecord();
    return this.getPublicConfig();
  }

  public disconnect(): PublicTelegramServerConfig {
    this.record = {
      enabled: false,
      botToken: '',
      chatId: '',
      destinationLabel: '',
      botUsername: null,
      verifiedChatTitle: null,
      verifiedChatType: null,
      lastConnectedAt: null,
      lastSuccessfulDeliveryAt: null,
      lastFailedDeliveryAt: null,
      lastError: null,
      updatedAt: Date.now(),
    };
    try {
      if (fs.existsSync(this.configFilePath)) {
        fs.unlinkSync(this.configFilePath);
      }
    } catch {
      // Ignore file removal errors
    }
    this.lastWriteDurable = false;
    return this.getPublicConfig();
  }

  private async callTelegramApi(
    token: string,
    method: string,
    body?: Record<string, unknown>
  ): Promise<{ httpStatus: number; data: any }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const url = `${TELEGRAM_API_BASE}/bot${encodeURIComponent(token)}/${method}`;
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: controller.signal,
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { ok: false, description: text.slice(0, 200) };
      }
      return { httpStatus: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  public async testConnection(overrideToken?: string): Promise<{
    ok: boolean;
    botUsername?: string | null;
    botFirstName?: string | null;
    error?: string;
    config: PublicTelegramServerConfig;
  }> {
    const token = String(overrideToken || this.record.botToken || '').trim();
    const usingStoredToken = !overrideToken || overrideToken.trim() === this.record.botToken;

    if (!token) {
      return {
        ok: false,
        error: 'Bot API token is not configured.',
        config: this.getPublicConfig(),
      };
    }

    try {
      const { httpStatus, data } = await this.callTelegramApi(token, 'getMe');
      if (httpStatus >= 200 && httpStatus < 300 && data?.ok === true && data?.result) {
        const username = data.result.username ? `@${data.result.username}` : data.result.first_name || 'TelegramBot';
        if (usingStoredToken) {
          this.record.botUsername = username;
          this.record.lastConnectedAt = Date.now();
          this.record.lastError = null;
          this.record.updatedAt = Date.now();
          this.persistRecord();
        }
        return {
          ok: true,
          botUsername: username,
          botFirstName: data.result.first_name || null,
          config: this.getPublicConfig(),
        };
      }

      const rawErr = data?.description || `Telegram HTTP ${httpStatus}`;
      const safeErr = scrubTelegramError(rawErr, token);
      if (usingStoredToken) {
        this.record.lastError = safeErr;
        this.record.updatedAt = Date.now();
        this.persistRecord();
      }
      return {
        ok: false,
        error:
          httpStatus === 401 || httpStatus === 404
            ? `Invalid or revoked Telegram Bot API token (${safeErr}).`
            : safeErr,
        config: this.getPublicConfig(),
      };
    } catch (err) {
      const safeErr = scrubTelegramError(err, token);
      if (usingStoredToken) {
        this.record.lastError = safeErr;
        this.record.updatedAt = Date.now();
        this.persistRecord();
      }
      return {
        ok: false,
        error: `Failed reaching Telegram Bot API: ${safeErr}`,
        config: this.getPublicConfig(),
      };
    }
  }

  public async verifyChat(params?: { botToken?: string; chatId?: string }): Promise<{
    ok: boolean;
    chatId?: string;
    title?: string | null;
    type?: string | null;
    error?: string;
    config: PublicTelegramServerConfig;
  }> {
    const token = String(params?.botToken || this.record.botToken || '').trim();
    const chatId = String(params?.chatId || this.record.chatId || '').trim();
    const matchesStored =
      (!params?.botToken || params.botToken.trim() === this.record.botToken) &&
      (!params?.chatId || params.chatId.trim() === this.record.chatId);

    if (!token) {
      return { ok: false, error: 'Bot API token is required before verifying Chat ID.', config: this.getPublicConfig() };
    }
    if (!chatId) {
      return { ok: false, error: 'Telegram Chat ID is required.', config: this.getPublicConfig() };
    }

    try {
      const { httpStatus, data } = await this.callTelegramApi(token, 'getChat', { chat_id: chatId });
      if (httpStatus >= 200 && httpStatus < 300 && data?.ok === true && data?.result) {
        const res = data.result;
        const title =
          res.title ||
          [res.first_name, res.last_name].filter(Boolean).join(' ') ||
          (res.username ? `@${res.username}` : chatId);
        const type = res.type || 'private';

        if (matchesStored) {
          this.record.verifiedChatTitle = title;
          this.record.verifiedChatType = type;
          this.record.lastConnectedAt = this.record.lastConnectedAt ?? Date.now();
          this.record.lastError = null;
          this.record.updatedAt = Date.now();
          this.persistRecord();
        }

        return {
          ok: true,
          chatId,
          title,
          type,
          config: this.getPublicConfig(),
        };
      }

      const safeErr = scrubTelegramError(data?.description || `Telegram HTTP ${httpStatus}`, token);
      if (matchesStored) {
        this.record.lastError = safeErr;
        this.record.updatedAt = Date.now();
        this.persistRecord();
      }
      return {
        ok: false,
        error: safeErr,
        config: this.getPublicConfig(),
      };
    } catch (err) {
      const safeErr = scrubTelegramError(err, token);
      return {
        ok: false,
        error: `Failed verifying Telegram chat: ${safeErr}`,
        config: this.getPublicConfig(),
      };
    }
  }

  public async sendMessage(params: {
    html: string;
    chatId?: string;
    botToken?: string;
    bypassEnabledCheck?: boolean;
    disableWebPagePreview?: boolean;
  }): Promise<TelegramSendResult> {
    const now = Date.now();
    const token = String(params.botToken || this.record.botToken || '').trim();
    const chatId = String(params.chatId || this.record.chatId || '').trim();

    if (!params.bypassEnabledCheck && !this.record.enabled) {
      return {
        ok: false,
        statusCode: 400,
        messageIds: [],
        chunkCount: 0,
        error: 'Telegram notifications are currently disabled.',
        permanentCredentialError: true,
        timestamp: now,
      };
    }

    if (!token || !chatId) {
      return {
        ok: false,
        statusCode: 400,
        messageIds: [],
        chunkCount: 0,
        error: !token ? 'Telegram Bot API token is missing.' : 'Telegram Chat ID is missing.',
        permanentCredentialError: true,
        timestamp: now,
      };
    }

    const chunks = splitTelegramHtmlChunks(params.html);
    if (chunks.length === 0) {
      return {
        ok: false,
        statusCode: 400,
        messageIds: [],
        chunkCount: 0,
        error: 'Notification body is empty.',
        permanentCredentialError: false,
        timestamp: now,
      };
    }

    const messageIds: number[] = [];

    for (const chunk of chunks) {
      try {
        let { httpStatus, data } = await this.callTelegramApi(token, 'sendMessage', {
          chat_id: chatId,
          text: chunk,
          parse_mode: 'HTML',
          disable_web_page_preview: params.disableWebPagePreview !== false,
        });

        // Fallback cleanly if Telegram rejects an edge-case HTML entity
        if (
          httpStatus === 400 &&
          typeof data?.description === 'string' &&
          /can't parse entities/i.test(data.description)
        ) {
          ({ httpStatus, data } = await this.callTelegramApi(token, 'sendMessage', {
            chat_id: chatId,
            text: stripHtmlTagsForFallback(chunk),
            disable_web_page_preview: params.disableWebPagePreview !== false,
          }));
        }

        if (httpStatus >= 200 && httpStatus < 300 && data?.ok === true && data?.result) {
          if (typeof data.result.message_id === 'number') {
            messageIds.push(data.result.message_id);
          }
          continue;
        }

        const retryAfterSec = Number(data?.parameters?.retry_after);
        const retryAfterMs =
          httpStatus === 429 && Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(300_000, retryAfterSec * 1000)
            : undefined;
        const safeErr = scrubTelegramError(data?.description || `Telegram HTTP ${httpStatus}`, token);
        const permanentCredentialError = httpStatus === 401 || httpStatus === 403 || httpStatus === 404;
        const transient = !permanentCredentialError && (httpStatus === 429 || httpStatus >= 500 || httpStatus === 408);

        this.record.lastFailedDeliveryAt = Date.now();
        this.record.lastError = safeErr;
        this.record.updatedAt = Date.now();
        this.persistRecord();

        return {
          ok: false,
          statusCode: httpStatus,
          messageIds,
          chunkCount: chunks.length,
          error: safeErr,
          errorCode: Number(data?.error_code || httpStatus),
          retryAfterMs,
          transient,
          permanentCredentialError,
          timestamp: Date.now(),
        };
      } catch (err) {
        const safeErr = scrubTelegramError(err, token);
        this.record.lastFailedDeliveryAt = Date.now();
        this.record.lastError = safeErr;
        this.record.updatedAt = Date.now();
        this.persistRecord();
        return {
          ok: false,
          statusCode: 503,
          messageIds,
          chunkCount: chunks.length,
          error: `Telegram network failure: ${safeErr}`,
          transient: true,
          permanentCredentialError: false,
          timestamp: Date.now(),
        };
      }
    }

    this.record.lastSuccessfulDeliveryAt = Date.now();
    this.record.lastConnectedAt = this.record.lastConnectedAt ?? Date.now();
    this.record.lastError = null;
    this.record.updatedAt = Date.now();
    this.persistRecord();

    return {
      ok: true,
      statusCode: 200,
      messageIds,
      chunkCount: chunks.length,
      timestamp: Date.now(),
    };
  }
}

export const serverTelegramGateway = new ServerTelegramGateway();
