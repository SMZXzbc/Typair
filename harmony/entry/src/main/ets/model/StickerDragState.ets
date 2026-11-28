import { StickerPlacement, StickerTrailPoint } from './Models';
import { resampleTrail } from './StickerFlight';
import { ownSticker } from './ChatCatalog';

export interface StickerRect { x: number; y: number; width: number; height: number; }
export const EMPTY_STICKER_RECT: StickerRect = { x: 0, y: 0, width: 0, height: 0 };
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
export function stickerFrame(stage: StickerRect, point: StickerPlacement): StickerRect {
  if(point.corner) {return {x:stage.x+stage.width-46,y:stage.y-36,width:44,height:44};}
  const compact = stage.width < 172 || stage.height < 190;
  const width = compact ? 54 : 156, height = compact ? 54 : 174;
  return { x: stage.x + 8 + clamp(point.x, 0, 1) * Math.max(0, stage.width - width - 16),
    y: stage.y + 8 + clamp(point.y, 0, 1) * Math.max(0, stage.height - height - 16), width: width, height: height };
}
export function stickerPoint(stage: StickerRect, x: number, y: number): StickerPlacement | null {
  if (stage.width < 72 || stage.height < 72 || x < stage.x || x > stage.x + stage.width || y < stage.y || y > stage.y + stage.height) { return null; }
  const frame = stickerFrame(stage, { x: 0.5, y: 0.5 });
  const rangeX = stage.width - frame.width - 16, rangeY = stage.height - frame.height - 16;
  return { x: rangeX > 0 ? clamp((x - stage.x - 8 - frame.width / 2) / rangeX, 0, 1) : 0.5,
    y: rangeY > 0 ? clamp((y - stage.y - 8 - frame.height / 2) / rangeY, 0, 1) : 0.5 };
}

@Observed
export class StickerDragState {
  sourceId:string='';
  active: boolean = false;
  valid: boolean = false;
  stickerId: string = '';
  conversationId: string = '';
  userId: string = '';
  returnPanel: string = '';
  point: StickerPlacement = { x: 0.5, y: 0.5 };
  trace: StickerTrailPoint[] = [];
  serial: number = 0;
  begin(id: string, conversationId: string, userId: string, panel: string): boolean {
    if (this.active || !ownSticker(id) || !conversationId || !userId) { return false; }
    this.active = true; this.valid = false; this.trace=[]; this.stickerId = id; this.conversationId = conversationId; this.userId = userId; this.returnPanel = panel; ++this.serial; return true;
  }
  record(scene: StickerRect, x: number, y: number): void {
    if(!this.active || scene.width<=0 || scene.height<=0) {return;}
    const point: StickerTrailPoint={x:clamp((x-scene.x)/scene.width,0,1),y:clamp((y-scene.y)/scene.height,0,1)},last=this.trace[this.trace.length-1];
    if(!last || Math.hypot((point.x-last.x)*scene.width,(point.y-last.y)*scene.height)>2) {this.trace=[...this.trace,point];if(this.trace.length>128) {this.trace=resampleTrail(this.trace,64);}}
  }
  moveBetween(peer: StickerRect, own: StickerRect, scene: StickerRect, x: number, y: number): void {
    if(!this.active) {return;}this.record(scene,x,y);
    const ownPoint=stickerPoint(own,x,y),peerPoint=stickerPoint(peer,x,y),point=ownPoint||peerPoint;this.valid=!!point;
    if(point) {this.point={x:point.x,y:point.y,target:ownPoint?'sender':'recipient'};}
  }
  move(stage: StickerRect, x: number, y: number): void {
    if (!this.active) { return; }
    const point = stickerPoint(stage, x, y); this.valid = !!point; if (point) { this.point = point; }
  }
  take(conversationId: string, userId: string): StickerPlacement | null {
    if (!this.active || !this.valid || conversationId !== this.conversationId || userId !== this.userId) { this.cancel(); return null; }
    const point = this.point;if(this.stickerId.startsWith('jelly-') && this.trace.length) {point.trail=resampleTrail(this.trace);if(point.trail.length<2) {point.trail=[point.trail[0],point.trail[0]];}}this.active = false; this.valid = false; return point;
  }
  cancel(): void { this.active = false; this.valid = false; ++this.serial; }
}
