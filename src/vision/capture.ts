import { detectFrame } from './pipeline';
import type { DetectionFrame } from './types';

/** Keep the controls responsive during detection. Older browsers and offline
 * sessions without the worker bundle can still use the same detector locally. */
export function analyzeCapture(
  ctx: CanvasRenderingContext2D,
  onResult: (frame: DetectionFrame) => void,
  onError: () => void
): () => void {
  let worker: Worker | undefined;
  const readFrame = () => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);

  const fallback = () => {
    worker?.terminate();
    try {
      onResult(detectFrame(readFrame()));
    } catch {
      onError();
    }
  };

  const request = requestAnimationFrame(() => {
    try {
      worker = new Worker(new URL('./detect.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<DetectionFrame>) => {
        worker?.terminate();
        onResult(data);
      };
      worker.onerror = fallback;
      const { data, width, height } = readFrame();
      worker.postMessage({ data, width, height }, [data.buffer]);
    } catch {
      fallback();
    }
  });

  return () => {
    cancelAnimationFrame(request);
    worker?.terminate();
  };
}
