import { Map as MapLibre, Marker, NavigationControl, ScaleControl, GeolocateControl, LngLatBounds, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { pathMeters, densify, formatDistance } from './geo.js';
import { encodeShare, decodeShare, mergeShared, makeId, COLORS } from './share.js';

setWorkerUrl(workerUrl);

// Plain http loses the clipboard and other browser features, so move to https.
// localhost counts as secure; the dev server is left alone.
if (import.meta.env.PROD && !isSecureContext) location.replace(location.href.replace(/^http:/, 'https:'));

const $ = (s) => document.querySelector(s);
const STORE = 'maptape.v1';
const HINTS = {
  pan: 'Pan and zoom. Drag the dots of a line or path to adjust it.',
  line: 'Click two points to measure the distance between them.',
  path: 'Click to add points along a route. Click the last dot again (or double-click), or press Finish or Enter, to end it.',
  trace: 'Drag to trace a curve. To keep going after releasing, drag from its end dot. Switch to Move to pan.',
};

const saved = load();
const state = {
  items: saved.items ?? [],
  units: saved.units ?? (navigator.language === 'en-US' ? 'imperial' : 'metric'),
  basemap: saved.basemap ?? 'street',
  tool: 'line',
  selected: null,
  draft: null, // { type, points }
  hover: null,
};

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; }
}
function save() {
  const { items, units, basemap } = state;
  const { lng, lat } = map.getCenter();
  try {
    localStorage.setItem(STORE, JSON.stringify({ items, units, basemap, view: { center: [lng, lat], zoom: map.getZoom() } }));
  } catch { /* storage full or blocked: keep working in memory */ }
}

