/**
 * Core types and default configuration for the Mexican Train (Double-12)
 * real-time computer vision and scoring engine.
 */

export interface RuleConfig {
  /** Whether a double-blank (0 | 0) tile scores 60 points instead of 0. */
  doubleBlankWorth60: boolean;
}

export interface VisionConfig {
  /** Detection sensitivity in [0, 1]. Higher catches fainter/paler pips. */
  sensitivity: number;
  /** Maximum frame width processed internally (downscaled if larger). */
  maxProcessingWidth: number;
  /** Minimum candidate tile area as a ratio of frame area. */
  minTileAreaRatio: number;
  /** Maximum candidate tile area as a ratio of frame area. */
  maxTileAreaRatio: number;
  /** Whether drawOverlay renders tiny markers on each detected pip. */
  showDebugPipDots: boolean;
  /** EMA smoothing factor in (0, 1]. Lower = steadier, higher = snappier. */
  trackingSmoothing: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Structurally compatible with browser ImageData, enabling pure Node testing
 * without requiring DOM globals.
 */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type LightingWarning = 'none' | 'too-dark' | 'too-bright' | 'glare';

export interface PipBlob {
  /** X center in canonical tile patch coordinates. */
  x: number;
  /** Y center in canonical tile patch coordinates. */
  y: number;
  /** Approximate effective radius in canonical patch pixels. */
  radius: number;
  /** Pixel area of the blob in canonical patch space. */
  area: number;
  /** Mean RGB color of the blob pixels. */
  rgb: [number, number, number];
  /** Mean perceptual pip-contrast score of the blob pixels. */
  score: number;
}

export interface TileCandidate {
  center: Point;
  /** Major axis length (always >= height). */
  width: number;
  /** Minor axis length. */
  height: number;
  /** Orientation of the major axis in radians, normalized to [-pi/2, pi/2]. */
  angle: number;
  /** Ordered corners in image coordinates: [TL, TR, BR, BL]. */
  corners: [Point, Point, Point, Point];
  /** Rectangularity fill ratio (component area / oriented bounding box area). */
  fillRatio: number;
  /** Component area as a fraction of the frame area. */
  areaRatio: number;
}

export interface DetectedTile {
  id: number;
  center: Point;
  width: number;
  height: number;
  angle: number;
  corners: [Point, Point, Point, Point];
  sideA: number;
  sideB: number;
  points: number;
  isDoubleBlank: boolean;
  isUncertain: boolean;
  confidence: number;
  pipDotsA: Point[];
  pipDotsB: Point[];
  stableFrames: number;
  dominantColorA?: string;
  dominantColorB?: string;
  manualOverride?: boolean;
}

export interface DetectionFrame {
  tiles: DetectedTile[];
  totalPoints: number;
  tileCount: number;
  doubleBlankCount: number;
  uncertainCount: number;
  frameWidth: number;
  frameHeight: number;
  processingMs: number;
  brightness: number;
  lightingWarning: LightingWarning;
  timestamp: number;
}

export const DEFAULT_RULE_CONFIG: RuleConfig = {
  doubleBlankWorth60: true,
};

export const DEFAULT_VISION_CONFIG: VisionConfig = {
  sensitivity: 0.5,
  maxProcessingWidth: 640,
  minTileAreaRatio: 0.008,
  maxTileAreaRatio: 0.28,
  showDebugPipDots: true,
  trackingSmoothing: 0.35,
};
