import { useCallback, useEffect, useState } from 'react';

export type TerminalPanelId =
  | 'positions'
  | 'autonomy'
  | 'aiPrediction'
  | 'multiAgent'
  | 'autoBot'
  | 'sniper';

export type WorkspaceDensity = 'comfortable' | 'compact';

export interface TerminalPanelMeta {
  id: TerminalPanelId;
  label: string;
  description: string;
  critical?: boolean;
}

export const TERMINAL_PANEL_REGISTRY: TerminalPanelMeta[] = [
  {
    id: 'positions',
    label: 'Positions & History',
    description: 'Active contracts, early-sell controls, and full execution history',
    critical: true,
  },
  {
    id: 'autonomy',
    label: 'Autonomy & Safeguards',
    description: 'Execution authority state, active blocks, and chronological action log',
  },
  {
    id: 'aiPrediction',
    label: 'AI Market Synthesis',
    description: 'Advisory model outlook, rationale, and signal invalidation triggers',
  },
  {
    id: 'multiAgent',
    label: 'Multi-Agent Matrix',
    description: 'Specialist agent directional votes and weighted consensus score',
  },
  {
    id: 'autoBot',
    label: 'Auto-Trader Engine',
    description: 'Autonomous loop telemetry, safeguard counters, and execution logs',
  },
  {
    id: 'sniper',
    label: 'Sniper Confluence',
    description: 'Micro-confluence triggers, entry filters, and sensitivity thresholds',
  },
];

export interface TerminalLayoutState {
  panelOrder: TerminalPanelId[];
  hiddenPanels: TerminalPanelId[];
  collapsedPanels: TerminalPanelId[];
  density: WorkspaceDensity;
}

const STORAGE_KEY = 'sbatomic_terminal_layout_v1';

export const DEFAULT_TERMINAL_LAYOUT: TerminalLayoutState = {
  panelOrder: ['positions', 'autonomy', 'aiPrediction', 'multiAgent', 'autoBot', 'sniper'],
  hiddenPanels: [],
  collapsedPanels: [],
  density: 'comfortable',
};

function sanitizeLayout(raw: Partial<TerminalLayoutState> | null | undefined): TerminalLayoutState {
  const validIds = new Set<TerminalPanelId>(DEFAULT_TERMINAL_LAYOUT.panelOrder);
  const incomingOrder = Array.isArray(raw?.panelOrder)
    ? raw!.panelOrder.filter((id): id is TerminalPanelId => validIds.has(id))
    : [];
  const missingOrder = DEFAULT_TERMINAL_LAYOUT.panelOrder.filter((id) => !incomingOrder.includes(id));

  return {
    panelOrder: [...incomingOrder, ...missingOrder],
    hiddenPanels: Array.isArray(raw?.hiddenPanels)
      ? raw!.hiddenPanels.filter((id): id is TerminalPanelId => validIds.has(id) && id !== 'positions')
      : [],
    collapsedPanels: Array.isArray(raw?.collapsedPanels)
      ? raw!.collapsedPanels.filter((id): id is TerminalPanelId => validIds.has(id))
      : [],
    density: raw?.density === 'compact' ? 'compact' : 'comfortable',
  };
}

export function loadTerminalLayout(): TerminalLayoutState {
  if (typeof window === 'undefined') return DEFAULT_TERMINAL_LAYOUT;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_TERMINAL_LAYOUT;
    return sanitizeLayout(JSON.parse(raw));
  } catch {
    return DEFAULT_TERMINAL_LAYOUT;
  }
}

export function useTerminalLayout() {
  const [layout, setLayout] = useState<TerminalLayoutState>(loadTerminalLayout);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore quota errors
    }
  }, [layout]);

  const togglePanelVisibility = useCallback((id: TerminalPanelId) => {
    if (id === 'positions') return; // Positions & safety state remain accessible
    setLayout((prev) => {
      const hidden = prev.hiddenPanels.includes(id)
        ? prev.hiddenPanels.filter((p) => p !== id)
        : [...prev.hiddenPanels, id];
      return { ...prev, hiddenPanels: hidden };
    });
  }, []);

  const togglePanelCollapsed = useCallback((id: TerminalPanelId) => {
    setLayout((prev) => {
      const collapsed = prev.collapsedPanels.includes(id)
        ? prev.collapsedPanels.filter((p) => p !== id)
        : [...prev.collapsedPanels, id];
      return { ...prev, collapsedPanels: collapsed };
    });
  }, []);

  const movePanel = useCallback((id: TerminalPanelId, direction: -1 | 1) => {
    setLayout((prev) => {
      const idx = prev.panelOrder.indexOf(id);
      if (idx === -1) return prev;
      const nextIdx = idx + direction;
      if (nextIdx < 0 || nextIdx >= prev.panelOrder.length) return prev;
      const nextOrder = [...prev.panelOrder];
      const [moved] = nextOrder.splice(idx, 1);
      nextOrder.splice(nextIdx, 0, moved);
      return { ...prev, panelOrder: nextOrder };
    });
  }, []);

  const setDensity = useCallback((density: WorkspaceDensity) => {
    setLayout((prev) => ({ ...prev, density }));
  }, []);

  const resetLayout = useCallback(() => {
    setLayout(DEFAULT_TERMINAL_LAYOUT);
  }, []);

  return {
    layout,
    togglePanelVisibility,
    togglePanelCollapsed,
    movePanel,
    setDensity,
    resetLayout,
  };
}
