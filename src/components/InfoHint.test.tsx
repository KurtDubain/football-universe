// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import InfoHint from './InfoHint';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<InfoHint label="数据说明">只保留最近 25 季</InfoHint>));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function trigger(): HTMLButtonElement {
  const button = container.querySelector('button');
  if (!button) throw new Error('trigger not rendered');
  return button;
}

function panel(): HTMLElement | null {
  return container.querySelector('[role="tooltip"]');
}

describe('InfoHint', () => {
  it('starts collapsed and exposes the label', () => {
    expect(trigger().getAttribute('aria-label')).toBe('数据说明');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(panel()).toBeNull();
  });

  it('toggles on click and keeps the panel linked to the trigger', () => {
    act(() => trigger().click());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(panel()?.textContent).toContain('只保留最近 25 季');
    expect(panel()?.id).toBe(trigger().getAttribute('aria-controls'));

    act(() => trigger().click());
    expect(panel()).toBeNull();
  });

  it('opens on focus and closes on Escape', () => {
    act(() => trigger().focus());
    expect(panel()).not.toBeNull();

    act(() => trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(panel()).toBeNull();
  });
});
