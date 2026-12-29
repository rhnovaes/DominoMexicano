import { Camera, PlayCircle } from 'lucide-react';
import type { CameraError } from '../hooks/useCamera';

export interface WelcomeOverlayProps {
  isStartingCamera: boolean;
  cameraError: CameraError | null;
  doubleBlankWorth60: boolean;
  onStartCamera: () => void;
  onStartDemo: () => void;
}

export function WelcomeOverlay({
  isStartingCamera,
  cameraError,
  doubleBlankWorth60,
  onStartCamera,
  onStartDemo,
}: WelcomeOverlayProps) {
  return (
    <div
      id="welcome-overlay"
      className="welcome-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-title"
    >
      <div className="welcome-card">
        <div className="welcome-hero">
          <img
            src="./assets/hero-table.png"
            alt="Peças de dominó mexicano duplo-12 coloridas sobre mesa de nogueira"
            className="welcome-hero-img"
          />
        </div>

        <div className="welcome-body">
          <span className="welcome-eyebrow">
            <Camera size={12} aria-hidden="true" />
            <span>Leitura em tempo real</span>
          </span>

          <h1 id="welcome-title" className="welcome-title">
            Dominó Mexicano
          </h1>

          <p className="welcome-desc">
            Aponte a câmera para suas peças Duplo-12 e conte os pontos na hora — com pintas coloridas (0 a 12 por lado) e sem precisar tirar foto.
          </p>

          <div className="double-blank-callout">
            <img
              src="./assets/double-blank-badge.png"
              alt="Peça duplo branco 0 e 0 com pino central de latão"
              className="double-blank-callout__img"
              width={56}
              height={56}
            />
            <div className="double-blank-callout__content">
              <span className="double-blank-callout__title">
                Regra do Duplo Branco
              </span>
              <span className="double-blank-callout__desc">
                Ausência de pintas nas duas faces (0{'\u00A0'}|{'\u00A0'}0).
              </span>
            </div>
            <span className="double-blank-callout__pts">
              {doubleBlankWorth60 ? '60 pts' : '0 pts'}
            </span>
          </div>

          {cameraError && (
            <div id="welcome-camera-error" className="welcome-error" role="alert">
              {cameraError.message}
            </div>
          )}

          <div className="welcome-actions">
            <button
              id="btn-start-camera"
              type="button"
              className="btn btn--primary btn--lg btn--block"
              onClick={onStartCamera}
              disabled={isStartingCamera}
            >
              {isStartingCamera ? (
                <>
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M21 12a9 9 0 1 1-6.219-8.56">
                      <animateTransform
                        attributeName="transform"
                        type="rotate"
                        from="0 12 12"
                        to="360 12 12"
                        dur="0.8s"
                        repeatCount="indefinite"
                      />
                    </path>
                  </svg>
                  <span>Abrindo câmera…</span>
                </>
              ) : (
                <>
                  <Camera size={18} aria-hidden="true" />
                  <span>Abrir câmera em tempo real</span>
                </>
              )}
            </button>

            <button
              id="btn-start-demo"
              type="button"
              className="btn btn--secondary btn--lg btn--block"
              onClick={onStartDemo}
            >
              <PlayCircle size={18} aria-hidden="true" />
              <span>Testar demonstração ao vivo</span>
            </button>
          </div>

          <p className="welcome-footnote">
            Sem login, sem senha e sem coleta de dados pessoais. Tudo acontece ao vivo no seu aparelho — nenhuma imagem é enviada.
          </p>
        </div>
      </div>
    </div>
  );
}
