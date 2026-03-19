export interface LocationPoint {
  latitude: number;
  longitude: number;
  timestamp: number;
}

export interface SpeedSample {
  speed: number; // in m/s
  timestamp: number;
}

export interface Goal {
  id: string;
  type: 'distance' | 'duration';
  period: 'daily' | 'weekly' | 'monthly';
  target: number; // meters for distance, seconds for duration
  createdAt: number;
}

export interface ActivityRecord {
  id: string;
  type: 'run' | 'walk' | 'cycle';
  startTime: number;
  endTime: number;
  duration: number; // in seconds
  distance: number; // in meters
  averageSpeed: number; // in m/s
  path: LocationPoint[];
  speedSamples: SpeedSample[];
}

export interface CurrentRunState {
  isActive: boolean;
  isPaused: boolean;
  startTime: number | null;
  elapsedTime: number; // in seconds
  distance: number; // in meters
  path: LocationPoint[];
  speedSamples: SpeedSample[];
}
