// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnergyWave } from './CanvasEffects';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fakeContext = {
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  arc: vi.fn(),
  stroke: vi.fn(),
  fill: vi.fn(),
  fillText: vi.fn(),
  globalAlpha: 1,
  strokeStyle: '',
  fillStyle: '',
  lineWidth: 1,
  font: '',
} as unknown as CanvasRenderingContext2D;

interface MotionQuery {
  matches: boolean;
  media: string;
  listeners: Set<() => void>;
  addEventListener: (_type: 'change', listener: () => void) => void;
  removeEventListener: (_type: 'change', listener: () => void) => void;
}

let container: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;
let hidden: boolean;
let motionQuery: MotionQuery;
let hiddenDescriptor: PropertyDescriptor | undefined;
let originalGetContext: HTMLCanvasElement['getContext'];

function installMatchMedia(reduced: boolean) {
  motionQuery = {
    matches: reduced,
    media: '(prefers-reduced-motion: reduce)',
    listeners: new Set(),
    addEventListener: (_type, listener) => { motionQuery.listeners.add(listener); },
    removeEventListener: (_type, listener) => { motionQuery.listeners.delete(listener); },
  };
  vi.stubGlobal('matchMedia', vi.fn(() => motionQuery));
}

function setReducedMotion(reduced: boolean) {
  motionQuery.matches = reduced;
  act(() => { motionQuery.listeners.forEach(listener => listener()); });
}

function setHidden(next: boolean) {
  hidden = next;
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);

  frames = new Map();
  nextFrameId = 1;
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, callback);
    return id;
  }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => { frames.delete(id); }));

  hidden = false;
  hiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });

  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = vi.fn(() => fakeContext) as unknown as HTMLCanvasElement['getContext'];

  installMatchMedia(false);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  frames.clear();
  vi.unstubAllGlobals();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  if (hiddenDescriptor) Object.defineProperty(document, 'hidden', hiddenDescriptor);
  else delete (document as unknown as { hidden?: boolean }).hidden;
});

describe('EnergyWave', () => {
  it('pauses while the page is hidden and resumes without duplicate frame loops', () => {
    act(() => root.render(<EnergyWave color="#fff" />));
    expect(frames.size).toBe(1);

    setHidden(true);
    expect(frames.size).toBe(0);

    setHidden(false);
    expect(frames.size).toBe(1);
    // 重复的可见事件不能叠加 rAF 循环。
    setHidden(false);
    expect(frames.size).toBe(1);
  });

  it('stops and restarts when reduced motion preference changes', () => {
    installMatchMedia(true);
    act(() => root.render(<EnergyWave color="#fff" />));
    expect(frames.size).toBe(0);

    setReducedMotion(false);
    expect(frames.size).toBe(1);

    setReducedMotion(true);
    expect(frames.size).toBe(0);
  });

  it('does not restart after unmount', () => {
    act(() => root.render(<EnergyWave color="#fff" />));
    act(() => root.unmount());
    expect(frames.size).toBe(0);
    setHidden(true);
    setHidden(false);
    expect(frames.size).toBe(0);
    // afterEach 仍会 unmount 一次；重新挂一个空根保持清理约定。
    root = createRoot(container);
  });
});
