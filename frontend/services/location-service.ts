import * as Location from 'expo-location';
import { Coordinate, SavedPath } from './path-storage';

const NEARBY_THRESHOLD_METERS = 50;

export async function requestLocationPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

export async function getCurrentLocation(): Promise<Coordinate | null> {
  const hasPermission = await requestLocationPermission();
  if (!hasPermission) return null;

  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });

  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
  };
}

export function startLocationTracking(
  onUpdate: (coord: Coordinate) => void,
  intervalMs: number = 2000,
): { stop: () => void } {
  let subscriptionPromise: Promise<Location.LocationSubscription> | null = null;

  subscriptionPromise = Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.High,
      timeInterval: intervalMs,
      distanceInterval: 1,
    },
    (location) => {
      onUpdate({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });
    },
  );

  return {
    stop: () => {
      subscriptionPromise?.then((sub) => sub.remove());
    },
  };
}

/**
 * Haversine formula — distance between two GPS coordinates in meters.
 */
export function distanceBetween(a: Coordinate, b: Coordinate): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);

  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * sinLon * sinLon;

  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Bearing from point A to point B in degrees (0 = north, 90 = east, etc.).
 */
export function bearingBetween(from: Coordinate, to: Coordinate): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;

  const dLon = toRad(to.longitude - from.longitude);
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);

  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Convert a bearing (0-360) to a human-readable clock direction or cardinal label.
 */
export function bearingToDirection(bearing: number): string {
  if (bearing >= 337.5 || bearing < 22.5) return 'straight ahead';
  if (bearing < 67.5) return 'slight right';
  if (bearing < 112.5) return 'turn right';
  if (bearing < 157.5) return 'sharp right';
  if (bearing < 202.5) return 'turn around';
  if (bearing < 247.5) return 'sharp left';
  if (bearing < 292.5) return 'turn left';
  return 'slight left';
}

/**
 * Convert meters to feet.
 */
export function metersToFeet(meters: number): number {
  return Math.round(meters * 3.28);
}

/**
 * Convert meters to approximate walking steps.
 */
export function metersToSteps(meters: number): number {
  return Math.max(1, Math.round(meters / 0.75));
}

/**
 * Check which saved paths have a start point near the user's current location.
 */
export function findNearbyPaths(
  currentLocation: Coordinate,
  paths: SavedPath[],
  thresholdMeters: number = NEARBY_THRESHOLD_METERS,
): SavedPath[] {
  return paths.filter(
    (p) => distanceBetween(currentLocation, p.start) <= thresholdMeters,
  );
}
