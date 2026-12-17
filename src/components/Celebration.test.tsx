// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Celebration from './Celebration';
import { celebrationDuration } from './celebration-types';

describe('Celebration', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('renders distinct streamer, fireworks and trophy layers', () => {
    const root = createRoot(host);
    act(() => root.render(<Celebration active type="streamers" seed={3} />));
    expect(document.body.querySelector('[data-testid="streamers-celebration"]')).not.toBeNull();

    act(() => root.render(<Celebration key="fireworks" active type="fireworks" seed={3} />));
    expect(document.body.querySelector('[data-testid="fireworks-celebration"]')).not.toBeNull();

    act(() => root.render(<Celebration key="trophy" active type="trophy" seed={3} />));
    expect(document.body.querySelector('[data-testid="trophy-celebration"]')).not.toBeNull();
    expect(document.body.querySelector('[data-testid="fireworks-celebration"]')).not.toBeNull();
    act(() => root.unmount());
  });

  it('removes streamers after their bounded duration', () => {
    const root = createRoot(host);
    const duration = celebrationDuration('streamers');
    act(() => root.render(<Celebration active type="streamers" />));
    act(() => vi.advanceTimersByTime(duration));
    expect(document.body.querySelector('[data-testid="streamers-celebration"]')).toBeNull();
    act(() => root.unmount());
  });

  it('keeps confetti mounted until the last particle has landed', () => {
    const root = createRoot(host);
    act(() => root.render(<Celebration active type="confetti" seed={7} />));
    // 旧时长 3200ms 会把仍在半空的彩带整层卸载；delay 最长 2s、duration 最长 5s。
    act(() => vi.advanceTimersByTime(3_200));
    expect(document.body.querySelector('.animate-confetti')).not.toBeNull();
    act(() => vi.advanceTimersByTime(celebrationDuration('confetti') - 3_200));
    expect(document.body.querySelector('.animate-confetti')).toBeNull();
    act(() => root.unmount());
  });

  it('budgets enough lifetime for every confetti-bearing layer', () => {
    expect(celebrationDuration('confetti')).toBeGreaterThanOrEqual(7_000);
    expect(celebrationDuration('fireworks')).toBeGreaterThanOrEqual(7_000);
    expect(celebrationDuration('trophy')).toBeGreaterThanOrEqual(7_000);
  });

  it('removes the fixed layer once active turns off', () => {
    const root = createRoot(host);
    act(() => root.render(<Celebration active type="streamers" seed={1} />));
    expect(document.body.querySelector('[data-testid="streamers-celebration"]')).not.toBeNull();
    act(() => root.render(<Celebration active={false} type="streamers" seed={1} />));
    expect(document.body.querySelector('[data-testid="streamers-celebration"]')).toBeNull();
    act(() => root.unmount());
  });
});