const key = import.meta.env.VITE_ARCGIS_KEY;
const satelliteUrl = key
  ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${key}`
  : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

const map = new MapLibre({
  container: 'map',
  center: saved.view?.center ?? [-98, 39],
  zoom: saved.view?.zoom ?? 3.5,
  dragRotate: false,
  pitchWithRotate: false,
  style: {
    version: 8,
    sources: {
      street: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
      satellite: { type: 'raster', tiles: [satelliteUrl], tileSize: 256, maxzoom: 19,
        attribution: 'Imagery: Esri, Vantor, Earthstar Geographics, and the GIS User Community · Powered by <a href="https://www.esri.com">Esri</a>' },
    },
    layers: [
      { id: 'street', type: 'raster', source: 'street' },
      { id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'none' } },
    ],
  },
});
map.touchZoomRotate.disableRotation();
map.addControl(new NavigationControl({ showCompass: false }), 'top-left');
map.addControl(new GeolocateControl({}), 'top-left');
const scale = new ScaleControl({ unit: state.units });
map.addControl(scale);

let ready = false;
map.on('load', () => {
  map.addSource('lines', { type: 'geojson', data: collection([]) });
  const layout = { 'line-cap': 'round', 'line-join': 'round' };
  map.addLayer({ id: 'casing', type: 'line', source: 'lines', layout,
    paint: { 'line-color': '#fff', 'line-width': ['case', ['get', 'sel'], 9, 6] } });
  map.addLayer({ id: 'lines', type: 'line', source: 'lines', layout,
    paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'sel'], 5, 3] } });
  ready = true;
  setBasemap(state.basemap);
  render();
});
map.on('moveend', save);

const collection = (features) => ({ type: 'FeatureCollection', features });
const feature = (item, sel) => ({
  type: 'Feature',
  properties: { id: item.id, color: item.color, sel },
  geometry: { type: 'LineString', coordinates: densify(item.points) },
});

function drawLines() {
  if (!ready) return;
  const features = state.items.filter((i) => !i.hidden && i.id !== state.draft?.id).map((i) => feature(i, i.id === state.selected));
  const d = state.draft;
  if (d) {
    const points = state.hover && d.type !== 'trace' ? [...d.points, state.hover] : d.points;
    if (points.length > 1) features.push(feature({ id: 'draft', color: d.color ?? nextColor(), points }, true));
    $('#hint').textContent = points.length > 1 ? `${formatDistance(pathMeters(points), state.units)} so far` : HINTS[state.tool];
  }
  map.getSource('lines').setData(collection(features));
}

// Dots: every point of a line or path (draggable), only the ends of a trace.
let markers = [];
let dragging = false;
function drawMarkers() {
  markers.forEach((m) => m.remove());
  markers = [];
  const target = state.draft ?? state.items.find((i) => i.id === state.selected && !i.hidden);
  if (!target) return;
  const color = target.color ?? nextColor();
  const last = target.points.length - 1;
  target.points.forEach((p, i) => {
    if (target.type === 'trace' && i !== 0 && i !== last) return;
    const element = document.createElement('div');
    element.className = 'vertex';
    element.style.borderColor = color;
    const draggable = target.type !== 'trace';
    const marker = new Marker({ element, draggable }).setLngLat(p).addTo(map);
    let dragged = false; // a drag ends in a click event, which must not finish the path
    element.addEventListener('pointerdown', () => { dragged = false; });
    marker.on('dragstart', () => { dragged = dragging = true; state.hover = null; });
    marker.on('drag', () => {
      const { lng, lat } = marker.getLngLat();
      target.points[i] = [lng, lat];
      drawLines();
      renderList();
    });
    marker.on('dragend', () => { dragging = false; save(); });
    element.addEventListener('click', (e) => {
      e.stopPropagation();
      // Clicking (or double-clicking) the last dot of a path ends it. The dot sits under the
      // cursor after the first click, so the map never sees the second click of a double-click.
      if (!dragged && state.draft?.type === 'path' && i === last && last > 0) finishDraft();
    });
    markers.push(marker);
  });
}

const nextColor = () => COLORS[state.items.length % COLORS.length];

function renderList() {
  const shown = state.items.filter((i) => !i.hidden).map((i) => pathMeters(i.points));
  const max = Math.max(...shown, 0);
  const min = Math.min(...shown);
  $('#list').replaceChildren(...state.items.map((item) => {
    const m = pathMeters(item.points);
    const li = document.createElement('li');
    li.className = `${item.id === state.selected ? 'sel' : ''} ${item.hidden ? 'off' : ''}`;
    li.innerHTML = `<div class="row"><input type="color"><input type="text">
      <button data-a="more" title="Continue from the end">＋</button>
      <button data-a="zoom" title="Zoom to">⌖</button>
      <button data-a="hide" title="Show or hide">${item.hidden ? '○' : '●'}</button>
      <button data-a="del" title="Delete">✕</button></div>
      <div class="dist"></div><div class="bar"></div>`;
    const color = li.querySelector('[type=color]');
    const name = li.querySelector('[type=text]');
    color.value = item.color;
    name.value = item.name;
    color.oninput = () => { item.color = color.value; li.querySelector('.bar').style.background = color.value; drawLines(); drawMarkers(); save(); };
    name.oninput = () => { item.name = name.value; save(); };
    li.querySelector('.dist').textContent = formatDistance(m, state.units);
    if (!item.hidden && shown.length > 1) {
      const delta = document.createElement('span');
      delta.className = 'delta';
      delta.textContent = m === min ? 'shortest' : `+${formatDistance(m - min, state.units)}${min > 0 ? ` (${(m / min).toFixed(2)}×)` : ''}`;
      li.querySelector('.dist').append(delta);
    }
    const bar = li.querySelector('.bar');
    bar.style.background = item.color;
    bar.style.width = `${item.hidden || !max ? 0 : Math.max(2, (m / max) * 100)}%`;
    li.onclick = (e) => {
      const action = e.target.dataset.a;
      if (action === 'more') return continueItem(item);
      if (action === 'del' && state.draft?.id === item.id) state.draft = null;
      if (action === 'del') state.items = state.items.filter((i) => i !== item);
      else if (action === 'hide') item.hidden = !item.hidden;
      else if (action === 'zoom') zoomTo(item);
      if (e.target.tagName === 'INPUT') return;
      state.selected = action === 'del' ? null : item.id;
      render();
    };
    return li;
  }));
}

function render() {
  for (const [id, value] of [['tools', state.tool], ['units', state.units], ['basemap', state.basemap]]) {
    for (const b of $(`#${id}`).children) b.classList.toggle('on', b.dataset.v === value);
  }
  $('#draftbar').hidden = !state.draft || state.tool === 'trace';
  $('#hint').textContent = HINTS[state.tool];
  $('#panel').classList.toggle('has-items', state.items.length > 0);
  $('#panel').classList.toggle('drafting', !!state.draft);
  drawLines();
  drawMarkers();
  renderList();
  if (ready) save();
}

function zoomTo(item) {
  const bounds = new LngLatBounds();
  densify(item.points).forEach((p) => bounds.extend(p));
  item.hidden = false;
  map.fitBounds(bounds, { padding: 60, maxZoom: 17 });
}

