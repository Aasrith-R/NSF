import { Coordinate } from './path-storage';
import {
  bearingBetween,
  bearingToDirection,
  distanceBetween,
  metersToFeet,
  metersToSteps,
} from './location-service';

export type NavInstruction = {
  direction: string;
  distanceFeet: number;
  distanceSteps: number;
  targetWaypoint: Coordinate;
  spokenText: string;
};

export type NavState = {
  currentWaypointIndex: number;
  instruction: NavInstruction;
  distanceToEndFeet: number;
  progress: number; // 0–1
  arrived: boolean;
};

const ARRIVAL_THRESHOLD_METERS = 5;
const WAYPOINT_REACHED_METERS = 8;

/**
 * Build the full waypoint list: [start, ...waypoints, end].
 */
export function buildRoute(
  start: Coordinate,
  end: Coordinate,
  waypoints: Coordinate[],
): Coordinate[] {
  return [start, ...waypoints, end];
}

/**
 * Generate a spoken instruction for the next waypoint.
 */
function generateInstruction(
  current: Coordinate,
  target: Coordinate,
  isLast: boolean,
): NavInstruction {
  const dist = distanceBetween(current, target);
  const bearing = bearingBetween(current, target);
  const direction = bearingToDirection(bearing);
  const feet = metersToFeet(dist);
  const steps = metersToSteps(dist);

  let spokenText: string;
  if (isLast) {
    if (feet <= 15) {
      spokenText = 'You have arrived at your destination.';
    } else {
      spokenText = `${capitalize(direction)} for ${feet} feet to reach your destination.`;
    }
  } else {
    spokenText = `${capitalize(direction)} for ${feet} feet, about ${steps} steps.`;
  }

  return {
    direction,
    distanceFeet: feet,
    distanceSteps: steps,
    targetWaypoint: target,
    spokenText,
  };
}

/**
 * Given the user's current position and the full route, compute the navigation state.
 */
export function computeNavState(
  currentPosition: Coordinate,
  route: Coordinate[],
  currentWaypointIndex: number,
): NavState {
  const totalRouteDistance = computeTotalDistance(route);

  // Check if we've arrived at the final destination
  const finalPoint = route[route.length - 1];
  const distToEnd = distanceBetween(currentPosition, finalPoint);

  if (distToEnd <= ARRIVAL_THRESHOLD_METERS) {
    return {
      currentWaypointIndex: route.length - 1,
      instruction: generateInstruction(currentPosition, finalPoint, true),
      distanceToEndFeet: metersToFeet(distToEnd),
      progress: 1,
      arrived: true,
    };
  }

  // Advance waypoint index if we're close enough to the current target
  let idx = currentWaypointIndex;
  while (
    idx < route.length - 1 &&
    distanceBetween(currentPosition, route[idx]) <= WAYPOINT_REACHED_METERS
  ) {
    idx++;
  }

  const target = route[idx];
  const isLast = idx === route.length - 1;
  const instruction = generateInstruction(currentPosition, target, isLast);

  // Calculate progress: distance covered / total route distance
  const distanceCovered = computeDistanceAlongRoute(route, 0, idx) -
    distanceBetween(currentPosition, route[idx]);
  const progress = Math.max(0, Math.min(1, distanceCovered / totalRouteDistance));

  return {
    currentWaypointIndex: idx,
    instruction,
    distanceToEndFeet: metersToFeet(distToEnd),
    progress,
    arrived: false,
  };
}

/**
 * Total distance of the route in meters.
 */
function computeTotalDistance(route: Coordinate[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++) {
    total += distanceBetween(route[i - 1], route[i]);
  }
  return total;
}

/**
 * Distance along the route from index `from` to index `to`.
 */
function computeDistanceAlongRoute(
  route: Coordinate[],
  from: number,
  to: number,
): number {
  let total = 0;
  for (let i = from + 1; i <= to && i < route.length; i++) {
    total += distanceBetween(route[i - 1], route[i]);
  }
  return total;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
