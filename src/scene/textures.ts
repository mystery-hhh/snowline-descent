import * as THREE from 'three';
import { CONFIG } from '../config';
import { seeded } from './util';

const c = CONFIG.colors;
const FONT = '"Helvetica Neue", "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif';

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function finish(canvas: HTMLCanvasElement, repeat = false) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Wind-packed snow: bright base, faint blue troughs, a little glitter. */
export function snowTexture() {
  const size = 512;
  const { canvas, ctx } = canvasOf(size, size);
  ctx.fillStyle = c.snow;
  ctx.fillRect(0, 0, size, size);
  const random = seeded(9137);
  for (let i = 0; i < 90; i++) {
    const x = random() * size;
    const y = random() * size;
    const r = 18 + random() * 70;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, 'rgba(178,208,224,0.12)');
    gradient.addColorStop(1, 'rgba(178,208,224,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 9000; i++) {
    const x = random() * size;
    const y = random() * size;
    const alpha = 0.02 + random() * 0.07;
    ctx.fillStyle = random() > 0.55 ? `rgba(150,184,204,${alpha})` : `rgba(255,255,255,${alpha})`;
    ctx.fillRect(x, y, 1 + random() * 2.2, 1 + random() * 2.2);
  }
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.16 + random() * 0.4})`;
    ctx.fillRect(random() * size, random() * size, 1, 1);
  }
  return finish(canvas, true);
}

/** Fine ripples so flat white still catches the sun when the camera moves. */
export function snowNormalTexture() {
  const size = 256;
  const heights = new Float32Array(size * size);
  const random = seeded(2381);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const wx = (i / size) * Math.PI * 2;
    const wy = (j / size) * Math.PI * 2;
    heights[j * size + i] =
      0.16 * Math.sin(wx * 3 + Math.sin(wy * 2) * 1.6)
      + 0.1 * Math.sin(wy * 4 + wx)
      + 0.08 * Math.sin((wx + wy) * 7)
      + 0.14 * (random() - 0.5);
  }
  const { canvas, ctx } = canvasOf(size, size);
  const image = ctx.createImageData(size, size);
  const at = (i: number, j: number) => heights[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) * 2.4;
    const dy = (at(i, j + 1) - at(i, j - 1)) * 2.4;
    const length = Math.hypot(dx, dy, 1);
    const offset = (j * size + i) * 4;
    image.data[offset] = (-dx / length * 0.5 + 0.5) * 255;
    image.data[offset + 1] = (-dy / length * 0.5 + 0.5) * 255;
    image.data[offset + 2] = (1 / length * 0.5 + 0.5) * 255;
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/** Packed ice for kicker decks and the pool floor. */
export function packedIceTexture() {
  const size = 512;
  const { canvas, ctx } = canvasOf(size, size);
  ctx.fillStyle = '#cfe6f0';
  ctx.fillRect(0, 0, size, size);
  const random = seeded(5521);
  for (let i = 0; i < 44; i++) {
    ctx.beginPath();
    let x = random() * size;
    let y = random() * size;
    ctx.moveTo(x, y);
    for (let j = 0; j < 5; j++) {
      x += (random() - 0.5) * 160;
      y += (random() - 0.5) * 160;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + random() * 0.3})`;
    ctx.lineWidth = 0.7 + random() * 1.8;
    ctx.stroke();
  }
  for (let i = 0; i < 26; i++) {
    const y = random() * size;
    ctx.strokeStyle = `rgba(126,166,188,${0.05 + random() * 0.08})`;
    ctx.lineWidth = 2 + random() * 5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + (random() - 0.5) * 20);
    ctx.stroke();
  }
  return finish(canvas, true);
}

export function glowTexture() {
  const { canvas, ctx } = canvasOf(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,244,214,0.75)');
  gradient.addColorStop(0.6, 'rgba(255,224,170,0.22)');
  gradient.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return finish(canvas);
}

export type BannerStyle = {
  background?: string; ink?: string; accent?: string; stamp?: string; align?: 'left' | 'center';
  aspect?: number;
};

