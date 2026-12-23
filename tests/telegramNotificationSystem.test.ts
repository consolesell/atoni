import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { TelegramNotificationService } from '../src/lib/telegram/telegramNotificationService.ts';
import { TelegramNotificationQueue, TelegramTransport } from '../src/lib/telegram/telegramNotificationQueue.ts';
import { TelegramNotificationStore } from '../src/lib/telegram/telegramNotificationStore.ts';
import { escapeTelegramHtml, formatTelegramNotificationHtml } from '../src/lib/telegram/telegramNotificationFormatter.ts';
import { DEFAULT_TELEGRAM_PREFERENCES } from '../src/lib/telegram/telegramNotificationTypes.ts';
import { redactStringSecrets, sanitizeForPersistence } from '../src/lib/securitySanitizer.ts';
import { redactSecrets } from '../serverDerivOAuth.ts';
import {
  ServerTelegramGateway,
  maskTelegramToken,
  scrubTelegramError,
  splitTelegramHtmlChunks,
} from '../serverTelegramService.ts';
import { EarlySellingEngine } from '../src/lib/earlySellingEngine.ts';
import { DEFAULT_EARLY_EXIT_POLICY } from '../src/lib/configurationManager.ts';
import { TradeRecord } from '../src/types/trading.ts';

class InMemoryStorage implements Pick<Storage, 'getItem' | 'setItem'> {
  private map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function createSampleTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: '2839104421',
    contract_id: '2839104421',
    proposalId: 'prop_abc123',
    timestamp: new Date().toISOString(),
    mode: 'DEMO',
    symbol: '1HZ10V',
    amount: 10,
    decision: 'CALL',
    result: 'PENDING',
    profit: 0,
    payout: 19.5,
    confidence: 0.82,
    agent: 'AUTO_BOT',
    executionSource: 'AUTO_BOT',
    regime: 'TRENDING_UP',
    duration: 45,
    durationUnit: 'minutes',
    requestedDuration: 45,
    requestedDurationUnit: 'minutes',
    brokerConfirmedDuration: 45,
    brokerConfirmedDurationUnit: 'minutes',
    brokerConfirmedStartMs: Date.now() - 60_000,
    brokerConfirmedExpiryMs: Date.now() + 44 * 60_000,
    brokerDurationVerified: true,
    entryPrice: 6512.45,
    entrySpot: 6512.45,
    isDerivRealTime: true,
    isValidToSell: true,
    takeProfitPercent: 40,
    profitTrailingEnabled: true,
    strategyVersion: 'v4.1.0-baseline',
    accountId: 'VRTC9876543',
    ...overrides,
  };
}

test('Confirmed purchase notification triggers only with canonical contract_id and blocks unconfirmed calls', async () => {
  const sentPayloads: string[] = [];
  const storage = new InMemoryStorage();
  const queue = new TelegramNotificationQueue({
    store: new TelegramNotificationStore(storage),
    transport: async ({ html }) => {
      sentPayloads.push(html);
      return {
        ok: true,
        statusCode: 200,
        messageIds: [101],
        chunkCount: 1,
        timestamp: Date.now(),
      };
    },
  });

  const service = new TelegramNotificationService({
    storage,
    queue,
    initialPreferences: { enabled: true },
  });

  // Missing contract_id MUST be rejected even if called directly
  const unconfirmed = service.notify({
    eventType: 'CONTRACT_PURCHASED',
    category: 'purchases',
    severity: 'INFO',
    symbol: '1HZ10V',
    stake: 10,
  });
  assert.equal(unconfirmed.enqueued, false);

  // Confirmed AUTO_BOT purchase succeeds & queues monitoring start
  const ok = service.notifyContractPurchased({
    trade: createSampleTrade({ contract_id: '99887766', executionSource: 'AUTO_BOT', mode: 'REAL' }),
    currency: 'USD',
  });
  assert.equal(ok, true);

  // Duplicate confirmed purchase for same contract_id is suppressed
  const dup = service.notifyContractPurchased({
    trade: createSampleTrade({ contract_id: '99887766', executionSource: 'AUTO_BOT', mode: 'REAL' }),
    currency: 'USD',
  });
  assert.equal(dup, false);

  await queue.flush();
  assert.equal(sentPayloads.length, 2); // CONTRACT_PURCHASED + MONITORING_STARTED
  assert.match(sentPayloads[0], /CONTRACT PURCHASED/);
  assert.match(sentPayloads[0], /99887766/);
  assert.match(sentPayloads[0], /REAL/);
  assert.match(sentPayloads[0], /VRTC\*\*\*43/); // Account ID masked
  assert.match(sentPayloads[1], /CONTRACT MONITORING STARTED/);
});

