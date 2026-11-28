export class CropRect {
  x: number = 0;
  y: number = 0;
  width: number = 0;
  height: number = 0;
}
// Coordinates are relative to the centre of a fixed-aspect crop frame.
export class CropGeometry {
  width: number;
  height: number;
  frameWidth: number;
  frameHeight: number;
  zoom: number = 1;
  x: number = 0;
  y: number = 0;
  constructor(width: number, height: number, frameWidth: number, frameHeight: number) {
    this.width=width;this.height=height;this.frameWidth=frameWidth;this.frameHeight=frameHeight;
  }
  get base(): number { return Math.max(this.frameWidth/this.width,this.frameHeight/this.height); }
  get scale(): number { return this.base*this.zoom; }
  clamp(): void {
    const x=Math.max(0,(this.width*this.scale-this.frameWidth)/2),y=Math.max(0,(this.height*this.scale-this.frameHeight)/2);
    this.x=Math.max(-x,Math.min(x,this.x));this.y=Math.max(-y,Math.min(y,this.y));
  }
  zoomAt(zoom: number, x: number = 0, y: number = 0): void {
    const next=Math.max(1,Math.min(8,zoom)),ratio=next/this.zoom;
    this.x=x-(x-this.x)*ratio;this.y=y-(y-this.y)*ratio;this.zoom=next;this.clamp();
  }
  pan(x: number,y: number): void { this.x+=x;this.y+=y;this.clamp(); }
  resize(width: number,height: number): void {
    const scale=this.scale;this.frameWidth=width;this.frameHeight=height;
    this.zoom=Math.max(1,Math.min(8,scale/this.base));this.clamp();
  }
  rect(): CropRect {
    const rect=new CropRect();rect.width=this.frameWidth/this.scale;rect.height=this.frameHeight/this.scale;
    rect.x=Math.max(0,(this.width-rect.width)/2-this.x/this.scale);rect.y=Math.max(0,(this.height-rect.height)/2-this.y/this.scale);return rect;
  }
  normalizedX(): number { const r=this.rect();return this.width-r.width>0.0001?r.x/(this.width-r.width):0.5; }
  normalizedY(): number { const r=this.rect();return this.height-r.height>0.0001?r.y/(this.height-r.height):0.5; }
}
