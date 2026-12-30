import { describe, expect, it } from 'vitest';
import { selectLanguage } from './i18n';

describe('browser language selection', () => {
  it('recognizes regional variants and respects preference order', () => {
    expect(selectLanguage(['pt-BR', 'en-US'])).toBe('pt');
    expect(selectLanguage(['fr', 'pt-PT'])).toBe('pt');
    expect(selectLanguage(['en-GB', 'pt'])).toBe('en');
  });

  it('uses English when none of the requested languages is supported', () => {
    expect(selectLanguage([])).toBe('en');
    expect(selectLanguage(['es', 'de-DE'])).toBe('en');
  });
});
