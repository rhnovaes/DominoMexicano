import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GameSummaryModal } from './GameSummaryModal';
import { App } from '../App';

function summary(roundScores: number[], pendingScore?: number) {
  return renderToStaticMarkup(createElement(GameSummaryModal, {
    roundScores, pendingScore,
    totalScore: roundScores.reduce((sum, points) => sum + points, 0),
    onClose() {}, onResetGame() {}, onSaveScore() {},
  }));
}

describe('double-twelve scoreboard', () => {
  it('keeps the pending reading out of the total and preserves zero scores', () => {
    const markup = summary([232, 0], 17);
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain('10|10');
    expect(markup).toContain('<strong>17 pts</strong>');
    expect(markup).toContain('<strong>0 pts</strong>');
    expect(markup).toContain('232 pts');
    expect(markup).not.toContain('249 pts');
  });

  it('ends with exactly thirteen doubles from 12 to 0', () => {
    const markup = summary(Array(13).fill(10));
    expect(markup.match(/<li/g)).toHaveLength(13);
    for (let value = 12; value >= 0; value--) {
      expect(markup).toContain(`>${value}|${value}<`);
    }
    expect(markup).not.toContain('aria-current');
    expect(markup).toContain('130 pts');
  });
});

describe('zero-point shortcut', () => {
  it('uses the same action style as the camera in the control dock', () => {
    const markup = renderToStaticMarkup(createElement(App));
    const dock = markup.slice(markup.indexOf('<nav'), markup.indexOf('</nav>'));
    for (const id of ['btn-toggle-camera', 'btn-zero-round']) {
      expect(dock).toContain(`id="${id}" type="button" class="big-action big-action--secondary"`);
    }
  });

  it('is available with the camera off, including on the last round', () => {
    const roundScores = Array(12).fill(8);
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ roundScores }) },
    });
    try {
      expect(renderToStaticMarkup(createElement(App))).toContain('id="btn-zero-round"');
      roundScores.push(0);
      expect(renderToStaticMarkup(createElement(App))).not.toContain('id="btn-zero-round"');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
