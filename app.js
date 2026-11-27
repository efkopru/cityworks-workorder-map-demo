/* Demo map: synthetic work orders drawn as a points layer and a lines layer
   over a made-up town. Data comes from data.js (scripts/generate_demo_data.py). */
(function () {
  'use strict';

  const D = window.DEMO_DATA;
  const TYPE_STYLE = {
    'Fire Hydrants':     { geom: 'point',   shape: 'circle',   color: '#c36c3b' },
    'Traffic Signals':   { geom: 'point',   shape: 'square',   color: '#7559a2' },
    'Street Lights':     { geom: 'point',   shape: 'diamond',  color: '#a46f00' },
    'Water Line Points': { geom: 'point',   shape: 'triangle', color: '#26799a' },
    'Sidewalks':         { geom: 'polygon', shape: 'bar',      color: '#5c7d27' },
    'Water Lines':       { geom: 'line',    color: '#007f79' },
    'Sewer Lines':       { geom: 'line',    color: '#7559a2', dash: '9 6' },
    'Streets':           { geom: 'line',    color: '#486779' }
  };
  const TYPE_ORDER = Object.keys(TYPE_STYLE);
  const SOURCE_TEXT = {
    asset: 'GIS asset shape',
    no_match: 'Work order location: no GIS match for the asset',
    invalid_shape: "Work order location: the asset's GIS shape couldn't be repaired",
    no_location: 'Not drawn: no GIS shape and no coordinates'
  };
  const DAY = 86400000;
  const asOf = Date.parse(D.asOf + 'T00:00:00Z');
  const byId = Object.fromEntries(D.workOrders.map((w) => [w.id, w]));
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = { windowDays: 30, points: true, lines: true, types: new Set(TYPE_ORDER), selected: null };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (iso, withYear) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US',
    Object.assign({ month: 'short', day: 'numeric', timeZone: 'UTC' }, withYear ? { year: 'numeric' } : {}));
  const atFallback = (w) => w.layer === 'points' && w.source !== 'asset';

  /* ------------------------------------------------------------ symbols */
  function symbolSvg(type, opts) {
    const o = opts || {};
    const s = TYPE_STYLE[type];
    const size = o.size || 20;
    const hollow = !!o.hollow;
    const fill = hollow ? '#ffffff' : s.color;
    const stroke = hollow ? s.color : '#ffffff';
    const sw = hollow ? 2.6 : 2;
    const paint = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"`;
    let shape;
    if (s.geom === 'line' && !hollow) {
      shape = `<line x1="2" y1="10" x2="18" y2="10" stroke="${s.color}" stroke-width="4" stroke-linecap="round"` +
        (s.dash ? ' stroke-dasharray="4 3"' : '') + '/>';
    } else if (s.geom === 'line') {            // line work order drawn at its own location
      shape = `<circle cx="10" cy="10" r="6.2" ${paint}/><line x1="6" y1="10" x2="14" y2="10" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round"/>`;
    } else if (s.shape === 'circle') {
      shape = `<circle cx="10" cy="10" r="6" ${paint}/>`;
    } else if (s.shape === 'square') {
      shape = `<rect x="4.5" y="4.5" width="11" height="11" rx="2" ${paint}/>`;
    } else if (s.shape === 'diamond') {
      shape = `<polygon points="10,3 17,10 10,17 3,10" ${paint}/>`;
    } else if (s.shape === 'triangle') {
      shape = `<polygon points="10,3.5 17,16 3,16" ${paint}/>`;
    } else {
      shape = `<rect x="2.5" y="6.5" width="15" height="7" rx="1.5" ${paint}/>`;
    }
    const ring = o.selected ? '<circle cx="10" cy="10" r="15" fill="rgba(0,127,121,.14)" stroke="#007f79" stroke-width="1.6"/>' : '';
    const box = o.selected ? '-7 -7 34 34' : '0 0 20 20';
    return `<svg viewBox="${box}" width="${size}" height="${size}" aria-hidden="true" focusable="false">${ring}${shape}</svg>`;
  }

  /* ------------------------------------------------------------ map */
  const mapEl = $('map');
  const hasMap = typeof window.L !== 'undefined';
  let map, pointsLayer, linesLayer, outlineLayer;
  let features = {};

  if (hasMap) {
    map = L.map(mapEl, { crs: L.CRS.Simple, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: -3, maxZoom: 3, attributionControl: false });
    window.workOrderMap = map;                        // handy for poking at the demo from the console
    const bounds = L.latLngBounds(D.extent);
    let userMoved = false;
    let fitting = false;
    // Fit the whole town. Skipped while the map box has no size (hidden tab or pane), and
    // repeated when the box changes size until the viewer pans or zooms themselves.
    const fit = () => {
      if (!mapEl.clientWidth || !mapEl.clientHeight) return;
      fitting = true;
      map.invalidateSize({ pan: false });
      map.setMinZoom(-3);
      const size = map.getSize();
      const whole = map.getBoundsZoom(bounds, false, L.point(12, 12));
      if (size.y > size.x * 1.05) {
        // Portrait box (phones): fill the height and let people pan sideways,
        // instead of a thin strip of town between empty bands.
        map.setView(bounds.getCenter(), map.getBoundsZoom(bounds, true), { animate: false });
      } else {
        map.fitBounds(bounds, { padding: [6, 6], animate: false });
      }
      map.setMinZoom(Math.min(whole, map.getZoom()) - 0.5);
      fitting = false;
      userMoved = false;
    };
    map.setView(bounds.getCenter(), -1, { animate: false });           // placeholder until fitted
    fit();
    map.setMaxBounds(bounds.pad(0.2));
    map.on('dragstart zoomstart', () => { if (!fitting) userMoved = true; });
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => {
        if (userMoved) map.invalidateSize({ pan: false });
        else fit();
      }).observe(mapEl);
    }
    mapEl.dataset.initSize = `${mapEl.clientWidth}x${mapEl.clientHeight}`;
    // Street names are fixed-size text; far out they cover the symbols, so hide them there.
    const syncLabels = () => mapEl.classList.toggle('hide-labels', map.getZoom() < -1.4);
    map.on('zoomend', syncLabels);
    syncLabels();
    drawTown();

    pointsLayer = L.layerGroup().addTo(map);
    linesLayer = L.layerGroup().addTo(map);
    outlineLayer = L.layerGroup().addTo(map);
    linesLayer.setZIndex && linesLayer.setZIndex(1);

    const Note = L.Control.extend({
      onAdd() {
        const el = L.DomUtil.create('div', 'map-note');
        el.textContent = 'Made-up town. Not a real place.';
        return el;
      }
    });
    new Note({ position: 'bottomleft' }).addTo(map);
    const Reset = L.Control.extend({
      onAdd() {
        const b = L.DomUtil.create('button', 'map-reset');
        b.type = 'button';
        b.textContent = 'Reset view';
        L.DomEvent.disableClickPropagation(b);
        L.DomEvent.on(b, 'click', fit);
        return b;
      }
    });
    new Reset({ position: 'topright' }).addTo(map);
    map.on('click', () => select(null));
  } else {
    mapEl.innerHTML = '<p class="map-error">The map library could not load. The list and the coverage table below still work.</p>';
  }

  function drawTown() {
    const T = D.town;
    const town = L.layerGroup().addTo(map);
    const poly = (coords, style) => L.polygon(coords, Object.assign({ interactive: false, weight: 1, fillOpacity: 1 }, style)).addTo(town);
    poly(T.corridor, { stroke: false, fillColor: '#dbe9df' });
    poly(T.creek, { color: '#b5d8e0', weight: 2, fillColor: '#d7edf1' });
    poly(T.bridge, { color: '#d4dcd6', fillColor: '#fbfaf6' });
    T.blocks.forEach((b) => poly(b, { color: '#d4dcd6', fillColor: '#e3e7de' }));
    T.parks.forEach((p) => poly(p, { color: '#c3d8c5', fillColor: '#d4e6d5' }));
    T.buildings.forEach((b) => poly(b, { color: '#dfe3da', fillColor: '#f8f8f3' }));
    T.labels.forEach((l) => {
      L.marker(l.at, {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'town-label' + (l.water ? ' water' : ''),
          iconSize: [0, 0],
          html: `<span style="transform: translate(-50%, -50%) rotate(${l.rotate}deg)">${esc(l.text)}</span>`
        })
      }).addTo(town);
    });
  }

  function decorate(marker, w) {
    const el = marker.getElement();
    if (!el) return;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `${w.id}, ${w.description}, ${w.type}`);
  }

  function iconFor(w, selected) {
    const size = selected ? 36 : 20;
    return L.divIcon({
      className: 'wo-icon',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      html: symbolSvg(w.type, { hollow: atFallback(w), selected, size })
    });
  }

  function drawWorkOrders(list) {
    if (!hasMap) return;
    pointsLayer.clearLayers();
    linesLayer.clearLayers();
    features = {};
    list.forEach((w) => {
      if (!w.layer) return;
      const tip = `${w.id} · ${w.description}`;
      if (w.layer === 'lines') {
        const s = TYPE_STYLE[w.type];
        const common = { lineCap: 'round', lineJoin: 'round', bubblingMouseEvents: false };
        const halo = L.polyline(w.geometry, Object.assign({ color: '#ffffff', weight: 9, opacity: 0.95 }, common));
        const line = L.polyline(w.geometry, Object.assign({ color: s.color, weight: 4.5, dashArray: s.dash || null }, common));
        const group = L.featureGroup([halo, line]);
        group.on('click', () => select(w.id, { pan: false }));
        group.bindTooltip(tip, { sticky: true, direction: 'top', opacity: 0.95 });
        linesLayer.addLayer(group);
        features[w.id] = { kind: 'line', group, halo, line };
      } else {
        const marker = L.marker(w.geometry, { icon: iconFor(w, false), keyboard: true, riseOnHover: true });
        marker.on('click', () => select(w.id, { pan: false }));
        marker.on('add', () => decorate(marker, w));
        marker.bindTooltip(tip, { direction: 'top', offset: [0, -10], opacity: 0.95 });
        pointsLayer.addLayer(marker);
        features[w.id] = { kind: 'point', marker };
      }
    });
    syncLayerVisibility();
  }

  function syncLayerVisibility() {
    if (!hasMap) return;
    [[pointsLayer, state.points], [linesLayer, state.lines]].forEach(([layer, on]) => {
      if (on && !map.hasLayer(layer)) map.addLayer(layer);
      if (!on && map.hasLayer(layer)) map.removeLayer(layer);
    });
  }

  function setHighlight(id, on) {
    const f = features[id];
    if (!f) return;
    const w = byId[id];
    if (f.kind === 'point') {
      f.marker.setIcon(iconFor(w, on));
      f.marker.setZIndexOffset(on ? 1000 : 0);
      decorate(f.marker, w);
    } else {
      f.line.setStyle({ weight: on ? 7.5 : 4.5 });
      f.halo.setStyle({ weight: on ? 14 : 9, color: on ? '#bfe3df' : '#ffffff' });
      if (on) f.group.bringToFront();
    }
  }

  /* ------------------------------------------------------------ selection */
  function select(id, opts) {
    if (state.selected) setHighlight(state.selected, false);
    if (hasMap) outlineLayer.clearLayers();
    state.selected = id;
    const w = id ? byId[id] : null;

    if (w && hasMap && w.layer) {
      if (w.layer === 'points' && !state.points) { state.points = true; $('layer-points').checked = true; syncLayerVisibility(); }
      if (w.layer === 'lines' && !state.lines) { state.lines = true; $('layer-lines').checked = true; syncLayerVisibility(); }
      setHighlight(id, true);
      if (w.assetShape && w.source === 'asset') {
        outlineLayer.addLayer(L.polygon(w.assetShape, {
          color: TYPE_STYLE[w.type].color, weight: 2, dashArray: '4 3', fillOpacity: 0.18, interactive: false
        }));
      }
      if (opts && opts.pan) {
        const f = features[id];
        if (f && f.kind === 'point') {
          map.setView(f.marker.getLatLng(), Math.max(map.getZoom(), 1), { animate: !reduceMotion });
        } else if (f) {
          map.fitBounds(f.line.getBounds(), { maxZoom: 1.25, padding: [60, 60], animate: !reduceMotion });
        }
      }
    }
    renderDetail(w);
    document.querySelectorAll('#wo-list button').forEach((b) => {
      if (b.dataset.id === id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  function renderDetail(w) {
    const el = $('detail');
    if (!w) {
      el.innerHTML = '<p class="eyebrow">Work order detail</p><p class="empty">Select a work order on the map or in the list.</p>';
      return;
    }
    const s = TYPE_STYLE[w.type];
    let drawn = SOURCE_TEXT[w.source];
    if (w.source === 'asset' && s.geom === 'polygon') drawn += ' (center of the outline)';
    if (w.layer) drawn += `. On the ${w.layer} layer.`;
    el.innerHTML = `
      <p class="eyebrow">Work order detail</p>
      <h3>${esc(w.description)}</h3>
      <p class="wo-id"><span>${esc(w.id)}</span><span class="pill">Complete</span></p>
      <dl>
        <div><dt>Asset type</dt><dd>${esc(w.type)}</dd></div>
        <div><dt>Asset reference</dt><dd>${esc(w.asset)}</dd></div>
        <div><dt>Location</dt><dd>${esc(w.street)}</dd></div>
        <div><dt>Initiated / finished</dt><dd>${day(w.initiated)} – ${day(w.finished, true)}</dd></div>
        <div><dt>Drawn at</dt><dd class="${w.source === 'asset' ? '' : 'source-fallback'}">${esc(drawn)}</dd></div>
        <div><dt>Public dashboard</dt><dd>${esc(w.dashboard)}</dd></div>
        <div><dt>Comments</dt><dd>${w.comments.map(esc).join('<br>')}</dd></div>
      </dl>`;
  }

  /* ------------------------------------------------------------ filters, list, counts */
  const inWindow = (w) => (asOf - Date.parse(w.finished + 'T00:00:00Z')) / DAY < state.windowDays;

  function buildTypeList() {
    const ul = $('type-list');
    TYPE_ORDER.forEach((type) => {
      const li = document.createElement('li');
      li.innerHTML = `<label class="check"><input type="checkbox" checked data-type="${esc(type)}">` +
        `${symbolSvg(type, { size: 18 })}<span>${esc(type)}</span><span class="count" data-count="${esc(type)}"></span></label>`;
      li.querySelector('input').addEventListener('change', (e) => {
        if (e.target.checked) state.types.add(type); else state.types.delete(type);
        render();
      });
      ul.appendChild(li);
    });
  }

  function render() {
    const windowed = D.workOrders.filter(inWindow);
    const list = windowed.filter((w) => state.types.has(w.type));
    if (state.selected && !list.some((w) => w.id === state.selected)) select(null);

    TYPE_ORDER.forEach((type) => {
      const n = windowed.filter((w) => w.type === type).length;
      document.querySelector(`[data-count="${type}"]`).textContent = n;
    });
    const nPoints = list.filter((w) => w.layer === 'points').length;
    const nLines = list.filter((w) => w.layer === 'lines').length;
    const nNone = list.length - nPoints - nLines;
    $('count-points').textContent = nPoints;
    $('count-lines').textContent = nLines;
    $('stats').innerHTML = `<strong>${list.length}</strong> work orders finished in the ${state.windowDays} days up to ${day(D.asOf, true)} · ` +
      `<strong>${nPoints}</strong> on the points layer · <strong>${nLines}</strong> on the lines layer · ` +
      `<strong>${nNone}</strong> not drawn`;

    drawWorkOrders(list);
    renderList(list);
    renderCoverage(list);
    if (state.selected) select(state.selected, { pan: false });
  }

  function renderList(list) {
    const ol = $('wo-list');
    ol.innerHTML = '';
    list.slice()
      .sort((a, b) => b.finished.localeCompare(a.finished) || b.id.localeCompare(a.id))
      .forEach((w) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.id = w.id;
        b.innerHTML = symbolSvg(w.type, { size: 16, hollow: atFallback(w) }) +
          `<span class="wo-desc">${esc(w.description)}</span><span class="wo-date">${day(w.finished)}</span>` +
          `<span class="wo-meta">${esc(w.id)} · ${esc(w.type)}${w.layer ? '' : ' · not drawn'}</span>`;
        b.addEventListener('click', () => select(w.id, { pan: true }));
        li.appendChild(b);
        ol.appendChild(li);
      });
    $('list-count').textContent = list.length;
  }

  function renderCoverage(list) {
    const tbody = $('coverage-body');
    const row = (label, ws) => {
      const c = (f) => ws.filter(f).length;
      return [label, ws.length, c((w) => w.layer === 'lines'), c((w) => w.layer === 'points'),
        c((w) => w.layer && w.source === 'asset'), c(atFallback), c((w) => !w.layer)];
    };
    const rows = TYPE_ORDER.filter((t) => state.types.has(t))
      .map((t) => row(t, list.filter((w) => w.type === t)));
    rows.push(row('Total', list));
    tbody.innerHTML = rows.map((r, i) => {
      const name = i < rows.length - 1 ? symbolSvg(r[0], { size: 16 }) + esc(r[0]) : esc(r[0]);
      return `<tr><td>${name}</td>${r.slice(1).map((v) => `<td>${v}</td>`).join('')}</tr>`;
    }).join('');
  }

  /* ------------------------------------------------------------ wiring */
  document.querySelectorAll('input[name="window"]').forEach((r) => {
    r.addEventListener('change', () => { state.windowDays = Number(r.value); render(); });
  });
  $('layer-points').addEventListener('change', (e) => { state.points = e.target.checked; syncLayerVisibility(); });
  $('layer-lines').addEventListener('change', (e) => { state.lines = e.target.checked; syncLayerVisibility(); });

  // The data is a fixed snapshot, so count back from its refresh date rather than from today.
  $('window-hint').innerHTML = `Counted back from ${day(D.asOf, true)}, when this synthetic cache was refreshed. ` +
    "Works like the refresh procedure's <code>@DaysBack</code>.";
  buildTypeList();
  renderDetail(null);
  render();
})();
