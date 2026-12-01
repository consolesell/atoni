import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  TrendingUp,
  ShieldCheck,
  Mic,
  ChevronRight,
  ChevronLeft,
  X,
  CheckCircle2,
  Cpu,
  Layers,
  Zap,
} from 'lucide-react';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';

interface OnboardingTourModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface TourStep {
  title: string;
  badge: string;
  icon: React.ReactNode;
  description: string;
  keyFeatures: string[];
  actionHint: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Real-Time Terminal & Deriv Data Streams',
    badge: 'Step 1 of 5 · Terminal Ingestion',
    icon: <TrendingUp className="w-8 h-8 text-cyan-400" />,
    description:
      'SBAtomic 4.1 connects directly to Deriv WebSockets for live tick ingestion across synthetic and forex instruments with reconnect resilience and heartbeat telemetry.',
    keyFeatures: [
      'Live spot ticks and candlestick aggregation',
      'Dual Deriv Demo (VRTC) and Real (CR) account switching',
      'Continuous connection freshness and latency visibility',
    ],
    actionHint: 'Use the top header or Cmd/Ctrl+K command palette to switch symbols or inspect connection status.',
  },
  {
    title: 'Interactive Chart, HTF Overlays & Agent Votes',
    badge: 'Step 2 of 5 · Charting Suite',
    icon: <Layers className="w-8 h-8 text-purple-400" />,
    description:
      'High-responsiveness canvas charting with Multi-Timeframe EMA200 corridors, Side Volume Profile (POC), and agent decision overlays.',
    keyFeatures: [
      'Interactive Agent-Vote annotations on live candles',
      'Persistent chart drawings synced across sessions',
      'Clean responsive layout tuned for mobile and desktop',
    ],
    actionHint: 'Use the chart toolbar to toggle indicators, drawing tools, or expand to fullscreen workspace.',
  },
  {
    title: 'Autonomous Blackbox Hub & 3D Spatial Core',
    badge: 'Step 3 of 5 · Spatial Intelligence',
    icon: <Cpu className="w-8 h-8 text-blue-400" />,
    description:
      'The Blackbox Intelligence Hub coordinates autonomous execution governance, ASIRE symbol rotation, and interactive 3D telemetry visualization.',
    keyFeatures: [
      'Phase-space visualization reacting to live market volatility',
      'Unified ExecutionController & ACDE duration validation',
      'Weighted multi-agent consensus scoring',
    ],
    actionHint: 'Open the Blackbox tab to inspect live ASIRE rankings, Martingale gates, and Early-Exit defense.',
  },
  {
    title: 'Dynamic Kelly Sizing & Drawdown Shield',
    badge: 'Step 4 of 5 · Risk Defense',
    icon: <ShieldCheck className="w-8 h-8 text-emerald-400" />,
    description:
      'Capital defense combines Half/Quarter-Kelly stake sizing with daily loss ceilings, consecutive-loss cooldowns, and trailing profit locks.',
    keyFeatures: [
      'Kelly Criterion stake sizing calibrated to realized session stats',
      'Session drawdown circuit breaker halting autonomous entries',
      'ASIRE correlation-aware symbol rotation & quarantine rules',
    ],
    actionHint: 'Adjust stake, trailing stop, and drawdown bounds anytime in the 8-category Settings Hub.',
  },
  {
    title: 'AI Copilot Streaming & Hands-Free Voice Control',
    badge: 'Step 5 of 5 · Copilot & Voice',
    icon: <Mic className="w-8 h-8 text-amber-400" />,
    description:
      'Collaborate with SBAgent via streaming quant audits and optional voice-command triggers from the floating HUD.',
    keyFeatures: [
      'Streaming Copilot explanations & structured risk audits',
      'Spoken or typed commands: "Open Rise", "Target 10 mins", "Start Bot"',
      'Customizable voice persona, speech cadence, and haptic feedback',
    ],
    actionHint: 'Tap SBAgent AI in the bottom corner or press Cmd/Ctrl+K to navigate rapidly.',
  },
];

export const OnboardingTourModal: React.FC<OnboardingTourModalProps> = ({ isOpen, onClose }) => {
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const step = TOUR_STEPS[currentStep];
  const isFirst = currentStep === 0;
  const isLast = currentStep === TOUR_STEPS.length - 1;

  const handleNext = () => {
    triggerHaptic('selection');
    sound.play('click');
    if (isLast) {
      onClose();
    } else {
      setCurrentStep((prev) => prev + 1);
    }
  };

  const handlePrev = () => {
    triggerHaptic('selection');
    sound.play('click');
    if (!isFirst) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="SBAtomic 4.1 Interactive Tour"
    >
      <div
        className="relative w-full max-w-2xl surface-card border border-theme shadow-2xl rounded-2xl flex flex-col text-theme-primary overflow-hidden max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="p-4 border-b border-theme flex items-center justify-between surface-elevated gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-slate-950 shrink-0">
              <Sparkles className="w-4 h-4 fill-current" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-theme-primary font-sans truncate">
                SBAtomic 4.1 Interactive Tour
              </h2>
              <span className="text-[10px] font-mono text-cyan-400 block truncate">{step.badge}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              sound.play('click');
              onClose();
            }}
            aria-label="Close Tour"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary surface-muted border border-theme rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Body */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          <div className="flex items-start gap-4">
            <div className="p-3 surface-muted border border-theme rounded-2xl shrink-0">
              {step.icon}
            </div>
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-base font-bold text-theme-primary font-sans">{step.title}</h3>
              <p className="text-xs text-theme-secondary font-sans leading-relaxed">
                {step.description}
              </p>
            </div>
          </div>

          <div className="surface-muted p-4 rounded-xl border border-theme space-y-2">
            <div className="text-[11px] font-mono font-bold text-theme-secondary uppercase tracking-wider">
              Key Capabilities
            </div>
            <ul className="space-y-1.5">
              {step.keyFeatures.map((feat, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-theme-secondary font-sans">
                  <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-3 bg-cyan-500/10 border border-cyan-500/30 rounded-xl text-xs text-cyan-300 font-mono flex items-center gap-2">
            <Zap className="w-4 h-4 shrink-0 text-cyan-400" />
            <span>{step.actionHint}</span>
          </div>

          {/* Step Indicators */}
          <div className="flex items-center justify-center gap-1.5 pt-1">
            {TOUR_STEPS.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setCurrentStep(i)}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  currentStep === i ? 'w-8 bg-cyan-400' : 'w-2.5 bg-slate-600 hover:bg-slate-500'
                }`}
                aria-label={`Go to step ${i + 1}`}
              />
            ))}
          </div>
        </div>

        {/* Footer Navigation */}
        <div className="p-4 surface-elevated border-t border-theme flex items-center justify-between gap-3 pb-safe">
          <button
            type="button"
            onClick={handlePrev}
            disabled={isFirst}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-theme surface-muted text-theme-secondary text-xs font-mono font-semibold flex items-center gap-1.5 hover:text-theme-primary disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          <button
            type="button"
            onClick={handleNext}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 text-xs font-bold font-mono flex items-center gap-2 shadow-lg shadow-cyan-500/20 transition-all cursor-pointer"
          >
            <span>{isLast ? 'Finish Tour' : 'Next Step'}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
