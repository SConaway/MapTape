// Pure measuring functions. Points are [lng, lat] on the WGS84 ellipsoid.
import geographiclib from 'geographiclib-geodesic';

const wgs84 = geographiclib.Geodesic.WGS84;

export function segmentMeters(a, b) {
  return wgs84.Inverse(a[1], a[0], b[1], b[0]).s12;
}

export function pathMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += segmentMeters(points[i - 1], points[i]);
  return total;
}

// Adds in-between points so long segments are drawn along the geodesic that was measured.
export function densify(points, stepMeters = 50_000) {
  const out = points.slice(0, 1);
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const line = wgs84.InverseLine(a[1], a[0], b[1], b[0]);
    const n = Math.ceil(line.s13 / stepMeters);
    let prevLng = out[out.length - 1][0];
    for (let k = 1; k <= n; k++) {
      const p = line.Position((line.s13 * k) / n);
      // keep longitude continuous across the antimeridian
      const lng = p.lon2 + 360 * Math.round((prevLng - p.lon2) / 360);
      out.push([lng, p.lat2]);
      prevLng = lng;
    }
  }
  return out;
}

export function formatDistance(m, units) {
  const fmt = (v, d) => v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  if (units === 'imperial') {
    const feet = m / 0.3048;
    if (feet < 1000) return `${fmt(feet, 0)} ft`;
    const miles = m / 1609.344;
    return `${fmt(miles, miles < 100 ? 2 : 1)} mi`;
  }
  if (m < 1000) return `${fmt(m, m < 100 ? 1 : 0)} m`;
  return `${fmt(m / 1000, m < 100_000 ? 2 : 1)} km`;
}
