import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export type CameraFacingMode = 'environment' | 'user';

export type CameraErrorCode =
  | 'denied'
  | 'not-found'
  | 'not-supported'
  | 'insecure-context'
  | 'unknown';

export interface CameraError {
  code: CameraErrorCode;
  message: string;
}

export interface CameraCapabilities {
  torch: boolean;
  zoom: boolean;
  zoomMin: number;
  zoomMax: number;
  zoomStep: number;
}

export interface UseCameraOptions {
  initialFacingMode?: CameraFacingMode;
  idealWidth?: number;
  idealHeight?: number;
  autoStart?: boolean;
}

export interface UseCameraReturn {
  videoRef: RefObject<HTMLVideoElement | null>;
  stream: MediaStream | null;
  isActive: boolean;
  isStarting: boolean;
  facingMode: CameraFacingMode;
  error: CameraError | null;
  capabilities: CameraCapabilities;
  torchOn: boolean;
  zoom: number;
  resolution: { width: number; height: number } | null;
  startCamera: (overrideFacingMode?: CameraFacingMode) => Promise<boolean>;
  stopCamera: () => void;
  switchFacingMode: () => Promise<boolean>;
  toggleTorch: (forceState?: boolean) => Promise<boolean>;
  setZoom: (value: number) => Promise<boolean>;
}

interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  zoom?: {
    min?: number;
    max?: number;
    step?: number;
  };
}

interface ExtendedMediaTrackSettings extends MediaTrackSettings {
  torch?: boolean;
  zoom?: number;
}

interface ExtendedMediaTrackConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  zoom?: number;
}

const DEFAULT_CAPABILITIES: CameraCapabilities = {
  torch: false,
  zoom: false,
  zoomMin: 1,
  zoomMax: 1,
  zoomStep: 0.1,
};

export const CAMERA_ERROR_MESSAGES: Record<CameraErrorCode, string> = {
  denied:
    'Permissão da câmera negada. Autorize o acesso à câmera nas configurações do navegador e tente novamente.',
  'not-found':
    'Nenhuma câmera foi encontrada neste dispositivo. Verifique se há uma câmera conectada ou habilitada.',
  'not-supported':
    'Este navegador não oferece suporte à captura de vídeo pela câmera em tempo real.',
  'insecure-context':
    'O acesso à câmera exige uma conexão segura (HTTPS) ou localhost.',
  unknown:
    'Não foi possível iniciar a câmera. Feche outros apps que estejam usando a câmera e tente novamente.',
};

function isLocalhostHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  );
}

function classifyCameraError(err: unknown): CameraError {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    if (!isLocalhostHostname(window.location.hostname)) {
      return {
        code: 'insecure-context',
        message: CAMERA_ERROR_MESSAGES['insecure-context'],
      };
    }
  }

  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name: unknown }).name)
      : '';

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  ) {
    return { code: 'denied', message: CAMERA_ERROR_MESSAGES.denied };
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'SourceUnavailableError'
  ) {
    return { code: 'not-found', message: CAMERA_ERROR_MESSAGES['not-found'] };
  }

  return { code: 'unknown', message: CAMERA_ERROR_MESSAGES.unknown };
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    try {
      track.onended = null;
      track.stop();
    } catch {
      // Ignore teardown errors on already stopped tracks
    }
  }
}

function readTrackCapabilities(track: MediaStreamTrack): {
  capabilities: CameraCapabilities;
  zoom: number;
  torchOn: boolean;
} {
  let capabilities: CameraCapabilities = DEFAULT_CAPABILITIES;
  let zoom = 1;
  let torchOn = false;

  try {
    const rawCaps =
      typeof track.getCapabilities === 'function'
        ? (track.getCapabilities() as ExtendedMediaTrackCapabilities)
        : null;

    const rawSettings =
      typeof track.getSettings === 'function'
        ? (track.getSettings() as ExtendedMediaTrackSettings)
        : null;

    const supportsTorch = Boolean(rawCaps?.torch);
    const zoomMin = rawCaps?.zoom?.min ?? 1;
    const zoomMax = rawCaps?.zoom?.max ?? 1;
    const zoomStep = rawCaps?.zoom?.step && rawCaps.zoom.step > 0 ? rawCaps.zoom.step : 0.1;
    const supportsZoom = Boolean(rawCaps?.zoom && zoomMax > zoomMin);

    capabilities = {
      torch: supportsTorch,
      zoom: supportsZoom,
      zoomMin,
      zoomMax,
      zoomStep,
    };

    if (supportsZoom && typeof rawSettings?.zoom === 'number') {
      zoom = rawSettings.zoom;
    } else {
      zoom = zoomMin;
    }

    torchOn = Boolean(rawSettings?.torch);
  } catch {
    capabilities = DEFAULT_CAPABILITIES;
  }

  return { capabilities, zoom, torchOn };
}

