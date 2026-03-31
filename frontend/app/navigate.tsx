import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { CameraView, useCameraPermissions } from 'expo-camera';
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
import { NAV_DETECT_URL } from '../config';

type ObstacleState = {
  detected: boolean;
  alertText: string;
  objects: Array<{ label: string; distance: number; direction: string; risk: string }>;
};

export default function NavigateScreen() {
  const router = useRouter();
  const { pathId } = useLocalSearchParams<{ pathId: string }>();
  const { highContrast } = useAccessibilitySettings();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  // Path & GPS state
  const [path, setPath] = useState<SavedPath | null>(null);
  const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(null);
  const [navState, setNavState] = useState<NavState | null>(null);
  const [route, setRoute] = useState<Coordinate[]>([]);
  const waypointIndexRef = useRef(0);
  const trackerRef = useRef<{ stop: () => void } | null>(null);

  // Camera & obstacle state
  const cameraRef = useRef<CameraView | null>(null);
  const [obstacle, setObstacle] = useState<ObstacleState>({
    detected: false,
    alertText: '',
    objects: [],
  });
  const [scanning, setScanning] = useState(false);
  const detectionLoopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSendingRef = useRef(false);

  // TTS state
  const lastSpokenRef = useRef('');
  const speakQueueRef = useRef<'gps' | 'obstacle'>('gps');

  const speak = useCallback((text: string, priority: 'gps' | 'obstacle', force?: boolean) => {
    if (!text) return;
    // Obstacle alerts always override GPS; GPS only speaks if no obstacle is active
    if (priority === 'gps' && speakQueueRef.current === 'obstacle' && !force) return;
    if (text === lastSpokenRef.current && !force) return;

    Speech.stop();
    const isUrgent = priority === 'obstacle';
    Speech.speak(text, {
      language: 'en-US',
      rate: isUrgent ? 1.15 : 1.0,
      pitch: isUrgent ? 1.05 : 1.0,
    });
    lastSpokenRef.current = text;
    speakQueueRef.current = priority;
  }, []);

  // Request camera permission on mount
  useEffect(() => {
    if (!cameraPermission?.granted) {
      requestCameraPermission();
    }
  }, [cameraPermission]);

  // Load path data
  useEffect(() => {
    if (!pathId) return;
    (async () => {
      const p = await getPathById(pathId);
      if (p) {
        setPath(p);
        const r = buildRoute(p.start, p.end, p.waypoints);
        setRoute(r);
        speak(`Starting navigation for "${p.name}". Camera scanning for obstacles.`, 'gps', true);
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

    // Only speak GPS instruction if no obstacle is blocking
    if (state.arrived) {
      speak('You have arrived at your destination.', 'gps', true);
    } else if (!obstacle.detected) {
      speak(state.instruction.spokenText, 'gps');
    }
  }, [currentLocation, route, obstacle.detected]);

  // --- Camera obstacle detection loop ---
  const captureAndDetect = useCallback(async () => {
    if (!cameraRef.current || isSendingRef.current || !navState) return;

    isSendingRef.current = true;
    setScanning(true);

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.6,
        skipProcessing: true,
      });

      const formData = new FormData();
      formData.append('file', {
        uri: photo.uri,
        name: 'nav_frame.jpg',
        type: 'image/jpeg',
      } as any);

      // Send GPS context to backend
      const url = `${NAV_DETECT_URL}?nav_direction=${encodeURIComponent(
        navState.instruction.direction,
      )}&nav_distance_ft=${navState.instruction.distanceFeet}`;

      const response = await fetch(url, {
        method: 'POST',
        body: formData,
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (!response.ok) throw new Error(`Server error: ${response.status}`);

      const json = await response.json();
      const hasObstacle = json.obstacle_detected === true;

      setObstacle({
        detected: hasObstacle,
        alertText: json.alert_text ?? '',
        objects: json.objects ?? [],
      });

      if (hasObstacle) {
        speak(json.alert_text, 'obstacle', true);
      } else {
        // Obstacle cleared — resume GPS voice
        speakQueueRef.current = 'gps';
      }
    } catch (err) {
      console.error('Nav detection error:', err);
    } finally {
      isSendingRef.current = false;
      setScanning(false);
    }
  }, [navState, speak]);

  // Detection loop: run every 1.5s while navigating
  useEffect(() => {
    if (!cameraPermission?.granted || !navState || navState.arrived) {
      if (detectionLoopRef.current) {
        clearTimeout(detectionLoopRef.current);
        detectionLoopRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const runCycle = async () => {
      if (cancelled) return;
      await captureAndDetect();
      if (cancelled) return;
      detectionLoopRef.current = setTimeout(runCycle, 1500);
    };

    runCycle();

    return () => {
      cancelled = true;
      if (detectionLoopRef.current) {
        clearTimeout(detectionLoopRef.current);
        detectionLoopRef.current = null;
      }
    };
  }, [cameraPermission?.granted, navState?.arrived, captureAndDetect]);

  // --- Handlers ---
  const handleStop = () => {
    trackerRef.current?.stop();
    if (detectionLoopRef.current) clearTimeout(detectionLoopRef.current);
    Speech.stop();
    speak('Navigation stopped.', 'gps', true);
    setTimeout(() => router.back(), 800);
  };

  const handleRepeat = () => {
    if (obstacle.detected && obstacle.alertText) {
      speak(obstacle.alertText, 'obstacle', true);
    } else if (navState) {
      speak(navState.instruction.spokenText, 'gps', true);
    }
  };

  const progressPercent = navState ? Math.round(navState.progress * 100) : 0;
  const dangerObjects = obstacle.objects.filter((o) => o.risk === 'danger');
  const cautionObjects = obstacle.objects.filter((o) => o.risk === 'caution');

  // Gradient colors based on state
  const getInstructionColors = (): [string, string] => {
    if (highContrast) return ['#000000', '#000000'];
    if (navState?.arrived) return ['#065F46', '#0F172A'];
    if (obstacle.detected && dangerObjects.length > 0) return ['#7F1D1D', '#0F172A'];
    if (obstacle.detected) return ['#78350F', '#0F172A'];
    return ['#1E3A5F', '#0F172A'];
  };

  return (
    <SafeAreaView style={[styles.safe, highContrast && styles.safeContrast]}>
      <StatusBar style="light" />
      {!highContrast && <View style={[styles.glowOne, obstacle.detected && styles.glowDanger]} />}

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
          <Text style={styles.headerSubtitle}>
            {obstacle.detected ? 'Obstacle detected — rerouting' : 'Turn-by-turn guidance active'}
          </Text>
        </View>

        {/* Camera Preview (compact) */}
        {cameraPermission?.granted && (
          <View style={[styles.cameraContainer, obstacle.detected && styles.cameraDanger]}>
            <CameraView
              ref={(node) => { cameraRef.current = node; }}
              style={styles.camera}
              facing="back"
              animateShutter={false}
            >
              <View style={styles.cameraOverlay}>
                <View style={styles.cameraBadge}>
                  <View style={[styles.cameraDot, scanning && styles.cameraDotActive]} />
                  <Text style={styles.cameraBadgeText}>
                    {scanning ? 'Scanning...' : 'Environment scan'}
                  </Text>
                </View>
                {obstacle.detected && (
                  <View style={styles.obstacleOverlayBadge}>
                    <Ionicons name="warning" size={14} color="#FCD34D" />
                    <Text style={styles.obstacleOverlayText}>
                      {dangerObjects.length > 0
                        ? `${dangerObjects.length} danger`
                        : `${cautionObjects.length} caution`}
                    </Text>
                  </View>
                )}
              </View>
            </CameraView>
          </View>
        )}

        {/* Main Instruction Card */}
        <View style={styles.instructionCard}>
          <LinearGradient
            colors={getInstructionColors()}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.instructionGradient, highContrast && styles.cardContrast]}
          >
            {navState?.arrived ? (
              <View style={styles.arrivedContainer}>
                <Ionicons name="checkmark-circle" size={48} color="#6EE7B7" />
                <Text style={styles.arrivedText}>You have arrived!</Text>
                <Text style={styles.arrivedSub}>
                  {path?.name ?? 'Destination reached'}
                </Text>
              </View>
            ) : obstacle.detected ? (
              <>
                <View style={styles.obstacleHeader}>
                  <Ionicons
                    name={dangerObjects.length > 0 ? 'alert-circle' : 'warning'}
                    size={22}
                    color={dangerObjects.length > 0 ? '#FCA5A5' : '#FCD34D'}
                  />
                  <Text style={[
                    styles.directionLabel,
                    { color: dangerObjects.length > 0 ? '#FCA5A5' : '#FCD34D' },
                  ]}>
                    {dangerObjects.length > 0 ? 'STOP — OBSTACLE' : 'CAUTION'}
                  </Text>
                </View>
                <Text style={styles.instructionText}>{obstacle.alertText}</Text>
                {navState && (
                  <View style={styles.resumeHint}>
                    <Ionicons name="navigate" size={14} color="#6EE7B7" />
                    <Text style={styles.resumeHintText}>
                      Route resumes: {navState.instruction.direction} for {navState.instruction.distanceFeet} ft
                    </Text>
                  </View>
                )}
              </>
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
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="small" color="#94A3B8" />
                <Text style={styles.loadingText}>Acquiring GPS signal...</Text>
              </View>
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
                obstacle.detected && styles.progressBarWarning,
              ]}
            />
          </View>
          {path && currentLocation && (
            <View style={styles.progressStats}>
              <Text style={styles.progressStatText}>
                Start: {metersToFeet(distanceBetween(currentLocation, path.start))} ft
              </Text>
              <Text style={styles.progressStatText}>
                End: {navState ? navState.distanceToEndFeet : '...'} ft
              </Text>
            </View>
          )}
        </View>

        {/* Obstacle Details (when detected) */}
        {obstacle.detected && obstacle.objects.length > 0 && (
          <View style={[styles.obstacleCard, highContrast && styles.cardContrast]}>
            <Text style={styles.sectionLabel}>Obstacles detected</Text>
            {obstacle.objects
              .filter((o) => o.risk !== 'clear')
              .slice(0, 3)
              .map((o, i) => (
                <View key={`${o.label}-${i}`} style={styles.obstacleRow}>
                  <View>
                    <Text style={styles.obstacleName}>{o.label}</Text>
                    <Text style={styles.obstacleDetail}>
                      {o.direction} • {(o.distance * 3.28).toFixed(0)} ft
                    </Text>
                  </View>
                  <View style={[
                    styles.riskBadge,
                    o.risk === 'danger' ? styles.riskDanger : styles.riskCaution,
                  ]}>
                    <Text style={[
                      styles.riskBadgeText,
                      { color: o.risk === 'danger' ? '#FCA5A5' : '#FCD34D' },
                    ]}>
                      {o.risk}
                    </Text>
                  </View>
                </View>
              ))}
          </View>
        )}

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
            <Text style={styles.stopButtonText}>Stop</Text>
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
  glowDanger: {
    backgroundColor: 'rgba(239,68,68,0.25)',
  },
  header: {
    marginTop: 8,
    marginBottom: 12,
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
  // Camera
  cameraContainer: {
    height: 120,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(15,23,42,0.8)',
    backgroundColor: '#020617',
    marginBottom: 12,
  },
  cameraDanger: {
    borderColor: 'rgba(239,68,68,0.5)',
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    padding: 10,
  },
  cameraBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(2,6,23,0.7)',
    borderRadius: 9999,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  cameraDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(248,250,252,0.4)',
    marginRight: 6,
  },
  cameraDotActive: {
    backgroundColor: '#10B981',
  },
  cameraBadgeText: {
    color: '#E0E7FF',
    fontSize: 11,
    fontWeight: '500',
  },
  obstacleOverlayBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(127,29,29,0.8)',
    borderRadius: 9999,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  obstacleOverlayText: {
    color: '#FCD34D',
    fontSize: 11,
    fontWeight: '700',
  },
  // Instruction card
  instructionCard: {
    marginBottom: 12,
  },
  instructionGradient: {
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
    minHeight: 160,
    justifyContent: 'center',
  },
  cardContrast: {
    borderColor: '#FFFFFF',
  },
  obstacleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  directionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#6EE7B7',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  instructionText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#F8FAFC',
    lineHeight: 28,
  },
  resumeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  resumeHintText: {
    fontSize: 13,
    color: '#6EE7B7',
  },
  metricsRow: {
    flexDirection: 'row',
    marginTop: 16,
    gap: 12,
  },
  metric: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#F1F5F9',
  },
  metricLabel: {
    fontSize: 10,
    color: '#94A3B8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 2,
  },
  arrivedContainer: {
    alignItems: 'center',
    paddingVertical: 12,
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
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 16,
    color: '#94A3B8',
  },
  // Progress
  progressCard: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(4,6,24,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(17,24,39,0.8)',
    marginBottom: 10,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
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
  progressBarWarning: {
    backgroundColor: '#F59E0B',
  },
  progressStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  progressStatText: {
    fontSize: 12,
    color: '#6B7280',
  },
  // Obstacle details card
  obstacleCard: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(127,29,29,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: '#94A3B8',
    marginBottom: 8,
  },
  obstacleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderColor: 'rgba(148,163,184,0.08)',
  },
  obstacleName: {
    color: '#E5E7EB',
    fontSize: 15,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  obstacleDetail: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  riskBadge: {
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  riskDanger: {
    backgroundColor: 'rgba(248,113,113,0.15)',
  },
  riskCaution: {
    backgroundColor: 'rgba(251,191,36,0.15)',
  },
  riskBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  // Controls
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
