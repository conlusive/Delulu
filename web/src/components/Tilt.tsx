"use client";

import { useRef, type ReactNode } from "react";

const MAX_DEG = 9;

/** Tilts its child towards the pointer and sweeps a light across it. Touch and reduced motion get a still child. */
export function Tilt({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  function move(event: React.PointerEvent<HTMLDivElement>) {
    const node = ref.current;
    if (!node || event.pointerType !== "mouse") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = node.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    node.style.setProperty("--ry", `${x * MAX_DEG * 2}deg`);
    node.style.setProperty("--rx", `${-y * MAX_DEG * 2}deg`);
    node.style.setProperty("--gx", `${(x + 0.5) * 100}%`);
    node.style.setProperty("--gy", `${(y + 0.5) * 100}%`);
  }

  function reset() {
    const node = ref.current;
    if (!node) return;
    for (const name of ["--rx", "--ry"]) node.style.setProperty(name, "0deg");
  }

  return (
    <div className={`[perspective:1100px] ${className}`} onPointerMove={move} onPointerLeave={reset}>
      <div
        ref={ref}
        className="relative transition-transform duration-200 ease-out [transform-style:preserve-3d] [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))]"
      >
        {children}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-xl opacity-0 mix-blend-soft-light transition-opacity duration-200 [div:hover>&]:opacity-100"
          style={{ background: "radial-gradient(40% 40% at var(--gx,50%) var(--gy,50%), #fff, transparent)" }}
        />
      </div>
    </div>
  );
}
