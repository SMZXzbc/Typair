export const COVER_ASPECT = 4 / 3;
export const COVER_COLORS = [
  { name: '雾紫', value: '#9787B5' }, { name: '烟粉', value: '#BD929C' },
  { name: '鼠尾草', value: '#849D91' }, { name: '雾蓝', value: '#8199B1' },
  { name: '燕麦', value: '#B9AA91' }, { name: '可可', value: '#997F72' },
  { name: '暮海', value: '#596B85' }, { name: '石墨', value: '#64616D' }
];

export async function solidCover(color) {
  if (!COVER_COLORS.some(item => item.value === color)) throw new Error('请选择一种背景颜色。');
  const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 120;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, 160, 120);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .95));
  if (!blob) throw new Error('背景生成失败，请重试。');
  return blob;
}
