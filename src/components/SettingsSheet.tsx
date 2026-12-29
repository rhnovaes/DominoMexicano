import { RotateCcw, X } from 'lucide-react';
import type { AppSettings } from '../hooks/useStorage';
import { DEMO_SCENARIOS } from '../vision';

export interface SettingsSheetProps {
  mode: 'camera' | 'demo';
  settings: AppSettings;
  scenarioIndex: number;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onSelectScenario: (index: number) => void;
  onResetSettings: () => void;
  onClose: () => void;
}

const SCENARIO_SHORT_LABELS: Record<string, string> = {
  'mao-completa': 'Mão Completa',
  'duplo-branco': 'Duplo Branco',
  'alta-pontuacao': 'Alta Pontuação',
  'classico-preto': 'Clássico Preto',
};

export function SettingsSheet({
  mode,
  settings,
  scenarioIndex,
  onUpdateSetting,
  onSelectScenario,
  onResetSettings,
  onClose,
}: SettingsSheetProps) {
  const sensitivityPct = Math.round(settings.sensitivity * 100);
  const activeScenario = DEMO_SCENARIOS[scenarioIndex] ?? DEMO_SCENARIOS[0];

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        id="sheet-settings"
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-settings-title"
      >
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div className="sheet-header__text">
            <h2 id="sheet-settings-title" className="sheet-title">
              Ajustes e calibração
            </h2>
            <p className="sheet-subtitle">
              Configure a regra do duplo branco e o comportamento da leitura.
            </p>
          </div>
          <button
            id="btn-close-settings"
            type="button"
            className="icon-btn icon-btn--sm icon-btn--ghost"
            onClick={onClose}
            aria-label="Fechar ajustes"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          <div className="settings-group">
            <h3 className="settings-group__title">Regras do jogo</h3>
            <div className="setting-row setting-row--gold">
              <div className="setting-row__info">
                <label htmlFor="toggle-double-blank-60" className="setting-row__label">
                  Duplo branco (0 | 0) vale 60 pontos
                </label>
                <span className="setting-row__desc">
                  Identificado pela ausência de pintas coloridas nas duas faces.
                </span>
              </div>
              <label className="toggle-switch toggle-switch--gold">
                <input
                  id="toggle-double-blank-60"
                  type="checkbox"
                  checked={settings.doubleBlankWorth60}
                  onChange={(e) =>
                    onUpdateSetting('doubleBlankWorth60', e.target.checked)
                  }
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </label>
            </div>
          </div>

          {mode === 'demo' && (
            <div className="settings-group">
              <h3 className="settings-group__title">Cenário da demonstração</h3>
              <div className="setting-row setting-row--stacked">
                <div
                  className="segmented-control"
                  style={{
                    gridTemplateColumns: '1fr 1fr',
                    gridAutoFlow: 'row',
                  }}
                  role="group"
                  aria-label="Escolher cenário de demonstração"
                >
                  {DEMO_SCENARIOS.map((scenario, idx) => (
                    <button
                      key={scenario.id}
                      id={`btn-scenario-${scenario.id}`}
                      type="button"
                      className={`segmented-control__btn ${
                        idx === scenarioIndex ? 'segmented-control__btn--active' : ''
                      }`}
                      onClick={() => onSelectScenario(idx)}
                      aria-pressed={idx === scenarioIndex}
                    >
                      {SCENARIO_SHORT_LABELS[scenario.id] ?? scenario.name}
                    </button>
                  ))}
                </div>
                <span className="setting-row__desc">{activeScenario.description}</span>
              </div>
            </div>
          )}

          <div className="settings-group">
            <h3 className="settings-group__title">Detecção visual</h3>

            <div className="setting-row setting-row--stacked">
              <div className="setting-row__head">
                <label htmlFor="range-sensitivity" className="setting-row__label">
                  Sensibilidade de leitura
                </label>
                <span className="range-value">{sensitivityPct}%</span>
              </div>
              <input
                id="range-sensitivity"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sensitivity}
                onChange={(e) =>
                  onUpdateSetting('sensitivity', parseFloat(e.target.value))
                }
                className="range-input"
              />
              <span className="setting-row__desc">
                Valores altos captam pintas amarelas claras; valores baixos evitam sombras e reflexos.
              </span>
            </div>

            <div className="setting-row">
              <div className="setting-row__info">
                <label htmlFor="toggle-pip-dots" className="setting-row__label">
                  Mostrar pontinhos detectados
                </label>
                <span className="setting-row__desc">
                  Marca visualmente cada pinta contada sobre o vídeo.
                </span>
              </div>
              <label className="toggle-switch">
                <input
                  id="toggle-pip-dots"
                  type="checkbox"
                  checked={settings.showPipDots}
                  onChange={(e) => onUpdateSetting('showPipDots', e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </label>
            </div>
          </div>

          <div className="settings-group">
            <h3 className="settings-group__title">Feedback</h3>

            <div className="setting-row">
              <div className="setting-row__info">
                <label htmlFor="toggle-sound" className="setting-row__label">
                  Sons sutis
                </label>
                <span className="setting-row__desc">
                  Aviso sonoro discreto ao travar a leitura ou salvar rodada.
                </span>
              </div>
              <label className="toggle-switch">
                <input
                  id="toggle-sound"
                  type="checkbox"
                  checked={settings.soundEnabled}
                  onChange={(e) => onUpdateSetting('soundEnabled', e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </label>
            </div>

            <div className="setting-row">
              <div className="setting-row__info">
                <label htmlFor="toggle-haptics" className="setting-row__label">
                  Vibração háptica
                </label>
                <span className="setting-row__desc">
                  Pequeno toque tátil ao interagir e estabilizar pontos.
                </span>
              </div>
              <label className="toggle-switch">
                <input
                  id="toggle-haptics"
                  type="checkbox"
                  checked={settings.hapticEnabled}
                  onChange={(e) => onUpdateSetting('hapticEnabled', e.target.checked)}
                />
                <span className="toggle-switch__track" aria-hidden="true" />
              </label>
            </div>
          </div>

          <div className="settings-group">
            <h3 className="settings-group__title">Privacidade</h3>
            <div className="setting-row">
              <div className="setting-row__info">
                <span className="setting-row__label">
                  100% local e anônimo
                </span>
                <span className="setting-row__desc">
                  Sem conta, sem login, sem senha e sem upload de imagens. Apenas totais anônimos de rodadas e preferências técnicas ficam salvos neste aparelho.
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="sheet-footer">
          <button
            id="btn-reset-settings"
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onResetSettings}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Restaurar padrões</span>
          </button>

          <button
            id="btn-done-settings"
            type="button"
            className="btn btn--primary btn--sm"
            onClick={onClose}
          >
            Concluir
          </button>
        </div>
      </div>
    </>
  );
}
