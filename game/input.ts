import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Canvas } from "@react-three/fiber";

import { controls, isGameKey, toggleFirstPerson, turnCamera, zoomCamera } from "./input";
import { World } from "./scene/World";
import { Hud } from "./ui/Hud";

export function Game() {
  const wrapper = useRef<HTMLDivElement>(null);
  const coordRef = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Backquote") {
        e.preventDefault();
        if (!e.repeat) toggleFirstPerson();
        return;
      }
      if (!isGameKey(e.code)) return;
      e.preventDefault();
      controls.keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => {
      controls.keys.delete(e.code);
    };
    const clear = () => controls.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, []);

  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    // Native listeners: React's wheel listener is passive and cannot stop page scroll or pinch zoom.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomCamera(e.deltaY, e.deltaMode);
    };
    const onMenu = (e: MouseEvent) => e.preventDefault();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", onMenu);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onMenu);
    };
  }, []);

  const onReady = useCallback(() => {
    if (wrapper.current) wrapper.current.dataset["sceneReady"] = "1";
    setReady(true);
  }, []);

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  return (
    <div
      ref={wrapper}
      className="fixed inset-0 cursor-grab touch-none select-none overflow-hidden bg-background active:cursor-grabbing"
      onPointerDown={(e) => {
        if (drag.current) return;
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        turnCamera(e.clientX - d.x, e.clientY - d.y);
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <Canvas shadows dpr={[1, 1.5]} camera={{ fov: 55, near: 0.1, far: 260, position: [0, 5, 9] }}>
        <World coordRef={coordRef} onReady={onReady} />
      </Canvas>
      <Hud coordRef={coordRef} />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-background text-sm text-muted-foreground">
          Loading…
        </div>
      )}
    </div>
  );
}
