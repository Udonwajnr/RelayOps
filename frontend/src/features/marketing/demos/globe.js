'use client';

import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from '@/components/ui/button';
import { prefersReducedMotion } from '../use-steps';
import { frameOf, PLACES, RADIUS } from './globe-model';

/** Degrees: Africa and Europe in the middle, where most of the land is. */
const CENTER = -6;
const SWAY = 14;
const SWAY_SECONDS = 26;
const ARC_SECONDS = 2.1;
const FRAME_MS = 1000 / 30;
const START = { seconds: 1.4, drag: 0 };

const frameAt = ({ seconds, drag }) =>
  frameOf(CENTER + drag + SWAY * Math.sin((seconds / SWAY_SECONDS) * 2 * Math.PI), seconds / ARC_SECONDS);

/**
 * An event that is handed from service to service. Decoration: the run below the
 * hero shows the same thing with real content. It moves only while it is visible.
 */
export function Globe({ className }) {
  const ref = useRef(null);
  const time = useRef(START);
  const pointer = useRef(null);
  const [frame, setFrame] = useState(() => frameAt(START));
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (isPaused || prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return undefined;
    let request = null;
    let last = 0;
    const draw = (now) => {
      request = requestAnimationFrame(draw);
      if (now - last < FRAME_MS) return;
      // After a pause, continue where it stopped instead of jumping.
      const seconds = time.current.seconds + Math.min(now - last, 100) / 1000;
      time.current = { ...time.current, seconds };
      last = now;
      setFrame(frameAt(time.current));
    };
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry.isIntersecting) request = requestAnimationFrame(draw);
    });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(request);
    };
  }, [isPaused]);

  const turn = (event) => {
    if (pointer.current === null) return;
    time.current = { ...time.current, drag: time.current.drag + (event.clientX - pointer.current) * 0.25 };
    pointer.current = event.clientX;
    setFrame(frameAt(time.current));
  };
  const release = () => {
    pointer.current = null;
  };
  const { layers, arcs, trail, head, active, places } = frame;

  return (
    <div className={className}>
      <svg
        ref={ref}
        aria-hidden
        viewBox="-320 -330 640 640"
        className="globe h-auto w-full"
        onPointerDown={(event) => {
          pointer.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={turn}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <defs>
          <radialGradient id="globe-body" cx="0.32" cy="0.22" r="0.95">
            <stop offset="0" stopColor="var(--sunken)" />
            <stop offset="0.55" stopColor="var(--surface)" />
            <stop offset="1" stopColor="var(--canvas)" />
          </radialGradient>
          <linearGradient id="globe-rim" x1="0.1" y1="0" x2="0.8" y2="1">
            <stop offset="0" stopColor="var(--accent)" />
            <stop offset="0.45" stopColor="var(--line-strong)" stopOpacity="0.5" />
            <stop offset="1" stopColor="var(--line)" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="globe-air">
            <stop offset="0.72" stopColor="var(--accent)" stopOpacity="0.1" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="-30" cy="-34" r="340" fill="url(#globe-air)" />
        <circle r={RADIUS} fill="url(#globe-body)" stroke="url(#globe-rim)" strokeWidth="1.5" />
        <g fill="none" stroke="var(--ink-muted)" strokeLinecap="round">
          {layers.map((path, index) => (
            <path key={index} d={path} strokeWidth={[4.6, 3.8, 2.8][index]} opacity={[0.95, 0.6, 0.3][index]} />
          ))}
        </g>
        <g fill="none" stroke="var(--accent)" strokeLinecap="round">
          {arcs.map((path, index) => (
            <path key={index} d={path} strokeWidth="1.25" opacity="0.35" />
          ))}
          <path d={trail} strokeWidth="3" />
        </g>
        {places.map(({ x, y, isVisible }, index) => {
          const { name, side } = PLACES[index];
          const isTarget = index === active || index === (active + 1) % PLACES.length;
          return (
            isVisible && (
              <g key={name} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
                <circle r="11" fill="var(--accent)" opacity={isTarget ? 0.25 : 0} className="transition-opacity duration-500" />
                <circle r="5" fill="var(--canvas)" stroke="var(--accent)" strokeWidth="2.5" />
                <text x={side === 'start' ? 17 : -17} y="6" textAnchor={side} className="globe-label">
                  {name}
                </text>
              </g>
            )
          );
        })}
        <circle cx={head.x.toFixed(1)} cy={head.y.toFixed(1)} r="6" fill="var(--ink)" />
      </svg>
      <IconButton
        label={isPaused ? 'Continue the animation' : 'Pause the animation'}
        icon={isPaused ? Play : Pause}
        size="sm"
        className="absolute right-2 bottom-2 motion-reduce:hidden"
        onClick={() => setIsPaused(!isPaused)}
      />
    </div>
  );
}