test('Monitoring milestones, trailing activation/floor locks, early exit, and terminal settlement deduplication', async () => {
  const sent: string[] = [];
  const storage = new InMemoryStorage();
  const queue = new TelegramNotificationQueue({
    store: new TelegramNotificationStore(storage),
    transport: async ({ html }) => {
      sent.push(html);
      return {
        ok: true,
        statusCode: 200,
        messageIds: [sent.length],
        chunkCount: 1,
        timestamp: Date.now(),
      };
    },
  });

  const service = new TelegramNotificationService({
    storage,
    queue,
    initialPreferences: {
      enabled: true,
      profitMilestones: [25, 50, 75, 100],
    },
  });

  const policy = {
    ...DEFAULT_EARLY_EXIT_POLICY,
    takeProfitPercent: 60,
    profitTrailingEnabled: true,
    trailingActivationPercent: 15,
    trailingDistancePercent: 10,
    minimumLockedProfitPercent: 5,
  };

  const earlyEngine = new EarlySellingEngine();
  let trade = createSampleTrade({
    contract_id: '55443322',
    takeProfitPercent: 60,
    bidPrice: 12.6, // +26% profit -> arms trailing (16% floor) & crosses +25% milestone
    profit: 2.6,
  });

  const eval1 = earlyEngine.evaluateContract({ trade, policy });
  trade = eval1.updatedTrade;
  service.evaluateContractMonitoring({ trade, evaluation: eval1.evaluation, policy });

  // Advance to +52% -> crosses +50% milestone & steps trailing floor up to +42%
  trade = { ...trade, bidPrice: 15.2, profit: 5.2 };
  const eval2 = earlyEngine.evaluateContract({ trade, policy });
  trade = eval2.updatedTrade;
  service.evaluateContractMonitoring({ trade, evaluation: eval2.evaluation, policy });

  // Early exit executed
  const earlySent = service.notifyEarlyExitExecuted({
    trade,
    soldFor: 14.3,
    profit: 4.3,
    sellReason: 'Trailing floor triggered',
    holdingDurationMs: 120_000,
    policyTriggered: 'TRAILING_PROFIT',
  });
  assert.equal(earlySent, true);

  // Terminal settlement across duplicate POC + Statement recovery emits STRICTLY ONCE
  const settledTrade = createSampleTrade({
    contract_id: '55443322',
    result: 'SOLD',
    profit: 4.3,
    soldFor: 14.3,
    earlyExited: true,
    sellReason: 'TRAILING_PROFIT',
    exitReason: 'Trailing floor triggered',
  });
  assert.equal(service.notifyContractSettled({ trade: settledTrade }), true);
  assert.equal(
    service.notifyContractSettled({
      trade: { ...settledTrade, result: 'WIN', settlementSource: 'STATEMENT_RECOVERY' },
    }),
    false
  );

  await queue.flush();
  assert.ok(sent.some((m) => m.includes('PROFIT MILESTONE (+25%)')));
  assert.ok(sent.some((m) => m.includes('PROFIT TRAILING ACTIVATED')));
  assert.ok(sent.some((m) => m.includes('PROFIT MILESTONE (+50%)')));
  assert.ok(sent.some((m) => m.includes('PROFIT PROTECTION FLOOR RAISED')));
  assert.ok(sent.some((m) => m.includes('EARLY EXIT EXECUTED')));
  assert.equal(sent.filter((m) => m.includes('CONTRACT SOLD SETTLED')).length, 1);
});

test('Startup recovery marks recovered open/closed contracts as seen to avoid duplicate spam', () => {
  const storage = new InMemoryStorage();
  const queue = new TelegramNotificationQueue({
    store: new TelegramNotificationStore(storage),
    transport: async () => ({
      ok: true,
      statusCode: 200,
      messageIds: [1],
      chunkCount: 1,
      timestamp: Date.now(),
    }),
  });
  const service = new TelegramNotificationService({
    storage,
    queue,
    initialPreferences: { enabled: true },
  });

  const oldClosed = createSampleTrade({ contract_id: '111111', result: 'WIN', profit: 5 });
  const restoredOpen = createSampleTrade({ contract_id: '222222', result: 'PENDING' });

  service.markRecoveredContractsSeen([oldClosed], true);
  service.markRecoveredContractsSeen([restoredOpen], false);

  assert.equal(service.notifyContractSettled({ trade: oldClosed }), false);
  assert.equal(service.notifyContractPurchased({ trade: restoredOpen }), false);
  // Newly settling the restored open contract IS allowed once
  assert.equal(
    service.notifyContractSettled({ trade: { ...restoredOpen, result: 'LOSS', profit: -10 } }),
    true
  );
});

