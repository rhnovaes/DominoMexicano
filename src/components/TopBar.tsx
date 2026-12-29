import {
  Flashlight,
  FlashlightOff,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Sun,
  SwitchCamera,
  Trophy,
} from 'lucide-react';
import type { LightingWarning } from '../vision';

export type HudStatusKind =
  | 'ready'
  | 'scanning'
  | 'locked'
  | 'paused'
  | 'demo'
  | 'warning'
  | 'error';

export interface TopBarProps {
  mode: 'camera' | 'demo';
  statusKind: HudStatusKind;
  statusLabel: string;
  lightingWarning: LightingWarning;
  cameraActive: boolean;
  torchSupported: boolean;
  torchOn: boolean;
  historyCount: number;
  onToggleTorch: () => void;
  onSwitchCamera: () => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
}

function getStatusClass(kind: HudStatusKind): string {
  switch (kind) {
    case 'locked':
      return 'status-pill status-pill--locked';
    case 'scanning':
      return 'status-pill status-pill--scanning';
    case 'warning':
      return 'status-pill status-pill--warning';
    case 'paused':
      return 'status-pill status-pill--paused';
    case 'error':
      return 'status-pill status-pill--error';
    case 'demo':
      return 'status-pill status-pill--demo';
    default:
      return 'status-pill';
  }
}

export function TopBar({
  mode,
  statusKind,
  statusLabel,
  lightingWarning,
  cameraActive,
  torchSupported,
  torchOn,
  historyCount,
  onToggleTorch,
  onSwitchCamera,
  onOpenSettings,
  onOpenHistory,
}: TopBarProps) {
  const showLightingWarning = lightingWarning !== 'none';

  return (
    <>
      <header className="top-bar">
        <div className="top-bar__left">
          <div className="brand-mark" aria-label="Dominó Mexicano">
            <img
              src="./assets/app-icon.png"
              alt=""
              className="brand-icon"
              width={30}
              height={30}
            />
            <div className="brand-text">
              <span className="brand-name">Dominó Mexicano</span>
              <span className="brand-sub">
                {mode === 'demo' ? 'Demonstração' : 'Tempo real'}
              </span>
            </div>
          </div>
        </div>

        <div className="top-bar__right">
          {mode === 'camera' && cameraActive && torchSupported && (
            <button
              id="btn-toggle-torch"
              type="button"
              className={`icon-btn ${torchOn ? 'icon-btn--active' : ''}`}
              onClick={onToggleTorch}
              aria-label={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
              aria-pressed={torchOn}
              title={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
            >
              {torchOn ? <Flashlight size={20} /> : <FlashlightOff size={20} />}
            </button>
          )}

          {mode === 'camera' && cameraActive && (
            <button
              id="btn-switch-camera"
              type="button"
              className="icon-btn"
              onClick={onSwitchCamera}
              aria-label="Alternar câmera frontal e traseira"
              title="Alternar câmera"
            >
              <SwitchCamera size={20} />
            </button>
          )}

          <button
            id="btn-open-settings"
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            aria-label="Abrir ajustes e calibração"
            title="Ajustes e calibração"
          >
            <SlidersHorizontal size={20} />
          </button>

          <button
            id="btn-open-history"
            type="button"
            className={`icon-btn ${historyCount > 0 ? 'icon-btn--has-badge' : ''}`}
            onClick={onOpenHistory}
            aria-label={
              historyCount > 0
                ? `Abrir placar (${historyCount} ${
                    historyCount === 1 ? 'rodada salva' : 'rodadas salvas'
                  })`
                : 'Abrir placar e histórico'
            }
            title="Placar e histórico"
          >
            <Trophy size={20} />
            {historyCount > 0 && (
              <span className="icon-btn__badge" aria-hidden="true">
                {historyCount > 99 ? '99+' : historyCount}
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="status-row">
        <div className={getStatusClass(statusKind)} role="status" aria-live="polite">
          <span className="status-dot" aria-hidden="true" />
          <span>{statusLabel}</span>
        </div>

        {showLightingWarning ? (
          <div
            className={`lighting-badge ${
              lightingWarning === 'too-dark'
                ? 'lighting-badge--low'
                : lightingWarning === 'too-bright'
                  ? 'lighting-badge--bright'
                  : 'lighting-badge--dim'
            }`}
            role="status"
          >
            {lightingWarning === 'too-dark' && (
              <>
                <Moon size={13} aria-hidden="true" />
                <span>Pouca luz</span>
              </>
            )}
            {lightingWarning === 'too-bright' && (
              <>
                <Sun size={13} aria-hidden="true" />
                <span>Muito claro</span>
              </>
            )}
            {lightingWarning === 'glare' && (
              <>
                <Sparkles size={13} aria-hidden="true" />
                <span>Reflexo</span>
              </>
            )}
          </div>
        ) : (
          mode === 'camera' &&
          cameraActive && (
            <div className="lighting-badge lighting-badge--good" aria-hidden="true">
              <Sun size={13} />
              <span>Luz ideal</span>
            </div>
          )
        )}
      </div>
    </>
  );
}
