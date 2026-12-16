import type { Point } from '../../types/harmony';
import {
  getCameraFrameCorners,
  sampleCameraMotionPath
} from '../../utils/cameraUtils';
import type { StageOverlayParams } from './stageOverlayTypes';

type CameraOverlayParams = Pick<StageOverlayParams,
  'ctx' | 'zoom' | 'canvasWidth' | 'canvasHeight' | 'cropMode' | 'activeLayerId' | 'currentFrame' |
  'totalFrames' | 'isThroughCamera' | 'cameraGuides' | 'showCameraFrame' | 'showSafeArea' |
  'activeCamLayer' | 'activeCamState'
>;

export function drawCameraOverlay({
  ctx, zoom, canvasWidth, canvasHeight, cropMode, activeLayerId, currentFrame, totalFrames,
  isThroughCamera, cameraGuides, showCameraFrame, showSafeArea = false, activeCamLayer, activeCamState
}: CameraOverlayParams): void {
  // Interactive 2D Camera Overlay (Stage Mode) OR Cinema Passepartout (Camera View Mode)
  if (activeCamLayer && activeCamState && !cropMode) {
    const isCamSelected = activeLayerId === activeCamLayer.id;
    if (isThroughCamera) {
      // Cinema passepartout dark border outside the camera output frame + subtle safe guides
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.beginPath();
      ctx.rect(-10000, -10000, 20000, 20000);
      ctx.rect(0, 0, canvasWidth, canvasHeight);
      ctx.fill('evenodd');

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2 / zoom;
      ctx.strokeRect(0, 0, canvasWidth, canvasHeight);

      if (cameraGuides) {
        // Rule of Thirds
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 1 / zoom;
        ctx.beginPath();
        ctx.moveTo(canvasWidth / 3, 0);
        ctx.lineTo(canvasWidth / 3, canvasHeight);
        ctx.moveTo((canvasWidth * 2) / 3, 0);
        ctx.lineTo((canvasWidth * 2) / 3, canvasHeight);
        ctx.moveTo(0, canvasHeight / 3);
        ctx.lineTo(canvasWidth, canvasHeight / 3);
        ctx.moveTo(0, (canvasHeight * 2) / 3);
        ctx.lineTo(canvasWidth, (canvasHeight * 2) / 3);
        ctx.stroke();

        // Title Safe (80%)
        ctx.setLineDash([7 / zoom, 5 / zoom]);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.strokeRect(canvasWidth * 0.1, canvasHeight * 0.1, canvasWidth * 0.8, canvasHeight * 0.8);
      }
      ctx.restore();
    } else {
      // Stage / Edit View: draw the animated 2D Camera framing box + Motion Path + Interactive Handles!
      const corners = getCameraFrameCorners(activeCamState, canvasWidth, canvasHeight);
      ctx.save();

      // Subtle darkened surround when Camera layer is selected so framing stands out immediately
      if (isCamSelected) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
        ctx.beginPath();
        ctx.rect(-10000, -10000, 20000, 20000);
        ctx.moveTo(corners.tl.x, corners.tl.y);
        ctx.lineTo(corners.tr.x, corners.tr.y);
        ctx.lineTo(corners.br.x, corners.br.y);
        ctx.lineTo(corners.bl.x, corners.bl.y);
        ctx.closePath();
        ctx.fill('evenodd');
      }

      // Camera Motion Path (trajectory curve + per-frame timing dots + keyframe diamonds — Harmony / After Effects style!)
      const motionPts = sampleCameraMotionPath(activeCamLayer, totalFrames);
      if (motionPts.length >= 2) {
        ctx.save();
        ctx.strokeStyle = isCamSelected ? 'rgba(56, 189, 248, 0.85)' : 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = (isCamSelected ? 2 : 1.2) / zoom;
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(canvasWidth / 2 + motionPts[0].x, canvasHeight / 2 + motionPts[0].y);
        for (let i = 1; i < motionPts.length; i++) {
          ctx.lineTo(canvasWidth / 2 + motionPts[i].x, canvasHeight / 2 + motionPts[i].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Per-frame timing dots & keyframe diamonds
        for (const mp of motionPts) {
          const px = canvasWidth / 2 + mp.x;
          const py = canvasHeight / 2 + mp.y;
          if (mp.isKey) {
            const d = (isCamSelected ? 6 : 4.5) / zoom;
            ctx.fillStyle = mp.frame === currentFrame ? '#f59e0b' : '#38bdf8';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.2 / zoom;
            ctx.beginPath();
            ctx.moveTo(px, py - d);
            ctx.lineTo(px + d, py);
            ctx.lineTo(px, py + d);
            ctx.lineTo(px - d, py);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (isCamSelected) {
            ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
            ctx.beginPath();
            ctx.arc(px, py, 2.2 / zoom, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Camera Framing Box
      ctx.strokeStyle = isCamSelected ? '#38bdf8' : 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = (isCamSelected ? 2.4 : 1.6) / zoom;
      ctx.beginPath();
      ctx.moveTo(corners.tl.x, corners.tl.y);
      ctx.lineTo(corners.tr.x, corners.tr.y);
      ctx.lineTo(corners.br.x, corners.br.y);
      ctx.lineTo(corners.bl.x, corners.bl.y);
      ctx.closePath();
      ctx.stroke();

      // Internal Guides (Rule of Thirds + Center Crosshair)
      if (cameraGuides) {
        const lerp2 = (a: Point, b: Point, t: number) => ({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t
        });
        ctx.strokeStyle = isCamSelected ? 'rgba(56, 189, 248, 0.35)' : 'rgba(56, 189, 248, 0.2)';
        ctx.lineWidth = 1 / zoom;
        ctx.beginPath();
        for (const t of [1 / 3, 2 / 3]) {
          const topP = lerp2(corners.tl, corners.tr, t);
          const botP = lerp2(corners.bl, corners.br, t);
          ctx.moveTo(topP.x, topP.y);
          ctx.lineTo(botP.x, botP.y);
          const leftP = lerp2(corners.tl, corners.bl, t);
          const rightP = lerp2(corners.tr, corners.br, t);
          ctx.moveTo(leftP.x, leftP.y);
          ctx.lineTo(rightP.x, rightP.y);
        }
        ctx.stroke();

        // Center crosshair
        const ch = 10 / zoom;
        ctx.strokeStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(corners.center.x - ch, corners.center.y);
        ctx.lineTo(corners.center.x + ch, corners.center.y);
        ctx.moveTo(corners.center.x, corners.center.y - ch);
        ctx.lineTo(corners.center.x, corners.center.y + ch);
        ctx.stroke();
      }

      // Interactive Corner Zoom Handles + Top Rotation Handle when Camera Layer is selected!
      if (isCamSelected) {
        const hs = 9 / zoom;
        for (const hp of [corners.tl, corners.tr, corners.br, corners.bl]) {
          ctx.fillStyle = '#e0f2fe';
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 1.6 / zoom;
          ctx.fillRect(hp.x - hs / 2, hp.y - hs / 2, hs, hs);
          ctx.strokeRect(hp.x - hs / 2, hp.y - hs / 2, hs, hs);
        }
        // Stem + circular rotation handle
        const topMid = { x: (corners.tl.x + corners.tr.x) / 2, y: (corners.tl.y + corners.tr.y) / 2 };
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5 / zoom;
        ctx.beginPath();
        ctx.moveTo(topMid.x, topMid.y);
        ctx.lineTo(corners.rotHandle.x, corners.rotHandle.y);
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(corners.rotHandle.x, corners.rotHandle.y, 6.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Compact Camera Label Badge on top-left of camera box
      ctx.save();
      ctx.translate(corners.tl.x, corners.tl.y);
      ctx.rotate((activeCamState.rotation * Math.PI) / 180);
      const labelText = `CAM  ${activeCamState.zoom.toFixed(2)}x${Math.abs(activeCamState.rotation) >= 0.5 ? `  ${activeCamState.rotation.toFixed(0)}°` : ''}`;
      const fontSize = Math.max(10, Math.round(12 / zoom));
      ctx.font = `600 ${fontSize}px 'Segoe UI', sans-serif`;
      const tw = ctx.measureText(labelText).width + 12 / zoom;
      const th = fontSize + 6 / zoom;
      ctx.fillStyle = isCamSelected ? '#0284c7' : 'rgba(2, 132, 199, 0.75)';
      ctx.fillRect(0, -th - 2 / zoom, tw, th);
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 6 / zoom, -th / 2 - 2 / zoom);
      ctx.restore();

      ctx.restore();
    }
  } else if (showCameraFrame) {
    // Static camera frame
    ctx.save();
    ctx.strokeStyle = '#3a86ff';
    ctx.lineWidth = 2 / zoom;
    ctx.strokeRect(0, 0, canvasWidth, canvasHeight);
    ctx.restore();
  }

  if (showSafeArea && !cropMode) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 165, 0, 0.35)';
    ctx.setLineDash([8 / zoom, 6 / zoom]);
    ctx.lineWidth = 1 / zoom;
    if (activeCamLayer && activeCamState && !isThroughCamera) {
      const { tl, tr, br, bl, center } = getCameraFrameCorners(activeCamState, canvasWidth, canvasHeight);
      ctx.translate(center.x, center.y);
      ctx.scale(0.9, 0.9);
      ctx.translate(-center.x, -center.y);
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(tr.x, tr.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(bl.x, bl.y);
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.strokeRect(canvasWidth * 0.05, canvasHeight * 0.05, canvasWidth * 0.9, canvasHeight * 0.9);
    }
    ctx.restore();
  }
}