test('Resilient queue handles offline errors, 429 retry-after, 401 permanent failure, and manual retry without throwing', async () => {
  const storage = new InMemoryStorage();
  let mode: '429' | '401' | 'OK' = '429';
  const transport: TelegramTransport = async () => {
    if (mode === '429') {
      return {
        ok: false,
        statusCode: 429,
        messageIds: [],
        chunkCount: 1,
        retryAfterMs: 250,
        transient: true,
        error: 'Too Many Requests: retry after 1',
        timestamp: Date.now(),
      };
    }
    if (mode === '401') {
      return {
        ok: false,
        statusCode: 401,
        messageIds: [],
        chunkCount: 1,
        permanentCredentialError: true,
        error: 'Unauthorized',
        timestamp: Date.now(),
      };
    }
    return {
      ok: true,
      statusCode: 200,
      messageIds: [777],
      chunkCount: 1,
      timestamp: Date.now(),
    };
  };

  const queue = new TelegramNotificationQueue({
    store: new TelegramNotificationStore(storage),
    transport,
  });

  const rec = queue.enqueue({
    idempotencyKey: 'test:1',
    eventType: 'AUTONOMY_STARTED',
    category: 'autonomyLifecycle',
    severity: 'INFO',
    contractId: null,
    symbol: '1HZ10V',
    summary: 'Autonomy started',
    htmlPayload: '<b>Autonomy started</b>',
  });

  const res1 = await queue.flush(Date.now());
  assert.equal(res1.failed, 1);
  assert.equal(queue.getTelemetry().retryingCount, 1);

  // Switch to 401 -> stops retrying immediately (FAILED)
  mode = '401';
  const res2 = await queue.flush(Date.now() + 10_000);
  assert.equal(res2.failed, 1);
  assert.equal(queue.getTelemetry().retryingCount, 0);
  assert.equal(queue.getTelemetry().failedCount, 1);

  // Manual retry once token fixed -> DELIVERED
  mode = 'OK';
  assert.equal(queue.retryRecord(rec.id), true);
  const res3 = await queue.flush(Date.now() + 20_000);
  assert.equal(res3.delivered, 1);
  assert.equal(queue.getTelemetry().deliveredCount, 1);
});

