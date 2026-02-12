import React from 'react';
import { SafeAreaView, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';

import { AccessibleText as Text } from '@/components/accessible-text';
import {
  FontSizePreset,
  useAccessibilitySettings,
} from '@/context/accessibility-settings';

const FONT_OPTIONS: { key: FontSizePreset; label: string }[] = [
  { key: 'small', label: 'Small' },
  { key: 'default', label: 'Default' },
  { key: 'large', label: 'Large' },
];

export default function SettingsScreen() {
  const { highContrast, fontSizePreset, setFontSizePreset, setHighContrast } =
    useAccessibilitySettings();

  return (
    <SafeAreaView style={[styles.safe, highContrast && styles.safeContrast]}>
      <View style={styles.container}>
        <Text style={styles.title}>Accessibility Settings</Text>
        <Text style={styles.subtitle}>Adjust contrast and text size for readability.</Text>

        <View style={[styles.card, highContrast && styles.cardContrast]}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.label}>High contrast mode</Text>
              <Text style={styles.helper}>Use stronger contrast for text and interface colors.</Text>
            </View>
            <Switch
              value={highContrast}
              onValueChange={setHighContrast}
              thumbColor={highContrast ? '#FFFFFF' : '#E5E7EB'}
              trackColor={{ false: '#64748B', true: '#2563EB' }}
            />
          </View>
        </View>

        <View style={[styles.card, highContrast && styles.cardContrast]}>
          <Text style={styles.label}>Font size</Text>
          <View style={styles.fontRow}>
            {FONT_OPTIONS.map((option) => {
              const isActive = option.key === fontSizePreset;
              return (
                <TouchableOpacity
                  key={option.key}
                  style={[
                    styles.fontOption,
                    highContrast && styles.fontOptionContrast,
                    isActive && styles.fontOptionActive,
                  ]}
                  onPress={() => setFontSizePreset(option.key)}
                >
                  <Text style={[styles.fontOptionText, isActive && styles.fontOptionTextActive]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#020617',
  },
  safeContrast: {
    backgroundColor: '#000000',
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  subtitle: {
    fontSize: 14,
    color: '#94A3B8',
  },
  card: {
    backgroundColor: 'rgba(15,23,42,0.8)',
    borderColor: 'rgba(148,163,184,0.2)',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  cardContrast: {
    backgroundColor: '#000000',
    borderColor: '#FFFFFF',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  rowText: {
    flex: 1,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#E2E8F0',
  },
  helper: {
    marginTop: 4,
    fontSize: 13,
    color: '#94A3B8',
  },
  fontRow: {
    marginTop: 12,
    flexDirection: 'row',
    columnGap: 10,
  },
  fontOption: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fontOptionContrast: {
    borderColor: '#FFFFFF',
  },
  fontOptionActive: {
    backgroundColor: '#1D4ED8',
    borderColor: '#1D4ED8',
  },
  fontOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#E2E8F0',
  },
  fontOptionTextActive: {
    color: '#FFFFFF',
  },
});
