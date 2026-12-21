import React, { useEffect, useRef, useState } from "react";

interface SignaturePadProps {
  onChange: (data: { strokeCount: number; dataUrl: string }) => void;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({ onChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [strokeCount, setStrokeCount] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = 560;
    const height = 150;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#1d232a";
    }
  }, []);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = 560 / rect.width;
    const scaleY = 150 / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const nextCount = strokeCount + 1;
    setStrokeCount(nextCount);
    onChange({ strokeCount: nextCount, dataUrl: canvas.toDataURL("image/png") });
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, 560, 150);
    setStrokeCount(0);
    onChange({ strokeCount: 0, dataUrl: "" });
  };

  const handleDrawSample = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, 560, 150);
    ctx.beginPath();
    ctx.moveTo(75, 98);
    ctx.bezierCurveTo(95, 34, 130, 36, 126, 95);
    ctx.bezierCurveTo(123, 118, 155, 60, 185, 76);
    ctx.bezierCurveTo(205, 86, 222, 64, 248, 84);
    ctx.bezierCurveTo(275, 104, 305, 45, 336, 78);
    ctx.bezierCurveTo(360, 102, 405, 62, 465, 82);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(90, 112);
    ctx.lineTo(445, 106);
    ctx.stroke();

    setStrokeCount(2);
    onChange({ strokeCount: 2, dataUrl: canvas.toDataURL("image/png") });
  };

  return (
    <div>
      <div className="sig-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="sig-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {strokeCount === 0 && (
          <div className="sig-placeholder">
            Caregiver signs here with finger or mouse
          </div>
        )}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: 8,
        }}
      >
        <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>
          {strokeCount > 0
            ? `Captured ${strokeCount} stroke${strokeCount > 1 ? "s" : ""} locally`
            : "No strokes yet"}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDrawSample}
          >
            Draw Sample Signature
          </button>
          <button type="button" className="btn btn-sm" onClick={handleClear}>
            Clear
          </button>
        </div>
      </div>
    </div>
  );
};
