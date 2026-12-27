function coordinate(value: unknown, limit: number) {
  const raw = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || Math.abs(Number(raw)) > limit) return null;
  return raw.replace(/^\+/, "");
}

export function googleMapsUrl(latitude: unknown, longitude: unknown) {
  const lat = coordinate(latitude, 90);
  const lng = coordinate(longitude, 180);
  if (!lat || !lng) return null;
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(lat) + ',' + encodeURIComponent(lng);
}
