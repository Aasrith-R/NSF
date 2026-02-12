import React from 'react';
import { StyleSheet, Text as RNText, TextProps } from 'react-native';

import { useAccessibilitySettings } from '@/context/accessibility-settings';

export function AccessibleText({ style, ...props }: TextProps) {
  const { fontScale, highContrast } = useAccessibilitySettings();
  const flattenedStyle = StyleSheet.flatten(style);
  const hasNumericFontSize = typeof flattenedStyle?.fontSize === 'number';

  return (
    <RNText
      {...props}
      style={[
        style,
        hasNumericFontSize ? { fontSize: flattenedStyle.fontSize * fontScale } : null,
        highContrast ? { color: '#FFFFFF' } : null,
      ]}
    />
  );
}
