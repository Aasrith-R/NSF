import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import * as Speech from 'expo-speech';

import { AccessibleText as Text } from '@/components/accessible-text';
import { useAccessibilitySettings } from '@/context/accessibility-settings';
import {
  Coordinate,
  SavedPath,
  getAllPaths,
  savePath,
  deletePath,
  renamePath,
} from '@/services/path-storage';
import {
  requestLocationPermission,
  getCurrentLocation,
  startLocationTracking,
  findNearbyPaths,
  distanceBetween,
  metersToFeet,
} from '@/services/location-service';

type Screen = 'home' | 'create' | 'navigate';

export default function PathsScreen() {
  const router = useRouter();
  const { highContrast } = useAccessibilitySettings();

  // State
  const [screen, setScreen] = useState<Screen>('home');
  const [paths, setPaths] = useState<SavedPath[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationGranted, setLocationGranted] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(null);
  const [nearbyPaths, setNearbyPaths] = useState<SavedPath[]>([]);
  const [nearbyPrompted, setNearbyPrompted] = useState<Set<string>>(new Set());

  // Create path state
  const [pathName, setPathName] = useState('');
  const [startCoord, setStartCoord] = useState<Coordinate | null>(null);
  const [endCoord, setEndCoord] = useState<Coordinate | null>(null);
  const [settingEnd, setSettingEnd] = useState(false);
  const [saving, setSaving] = useState(false);

  // Active navigation state
  const [activePath, setActivePath] = useState<SavedPath | null>(null);

  // Editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const speak = useCallback((text: string) => {
    Speech.stop();
    Speech.speak(text, { language: 'en-US', rate: 1.0, pitch: 1.0 });
  }, []);

  // Load paths on mount
  useEffect(() => {
    loadPaths();
  }, []);

  const loadPaths = async () => {
    setLoading(true);
    const allPaths = await getAllPaths();
    setPaths(allPaths);
    setLoading(false);
  };

  // Request location and start tracking
  useEffect(() => {
    let tracker: { stop: () => void } | null = null;

    (async () => {
      const granted = await requestLocationPermission();
      setLocationGranted(granted);
      if (granted) {
        const loc = await getCurrentLocation();
        if (loc) setCurrentLocation(loc);

        tracker = startLocationTracking((coord) => {
          setCurrentLocation(coord);
        }, 3000);
      }
    })();

    return () => {
      tracker?.stop();
    };
  }, []);

  // Check for nearby saved paths and auto-prompt via TTS
  useEffect(() => {
    if (!currentLocation || paths.length === 0) return;

    const nearby = findNearbyPaths(currentLocation, paths);
    setNearbyPaths(nearby);

    for (const p of nearby) {
      if (!nearbyPrompted.has(p.id)) {
        speak(`You're near your saved path "${p.name}". Tap to start navigating.`);
        setNearbyPrompted((prev) => new Set(prev).add(p.id));
      }
    }
  }, [currentLocation, paths, nearbyPrompted, speak]);

  // --- Create Path Flow ---
  const handleStartCreate = async () => {
    if (!locationGranted) {
      const granted = await requestLocationPermission();
      if (!granted) {
        speak('Location permission is required to create a path.');
        return;
      }
      setLocationGranted(true);
    }

    const loc = await getCurrentLocation();
    if (!loc) {
      speak('Unable to get your current location. Please try again.');
      return;
    }

    setStartCoord(loc);
    setEndCoord(null);
    setPathName('');
    setSettingEnd(false);
    setScreen('create');
    speak('Path creation started. Your current location is set as the start point.');
  };

  const handleSetEndPoint = async () => {
    setSettingEnd(true);
    speak('Walk to your destination, then tap Confirm End Location.');
  };

  const handleConfirmEnd = async () => {
    const loc = await getCurrentLocation();
    if (!loc) {
      speak('Unable to get location. Try again.');
      setSettingEnd(false);
      return;
    }
    setEndCoord(loc);
    setSettingEnd(false);
    speak('End location set. Give this path a name and save it.');
  };

  const handleSavePath = async () => {
    if (!startCoord || !endCoord) {
      speak('Please set both start and end locations.');
      return;
    }
    if (!pathName.trim()) {
      speak('Please enter a name for this path.');
      return;
    }

    setSaving(true);
    await savePath(pathName.trim(), startCoord, endCoord);
    await loadPaths();
    setSaving(false);
    setScreen('home');
    speak(`Path "${pathName.trim()}" saved successfully.`);
  };

  // --- Path Management ---
  const handleDeletePath = (path: SavedPath) => {
    Alert.alert(
      'Delete Path',
      `Delete "${path.name}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deletePath(path.id);
            await loadPaths();
            speak(`Path "${path.name}" deleted.`);
          },
        },
      ],
    );
  };

  const handleStartRename = (path: SavedPath) => {
    setEditingId(path.id);
    setEditName(path.name);
  };

  const handleConfirmRename = async () => {
    if (editingId && editName.trim()) {
      await renamePath(editingId, editName.trim());
      await loadPaths();
      speak(`Path renamed to "${editName.trim()}".`);
    }
    setEditingId(null);
    setEditName('');
  };

  const handleStartNavigation = (path: SavedPath) => {
    setActivePath(path);
    router.push({
      pathname: '/navigate',
      params: { pathId: path.id },
    });
  };

  // --- Render ---

  if (screen === 'create') {
    return (
      <SafeAreaView style={[styles.safe, highContrast && styles.safeContrast]}>
        <StatusBar style="light" />
        <View style={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={() => {
                setScreen('home');
                speak('Cancelled path creation.');
              }}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={22} color="#E5E7EB" />
            </TouchableOpacity>
            <Text style={styles.appName}>Create New Path</Text>
            <Text style={styles.headerSubtitle}>Set start & end locations by walking</Text>
          </View>

          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            {/* Start Location */}
            <View style={[styles.card, highContrast && styles.cardContrast]}>
              <View style={styles.cardHeader}>
                <Ionicons name="location" size={20} color="#6EE7B7" />
                <Text style={styles.cardTitle}>Start Location</Text>
              </View>
              {startCoord ? (
                <Text style={styles.coordText}>
                  {startCoord.latitude.toFixed(6)}, {startCoord.longitude.toFixed(6)}
                </Text>
              ) : (
                <Text style={styles.dimText}>Not set</Text>
              )}
              <View style={[styles.statusChip, styles.statusChipActive]}>
                <Text style={styles.statusChipText}>Set to current location</Text>
              </View>
            </View>

            {/* End Location */}
            <View style={[styles.card, highContrast && styles.cardContrast]}>
              <View style={styles.cardHeader}>
                <Ionicons name="flag" size={20} color="#FCA5A5" />
                <Text style={styles.cardTitle}>End Location</Text>
              </View>
              {endCoord ? (
                <>
                  <Text style={styles.coordText}>
                    {endCoord.latitude.toFixed(6)}, {endCoord.longitude.toFixed(6)}
                  </Text>
                  {startCoord && (
                    <Text style={styles.dimText}>
                      {metersToFeet(distanceBetween(startCoord, endCoord))} ft from start
                    </Text>
                  )}
                </>
              ) : settingEnd ? (
                <View style={styles.settingEndRow}>
                  <ActivityIndicator size="small" color="#A78BFA" />
                  <Text style={styles.settingEndText}>Walk to your destination...</Text>
                </View>
              ) : (
                <Text style={styles.dimText}>Not set yet</Text>
              )}

              {!endCoord && !settingEnd && (
                <TouchableOpacity
                  style={styles.actionButton}
                  onPress={handleSetEndPoint}
                  accessibilityRole="button"
                >
                  <Text style={styles.actionButtonText}>Start Walking to End Point</Text>
                </TouchableOpacity>
              )}

              {settingEnd && (
                <TouchableOpacity
                  style={[styles.actionButton, styles.confirmButton]}
                  onPress={handleConfirmEnd}
                  accessibilityRole="button"
                >
                  <Text style={styles.actionButtonText}>Confirm End Location</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Path Name */}
            <View style={[styles.card, highContrast && styles.cardContrast]}>
              <View style={styles.cardHeader}>
                <Ionicons name="pencil" size={20} color="#A78BFA" />
                <Text style={styles.cardTitle}>Path Name</Text>
              </View>
              <TextInput
                style={[styles.textInput, highContrast && styles.textInputContrast]}
                placeholder="e.g., Home to Office"
                placeholderTextColor="#6B7280"
                value={pathName}
                onChangeText={setPathName}
                accessibilityLabel="Path name input"
              />
            </View>

            {/* Save Button */}
            <TouchableOpacity
              style={[
                styles.primaryButton,
                highContrast && styles.primaryButtonContrast,
                (!startCoord || !endCoord || !pathName.trim()) && styles.disabledButton,
              ]}
              onPress={handleSavePath}
              disabled={!startCoord || !endCoord || !pathName.trim() || saving}
              accessibilityRole="button"
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FDF4FF" />
              ) : (
                <Text style={styles.primaryButtonText}>Save Path</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </SafeAreaView>
    );
  }

  // --- Home Screen ---
  return (
    <SafeAreaView style={[styles.safe, highContrast && styles.safeContrast]}>
      <StatusBar style="light" />
      {!highContrast && <View style={styles.glowOne} />}
      {!highContrast && <View style={styles.glowTwo} />}

      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity
            style={[styles.settingsButton, highContrast && styles.settingsButtonContrast]}
            onPress={() => router.push('/settings')}
            accessibilityRole="button"
            accessibilityLabel="Open accessibility settings"
            activeOpacity={0.85}
          >
            <Ionicons name="settings-sharp" size={18} color={highContrast ? '#FFFFFF' : '#E5E7EB'} />
          </TouchableOpacity>
          <Text style={styles.appName}>VisioPath</Text>
          <Text style={styles.headerSubtitle}>Save & navigate your routes</Text>
        </View>

        {/* Hero */}
        <View style={styles.heroCard}>
          <LinearGradient
            colors={highContrast ? ['#000000', '#000000'] : ['#065F46', '#0F172A']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.heroGradient, highContrast && styles.heroGradientContrast]}
          >
            <View style={styles.heroRow}>
              <View>
                <Text style={styles.heroTitle}>
                  {locationGranted ? 'Location active' : 'Location off'}
                </Text>
                <Text style={styles.heroSubtitle}>
                  {paths.length} saved path{paths.length !== 1 ? 's' : ''}
                  {nearbyPaths.length > 0
                    ? ` • ${nearbyPaths.length} nearby`
                    : ''}
                </Text>
              </View>
              <View style={[styles.statusPill, locationGranted && styles.statusPillActive]}>
                <View style={[styles.statusPillDot, locationGranted && styles.statusPillDotActive]} />
                <Text style={styles.statusPillText}>
                  {locationGranted ? 'GPS' : 'Off'}
                </Text>
              </View>
            </View>

            {currentLocation && (
              <View style={styles.heroStatsRow}>
                <View style={styles.heroStatItem}>
                  <Text style={styles.heroStatLabel}>Latitude</Text>
                  <Text style={styles.heroStatValue}>
                    {currentLocation.latitude.toFixed(4)}
                  </Text>
                </View>
                <View style={styles.heroStatItem}>
                  <Text style={styles.heroStatLabel}>Longitude</Text>
                  <Text style={styles.heroStatValue}>
                    {currentLocation.longitude.toFixed(4)}
                  </Text>
                </View>
                <View style={styles.heroStatItem}>
                  <Text style={styles.heroStatLabel}>Nearby</Text>
                  <Text style={styles.heroStatValue}>{nearbyPaths.length}</Text>
                </View>
              </View>
            )}
          </LinearGradient>
        </View>

        {/* Nearby Paths Alert */}
        {nearbyPaths.length > 0 && (
          <View style={[styles.nearbyCard, highContrast && styles.cardContrast]}>
            <Text style={styles.sectionLabel}>Paths nearby</Text>
            {nearbyPaths.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={styles.nearbyRow}
                onPress={() => handleStartNavigation(p)}
                accessibilityRole="button"
                accessibilityLabel={`Start navigating ${p.name}`}
              >
                <View>
                  <Text style={styles.pathName}>{p.name}</Text>
                  <Text style={styles.pathDistance}>
                    {currentLocation
                      ? `${metersToFeet(distanceBetween(currentLocation, p.start))} ft away`
                      : 'Calculating...'}
                  </Text>
                </View>
                <Ionicons name="navigate" size={22} color="#6EE7B7" />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Saved Paths List */}
        <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
          {loading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color="#A78BFA" />
            </View>
          ) : paths.length === 0 ? (
            <View style={[styles.card, highContrast && styles.cardContrast]}>
              <Text style={styles.emptyText}>
                No saved paths yet. Create your first path by walking from start to end.
              </Text>
            </View>
          ) : (
            <>
              <Text style={styles.sectionLabel}>All saved paths</Text>
              {paths.map((p) => (
                <View
                  key={p.id}
                  style={[styles.pathCard, highContrast && styles.cardContrast]}
                >
                  {editingId === p.id ? (
                    <View style={styles.editRow}>
                      <TextInput
                        style={[styles.editInput, highContrast && styles.textInputContrast]}
                        value={editName}
                        onChangeText={setEditName}
                        autoFocus
                        onSubmitEditing={handleConfirmRename}
                      />
                      <TouchableOpacity onPress={handleConfirmRename} style={styles.iconBtn}>
                        <Ionicons name="checkmark-circle" size={26} color="#6EE7B7" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <>
                      <View style={styles.pathRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pathName}>{p.name}</Text>
                          <Text style={styles.pathMeta}>
                            {metersToFeet(distanceBetween(p.start, p.end))} ft •{' '}
                            {new Date(p.createdAt).toLocaleDateString()}
                          </Text>
                        </View>
                        <View style={styles.pathActions}>
                          <TouchableOpacity
                            onPress={() => handleStartNavigation(p)}
                            style={styles.iconBtn}
                            accessibilityLabel={`Navigate ${p.name}`}
                          >
                            <Ionicons name="navigate" size={22} color="#6EE7B7" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => handleStartRename(p)}
                            style={styles.iconBtn}
                            accessibilityLabel={`Rename ${p.name}`}
                          >
                            <Ionicons name="pencil" size={20} color="#A78BFA" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => handleDeletePath(p)}
                            style={styles.iconBtn}
                            accessibilityLabel={`Delete ${p.name}`}
                          >
                            <Ionicons name="trash" size={20} color="#FCA5A5" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </>
                  )}
                </View>
              ))}
            </>
          )}
        </ScrollView>

        {/* Create Path Button */}
        <TouchableOpacity
          style={[styles.primaryButton, highContrast && styles.primaryButtonContrast]}
          onPress={handleStartCreate}
          accessibilityRole="button"
        >
          <Ionicons name="add-circle-outline" size={20} color="#FDF4FF" style={{ marginRight: 8 }} />
          <Text style={styles.primaryButtonText}>Create New Path</Text>
        </TouchableOpacity>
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
    borderColor: 'rgba(148,163,184,0.35)',
    backgroundColor: 'rgba(15,23,42,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsButton: {
    position: 'absolute',
    right: 0,
    top: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.35)',
    backgroundColor: 'rgba(15,23,42,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsButtonContrast: {
    backgroundColor: '#000000',
    borderColor: '#FFFFFF',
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
  glowOne: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(16,185,129,0.3)',
    top: -60,
    right: -40,
    opacity: 0.4,
  },
  glowTwo: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(14,165,233,0.25)',
    bottom: 80,
    left: -60,
    opacity: 0.3,
  },
  heroCard: {
    marginBottom: 14,
  },
  heroGradient: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
  },
  heroGradientContrast: {
    borderColor: '#FFFFFF',
  },
  heroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  heroTitle: {
    fontSize: 20,
    color: '#F8FAFC',
    fontWeight: '600',
  },
  heroSubtitle: {
    marginTop: 4,
    color: '#D1FAE5',
    fontSize: 13,
  },
  heroStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 18,
  },
  heroStatItem: {
    flex: 1,
    paddingRight: 12,
  },
  heroStatLabel: {
    color: '#A7F3D0',
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  heroStatValue: {
    marginTop: 4,
    fontSize: 18,
    fontWeight: '700',
    color: '#F1F5F9',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  statusPillActive: {
    backgroundColor: 'rgba(16,185,129,0.25)',
  },
  statusPillDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(248,250,252,0.55)',
    marginRight: 6,
  },
  statusPillDotActive: {
    backgroundColor: '#10B981',
  },
  statusPillText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
  },
  scrollArea: {
    flex: 1,
  },
  sectionLabel: {
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: '#94A3B8',
    marginBottom: 8,
    marginTop: 4,
  },
  card: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: 'rgba(4,6,24,0.85)',
    borderWidth: 1,
    borderColor: 'rgba(17,24,39,0.8)',
    marginBottom: 12,
  },
  cardContrast: {
    backgroundColor: '#000000',
    borderColor: '#FFFFFF',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#E5E7EB',
  },
  coordText: {
    fontSize: 13,
    color: '#9CA3AF',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  dimText: {
    fontSize: 13,
    color: '#6B7280',
  },
  statusChip: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  statusChipActive: {
    backgroundColor: 'rgba(16,185,129,0.2)',
  },
  statusChipText: {
    color: '#6EE7B7',
    fontSize: 12,
    fontWeight: '600',
  },
  settingEndRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  settingEndText: {
    color: '#C4B5FD',
    fontSize: 14,
  },
  textInput: {
    backgroundColor: 'rgba(15,23,42,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.3)',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: '#F8FAFC',
    fontSize: 16,
  },
  textInputContrast: {
    borderColor: '#FFFFFF',
    backgroundColor: '#000000',
  },
  actionButton: {
    marginTop: 12,
    backgroundColor: 'rgba(79,70,229,0.25)',
    borderWidth: 1,
    borderColor: 'rgba(79,70,229,0.5)',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmButton: {
    backgroundColor: 'rgba(16,185,129,0.25)',
    borderColor: 'rgba(16,185,129,0.5)',
  },
  actionButtonText: {
    color: '#E0E7FF',
    fontSize: 15,
    fontWeight: '600',
  },
  primaryButton: {
    flexDirection: 'row',
    backgroundColor: '#065F46',
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    marginTop: 12,
    shadowColor: '#065F46',
    shadowOpacity: 0.45,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 6,
  },
  primaryButtonContrast: {
    borderColor: '#FFFFFF',
    shadowOpacity: 0,
  },
  primaryButtonText: {
    color: '#FDF4FF',
    fontSize: 16,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.5,
  },
  nearbyCard: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: 'rgba(16,185,129,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.3)',
    marginBottom: 12,
  },
  nearbyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: 'rgba(148,163,184,0.1)',
  },
  pathCard: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: 'rgba(15,23,42,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.15)',
    marginBottom: 10,
  },
  pathRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pathName: {
    color: '#E5E7EB',
    fontSize: 16,
    fontWeight: '600',
  },
  pathMeta: {
    color: '#9CA3AF',
    fontSize: 13,
    marginTop: 2,
  },
  pathDistance: {
    color: '#6EE7B7',
    fontSize: 13,
    marginTop: 2,
  },
  pathActions: {
    flexDirection: 'row',
    gap: 6,
  },
  iconBtn: {
    padding: 6,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editInput: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.8)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.5)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: '#F8FAFC',
    fontSize: 15,
  },
  emptyText: {
    fontSize: 14,
    color: '#94A3B8',
    lineHeight: 20,
    textAlign: 'center',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
});
