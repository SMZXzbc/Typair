export const COVER_ASPECT: number = 4 / 3;
export function coverHeight(width: number): number { return Math.max(1,width) / COVER_ASPECT; }
export function coverHeroMinHeight(width: number): number { return Math.max(400,coverHeight(width)); }
export interface CoverColor { name: string; value: string; }
export const COVER_COLORS: CoverColor[] = [
  { name: '雾紫', value: '#9787B5' }, { name: '烟粉', value: '#BD929C' },
  { name: '鼠尾草', value: '#849D91' }, { name: '雾蓝', value: '#8199B1' },
  { name: '燕麦', value: '#B9AA91' }, { name: '可可', value: '#997F72' },
  { name: '暮海', value: '#596B85' }, { name: '石墨', value: '#64616D' }
];
