/* =====================================================================
   MOTION FIT ARCADE — 모션 핏 아케이드  (game.js)
   - 스마트폰 전면 카메라(getUserMedia) + TV 미러링 16:9 최적화
   - MediaPipe Pose(tasks-vision) AI 관절 인식 → 실패/지연 시
     ① 프레임 차분 모션 히트맵 폴백(순수 Canvas)  ② 터치/키보드 폴백
   - 게임: 스쿼트&점프 / 런지&펀치 / 레그레이즈 코어 배틀 / 오늘의 3분 릴레이
   - 실시간 자세 코칭: 관절 색상(초록·앰버·코랄) + 큰 한 줄 코칭 배지
   ===================================================================== */
'use strict';
(function () {

  /* ---------------------------------------------------------------- *
   * 0. 상수 & 유틸
   * ---------------------------------------------------------------- */
  const VW = 1600, VH = 900;
  const LANE_X = [380, 800, 1220];
  const PLAYER_Y = 742;
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const FONT = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

  function median(arr) {
    if (!arr || !arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[s.length >> 1];
  }
  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmt(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function setText(el, s) { if (el && el.__t !== s) { el.textContent = s; el.__t = s; } }
  function setClass(el, cls, on) { if (el) el.classList.toggle(cls, !!on); }

  /* ---------------------------------------------------------------- *
   * 1. 로컬 기록 (localStorage)
   * ---------------------------------------------------------------- */
  const Store = {
    KEY: 'motion-fit-arcade-v1',
    data: null,
    def() {
      return { best: { squat: 0, lunge: 0, legraise: 0, relay: 0 }, plays: 0, byMode: {}, seconds: 0, days: [], mute: false, overlay: true };
    },
    load() {
      const d = this.def();
      try {
        const raw = JSON.parse(localStorage.getItem(this.KEY) || '{}');
        if (raw && typeof raw === 'object') {
          const b = Object.assign({}, d.best, raw.best || {});
          for (const k of ['squat', 'lunge', 'legraise', 'relay']) d.best[k] = Number(b[k]) || 0;
          d.plays = Number(raw.plays) || 0;
          d.byMode = Object.assign({}, raw.byMode || {});
          d.seconds = Number(raw.seconds) || 0;
          d.days = Array.isArray(raw.days) ? raw.days.filter((x) => typeof x === 'string').sort().slice(-90) : [];
          d.mute = !!raw.mute;
          d.overlay = raw.overlay !== false;
        }
      } catch (e) { /* localStorage 사용 불가 시 기본값 */ }
      this.data = d;
      return d;
    },
    save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) { /* ignore */ } },
    streak() {
      const days = new Set(this.data.days || []);
      let streak = 0;
      const d = new Date();
      if (!days.has(todayKey(d))) d.setDate(d.getDate() - 1);
      while (days.has(todayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
      return streak;
    },
    playedToday() { return (this.data.days || []).includes(todayKey()); },
    record(modeId, score, secs) {
      const d = this.data;
      d.plays += 1;
      d.byMode[modeId] = (d.byMode[modeId] || 0) + 1;
      d.seconds += secs;
      const tk = todayKey();
      if (!d.days.includes(tk)) { d.days.push(tk); d.days.sort(); d.days = d.days.slice(-90); }
      let isRecord = false;
      if (score > d.best[modeId]) { d.best[modeId] = score; isRecord = true; }
      this.save();
      return { isRecord, best: d.best[modeId], streak: this.streak() };
    }
  };

  /* ---------------------------------------------------------------- *
   * 2. Web Audio 합성 효과음 (무음 토글)
   * ---------------------------------------------------------------- */
  const Sound = {
    ctx: null,
    ensure() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return this.ctx; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { this.ctx = new AC(); } catch (e) { return null; }
      return this.ctx;
    },
    get muted() { return !!(Store.data && Store.data.mute); },
    _tone(freq, dur, opts) {
      if (this.muted) return;
      const c = this.ensure(); if (!c) return;
      opts = opts || {};
      const to = opts.to || null, type = opts.type || 'sine', vol = opts.vol == null ? 0.16 : opts.vol, delay = opts.delay || 0;
      const t0 = c.currentTime + delay;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    },
    _noise(dur, vol, delay) {
      if (this.muted) return;
      const c = this.ensure(); if (!c) return;
      dur = dur || 0.09; vol = vol == null ? 0.18 : vol; delay = delay || 0;
      const t0 = c.currentTime + delay;
      const len = Math.max(1, Math.floor(c.sampleRate * dur));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource(); src.buffer = buf;
      const g = c.createGain(); g.gain.value = vol;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1700;
      src.connect(f).connect(g).connect(c.destination);
      src.start(t0);
    },
    countdown() { this._tone(520, 0.12, { type: 'triangle', vol: 0.16 }); },
    go() { this._tone(880, 0.3, { to: 1320, type: 'triangle', vol: 0.2 }); },
    pop() { this._tone(620, 0.09, { to: 980, type: 'sine', vol: 0.2 }); this._noise(0.05, 0.1); },
    coin() { this._tone(1046, 0.08, { type: 'square', vol: 0.08 }); this._tone(1568, 0.16, { type: 'square', vol: 0.08, delay: 0.07 }); },
    jump() { this._tone(280, 0.2, { to: 720, type: 'triangle', vol: 0.18 }); },
    squatGood(perfect) {
      this._tone(perfect ? 660 : 520, 0.12, { type: 'triangle', vol: 0.16 });
      if (perfect) this._tone(990, 0.2, { type: 'triangle', vol: 0.16, delay: 0.09 });
    },
    lunge() { this._tone(392, 0.1, { to: 523, type: 'triangle', vol: 0.18 }); this._tone(659, 0.14, { type: 'triangle', vol: 0.14, delay: 0.08 }); },
    wave(k) {
      k = k || 1;
      this._tone(180, 0.28, { to: 900 * k, type: 'sawtooth', vol: 0.09 });
      this._tone(360, 0.22, { to: 1400 * k, type: 'sine', vol: 0.12, delay: 0.03 });
    },
    cue() { this._tone(440, 0.08, { type: 'square', vol: 0.05 }); },
    tick() { this._tone(300, 0.05, { type: 'square', vol: 0.05 }); },
    stage() { this._tone(523, 0.12, { type: 'triangle', vol: 0.14 }); this._tone(784, 0.18, { type: 'triangle', vol: 0.14, delay: 0.1 }); },
    hurt() { this._tone(220, 0.26, { to: 70, type: 'sawtooth', vol: 0.16 }); this._noise(0.12, 0.14); },
    miss() { this._tone(240, 0.18, { to: 160, type: 'triangle', vol: 0.1 }); },
    missSoft() { this._tone(320, 0.1, { to: 260, type: 'triangle', vol: 0.08 }); },
    fever() { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.14, { type: 'triangle', vol: 0.14, delay: i * 0.07 })); },
    combo(n) { this._tone(440 + (n % 10) * 55, 0.11, { to: 660 + (n % 10) * 55, type: 'triangle', vol: 0.11 }); },
    fanfare() {
      const seq = [523, 659, 784, 1046, 1318];
      seq.forEach((f, i) => {
        this._tone(f, 0.22, { type: 'triangle', vol: 0.16, delay: i * 0.11 });
        this._tone(f / 2, 0.22, { type: 'sine', vol: 0.1, delay: i * 0.11 });
      });
    },
    lose() { this._tone(330, 0.3, { to: 110, type: 'sawtooth', vol: 0.12 }); }
  };

  /* ---------------------------------------------------------------- *
   * 3. 프레임 차분 모션 히트맵 (외부 라이브러리 0개 폴백)
   * ---------------------------------------------------------------- */
  class FrameDiff {
    constructor(video) {
      this.video = video;
      this.w = 64; this.h = 48;
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.w; this.canvas.height = this.h;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.gray = new Float32Array(this.w * this.h);
      this.prev = new Float32Array(this.w * this.h);
      this.grid = new Float32Array(this.w * this.h);
      this.hasPrev = false;
      this.energy = 0; this.cxN = 0.5; this.cyN = 0.5;
      this.bottomDensity = 0; this.topDensity = 0; this.leftDensity = 0; this.rightDensity = 0;
    }
    update() {
      const v = this.video;
      if (!v || v.readyState < 2 || !v.videoWidth) return;
      try { this.ctx.drawImage(v, 0, 0, this.w, this.h); } catch (e) { return; }
      let img;
      try { img = this.ctx.getImageData(0, 0, this.w, this.h).data; } catch (e) { return; }
      const w = this.w, h = this.h, gray = this.gray, prev = this.prev, grid = this.grid;
      for (let i = 0, j = 0; i < w * h; i++, j += 4) gray[i] = img[j] * 0.3 + img[j + 1] * 0.59 + img[j + 2] * 0.11;
      let total = 0, sx = 0, sy = 0, bottom = 0, top = 0, left = 0, right = 0;
      const half = w * h / 2;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const i = row + x;
          let val = 0;
          if (this.hasPrev) {
            const d = Math.abs(gray[i] - prev[i]);
            if (d > 14) val = Math.min(1, (d - 14) / 60);
          }
          grid[i] = val;
          if (val > 0.02) {
            const mx = 1 - (x + 0.5) / w;  // 거울 모드 좌표로 뒤집기
            const my = (y + 0.5) / h;
            total += val; sx += mx * val; sy += my * val;
            if (my >= 0.5) bottom += val; else top += val;
            if (mx < 0.5) left += val; else right += val;
          }
        }
      }
      prev.set(gray); this.hasPrev = true;
      this.energy = total / (w * h);
      if (total > 0.001) { this.cxN = sx / total; this.cyN = sy / total; }
      this.bottomDensity = bottom / half; this.topDensity = top / half;
      this.leftDensity = left / half; this.rightDensity = right / half;
    }
    motionAt(nx, ny, r) {
      const w = this.w, h = this.h, grid = this.grid;
      const gx = (1 - clamp(nx, 0, 1)) * w, gy = clamp(ny, 0, 1) * h;
      const rx = Math.max(1.5, r * w), ry = Math.max(1.5, r * (VW / VH) * h);
      let sum = 0, n = 0;
      for (let y = Math.max(0, Math.floor(gy - ry)); y < Math.min(h, Math.ceil(gy + ry)); y++) {
        for (let x = Math.max(0, Math.floor(gx - rx)); x < Math.min(w, Math.ceil(gx + rx)); x++) {
          const dx = (x + 0.5 - gx) / rx, dy = (y + 0.5 - gy) / ry;
          if (dx * dx + dy * dy <= 1) { sum += grid[y * w + x]; n++; }
        }
      }
      return n ? sum / n : 0;
    }
  }

  /* ---------------------------------------------------------------- *
   * 4. 모션 엔진: MediaPipe Pose (CDN 비동기) + 프레임 차분 폴백
   * ---------------------------------------------------------------- */
  const POSE_CDNS = [
    { mod: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs', wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm' },
    { mod: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs', wasm: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/wasm' }
  ];
  const POSE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

  function importWithTimeout(url, ms) {
    return new Promise((resolve, reject) => {
      let done = false;
      const t = setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, ms);
      import(url).then((m) => { if (!done) { done = true; clearTimeout(t); resolve(m); } })
        .catch((e) => { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  async function createPoseLandmarker() {
    let lastErr = null;
    for (const c of POSE_CDNS) {
      try {
        const mod = await importWithTimeout(c.mod, 9000);
        const PoseLandmarker = mod.PoseLandmarker;
        const FilesetResolver = mod.FilesetResolver;
        if (!PoseLandmarker || !FilesetResolver) throw new Error('pose module missing');
        const fileset = await FilesetResolver.forVisionTasks(c.wasm);
        for (const delegate of ['GPU', 'CPU']) {
          try {
            return await PoseLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: POSE_MODEL, delegate: delegate },
              runningMode: 'VIDEO', numPoses: 1,
              minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5
            });
          } catch (e) { lastErr = e; }
        }
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('AI 자세 인식기를 불러오지 못했어요');
  }

  class MotionEngine {
    constructor(video) {
      this.video = video;
      this.source = 'framediff';          // framediff | mediapipe
      this.poseState = 'loading';         // loading | ready | failed
      this.poseError = '';
      this.landmarker = null;
      this.diff = new FrameDiff(video);
      this.geom = null;
      this.poseVisible = false;
      this.lastTs = 0;
      this.lastT = 0;
      this.nowSec = 0;
      this.handPrev = { L: null, R: null };
      this.smap = { ox: 0, oy: 0, dw: VW, dh: VH };
      this.onChange = null;
      this.destroyed = false;
    }
    start() {
      createPoseLandmarker().then((lm) => {
        if (this.destroyed) { try { lm.close(); } catch (e) { /* ignore */ } return; }
        this.landmarker = lm;
        this.source = 'mediapipe';
        this.poseState = 'ready';
        if (this.onChange) this.onChange(this.source);
      }).catch((err) => {
        if (this.destroyed) return;
        this.poseState = 'failed';
        this.poseError = (err && err.message) ? String(err.message) : String(err);
        if (this.onChange) this.onChange(this.source);
      });
    }
    stop() {
      this.destroyed = true;
      if (this.landmarker) { try { this.landmarker.close(); } catch (e) { /* ignore */ } this.landmarker = null; }
    }
    computeSmap() {
      const v = this.video;
      const vw = v.videoWidth || 16, vh = v.videoHeight || 9;
      const sc = Math.min(VW / vw, VH / vh);
      const dw = vw * sc, dh = vh * sc;
      this.smap = { ox: (VW - dw) / 2, oy: (VH - dh) / 2, dw: dw, dh: dh };
      return this.smap;
    }
    update(nowMs) {
      const v = this.video;
      if (!v || v.readyState < 2) return;
      const dt = Math.min(0.1, (nowMs - this.lastT) / 1000 || 0.016);
      this.lastT = nowMs; this.nowSec = nowMs / 1000;
      this.computeSmap();
      if (this.source === 'mediapipe' && this.landmarker) {
        let res = null;
        try {
          const ts = Math.max(Math.round(nowMs), this.lastTs + 1);
          this.lastTs = ts;
          res = this.landmarker.detectForVideo(v, ts);
        } catch (e) { res = null; }
        const lms = res && res.landmarks && res.landmarks[0];
        if (lms && lms.length >= 29) {
          const g = this.buildGeom(lms);
          this.geom = g || null;
          this.poseVisible = !!g;
        } else {
          this.geom = null; this.poseVisible = false;
        }
      } else {
        this.diff.update();
      }
    }
    buildGeom(lms) {
      const asp = (this.video.videoWidth && this.video.videoHeight) ? this.video.videoWidth / this.video.videoHeight : 16 / 9;
      const P = (i) => {
        const p = lms[i];
        if (!p) return null;
        return { x: 1 - (p.x == null ? 0.5 : p.x), y: (p.y == null ? 0.5 : p.y), z: p.z || 0, v: (p.visibility == null ? 1 : p.visibility) };
      };
      const g = {
        asp: asp, t: this.nowSec,
        nose: P(0), ls: P(11), rs: P(12), le: P(13), re: P(14), lw: P(15), rw: P(16),
        lhip: P(23), rhip: P(24), lk: P(25), rk: P(26), la: P(27), ra: P(28), lh: P(29), rh: P(30), lf: P(31), rf: P(32)
      };
      const core = [g.ls, g.rs, g.lhip, g.rhip];
      if (core.some((p) => !p) || Math.min(core[0].v, core[1].v, core[2].v, core[3].v) < 0.45) return null;
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      g.shoulderMid = mid(g.ls, g.rs);
      g.hipMid = mid(g.lhip, g.rhip);
      const ok = (p, th) => !!p && p.v > (th == null ? 0.45 : th);
      g.hasKnees = ok(g.lk) && ok(g.rk);
      g.hasAnkles = ok(g.la) && ok(g.ra);
      g.ankleMid = g.hasAnkles ? mid(g.la, g.ra) : (g.hasKnees ? mid(g.lk, g.rk) : null);
      g.shoulderWidth = Math.max(0.02, Math.hypot((g.ls.x - g.rs.x) * asp, g.ls.y - g.rs.y));
      g.torsoLen = Math.max(0.02, Math.hypot((g.shoulderMid.x - g.hipMid.x) * asp, g.shoulderMid.y - g.hipMid.y));
      const ang = (b, a, c) => {
        const ax = (a.x - b.x) * asp, ay = a.y - b.y, cx = (c.x - b.x) * asp, cy = c.y - b.y;
        const la = Math.hypot(ax, ay), lc = Math.hypot(cx, cy);
        if (la < 1e-5 || lc < 1e-5) return null;
        const cs = clamp((ax * cx + ay * cy) / (la * lc), -1, 1);
        return Math.acos(cs) * 180 / Math.PI;
      };
      g.kneeAngL = (g.hasKnees && g.hasAnkles) ? ang(g.lk, g.lhip, g.la) : null;
      g.kneeAngR = (g.hasKnees && g.hasAnkles) ? ang(g.rk, g.rhip, g.ra) : null;
      const ks = [g.kneeAngL, g.kneeAngR].filter((v) => v != null);
      g.kneeAvg = ks.length ? (ks[0] + (ks[1] == null ? ks[0] : ks[1])) / ks.length : null;
      g.hipFlex = g.ankleMid ? ang(g.hipMid, g.shoulderMid, g.ankleMid) : null;
      g.torsoLeanDeg = Math.abs(Math.atan2((g.shoulderMid.x - g.hipMid.x) * asp, Math.max(0.02, g.hipMid.y - g.shoulderMid.y))) * 180 / Math.PI;
      g.shoulderTilt = Math.abs(g.ls.y - g.rs.y) / g.shoulderWidth;
      g.kneeTilt = g.hasKnees ? Math.abs(g.lk.y - g.rk.y) / g.shoulderWidth : 0;
      g.ankleSpread = g.hasAnkles ? Math.abs(g.la.x - g.ra.x) / g.shoulderWidth : null;
      g.bodyCenterX = (g.shoulderMid.x + g.hipMid.x) / 2;
      const hs = (p, side) => {
        if (!p || p.v < 0.3) { this.handPrev[side] = null; return null; }
        const prev = this.handPrev[side];
        let speed = 0;
        if (prev) {
          const dts = this.nowSec - prev.t;
          if (dts > 0.001 && dts < 0.4) speed = Math.hypot(p.x - prev.x, p.y - prev.y) / dts;
        }
        this.handPrev[side] = { x: p.x, y: p.y, t: this.nowSec };
        return { x: p.x, y: p.y, speed: speed };
      };
      g.handL = hs(g.lw, 'L');
      g.handR = hs(g.rw, 'R');
      return g;
    }
  }

  /* ---------------------------------------------------------------- *
   * 5. 자세 분석기: 캘리브레이션 + 모드별 지표 + 코칭
   * ---------------------------------------------------------------- */
  function emptySamples() {
    return { shoulderY: [], hipY: [], ankleY: [], kneeAvg: [], hipFlex: [], torsoLen: [], legLen: [], legDown: [], ankleSpread: [], zL: [], zR: [] };
  }

  class Analyzer {
    constructor() {
      this.modeType = 'squat';
      this.base = null;
      this.calibrating = false;
      this.samples = null;
      this.sampleCount = 0;
      this.resetSmooth();
    }
    resetSmooth() {
      this.smoothDepth = 0; this.smoothJump = 0; this.smoothRaise = 0; this.smoothLunge = 0;
      this.prevRaise = 0; this.raiseVel = 0;
    }
    beginCalibration(type) {
      this.modeType = type;
      this.calibrating = true;
      this.base = null;
      this.samples = emptySamples();
      this.sampleCount = 0;
      this.resetSmooth();
    }
    setMode(type) {
      this.modeType = type;
      this.resetSmooth();
    }
    addSample(g) {
      if (!this.samples) { this.samples = emptySamples(); this.sampleCount = 0; }
      const s = this.samples;
      s.shoulderY.push(g.shoulderMid.y);
      s.hipY.push(g.hipMid.y);
      s.torsoLen.push(g.torsoLen);
      if (g.ankleMid) {
        s.ankleY.push(g.ankleMid.y);
        s.legLen.push(Math.hypot((g.ankleMid.x - g.hipMid.x) * g.asp, g.ankleMid.y - g.hipMid.y));
        s.legDown.push(g.ankleMid.y - g.hipMid.y);
      }
      if (g.kneeAvg != null) s.kneeAvg.push(g.kneeAvg);
      if (g.hipFlex != null) s.hipFlex.push(g.hipFlex);
      if (g.ankleSpread != null) s.ankleSpread.push(g.ankleSpread);
      if (g.la) s.zL.push(g.la.z);
      if (g.ra) s.zR.push(g.ra.z);
      this.sampleCount++;
    }
    finalizeCalibration() {
      const s = this.samples;
      this.calibrating = false;
      if (!s || this.sampleCount < 3) {
        this.base = null; this.sampleCount = 0; this.samples = emptySamples();
        return false;
      }
      const m = (a) => median(a);
      this.base = {
        shoulderY: m(s.shoulderY), hipY: m(s.hipY), ankleY: m(s.ankleY),
        kneeAvg: m(s.kneeAvg), hipFlex: m(s.hipFlex), torsoLen: m(s.torsoLen) || 0.25,
        legLen: m(s.legLen), legDown: m(s.legDown), ankleSpread: m(s.ankleSpread),
        zL: m(s.zL), zR: m(s.zR)
      };
      this.resetSmooth();
      return true;
    }
    update(g, dt) {
      const m = {
        pose: true, depth: 0, jumpH: 0, hipDrop: 0, torsoLean: 0, shoulderTilt: 0, kneeTilt: 0,
        lungeSide: null, lungeScore: 0, lungeActive: false, legRaise: 0, dRaise: 0, kneeBent: false,
        hands: [], bodyX: null, coach: { state: null, text: '' }
      };
      if (this.calibrating) { this.addSample(g); return m; }
      if (!this.base) {
        if (!this.samples) { this.samples = emptySamples(); this.sampleCount = 0; }
        this.addSample(g);
        if (this.sampleCount >= 10) this.finalizeCalibration();
        return m;
      }
      const base = this.base;
      const torso = Math.max(0.04, base.torsoLen || 0.25);
      m.bodyX = g.bodyCenterX;
      // ---- 스쿼트 깊이 (무릎 각도 + 골반 하강)
      let depthAngle = null;
      if (g.kneeAvg != null && base.kneeAvg != null) depthAngle = (base.kneeAvg - g.kneeAvg) / 75;
      const hipDropRaw = (g.hipMid.y - base.hipY) / torso;
      let depthRaw = Math.max(depthAngle != null ? depthAngle : -1, (hipDropRaw - 0.04) / 0.6);
      depthRaw = clamp(Number.isFinite(depthRaw) ? depthRaw : 0, 0, 1.4);
      this.smoothDepth += (depthRaw - this.smoothDepth) * Math.min(1, dt * 14);
      m.depth = this.smoothDepth;
      m.hipDrop = clamp(hipDropRaw, -0.6, 1.8);
      // ---- 점프 높이 (골반 상승 + 발이 바닥에서 뜨는지)
      let jumpRaw = Math.max(0, (base.hipY - g.hipMid.y) / torso);
      if (base.ankleY != null && g.ankleMid) {
        const ankleRise = (base.ankleY - g.ankleMid.y) / torso;
        jumpRaw = Math.min(jumpRaw, Math.max(0, ankleRise));
      }
      jumpRaw = clamp(Number.isFinite(jumpRaw) ? jumpRaw : 0, 0, 2);
      this.smoothJump += (jumpRaw - this.smoothJump) * Math.min(1, dt * 16);
      m.jumpH = this.smoothJump;
      // ---- 상체 자세
      m.torsoLean = g.torsoLeanDeg || 0;
      m.shoulderTilt = g.shoulderTilt || 0;
      m.kneeTilt = g.kneeTilt || 0;
      // ---- 런지: 골반 하강 + 좌우 무릎/발 위치·깊이 차이 + z(앞다리)
      const bendL = (base.kneeAvg != null && g.kneeAngL != null) ? base.kneeAvg - g.kneeAngL : null;
      const bendR = (base.kneeAvg != null && g.kneeAngR != null) ? base.kneeAvg - g.kneeAngR : null;
      const bendMax = Math.max(bendL != null ? bendL : -99, bendR != null ? bendR : -99);
      let lungeSide = null;
      const zL = (g.la && base.zL != null) ? g.la.z - base.zL : null;
      const zR = (g.ra && base.zR != null) ? g.ra.z - base.zR : null;
      if (zL != null && zR != null && Math.abs(zL - zR) > 0.045) lungeSide = zL < zR ? 'left' : 'right';
      else if (bendL != null && bendR != null && Math.abs(bendL - bendR) > 12) lungeSide = bendL > bendR ? 'left' : 'right';
      else if (g.hasKnees && Math.abs(g.lk.y - g.rk.y) > 0.045) lungeSide = g.lk.y < g.rk.y ? 'left' : 'right';
      else if (g.la && g.ra && Math.abs(g.la.y - g.ra.y) > 0.035) lungeSide = g.la.y > g.ra.y ? 'left' : 'right';
      const bendTerm = bendMax > 0 ? bendMax / 65 : 0;
      const hipTerm = Math.max(0, hipDropRaw) / 0.5;
      let lungeRaw = clamp(Math.max(bendTerm * 0.85, hipTerm), 0, 1.4);
      if (!lungeSide) lungeRaw *= 0.35;
      lungeRaw = Number.isFinite(lungeRaw) ? lungeRaw : 0;
      this.smoothLunge += (lungeRaw - this.smoothLunge) * Math.min(1, dt * 12);
      m.lungeScore = this.smoothLunge;
      m.lungeSide = lungeSide;
      m.lungeActive = m.lungeScore > 0.3 && !!lungeSide;
      // ---- 레그레이즈: 어깨-골반-발목 각도 + 발목 상승 높이
      let raiseAngle = null;
      if (g.hipFlex != null && base.hipFlex != null) raiseAngle = (base.hipFlex - g.hipFlex) / 80;
      let raiseY = null;
      if (g.ankleMid && base.legDown != null && base.legLen && base.legLen > 0.03) {
        raiseY = (base.legDown - (g.ankleMid.y - g.hipMid.y)) / base.legLen;
      }
      let raiseRaw = Math.max(raiseAngle != null ? raiseAngle : -1, raiseY != null ? raiseY : -1);
      raiseRaw = clamp(Number.isFinite(raiseRaw) ? raiseRaw : 0, 0, 1.4);
      this.smoothRaise += (raiseRaw - this.smoothRaise) * Math.min(1, dt * 12);
      m.legRaise = this.smoothRaise;
      const dv = (this.smoothRaise - this.prevRaise) / Math.max(dt, 0.001);
      this.raiseVel += (dv - this.raiseVel) * Math.min(1, dt * 10);
      this.prevRaise = this.smoothRaise;
      m.dRaise = this.raiseVel;
      m.kneeBent = !!(g.kneeAvg != null && g.kneeAvg < 135 && m.legRaise > 0.25);
      // ---- 손 (펀치)
      if (g.handL) m.hands.push({ side: 'L', x: g.handL.x, y: g.handL.y, speed: g.handL.speed });
      if (g.handR) m.hands.push({ side: 'R', x: g.handR.x, y: g.handR.y, speed: g.handR.speed });
      // ---- 코칭
      m.coach = this.evalCoach(m);
      return m;
    }
    evalCoach(m) {
      const mode = this.modeType;
      let state = null, text = '';
      if (mode === 'squat') {
        if (m.depth > 0.16) {
          if (m.depth < 0.55) { state = 'warn'; text = '더 내려가도 좋아요!'; }
          else if (m.torsoLean > 34) { state = 'bad'; text = '상체 조금만 세워요!'; }
          else if (m.shoulderTilt > 0.16 || m.kneeTilt > 0.22) { state = 'warn'; text = '좌우 균형 맞춰주세요!'; }
          else if (m.depth >= 0.82) { state = 'good'; text = '깊이 PERFECT!'; }
          else { state = 'good'; text = '자세 굿!'; }
        } else if (m.jumpH > 0.2) {
          state = 'good'; text = m.jumpH > 0.6 ? '슈퍼 점프!' : '점프 굿!';
        }
      } else if (mode === 'lunge') {
        if (m.hipDrop > 0.1 || m.lungeScore > 0.22) {
          if (m.hipDrop < 0.22 && m.lungeScore < 0.5) { state = 'warn'; text = '골반 더 낮춰요!'; }
          else if (m.torsoLean > 24) { state = 'bad'; text = '상체 수직 유지!'; }
          else { state = 'good'; text = '런지 굿!'; }
        }
      } else if (mode === 'legraise') {
        if (m.legRaise > 0.2) {
          if (m.dRaise < -1.4 && m.legRaise > 0.25) { state = 'bad'; text = '천천히 버티며 내려요!'; }
          else if (m.kneeBent && m.legRaise > 0.35) { state = 'warn'; text = '무릎 쫙 펴주세요!'; }
          else if (m.legRaise < 0.55) { state = 'warn'; text = '다리 조금만 더 올려요!'; }
          else { state = 'good'; text = '복부 힘!'; }
        }
      }
      return { state: state, text: text };
    }
  }

  /* ---------------------------------------------------------------- *
   * 6. 게임 모드 정의
   * ---------------------------------------------------------------- */
  const MODES = {
    squat: {
      id: 'squat', emoji: '🦵', name: '스쿼트 & 점프', kicker: 'GAME 01 · 하체 파워',
      desc: '장애물은 점프, 머리 위 바는 스쿼트! 좌우로 움직여 벽을 피하고 코인을 모아요.',
      how: [
        '전신 장애물 → 제자리에서 힘차게 점프! 높으면 슈퍼 점프 보너스',
        '머리 위 바 → 스쿼트로 쏙! 깊이 파고들수록 PERFECT 판정',
        '좌우 벽 → 몸을 옆으로 옮겨 피하기 · 같은 줄의 코인 줍기'
      ],
      camTip: '📷 폰을 TV 아래에 세우고 뒤로 2m 정도 — 전신이 화면 안에 들어오게 서 주세요!',
      camFrame: '뒤로 2m 정도 물러나 주세요', camFrameSub: '전신이 화면 안에 들어오게 서 주세요',
      countTip: '서서 준비! 3초 동안 서 있는 자세를 기준으로 저장해요'
    },
    lunge: {
      id: 'lunge', emoji: '🔥', name: '런지 & 펀치 챌린지', kicker: 'GAME 02 · 전신 아케이드',
      desc: '왼쪽·오른쪽 런지를 번갈아 하고, 화면에 뜬 네온 버블을 양손 펀치로 터뜨려요!',
      how: [
        '큐가 나오면 무릎을 굽혀 런지! 골반을 낮출수록 점수가 쑥쑥',
        '왼손·오른손 펀치로 버블을 터뜨리기 — 폭탄은 피하기',
        '콤보 8개를 쌓으면 FEVER ×2!'
      ],
      camTip: '📷 뒤로 2m 정도 — 머리부터 무릎·발까지, 양손이 화면 안에 들어오게 서 주세요!',
      camFrame: '뒤로 2m 정도 물러나 주세요', camFrameSub: '양손과 다리가 화면 안에 들어오게 서 주세요',
      countTip: '서서 준비! 3초 동안 서 있는 자세를 기준으로 저장해요'
    },
    legraise: {
      id: 'legraise', emoji: '💪', name: '레그레이즈 코어 배틀', kicker: 'GAME 03 · 코어 배틀',
      desc: '바닥에 누워 다리를 올려 차지 → 내리면 에너지파! 보스 몬스터를 격파하세요.',
      how: [
        '바닥에 누워 다리를 쭉 펴고 시작!',
        '다리를 올려 유지 → 차지 빔! 천천히 내리면 에너지파 발사',
        '다리가 높을수록 PERFECT! 보스 공격은 에너지파로 요격'
      ],
      camTip: '📷 폰을 옆이나 대각선 아래에 세워두면 다리 움직임이 잘 잡혀요!',
      camFrame: '폰을 옆/대각선 아래에 세워요', camFrameSub: '눕기 전에 폰을 옆이나 대각선 아래로 세워 주세요',
      countTip: '바닥에 눕고 다리를 쭉 펴 주세요! 기준 자세를 저장해요'
    },
    relay: {
      id: 'relay', emoji: '⏱️', name: '오늘의 3분 릴레이', kicker: 'BONUS · 약 3분 올인원',
      desc: '스쿼트&점프 → 런지&펀치 → 버블 펀치 → 레그레이즈! 휴식 10초 포함 약 3분 코스.',
      how: [
        '스쿼트&점프 35초 → 휴식 10초',
        '런지&펀치 35초 → 휴식 10초 → 버블 펀치 35초',
        '15초 준비 후 레그레이즈 코어 배틀 35초'
      ],
      camTip: '📷 서서 하는 코스는 폰을 세워두고, 마지막 레그레이즈 15초 준비 때 폰을 옆/대각선 아래로 바꿔 주세요!',
      camFrame: '뒤로 2m 정도 물러나 주세요', camFrameSub: '서서 하는 코스예요 — 마지막에 눕는 준비 시간이 있어요',
      countTip: '서서 준비! 3초 동안 서 있는 자세를 기준으로 저장해요'
    }
  };
  const RANKS = { squat: [2600, 1700, 900], lunge: [3200, 2100, 1100], legraise: [2600, 1700, 900], relay: [5000, 3400, 2000] };
  const BUBBLE_ZONES = {
    left: [0.10, 0.32, 0.28, 0.56],
    right: [0.68, 0.90, 0.28, 0.56],
    top: [0.42, 0.58, 0.14, 0.28]
  };
  const GOOD_COACH = ['깊이 PERFECT!', '자세 굿!', '런지 굿!', '복부 힘!', '슈퍼 점프!', '점프 굿!'];

  function buildSegments(modeId) {
    if (modeId === 'squat') return [{ type: 'squat', dur: 75, label: '스쿼트 & 점프' }];
    if (modeId === 'lunge') return [{ type: 'lunge', dur: 75, label: '런지 & 펀치 챌린지' }];
    if (modeId === 'legraise') return [{ type: 'legraise', dur: 75, label: '레그레이즈 코어 배틀' }];
    return [
      { type: 'squat', dur: 35, label: '스쿼트 & 점프' },
      { type: 'rest', dur: 10, label: '휴식' },
      { type: 'lunge', dur: 35, label: '런지 & 펀치' },
      { type: 'rest', dur: 10, label: '휴식' },
      { type: 'punch', dur: 35, label: '버블 펀치' },
      { type: 'prep', dur: 15, label: '레그레이즈 준비' },
      { type: 'legraise', dur: 35, label: '레그레이즈 코어 배틀' }
    ];
  }

  /* ---------------------------------------------------------------- *
   * 7. 앱 상태 & 화면 흐름
   * ---------------------------------------------------------------- */
  const state = {
    screen: 'home',        // home | camera | play
    modeId: null,
    stream: null,
    engine: null,
    useCamera: false,
    paused: false,
    finished: false,
    countdown: null,
    game: null
  };
  let game = null;

  const touchInput = {
    squatHeld: false,
    raiseHeld: false,
    jumpAt: 0,
    lungeAt: 0,
    punchAt: 0
  };

  const fxCanvas = { el: null, ctx: null, width: 0, height: 0 };
  let lastFrame = 0;

  function applyOverlayClass() {
    const on = !!(Store.data && Store.data.overlay);
    const st = $('stage');
    if (st) st.classList.toggle('video-off', !on);
    const b = $('btn-overlay');
    if (b) { b.textContent = on ? '🪞' : '🚫'; b.title = on ? '카메라 오버레이 끄기' : '카메라 오버레이 켜기'; }
  }

  function refreshHome() {
    const d = Store.data;
    const streak = Store.streak();
    setText($('stat-streak'), streak > 0 ? '🔥 ' + streak + '일' : '🔥 0일');
    setText($('stat-plays'), fmt(d.plays) + '회');
    const mins = d.seconds >= 60 ? Math.round(d.seconds / 60) : (d.seconds > 0 ? 1 : 0);
    setText($('stat-minutes'), fmt(mins) + '분');
    for (const m of ['squat', 'lunge', 'legraise', 'relay']) {
      setText($('best-' + m), '최고 ' + fmt(d.best[m]) + '점');
    }
    setText($('btn-home-sound'), d.mute ? '🔇 소리 꺼짐' : '🔊 소리 켜짐');
    setText($('btn-mute'), d.mute ? '🔇' : '🔊');
    applyOverlayClass();
  }

  function resizeCanvas() {
    const stage = $('stage');
    if (!stage || !fxCanvas.el) return;
    const r = stage.getBoundingClientRect();
    if (r.width < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.width * 9 / 16 * dpr);
    if (fxCanvas.el.width !== w || fxCanvas.el.height !== h) {
      fxCanvas.el.width = w; fxCanvas.el.height = h;
    }
    fxCanvas.width = w; fxCanvas.height = h;
    stage.style.setProperty('--k', (r.width / 1280).toFixed(4));
  }

  function hideAllScreens() {
    ['screen-home', 'screen-camera', 'screen-pause', 'screen-result'].forEach((id) => {
      const el = $(id); if (el) el.classList.add('hidden');
    });
  }

  /* ---------- 홈 ---------- */
  function goHome() {
    stopCamera();
    state.screen = 'home';
    state.paused = false; state.finished = false; state.countdown = null;
    state.modeId = null;
    game = null;
    $('playwrap').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('countdown').classList.add('hidden');
    $('stage-banner').classList.add('hidden');
    $('touchpad').classList.add('hidden');
    hideAllScreens();
    $('screen-home').classList.remove('hidden');
    refreshHome();
  }

  /* ---------- 카메라 준비 화면 ---------- */
  function setGuideBadge(text, cls) {
    const el = $('guide-badge');
    if (!el) return;
    el.textContent = text;
    el.className = 'cam-badge' + (cls ? ' ' + cls : '');
  }

  function updateGuideStatus() {
    const eng = state.engine;
    if (!state.useCamera || !eng) { setGuideBadge('카메라 대기 중', ''); return; }
    if (eng.source === 'mediapipe') {
      if (eng.poseVisible) setGuideBadge('🟢 AI 자세 인식 ON — 몸이 잡혔어요!', 'on');
      else setGuideBadge('🟢 AI 자세 인식 ON — 화면 안에 전신을 맞춰 주세요', 'on');
    } else if (eng.poseState === 'loading') {
      setGuideBadge('🟡 모션 감지 ON · AI 자세 인식 준비 중...', 'warn');
    } else {
      setGuideBadge('🟡 프레임 차분 모드 — 관절 정밀 자세 코칭은 꺼져요', 'warn');
    }
  }

  function openCameraScreen(modeId) {
    stopCamera();
    Sound.ensure();
    state.modeId = modeId;
    state.screen = 'camera';
    state.finished = false; state.paused = false; state.countdown = null;
    const info = MODES[modeId];
    hideAllScreens();
    $('screen-camera').classList.remove('hidden');
    // playwrap은 카메라 파이프라인(비디오 프레임)을 위해 보이지 않게 뒤에 유지
    $('playwrap').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('countdown').classList.add('hidden');
    $('stage-banner').classList.add('hidden');
    $('touchpad').classList.add('hidden');
    $('playwrap').classList.remove('has-touchpad');
    $('guide-emoji').textContent = info.emoji;
    $('guide-kicker').textContent = info.kicker;
    $('guide-title').textContent = info.name;
    $('guide-desc').textContent = info.desc;
    $('guide-list').innerHTML = info.how.map((x) => '<li>' + x + '</li>').join('');
    $('guide-cam-tip').textContent = info.camTip;
    $('cam-frame-text').innerHTML = info.camFrame + '<br><small>' + info.camFrameSub + '</small>';
    $('cam-error').classList.add('hidden');
    $('cam-error').textContent = '';
    $('btn-cam-on').classList.remove('hidden');
    $('btn-cam-start').classList.add('hidden');
    setGuideBadge('카메라 대기 중', '');
    updateGuideStatus();
  }

  function camFail(msg) {
    state.useCamera = false;
    const errEl = $('cam-error');
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    setGuideBadge('🔴 카메라를 쓸 수 없어요', 'err');
    $('btn-cam-start').classList.add('hidden');
    $('btn-cam-on').classList.remove('hidden');
  }

  async function startCamera() {
    setGuideBadge('카메라 권한을 요청하는 중...', '');
    $('cam-error').classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camFail('이 브라우저에서는 카메라를 사용할 수 없어요. 터치·키보드로 플레이해 주세요.');
      return false;
    }
    let stream = null, err = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
      });
    } catch (e1) {
      err = e1;
      if (e1 && (e1.name === 'OverconstrainedError' || e1.name === 'NotFoundError' || e1.name === 'TypeError')) {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true }); err = null; } catch (e2) { err = e2; }
      }
    }
    if (!stream) {
      const nm = err && err.name;
      let msg;
      if (nm === 'NotAllowedError' || nm === 'SecurityError') msg = '카메라 권한이 거부됐어요. 브라우저 주소창의 카메라 아이콘에서 “허용”으로 바꾸고 다시 시도하거나, 터치·키보드로 플레이해 주세요.';
      else if (nm === 'NotFoundError' || nm === 'OverconstrainedError') msg = '카메라를 찾을 수 없어요. 기기에 카메라가 있는지 확인하거나 터치·키보드로 플레이해 주세요.';
      else if (nm === 'NotReadableError') msg = '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도하거나 터치·키보드로 플레이해 주세요.';
      else msg = '카메라를 켜지 못했어요. 터치·키보드로도 똑같이 플레이할 수 있어요.';
      camFail(msg);
      return false;
    }
    state.stream = stream;
    const cam = $('cam'), guide = $('cam-guide');
    cam.srcObject = stream; guide.srcObject = stream;
    try { await cam.play(); } catch (e) { /* ignore */ }
    try { await guide.play(); } catch (e) { /* ignore */ }
    state.useCamera = true;
    if (state.engine) state.engine.stop();
    state.engine = new MotionEngine(cam);
    state.engine.onChange = function () { updateGuideStatus(); };
    state.engine.start();
    $('btn-cam-on').classList.add('hidden');
    $('btn-cam-start').classList.remove('hidden');
    $('cam-error').classList.add('hidden');
    updateGuideStatus();
    return true;
  }

  function stopCamera() {
    if (state.engine) { state.engine.stop(); state.engine = null; }
    if (state.stream) {
      try { state.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
      state.stream = null;
    }
    const cam = $('cam'), guide = $('cam-guide');
    if (cam) { try { cam.srcObject = null; } catch (e) { /* ignore */ } }
    if (guide) { try { guide.srcObject = null; } catch (e) { /* ignore */ } }
    state.useCamera = false;
  }

  /* ---------------------------------------------------------------- *
   * 8. 게임 생성 & 세그먼트 진행
   * ---------------------------------------------------------------- */
  function createGame(modeId) {
    const segs = buildSegments(modeId);
    const total = segs.reduce((s, x) => s + x.dur, 0);
    return {
      modeId: modeId, segs: segs, segIdx: 0, segT: 0, total: total, elapsed: 0,
      score: 0, combo: 0, maxCombo: 0, hearts: 3, maxHearts: 3, fever: 0,
      player: { lane: 1, x: LANE_X[1], crouch: 0, hop: 0, touchJumpT: 0, inJump: false, peakH: 0 },
      objects: [], bubbles: [], waves: [], orbs: [], particles: [], popups: [], boss: null,
      lunge: { active: false, delay: 0.6, nextSide: 'left', side: null, t: 0, done: false, msgT: 0 },
      spawnT: 0.9, spawnPunch: 0.7,
      lungeArmed: true, lungeArmT: 0,
      legUp: false, legCharge: 0, legPeak: 0, raiseVis: 0, fdHold: 0,
      stats: { perfect: 0, great: 0, miss: 0, reps: 0, dodges: 0, superJumps: 0, coins: 0, bubbles: 0 },
      coachStats: { counts: {}, depths: [], raises: [], lungeVals: [], ticks: 0 },
      finished: false, victory: false, endTimer: null,
      flash: 0, flashColor: '#3ef0d0', shake: 0,
      metrics: null, coachShown: { state: null, text: '' }, coachShownT: 0, coachTick: 0,
      analyzer: new Analyzer(), titleCard: null, sawPose: false, sawDiff: false, usedTouch: !state.useCamera
    };
  }

  const BOSS_R = 118;
  function makeBoss(maxHp) {
    return { hp: maxHp, maxHp: maxHp, x: 800, y: 372, hitFlash: 0, attackT: 3.4, enraged: false, dieT: 0 };
  }

  function onSegmentEnter(seg) {
    const g = game;
    g.segT = 0;
    g.objects = []; g.bubbles = []; g.waves = []; g.orbs = []; g.boss = null;
    g.lunge = { active: false, delay: 0.7, nextSide: 'left', side: null, t: 0, done: false, msgT: 0 };
    g.spawnT = 0.95; g.spawnPunch = 0.55;
    g.legUp = false; g.legCharge = 0; g.legPeak = 0; g.raiseVis = 0; g.fdHold = 0;
    g.lungeArmed = true; g.lungeArmT = 0;
    g.player.crouch = 0; g.player.hop = 0; g.player.touchJumpT = 0; g.player.inJump = false; g.player.peakH = 0;
    touchInput.squatHeld = false; touchInput.raiseHeld = false;
    if (seg.type === 'squat' || seg.type === 'lunge' || seg.type === 'punch') g.analyzer.setMode(seg.type);
    if (seg.type === 'legraise') { g.analyzer.setMode('legraise'); g.boss = makeBoss(g.modeId === 'relay' ? 70 : 130); }
    if (seg.type === 'prep') g.analyzer.beginCalibration('legraise');
    g.coachShown = { state: null, text: '' }; g.coachShownT = 0;
    renderTouchpad(seg.type);
    updateBannerDom(g, seg);
  }

  function nextSegment() {
    const g = game;
    const prev = g.segs[g.segIdx];
    if (prev.type === 'prep') g.analyzer.finalizeCalibration();
    g.segIdx += 1;
    g.segT = 0;
    if (g.segIdx >= g.segs.length) { finishRound('time'); return; }
    const seg = g.segs[g.segIdx];
    onSegmentEnter(seg);
    if (seg.type !== 'rest' && seg.type !== 'prep') {
      const stageIdx = g.segs.slice(0, g.segIdx + 1).filter((s) => s.type !== 'rest' && s.type !== 'prep').length;
      g.titleCard = { t: 1.25, dur: 1.25, kicker: 'STAGE ' + stageIdx + ' / 4', title: seg.label, sub: '' };
      Sound.stage();
    }
  }

  function curSeg(g) {
    return g.segs[Math.min(g.segIdx, g.segs.length - 1)];
  }

  function totalRemaining(g) {
    if (g.segIdx >= g.segs.length) return 0;
    const seg = g.segs[g.segIdx];
    let rem = Math.max(0, seg.dur - g.segT);
    for (let i = g.segIdx + 1; i < g.segs.length; i++) rem += g.segs[i].dur;
    return rem;
  }

  /* ---------------------------------------------------------------- *
   * 9. 점수 · 피해 · 피버 · FX
   * ---------------------------------------------------------------- */
  function addScore(base, x, y, label, color) {
    const g = game; if (!g) return 0;
    const mult = g.fever > 0 ? 2 : 1;
    const pts = Math.round(base * mult);
    g.score += pts;
    g.popups.push({
      x: x, y: y,
      text: (label ? label + ' ' : '') + '+' + pts + (mult > 1 ? ' ×2' : ''),
      life: 1.05, max: 1.05, color: color || '#eaf7ff', size: base >= 120 ? 46 : 38
    });
    return pts;
  }

  function popup(text, x, y, color, size) {
    const g = game; if (!g) return;
    g.popups.push({ x: x, y: y, text: text, life: 1.15, max: 1.15, color: color || '#eaf7ff', size: size || 44 });
  }

  function burst(x, y, color, n) {
    const g = game; if (!g) return;
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), sp = rand(120, 520);
      g.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, life: rand(0.35, 0.8), max: 0.8, color: color, size: rand(4, 11) });
    }
  }

  function flash(color, a) {
    const g = game; if (!g) return;
    g.flashColor = color || '#3ef0d0';
    g.flash = Math.max(g.flash, a == null ? 0.2 : a);
  }

  function maybeFever(g) {
    if (g.combo >= 8 && g.fever <= 0) {
      g.fever = 6;
      Sound.fever();
      popup('🔥 FEVER ×2!', VW / 2, 300, '#ffc14d', 62);
      flash('#ffc14d', 0.18);
      burst(VW / 2, 300, '#ffc14d', 26);
    }
  }

  function hurtPlayer(n, x, y, msg) {
    const g = game; if (!g) return;
    g.hearts = Math.max(0, g.hearts - n);
    g.combo = 0; g.fever = 0;
    g.stats.miss += 1;
    popup(msg || '아야!', x, y, '#ff8f9d', 46);
    burst(x, y, '#ff6b7d', 20);
    flash('#ff6b7d', 0.3);
    g.shake = 16;
    Sound.hurt();
    if (g.hearts <= 0 && g.endTimer == null) { g.victory = false; g.endTimer = 0.9; }
  }

  /* ---------------------------------------------------------------- *
   * 10. 입력 → 지표 변환
   * ---------------------------------------------------------------- */
  function getMetrics(dt) {
    const g = game;
    const m = {
      pose: false, diff: null, motion: null,
      depth: 0, jumpH: 0, hipDrop: 0, torsoLean: 0, shoulderTilt: 0, kneeTilt: 0,
      lungeSide: null, lungeScore: 0, lungeActive: false,
      legRaise: 0, dRaise: 0, kneeBent: false,
      hands: [], bodyX: null, coach: { state: null, text: '' }
    };
    const eng = state.engine;
    if (state.useCamera && eng && eng.source === 'mediapipe' && eng.geom) {
      const am = g.analyzer.update(eng.geom, dt);
      Object.assign(m, am);
      m.pose = true;
      g.sawPose = true;
    } else if (state.useCamera && eng && eng.source === 'framediff') {
      const d = eng.diff;
      m.diff = d;
      m.motion = { energy: d.energy, cx: d.cxN, cy: d.cyN, bottomDensity: d.bottomDensity, topDensity: d.topDensity };
      if (d.energy > 0.004) m.bodyX = d.cxN;
      g.sawDiff = true;
    }
    return m;
  }

  function laneFromX(nx, cur) {
    if (cur === 0) { if (nx > 0.46) return nx > 0.6 ? 2 : 1; return 0; }
    if (cur === 2) { if (nx < 0.54) return nx < 0.4 ? 0 : 1; return 2; }
    if (nx < 0.38) return 0;
    if (nx > 0.62) return 2;
    return 1;
  }

  function doJump() {
    const g = game; if (!g) return;
    const seg = g.segs[g.segIdx];
    if (seg.type !== 'squat') return;
    g.player.touchJumpT = 0.55;
    g.player.inJump = true;
    g.player.peakH = Math.max(g.player.peakH, 0.55);
    Sound.jump();
  }

  function laneMove(d) {
    const g = game; if (!g) return;
    const seg = g.segs[g.segIdx];
    if (seg.type === 'squat') {
      g.player.lane = clamp(g.player.lane + d, 0, 2);
      Sound.tick();
    } else if (seg.type === 'lunge') {
      tryLunge(d < 0 ? 'left' : 'right');
    }
  }

  function tryLunge(side) {
    const g = game; if (!g) return;
    const seg = g.segs[g.segIdx];
    if (seg.type !== 'lunge') return;
    const L = g.lunge;
    if (!L.active || L.done) return;
    if (g.lungeArmed) {
      if (side === L.side) { lungeSuccess(L, 0.6); g.lungeArmed = false; g.lungeArmT = 0.5; }
      else if (L.msgT <= 0) { L.msgT = 1.3; Sound.missSoft(); popup(L.side === 'left' ? '반대쪽! 왼쪽 런지!' : '반대쪽! 오른쪽 런지!', VW / 2, 470, '#ff8f9d', 48); }
    }
  }

  function keyboardPunch(side) {
    const g = game; if (!g) return;
    const seg = g.segs[g.segIdx];
    if (seg.type !== 'lunge' && seg.type !== 'punch') return;
    const live = g.bubbles.filter((b) => !b.dead && b.age > 0.05);
    if (!live.length) return;
    const mid = VW / 2;
    const cand = live.filter((b) => (side === 'L' ? b.x < mid + 40 : b.x > mid - 40));
    // 키보드·버튼 펀치는 폭탄을 자동으로 건드리지 않음(폭탄은 화면을 직접 칠 때만)
    const pool = (cand.length ? cand : live).filter((b) => b.kind !== 'bomb');
    if (!pool.length) return;
    pool.sort((a, b) => b.age - a.age);
    popBubble(pool[0], side);
  }

  function handleStageTap(vx, vy) {
    const g = game; if (!g || state.paused || state.finished || state.countdown) return;
    const seg = g.segs[g.segIdx];
    if (seg.type !== 'lunge' && seg.type !== 'punch') return;
    for (const b of g.bubbles) {
      if (!b.dead && Math.hypot(b.x - vx, b.y - vy) < b.r + 26) { popBubble(b, 'tap'); break; }
    }
  }

  /* ---------------------------------------------------------------- *
   * 11. 스쿼트 & 점프 스테이션
   * ---------------------------------------------------------------- */
  function spawnSquatObject(g) {
    const busy = g.objects.filter((o) => !o.judged && o.y > 40 && o.y < PLAYER_Y - 130);
    const dangerBusy = busy.filter((o) => o.kind !== 'coin');
    let lane = (Math.random() * 3) | 0;
    let kind;
    if (dangerBusy.length >= 1) kind = 'coin';
    else {
      const r = Math.random();
      const blockChance = g.segT > 12 ? 0.22 : 0.15;
      if (r < 0.34) kind = 'low';
      else if (r < 0.68) kind = 'high';
      else if (r < 0.68 + blockChance) kind = 'block';
      else kind = 'coin';
    }
    if (kind === 'coin' && busy.some((o) => o.kind === 'coin' && o.lane === lane && Math.abs(o.y + 90) < 240)) lane = (lane + 1) % 3;
    g.objects.push({ kind: kind, lane: lane, x: LANE_X[lane], y: -90, vy: 500 + g.segT * 4.6, r: 60, judged: false, dead: false, phase: rand(0, TAU) });
  }

  function judgeSquatObject(o, g, depthEff, jumpHEff, p) {
    const sameLane = o.lane === p.lane;
    if (o.kind === 'coin') {
      if (sameLane) {
        g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
        addScore(40, o.x, o.y, '🪙 코인', '#ffc14d'); burst(o.x, o.y, '#ffc14d', 10); Sound.coin();
        g.stats.coins += 1; o.dead = true;
      }
      return;
    }
    if (o.kind === 'block') {
      if (sameLane) { hurtPlayer(1, o.x, o.y, '벽에 부딪혔어요!'); o.dead = true; }
      else {
        g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
        addScore(20, o.x, o.y, '회피 성공!', '#9a8cff'); g.stats.dodges += 1; Sound.tick();
      }
      return;
    }
    if (o.kind === 'low') {
      if (jumpHEff > 0.1) {
        const superJ = p.inJump && p.peakH > 0.55;
        g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
        addScore(superJ ? 150 : 100, VW / 2, o.y - 70, superJ ? '🦘 슈퍼 점프!' : '점프 성공!', superJ ? '#ffc14d' : '#3ef0d0');
        burst(VW / 2, o.y, '#3ef0d0', superJ ? 24 : 16);
        if (superJ) g.stats.superJumps += 1;
        g.stats.dodges += 1;
        Sound.jump();
        if (superJ) flash('#ffc14d', 0.14); else flash('#3ef0d0', 0.1);
      } else hurtPlayer(1, VW / 2, o.y - 40, '점프가 필요해요!');
      return;
    }
    if (o.kind === 'high') {
      if (depthEff >= 0.42) {
        g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
        const perfect = depthEff >= 0.8;
        if (perfect) g.stats.perfect += 1; else g.stats.great += 1;
        addScore(perfect ? 150 : 90, VW / 2, o.y + 100, perfect ? '💎 PERFECT!' : '👍 GREAT!', perfect ? '#3ef0d0' : '#ffc14d');
        burst(VW / 2, o.y + 100, perfect ? '#3ef0d0' : '#ffc14d', perfect ? 22 : 14);
        Sound.squatGood(perfect);
        if (perfect) flash('#3ef0d0', 0.16);
      } else hurtPlayer(1, VW / 2, o.y + 60, depthEff > 0.2 ? '조금만 더 깊게!' : '스쿼트가 필요해요!');
      return;
    }
  }

  function updateSquatStation(dt, m) {
    const g = game, p = g.player;
    // 좌우 이동: 자세 인식(몸 중심) → 프레임 차분(모션 중심) → 터치/키보드
    if (m.pose && m.bodyX != null) {
      p.lane = laneFromX(m.bodyX, p.lane);
    } else if (m.motion && m.motion.energy > 0.004 && m.motion.cx != null) {
      p.lane = laneFromX(m.motion.cx, p.lane);
    }
    p.x = lerp(p.x, LANE_X[p.lane], Math.min(1, dt * 12));
    if (p.touchJumpT > 0) p.touchJumpT = Math.max(0, p.touchJumpT - dt);

    const depthEff = Math.max(m.pose ? m.depth : 0, touchInput.squatHeld ? 1.0 : 0);
    const jumpHEff = Math.max(m.pose ? m.jumpH : 0, p.touchJumpT > 0 ? 0.55 : 0);
    if (jumpHEff > 0.1) {
      if (!p.inJump) { p.inJump = true; p.peakH = 0; }
      p.peakH = Math.max(p.peakH, jumpHEff);
    } else if (p.inJump && jumpHEff < 0.05 && p.touchJumpT <= 0) {
      p.inJump = false; p.peakH = 0;
    }
    p.crouch = lerp(p.crouch, clamp(depthEff, 0, 1.2), Math.min(1, dt * 14));
    p.hop = lerp(p.hop, clamp(jumpHEff, 0, 1.2), Math.min(1, dt * 18));

    g.spawnT -= dt;
    if (g.spawnT <= 0) {
      g.spawnT = Math.max(0.68, 1.25 - g.segT * 0.006) * rand(0.86, 1.14);
      spawnSquatObject(g);
    }
    for (const o of g.objects) {
      o.y += o.vy * dt;
      if (!o.judged) {
        const th = o.kind === 'high' ? PLAYER_Y - 285 : (o.kind === 'block' ? PLAYER_Y - 100 : (o.kind === 'coin' ? PLAYER_Y - 30 : PLAYER_Y - 46));
        if (o.y >= th) { o.judged = true; judgeSquatObject(o, g, depthEff, jumpHEff, p); }
      }
    }
    g.objects = g.objects.filter((o) => !o.dead && o.y < VH + 180);
  }

  function squatCue(g) {
    let best = null;
    for (const o of g.objects) {
      if (o.judged || o.kind === 'coin') continue;
      if (!best || o.y > best.y) best = o;
    }
    if (!best) {
      const coin = g.objects.filter((o) => !o.judged && o.kind === 'coin').sort((a, b) => b.y - a.y)[0];
      if (coin && coin.y > 200) return { text: '🪙 코인을 모아요!', cls: '' };
      return { text: '', cls: '' };
    }
    const hot = best.y > PLAYER_Y - 380;
    if (best.kind === 'low') return { text: hot ? '⬆️ 지금 점프!!' : '⬆️ 점프 준비!', cls: hot ? 'cue-hot' : '' };
    if (best.kind === 'high') return { text: hot ? '⬇️ 지금 스쿼트!!' : '⬇️ 스쿼트 준비!', cls: hot ? 'cue-hot' : '' };
    if (best.kind === 'block') return { text: '↔️ 옆으로 비켜요!', cls: hot ? 'cue-hot' : '' };
    return { text: '', cls: '' };
  }

  /* ---------------------------------------------------------------- *
   * 12. 버블 펀치 (런지 & 펀치 / 버블 펀치)
   * ---------------------------------------------------------------- */
  function spawnBubble(g, opts) {
    const zoneNames = ['left', 'right', 'top'];
    let zone = pick(zoneNames);
    let z = BUBBLE_ZONES[zone];
    let x = rand(z[0], z[1]) * VW, y = rand(z[2], z[3]) * VH;
    for (let i = 0; i < 4; i++) {
      if (!g.bubbles.some((o) => Math.hypot(o.x - x, o.y - y) < 180)) break;
      zone = pick(zoneNames); z = BUBBLE_ZONES[zone];
      x = rand(z[0], z[1]) * VW; y = rand(z[2], z[3]) * VH;
    }
    let kind = 'bubble';
    if (g.segT > 6 && Math.random() < opts.bombChance) kind = 'bomb';
    else if (Math.random() < 0.14) kind = 'gold';
    g.bubbles.push({
      kind: kind, zone: zone, x: x, y: y, r: kind === 'gold' ? 88 : 82,
      age: 0, life: opts.life * rand(0.9, 1.15), dead: false, phase: rand(0, TAU),
      bg: pick(['#3ef0d0', '#ff6b7d', '#ffc14d', '#9a8cff'])
    });
  }

  function popBubble(b, by) {
    const g = game; if (!g || b.dead) return;
    b.dead = true;
    if (b.kind === 'bomb') {
      hurtPlayer(1, b.x, b.y, '💣 폭탄!');
      return;
    }
    g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
    const base = b.kind === 'gold' ? 150 : 80;
    addScore(base, b.x, b.y - 20, b.kind === 'gold' ? '⭐ 골드 버블!' : '🥊 펀치!', b.kind === 'gold' ? '#ffc14d' : '#3ef0d0');
    burst(b.x, b.y, b.kind === 'gold' ? '#ffc14d' : b.bg, b.kind === 'gold' ? 22 : 16);
    Sound.pop();
    if (g.combo > 0 && g.combo % 5 === 0) Sound.combo(g.combo);
    g.stats.bubbles += 1;
  }

  function updateBubbles(dt, m, opts) {
    const g = game;
    g.spawnPunch -= dt;
    if (g.spawnPunch <= 0) {
      g.spawnPunch = opts.interval * rand(0.82, 1.18);
      spawnBubble(g, opts);
    }
    const eng = state.engine;
    const smap = (eng && eng.smap) ? eng.smap : { ox: 0, oy: 0, dw: VW, dh: VH };
    for (const b of g.bubbles) {
      b.age += dt;
      if (b.dead) continue;
      if (b.age >= b.life) { b.dead = true; continue; }
      if (b.age < 0.1) continue;
      // 자세 인식: 빠른 손(주먹)이 버블 안에 들어오면 터짐
      if (m.pose && m.hands && m.hands.length) {
        for (const h of m.hands) {
          if (h.speed < 0.5) continue;
          const hx = smap.ox + h.x * smap.dw, hy = smap.oy + h.y * smap.dh;
          const dx = hx - b.x, dy = hy - b.y;
          if (dx * dx + dy * dy < (b.r + 46) * (b.r + 46)) { popBubble(b, h.side); break; }
        }
      }
      // 프레임 차분 폴백: 버블 위치 주변에 움직임이 있으면 터짐
      if (!b.dead && m.diff && b.age > 0.14) {
        if (m.diff.motionAt(b.x / VW, b.y / VH, (b.r / VW) * 1.05) > 0.014) popBubble(b, 'motion');
      }
    }
    g.bubbles = g.bubbles.filter((b) => !b.dead);
  }

  function lungeSuccess(L, quality) {
    const g = game;
    L.done = true; L.t = 0.55;
    g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
    const base = quality >= 0.7 ? 160 : 120;
    addScore(base, VW / 2, 520, L.side === 'left' ? '⬅️ 왼쪽 런지 성공!' : '➡️ 오른쪽 런지 성공!', '#ffc14d');
    burst(VW / 2, 560, '#ffc14d', 16);
    Sound.lunge();
    g.stats.reps += 1;
    flash('#ffc14d', 0.1);
  }

  function updateLungeStation(dt, m) {
    const g = game;
    updateBubbles(dt, m, { interval: 1.3, life: 2.35, bombChance: 0.18 });
    // 런지 큐 상태 머신
    const L = g.lunge;
    if (!m.pose) {
      if (g.lungeArmT > 0) { g.lungeArmT -= dt; if (g.lungeArmT <= 0) g.lungeArmed = true; }
    } else {
      if (m.lungeScore < 0.16) g.lungeArmed = true;
    }
    if (!L.active) {
      L.delay -= dt;
      if (L.delay <= 0) {
        L.active = true; L.done = false;
        L.side = L.nextSide; L.nextSide = (L.side === 'left') ? 'right' : 'left';
        L.t = L.win = 3.8; L.msgT = 0;
        Sound.cue();
      }
    } else if (!L.done) {
      L.t -= dt; L.msgT -= dt;
      if (m.pose && g.lungeArmed && m.lungeSide && m.lungeScore > 0.3) {
        g.lungeArmed = false;
        if (m.lungeSide === L.side) lungeSuccess(L, m.lungeScore);
        else if (L.msgT <= 0) {
          L.msgT = 1.3; Sound.missSoft();
          popup(L.side === 'left' ? '반대쪽! 왼쪽 런지!' : '반대쪽! 오른쪽 런지!', VW / 2, 470, '#ff8f9d', 48);
        }
      }
      if (L.t <= 0 && !L.done) {
        L.done = true; L.t = 0.5;
        g.combo = 0; g.fever = 0;
        g.stats.miss += 1;
        popup('런지 놓침!', VW / 2, 480, '#ff8f9d', 44);
        Sound.miss();
      }
    } else {
      L.t -= dt;
      if (L.t <= 0) { L.active = false; L.delay = 0.3; }
    }
  }

  function lungeCue(g) {
    const L = g.lunge;
    if (L.active && !L.done) {
      return { text: L.side === 'left' ? '⬅️ 왼쪽 런지!' : '➡️ 오른쪽 런지!', cls: L.t < 1.3 ? 'cue-hot cue-lunge' : 'cue-lunge' };
    }
    return { text: '🥊 버블을 양손으로 펀치!', cls: '' };
  }

  function updatePunchStation(dt, m) {
    updateBubbles(dt, m, { interval: 0.82, life: 1.95, bombChance: 0.17 });
  }

  /* ---------------------------------------------------------------- *
   * 13. 레그레이즈 코어 배틀
   * ---------------------------------------------------------------- */
  function fireWave(g, dmg, kind) {
    const p = g.player;
    g.waves.push({ x: 800, y: 792, vy: kind === 'beam' ? 1500 : 1120, dmg: dmg, kind: kind, dead: false });
    Sound.wave(kind === 'beam' ? 1.3 : 1);
  }

  function damageBoss(g, dmg) {
    const B = g.boss; if (!B) return;
    B.hp = Math.max(0, B.hp - dmg);
    B.hitFlash = 0.3;
    if (B.hp <= 0 && g.endTimer == null) {
      g.victory = true;
      g.endTimer = 1.35;
      if (B.maxHp > 0) {
        popup('💥 보스 격파!!', 800, 300, '#ffc14d', 70);
        burst(800, 200, '#9a8cff', 44);
        burst(800, 200, '#ffc14d', 30);
        flash('#ffc14d', 0.32);
        g.shake = 22;
        Sound.fanfare();
      }
    }
  }

  function spawnOrb(g) {
    const B = g.boss; if (!B) return;
    const tx = 800 + rand(-260, 260);
    g.orbs.push({ x: B.x + rand(-90, 90), y: B.y + BOSS_R + 12, tx: tx, vy: 215 + g.segT * 1.2, dead: false, phase: rand(0, TAU) });
    Sound.missSoft();
  }

  function updateLegraiseStation(dt, m) {
    const g = game;
    // ---- 다리 높이 입력
    let raise = 0;
    if (m.pose) raise = m.legRaise;
    else if (m.diff) {
      const e = m.diff.bottomDensity;
      if (e > 0.008) g.fdHold = Math.min(1, g.fdHold + dt * 2.4);
      else g.fdHold = Math.max(0, g.fdHold - dt * 2.6);
      raise = g.fdHold;
    }
    if (touchInput.raiseHeld) raise = 1;
    g.raiseVis += (raise - g.raiseVis) * Math.min(1, dt * 14);
    const rv = g.raiseVis;
    // ---- 상승/하강 상태 머신
    if (!g.legUp) {
      if (rv >= 0.5) { g.legUp = true; g.legCharge = 0; g.legPeak = rv; }
    } else {
      g.legPeak = Math.max(g.legPeak, rv);
      g.legCharge += dt / 0.9;
      if (g.legCharge >= 1) {
        g.legCharge = 0;
        fireWave(g, 8, 'beam');
        addScore(30, 800, 660, '⚡ 차지 빔!', '#ffc14d');
      }
      if (rv < 0.2) {
        g.legUp = false;
        const perfect = g.legPeak >= 0.8;
        g.stats.reps += 1;
        g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
        if (perfect) g.stats.perfect += 1;
        addScore(perfect ? 180 : 120, 800, 640, perfect ? '💎 PERFECT 레그레이즈!' : '레그레이즈 성공!', perfect ? '#3ef0d0' : '#ffc14d');
        fireWave(g, perfect ? 20 : 13, 'wave');
        if (perfect) flash('#3ef0d0', 0.15);
        burst(800, 800, '#3ef0d0', 14);
      }
    }
    // ---- 보스
    const B = g.boss;
    if (B) {
      B.hitFlash = Math.max(0, B.hitFlash - dt);
      B.enraged = B.hp > 0 && B.hp < B.maxHp * 0.4;
      if (B.hp > 0 && g.endTimer == null) {
        B.attackT -= dt;
        if (B.attackT <= 0) {
          B.attackT = B.enraged ? 2.0 : (B.hp < B.maxHp * 0.6 ? 2.6 : 3.3);
          spawnOrb(g);
        }
      }
    }
    // ---- 에너지파 & 보스 구체
    for (const w of g.waves) {
      w.y -= w.vy * dt;
      if (B && !w.dead && w.y < B.y + BOSS_R - 12) {
        w.dead = true;
        damageBoss(g, w.dmg);
        popup('-' + w.dmg, B.x + rand(-70, 70), B.y - 40, '#ff9aa6', 44);
      }
    }
    for (const o of g.orbs) {
      o.y += o.vy * dt;
      o.x += (o.tx - o.x) * Math.min(1, dt * 0.9);
      for (const w of g.waves) {
        if (!w.dead && !o.dead && Math.hypot(w.x - o.x, w.y - o.y) < 78) {
          o.dead = true; w.dead = true;
          addScore(25, o.x, o.y, '⚡ 요격!', '#9a8cff');
          burst(o.x, o.y, '#9a8cff', 12);
          Sound.pop();
          break;
        }
      }
      if (!o.dead && o.y > 805) {
        o.dead = true;
        hurtPlayer(1, o.x, 805, '보스 공격에 맞았어요!');
      }
    }
    g.waves = g.waves.filter((w) => !w.dead && w.y > -80);
    g.orbs = g.orbs.filter((o) => !o.dead);
  }

  function legraiseCue(g) {
    const orb = g.orbs.reduce((m2, o) => (o.y > (m2 ? m2.y : -1) ? o : m2), null);
    if (orb && orb.y > 540) return { text: '⚠️ 에너지파로 막아요!', cls: 'cue-hot' };
    if (g.legUp) {
      if (g.legCharge > 0.65) return { text: '🔥 차지 빔 발사 임박!', cls: 'cue-good' };
      return { text: '💪 다리 유지! 호흡하며 버텨요', cls: 'cue-good' };
    }
    return { text: '⬆️ 다리 올려 차지 → 내리면 에너지파!', cls: '' };
  }

  /* ---------------------------------------------------------------- *
   * 14. 휴식 · 준비 세그먼트
   * ---------------------------------------------------------------- */
  function updateRestSegment(dt, seg, m) {
    const g = game;
    g.player.crouch = lerp(g.player.crouch, 0, Math.min(1, dt * 8));
    g.player.hop = lerp(g.player.hop, 0, Math.min(1, dt * 8));
  }

  /* ---------------------------------------------------------------- *
   * 15. 메인 업데이트
   * ---------------------------------------------------------------- */
  function updateFx(dt) {
    const g = game; if (!g) return;
    for (const p of g.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 900 * dt; p.vx *= 0.99; p.life -= dt;
    }
    g.particles = g.particles.filter((p) => p.life > 0).slice(-280);
    for (const p of g.popups) { p.y -= 55 * dt; p.life -= dt; }
    g.popups = g.popups.filter((p) => p.life > 0).slice(-40);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 50);
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.5);
    if (g.fever > 0) { g.fever -= dt; if (g.fever <= 0) { g.fever = 0; } }
  }

  function updatePlay(dt) {
    if (state.countdown) { updateCountdown(dt); return; }
    if (state.paused || state.finished) return;
    const g = game; if (!g) return;
    g.elapsed += dt;
    g.segT += dt;
    const seg = g.segs[g.segIdx];
    const m = getMetrics(dt);
    g.metrics = m;

    // 코칭 배지 유지(깜빡임 방지)
    const c = m.coach || { state: null, text: '' };
    if (c.text) { g.coachShown = c; g.coachShownT = 0.5; }
    else if (g.coachShownT > 0) {
      g.coachShownT -= dt;
      if (g.coachShownT <= 0) g.coachShown = { state: null, text: '' };
    }
    // 자세 통계 샘플링 (0.25초)
    g.coachTick -= dt;
    if (m.pose && g.coachTick <= 0) {
      g.coachTick = 0.25;
      const cs = g.coachStats;
      cs.ticks += 1;
      if (c.text) cs.counts[c.text] = (cs.counts[c.text] || 0) + 1;
      if (m.depth > 0.2) cs.depths.push(m.depth);
      if (m.lungeScore > 0.25) cs.lungeVals.push(m.lungeScore);
      if (m.legRaise > 0.2) cs.raises.push(m.legRaise);
    }
    if (g.coachNoteUntil > 0) g.coachNoteUntil = Math.max(0, g.coachNoteUntil - dt);
    if (g.titleCard) { g.titleCard.t -= dt; if (g.titleCard.t <= 0) g.titleCard = null; }

    if (seg.type === 'rest' || seg.type === 'prep') updateRestSegment(dt, seg, m);
    else if (seg.type === 'squat') updateSquatStation(dt, m);
    else if (seg.type === 'lunge') updateLungeStation(dt, m);
    else if (seg.type === 'punch') updatePunchStation(dt, m);
    else if (seg.type === 'legraise') updateLegraiseStation(dt, m);

    updateFx(dt);

    if (g.endTimer != null) {
      g.endTimer -= dt;
      if (g.endTimer <= 0) { finishRound(g.victory ? 'victory' : 'down'); return; }
    }
    if (!state.finished && !state.countdown && g.segT >= seg.dur) nextSegment();
  }

  /* ---------- 카운트다운 (3초 캘리브레이션 포함) ---------- */
  function updateCountdown(dt) {
    const cd = state.countdown; if (!cd) return;
    const g = game;
    cd.t -= dt;
    const eng = state.engine;
    if (g && state.useCamera && eng && eng.source === 'mediapipe' && eng.geom) {
      g.analyzer.update(eng.geom, dt);
      if (g.analyzer.calibrating && g.analyzer.sampleCount >= 12) g.analyzer.finalizeCalibration();
    }
    const numEl = $('count-num');
    if (cd.t > 0.4) {
      const n = Math.max(1, Math.ceil(cd.t - 0.4));
      if (cd.lastNum !== n) {
        cd.lastNum = n;
        setText(numEl, String(n));
        numEl.className = '';
        Sound.countdown();
      }
    } else {
      if (!cd.goShown) {
        cd.goShown = true;
        setText(numEl, '시작!');
        numEl.className = 'go';
        Sound.go();
        if (g && g.analyzer.calibrating) g.analyzer.finalizeCalibration();
        flash('#3ef0d0', 0.16);
      }
      if (cd.t <= 0) {
        state.countdown = null;
        $('countdown').classList.add('hidden');
        lastFrame = performance.now();
        if (g) {
          g.segT = 0; g.elapsed = 0;
          g.coachNoteUntil = (state.useCamera && state.engine && state.engine.source === 'mediapipe') ? 0 : 4.2;
        }
      }
    }
  }

  function startCountdown(modeId) {
    hideAllScreens();
    Sound.ensure();
    state.screen = 'play';
    state.paused = false;
    state.finished = false;
    state.modeId = modeId;
    $('playwrap').classList.remove('hidden');
    $('hud').classList.remove('hidden');
    game = createGame(modeId);
    const seg = game.segs[0];
    onSegmentEnter(seg);
    game.analyzer.beginCalibration(seg.type === 'punch' ? 'punch' : seg.type);
    game.finished = false;
    // 배너/터치패드 정리
    $('touchpad').classList.add('hidden');
    $('playwrap').classList.remove('has-touchpad');
    $('stage-banner').classList.add('hidden');
    state.countdown = { t: 3.4, modeId: modeId, lastNum: null, goShown: false };
    setText($('count-tip'), MODES[modeId].countTip);
    setText($('count-num'), '3');
    $('count-num').className = '';
    $('countdown').classList.remove('hidden');
    // 터치 모드면 카운트다운부터 패드 보여주기
    if (!state.useCamera) renderTouchpad(seg.type);
    resizeCanvas();
    updatePlaywrapLayout(seg.type);
    updateHudDom();
  }

  /* ---------------------------------------------------------------- *
   * 16. 결과 계산 · 표시
   * ---------------------------------------------------------------- */
  function avgArr(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }

  function buildCoachSummary(g) {
    const gcs = g.coachStats;
    const cs = gcs.counts;
    const hadPose = gcs.ticks > 0;
    if (!hadPose) {
      const how = g.sawDiff ? '프레임 차분 모션 모드' : '터치·키보드 모드';
      return {
        muted: true, title: '🧍 오늘의 자세 요약',
        lines: [
          '이번 판은 <b>' + how + '</b>로 진행돼서 정밀 자세 판정은 기록되지 않았어요.',
          '카메라 관절 인식이 켜졌을 때 자세 코칭이 작동해요 — 관절 색상(초록·앰버·코랄)과 큰 한 줄 코칭 배지.'
        ],
        tip: '참고용 피드백이며 의료·전문 PT 진단이 아닙니다.'
      };
    }
    const lines = [];
    const dAvg = avgArr(gcs.depths), lAvg = avgArr(gcs.lungeVals), rAvg = avgArr(gcs.raises);
    if (dAvg != null) lines.push('평균 스쿼트 깊이 <b>' + Math.round(clamp(dAvg, 0, 1.25) * 100) + '%</b> — PERFECT 기준 80%' + (dAvg >= 0.8 ? ' · 아주 좋아요!' : ' · 조금 더 깊게 앉아봐요!'));
    if (lAvg != null) lines.push('평균 런지 깊이 <b>' + Math.round(clamp(lAvg, 0, 1.2) * 100) + '%</b> — 골반을 더 낮추면 점수가 올라가요!');
    if (rAvg != null) lines.push('평균 레그레이즈 높이 <b>' + Math.round(clamp(rAvg, 0, 1.2) * 100) + '%</b> — 복부 힘 유지 ' + (cs['복부 힘!'] || 0) + '회!');
    const goodCount = GOOD_COACH.reduce((s, k) => s + (cs[k] || 0), 0);
    if (goodCount > 0) lines.push('잘한 자세 <b>' + goodCount + '회</b> 기록! 👏');
    const tips = Object.entries(cs).filter(([k]) => GOOD_COACH.indexOf(k) < 0).sort((a, b) => b[1] - a[1]).slice(0, 2);
    if (tips.length) lines.push('코칭 포인트 TOP ' + tips.length + ': ' + tips.map(([k, v]) => '“' + k + '” <b>' + v + '회</b>').join(' · '));
    else lines.push('코칭 포인트: 오늘은 큰 교정 포인트 없이 깔끔했어요! 👏');
    return { muted: false, title: '🧍 오늘의 자세 요약', lines: lines, tip: '참고용 피드백이며 의료·전문 PT 진단이 아닙니다.' };
  }

  function computeResult(g, reason) {
    const victory = reason === 'victory';
    const natural = reason === 'time';
    let bonus = 0;
    if (victory) {
      bonus += 300;
      if (g.hearts > 0) bonus += g.hearts * 80;
    } else if (natural && g.hearts > 0) {
      bonus += g.hearts * 50;
    }
    const score = g.score + bonus;
    const th = RANKS[g.modeId] || [2400, 1600, 800];
    const rank = score >= th[0] ? 'S' : score >= th[1] ? 'A' : score >= th[2] ? 'B' : 'C';
    const s = g.stats;
    const tiles = [];
    tiles.push(['최대 콤보', g.maxCombo + '콤보']);
    if (g.modeId === 'squat') {
      tiles.push(['PERFECT 스쿼트', s.perfect + '회']);
      tiles.push(['GREAT 스쿼트', s.great + '회']);
      tiles.push(['슈퍼 점프', s.superJumps + '회']);
      tiles.push(['코인', s.coins + '개']);
    } else if (g.modeId === 'lunge') {
      tiles.push(['런지 성공', s.reps + '회']);
      tiles.push(['버블 펀치', s.bubbles + '개']);
    } else if (g.modeId === 'legraise') {
      tiles.push(['레그레이즈 성공', s.reps + '회']);
      tiles.push(['PERFECT 레그레이즈', s.perfect + '회']);
    } else if (g.modeId === 'relay') {
      tiles.push(['스쿼트 PERFECT', s.perfect + '회']);
      tiles.push(['런지 성공', s.reps + '회']);
      tiles.push(['버블 펀치', s.bubbles + '개']);
    }
    if (g.boss) tiles.push(['보스 체력', Math.max(0, Math.round((g.boss.hp / g.boss.maxHp) * 100)) + '%']);
    tiles.push(['남은 하트', g.hearts + ' / ' + g.maxHearts]);
    if (bonus > 0) tiles.push(['보너스', '+' + fmt(bonus) + '점']);
    return {
      victory: victory, natural: natural, score: score, rank: rank, tiles: tiles,
      coach: buildCoachSummary(g), hearts: g.hearts
    };
  }

  function renderResult(res, rec) {
    const g = game;
    const info = MODES[g.modeId];
    $('res-emoji').textContent = info.emoji;
    $('res-mode').textContent = info.name;
    let title = '라운드 종료!';
    if (res.victory) title = '보스 격파! 🎉';
    else if (res.natural) title = g.modeId === 'relay' ? '3분 릴레이 완주! 🎉' : '라운드 완료! 🎉';
    $('res-title').textContent = title;
    $('res-score').textContent = fmt(res.score);
    const rankEl = $('res-rank');
    rankEl.textContent = res.rank;
    rankEl.className = 'res-rank rank-' + res.rank;
    setClass($('res-record'), 'hidden', !(rec.isRecord && res.score > 0));
    $('res-best').textContent = '최고 기록 ' + fmt(rec.best) + '점';
    $('res-streak').textContent = '🔥 연속 ' + rec.streak + '일' + (Store.playedToday() ? ' · 오늘 완료!' : '');
    const grid = $('res-stats');
    grid.innerHTML = '';
    for (const kv of res.tiles) {
      const d = document.createElement('div'); d.className = 'res-stat';
      const sm = document.createElement('small'); sm.textContent = kv[0];
      const b = document.createElement('b'); b.textContent = kv[1];
      d.appendChild(sm); d.appendChild(b);
      grid.appendChild(d);
    }
    const cEl = $('res-coach');
    cEl.className = 'res-coach' + (res.coach.muted ? ' muted' : '');
    cEl.innerHTML = '<h4>' + res.coach.title + '</h4>' +
      res.coach.lines.map((l) => '<div class="rc-line">' + l + '</div>').join('') +
      '<div class="rc-tip">' + res.coach.tip + '</div>';
  }

  function finishRound(reason) {
    if (!game || state.finished) return;
    state.finished = true;
    const g = game;
    g.finished = true;
    const res = computeResult(g, reason);
    const secs = Math.max(1, Math.round(g.elapsed));
    const rec = Store.record(g.modeId, res.score, secs);
    renderResult(res, rec);
    $('screen-result').classList.remove('hidden');
    refreshHome();
    if (reason === 'down') Sound.lose();
    else if (reason === 'victory') { /* fanfare already played */ }
    else Sound.fanfare();
  }

  /* ---------------------------------------------------------------- *
   * 17. HUD · 배너 · 터치패드 DOM
   * ---------------------------------------------------------------- */
  function updateBannerDom(g, seg) {
    const b = $('stage-banner');
    if (!b) return;
    const setB = (kicker, title, sub, big) => {
      setText($('banner-kicker'), kicker || '');
      setText($('banner-title'), title || '');
      setText($('banner-sub'), sub || '');
      setText($('banner-big'), big || '');
      $('banner-big').style.display = big ? '' : 'none';
      b.classList.remove('hidden');
    };
    if (state.countdown || state.paused || state.finished) { b.classList.add('hidden'); return; }
    if (g.titleCard && g.titleCard.t > 0) {
      setB(g.titleCard.kicker, g.titleCard.title, g.titleCard.sub, '');
      return;
    }
    if (seg.type === 'rest') {
      const next = g.segs[g.segIdx + 1];
      setB('휴식 · BREAK', next ? '다음: ' + next.label : '휴식', '숨 고르고 어깨 풀어요!', String(Math.max(0, Math.ceil(seg.dur - g.segT))));
      return;
    }
    if (seg.type === 'prep') {
      let status = '👆 터치·키보드로도 플레이할 수 있어요';
      if (state.useCamera && state.engine) {
        if (state.engine.source === 'mediapipe') status = state.engine.poseVisible ? '🟢 몸 인식됨 — 기준 자세 저장 중!' : '🟢 몸이 화면 안에 들어오게 맞춰 주세요';
        else status = '🟡 모션 감지 중 (관절 정밀 인식은 준비 중/꺼짐)';
      }
      setB('레그레이즈 준비', '바닥에 눕고 폰을 옆/대각선 아래에 세워 주세요', status, String(Math.max(0, Math.ceil(seg.dur - g.segT))));
      return;
    }
    b.classList.add('hidden');
  }

  function updateHudDom() {
    const g = game; if (!g) return;
    const seg = curSeg(g);
    if (g.modeId === 'relay') {
      const nowIdx = g.segs.slice(0, g.segIdx + 1).filter((s) => s.type !== 'rest' && s.type !== 'prep').length;
      if (seg.type === 'rest') setText($('hud-mode'), '휴식 · BREAK');
      else if (seg.type === 'prep') setText($('hud-mode'), '레그레이즈 준비');
      else setText($('hud-mode'), 'STAGE ' + Math.max(1, nowIdx) + '/4 · ' + seg.label);
    } else {
      setText($('hud-mode'), MODES[g.modeId].emoji + ' ' + MODES[g.modeId].name);
    }
    setText($('hud-score'), fmt(g.score));
    const comboEl = $('hud-combo');
    setText(comboEl, '콤보 ' + g.combo + (g.fever > 0 ? ' 🔥×2' : ''));
    setClass(comboEl, 'hot', g.combo >= 5);

    const remain = totalRemaining(g);
    setText($('hud-time'), String(Math.max(0, Math.ceil(remain))));
    const tb = $('hud-timebar');
    if (tb) tb.style.width = (clamp(remain / g.total, 0, 1) * 100).toFixed(1) + '%';
    const timeWrap = $('hud-time') && $('hud-time').parentElement;
    if (timeWrap) timeWrap.classList.toggle('low', remain <= 10);

    const heartsEl = $('hud-hearts');
    let hh = '';
    for (let i = 0; i < g.maxHearts; i++) hh += (i < g.hearts ? '❤️' : '<span class="loss">🖤</span>');
    if (heartsEl.__h !== hh) { heartsEl.innerHTML = hh; heartsEl.__h = hh; }
    setClass($('hud-fever'), 'on', g.fever > 0);

    let cue = { text: '', cls: '' };
    if (!state.countdown && !state.paused && !state.finished) {
      if (seg.type === 'squat') cue = squatCue(g);
      else if (seg.type === 'lunge') cue = lungeCue(g);
      else if (seg.type === 'punch') cue = { text: '🥊 버블을 양손으로 펀치!', cls: '' };
      else if (seg.type === 'legraise') cue = legraiseCue(g);
    }
    const cueEl = $('hud-cue');
    setText(cueEl, cue.text);
    cueEl.className = 'hud-cue' + (cue.cls ? ' ' + cue.cls : '');

    // 코칭 배지
    const coachEl = $('coach');
    const m = g.metrics;
    let cText = '', cState = 'note';
    if (m && m.pose && g.coachShown && g.coachShown.text) {
      cText = g.coachShown.text; cState = g.coachShown.state || 'good';
    } else if (!state.countdown && !state.paused && !state.finished && g.coachNoteUntil > 0 && !(m && m.pose)) {
      cText = '카메라 관절 인식이 켜졌을 때 자세 코칭이 작동해요';
      cState = 'note';
    }
    if (cText) {
      if (coachEl.__c !== cText + '|' + cState) {
        coachEl.textContent = cText;
        coachEl.className = 'coach ' + cState;
        coachEl.__c = cText + '|' + cState;
      }
    } else {
      coachEl.className = 'coach hidden';
      coachEl.__c = '';
    }

    // 인식 방식 태그
    let st = '👆 터치/키보드 모드';
    const eng = state.engine;
    if (state.useCamera && eng) {
      if (eng.source === 'mediapipe') {
        st = eng.poseVisible ? '🟢 AI 자세 인식 (MediaPipe Pose) · 관절 추적 중' : '🟢 AI 자세 인식 ON · 화면 안에 전신을 맞춰 주세요';
      } else if (eng.poseState === 'loading') {
        st = '🟡 프레임 차분 모션 · AI 자세 인식 준비 중...';
      } else {
        st = '🟡 프레임 차분 모션 모드 · 정밀 자세 코칭 꺼짐';
      }
    }
    setText($('source-tag'), st);

    updateBannerDom(g, seg);
  }

  function updatePlaywrapLayout(type) {
    const pad = $('touchpad');
    const showPad = !state.useCamera && type !== 'rest' && type !== 'prep';
    pad.classList.toggle('hidden', !showPad);
    $('playwrap').classList.toggle('has-touchpad', showPad);
    const portrait = window.innerHeight > window.innerWidth;
    $('rotate-hint').classList.toggle('hidden', !(showPad && portrait));
  }

  function renderTouchpad(type) {
    const pad = $('touchpad');
    if (!pad) return;
    pad.innerHTML = '';
    const add = (label, sub, cls, onDown, onUp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tp-btn ' + (cls || '');
      btn.innerHTML = '<span>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
      const down = (e) => {
        e.preventDefault();
        btn.classList.add('down');
        try { btn.setPointerCapture && e.pointerId != null && btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (onDown) onDown();
      };
      const up = (e) => { if (e) e.preventDefault(); btn.classList.remove('down'); if (onUp) onUp(); };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
      pad.appendChild(btn);
    };
    if (type === 'squat') {
      add('⬅️ 왼쪽', '벽 피하기', '', () => laneMove(-1));
      add('⬇️ 스쿼트', '누르고 있기', 'tp-primary', () => { touchInput.squatHeld = true; }, () => { touchInput.squatHeld = false; });
      add('⬆️ 점프', '', 'tp-primary', () => doJump());
      add('➡️ 오른쪽', '벽 피하기', '', () => laneMove(1));
    } else if (type === 'lunge') {
      add('🦵 왼쪽 런지', '큐에 맞춰!', 'tp-primary', () => tryLunge('left'));
      add('🥊 왼손 펀치', '', '', () => keyboardPunch('L'));
      add('🥊 오른손 펀치', '', '', () => keyboardPunch('R'));
      add('🦵 오른쪽 런지', '큐에 맞춰!', 'tp-primary', () => tryLunge('right'));
    } else if (type === 'punch') {
      add('🥊 왼손 펀치', '왼쪽·위쪽 버블', 'tp-primary', () => keyboardPunch('L'));
      add('🥊 오른손 펀치', '오른쪽·위쪽 버블', 'tp-primary', () => keyboardPunch('R'));
    } else if (type === 'legraise') {
      add('💪 다리 들기', '누르고 있기 → 떼면 에너지파!', 'tp-primary tp-wide', () => { touchInput.raiseHeld = true; }, () => { touchInput.raiseHeld = false; });
    }
    updatePlaywrapLayout(type);
    resizeCanvas();
  }

  /* ---------------------------------------------------------------- *
   * 18. 캔버스 렌더링
   * ---------------------------------------------------------------- */
  function rr(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function glowText(ctx, text, x, y, size, color, align) {
    ctx.save();
    ctx.font = '900 ' + size + 'px ' + FONT;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, size * 0.16);
    ctx.strokeStyle = 'rgba(3,7,16,.9)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawChip(ctx, text, x, y, size, color) {
    ctx.save();
    ctx.font = '900 ' + size + 'px ' + FONT;
    const w = ctx.measureText(text).width + size * 0.9;
    const h = size * 1.55;
    rr(ctx, x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fillStyle = 'rgba(6,12,24,.82)';
    ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.09);
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + size * 0.04);
    ctx.restore();
  }

  function drawInputOverlay(ctx) {
    const eng = state.engine;
    if (!state.useCamera || !eng) return;
    if (eng.source === 'mediapipe' && eng.geom) drawSkeleton(ctx, eng);
    else if (eng.source === 'framediff' && eng.diff) drawHeatmap(ctx, eng.diff);
  }

  function drawHeatmap(ctx, diff) {
    const w = diff.w, h = diff.h, grid = diff.grid;
    const cw = VW / w, ch = VH / h;
    ctx.save();
    ctx.fillStyle = '#3ef0d0';
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = grid[y * w + x];
        if (v > 0.12) {
          const mx = w - 1 - x; // 거울 모드
          ctx.globalAlpha = Math.min(0.5, v * 0.55);
          ctx.fillRect(mx * cw + 1, y * ch + 1, cw - 2, ch - 2);
        }
      }
    }
    ctx.restore();
  }

  function drawSkeleton(ctx, eng) {
    const g = eng.geom, sm = eng.smap;
    if (!g) return;
    const M = (p) => ({ x: sm.ox + p.x * sm.dw, y: sm.oy + p.y * sm.dh });
    const cState = (game && game.metrics && game.metrics.coach) ? game.metrics.coach.state : null;
    const color = cState === 'good' ? '#3ee08f' : cState === 'warn' ? '#ffc14d' : cState === 'bad' ? '#ff6b6b' : '#3ef0d0';
    const bones = [['ls', 'rs'], ['ls', 'le'], ['le', 'lw'], ['rs', 're'], ['re', 'rw'], ['ls', 'lhip'], ['rs', 'rhip'],
      ['lhip', 'rhip'], ['lhip', 'lk'], ['lk', 'la'], ['rhip', 'rk'], ['rk', 'ra'], ['la', 'lh'], ['ra', 'rh']];
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = color; ctx.shadowBlur = 18;
    ctx.strokeStyle = color; ctx.globalAlpha = 0.92; ctx.lineWidth = 11;
    for (const b of bones) {
      const pa = g[b[0]], pb = g[b[1]];
      if (!pa || !pb || pa.v < 0.3 || pb.v < 0.3) continue;
      const A = M(pa), Bp = M(pb);
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(Bp.x, Bp.y); ctx.stroke();
    }
    const joints = ['ls', 'rs', 'le', 're', 'lw', 'rw', 'lhip', 'rhip', 'lk', 'rk', 'la', 'ra'];
    for (const k of joints) {
      const p = g[k];
      if (!p || p.v < 0.3) continue;
      const q = M(p);
      const isHand = (k === 'lw' || k === 'rw');
      ctx.shadowBlur = 14; ctx.shadowColor = color;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(q.x, q.y, isHand ? 16 : 12, 0, TAU); ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(q.x, q.y, isHand ? 9 : 7, 0, TAU); ctx.fill();
      if (isHand) {
        ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.globalAlpha = 0.7;
        ctx.beginPath(); ctx.arc(q.x, q.y, 26, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.92;
      }
    }
    ctx.restore();
  }

  /* ---------- 스쿼트 & 점프 씬 ---------- */
  function drawSquatScene(ctx, g) {
    // 레인 가이드
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const x = LANE_X[i];
      ctx.fillStyle = i === g.player.lane ? 'rgba(62,240,208,.10)' : 'rgba(120,170,255,.035)';
      rr(ctx, x - 195, 130, 390, 720, 28); ctx.fill();
      ctx.strokeStyle = i === g.player.lane ? 'rgba(62,240,208,.35)' : 'rgba(126,205,255,.10)';
      ctx.lineWidth = i === g.player.lane ? 3 : 2;
      rr(ctx, x - 195, 130, 390, 720, 28); ctx.stroke();
    }
    // 바닥선
    const grd = ctx.createLinearGradient(0, PLAYER_Y + 26, 0, PLAYER_Y + 70);
    grd.addColorStop(0, 'rgba(62,240,208,.5)'); grd.addColorStop(1, 'rgba(62,240,208,0)');
    ctx.fillStyle = grd; ctx.fillRect(80, PLAYER_Y + 26, VW - 160, 44);
    ctx.restore();

    // 오브젝트
    for (const o of g.objects) drawSquatObject(ctx, o, g);

    // 플레이어 캐릭터
    drawRunner(ctx, g);
  }

  function drawSquatObject(ctx, o, g) {
    ctx.save();
    if (o.kind === 'low') {
      const y = o.y;
      ctx.shadowColor = '#ffc14d'; ctx.shadowBlur = 24;
      const gr = ctx.createLinearGradient(0, y, 0, y + 54);
      gr.addColorStop(0, '#ffd98a'); gr.addColorStop(1, '#ff9a2e');
      ctx.fillStyle = gr;
      rr(ctx, 110, y, VW - 220, 54, 20); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(70,30,0,.35)';
      for (let x = 140; x < VW - 160; x += 90) { rr(ctx, x, y + 10, 40, 34, 8); ctx.fill(); }
      if (!o.judged) drawChip(ctx, '⬆️ 점프!', VW / 2, y - 42, 38, '#ffc14d');
    } else if (o.kind === 'high') {
      const y = o.y;
      ctx.shadowColor = '#ff6b7d'; ctx.shadowBlur = 26;
      const gr = ctx.createLinearGradient(0, y, 0, y + 64);
      gr.addColorStop(0, '#ff8e9d'); gr.addColorStop(1, '#e03a55');
      ctx.fillStyle = gr;
      rr(ctx, 110, y, VW - 220, 64, 20); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(60,0,12,.35)'; ctx.font = '900 44px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let x = 200; x < VW - 150; x += 150) ctx.fillText('⬇', x, y + 34);
      if (!o.judged) drawChip(ctx, '⬇️ 스쿼트!', VW / 2, y - 40, 38, '#ff8e9d');
    } else if (o.kind === 'block') {
      const cx = LANE_X[o.lane], y = o.y;
      ctx.shadowColor = '#ff6b7d'; ctx.shadowBlur = 22;
      const gr = ctx.createLinearGradient(cx - 150, y - 110, cx + 150, y + 110);
      gr.addColorStop(0, '#ff7088'); gr.addColorStop(1, '#b82a52');
      ctx.fillStyle = gr;
      rr(ctx, cx - 150, y - 110, 300, 220, 26); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 10;
      ctx.save(); rr(ctx, cx - 150, y - 110, 300, 220, 26); ctx.clip();
      for (let k = -260; k < 260; k += 56) { ctx.beginPath(); ctx.moveTo(cx - 160 + k, y + 120); ctx.lineTo(cx - 60 + k, y - 120); ctx.stroke(); }
      ctx.restore();
      glowText(ctx, '↔️', cx, y, 72, '#ffffff');
      if (!o.judged) drawChip(ctx, '↔️ 피하기!', cx, y - 150, 32, '#ff8e9d');
    } else if (o.kind === 'coin') {
      const r = 46 + Math.sin((g.elapsed + o.phase) * 6) * 4;
      ctx.shadowColor = '#ffc14d'; ctx.shadowBlur = 26;
      const gr = ctx.createRadialGradient(o.x - r * 0.3, o.y - r * 0.3, 4, o.x, o.y, r);
      gr.addColorStop(0, '#fff3c9'); gr.addColorStop(0.55, '#ffc14d'); gr.addColorStop(1, '#e28a12');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(120,60,0,.5)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(o.x, o.y, r - 8, 0, TAU); ctx.stroke();
      glowText(ctx, '★', o.x, o.y + 2, 44, '#7a4300');
    }
    ctx.restore();
  }

  function drawRunner(ctx, g) {
    const p = g.player;
    const x = p.x;
    const cr = clamp(p.crouch, 0, 1.15);
    const hop = clamp(p.hop, 0, 1.3);
    const feetY = PLAYER_Y - hop * 215;
    const H = 252 * (1 - 0.44 * Math.min(1, cr));
    // 그림자
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.beginPath();
    ctx.ellipse(x, PLAYER_Y + 30, 78 * (1 - 0.25 * hop), 18, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, feetY);
    const t = g.elapsed;
    const mint = '#3ef0d0', coral = '#ff6b7d';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = mint; ctx.shadowBlur = 22;
    const run = Math.sin(t * 9) * 14 * (hop > 0.05 ? 0.4 : 1);

    // 다리
    const hipY = -H * 0.44, shY = -H * 0.78, headR = H * 0.115, headY = -H * 0.915;
    ctx.strokeStyle = mint; ctx.lineWidth = 18;
    // 왼다리
    ctx.beginPath(); ctx.moveTo(0, hipY); ctx.lineTo(-24 + run * 0.5, hipY + H * 0.24); ctx.lineTo(-30 - run * 0.4, 0); ctx.stroke();
    // 오른다리
    ctx.strokeStyle = '#8df6c9';
    ctx.beginPath(); ctx.moveTo(0, hipY); ctx.lineTo(26 - run * 0.5, hipY + H * 0.24); ctx.lineTo(32 + run * 0.4, 0); ctx.stroke();
    // 몸통
    ctx.strokeStyle = mint; ctx.lineWidth = 22;
    ctx.beginPath(); ctx.moveTo(0, hipY); ctx.lineTo(0, shY); ctx.stroke();
    // 팔 (점프하면 위로, 스쿼트하면 앞으로)
    ctx.lineWidth = 15; ctx.strokeStyle = coral;
    const armUp = hop > 0.12 ? 1 : 0;
    const armY = armUp ? shY - H * 0.22 : shY + H * 0.08;
    const armX = armUp ? 46 : 58;
    ctx.beginPath(); ctx.moveTo(-16, shY); ctx.lineTo(-armX, armY - armUp * H * 0.05); ctx.lineTo(-armX - 14, armY - (armUp ? H * 0.22 : 0)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(16, shY); ctx.lineTo(armX, armY - armUp * H * 0.05); ctx.lineTo(armX + 14, armY - (armUp ? H * 0.22 : 0)); ctx.stroke();
    // 머리
    ctx.fillStyle = '#eafcff';
    ctx.beginPath(); ctx.arc(0, headY, headR, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0b1a2e';
    ctx.beginPath(); ctx.arc(-headR * 0.34, headY - headR * 0.1, headR * 0.16, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(headR * 0.34, headY - headR * 0.1, headR * 0.16, 0, TAU); ctx.fill();
    // 헤드밴드
    ctx.strokeStyle = coral; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(0, headY, headR, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
    ctx.restore();

    // 점프 중 슈퍼 점프 표시
    if (hop > 0.55) glowText(ctx, '🦘 SUPER!', x, feetY - H - 40, 44, '#ffc14d');
  }

  /* ---------- 버블 씬 ---------- */
  function drawBubbleScene(ctx, g, seg) {
    // 은은한 배경 링
    ctx.save();
    ctx.strokeStyle = 'rgba(126,205,255,.08)'; ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(VW / 2, VH / 2, 250 + i * 150, 0, TAU); ctx.stroke(); }
    ctx.restore();

    // 런지 큐 화살표 패널
    if (seg.type === 'lunge' && g.lunge.active && !g.lunge.done) {
      const L = g.lunge;
      const left = L.side === 'left';
      const cx = VW / 2, cy = 610;
      const urgent = L.t < 1.3;
      ctx.save();
      rr(ctx, cx - 360, cy - 96, 720, 192, 34);
      ctx.fillStyle = urgent ? 'rgba(255,107,125,.92)' : 'rgba(255,193,77,.92)';
      ctx.shadowColor = urgent ? '#ff6b7d' : '#ffc14d'; ctx.shadowBlur = 34;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#231400';
      ctx.font = '900 78px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(left ? '⬅ 왼쪽 런지!' : '오른쪽 런지! ➡', cx, cy - 14);
      // 타이머 바
      rr(ctx, cx - 300, cy + 44, 600, 18, 9); ctx.fillStyle = 'rgba(0,0,0,.24)'; ctx.fill();
      rr(ctx, cx - 300, cy + 44, 600 * clamp(L.t / L.win, 0, 1), 18, 9); ctx.fillStyle = '#1a1000'; ctx.fill();
      ctx.restore();
    }

    for (const b of g.bubbles) drawBubble(ctx, b);
  }

  function drawBubble(ctx, b) {
    const popIn = clamp(b.age / 0.16, 0, 1);
    const fadeOut = clamp((b.life - b.age) / 0.3, 0, 1);
    const scale = (0.6 + 0.4 * popIn) * (0.94 + 0.04 * Math.sin(b.age * 6 + b.phase));
    const alpha = Math.min(1, fadeOut);
    const y = b.y + Math.sin(b.age * 4 + b.phase) * 10;
    const r = b.r * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (b.kind === 'bomb') {
      ctx.shadowColor = '#ff4d5e'; ctx.shadowBlur = 30;
      ctx.fillStyle = '#1a0d18';
      ctx.beginPath(); ctx.arc(b.x, y, r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ff6b7d'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(b.x, y, r, 0, TAU); ctx.stroke();
      // 가시
      ctx.fillStyle = '#ff6b7d';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + b.age;
        const x1 = b.x + Math.cos(a) * (r + 4), y1 = y + Math.sin(a) * (r + 4);
        const x2 = b.x + Math.cos(a + 0.2) * (r + 26), y2 = y + Math.sin(a + 0.2) * (r + 26);
        const x3 = b.x + Math.cos(a + 0.4) * (r + 4), y3 = y + Math.sin(a + 0.4) * (r + 4);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill();
      }
      glowText(ctx, '💣', b.x, y + 2, r * 1.05, '#ffffff');
    } else if (b.kind === 'gold') {
      ctx.shadowColor = '#ffc14d'; ctx.shadowBlur = 34;
      const gr = ctx.createRadialGradient(b.x - r * 0.3, y - r * 0.3, 4, b.x, y, r);
      gr.addColorStop(0, '#fff6d6'); gr.addColorStop(0.55, '#ffc14d'); gr.addColorStop(1, '#e28a12');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(b.x, y, r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(b.x, y, r - 8, 0, TAU); ctx.stroke();
      glowText(ctx, '⭐', b.x, y + 2, r * 0.95, '#ffffff');
      glowText(ctx, '+150', b.x, y + r + 30, 34, '#ffc14d');
    } else {
      ctx.shadowColor = b.bg; ctx.shadowBlur = 30;
      const gr = ctx.createRadialGradient(b.x - r * 0.32, y - r * 0.32, 6, b.x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,.95)');
      gr.addColorStop(0.35, b.bg);
      gr.addColorStop(1, 'rgba(10,20,40,.85)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(b.x, y, r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(b.x, y, r - 6, 0, TAU); ctx.stroke();
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.beginPath(); ctx.ellipse(b.x - r * 0.34, y - r * 0.38, r * 0.22, r * 0.12, -0.6, 0, TAU); ctx.fill();
      ctx.globalAlpha = alpha;
      glowText(ctx, '🥊', b.x, y + 2, r * 0.86, '#ffffff');
    }
    ctx.restore();
  }

  /* ---------- 레그레이즈 씬 ---------- */
  function drawLegraiseScene(ctx, g) {
    const B = g.boss;
    // 바닥 매트
    ctx.save();
    const matGr = ctx.createLinearGradient(0, 760, 0, 880);
    matGr.addColorStop(0, 'rgba(154,140,255,.0)'); matGr.addColorStop(0.5, 'rgba(154,140,255,.18)'); matGr.addColorStop(1, 'rgba(154,140,255,0)');
    ctx.fillStyle = matGr;
    rr(ctx, 520, 770, 560, 92, 40); ctx.fill();
    ctx.strokeStyle = 'rgba(154,140,255,.25)'; ctx.lineWidth = 3;
    rr(ctx, 520, 770, 560, 92, 40); ctx.stroke();
    ctx.restore();

    // 보스
    if (B) drawBoss(ctx, B, g);

    // 구체
    for (const o of g.orbs) {
      ctx.save();
      ctx.shadowColor = '#b06bff'; ctx.shadowBlur = 30;
      const r = 34 + Math.sin(o.y * 0.05 + o.phase) * 4;
      const gr = ctx.createRadialGradient(o.x - 10, o.y - 10, 3, o.x, o.y, r);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.4, '#c28bff'); gr.addColorStop(1, '#5a2bd6');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // 에너지파
    for (const w of g.waves) {
      ctx.save();
      const beam = w.kind === 'beam';
      const col = beam ? '#ffc14d' : '#3ef0d0';
      ctx.shadowColor = col; ctx.shadowBlur = 30;
      const gr = ctx.createLinearGradient(0, w.y - 60, 0, w.y + 60);
      gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.5, col); gr.addColorStop(1, 'rgba(62,240,208,0)');
      ctx.fillStyle = gr;
      rr(ctx, w.x - (beam ? 16 : 34), w.y - 70, beam ? 32 : 68, 130, 20); ctx.fill();
      ctx.restore();
    }

    // 플레이어: 매트 위 레그레이즈 실루엣
    drawLegRaisePlayer(ctx, g);
  }

  function drawBoss(ctx, B, g) {
    const x = B.x, y = B.y;
    const R = BOSS_R;
    const enraged = B.enraged;
    const bob = Math.sin(g.elapsed * 2.4) * 10;
    const yy = y + bob;
    const bodyCol = enraged ? '#ff6b7d' : '#9a8cff';
    ctx.save();
    // 몸통
    ctx.shadowColor = enraged ? '#ff4d5e' : '#9a8cff'; ctx.shadowBlur = 40;
    const gr = ctx.createRadialGradient(x - R * 0.3, yy - R * 0.4, 10, x, yy, R * 1.15);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, bodyCol); gr.addColorStop(1, '#241a5c');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, yy, R, 0, TAU); ctx.fill();
    // 뿔
    ctx.fillStyle = enraged ? '#ffd0d6' : '#d6d0ff';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + s * R * 0.55, yy - R * 0.82);
      ctx.lineTo(x + s * R * 0.98, yy - R * 1.3);
      ctx.lineTo(x + s * R * 1.0, yy - R * 0.68);
      ctx.closePath(); ctx.fill();
    }
    ctx.shadowBlur = 0;
    // 눈
    const eyeL = { x: x - R * 0.37, y: yy - R * 0.16 }, eyeR = { x: x + R * 0.37, y: yy - R * 0.16 };
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(eyeL.x, eyeL.y, R * 0.24, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(eyeR.x, eyeR.y, R * 0.24, 0, TAU); ctx.fill();
    ctx.fillStyle = '#0b1020';
    ctx.beginPath(); ctx.arc(eyeL.x + 2, eyeL.y + R * 0.05, R * 0.11, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(eyeR.x - 2, eyeR.y + R * 0.05, R * 0.11, 0, TAU); ctx.fill();
    // 입
    ctx.strokeStyle = '#0b1020'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath();
    if (enraged) { ctx.arc(x, yy + R * 0.55, R * 0.34, Math.PI * 1.1, Math.PI * 1.9); }
    else { ctx.moveTo(x - R * 0.26, yy + R * 0.48); ctx.lineTo(x + R * 0.26, yy + R * 0.48); }
    ctx.stroke();
    // 피격 플래시
    if (B.hitFlash > 0) {
      ctx.globalAlpha = Math.min(0.85, B.hitFlash * 2.6);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, yy, R + 2, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // HP 바 (HUD 아래쪽, 라벨은 바 좌우에 인라인)
    const bw = 600, bx = VW / 2 - bw / 2, by = 168;
    ctx.save();
    rr(ctx, bx - 6, by - 6, bw + 12, 42, 21); ctx.fillStyle = 'rgba(5,10,22,.8)'; ctx.fill();
    ctx.strokeStyle = enraged ? '#ff6b7d' : 'rgba(154,140,255,.7)'; ctx.lineWidth = 3;
    rr(ctx, bx - 6, by - 6, bw + 12, 42, 21); ctx.stroke();
    const ratio = clamp(B.hp / B.maxHp, 0, 1);
    if (ratio > 0) {
      const hg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      hg.addColorStop(0, enraged ? '#ff6b7d' : '#9a8cff'); hg.addColorStop(1, '#ffc14d');
      ctx.fillStyle = hg;
      rr(ctx, bx, by, Math.max(18, bw * ratio), 30, 15); ctx.fill();
    }
    ctx.fillStyle = '#eaf7ff'; ctx.font = '900 26px ' + FONT; ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText('👾 BOSS', bx - 20, by + 15);
    ctx.textAlign = 'left';
    ctx.fillText(Math.round(B.hp) + ' / ' + B.maxHp + (enraged ? ' ⚡격노!' : ''), bx + bw + 20, by + 15);
    ctx.restore();
  }

  function drawLegRaisePlayer(ctx, g) {
    const rv = clamp(g.raiseVis, 0, 1.2);
    const ang = Math.min(1, rv) * (80 * Math.PI / 180);
    const px = 790, py = 842;
    const cState = g.metrics && g.metrics.coach ? g.metrics.coach.state : null;
    const col = cState === 'good' ? '#3ee08f' : cState === 'warn' ? '#ffc14d' : cState === 'bad' ? '#ff6b6b' : '#3ef0d0';
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = col; ctx.shadowBlur = 22;
    // 몸통(매트 위) — 머리는 왼쪽
    ctx.strokeStyle = col; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 150, py + 4); ctx.stroke();
    // 머리
    ctx.fillStyle = '#eafcff';
    ctx.beginPath(); ctx.arc(px - 196, py + 2, 30, 0, TAU); ctx.fill();
    // 다리 (골반 기준 회전)
    const legLen = 190;
    const fx = px + Math.cos(ang) * legLen, fy = py - Math.sin(ang) * legLen;
    ctx.strokeStyle = col; ctx.lineWidth = 24;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(fx, fy - 14); ctx.stroke();
    ctx.strokeStyle = '#8df6c9';
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(fx, fy + 14); ctx.stroke();
    // 발
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(fx, fy - 14, 16, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(fx, fy + 14, 16, 0, TAU); ctx.fill();
    // 차지 링
    if (g.legUp) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(px, py, 54, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#ffc14d';
      ctx.beginPath(); ctx.arc(px, py, 54, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(g.legCharge, 0, 1)); ctx.stroke();
    }
    ctx.restore();
    // 각도 표시
    glowText(ctx, Math.round(Math.min(1, rv) * 100) + '%', px + 250, py - 120 - Math.sin(ang) * 40, 44, col);
  }

  /* ---------- FX ---------- */
  function drawFx(ctx, g) {
    for (const p of g.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const p of g.popups) {
      const a = clamp(p.life / 0.35, 0, 1);
      const grow = 1 + (1 - clamp(p.life / p.max, 0, 1)) * 0.12;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.scale(grow, grow);
      glowText(ctx, p.text, 0, 0, p.size, p.color);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // 피버 비네트
    if (g.fever > 0) {
      const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.36, VW / 2, VH / 2, VH * 0.78);
      vg.addColorStop(0, 'rgba(255,193,77,0)');
      vg.addColorStop(1, 'rgba(255,150,40,' + clamp(g.fever / 6, 0, 1) * 0.24 + ')');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
    }
    if (g.flash > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(g.flash, 0, 0.6);
      ctx.fillStyle = g.flashColor || '#3ef0d0';
      ctx.fillRect(-50, -50, VW + 100, VH + 100);
      ctx.restore();
    }
  }

  function drawPlay() {
    const el = fxCanvas.el;
    if (!el || !fxCanvas.ctx) return;
    const ctx = fxCanvas.ctx;
    const scale = fxCanvas.width / VW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    const g = game;
    if (g && g.shake > 0) ctx.translate(rand(-1, 1) * g.shake, rand(-1, 1) * g.shake);

    if (g && !state.countdown && !state.paused && !state.finished) {
      const seg = g.segs[g.segIdx];
      ctx.save();
      if (seg.type === 'squat') drawSquatScene(ctx, g);
      else if (seg.type === 'lunge' || seg.type === 'punch') drawBubbleScene(ctx, g, seg);
      else if (seg.type === 'legraise') drawLegraiseScene(ctx, g);
      ctx.restore();
    }

    drawInputOverlay(ctx);

    if (g) drawFx(ctx, g);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /* ---------------------------------------------------------------- *
   * 19. 키보드 · 터치 · 화면 탭 입력
   * ---------------------------------------------------------------- */
  function canControl() {
    return state.screen === 'play' && game && !state.paused && !state.finished && !state.countdown;
  }

  function handleKeyDown(key) {
    if (!canControl()) return;
    const seg = game.segs[game.segIdx];
    const k = key;
    if (k === 's' || k === 'S' || k === 'ArrowDown') { touchInput.squatHeld = true; return; }
    if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') {
      if (seg.type === 'squat') doJump();
      else if (seg.type === 'legraise') touchInput.raiseHeld = true;
      else if (seg.type === 'punch' || seg.type === 'lunge') keyboardPunch('R');
      return;
    }
    if (k === 'a' || k === 'A' || k === 'ArrowLeft') { laneMove(-1); return; }
    if (k === 'd' || k === 'D' || k === 'ArrowRight') { laneMove(1); return; }
    if (k === 'j' || k === 'J') { keyboardPunch('L'); return; }
    if (k === 'k' || k === 'K') { keyboardPunch('R'); return; }
  }

  function handleKeyUp(key) {
    if (key === 's' || key === 'S' || key === 'ArrowDown') touchInput.squatHeld = false;
    if (key === ' ' || key === 'ArrowUp' || key === 'w' || key === 'W') {
      // 레그레이즈 외 스테이션에서는 누르고 있기 해제가 무해
      touchInput.raiseHeld = false;
    }
  }

  /* ---------------------------------------------------------------- *
   * 20. 메인 루프 · 초기화
   * ---------------------------------------------------------------- */
  function tick(now) {
    requestAnimationFrame(tick);
    const dtMs = Math.min(64, (now - lastFrame) || 16.7);
    lastFrame = now;
    const dt = dtMs / 1000;
    if (state.engine) {
      try { state.engine.update(now); } catch (e) { /* 인식 실패 시 게임은 계속 */ }
    }
    if (state.screen === 'play') {
      updatePlay(dt);
      drawPlay();
      updateHudDom();
    } else if (state.screen === 'camera') {
      updateGuideStatus();
    }
  }

  function bindEvents() {
    // 홈 모드 카드
    document.querySelectorAll('.mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        const mode = card.getAttribute('data-mode');
        if (MODES[mode]) openCameraScreen(mode);
      });
    });
    $('btn-home-sound').addEventListener('click', () => { Sound.ensure(); toggleMute(); });
    $('btn-mute').addEventListener('click', () => { Sound.ensure(); toggleMute(); });
    $('btn-overlay').addEventListener('click', () => toggleOverlay());
    $('btn-cam-back').addEventListener('click', () => goHome());
    $('btn-cam-on').addEventListener('click', () => { startCamera(); });
    $('btn-cam-start').addEventListener('click', () => { if (state.modeId) startCountdown(state.modeId); });
    $('btn-cam-touch').addEventListener('click', () => { stopCamera(); if (state.modeId) startCountdown(state.modeId); });
    $('btn-pause').addEventListener('click', () => pauseGame());
    $('btn-resume').addEventListener('click', () => resumeGame());
    $('btn-restart').addEventListener('click', () => restartGame());
    $('btn-quit').addEventListener('click', () => goHome());
    $('btn-retry').addEventListener('click', () => {
      $('screen-result').classList.add('hidden');
      if (game && game.modeId) startCountdown(game.modeId);
    });
    $('btn-home').addEventListener('click', () => goHome());

    fxCanvas.el.addEventListener('pointerdown', (e) => {
      if (!canControl()) return;
      const rect = fxCanvas.el.getBoundingClientRect();
      const vx = ((e.clientX - rect.left) / rect.width) * VW;
      const vy = ((e.clientY - rect.top) / rect.height) * VH;
      handleStageTap(vx, vy);
    });

    document.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (state.screen === 'play' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(e.key) >= 0) e.preventDefault();
      if (e.key === 'Escape' && state.screen === 'play' && !state.finished && !state.countdown) {
        if (state.paused) resumeGame(); else pauseGame();
        return;
      }
      handleKeyDown(e.key);
    });
    document.addEventListener('keyup', (e) => { handleKeyUp(e.key); });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.screen === 'play' && !state.finished && !state.countdown) pauseGame();
    });
    window.addEventListener('resize', () => {
      resizeCanvas();
      if (game) updatePlaywrapLayout(curSeg(game).type);
    });
    window.addEventListener('orientationchange', () => setTimeout(() => { resizeCanvas(); if (game) updatePlaywrapLayout(curSeg(game).type); }, 250));

    if (window.ResizeObserver) {
      try { new ResizeObserver(() => resizeCanvas()).observe($('stage')); } catch (e) { /* ignore */ }
    }
  }

  function toggleMute() {
    Store.data.mute = !Store.data.mute;
    Store.save();
    refreshHome();
    Sound.ensure();
    if (!Store.data.mute) Sound.tick();
  }

  function toggleOverlay() {
    Store.data.overlay = !Store.data.overlay;
    Store.save();
    applyOverlayClass();
  }

  function pauseGame() {
    if (state.screen !== 'play' || state.finished || state.countdown || state.paused) return;
    state.paused = true;
    touchInput.squatHeld = false; touchInput.raiseHeld = false;
    $('screen-pause').classList.remove('hidden');
  }
  function resumeGame() {
    if (!state.paused) return;
    state.paused = false;
    $('screen-pause').classList.add('hidden');
    lastFrame = performance.now();
  }
  function restartGame() {
    $('screen-pause').classList.add('hidden');
    if (state.modeId) startCountdown(state.modeId);
  }

  function init() {
    Store.load();
    fxCanvas.el = $('fx');
    if (fxCanvas.el) fxCanvas.ctx = fxCanvas.el.getContext('2d');
    bindEvents();
    refreshHome();
    requestAnimationFrame(tick);

    // QA/자동화용 최소 훅 (게임 동작에는 영향 없음)
    window.__motionFit = {
      get state() { return state; },
      get game() { return game; },
      endRound: function (reason) { finishRound(reason || 'time'); },
      score: function (n) { if (game) game.score += n; },
      skipCountdown: function () {
        state.countdown = null; $('countdown').classList.add('hidden');
        if (game) {
          game.analyzer.finalizeCalibration();
          game.coachNoteUntil = (state.useCamera && state.engine && state.engine.source === 'mediapipe') ? 0 : 4.2;
        }
        lastFrame = performance.now();
      },
      speedUp: function (dt) { if (state.screen === 'play' && !state.finished && !state.paused && !state.countdown && game) { updatePlay(dt); updateHudDom(); } }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