function addItem(type, points) {
  const n = state.items.reduce((max, i) => Math.max(max, Number(/^Measure (\d+)$/.exec(i.name)?.[1] ?? 0)), 0);
  const item = { id: makeId(), type, points, color: nextColor(), name: `Measure ${n + 1}` };
  state.items.push(item);
  state.selected = item.id;
}

function finishDraft() {
  const d = state.draft;
  state.draft = state.hover = null;
  if (d && d.points.length > 1 && pathMeters(d.points) > 0) {
    if (!d.id) addItem(d.type, d.points);
    else {
      const item = state.items.find((i) => i.id === d.id);
      if (item) Object.assign(item, { type: d.type, points: d.points });
      state.selected = d.id;
    }
  }
  render();
  $('#list li.sel')?.scrollIntoView({ block: 'nearest' }); // bring the new result into view
}

// Resume a finished measurement from its end. Traces resume by dragging from the end dot.
function continueItem(item) {
  setTool(item.type === 'trace' ? 'trace' : 'path'); // also finishes any draft in progress
  item.hidden = false;
  if (item.type === 'trace') state.selected = item.id;
  else {
    state.selected = null;
    state.draft = { id: item.id, color: item.color, type: 'path', points: [...item.points] };
  }
  const end = item.points.at(-1);
  if (!map.getBounds().contains(end)) map.panTo(end);
  render();
}

function setTool(tool) {
  if (state.draft) finishDraft();
  state.tool = tool;
  map.getCanvasContainer().classList.toggle('tracing', tool === 'trace');
  const drawing = tool !== 'pan';
  map.getCanvas().style.cursor = drawing ? 'crosshair' : '';
  if (tool === 'trace') { map.dragPan.disable(); map.touchZoomRotate.disable(); }
  else { map.dragPan.enable(); map.touchZoomRotate.enable(); map.touchZoomRotate.disableRotation(); }
  if (tool === 'path') map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
  render();
}

map.on('click', (e) => {
  const p = [e.lngLat.lng, e.lngLat.lat];
  if (state.tool === 'pan') {
    const hit = ready && map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['lines'] })[0];
    state.selected = hit ? hit.properties.id : null;
    render();
  } else if (state.tool === 'line' || state.tool === 'path') {
    if (e.originalEvent.detail > 1 && state.tool === 'path') return finishDraft();
    state.draft ??= { type: state.tool, points: [] };
    state.selected = null;
    state.draft.points.push(p);
    if (state.tool === 'line' && state.draft.points.length === 2) finishDraft();
    else render();
  }
});
map.on('mousemove', (e) => {
  if (dragging || !state.draft || state.draft.type === 'trace') return;
  state.hover = [e.lngLat.lng, e.lngLat.lat];
  drawLines();
});

// Freehand trace, via pointer events so mouse, touch and pen behave the same.
const surface = map.getCanvasContainer();
let pointer = null;
let lastPx = null;
const at = (e) => {
  const r = surface.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
function addTracePoint(px) {
  const { lng, lat } = map.unproject(px);
  state.draft.points.push([lng, lat]);
  lastPx = px;
}
surface.addEventListener('pointerdown', (e) => {
  if (state.tool !== 'trace' || pointer !== null || e.button !== 0) return;
  pointer = e.pointerId;
  surface.setPointerCapture(pointer);
  const px = at(e);
  // pressing on the end dot of the selected trace continues it
  const prev = state.items.find((i) => i.id === state.selected && i.type === 'trace' && !i.hidden);
  const end = prev && map.project(prev.points.at(-1));
  state.selected = null;
  if (end && Math.hypot(end.x - px[0], end.y - px[1]) <= 15) {
    state.draft = { id: prev.id, color: prev.color, type: 'trace', points: [...prev.points] };
    lastPx = [end.x, end.y];
  } else {
    state.draft = { type: 'trace', points: [] };
    addTracePoint(px);
  }
  drawMarkers();
});
surface.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointer || !state.draft) return;
  const px = at(e);
  // ignore jitter under 3 screen pixels, which would inflate the length
  if (Math.hypot(px[0] - lastPx[0], px[1] - lastPx[1]) < 3) return;
  addTracePoint(px);
  drawLines();
});
for (const type of ['pointerup', 'pointercancel']) {
  surface.addEventListener(type, (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    finishDraft();
  });
}

