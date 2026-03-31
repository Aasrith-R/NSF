import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import * as Speech from 'expo-speech';

import { AccessibleText as Text } from '@/components/accessible-text';
import { useAccessibilitySettings } from '@/context/accessibility-settings';
import { Coordinate, SavedPath, getPathById } from '@/services/path-storage';
import {
  startLocationTracking,
  getCurrentLocation,
  metersToFeet,
  distanceBetween,
} from '@/services/location-service';
import {
  buildRoute,
  computeNavState,
  NavState,
} from '@/services/navigation-engine';

export default function NavigateScreen() {
  const router = useRouter();
  const { pathId } = useLocalSearchParams<{ pathId: string }>();
  const { highContrast } = useAccessibilitySettings();

  const [path, setPath] = useState<SavedPath | null>(null);
  const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(null);
  const [navState, setNavState] = useState<NavState | null>(null);
  const [route, setRoute] = useState<Coordinate[]>([]);
  const [lastSpoken, setLastSpoken] = useState('');
  const waypointIndexRef = useRef(0);
  const trackerRef = useRef<{ stop: () => void } | null>(null);

  const speak = useCallback((text: string, force?: boolean) => {
    if (!text) return;
    if (text === lastSpoken && !force) return;
    Speech.stop();
    Speech.speak(text, {
      language: 'en-US',
      rate: 1.0,
      pitch: 1.0,
    });
    setLastSpoken(text);
  }, [lastSpoken]);

  // Load path data
  useEffect(() => {
    if (!pathId) return;
    (async () => {
      const p = await getPathById(pathId);
      if (p) {
        setPath(p);
        const r = buildRoute(p.start, p.end, p.waypoints);
        setRoute(r);
        speak(`Starting navigation for "${p.name}".`, true);
      }
    })();
  }, [pathId]);

  // Start GPS tracking
  useEffect(() => {
    (async () => {
      const loc = await getCurrentLocation();
      if (loc) setCurrentLocation(loc);
    })();

    const tracker = startLocationTracking((coord) => {
      setCurrentLocation(coord);
    }, 2000);
    trackerRef.current = tracker;

    return () => {
      tracker.stop();
    };
  }, []);

  // Compute nav state on each location update
  useEffect(() => {
    if (!currentLocation || route.length === 0) return;

    const state = computeNavState(currentLocation, route, waypointIndexRef.current);
    waypointIndexRef.current = state.currentWaypointIndex;
    setNavState(state);

    // Speak the instruction
    if (state.arrived) {
      speak('You have arrived at your destination.', true);
    } else {
      speak(state.instruction.spokenText);
    }
  }, [currentLocation, route]);

  const handleStop = () => {
    trackerRef.current?.stop();
    Speech.stop();
    speak('Navigation stopped.', true);
    setTimeout(() => router.back(), 800);
  };

  const handleRepeat = () => {
    if (navState) {
      speak(navState.instruction.spokenText, true);
    }
  };

  const progressPercent = navState ? Math.round(navState.progress * 100) : 0;

  return (
    <SafeAreaView style={[styles.safe, highContrast && styles.safeContrast]}>
      <StatusBar style="light" />
      {!highContrast && <View style={styles.glowOne} />}

      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={handleStop}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Stop navigation"
          >
            <Ionicons name="close" size={22} color="#FCA5A5" />
          </TouchableOpacity>
          <Text style={styles.appName}>
            {path ? path.name : 'Navigation'}
          </Text>
          <Text style={styles.headerSubtitle}>Turn-by-turn guidance active</Text>
        </View>

        {/* Main Instruction */}
        <View style={styles.instructionCard}>
          <LinearGradient
            colors={
              highContrast
                ? ['#000000', '#000000']
                : navState?.arrived
                  ? ['#065F46', '#0F172A']
                  : ['#1E3A5F', '#0F172A']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.instructionGradient, highContrast && styles.cardContrast]}
          >
            {navState?.arrived ? (
              <View style={styles.arrivedContainer}>
                <Ionicons name="checkmark-circle" size={56} color="#6EE7B7" />
                <Text style={styles.arrivedText}>You have arrived!</Text>
                <Text style={styles.arrivedSub}>
                  {path?.name ?? 'Destination reached'}
                </Text>
              </View>
            ) : navState ? (
              <>
                <Text style={styles.directionLabel}>
                  {navState.instruction.direction.toUpperCase()}
                </Text>
                <Text style={styles.instructionText}>
                  {navState.instruction.spokenText}
                </Text>
                <View style={styles.metricsRow}>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>
                      {navState.instruction.distanceFeet}
                    </Text>
                    <Text style={styles.metricLabel}>feet</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>
                      {navState.instruction.distanceSteps}
                    </Text>
                    <Text style={styles.metricLabel}>steps</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>
                      {navState.distanceToEndFeet}
                    </Text>
                    <Text style={styles.metricLabel}>ft to end</Text>
                  </View>
                </View>
              </>
            ) : (
              <Text style={styles.loadingText}>Acquiring GPS signal...</Text>
            )}
          </LinearGradient>
        </View>

        {/* Progress Bar */}
        <View style={[styles.progressCard, highContrast && styles.cardContrast]}>
          <View style={styles.progressHeader}>
            <Text style={styles.progressLabel}>Progress</Text>
            <Text style={styles.progressPercent}>{progressPercent}%</Text>
          </View>
          <View style={styles.progressBarBg}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${progressPercent}%` },
                navState?.arrived && styles.progressBarComplete,
              ]}
            />
          </View>
          {path && currentLocation && (
            <View style={styles.progressStats}>
              <Text style={styles.progressStatText}>
                Start: {metersToFeet(distanceBetween(currentLocation, path.start))} ft away
              </Text>
              <Text style={styles.progressStatText}>
                End: {navState ? navState.distanceToEndFeet : '...'} ft
              </Text>
            </View>
          )}
        </View>

        {/* Location Info */}
        {currentLocation && (
          <View style={[styles.locationCard, highContrast && styles.cardContrast]}>
            <View style={styles.locationRow}>
              <Ionicons name="location" size={16} color="#6EE7B7" />
              <Text style={styles.locationText}>
                {currentLocation.latitude.toFixed(6)}, {currentLocation.longitude.toFixed(6)}
              </Text>
            </View>
          </View>
        )}

        {/* Spacer */}
        <View style={{ flex: 1 }} />

        {/* Controls */}
        <View style={styles.controlsRow}>
          <TouchableOpacity
            style={[styles.secondaryButton, highContrast && styles.secondaryButtonContrast]}
            onPress={handleRepeat}
            accessibilityRole="button"
            accessibilityLabel="Repeat last instruction"
          >
            <Ionicons name="volume-high" size={20} color="#E5E7EB" style={{ marginRight: 6 }} />
            <Text style={styles.secondaryButtonText}>Repeat</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.stopButton, highContrast && styles.stopButtonContrast]}
            onPress={handleStop}
            accessibilityRole="button"
            accessibilityLabel="Stop navigation"
          >
            <Ionicons name="stop-circle" size={20} color="#FDF4FF" style={{ marginRight: 6 }} />
            <Text style={styles.stopButtonText}>Stop Navigation</Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#010314',
  },
  safeContrast: {
    backgroundColor: '#000000',
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 12 : 0,
    paddingBottom: Platform.OS === 'android' ? 20 : 12,
  },
  glowOne: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(16,185,129,0.2)',
    top: -80,
    left: -60,
    opacity: 0.4,
  },
  header: {
    marginTop: 8,
    marginBottom: 16,
    paddingRight: 44,
  },
  backButton: {
    position: 'absolute',
    right: 0,
    top: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(252,165,165,0.4)',
    backgroundColor: 'rgba(15,23,42,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appName: {
    fontSize: 22,
    fontWeight: '700',
    color: '#E5E7EB',
  },
  headerSubtitle: {
    marginTop: 4,
    fontSize: 14,
    color: '#6EE7B7',
  },
  instructionCard: {
    marginBottom: 14,
  },
  instructionGradient: {
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
    minHeight: 180,
    justifyContent: 'center',
  },
  cardContrast: {
    borderColor: '#FFFFFF',
  },
  directionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#6EE7B7',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  instructionText: {
    fontSize: 22,
    fontWeight: '600',
    color: '#F8FAFC',
    lineHeight: 30,
  },
  metricsRow: {
    flexDirection: 'row',
    marginTop: 20,
    gap: 16,
  },
  metric: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 22,
    fontWeight: '700',
    color: '#F1F5F9',
  },
  metricLabel: {
    fontSize: 11,
    color: '#94A3B8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 2,
  },
  arrivedContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  arrivedText: {
    fontSize: 24,
    fontWeight: '700',
    color: '#6EE7B7',
    marginTop: 12,
  },
  arrivedSub: {
    fontSize: 15,
    color: '#D1FAE5',
    marginTop: 4,
  },
  loadingText: {
    fontSize: 16,
    color: '#94A3B8',
    textAlign: 'center',
  },
  progressCard: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: 'rgba(4,6,24,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(17,24,39,0.8)',
    marginBottom: 12,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  progressLabel: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: '#94A3B8',
  },
  progressPercent: {
    fontSize: 14,
    fontWeight: '700',
    color: '#6EE7B7',
  },
  progressBarBg: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  progressBarComplete: {
    backgroundColor: '#6EE7B7',
  },
  progressStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  progressStatText: {
    fontSize: 12,
    color: '#6B7280',
  },
  locationCard: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(4,6,24,0.6)',
    borderWidth: 1,
    borderColor: 'rgba(17,24,39,0.6)',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  locationText: {
    fontSize: 12,
    color: '#6B7280',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  controlsRow: {
    flexDirection: 'row',
    columnGap: 10,
    marginTop: 12,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.35)',
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonContrast: {
    borderColor: '#FFFFFF',
  },
  secondaryButtonText: {
    color: '#E5E7EB',
    fontSize: 14,
    fontWeight: '600',
  },
  stopButton: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#991B1B',
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  stopButtonContrast: {
    borderColor: '#FFFFFF',
  },
  stopButtonText: {
    color: '#FDF4FF',
    fontSize: 14,
    fontWeight: '700',
  },
});
