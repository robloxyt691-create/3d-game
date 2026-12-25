import { useRef, type PointerEvent, type RefObject } from "react";

import { controls } from "../input";

const STICK_RADIUS = 52;

function Joystick() {
  const knob = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);

  const update = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - (rect.left + rect.width / 2);
    let y = e.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(x, y);
    if (len > STICK_RADIUS) {
      x = (x / len) * STICK_RADIUS;
      y = (y / len) * STICK_RADIUS;
    }
    controls.joyX = x / STICK_RADIUS;
    controls.joyY = -y / STICK_RADIUS;
    if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
  };

  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    controls.joyX = 0;
    controls.joyY = 0;
    if (knob.current) knob.current.style.transform = "translate(0px, 0px)";
  };

  return (
    <div
      aria-label="Move"
      className="pointer-events-auto flex size-36 touch-none items-center justify-center rounded-full border border-border bg-background/50 backdrop-blur-sm"
      onPointerDown={(e) => {
        e.stopPropagation();
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => {
        if (pointer.current === e.pointerId) update(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div ref={knob} className="size-16 rounded-full bg-primary/80 shadow-md" />
    </div>
  );
}

export function Hud({ coordRef }: { coordRef: RefObject<HTMLSpanElement | null> }) {
  return (
    <div className="pointer-events-none absolute inset-0 text-foreground">
      <div className="absolute left-4 top-4 rounded-lg border border-border bg-background/70 px-3 py-2 backdrop-blur-sm">
        <h1 className="text-sm font-semibold tracking-wide">Gridwalk</h1>
        <p className="font-mono text-xs text-muted-foreground">
          Square <span ref={coordRef}>0, 0</span>
        </p>
      </div>

      <div className="absolute right-4 top-4 hidden rounded-lg border border-border bg-background/70 px-3 py-2 text-xs text-muted-foreground backdrop-blur-sm pointer-fine:block">
        <p>
          <span className="font-semibold text-foreground">W A S D</span> move
        </p>
        <p>
          <span className="font-semibold text-foreground">Shift</span> run
        </p>
        <p>
          <span className="font-semibold text-foreground">Space</span> jump
        </p>
        <p>
          <span className="font-semibold text-foreground">Drag</span> look around
        </p>
        <p>
          <span className="font-semibold text-foreground">Wheel</span> zoom
        </p>
        <p>
          <span className="font-semibold text-foreground">`</span> first person
        </p>
      </div>

      <div className="absolute inset-x-6 bottom-20 hidden items-end justify-between pointer-coarse:flex">
        <Joystick />
        <button
          type="button"
          className="pointer-events-auto size-20 touch-none rounded-full border border-border bg-background/50 text-sm font-semibold backdrop-blur-sm"
          onPointerDown={(e) => {
            e.stopPropagation();
            controls.jumpHeld = true;
          }}
          onPointerUp={() => {
            controls.jumpHeld = false;
          }}
          onPointerCancel={() => {
            controls.jumpHeld = false;
          }}
          onPointerLeave={() => {
            controls.jumpHeld = false;
          }}
        >
          Jump
        </button>
      </div>
    </div>
  );
}
