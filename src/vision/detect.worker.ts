import { detectFrame } from './pipeline';
import type { PixelBuffer } from './types';

// One worker per capture. Only numeric results are sent back to the UI.
self.onmessage = ({ data }: MessageEvent<PixelBuffer>) => {
  self.postMessage(detectFrame(data));
};