test('ServerTelegramGateway encrypts vault with AES-256-GCM, masks secrets, splits >4000 char chunks, and scrubs tokens', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-vault-'));
  const sampleSecret = '987654321:AAHExampleSecretBotTokenValue123456';

  try {
    const gateway = new ServerTelegramGateway({
      workspaceRoot: tmpDir,
      encryptionSecret: 'unit-test-vault-secret-key-2026',
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true, result: { message_id: 42, username: 'sb_atomic_bot' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const pub = gateway.saveConfig({
      enabled: true,
      botToken: sampleSecret,
      chatId: '-100555444333',
      destinationLabel: 'Desk Alpha',
    });

    assert.equal(pub.hasBotToken, true);
    assert.equal(pub.maskedBotToken, maskTelegramToken(sampleSecret));
    assert.equal((pub as any).botToken, undefined);
    assert.equal(JSON.stringify(pub).includes(sampleSecret), false);
    assert.equal(pub.storageMode, 'ENCRYPTED_FILE');

    // Vault file on disk must NOT contain plaintext bot token
    const rawDisk = fs.readFileSync(path.join(tmpDir, '.telegram-config.enc.json'), 'utf8');
    assert.equal(rawDisk.includes(sampleSecret), false);

    // Reloading from encrypted file recovers credentials server-side cleanly
    const reloadedGateway = new ServerTelegramGateway({
      workspaceRoot: tmpDir,
      encryptionSecret: 'unit-test-vault-secret-key-2026',
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true, result: { message_id: 88 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    const sendRes = await reloadedGateway.sendMessage({ html: '<b>Vault verified</b>' });
    assert.equal(sendRes.ok, true);
    assert.deepEqual(sendRes.messageIds, [88]);

    // Disconnect wipes disk file & credentials
    const afterDisconnect = reloadedGateway.disconnect();
    assert.equal(afterDisconnect.configured, false);
    assert.equal(afterDisconnect.hasBotToken, false);
    assert.equal(fs.existsSync(path.join(tmpDir, '.telegram-config.enc.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Secret scrubbing checks across frontend sanitizer & server redactor
  const leakyStr = `POST https://api.telegram.org/bot${sampleSecret}/sendMessage failed for ${sampleSecret}`;
  assert.equal(scrubTelegramError(leakyStr, sampleSecret).includes(sampleSecret), false);
  assert.equal(redactSecrets(leakyStr).includes(sampleSecret), false);
  assert.equal(redactStringSecrets(leakyStr).includes(sampleSecret), false);

  const sanitizedObj = sanitizeForPersistence({ botToken: sampleSecret, note: 'safe', apiKey: 'AIza123' });
  assert.equal((sanitizedObj as any).botToken, undefined);
  assert.equal((sanitizedObj as any).apiKey, undefined);

  // HTML escaping & long message chunking
  assert.equal(escapeTelegramHtml('<script>alert("x") & wait</script>'), '&lt;script&gt;alert("x") &amp; wait&lt;/script&gt;');
  const hugeHtml = Array.from({ length: 120 }, (_, i) => `Line ${i}: ${'A'.repeat(60)}`).join('\n');
  const chunks = splitTelegramHtmlChunks(hugeHtml, 4000);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 4000));
});

test('Session summary calculates accurate realized metrics from closedTrades for both DEMO and REAL', async () => {
  const sent: string[] = [];
  const storage = new InMemoryStorage();
  const queue = new TelegramNotificationQueue({
    store: new TelegramNotificationStore(storage),
    transport: async ({ html }) => {
      sent.push(html);
      return {
        ok: true,
        statusCode: 200,
        messageIds: [sent.length],
        chunkCount: 1,
        timestamp: Date.now(),
      };
    },
  });

  const service = new TelegramNotificationService({
    storage,
    queue,
    initialPreferences: { enabled: true, periodicSummaryIntervalMinutes: 0 },
  });

  service.registerSessionSummaryProvider(() => ({
    sessionId: 'sess_summary_1',
    accountMode: 'REAL',
    accountId: 'CR1234567',
    currency: 'USD',
    activeSymbol: '1HZ25V',
    activeStrategyVersion: 'v4.1.2',
    startedAt: Date.now() - 3_600_000,
    closedTrades: [
      createSampleTrade({ contract_id: 's1', result: 'WIN', profit: 8.5 }),
      createSampleTrade({ contract_id: 's2', result: 'SOLD', profit: 4.0, earlyExited: true }),
      createSampleTrade({ contract_id: 's3', result: 'LOSS', profit: -5.0 }),
    ],
    openTrades: [createSampleTrade({ contract_id: 's4', result: 'PENDING' })],
    maxDrawdownPercent: 2.1,
    currentBalance: 1007.5,
    rotationsCount: 2,
    holdBlocksCount: 3,
  }));

  const queued = service.emitSessionSummary('SESSION_PERIODIC_SUMMARY', 'Hourly digest check');
  assert.equal(queued, true);

  await queue.flush();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /PERIODIC SESSION INTELLIGENCE SUMMARY/);
  assert.match(sent[0], /REAL/);
  assert.match(sent[0], /\+\$7\.50/); // 8.5 + 4.0 - 5.0 = +7.50
  assert.match(sent[0], /66\.7%/); // 2 / 3 wins
  assert.match(sent[0], /Early Exits: 1/);
  assert.match(sent[0], /ASIRE Rotations:<\/b> 2/);

  // Verify formatter also formats default prefs cleanly
  const sampleHtml = formatTelegramNotificationHtml(
    {
      eventType: 'SYMBOL_ROTATED',
      category: 'symbolRotation',
      severity: 'INFO',
      previousSymbol: '1HZ10V',
      newSymbol: '1HZ75V',
      rotationScoreDelta: 14.5,
      reason: 'Higher stability & trend confluence',
    },
    DEFAULT_TELEGRAM_PREFERENCES
  );
  assert.match(sampleHtml.html, /1HZ10V → 1HZ75V/);
});
