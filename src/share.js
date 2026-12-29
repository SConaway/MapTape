// Share links: state -> compact JSON -> deflate -> base64url, carried in the URL hash
// so it is never sent to the server.

export const COLORS = ['#e6194b', '#2f6fed', '#f58231', '#8e24aa', '#009e73', '#d4a000'];
const VERSION = '1';
const SCALE = 1e6; // about 0.1 m
const TYPES = ['line', 'path', 'trace'];
const MAX_BYTES = 5_000_000; // refuse links that inflate to something absurd

// crypto.randomUUID only exists on https, getRandomValues works everywhere
export const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const pipe = (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream));

// [lng, lat] points <-> flat integer deltas, which compress far better than floats
function pack(points) {
  let x = 0, y = 0;
  return points.flatMap(([lng, lat]) => {
    const nx = Math.round(lng * SCALE), ny = Math.round(lat * SCALE);
    const d = [nx - x, ny - y];
    [x, y] = [nx, ny];
    return d;
  });
}
function unpack(flat) {
  if (!Array.isArray(flat) || flat.length < 4 || flat.length % 2 || !flat.every(Number.isInteger)) return null;
  let x = 0, y = 0;
  const points = [];
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    if (Math.abs(y) > 90 * SCALE) return null;
    points.push([x / SCALE, y / SCALE]);
  }
  return points;
}

export async function encodeShare({ items, units, basemap, view }) {
  const json = JSON.stringify({
    u: units, b: basemap, v: view,
    i: items.map((i) => [i.id, i.name, i.color, TYPES.indexOf(i.type), i.hidden ? 1 : 0, pack(i.points)]),
  });
  const bytes = new Uint8Array(await pipe(json, new CompressionStream('deflate-raw')).arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return VERSION + btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

// Throws on anything malformed. The input comes from a link, so every field is checked.
export async function decodeShare(text) {
  if (text[0] !== VERSION) throw new Error('unknown link version');
  const bin = atob(text.slice(1).replaceAll('-', '+').replaceAll('_', '/'));
  const inflated = pipe(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
  const chunks = [];
  let size = 0;
  for await (const chunk of inflated.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('link too large');
    chunks.push(chunk);
  }
  const data = JSON.parse(await new Blob(chunks).text());
  const items = data.i.flatMap(([id, name, color, type, hidden, flat]) => {
    const points = unpack(flat);
    if (!points || typeof id !== 'string' || !TYPES[type]) return [];
    return [{
      id, points, type: TYPES[type], hidden: hidden === 1,
      name: String(name).slice(0, 200),
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#e6194b',
    }];
  });
  const [lng, lat, zoom] = Array.isArray(data.v) ? data.v : [];
  return {
    items,
    units: ['metric', 'imperial'].includes(data.u) ? data.u : null,
    basemap: ['street', 'satellite'].includes(data.b) ? data.b : null,
    view: [lng, lat, zoom].every(Number.isFinite) && Math.abs(lat) <= 90 ? { center: [lng, lat], zoom } : null,
  };
}

const DEFAULT_NAME = /^Measure (\d+)$/;
const baseName = (name) => (DEFAULT_NAME.test(name) ? 'Measure' : name.replace(/ \(\d+\)$/, ''));

function freeName(name, items) {
  const taken = new Set(items.map((i) => i.name));
  if (!taken.has(name)) return name;
  const isDefault = DEFAULT_NAME.test(name);
  for (let n = isDefault ? 1 : 2; ; n++) {
    const next = isDefault ? `Measure ${n}` : `${baseName(name)} (${n})`;
    if (!taken.has(next)) return next;
  }
}

// Adds shared items without touching the recipient's own. Re-opening a link adds nothing;
// an item that has since been changed on either side arrives as a separate copy.
export function mergeShared(mine, shared, newId = makeId) {
  const same = (a, b) => baseName(a.name) === baseName(b.name) && a.type === b.type && JSON.stringify(pack(a.points)) === JSON.stringify(pack(b.points));
  const items = [...mine];
  let first = null;
  for (const s of shared) {
    const match = items.find((i) => same(i, s));
    if (match) { match.hidden = s.hidden; first ??= match.id; continue; }
    const item = { ...s, name: freeName(s.name, items) };
    if (items.some((i) => i.id === s.id)) item.id = newId();
    // a repeated color is as confusing as a repeated name
    if (items.some((i) => i.color === item.color)) item.color = COLORS.find((c) => !items.some((i) => i.color === c)) ?? item.color;
    items.push(item);
    first ??= item.id;
  }
  return { items, first };
}
