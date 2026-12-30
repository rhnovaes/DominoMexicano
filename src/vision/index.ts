export {
  DEFAULT_RULE_CONFIG,
  DEFAULT_VISION_CONFIG,
} from './types';

export type {
  RuleConfig,
  VisionConfig,
  Point,
  PixelBuffer,
  LightingWarning,
  PipBlob,
  TileCandidate,
  DetectedTile,
  DetectionFrame,
} from './types';

export { validatePipCount, scoreTile, summarizeTiles } from './scoring';
export type { TileScoreResult, TileSummary } from './scoring';

export {
  detectScoredDividerBarCandidates,
  detectTilesByDividerBar,
  boxesOverlap,
} from './barDetect';
export {
  convexPolygonIntersectionArea,
  computeObbOverlap,
  pointInObb,
  resolveOverlappingCandidates,
} from './geometry';
export type { OverlapMetrics, ScoredTileCandidate } from './geometry';
export { analyzeLighting, segmentTiles } from './segment';
export type { SegmentationResult } from './segment';

export {
  CANONICAL_PATCH_W,
  CANONICAL_PATCH_H,
  patchToImagePoint,
  extractCanonicalPatch,
  analyzeTilePips,
} from './pips';
export type { HalfAnalysis, TilePipAnalysis } from './pips';

export { TileTracker } from './tracker';
export type { RawTileObservation, TileTrackerOptions } from './tracker';

export { detectFrame, VisionPipeline, drawOverlay } from './pipeline';
export type { DrawOverlayOptions } from './pipeline';
