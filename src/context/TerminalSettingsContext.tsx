import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  TerminalSettings,
  DEFAULT_TERMINAL_SETTINGS,
  DEFAULT_ASIRE_POLICY,
} from '../types/settings';
import { ASIREPolicyConfig, DurationGovernancePolicy, EarlyExitPolicyConfig } from '../types/trading';
import { sound } from '../lib/soundEngine';
import { voice, AGENT_PERSONAS, AgentVoicePersonaId } from '../lib/voiceEngine';
import { derivWS } from '../lib/derivWS';
import {
  configurationManager,
  DEFAULT_EARLY_EXIT_POLICY,
  DEFAULT_MIN_LOCKED_PROFIT_PERCENT,
  DEFAULT_TAKE_PROFIT_PERCENT,
  DEFAULT_TRAILING_ACTIVATION_PERCENT,
  DEFAULT_TRAILING_DISTANCE_PERCENT,
  MAX_TAKE_PROFIT_PERCENT,
  MIN_TAKE_PROFIT_PERCENT,
  TRAILING_POLICY_VERSION,
} from '../lib/configurationManager';
import {
  DEFAULT_DURATION_GOVERNANCE,
  STRICT_DEFAULT_DURATION_MINUTES,
  STRICT_MAX_DURATION_MINUTES,
  STRICT_MAX_DURATION_SECONDS,
  STRICT_MIN_DURATION_MINUTES,
  STRICT_MIN_DURATION_SECONDS,
} from '../lib/adaptiveDurationEngine';
import { firebaseSyncManager } from '../lib/firebaseSyncManager';
import { auth } from '../lib/firebase';
import { setHapticsConfig } from '../lib/haptics';

const STORAGE_KEY = 'terminal_settings_v4';

interface TerminalSettingsContextType {
  settings: TerminalSettings;
  updateSettings: (updates: Partial<TerminalSettings>) => void;
  updateGeneral: (updates: Partial<TerminalSettings['general']>) => void;
  updateRisk: (updates: Partial<TerminalSettings['risk']>) => void;
  updateTrailingStop: (updates: Partial<TerminalSettings['trailingStop']>) => void;
  updateEarlyExit: (updates: Partial<EarlyExitPolicyConfig>) => void;
  updateIndicators: (updates: Partial<TerminalSettings['indicators']>) => void;
  updateAI: (updates: Partial<TerminalSettings['ai']>) => void;
  updateAudio: (updates: Partial<TerminalSettings['audio']>) => void;
  updateConnection: (updates: Partial<TerminalSettings['connection']>) => void;
  updateInterface: (updates: Partial<TerminalSettings['interface']>) => void;
  updateDurationGovernance: (updates: Partial<DurationGovernancePolicy>) => void;
  updateASIRE: (updates: Partial<ASIREPolicyConfig>) => void;
  resetToDefaults: () => void;
  exportSettingsJSON: () => string;
  importSettingsJSON: (jsonStr: string) => { success: boolean; error?: string };
}

const TerminalSettingsContext = createContext<TerminalSettingsContextType | null>(null);

function mergeDurationGovernance(
  base: DurationGovernancePolicy,
  incoming?: Partial<DurationGovernancePolicy> | null
): DurationGovernancePolicy {
  const merged = {
    ...base,
    ...(incoming || {}),
    recalibrationPolicy: {
      ...base.recalibrationPolicy,
      ...(incoming?.recalibrationPolicy || {}),
    },
    perSymbolBounds: {
      ...(base.perSymbolBounds || {}),
      ...(incoming?.perSymbolBounds || {}),
    },
    perStrategyBounds: {
      ...(base.perStrategyBounds || {}),
      ...(incoming?.perStrategyBounds || {}),
    },
  };
  return {
    ...merged,
    globalMinSeconds: STRICT_MIN_DURATION_SECONDS,
    globalMaxSeconds: STRICT_MAX_DURATION_SECONDS,
    globalMinTicks: 0,
    globalMaxTicks: 0,
    allowedUnits: ['minutes'],
    fallbackBehavior: 'HOLD',
  };
}

