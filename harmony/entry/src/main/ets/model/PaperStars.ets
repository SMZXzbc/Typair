import { StickerRect } from './StickerDragState';
export interface PaperPoint { x: number; y: number; }
export type PaperRect = StickerRect;
export interface PaperBurst { serial: number; room: string; own: boolean; point: PaperPoint; bornAt: number; }
export interface PaperStar { id: number; x: number; y: number; dx: number; dy: number; size: number; gold: boolean; rotation: number; }
// Evaluated by the frame animator, rather than by implicit-animation endpoints.
export function paperStarOpacity(progress: number): number {
  const t = Math.max(0, Math.min(1, progress));
  return t < .18 ? .92 * t / .18 : t > .65 ? .92 * (1-t) / .35 : .92;
}
export function validPaperPoint(point: PaperPoint): boolean {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}
export function blankPaperPoint(x: number, y: number, panel: PaperRect, content: PaperRect): PaperPoint | null {
  if (panel.width < 40 || panel.height < 70 || !Number.isFinite(x) || !Number.isFinite(y)) { return null; }
  const top = Math.max(panel.y + 42, content.y + content.height + 10);
  if (x < panel.x + 12 || x > panel.x + panel.width - 12 || y < top || y > panel.y + panel.height - 34) { return null; }
  return { x: (x - panel.x) / panel.width, y: (y - panel.y) / panel.height };
}
export class PaperHold {
  active: boolean = false;
  private started: number = 0;
  private x: number = 0;
  private y: number = 0;
  private point: PaperPoint = { x: .5, y: .62 };
  begin(x: number, y: number, point: PaperPoint, time: number): void {
    this.cancel(); if (!validPaperPoint(point)) { return; }
    this.x = x; this.y = y; this.point = point; this.started = time; this.active = true;
  }
  move(x: number, y: number): void { if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x - this.x, y - this.y) > 9) { this.cancel(); } }
  fire(time: number): PaperPoint | null { if (!this.active || time - this.started < 550) { return null; } const point = this.point; this.cancel(); return point; }
  cancel(): void { this.active = false; }
}
export function paperStars(point: PaperPoint, width: number, height: number, serial: number): PaperStar[] {
  const x = Math.max(12, Math.min(width - 12, point.x * width)), y = Math.max(20, Math.min(height - 12, point.y * height));
  const stars: PaperStar[] = [];
  for (let i = 0; i < 6; i++) {
    const dx = Math.max(10 - x, Math.min(width - 10 - x, Math.cos(i * 2.4 + serial) * (28 + i % 3 * 14)));
    stars.push({ id: i, x: x, y: y, dx: dx, dy: -Math.min(Math.max(0, y - 14), 50 + (i * 29 + serial) % 75), size: 10 + (i * 7 + serial) % 13, gold: i % 3 === 0, rotation: 25 + i * 23 });
  }
  return stars;
}
