import AsyncStorage from '@react-native-async-storage/async-storage';

const PATHS_KEY = 'visiosense_saved_paths';

export type Coordinate = {
  latitude: number;
  longitude: number;
};

export type SavedPath = {
  id: string;
  name: string;
  start: Coordinate;
  end: Coordinate;
  waypoints: Coordinate[];
  createdAt: number;
};

function generateId(): string {
  return `path_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function getAllPaths(): Promise<SavedPath[]> {
  const raw = await AsyncStorage.getItem(PATHS_KEY);
  if (!raw) return [];
  return JSON.parse(raw) as SavedPath[];
}

export async function savePath(
  name: string,
  start: Coordinate,
  end: Coordinate,
  waypoints: Coordinate[] = [],
): Promise<SavedPath> {
  const paths = await getAllPaths();
  const newPath: SavedPath = {
    id: generateId(),
    name,
    start,
    end,
    waypoints,
    createdAt: Date.now(),
  };
  paths.push(newPath);
  await AsyncStorage.setItem(PATHS_KEY, JSON.stringify(paths));
  return newPath;
}

export async function deletePath(id: string): Promise<void> {
  const paths = await getAllPaths();
  const filtered = paths.filter((p) => p.id !== id);
  await AsyncStorage.setItem(PATHS_KEY, JSON.stringify(filtered));
}

export async function renamePath(id: string, newName: string): Promise<void> {
  const paths = await getAllPaths();
  const path = paths.find((p) => p.id === id);
  if (path) {
    path.name = newName;
    await AsyncStorage.setItem(PATHS_KEY, JSON.stringify(paths));
  }
}

export async function getPathById(id: string): Promise<SavedPath | undefined> {
  const paths = await getAllPaths();
  return paths.find((p) => p.id === id);
}
