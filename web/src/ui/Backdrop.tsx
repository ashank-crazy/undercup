import { useEffect, useRef } from "react";
import { type Backdrop as Handle, type Scene, paint, startBackdrop } from "../backdrop";

/** The halftone still life behind every page. Each page has its own inks. */
export function Backdrop({ scene }: { scene: Scene }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<Handle | null>(null);
  const first = useRef(scene);

  useEffect(() => {
    const h = startBackdrop(canvas.current!, first.current);
    handle.current = h;
    document.documentElement.classList.toggle("no-gl", !h);
    return () => {
      h?.stop();
      handle.current = null;
    };
  }, []);

  useEffect(() => {
    paint(scene);
    handle.current?.setScene(scene);
  }, [scene]);

  return <canvas ref={canvas} className="backdrop" aria-hidden="true" />;
}
