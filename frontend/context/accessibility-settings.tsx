import React, { createContext, useContext, useMemo, useState } from 'react';

type FontSizePreset = 'small' | 'default' | 'large';

type AccessibilitySettingsContextValue = {
  highContrast: boolean;
  fontSizePreset: FontSizePreset;
  fontScale: number;
  setHighContrast: (value: boolean) => void;
  setFontSizePreset: (preset: FontSizePreset) => void;
};

const FONT_SCALE_BY_PRESET: Record<FontSizePreset, number> = {
  small: 0.9,
  default: 1,
  large: 1.2,
};

const AccessibilitySettingsContext = createContext<AccessibilitySettingsContextValue | undefined>(
  undefined
);

export function AccessibilitySettingsProvider({ children }: { children: React.ReactNode }) {
  const [highContrast, setHighContrast] = useState(false);
  const [fontSizePreset, setFontSizePreset] = useState<FontSizePreset>('default');

  const value = useMemo(
    () => ({
      highContrast,
      fontSizePreset,
      fontScale: FONT_SCALE_BY_PRESET[fontSizePreset],
      setHighContrast,
      setFontSizePreset,
    }),
    [fontSizePreset, highContrast]
  );

  return (
    <AccessibilitySettingsContext.Provider value={value}>
      {children}
    </AccessibilitySettingsContext.Provider>
  );
}

export function useAccessibilitySettings() {
  const context = useContext(AccessibilitySettingsContext);
  if (!context) {
    throw new Error('useAccessibilitySettings must be used within AccessibilitySettingsProvider');
  }
  return context;
}

export type { FontSizePreset };