function sanitizeTerminalSettings(raw: TerminalSettings): TerminalSettings {
  const rawDur = Number(raw.general?.defaultDuration);
  const validDur =
    Number.isInteger(rawDur) &&
    rawDur >= STRICT_MIN_DURATION_MINUTES &&
    rawDur <= STRICT_MAX_DURATION_MINUTES
      ? rawDur
      : STRICT_DEFAULT_DURATION_MINUTES;

  const clamp = (val: number, min: number, max: number) =>
    Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : min;
  const incomingExit = raw.earlyExit as Partial<EarlyExitPolicyConfig> | undefined;
  const minTp = clamp(incomingExit?.minTakeProfitPercent ?? MIN_TAKE_PROFIT_PERCENT, 1, 50);
  const maxTp = clamp(incomingExit?.maxTakeProfitPercent ?? MAX_TAKE_PROFIT_PERCENT, minTp, 1000);
  const rawTp = incomingExit?.takeProfitPercent ?? incomingExit?.profitTargetPercent ?? DEFAULT_TAKE_PROFIT_PERCENT;
  const takeProfitPercent = Number(clamp(Number(rawTp), minTp, maxTp).toFixed(2));
  const hasModernTrailing = Boolean(incomingExit?.trailingPolicyVersion);
  const profitTrailingEnabled =
    hasModernTrailing && typeof incomingExit?.profitTrailingEnabled === 'boolean'
      ? incomingExit.profitTrailingEnabled
      : true;
  const trailingActivationPercent = Number(
    clamp(incomingExit?.trailingActivationPercent ?? DEFAULT_TRAILING_ACTIVATION_PERCENT, 2, Math.max(2, takeProfitPercent - 1)).toFixed(2)
  );
  const trailingDistancePercent = Number(
    clamp(incomingExit?.trailingDistancePercent ?? DEFAULT_TRAILING_DISTANCE_PERCENT, 1, 100).toFixed(2)
  );
  const minimumLockedProfitPercent = Number(
    clamp(
      incomingExit?.minimumLockedProfitPercent ?? DEFAULT_MIN_LOCKED_PROFIT_PERCENT,
      1,
      Math.max(1, trailingActivationPercent - 0.5)
    ).toFixed(2)
  );

  return {
    ...raw,
    general: {
      ...raw.general,
      defaultDuration: validDur,
      defaultDurationUnit: 'minutes',
    },
    risk: {
      ...raw.risk,
      strictDurationCompliance: true,
    },
    trailingStop: {
      ...raw.trailingStop,
      enabled: false,
      profitLockEnabled: false,
      profitLockThresholdPercent: takeProfitPercent,
      profitLockSecuredPercent: 0,
    },
    earlyExit: {
      ...DEFAULT_EARLY_EXIT_POLICY,
      enabled: incomingExit?.enabled ?? true,
      autoExecute: incomingExit?.autoExecute ?? true,
      profitTargetEnabled: incomingExit?.profitTargetEnabled ?? true,
      profitTargetPercent: takeProfitPercent,
      takeProfitPercent,
      minTakeProfitPercent: minTp,
      maxTakeProfitPercent: maxTp,
      profitTrailingEnabled,
      trailingActivationPercent,
      trailingDistancePercent,
      minimumLockedProfitPercent,
      trailingPolicyVersion: TRAILING_POLICY_VERSION,
      profitProtectionEnabled: false,
      profitLockTriggerPercent: takeProfitPercent,
      profitProtectionDrawdownPercent: 0,
      trailingStopEnabled: false,
      reversalExitEnabled: false,
      signalDeteriorationEnabled: false,
      maxLossExitEnabled: false,
      timeDecayExitEnabled: false,
      strategyOverrides: {},
    },
    durationGovernance: mergeDurationGovernance(
      DEFAULT_DURATION_GOVERNANCE,
      raw.durationGovernance
    ),
  };
}

function loadStoredSettings(): TerminalSettings {
  if (typeof window === 'undefined') return sanitizeTerminalSettings(DEFAULT_TERMINAL_SETTINGS);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizeTerminalSettings(DEFAULT_TERMINAL_SETTINGS);
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return sanitizeTerminalSettings({
        ...DEFAULT_TERMINAL_SETTINGS,
        ...parsed,
        general: { ...DEFAULT_TERMINAL_SETTINGS.general, ...(parsed.general || {}) },
        risk: { ...DEFAULT_TERMINAL_SETTINGS.risk, ...(parsed.risk || {}) },
        trailingStop: { ...DEFAULT_TERMINAL_SETTINGS.trailingStop, ...(parsed.trailingStop || {}) },
        indicators: { ...DEFAULT_TERMINAL_SETTINGS.indicators, ...(parsed.indicators || {}) },
        ai: { ...DEFAULT_TERMINAL_SETTINGS.ai, ...(parsed.ai || {}) },
        audio: { ...DEFAULT_TERMINAL_SETTINGS.audio, ...(parsed.audio || {}) },
        connection: { ...DEFAULT_TERMINAL_SETTINGS.connection, ...(parsed.connection || {}) },
        interface: { ...DEFAULT_TERMINAL_SETTINGS.interface, ...(parsed.interface || {}) },
        earlyExit: { ...DEFAULT_EARLY_EXIT_POLICY, ...(parsed.earlyExit || {}) },
        durationGovernance: mergeDurationGovernance(
          DEFAULT_TERMINAL_SETTINGS.durationGovernance!,
          parsed.durationGovernance
        ),
        asire: {
          ...DEFAULT_ASIRE_POLICY,
          ...(parsed.asire || {}),
          weights: {
            ...DEFAULT_ASIRE_POLICY.weights,
            ...(parsed.asire?.weights || {}),
          },
        },
      });
    }
  } catch (e) {
    console.warn('Failed parsing stored terminal settings, falling back to defaults:', e);
  }
  return sanitizeTerminalSettings(DEFAULT_TERMINAL_SETTINGS);
}

