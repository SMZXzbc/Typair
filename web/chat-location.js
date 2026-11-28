export function validLocation(value) {
  return !!value && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90 &&
    Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180 &&
    Number.isFinite(value.accuracy) && value.accuracy >= 0 && value.accuracy <= 100000 &&
    typeof value.label === 'string' && value.label.length > 0 && value.label.length <= 80;
}
export function locationCoordinates(value) { return `${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)}`; }
export function locationMapURL(value) {
  if (!validLocation(value)) return '';
  return `https://uri.amap.com/marker?position=${value.longitude},${value.latitude}&name=${encodeURIComponent(value.label)}&coordinate=wgs84&callnative=1`;
}
