export function createSupervisorMap(container, { onCopyCoords } = {}) {
  container.innerHTML = `
    <div class="sup-map-shell">
      <div class="sup-map-toolbar">
        <div class="sup-map-controls">
          <button type="button" class="button button-quiet sup-zoom-in" title="تكبير">+</button>
          <button type="button" class="button button-quiet sup-zoom-out" title="تصغير">−</button>
          <button type="button" class="button button-quiet sup-fit">احتواء الكل</button>
          <button type="button" class="button button-quiet sup-fullscreen">ملء الشاشة</button>
        </div>
        <div class="sup-playback-controls" hidden>
          <button type="button" class="button button-primary sup-play-btn">▶ تشغيل المسار</button>
          <input type="range" class="sup-scrubber" min="0" max="0" value="0" aria-label="الخط الزمني للمسار">
          <select class="toolbar-control sup-speed" aria-label="سرعة التشغيل">
            <option value="1">1x</option>
            <option value="2">2x</option>
            <option value="5">5x</option>
          </select>
          <span class="sup-play-time ltr" dir="ltr">—</span>
        </div>
        <button type="button" class="button button-quiet sup-copy-coords ltr" dir="ltr" hidden>نسخ الإحداثيات</button>
      </div>
      <div class="sup-canvas-wrap">
        <canvas class="sup-map-canvas"></canvas>
        <div class="sup-map-legend">
          <span><i class="dot dot-fresh"></i> إشارة حية</span>
          <span><i class="dot dot-stop"></i> توقف</span>
          <span><i class="dot dot-long-stop"></i> توقف طويل (≥30د)</span>
          <span><i class="dot dot-site"></i> موقع صيانة</span>
        </div>
      </div>
    </div>`;

  const shell = container.querySelector('.sup-map-shell');
  const canvas = container.querySelector('.sup-map-canvas');
  const ctx = canvas.getContext('2d');
  const playWrap = container.querySelector('.sup-playback-controls');
  const playBtn = container.querySelector('.sup-play-btn');
  const scrubber = container.querySelector('.sup-scrubber');
  const speedSel = container.querySelector('.sup-speed');
  const playTime = container.querySelector('.sup-play-time');
  const copyBtn = container.querySelector('.sup-copy-coords');

  let state = {
    reps: [],
    locations: [],
    showLocations: true,
    routeDays: [],
    allRoutePoints: [],
    selectedCoords: null,
    centerLat: 30.0444,
    centerLng: 31.2357,
    zoom: 12,
    playing: false,
    playIndex: 0,
    timerId: null
  };

  const metersPerPixel = (lat, zoom) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / (2 ** zoom);

  function project(lat, lng) {
    const w = canvas.width;
    const h = canvas.height;
    const mpp = metersPerPixel(state.centerLat, state.zoom);
    const dxMeters = (lng - state.centerLng) * 111320 * Math.cos((state.centerLat * Math.PI) / 180);
    const dyMeters = (lat - state.centerLat) * 110540;
    return {
      x: w / 2 + dxMeters / mpp,
      y: h / 2 - dyMeters / mpp
    };
  }

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(320, Math.floor(rect.height || 380));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function fitBounds() {
    const pts = [];
    for (const r of state.reps) {
      if (r.lastLocation) pts.push({ lat: r.lastLocation.lat, lng: r.lastLocation.lng });
    }
    if (state.showLocations) {
      for (const l of state.locations) pts.push({ lat: l.lat, lng: l.lng });
    }
    for (const p of state.allRoutePoints) pts.push({ lat: p.latitude, lng: p.longitude });
    if (!pts.length) {
      state.centerLat = 30.0444;
      state.centerLng = 31.2357;
      state.zoom = 12;
      return;
    }
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    state.centerLat = (minLat + maxLat) / 2;
    state.centerLng = (minLng + maxLng) / 2;
    const spanDeg = Math.max(0.01, maxLat - minLat, maxLng - minLng);
    state.zoom = Math.max(6, Math.min(16, Math.floor(Math.log2(180 / spanDeg)) - 2));
  }

  function draw() {
    resizeCanvas();
    const w = canvas.width;
    const h = canvas.height;
    const isDark = document.documentElement.dataset.theme === 'dark';
    ctx.fillStyle = isDark ? '#141418' : '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    // Coordinate grid
    ctx.strokeStyle = isDark ? '#27272a' : '#e2e8f0';
    ctx.lineWidth = 1;
    const step = 64;
    for (let x = (w / 2) % step; x < w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = (h / 2) % step; y < h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    const mpp = metersPerPixel(state.centerLat, state.zoom);

    // Maintenance locations
    if (state.showLocations) {
      for (const loc of state.locations) {
        const pt = project(loc.lat, loc.lng);
        ctx.fillStyle = loc.reviewStatus === 'pending' ? '#d97706' : '#0b3b68';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 10.5px "IBM Plex Mono", monospace';
        const labelW = ctx.measureText(loc.machineCode).width + 8;
        ctx.fillStyle = isDark ? 'rgba(17, 17, 20, 0.85)' : 'rgba(255, 255, 255, 0.9)';
        ctx.fillRect(pt.x - labelW / 2, pt.y - 22, labelW, 14);
        ctx.fillStyle = isDark ? '#cbd5e1' : '#0b3b68';
        ctx.fillText(loc.machineCode, pt.x - labelW / 2 + 4, pt.y - 11);
      }
    }

    // Route polylines & stops
    for (const day of state.routeDays) {
      for (const seg of day.segments || []) {
        if (seg.length < 2) continue;
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        seg.forEach((p, idx) => {
          const xy = project(p.latitude, p.longitude);
          if (idx === 0) ctx.moveTo(xy.x, xy.y);
          else ctx.lineTo(xy.x, xy.y);
        });
        ctx.stroke();
      }
      for (const stop of day.stops || []) {
        const xy = project(stop.lat, stop.lng);
        const maxRadiusPx = Math.min(45 / mpp, 28);
        ctx.fillStyle = stop.longStop ? 'rgba(220, 38, 38, 0.05)' : 'rgba(217, 119, 6, 0.05)';
        ctx.strokeStyle = stop.longStop ? '#dc2626' : '#d97706';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(xy.x, xy.y, Math.max(6, maxRadiusPx), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Playback marker
    if (state.allRoutePoints.length > 0) {
      const p = state.allRoutePoints[Math.min(state.playIndex, state.allRoutePoints.length - 1)];
      const xy = project(p.latitude, p.longitude);
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(xy.x, xy.y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Reps with ~15m staggering for overlapping coordinates
    const seenBuckets = new Map();
    for (const rep of state.reps) {
      if (!rep.lastLocation) continue;
      const key = `${rep.lastLocation.lat.toFixed(4)}:${rep.lastLocation.lng.toFixed(4)}`;
      const dupIdx = seenBuckets.get(key) ?? 0;
      seenBuckets.set(key, dupIdx + 1);
      const offsetDeg = dupIdx * 0.000135; // ~15m stagger
      const xy = project(rep.lastLocation.lat + offsetDeg, rep.lastLocation.lng + offsetDeg);

      if (rep.lastLocation.accuracy) {
        const accPx = Math.min(40 / mpp, 26);
        ctx.fillStyle = 'rgba(15, 118, 110, 0.05)';
        ctx.strokeStyle = 'rgba(15, 118, 110, 0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(xy.x, xy.y, Math.max(6, accPx), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.fillStyle = rep.signalStatus === 'fresh' ? '#16a34a' : rep.signalStatus === 'delayed' ? '#d97706' : '#64748b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(xy.x, xy.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isDark ? '#f4f4f5' : '#09090b';
      ctx.font = '600 11px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(rep.repName, xy.x + 9, xy.y + 4);
    }
  }

  let dragging = false;
  let lastDrag = null;
  canvas.addEventListener('mousedown', (e) => { dragging = true; lastDrag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('mousemove', (e) => {
    if (!dragging || !lastDrag) return;
    const dx = e.clientX - lastDrag.x;
    const dy = e.clientY - lastDrag.y;
    lastDrag = { x: e.clientX, y: e.clientY };
    const mpp = metersPerPixel(state.centerLat, state.zoom);
    state.centerLng -= (dx * mpp) / (111320 * Math.cos((state.centerLat * Math.PI) / 180));
    state.centerLat += (dy * mpp) / 110540;
    draw();
  });

  container.querySelector('.sup-zoom-in').addEventListener('click', () => { state.zoom = Math.min(18, state.zoom + 1); draw(); });
  container.querySelector('.sup-zoom-out').addEventListener('click', () => { state.zoom = Math.max(5, state.zoom - 1); draw(); });
  container.querySelector('.sup-fit').addEventListener('click', () => { fitBounds(); draw(); });
  container.querySelector('.sup-fullscreen').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else shell.requestFullscreen?.().catch(() => {});
  });

  const updatePlayTime = () => {
    if (!state.allRoutePoints.length) return;
    const p = state.allRoutePoints[Math.min(state.playIndex, state.allRoutePoints.length - 1)];
    playTime.textContent = p.observedAt.slice(11, 19);
    state.selectedCoords = { lat: p.latitude, lng: p.longitude };
    copyBtn.hidden = false;
    copyBtn.textContent = `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`;
  };

  const stopPlayback = () => {
    state.playing = false;
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
    playBtn.textContent = '▶ تشغيل المسار';
  };

  playBtn.addEventListener('click', () => {
    if (!state.allRoutePoints.length) return;
    if (state.playing) { stopPlayback(); return; }
    state.playing = true;
    playBtn.textContent = '⏸ إيقاف';
    const stepMs = Math.max(80, Math.round(450 / Number(speedSel.value || 1)));
    state.timerId = setInterval(() => {
      state.playIndex = (state.playIndex + 1) % state.allRoutePoints.length;
      scrubber.value = String(state.playIndex);
      updatePlayTime();
      draw();
    }, stepMs);
  });

  scrubber.addEventListener('input', () => {
    state.playIndex = Number(scrubber.value);
    updatePlayTime();
    draw();
  });

  copyBtn.addEventListener('click', () => {
    if (!state.selectedCoords) return;
    const text = `${state.selectedCoords.lat.toFixed(6)}, ${state.selectedCoords.lng.toFixed(6)}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    if (typeof onCopyCoords === 'function') onCopyCoords(text);
  });

  return {
    setData({ reps = [], locations = [], showLocations = true, routeDays = [] } = {}) {
      stopPlayback();
      state.reps = reps;
      state.locations = locations;
      state.showLocations = showLocations;
      state.routeDays = routeDays;
      state.allRoutePoints = routeDays.flatMap((d) => (d.segments || []).flat());
      state.playIndex = 0;
      if (state.allRoutePoints.length > 0) {
        playWrap.hidden = false;
        scrubber.max = String(state.allRoutePoints.length - 1);
        scrubber.value = '0';
        updatePlayTime();
      } else {
        playWrap.hidden = true;
        copyBtn.hidden = true;
      }
      fitBounds();
      draw();
    },
    focusPoint(lat, lng) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      state.centerLat = lat;
      state.centerLng = lng;
      state.zoom = Math.max(15, state.zoom);
      state.selectedCoords = { lat, lng };
      copyBtn.hidden = false;
      copyBtn.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      draw();
    },
    destroy() {
      stopPlayback();
    }
  };
}
