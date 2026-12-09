/* ULTRON · 4D animation engine */
(function () {
  'use strict';
  const core = document.getElementById('core');
  const wave = document.getElementById('wave');
  if (!core || !wave || !core.getContext || !wave.getContext) return;

  const cg = core.getContext('2d');
  const wg = wave.getContext('2d');
  let DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

  const hyper = (() => {
    const verts = [];
    for (let i = 0; i < 16; i++)
      verts.push([(i&1)?1:-1, (i&2)?1:-1, (i&4)?1:-1, (i&8)?1:-1]);
    const edges = [];
    for (let i = 0; i < 16; i++)
      for (let j = i + 1; j < 16; j++) {
        let diff = 0;
        for (let k = 0; k < 4; k++) if (verts[i][k] !== verts[j][k]) diff++;
        if (diff === 1) edges.push([i, j]);
      }
    return { verts, edges };
  })();

  const N = 900, pts = [], PHI = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = PHI * i;
    pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }

  const stars = [];
  for (let i = 0; i < 140; i++) stars.push({
    x: Math.random(), y: Math.random(), z: Math.random(),
    s: 0.4 + Math.random() * 1.6
  });

  let state = 'idle';
  let analyser = null;
  let freqBuf = null;
  let t4 = 0, ang1 = 0, ang2 = 0, tunnel = 0, shatter = 0;

  const PAL = {
    idle:      { rgb: '255,60,60',    glow: 0.32, spd: 0.007 },
    listening: { rgb: '255,160,64',   glow: 0.58, spd: 0.016 },
    thinking:  { rgb: '255,32,128',   glow: 0.66, spd: 0.034 },
    typing:    { rgb: '255,90,90',    glow: 0.62, spd: 0.040 },
    speaking:  { rgb: '255,255,255',  glow: 0.68, spd: 0.020 },
    answering: { rgb: '255,80,120',   glow: 0.68, spd: 0.026 }
  };

  function pill(s) {
    const p = document.getElementById('statusPill');
    if (p) p.textContent = s.toUpperCase();
  }
  window.setCoreState = s => { if (PAL[s]) { state = s; pill(s); } };
  window.setCoreAnalyser = a => {
    analyser = a || null;
    freqBuf = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
  };

  function rot4(v, a, b, c, d) {
    let [x, y, z, w] = v;
    let cx = Math.cos(a), sx = Math.sin(a);
    [x, w] = [x*cx - w*sx, x*sx + w*cx];
    let cy = Math.cos(b), sy = Math.sin(b);
    [y, z] = [y*cy - z*sy, y*sy + z*cy];
    let cz = Math.cos(c), sz = Math.sin(c);
    [x, z] = [x*cz - z*sz, x*sz + z*cz];
    let cd = Math.cos(d), sd = Math.sin(d);
    [y, w] = [y*cd - w*sd, y*sd + w*cd];
    return [x, y, z, w];
  }

  function project(x, y, z, w, W, H, R) {
    const k = 2.2 / (2.6 - w);
    return { x: W / 2 + x * R * k, y: H / 2 + y * R * k, z, w, k };
  }

  function drawCore(t) {
    const W = core.clientWidth, H = core.clientHeight;
    if (!W || !H) return;
    core.width = W * DPR; core.height = H * DPR;
    cg.setTransform(DPR, 0, 0, DPR, 0, 0);
    cg.clearRect(0, 0, W, H);

    const P = PAL[state] || PAL.idle;
    const c = P.rgb;

    t4 += P.spd;
    ang1 += P.spd * 1.2;
    ang2 += P.spd * 0.7;

    const spin = state === 'thinking' ? 2.4 : state === 'typing' ? 3.0 : 1;
    const pulse = state === 'speaking' ? 1 + 0.10 * Math.sin(t / 80)
                : state === 'listening' ? 1 + 0.06 * Math.sin(t / 180)
                : state === 'answering' ? 1 + 0.14 * Math.sin(t / 60)
                : 1 + 0.02 * Math.sin(t / 700);

    const R = Math.min(W, H) * 0.26 * pulse;

    const g = cg.createRadialGradient(W/2, H/2, R*0.1, W/2, H/2, Math.max(W, H) * 0.7);
    g.addColorStop(0, `rgba(${c},${P.glow * 0.9})`);
    g.addColorStop(0.35, `rgba(${c},${P.glow * 0.15})`);
    g.addColorStop(1, 'transparent');
    cg.fillStyle = g;
    cg.fillRect(0, 0, W, H);

    for (const s of stars) {
      s.z += 0.002 * spin;
      if (s.z > 1) s.z -= 1;
      const sx = (s.x + Math.sin(t/9000) * 0.02) * W;
      const sy = (s.y + Math.cos(t/11000) * 0.02) * H;
      const a = 0.10 + 0.35 * s.z;
      cg.fillStyle = `rgba(${c},${a})`;
      cg.fillRect(sx, sy, s.s, s.s);
    }

    if (state === 'thinking' || state === 'typing') {
      tunnel += state === 'typing' ? 0.05 : 0.035;
      const rings = 16;
      for (let i = 0; i < rings; i++) {
        const z = ((i / rings) + tunnel) % 1;
        const rr = R * (0.3 + z * 3.2);
        const a = (1 - z) * 0.32;
        cg.strokeStyle = `rgba(${c},${a})`;
        cg.lineWidth = (1.6 - z * 1.2);
        cg.beginPath();
        cg.arc(W/2, H/2, rr, 0, Math.PI * 2);
        cg.stroke();
      }
    }

    const cubeScale = R * 1.55;
    const a4 = t4 * 0.9, b4 = t4 * 0.7, c4 = t4 * 0.5, d4 = t4 * 0.3;
    const rotVerts = hyper.verts.map(v => {
      const r = rot4(v, a4, b4, c4, d4);
      return { r, p: project(r[0], r[1], r[2], r[3], W, H, cubeScale) };
    });
    cg.lineWidth = 1.1;
    for (const [i, j] of hyper.edges) {
      const A = rotVerts[i].p, B = rotVerts[j].p;
      const a = 0.10 + 0.35 * (1 - (A.w + 1) / 2);
      cg.strokeStyle = `rgba(${c},${a})`;
      cg.beginPath();
      cg.moveTo(A.x, A.y);
      cg.lineTo(B.x, B.y);
      cg.stroke();
    }
    for (const { p } of rotVerts) {
      const sz = (1.2 + (1 - (p.w + 1) / 2) * 2) * DPR;
      cg.fillStyle = `rgba(${c},${0.4 + 0.6 * (1 - (p.w + 1) / 2)})`;
      cg.fillRect(p.x - sz/2, p.y - sz/2, sz, sz);
    }

    const cosY = Math.cos(ang1), sinY = Math.sin(ang1);
    const cosX = Math.cos(ang2), sinX = Math.sin(ang2);
    const projected = [];
    for (const [x, y, z] of pts) {
      const x1 = x * cosY - z * sinY;
      const z1 = x * sinY + z * cosY;
      const y1 = y * cosX - z1 * sinX;
      const z2 = y * sinX + z1 * cosX;
      const k = 1.9 / (1.9 + z2);
      projected.push({ x: W/2 + x1 * R * k, y: H/2 + y1 * R * k, z: z2, k });
    }
    projected.sort((a, b) => a.z - b.z);

    cg.lineWidth = 0.6;
    const linkD = R * 0.30;
    for (let i = 0; i < projected.length; i += 2) {
      const A = projected[i];
      for (let j = i + 1; j < Math.min(projected.length, i + 6); j++) {
        const B = projected[j];
        const dx = A.x - B.x, dy = A.y - B.y;
        const d2 = dx*dx + dy*dy;
        if (d2 < linkD * linkD) {
          const a = (1 - Math.sqrt(d2)/linkD) * 0.16 * (1 - (A.z+1)/2);
          cg.strokeStyle = `rgba(${c},${a})`;
          cg.beginPath();
          cg.moveTo(A.x, A.y); cg.lineTo(B.x, B.y); cg.stroke();
        }
      }
    }
    for (const p of projected) {
      const sz = (0.9 + (1 - (p.z + 1) / 2) * 1.8) * DPR;
      const a = 0.2 + 0.8 * (1 - (p.z + 1) / 2);
      cg.fillStyle = `rgba(${c},${a})`;
      cg.fillRect(p.x - sz/2, p.y - sz/2, sz, sz);
    }

    for (let k = 0; k < 3; k++) {
      cg.strokeStyle = `rgba(${c},${0.40 - k * 0.10})`;
      cg.lineWidth = (1.4 - k * 0.25);
      cg.beginPath();
      const rr = R * (1.24 + k * 0.17);
      const tilt = (k + 1) * 0.5 + t4 * (k % 2 ? -2 : 2);
      for (let a = 0; a <= Math.PI * 2 + 0.05; a += 0.05) {
        const x = Math.cos(a) * rr;
        const z = Math.sin(a) * rr;
        const yT = z * Math.sin(tilt) * 0.42;
        const px = W/2 + x * 0.72;
        const py = H/2 + yT * 0.72;
        if (a === 0) cg.moveTo(px, py); else cg.lineTo(px, py);
      }
      cg.stroke();
    }

    const coreR = R * 0.32 * (1 + 0.08 * Math.sin(t / 260));
    cg.beginPath();
    cg.arc(W/2, H/2, coreR, 0, Math.PI * 2);
    cg.strokeStyle = `rgba(${c},0.95)`;
    cg.lineWidth = 1.8;
    cg.shadowColor = `rgb(${c})`;
    cg.shadowBlur = 30;
    cg.stroke();
    cg.shadowBlur = 0;

    const ig = cg.createRadialGradient(W/2, H/2, 0, W/2, H/2, coreR);
    ig.addColorStop(0, `rgba(${c},0.75)`);
    ig.addColorStop(0.6, `rgba(${c},0.25)`);
    ig.addColorStop(1, 'transparent');
    cg.fillStyle = ig;
    cg.beginPath();
    cg.arc(W/2, H/2, coreR, 0, Math.PI * 2);
    cg.fill();

    if (state === 'answering' || state === 'speaking') {
      shatter += 0.07;
      const count = state === 'answering' ? 30 : 14;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + shatter;
        const r = R * (0.9 + 0.5 * Math.sin(t / 300 + i));
        const x = W/2 + Math.cos(a) * r;
        const y = H/2 + Math.sin(a) * r;
        const sz = 2 + Math.sin(t / 150 + i) * 1.2;
        cg.fillStyle = `rgba(${c},${0.5 + 0.4 * Math.sin(t/200 + i)})`;
        cg.fillRect(x, y, sz, sz);
      }
    }
  }

  function drawWave(t) {
    const W = wave.clientWidth, H = wave.clientHeight;
    if (!W || !H) return;
    wave.width = W * DPR; wave.height = H * DPR;
    wg.setTransform(DPR, 0, 0, DPR, 0, 0);
    wg.clearRect(0, 0, W, H);

    const P = PAL[state] || PAL.idle;
    const c = P.rgb;

    wg.strokeStyle = `rgba(${c},0.08)`;
    wg.lineWidth = 1;
    wg.beginPath();
    wg.moveTo(0, H/2); wg.lineTo(W, H/2); wg.stroke();

    let freq = null;
    if (analyser && freqBuf && (state === 'listening' || state === 'speaking')) {
      analyser.getByteFrequencyData(freqBuf);
      freq = freqBuf;
    }

    const layers = 4;
    for (let L = 0; L < layers; L++) {
      wg.beginPath();
      wg.strokeStyle = `rgba(${c},${0.92 - L * 0.2})`;
      wg.lineWidth = (2.4 - L * 0.5);
      wg.shadowColor = `rgb(${c})`;
      wg.shadowBlur = (16 - L * 4);

      for (let i = 0; i <= W; i += 2) {
        const xn = i / W;
        let v = 0;
        if (freq && L === 0) {
          const idx = Math.floor(xn * freq.length * 0.7);
          v = (freq[idx] / 255 - 0.25) * 1.6;
        } else if (state === 'speaking') {
          v = Math.sin(xn * 22 + t/55) * Math.sin(xn * 5 + t/320) * 0.7
            + Math.sin(xn * 48 + t/85) * 0.22;
        } else if (state === 'answering') {
          v = Math.sin(xn * 14 + t/40) * 0.5 + Math.sin(xn * 32 - t/70) * 0.25;
        } else if (state === 'thinking') {
          v = Math.sin(xn * 10 + t/38) * 0.20 + Math.sin(xn * 26 - t/58) * 0.10;
        } else if (state === 'typing') {
          v = Math.sin(xn * 40 + t/25) * 0.18 + Math.sin(xn * 12 - t/45) * 0.10;
        } else if (state === 'listening') {
          v = Math.sin(xn * 8 + t/220) * 0.14 + Math.sin(xn * 3 + t/420) * 0.08;
        } else {
          v = Math.sin(xn * 6 + t/800) * 0.06 + Math.sin(xn * 2.5 + t/1200) * 0.04;
        }
        const y = H/2 + v * H * 0.42 * (1 - L * 0.14);
        if (i === 0) wg.moveTo(i, y); else wg.lineTo(i, y);
      }
      wg.stroke();
    }
    wg.shadowBlur = 0;
  }

  function frame(t) {
    try { drawCore(t); drawWave(t); } catch (e) {}
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', () => {
    core.width = 0; wave.width = 0;
    DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  });
  requestAnimationFrame(frame);
  console.log('ULTRON 4D animation running');
})();