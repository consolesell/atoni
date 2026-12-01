import { hostDeviceInfo, hostHaptic, HostHapticStyle, isNativeHost } from './nativeHost';

export type HapticStyle = HostHapticStyle;

let hapticsEnabledConfig = true;
let reducedMotionConfig = false;

const WEB_VIBRATION_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 10,
  medium: 18,
  selection: 8,
  success: [12, 35, 18],
  error: [25, 40, 25, 40, 30],
};

export function setHapticsConfig(config: { enabled?: boolean; reducedMotion?: boolean }): void {
  if (typeof config.enabled === 'boolean') {
    hapticsEnabledConfig = config.enabled;
  }
  if (typeof config.reducedMotion === 'boolean') {
    reducedMotionConfig = config.reducedMotion;
  }
}

export function isHapticsEnabled(): boolean {
  if (!hapticsEnabledConfig || reducedMotionConfig) return false;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  const hostInfo = hostDeviceInfo();
  if (hostInfo && (hostInfo.haptics === false || hostInfo.reducedMotion === true)) {
    return false;
  }
  return true;
}

/**
 * Triggers native Android WebView haptics when hosted natively, falling back to
 * Web Vibration API on supported Android mobile browsers. Never throws.
 */
export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (!isHapticsEnabled()) return;

  if (isNativeHost()) {
    hostHaptic(style);
    return;
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(WEB_VIBRATION_PATTERNS[style] ?? 12);
    } catch {
      // Ignore browser blocks prior to user gesture
    }
  }
}