function setBasemap(v) {
  state.basemap = v;
  if (!ready) return;
  map.setLayoutProperty('street', 'visibility', v === 'street' ? 'visible' : 'none');
  map.setLayoutProperty('satellite', 'visibility', v === 'satellite' ? 'visible' : 'none');
}

$('#tools').onclick = (e) => e.target.dataset.v && setTool(e.target.dataset.v);
$('#units').onclick = (e) => { if (e.target.dataset.v) { state.units = e.target.dataset.v; scale.setUnit(state.units); render(); } };
$('#basemap').onclick = (e) => { if (e.target.dataset.v) { setBasemap(e.target.dataset.v); render(); } };
$('#finish').onclick = finishDraft;
$('#cancel').onclick = () => { state.draft = state.hover = null; render(); };
$('#undo').onclick = () => {
  state.draft?.points.pop();
  if (!state.draft?.points.length) state.draft = null;
  render();
};
$('#clear').onclick = () => {
  if (!state.items.length || !confirm('Delete all measurements?')) return;
  state.items = [];
  state.selected = state.draft = null;
  render();
};
$('#export').onclick = () => {
  const data = collection(state.items.map((i) => ({
    type: 'Feature',
    properties: { name: i.name, color: i.color, type: i.type, meters: pathMeters(i.points) },
    geometry: { type: 'LineString', coordinates: i.points },
  })));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json' }));
  a.download = 'maptape.geojson';
  a.click();
  URL.revokeObjectURL(a.href);
};
$('#import').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const lines = JSON.parse(await file.text()).features.filter((f) =>
      f.geometry?.type === 'LineString' && f.geometry.coordinates.length > 1 &&
      f.geometry.coordinates.every((c) => Number.isFinite(c[0]) && Math.abs(c[1]) <= 90));
    if (!lines.length) throw new Error('no lines');
    for (const f of lines) {
      const p = f.properties ?? {};
      addItem(['line', 'path', 'trace'].includes(p.type) ? p.type : 'trace', f.geometry.coordinates.map((c) => [c[0], c[1]]));
      const item = state.items.at(-1);
      if (p.name) item.name = String(p.name);
      if (/^#[0-9a-f]{6}$/i.test(p.color)) item.color = p.color;
    }
    render();
    zoomTo(state.items.at(-1));
  } catch {
    alert('That file has no GeoJSON lines to import.');
  }
};
async function shareUrl() {
  const { lng, lat } = map.getCenter();
  const { items, units, basemap } = state;
  const text = await encodeShare({ items, units, basemap, view: [+lng.toFixed(5), +lat.toFixed(5), +map.getZoom().toFixed(2)] });
  return `${location.origin}${location.pathname}#s=${text}`;
}
$('#share').onclick = async () => {
  if (state.draft) finishDraft();
  const url = shareUrl();
  const flash = (label) => {
    $('#share').textContent = label;
    setTimeout(() => { $('#share').textContent = 'Share link'; }, 2000);
  };
  try {
    // handing the clipboard a promise keeps Safari's "from a click" permission while we compress
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': url.then((u) => new Blob([u], { type: 'text/plain' })) })]);
    flash('Link copied');
  } catch {
    prompt('Copy this link:', await url);
  }
};

// Open a share link, then drop the hash so a reload doesn't bring back deleted items.
async function openShared() {
  if (!location.hash.startsWith('#s=')) return;
  const text = location.hash.slice(3);
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const shared = await decodeShare(text);
    state.draft = state.hover = null;
    const { items, first } = mergeShared(state.items, shared.items);
    state.items = items;
    state.selected = first;
    if (shared.units) { state.units = shared.units; scale.setUnit(state.units); }
    if (shared.basemap) setBasemap(shared.basemap);
    if (shared.view) map.jumpTo(shared.view);
    setTool('pan');
  } catch {
    alert('That share link is damaged or incomplete.');
  }
}
addEventListener('hashchange', openShared);

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return;
  const tool = { l: 'line', p: 'path', t: 'trace' }[e.key];
  if (tool) setTool(tool);
  else if (e.key === 'Enter' && state.draft) { e.preventDefault(); finishDraft(); }
  else if (e.key === 'Backspace' && state.draft) $('#undo').click();
  else if (e.key === 'Escape') {
    if (state.draft) $('#cancel').click();
    else setTool('pan');
  }
});

setTool('line');
openShared();