/** A fabric banner with a printed headline. The geometry is a plane, the look is the texture. */
export function bannerTexture(title: string, subtitle: string, style: BannerStyle = {}) {
  const { background = c.ink, ink = c.snow, accent = c.gate, stamp = '', align = 'left' } = style;
  const width = 1024;
  const height = Math.max(72, Math.round(1024 / (style.aspect ?? 1024 / 244)));
  const k = height / 244;
  const { canvas, ctx } = canvasOf(width, height);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, Math.max(4, 16 * k));
  ctx.fillRect(0, height - Math.max(3, 8 * k), width, Math.max(3, 8 * k));
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    ctx.beginPath();
    const x = width - 210 + i * 34;
    ctx.moveTo(x, 16 * k);
    ctx.lineTo(x + 26, 16 * k);
    ctx.lineTo(x - 30, height - 8 * k);
    ctx.lineTo(x - 56, height - 8 * k);
    ctx.closePath();
    ctx.fill();
  }
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  ctx.textBaseline = 'middle';
  const left = align === 'center' ? width / 2 : 58;
  ctx.fillStyle = ink;
  ctx.font = `800 ${Math.round(92 * k)}px ${FONT}`;
  ctx.letterSpacing = `${Math.max(1, 3 * k)}px`;
  ctx.fillText(title, left, height * 0.44);
  ctx.fillStyle = accent;
  ctx.font = `700 ${Math.round(34 * k)}px ${FONT}`;
  ctx.letterSpacing = `${Math.max(1, 5 * k)}px`;
  ctx.fillText(subtitle, left + (align === 'center' ? 0 : 2), height * 0.75);
  if (stamp) {
    ctx.fillStyle = ink;
    ctx.font = `700 ${Math.round(26 * k)}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(stamp, width - 56, height * 0.22);
  }
  return finish(canvas);
}

/** Small numbered gate plate. */
export function gatePlateTexture(index: number, stage: string) {
  const { canvas, ctx } = canvasOf(256, 160);
  ctx.fillStyle = c.ink;
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = index % 2 ? c.gateAlt : c.gate;
  ctx.fillRect(0, 0, 256, 10);
  ctx.fillStyle = c.snow;
  ctx.font = `800 92px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index).padStart(2, '0'), 128, 76);
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = c.gate;
  ctx.fillText(stage, 128, 136);
  return finish(canvas);
}

/** A little warning board beside each turtle. */
export function turtleSignTexture() {
  const { canvas, ctx } = canvasOf(384, 192);
  ctx.fillStyle = '#ff7a3d';
  ctx.fillRect(0, 0, 384, 192);
  ctx.fillStyle = c.ink;
  ctx.fillRect(14, 14, 356, 164);
  ctx.fillStyle = '#ffb24d';
  ctx.beginPath();
  ctx.moveTo(58, 136);
  ctx.lineTo(92, 62);
  ctx.lineTo(126, 136);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.moveTo(92, 82);
  ctx.lineTo(108, 122);
  ctx.lineTo(76, 122);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffb24d';
  ctx.fillRect(86, 126, 12, 10);
  ctx.fillStyle = c.snow;
  ctx.font = `800 52px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('绕行', 156, 86);
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = '#ffb24d';
  ctx.fillText('TURTLE  PATROL', 156, 132);
  return finish(canvas);
}

/** A jump warning board beside each snow barrier. */
export function jumpSignTexture() {
  const { canvas, ctx } = canvasOf(384, 192);
  ctx.fillStyle = '#ff7a3d';
  ctx.fillRect(0, 0, 384, 192);
  ctx.fillStyle = c.ink;
  ctx.fillRect(14, 14, 356, 164);
  ctx.strokeStyle = '#ffb24d';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(76, 132);
  ctx.lineTo(112, 62);
  ctx.lineTo(148, 132);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(112, 78);
  ctx.lineTo(112, 108);
  ctx.stroke();
  ctx.fillStyle = '#ffb24d';
  ctx.beginPath();
  ctx.arc(112, 122, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c.snow;
  ctx.font = `800 52px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('起跳', 164, 86);
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = '#ffb24d';
  ctx.fillText('JUMP  BARRIER', 164, 132);
  return finish(canvas);
}

export function diveSignTexture() {
  const { canvas, ctx } = canvasOf(512, 256);
  ctx.fillStyle = c.ink;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = c.gate;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.fillStyle = c.gate;
  ctx.font = `800 76px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('DIVE', 256, 106);
  ctx.fillStyle = c.snow;
  ctx.font = `700 38px ${FONT}`;
  ctx.letterSpacing = '6px';
  ctx.fillText('俯 冲', 256, 176);
  return finish(canvas);
}

/** Diagonal hazard chevrons used at every takeoff lip. */
export function chevronTexture() {
  const { canvas, ctx } = canvasOf(256, 64);
  ctx.fillStyle = c.gate;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = -2; i < 10; i++) {
    ctx.beginPath();
    const x = i * 36;
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 16, 64);
    ctx.lineTo(x + 46, 0);
    ctx.lineTo(x + 30, 0);
    ctx.closePath();
    ctx.fill();
  }
  return finish(canvas, true);
}

export function labelTexture(main: string, sub: string, background: string, ink: string) {
  const { canvas, ctx } = canvasOf(512, 192);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 66px ${FONT}`;
  ctx.fillText(main, 256, 82);
  ctx.font = `600 26px ${FONT}`;
  ctx.fillStyle = c.gate;
  ctx.fillText(sub, 256, 142);
  return finish(canvas);
}