export const TerminalSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<TerminalSettings>(loadStoredSettings);

  // Sync settings with runtime subsystems (sound, voice, derivWS)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {}

    // 1. Sync Audio & Voice Engines
    sound.setEnabled(settings.audio.soundEnabled);
    sound.setVolume((settings.audio.soundVolume ?? 80) / 100);
    voice.setEnabled(settings.audio.voiceEnabled);
    voice.setRateMultiplier(settings.audio.voiceRate);
    voice.setPitchMultiplier(settings.audio.voicePitch);
    if (typeof settings.audio.useNeuralTTS === 'boolean') {
      voice.setUseNeuralTTS(settings.audio.useNeuralTTS);
    }
    if (settings.audio.voicePersona && (AGENT_PERSONAS as any)[settings.audio.voicePersona]) {
      voice.setPersona(settings.audio.voicePersona as AgentVoicePersonaId, false);
    }

    // 1b. Sync Haptics & Reduced Motion accessibility preferences
    const reduced = settings.interface.reducedMotion === true || settings.interface.animationsEnabled === false;
    setHapticsConfig({
      enabled: settings.interface.hapticsEnabled !== false,
      reducedMotion: reduced,
    });
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('reduced-motion', reduced);
    }

    // 2. Sync Deriv App ID & Redirect URL safely without disrupting active OTP/volatile tokens
    const currentCreds = derivWS.getCredentials();
    if (
      (settings.connection.derivAppId && currentCreds.appId !== settings.connection.derivAppId) ||
      (settings.connection.derivRedirectUrl && currentCreds.redirectUrl !== settings.connection.derivRedirectUrl)
    ) {
      derivWS.setAppAndRedirect(
        settings.connection.derivAppId || currentCreds.appId,
        settings.connection.derivRedirectUrl || currentCreds.redirectUrl
      );
    }

    // 3. Synchronize Unified ConfigurationManager & Firebase Settings
    const unified = configurationManager.syncFromTerminalSettings(settings);
    const currentUid = auth.currentUser?.uid;
    if (currentUid) {
      void firebaseSyncManager.enqueueSync({
        uid: currentUid,
        collectionName: 'settings',
        docId: 'terminal_settings',
        data: {
          executionMode: unified.executionMode,
          activeStrategyVersion: unified.activeStrategyVersion,
          risk: unified.risk,
          earlyExit: unified.earlyExit,
          trailingStop: unified.trailingStop,
          durationGovernance: unified.durationGovernance,
          asire: unified.asire,
        },
        version: unified.revision,
        updatedAt: unified.updatedAt,
      }).catch(() => {});
    }
  }, [settings]);

  const updateSettings = useCallback((updates: Partial<TerminalSettings>) => {
    setSettings((prev) =>
      sanitizeTerminalSettings({
        ...prev,
        ...updates,
        updatedAt: new Date().toISOString(),
      })
    );
  }, []);

  const updateGeneral = useCallback((updates: Partial<TerminalSettings['general']>) => {
    setSettings((prev) =>
      sanitizeTerminalSettings({
        ...prev,
        general: { ...prev.general, ...updates },
        updatedAt: new Date().toISOString(),
      })
    );
  }, []);

  const updateRisk = useCallback((updates: Partial<TerminalSettings['risk']>) => {
    setSettings((prev) => ({
      ...prev,
      risk: { ...prev.risk, ...updates },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateTrailingStop = useCallback((updates: Partial<TerminalSettings['trailingStop']>) => {
    setSettings((prev) =>
      sanitizeTerminalSettings({
        ...prev,
        trailingStop: { ...prev.trailingStop, ...updates },
        updatedAt: new Date().toISOString(),
      })
    );
  }, []);

  const updateEarlyExit = useCallback((updates: Partial<EarlyExitPolicyConfig>) => {
    setSettings((prev) => {
      const baseExit = prev.earlyExit || DEFAULT_EARLY_EXIT_POLICY;
      const nextTakeProfit =
        typeof updates.takeProfitPercent === 'number'
          ? updates.takeProfitPercent
          : typeof updates.profitTargetPercent === 'number'
          ? updates.profitTargetPercent
          : baseExit.takeProfitPercent;
      return sanitizeTerminalSettings({
        ...prev,
        earlyExit: {
          ...baseExit,
          ...updates,
          takeProfitPercent: nextTakeProfit,
          profitTargetPercent: nextTakeProfit,
          trailingPolicyVersion: updates.trailingPolicyVersion ?? TRAILING_POLICY_VERSION,
        },
        updatedAt: new Date().toISOString(),
      });
    });
  }, []);

  const updateIndicators = useCallback((updates: Partial<TerminalSettings['indicators']>) => {
    setSettings((prev) => ({
      ...prev,
      indicators: { ...prev.indicators, ...updates },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateAI = useCallback((updates: Partial<TerminalSettings['ai']>) => {
    setSettings((prev) => ({
      ...prev,
      ai: { ...prev.ai, ...updates },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateAudio = useCallback((updates: Partial<TerminalSettings['audio']>) => {
    setSettings((prev) => ({
      ...prev,
      audio: { ...prev.audio, ...updates },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateConnection = useCallback((updates: Partial<TerminalSettings['connection']>) => {
    setSettings((prev) => ({
      ...prev,
      connection: { ...prev.connection, ...updates },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateInterface = useCallback((updates: Partial<TerminalSettings['interface']>) => {
    setSettings((prev) => ({
      ...prev,
      interface: { ...prev.interface, ...updates },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateDurationGovernance = useCallback((updates: Partial<DurationGovernancePolicy>) => {
    setSettings((prev) => ({
      ...prev,
      durationGovernance: mergeDurationGovernance(
        prev.durationGovernance || DEFAULT_TERMINAL_SETTINGS.durationGovernance!,
        updates
      ),
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const updateASIRE = useCallback((updates: Partial<ASIREPolicyConfig>) => {
    setSettings((prev) => ({
      ...prev,
      asire: {
        ...DEFAULT_ASIRE_POLICY,
        ...(prev.asire || {}),
        ...updates,
        weights: {
          ...DEFAULT_ASIRE_POLICY.weights,
          ...(prev.asire?.weights || {}),
          ...(updates.weights || {}),
        },
      },
      ai: {
        ...prev.ai,
        ...(typeof updates.enabled === 'boolean'
          ? { autonomousSymbolChange: updates.enabled }
          : {}),
        ...(typeof updates.cooldownSeconds === 'number'
          ? { rotationCooldownSeconds: updates.cooldownSeconds }
          : {}),
      },
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const resetToDefaults = useCallback(() => {
    setSettings({
      ...DEFAULT_TERMINAL_SETTINGS,
      updatedAt: new Date().toISOString(),
    });
    sound.play('toggle');
  }, []);

  const exportSettingsJSON = useCallback(() => {
    return JSON.stringify(settings, null, 2);
  }, [settings]);

  const importSettingsJSON = useCallback((jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object') {
        return { success: false, error: 'Parsed JSON is not an object.' };
      }
      setSettings((prev) =>
        sanitizeTerminalSettings({
          ...prev,
          ...parsed,
          general: { ...prev.general, ...(parsed.general || {}) },
          risk: { ...prev.risk, ...(parsed.risk || {}) },
          trailingStop: { ...prev.trailingStop, ...(parsed.trailingStop || {}) },
          indicators: { ...prev.indicators, ...(parsed.indicators || {}) },
          ai: { ...prev.ai, ...(parsed.ai || {}) },
          audio: { ...prev.audio, ...(parsed.audio || {}) },
          connection: { ...prev.connection, ...(parsed.connection || {}) },
          interface: { ...prev.interface, ...(parsed.interface || {}) },
          durationGovernance: mergeDurationGovernance(
            prev.durationGovernance || DEFAULT_TERMINAL_SETTINGS.durationGovernance!,
            parsed.durationGovernance
          ),
          updatedAt: new Date().toISOString(),
        })
      );
      sound.play('win');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Invalid JSON format' };
    }
  }, []);

  return (
    <TerminalSettingsContext.Provider
      value={{
        settings,
        updateSettings,
        updateGeneral,
        updateRisk,
        updateTrailingStop,
        updateEarlyExit,
        updateIndicators,
        updateAI,
        updateAudio,
        updateConnection,
        updateInterface,
        updateDurationGovernance,
        updateASIRE,
        resetToDefaults,
        exportSettingsJSON,
        importSettingsJSON,
      }}
    >
      {children}
    </TerminalSettingsContext.Provider>
  );
};

export const useTerminalSettings = (): TerminalSettingsContextType => {
  const context = useContext(TerminalSettingsContext);
  if (!context) {
    throw new Error('useTerminalSettings must be used within a TerminalSettingsProvider');
  }
  return context;
};