/**
 * Manages real-time camera streaming with facing mode switch, torch, zoom,
 * clean track teardown, and Portuguese error states.
 */
export function useCamera(options: UseCameraOptions = {}): UseCameraReturn {
  const {
    initialFacingMode = 'environment',
    idealWidth = 1920,
    idealHeight = 1080,
    autoStart = false,
  } = options;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>(initialFacingMode);
  const [error, setError] = useState<CameraError | null>(null);
  const [capabilities, setCapabilities] = useState<CameraCapabilities>(DEFAULT_CAPABILITIES);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoomState] = useState(1);
  const [resolution, setResolution] = useState<{ width: number; height: number } | null>(null);

  const resetActiveState = useCallback(() => {
    setStream(null);
    setIsActive(false);
    setTorchOn(false);
    setZoomState(1);
    setCapabilities(DEFAULT_CAPABILITIES);
    setResolution(null);
  }, []);

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    stopMediaStream(streamRef.current);
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (mountedRef.current) {
      setIsStarting(false);
      resetActiveState();
    }
  }, [resetActiveState]);

  const attachStreamToVideo = useCallback(async (mediaStream: MediaStream) => {
    const videoEl = videoRef.current;
    if (!videoEl) {
      return;
    }

    if (videoEl.srcObject !== mediaStream) {
      videoEl.srcObject = mediaStream;
    }

    videoEl.muted = true;
    videoEl.playsInline = true;

    try {
      await videoEl.play();
    } catch {
      // Autoplay might be interrupted by rapid restarts or unmount
    }
  }, []);

  const startCamera = useCallback(
    async (overrideFacingMode?: CameraFacingMode): Promise<boolean> => {
      const targetFacing = overrideFacingMode ?? facingMode;
      const requestId = ++requestIdRef.current;

      // Cleanly stop any existing tracks before opening a new stream
      stopMediaStream(streamRef.current);
      streamRef.current = null;

      if (mountedRef.current) {
        setError(null);
        setIsStarting(true);
        setTorchOn(false);
        setCapabilities(DEFAULT_CAPABILITIES);
      }

      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        !isLocalhostHostname(window.location.hostname)
      ) {
        if (mountedRef.current && requestId === requestIdRef.current) {
          setIsStarting(false);
          resetActiveState();
          setError({
            code: 'insecure-context',
            message: CAMERA_ERROR_MESSAGES['insecure-context'],
          });
        }
        return false;
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (mountedRef.current && requestId === requestIdRef.current) {
          setIsStarting(false);
          resetActiveState();
          setError({
            code: 'not-supported',
            message: CAMERA_ERROR_MESSAGES['not-supported'],
          });
        }
        return false;
      }

      let nextStream: MediaStream;
      let usedFallback = false;
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: targetFacing,
            width: { ideal: idealWidth },
            height: { ideal: idealHeight },
          },
          audio: false,
        });
      } catch (err) {
        const errName =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name: unknown }).name)
            : '';

        // Graceful fallback when facingMode is overconstrained (e.g., single desktop webcam)
        if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
          usedFallback = true;
          try {
            nextStream = await navigator.mediaDevices.getUserMedia({
              video: {
                width: { ideal: idealWidth },
                height: { ideal: idealHeight },
              },
              audio: false,
            });
          } catch (fallbackErr) {
            if (mountedRef.current && requestId === requestIdRef.current) {
              setIsStarting(false);
              resetActiveState();
              setError(classifyCameraError(fallbackErr));
            }
            return false;
          }
        } else {
          if (mountedRef.current && requestId === requestIdRef.current) {
            setIsStarting(false);
            resetActiveState();
            setError(classifyCameraError(err));
          }
          return false;
        }
      }

      // Guard against unmount or a newer request while awaiting permission
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        stopMediaStream(nextStream);
        return false;
      }

      const videoTrack = nextStream.getVideoTracks()[0];
      if (!videoTrack) {
        stopMediaStream(nextStream);
        setIsStarting(false);
        resetActiveState();
        setError({
          code: 'not-found',
          message: CAMERA_ERROR_MESSAGES['not-found'],
        });
        return false;
      }

      videoTrack.onended = () => {
        if (mountedRef.current && streamRef.current === nextStream) {
          streamRef.current = null;
          resetActiveState();
        }
      };

      streamRef.current = nextStream;

      const trackInfo = readTrackCapabilities(videoTrack);
      const settings = videoTrack.getSettings?.();
      const width = settings?.width ?? 0;
      const height = settings?.height ?? 0;
      const reportedFacing = settings?.facingMode;
      const resolvedFacing: CameraFacingMode =
        reportedFacing === 'user' || reportedFacing === 'environment'
          ? reportedFacing
          : usedFallback
            ? facingMode
            : targetFacing;

      setFacingMode(resolvedFacing);
      setStream(nextStream);
      setIsActive(true);
      setIsStarting(false);
      setCapabilities(trackInfo.capabilities);
      setZoomState(trackInfo.zoom);
      setTorchOn(trackInfo.torchOn);
      setResolution(width > 0 && height > 0 ? { width, height } : null);
      setError(null);

      await attachStreamToVideo(nextStream);

      return true;
    },
    [attachStreamToVideo, facingMode, idealHeight, idealWidth, resetActiveState]
  );

  const switchFacingMode = useCallback(async (): Promise<boolean> => {
    const nextFacing: CameraFacingMode =
      facingMode === 'environment' ? 'user' : 'environment';
    return startCamera(nextFacing);
  }, [facingMode, startCamera]);

  const toggleTorch = useCallback(
    async (forceState?: boolean): Promise<boolean> => {
      const videoTrack = streamRef.current?.getVideoTracks()[0];
      if (!videoTrack || !capabilities.torch) {
        return false;
      }

      const nextState = forceState ?? !torchOn;
      try {
        const constraint: ExtendedMediaTrackConstraintSet = { torch: nextState };
        await videoTrack.applyConstraints({ advanced: [constraint] });
        if (mountedRef.current) {
          setTorchOn(nextState);
        }
        return true;
      } catch {
        return false;
      }
    },
    [capabilities.torch, torchOn]
  );

  const setZoom = useCallback(
    async (value: number): Promise<boolean> => {
      const videoTrack = streamRef.current?.getVideoTracks()[0];
      if (!videoTrack || !capabilities.zoom) {
        return false;
      }

      const clamped = Math.min(
        capabilities.zoomMax,
        Math.max(capabilities.zoomMin, value)
      );

      try {
        const constraint: ExtendedMediaTrackConstraintSet = { zoom: clamped };
        await videoTrack.applyConstraints({ advanced: [constraint] });
        if (mountedRef.current) {
          setZoomState(clamped);
        }
        return true;
      } catch {
        return false;
      }
    },
    [capabilities.zoom, capabilities.zoomMax, capabilities.zoomMin]
  );

  // Re-attach stream if the <video> element mounts after camera started
  useEffect(() => {
    if (stream && videoRef.current && videoRef.current.srcObject !== stream) {
      void attachStreamToVideo(stream);
    }
  }, [attachStreamToVideo, stream]);

  // Update resolution once video metadata is available
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !stream) {
      return;
    }

    const handleLoadedMetadata = () => {
      if (mountedRef.current && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        setResolution({ width: videoEl.videoWidth, height: videoEl.videoHeight });
      }
    };

    videoEl.addEventListener('loadedmetadata', handleLoadedMetadata);
    return () => {
      videoEl.removeEventListener('loadedmetadata', handleLoadedMetadata);
    };
  }, [stream]);

  // Optional autoStart & guaranteed teardown on unmount
  useEffect(() => {
    mountedRef.current = true;
    if (autoStart) {
      void startCamera(initialFacingMode);
    }

    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
    // Intentionally run mount/unmount lifecycle once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    videoRef,
    stream,
    isActive,
    isStarting,
    facingMode,
    error,
    capabilities,
    torchOn,
    zoom,
    resolution,
    startCamera,
    stopCamera,
    switchFacingMode,
    toggleTorch,
    setZoom,
  };
}
