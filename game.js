/* =====================================================================
   MOTION FIT ARCADE 2 — 모션 핏 아케이드 v2  (game.js)
   - 가족 4인 프로필 · 진화 아바타 · 20회×3세트 반복 → 보스 격파
   - 10초 준비 카운트다운(마지막 3초 기준 자세 저장) · 바 시작/취소
   - 세트 사이 15초 휴식 보너스(둥실 풍선·별) · 3종 게이지(XP/FEVER/미션)
   - MediaPipe Pose(72ms 스로틀) + 프레임 차분 폴백 + 터치/키보드 폴백
   - TV 미러링 쾌적 모드(기본 ON) · 후면 카메라 기본 · 렌즈 전환 · 최소 줌
   ===================================================================== */
'use strict';
(function () {
  const MFA = (window.MFA = window.MFA || {});
  const Profiles = MFA.Profiles;
  const Avatar = MFA.Avatar;
  const Sound = MFA.Audio;

  /* ---------------------------------------------------------------- *
   * 0. 상수 & 유틸
   * ---------------------------------------------------------------- */
  const VW = 1600, VH = 900;
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const FONT = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  const CD_SECS = 10.4;               /* 10초 카운트다운 */
  const REST_SECS = 15;               /* 세트 사이 휴식 */
  const LUNGE_TRANS = 1.5;            /* 런지 좌→우 전환 여유 */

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
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* 설정 도우미 */
  function sfx() { return Profiles.settings(); }
  function comfortOn() { return Profiles.settings().comfort !== false; }
  function mirrorOn() { return Profiles.settings().mirror !== false; }
  function repsSetting() { return Number(Profiles.settings().reps) || 20; }
  function setsSetting() { return Number(Profiles.settings().sets) || 3; }
  function cardioSub() { return Profiles.settings().cardioSub || 'jump'; }

  /* ---------------------------------------------------------------- *
   * 1. 프레임 차분 모션 히트맵 (외부 라이브러리 0개 폴백)
   * ---------------------------------------------------------------- */
  class FrameDiff {
    constructor(video, getMirror) {
      this.video = video;
      this.getMirror = getMirror || (() => true);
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
      const mir = this.getMirror();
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
            const nx = (x + 0.5) / w;
            const mx = mir ? 1 - nx : nx;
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
      const mir = this.getMirror();
      const gx = (mir ? 1 - clamp(nx, 0, 1) : clamp(nx, 0, 1)) * w, gy = clamp(ny, 0, 1) * h;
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
  MFA.FrameDiff = FrameDiff;

  /* ---------------------------------------------------------------- *
   * 2. 모션 엔진: MediaPipe Pose (CDN 비동기 · 72ms 스로틀) + 프레임 차분 폴백
   * ---------------------------------------------------------------- */
  const POSE_CDNS = [
    { mod: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs', wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm' },
    { mod: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs', wasm: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/wasm' }
  ];
  const POSE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  const POSE_INTERVAL_MS = 72;        /* 12~15 FPS 추론 (모바일 GPU/미러링 부담↓) */
  const DIFF_INTERVAL_MS = 33;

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
      this.source = 'framediff';
      this.poseState = 'loading';
      this.poseError = '';
      this.landmarker = null;
      this.diff = new FrameDiff(video, mirrorOn);
      this.geom = null;
      this.poseVisible = false;
      this.lastTs = 0;
      this.lastT = 0;
      this.lastPoseMs = -9999;
      this.lastDiffMs = -9999;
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
      const sc = Math.min(VW / vw, VH / vh);   /* contain: 잘림 없이 전체 보이게 */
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
        if (nowMs - this.lastPoseMs < POSE_INTERVAL_MS) return;   /* 추론 스로틀 */
        this.lastPoseMs = nowMs;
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
        if (nowMs - this.lastDiffMs < DIFF_INTERVAL_MS) return;
        this.lastDiffMs = nowMs;
        this.diff.update();
      }
    }
    buildGeom(lms) {
      const asp = (this.video.videoWidth && this.video.videoHeight) ? this.video.videoWidth / this.video.videoHeight : 16 / 9;
      const mir = mirrorOn();
      const P = (i) => {
        const p = lms[i];
        if (!p) return null;
        const nx = p.x == null ? 0.5 : p.x;
        return { x: mir ? 1 - nx : nx, y: (p.y == null ? 0.5 : p.y), z: p.z || 0, v: (p.visibility == null ? 1 : p.visibility) };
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
          if (dts > 0.001 && dts < 0.5) speed = Math.hypot(p.x - prev.x, p.y - prev.y) / dts;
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
   * 3. 자세 분석기: 캘리브레이션 + 종목별 지표 + 코칭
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
      this.smoothCrunch = 0; this.smoothTwist = 0; this.smoothArmL = 0; this.smoothArmR = 0;
      this.smoothWing = 0; this.smoothRow = 0; this.smoothBounce = 0;
      this.prevCrunch = 0; this.crunchVel = 0;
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
        crunch: 0, dCrunch: 0, twist: 0, armRaiseL: 0, armRaiseR: 0, handSpeed: 0,
        wing: 0, row: 0, shoulderShrug: 0, handTilt: 0,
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
      /* ---- 스쿼트/버피 깊이 (무릎 각도 + 골반 하강) */
      let depthAngle = null;
      if (g.kneeAvg != null && base.kneeAvg != null) depthAngle = (base.kneeAvg - g.kneeAvg) / 75;
      const hipDropRaw = (g.hipMid.y - base.hipY) / torso;
      let depthRaw = Math.max(depthAngle != null ? depthAngle : -1, (hipDropRaw - 0.04) / 0.6);
      depthRaw = clamp(Number.isFinite(depthRaw) ? depthRaw : 0, 0, 1.4);
      this.smoothDepth += (depthRaw - this.smoothDepth) * Math.min(1, dt * 14);
      m.depth = this.smoothDepth;
      m.hipDrop = clamp(hipDropRaw, -0.6, 1.8);
      /* ---- 바운스/점프 높이 */
      let jumpRaw = Math.max(0, (base.hipY - g.hipMid.y) / torso);
      if (base.ankleY != null && g.ankleMid) {
        const ankleRise = (base.ankleY - g.ankleMid.y) / torso;
        jumpRaw = Math.min(jumpRaw, Math.max(0, ankleRise));
      }
      jumpRaw = clamp(Number.isFinite(jumpRaw) ? jumpRaw : 0, 0, 2);
      this.smoothJump += (jumpRaw - this.smoothJump) * Math.min(1, dt * 18);
      m.jumpH = this.smoothJump;
      /* ---- 상체 자세 */
      m.torsoLean = g.torsoLeanDeg || 0;
      m.shoulderTilt = g.shoulderTilt || 0;
      m.kneeTilt = g.kneeTilt || 0;
      m.shoulderShrug = clamp((base.shoulderY - g.shoulderMid.y) / torso, -1, 1.5);
      /* ---- 런지: 골반 하강 + 좌우 무릎/발 위치·깊이 차이 + z */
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
      /* ---- 레그레이즈 */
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
      m.dRaise = 0;
      m.kneeBent = !!(g.kneeAvg != null && g.kneeAvg < 135 && m.legRaise > 0.25);
      /* ---- Abs: 크런치 + 러시안 트위스트 */
      const crunchAngle = (g.hipFlex != null && base.hipFlex != null) ? (base.hipFlex - g.hipFlex) / 70 : -1;
      const crunchShoulder = (base.shoulderY != null) ? (base.shoulderY - g.shoulderMid.y) / torso : 0;
      let crunchRaw = clamp(Math.max(crunchAngle, crunchShoulder), 0, 1.4);
      if (!Number.isFinite(crunchRaw)) crunchRaw = 0;
      this.smoothCrunch += (crunchRaw - this.smoothCrunch) * Math.min(1, dt * 13);
      m.crunch = this.smoothCrunch;
      const dcv = (this.smoothCrunch - this.prevCrunch) / Math.max(dt, 0.001);
      this.crunchVel += (dcv - this.crunchVel) * Math.min(1, dt * 10);
      this.prevCrunch = this.smoothCrunch;
      m.dCrunch = this.crunchVel;
      const twistZ = (g.ls.z != null && g.rs.z != null) ? (g.ls.z - g.rs.z) : 0;
      const twistRaw = clamp(((g.shoulderMid.x - g.hipMid.x) / torso) * 1.5 + ((g.ls.y - g.rs.y) / g.shoulderWidth) * 0.9 + twistZ * 2.5, -1.5, 1.5);
      this.smoothTwist += (twistRaw - this.smoothTwist) * Math.min(1, dt * 10);
      m.twist = this.smoothTwist;
      /* ---- 팔뚝·어깨: 양팔 높이 (0=내림 ~ 0.5=어깨 높이 ~ 1=머리 위) */
      const liftL = (g.lw && g.lw.v > 0.3) ? clamp((((g.shoulderMid.y - g.lw.y) / torso) + 1.0) / 2.0, 0, 1.5) : 0;
      const liftR = (g.rw && g.rw.v > 0.3) ? clamp((((g.shoulderMid.y - g.rw.y) / torso) + 1.0) / 2.0, 0, 1.5) : 0;
      this.smoothArmL += (liftL - this.smoothArmL) * Math.min(1, dt * 12);
      this.smoothArmR += (liftR - this.smoothArmR) * Math.min(1, dt * 12);
      m.armRaiseL = this.smoothArmL; m.armRaiseR = this.smoothArmR;
      let spd = 0;
      if (g.handL) { m.hands.push({ side: 'L', x: g.handL.x, y: g.handL.y, speed: g.handL.speed }); spd += g.handL.speed; }
      if (g.handR) { m.hands.push({ side: 'R', x: g.handR.x, y: g.handR.y, speed: g.handR.speed }); spd += g.handR.speed; }
      m.handSpeed = m.hands.length ? spd / m.hands.length : 0;
      /* ---- 등: 로우 + W-레이즈(윙) */
      if (g.lw && g.rw && g.lw.v > 0.3 && g.rw.v > 0.3) {
        const spread = Math.abs(g.lw.x - g.rw.x) / g.shoulderWidth;
        const wristUp = (g.shoulderMid.y - (g.lw.y + g.rw.y) / 2) / torso;
        const wingRaw = clamp((wristUp + 0.7) * 0.9 + (spread - 1.6) * 0.35, 0, 1.4);
        const dL = Math.hypot((g.lw.x - g.shoulderMid.x) * g.asp, g.lw.y - g.shoulderMid.y) / torso;
        const dR = Math.hypot((g.rw.x - g.shoulderMid.x) * g.asp, g.rw.y - g.shoulderMid.y) / torso;
        const dAvg = (dL + dR) / 2;
        const close = clamp((0.82 - dAvg) / 0.32, 0, 1.2);
        const rowRaw = close > 0.08 ? clamp(close + Math.min(0.3, m.handSpeed * 0.18), 0, 1.4) : 0;
        this.smoothWing += (wingRaw - this.smoothWing) * Math.min(1, dt * 12);
        this.smoothRow += (rowRaw - this.smoothRow) * Math.min(1, dt * 12);
        m.wing = this.smoothWing; m.row = this.smoothRow;
        m.handTilt = Math.abs(g.lw.y - g.rw.y) / torso;
      }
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
        }
      } else if (mode === 'lunge') {
        if (m.hipDrop > 0.1 || m.lungeScore > 0.22) {
          if (m.hipDrop < 0.22 && m.lungeScore < 0.5) { state = 'warn'; text = '골반 더 낮춰요!'; }
          else if (m.torsoLean > 24) { state = 'bad'; text = '상체 수직 유지!'; }
          else { state = 'good'; text = '런지 굿!'; }
        }
      } else if (mode === 'legraise') {
        if (m.legRaise > 0.2) {
          if (m.kneeBent && m.legRaise > 0.35) { state = 'warn'; text = '무릎 쫙 펴주세요!'; }
          else if (m.legRaise < 0.55) { state = 'warn'; text = '다리 조금만 더 올려요!'; }
          else { state = 'good'; text = '복부 힘!'; }
        }
      } else if (mode === 'abs') {
        if (Math.abs(m.twist) > 0.55) { state = 'good'; text = '러시안 트위스트 굿!'; }
        else if (m.crunch > 0.2) {
          if (m.dCrunch < -1.6 && m.crunch > 0.25) { state = 'bad'; text = '천천히 복귀해요!'; }
          else if (m.shoulderTilt > 0.22) { state = 'warn'; text = '목에 힘 빼고 복부로!'; }
          else if (m.crunch >= 0.85) { state = 'good'; text = '복부 힘! PERFECT!'; }
          else if (m.crunch < 0.5) { state = 'warn'; text = '상체 조금 더 말아 올려요!'; }
          else { state = 'good'; text = '상체 말아 올리기 굿!'; }
        }
      } else if (mode === 'arms') {
        const aL = m.armRaiseL, aR = m.armRaiseR;
        if (aL > 0.55 && aR > 0.55) {
          if (Math.abs(aL - aR) > 0.3) { state = 'warn'; text = '좌우 균형 맞춰요!'; }
          else { state = 'good'; text = '숄더 프레스 굿!'; }
        } else if (Math.max(aL, aR) > 0.52) {
          if (Math.min(aL, aR) < 0.25 && m.handSpeed > 0.5) { state = 'warn'; text = '양팔 어깨 높이 맞춰요!'; }
          else { state = 'good'; text = '사이드 레이즈 굿!'; }
        } else if (m.handSpeed > 0.9 && Math.max(aL, aR) < 0.35) {
          state = 'warn'; text = '팔꿈치가 처졌어요!';
        } else if (Math.max(aL, aR) > 0.2) {
          state = 'warn'; text = '어깨 높이까지 올려요!';
        }
      } else if (mode === 'back') {
        if (m.shoulderShrug > 0.2) { state = 'warn'; text = '어깨 내리기!'; }
        else if (m.wing > 0.55 && m.handTilt > 0.3) { state = 'warn'; text = '좌우 대칭!'; }
        else if (m.wing >= 0.8) { state = 'good'; text = '가슴 열기 굿!'; }
        else if (m.row >= 0.7) { state = 'good'; text = '등 조이기 굿!'; }
        else if (Math.max(m.wing, m.row) > 0.15) { state = 'warn'; text = '팔을 더 뒤로!'; }
      } else if (mode === 'cardio') {
        const sub = this.cardioSub || 'jump';
        if (sub === 'jump') {
          if (m.jumpH > 0.14 || m.depth > 0.15) {
            if (m.torsoLean > 28) { state = 'warn'; text = '리듬 일정하게!'; }
            else if (Math.min(m.armRaiseL, m.armRaiseR) > 0.55 || m.jumpH > 0.45) { state = 'warn'; text = '착지 살살!'; }
            else if (Math.max(m.armRaiseL, m.armRaiseR) > 0.7) { state = 'good'; text = '양팔 쭉 뻗어요!'; }
            else { state = 'good'; text = '리듬 일정하게!'; }
          }
        } else {
          if (m.depth > 0.45) {
            if (m.torsoLean > 52) { state = 'warn'; text = '허리 펴고 천천히!'; }
            else { state = 'good'; text = sub === 'burpee' ? '플랭크 자세 좋아요!' : '천천히 바닥 짚고!'; }
          } else if (m.depth > 0.2) {
            state = 'warn'; text = '조금 더 내려가요!';
          } else if (m.jumpH > 0.2) {
            state = 'good'; text = '양팔 쭉 뻗어요!';
          }
        }
      }
      return { state: state, text: text };
    }
  }

  /* ---------------------------------------------------------------- *
   * 4. 모드 정의 (모두 20회×3세트 반복 → 보스 격파 구조)
   * ---------------------------------------------------------------- */
  const MODE_PART = { squat: 'lower', lunge: 'lower', legraise: 'core', abs: 'core', arms: 'arms', back: 'back', cardio: 'cardio', punch: 'arms' };
  const SEG_FD = { squat: 'bottom', lunge: 'energy', legraise: 'bottom', abs: 'energy', arms: 'top', back: 'top', cardio: 'both' };

  const MODES = {
    squat: {
      id: 'squat', emoji: '🦵', name: '스쿼트 & 점프', kicker: 'GAME 01 · 하체', type: 'squat', part: 'lower',
      desc: '스쿼트를 반복해 보스를 격파!', bossName: '스쿼트 보스', bossCol: '#9a8cff', heroEmoji: '👾',
      place: '📺 TV 아래에 폰을 세워요 · 뒤로 2~3m, 전신이 화면에 꽉!',
      demo: 'squat', demoText: '앉았다 일어나기! 깊게 앉을수록 PERFECT!',
      rules: [['🟢', '동작을 완료할 때마다 보스 타격 + 점수!'], ['💎', '깊은 스쿼트 = PERFECT 보너스'], ['🔥', '피버 게이지 100% = ×2!']],
      camTip: '📺 폰을 TV 아래에 세우고 뒤로 2~3m — 전신이 화면 안에 들어오게!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '전신이 화면 안에 들어오게 서 주세요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    lunge: {
      id: 'lunge', emoji: '🔥', name: '런지 & 펀치', kicker: 'GAME 02 · 하체', type: 'lunge', part: 'lower',
      desc: '왼쪽 → 1.5초 여유 → 오른쪽 세트 고정 전환!', bossName: '런지 보스', bossCol: '#ff8a65', heroEmoji: '👾',
      place: '📺 TV 아래에 폰을 세워요 · 뒤로 2~3m, 전신이 화면에 꽉!',
      demo: 'lunge', demoText: '왼쪽 10회 → 1.5초 여유 → 오른쪽 10회! 천천히 번갈아',
      rules: [['🟢', '왼쪽 절반 → 오른쪽 절반 (갑자기 안 바뀜!)'], ['⏳', '방향 바뀔 때 1.5초 여유 + 안내음'], ['🔥', '피버 게이지 100% = ×2!']],
      camTip: '📺 폰을 TV 아래에 세우고 뒤로 2~3m — 전신이 화면 안에 들어오게!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '전신이 화면 안에 들어오게 서 주세요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    legraise: {
      id: 'legraise', emoji: '💪', name: '레그레이즈 코어', kicker: 'GAME 03 · 코어', type: 'legraise', part: 'core', mat: true,
      desc: '다리를 올렸다 내리면 에너지파! 코어 보스 격파', bossName: '코어 보스', bossCol: '#9a8cff', heroEmoji: '👾',
      place: '🛏️ 매트 옆·대각선 아래에 폰을 세워요 · 누운 모습이 다 보이게!',
      demo: 'legraise', demoText: '다리를 올렸다 천천히 내리기! 무릎은 쫙 펴고!',
      rules: [['🟢', '다리 올렸다 내리면 에너지파 발사!'], ['💎', '높이 올리면 PERFECT 보너스'], ['🎈', '휴식 세트엔 풍선/별 터뜨려 보너스 XP!']],
      camTip: '📷 폰을 옆/대각선 아래에 세우면 다리 움직임이 잘 잡혀요!',
      camFrame: '폰을 옆/대각선 아래에 세워요', camFrameSub: '눕기 전에 폰을 옆이나 대각선 아래로 세워 주세요',
      countTip: '매트에 편히 누워 준비해 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    abs: {
      id: 'abs', emoji: '🔥', name: 'Abs 복근 불태우기', kicker: 'GAME 04 · 코어', type: 'abs', part: 'core', mat: true,
      desc: '크런치 반복 + 러시안 트위스트 보너스로 복근 보스 격파!', bossName: '복근 보스', bossCol: '#ff9b4a', heroEmoji: '🍩',
      place: '🛏️ 매트 옆·대각선 아래에 폰을 세워요 · 누운 모습이 다 보이게!',
      demo: 'abs', demoText: '상체를 말아 올렸다 천천히 내리기 (크런치) · 좌우 비틀기!',
      rules: [['🟢', '크런치 완료할 때마다 복근 보스 타격!'], ['↔️', '러시안 트위스트 = 추가 타격 보너스'], ['🎈', '휴식 세트엔 풍선/별 터뜨려 보너스 XP!']],
      camTip: '📷 폰을 옆/대각선 아래에 세우면 크런치 동작이 잘 잡혀요!',
      camFrame: '폰을 옆/대각선 아래에 세워요', camFrameSub: '누워서 상체를 말아 올리는 모습이 보이게!',
      countTip: '매트에 편히 누워 준비해 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    arms: {
      id: 'arms', emoji: '💪', name: '팔뚝·어깨 버닝', kicker: 'GAME 05 · 상체', type: 'arms', part: 'arms',
      desc: '사이드 레이즈·숄더 프레스 반복으로 어깨 보스 격파!', bossName: '어깨 보스', bossCol: '#3ea6ff', heroEmoji: '👾',
      place: '📺 TV 아래에 폰을 세워요 · 뒤로 2~3m, 양손이 화면 안에!',
      demo: 'arms', demoText: '양팔을 어깨 높이까지 옆으로! 머리 위까지 올리면 PERFECT!',
      rules: [['🟢', '팔 레이즈 완료할 때마다 보스 타격!'], ['💎', '머리 위 숄더 프레스 = PERFECT'], ['🎈', '휴식 세트엔 풍선/별 터뜨려 보너스 XP!']],
      camTip: '📷 뒤로 2~3m — 양손이 화면 안에 들어오게 서 주세요!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '양손이 화면 안에 들어오게 서 주세요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    back: {
      id: 'back', emoji: '🦅', name: '등 로우 & 슈퍼맨', kicker: 'GAME 06 · 상체', type: 'back', part: 'back',
      desc: '로우·W-레이즈 반복 → 등 불꽃 게이지 → 날개 점프!', bossName: '등 보스', bossCol: '#3ee08f', heroEmoji: '👾',
      place: '📺 TV 아래에 폰을 세워요 · 뒤로 2~3m, 상체와 양팔이 다 보이게!',
      demo: 'back', demoText: '양팔을 뒤로 당기는 로우! 넓게 펴 올리는 W-레이즈!',
      rules: [['🟢', '로우·W-레이즈 완료할 때마다 등 보스 타격!'], ['🦅', '3회마다 날개 점프 보너스!'], ['🎈', '휴식 세트엔 풍선/별 터뜨려 보너스 XP!']],
      camTip: '📷 뒤로 2~3m — 상체와 양팔이 화면 안에 들어오게 서 주세요!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '상체와 양팔이 화면 안에 들어오게 서 주세요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    cardio: {
      id: 'cardio', emoji: '⚡', name: '유산소 버닝', kicker: 'GAME 07 · 유산소', type: 'cardio', part: 'cardio',
      desc: '제자리 뛰기 · 슬로우 버피 · 버피 — 준비 화면에서 골라요!', bossName: '유산소 보스', bossCol: '#ffd166', heroEmoji: '👾',
      place: '📺 TV 아래에 폰을 세워요 · 뒤로 2~3m, 전신이 화면에 꽉! (버피는 넓게!)',
      demo: 'cardio', demoText: '종목을 고르면 그 동작을 반복! (제자리 뛰기 / 슬로우 버피 / 버피)',
      rules: [['🟢', '유산소 동작 완료할 때마다 보스 타격!'], ['🐢', '슬로우 버피는 층간소음 Zero!'], ['🎈', '휴식 세트엔 풍선/별 터뜨려 보너스 XP!']],
      camTip: '📷 뒤로 2~3m — 전신이 화면 안에 들어오게 서 주세요!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '전신이 화면 안에 들어오게 서 주세요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    relay3: {
      id: 'relay3', emoji: '⏱️', name: '3분 하체·코어 릴레이', kicker: 'BONUS · 하체·코어 풀코스', type: 'relay',
      relay: [{ type: 'squat' }, { type: 'lunge' }, { type: 'legraise' }], restDur: 10,
      desc: '스쿼트 → 런지(좌/우) → 레그레이즈 · 중간 휴식 보너스 🎈', bossName: '릴레이 보스', bossCol: '#9a8cff', heroEmoji: '👾',
      place: '📺 처음엔 TV 아래 2~3m · 레그레이즈 준비 때 매트 옆/대각선 아래로 옮겨요!',
      demo: 'relay', demoText: '스쿼트 → 런지(왼쪽→오른쪽) → 레그레이즈 순서로! 각 동작은 설정 횟수의 절반씩!',
      rules: [['🟢', '3개 스테이지 연속 도전!'], ['🎈', '스테이지 사이 휴식 보너스 풍선!'], ['🔥', '피버 게이지 100% = ×2!']],
      camTip: '📷 서서 하는 코스는 폰을 세워두고, 레그레이즈 준비 때 매트 옆/대각선 아래로 바꿔 주세요!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '서서 하는 코스예요 — 중간에 눕는 준비 시간이 있어요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    },
    relay5: {
      id: 'relay5', emoji: '⏱️', name: '5분 전신 풀코스', kicker: 'BONUS · 전신 풀코스', type: 'relay',
      relay: [{ type: 'squat' }, { type: 'lunge' }, { type: 'arms' }, { type: 'back' }, { type: 'legraise' }, { type: 'abs' }], restDur: 12,
      desc: '하체 → 런지 → 팔뚝·어깨 → 등 → 레그레이즈 → Abs!', bossName: '릴레이 보스', bossCol: '#9a8cff', heroEmoji: '👾',
      place: '📺 처음엔 TV 아래 2~3m · 레그레이즈 준비 때 매트 옆/대각선 아래로 옮겨요!',
      demo: 'relay', demoText: '하체 → 런지 → 팔뚝·어깨 → 등 → 레그레이즈 → Abs 순서!',
      rules: [['🟢', '6개 스테이지 전신 풀코스!'], ['🎈', '스테이지 사이 휴식 보너스 풍선!'], ['🔥', '피겨 게이지 100% = ×2!']],
      camTip: '📷 서서 하는 코스는 폰을 세워두고, 레그레이즈 준비 때 매트 옆/대각선 아래로 바꿔 주세요!',
      camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '전신 풀코스예요 — 중간에 눕는 준비 시간이 있어요',
      countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
    }
  };
  MODES.relay5.rules[2][1] = '피버 게이지 100% = ×2!';

  const RANKS = { squat: [5200, 3400, 1800], lunge: [5200, 3400, 1800], legraise: [5200, 3400, 1800], abs: [5200, 3400, 1800], arms: [5200, 3400, 1800], back: [5200, 3400, 1800], cardio: [5200, 3400, 1800], routine: [6000, 4000, 2200], relay3: [6000, 4000, 2200], relay5: [10000, 6800, 3800] };

  /* 종목별 반복 판정 설정 */
  const REP_CFG = {
    squat:   { up: 0.50, down: 0.20, perfect: 0.82, split: false, hold: '스쿼트' },
    lunge:   { up: 0.36, down: 0.18, perfect: 0.78, split: true, hold: '런지' },
    legraise:{ up: 0.50, down: 0.20, perfect: 0.85, split: false, hold: '다리 올리기' },
    abs:     { up: 0.52, down: 0.20, perfect: 0.85, split: false, hold: '크런치' },
    arms:    { up: 0.50, down: 0.24, perfect: 0.85, split: false, hold: '팔 레이즈' },
    back:    { up: 0.55, down: 0.24, perfect: 0.92, split: false, hold: '로우 / W-레이즈' },
    cardio:  { up: 0.45, down: 0.16, perfect: 0.78, split: false, hold: '유산소 동작' }
  };
  function repCfg(seg) {
    if (seg.type === 'cardio') {
      const sub = seg.sub || 'jump';
      if (sub === 'jump') return { up: 0.17, down: 0.06, perfect: 0.42 };
      if (sub === 'slow') return { up: 0.45, down: 0.16, perfect: 0.75 };
      return { up: 0.50, down: 0.16, perfect: 0.80 };
    }
    return REP_CFG[seg.type] || REP_CFG.squat;
  }
  MFA.Analyzer = Analyzer;

  function getMode(id) {
    if (id === 'routine') {
      const r = Profiles.todayRoutine();
      return {
        id: 'routine', emoji: '🔥', name: '오늘 추천 루틴', kicker: 'TODAY · 추천 루틴', type: 'relay', routine: true,
        relay: r.list, restDur: 10,
        desc: r.text, bossName: '루틴 보스', bossCol: '#ff9b4a', heroEmoji: '👾',
        place: '📺 TV 아래 2~3m로 시작 · 누우면 매트 옆/대각선 아래로 옮겨요!',
        demo: 'relay', demoText: r.text,
        rules: [['🔥', '오늘의 추천 3종목 연속!'], ['🎈', '중간 휴식 보너스 풍선!'], ['🔥', '피버 게이지 100% = ×2!']],
        camTip: '📷 추천 루틴은 스테이지 사이 휴식 보너스와 함께 자동으로 이어져요!',
        camFrame: '뒤로 2~3m 물러나 주세요', camFrameSub: '오늘의 추천 루틴 — 중간에 눕는 준비 시간이 있어요',
        countTip: '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
      };
    }
    return MODES[id] || null;
  }

  function buildSegments(modeId) {
    const info = getMode(modeId);
    if (!info || !info.type) return [];
    const reps = repsSetting(), sets = setsSetting();
    if (info.type === 'relay') {
      const per = Math.max(6, Math.round(reps / 2));
      const segs = [];
      let matPrep = false;
      info.relay.forEach((ex, i) => {
        if ((ex.type === 'legraise' || ex.type === 'abs') && !matPrep) {
          segs.push({ type: 'prep', dur: 6, label: '눕기 준비' });
          matPrep = true;
        }
        segs.push({ type: ex.type, sub: ex.sub || null, dur: 0, target: per, setIdx: i + 1, setTotal: info.relay.length, relayStage: true, label: getExName(ex.type, ex.sub) });
        if (i < info.relay.length - 1) {
          segs.push({ type: 'rest', dur: info.restDur || 10, nextLabel: getExName(info.relay[i + 1].type, info.relay[i + 1].sub) + ' ' + per + '회' });
        }
      });
      return segs;
    }
    const segs = [];
    for (let s = 1; s <= sets; s++) {
      const sub = info.id === 'cardio' ? cardioSub() : null;
      segs.push({ type: info.type, sub: sub, dur: 0, target: reps, setIdx: s, setTotal: sets, label: info.name });
      if (s < sets) segs.push({ type: 'rest', dur: REST_SECS, nextLabel: 'SET ' + (s + 1) + ' / ' + sets + ' · ' + info.name + ' ' + reps + '회' });
    }
    return segs;
  }
  function getExName(type, sub) {
    if (type === 'cardio') return sub === 'slow' ? '슬로우 버피' : sub === 'burpee' ? '버피' : '제자리 뛰기';
    const m = MODES[type];
    return m ? m.name : type;
  }

  /* ---------------------------------------------------------------- *
   * 5. 카메라 (후면 기본 · 렌즈 전환 · 최소 줌 · 쿼터 해상도)
   * ---------------------------------------------------------------- */
  const CAM_KEY = 'motion-fit-camera-device';
  const camCtl = {
    deviceId: null, devices: [],
    loadPref() { try { this.deviceId = localStorage.getItem(CAM_KEY) || null; } catch (e) { this.deviceId = null; } },
    savePref(id) { this.deviceId = id || null; try { if (id) localStorage.setItem(CAM_KEY, id); else localStorage.removeItem(CAM_KEY); } catch (e) { /* ignore */ } }
  };
  camCtl.loadPref();

  async function openStream(deviceId) {
    const base = { width: { ideal: 480, max: 640 }, height: { ideal: 360, max: 480 }, frameRate: { ideal: 24, max: 30 } };
    const tries = [];
    if (deviceId) tries.push({ audio: false, video: Object.assign({ deviceId: { exact: deviceId } }, base) });
    tries.push({ audio: false, video: Object.assign({ facingMode: { ideal: 'environment' } }, base) });  /* 후면 기본 */
    tries.push({ audio: false, video: Object.assign({ facingMode: 'environment' }, base) });
    tries.push({ audio: false, video: Object.assign({ facingMode: { ideal: 'user' } }, base) });
    tries.push({ audio: false, video: Object.assign({ facingMode: 'user' }, base) });
    tries.push({ audio: false, video: true });
    let lastErr = null;
    for (const c of tries) {
      try { return await navigator.mediaDevices.getUserMedia(c); } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('camera failed');
  }

  async function applyMinZoom(track) {
    try {
      if (!track || !track.getCapabilities) return;
      const caps = track.getCapabilities();
      if (caps && caps.zoom && typeof caps.zoom.min === 'number' && caps.zoom.min < 1) {
        await track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] });   /* 0.5x 초광각 지원 시 최소 줌 */
      }
    } catch (e) { /* 미지원 기기에서는 조용히 무시 */ }
  }

  async function refreshCameraList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      camCtl.devices = all.filter((d) => d.kind === 'videoinput');
    } catch (e) { camCtl.devices = []; }
    const sel = $('cam-device-select');
    if (sel) {
      let html = '<option value="">기본 (후면 카메라)</option>';
      camCtl.devices.forEach((d, i) => {
        const label = d.label || ('카메라 ' + (i + 1));
        const low = label.toLowerCase();
        let tag = '';
        if (/ultra|0\.5|초광각|광각|wide/.test(low)) tag = ' · 초광각/0.5x 후보';
        else if (/back|rear|후면|environment/.test(low)) tag = ' · 후면';
        else if (/front|user|전면|selfie/.test(low)) tag = ' · 전면';
        html += '<option value="' + esc(d.deviceId) + '">' + esc(label + tag) + '</option>';
      });
      sel.innerHTML = html;
      sel.value = camCtl.deviceId || '';
    }
  }

  /* ---------------------------------------------------------------- *
   * 6. 앱 상태 & 화면 전환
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
  const fxCanvas = { el: null, ctx: null, width: 0, height: 0 };
  let lastFrame = 0;

  const touchInput = { repHeld: false, holdStart: 0 };

  function resizeCanvas() {
    const stage = $('stage');
    if (!stage || !fxCanvas.el) return;
    const r = stage.getBoundingClientRect();
    if (r.width < 10) return;
    const dpr = comfortOn() ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.width * 9 / 16 * dpr);
    if (fxCanvas.el.width !== w || fxCanvas.el.height !== h) {
      fxCanvas.el.width = w; fxCanvas.el.height = h;
    }
    fxCanvas.width = w; fxCanvas.height = h;
    stage.style.setProperty('--k', (r.width / 1280).toFixed(4));
  }

  function hideAllScreens() {
    ['screen-home', 'screen-camera', 'screen-pause', 'screen-result', 'screen-exit', 'screen-fail', 'levelup-modal', 'profile-modal', 'weight-modal', 'screen-battle-setup', 'battle-wrap', 'battle-pause', 'battle-exit', 'screen-battle-result'].forEach((id) => {
      const el = $(id); if (el) el.classList.add('hidden');
    });
  }

  function applyComfortClass() {
    const cf = comfortOn();
    setClass(document.body, 'mirror-on', mirrorOn());
    const st = $('stage'); if (st) st.classList.toggle('cf-lite', cf);
    applyOverlayClass();
    const cb = $('btn-comfort'); setText(cb, cf ? '⚡ TV 쾌적 모드 ON' : '⚡ TV 쾌적 모드 OFF'); setClass(cb, 'on', cf);
    const cc = $('btn-cam-comfort'); setText(cc, cf ? '⚡ TV 쾌적 모드 ON' : '⚡ TV 쾌적 모드 OFF'); setClass(cc, 'on', cf);
    const cb2 = $('btn-bs-comfort'); if (cb2) { setText(cb2, cf ? '⚡ TV 쾌적 모드 ON' : '⚡ TV 쾌적 모드 OFF'); setClass(cb2, 'on', cf); }
    setClass($('btn-hud-comfort'), 'on', cf);
    const mbtn = $('btn-cam-mirror'); setText(mbtn, mirrorOn() ? '↔️ 거울 반전 ON' : '↔️ 거울 반전 OFF'); setClass(mbtn, 'on', mirrorOn());
    setClass($('btn-hud-mirror'), 'on', mirrorOn());
  }
  function applyOverlayClass() {
    const sf = Profiles.settings();
    const on = (sf.overlay !== false) && !comfortOn();
    const st = $('stage');
    if (st) st.classList.toggle('video-off', !on);
    const b = $('btn-overlay');
    if (b) { b.textContent = on ? '🪞' : '🚫'; b.title = on ? '카메라 오버레이 끄기' : '카메라 오버레이 켜기'; }
  }

  function updateFullscreenLabels() {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const txt = on ? '⛶ 전체화면 끄기' : '⛶ 전체화면';
    setText($('btn-fullscreen-home'), txt);
    setText($('btn-fullscreen-cam'), txt);
    setText($('btn-fullscreen-bs'), txt);
    const bf = $('btn-battle-fullscreen'); if (bf) setText(bf, txt);
    const hf = $('btn-fullscreen-hud'); if (hf) setText(hf, on ? '🗗' : '⛶');
    const supported = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    ['btn-fullscreen-home', 'btn-fullscreen-cam', 'btn-fullscreen-bs', 'btn-fullscreen-hud', 'btn-battle-fullscreen'].forEach((id) => {
      const b = $(id); if (b) b.classList.toggle('hidden', !supported);
    });
  }
  function toggleFullscreen() {
    const d = document;
    if (!(d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen)) return;
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      (d.exitFullscreen || d.webkitExitFullscreen || function () {}).call(d);
    } else {
      const el = d.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      try {
        const p = req.call(el);
        if (p && p.then) p.then(() => {
          try { if (screen.orientation && screen.orientation.lock) { const q = screen.orientation.lock('landscape'); if (q && q.catch) q.catch(() => {}); } } catch (e) { /* ignore */ }
        }).catch(() => {});
      } catch (e) { /* ignore */ }
    }
  }

  function refreshHome() {
    const P = Profiles;
    const p = P.active();
    const info = P.levelInfo(p.xp);
    const st = P.stageOf(info.level);
    const sf = P.settings();
    P.renderFamilyBar();

    setText($('cp-name'), p.name);
    setText($('cp-lvnum'), 'LV.' + info.level);
    setText($('cp-lv'), st.emoji + ' ' + st.name);
    setText($('cp-gear'), '착용: ' + st.gear);
    const homeAv = $('home-avatar'); if (homeAv) homeAv.dataset.pid = p.id;
    const bar = $('home-xp-fill');
    if (st.next) {
      const rem = Math.max(0, st.nextStageXp - p.xp);
      const stageStart = P.xpTotalForLevel(st.min);
      const span = Math.max(1, st.nextStageXp - stageStart);
      const prog = clamp((p.xp - stageStart) / span, 0, 1);
      setText($('home-xp-txt'), '다음 진화 ' + st.next.emoji + ' ' + st.next.name + ' (LV.' + st.nextLevel + ')까지 ' + rem + ' XP · ' + info.into + '/' + info.need);
      if (bar) bar.style.width = (prog * 100).toFixed(1) + '%';
    } else {
      setText($('home-xp-txt'), '최고 단계 달성! 👑 챔피언 마스터 · ' + info.into + '/' + info.need + ' XP');
      if (bar) bar.style.width = '100%';
    }
    P.renderMissions();
    P.renderWeightWidget();

    const streak = P.streakOf(p);
    setText($('stat-streak'), streak > 0 ? '🔥 ' + streak + '일' : '🔥 0일');
    setText($('stat-plays'), fmt(p.totalPlays) + '회');
    const mins = p.totalSeconds >= 60 ? Math.round(p.totalSeconds / 60) : (p.totalSeconds > 0 ? 1 : 0);
    setText($('stat-minutes'), fmt(mins) + '분');
    setText($('stat-battle'), p.battleWins + '승 ' + p.battleLosses + '패');
    for (const m of P.MODE_KEYS) {
      setText($('best-' + m), '최고 ' + fmt(Number(p.bestScores[m]) || 0) + '점');
    }
    /* 토글 표시 */
    setText($('btn-bgm'), sf.bgm ? '🎵 BGM 켜짐' : '🔇 BGM 꺼짐'); setClass($('btn-bgm'), 'on', !!sf.bgm);
    setText($('btn-sfx'), sf.sfx ? '🔔 효과음 켜짐' : '🔇 효과음 꺼짐'); setClass($('btn-sfx'), 'on', !!sf.sfx);
    setText($('btn-hud-bgm'), sf.bgm ? '🎵' : '🔇');
    setText($('btn-hud-sfx'), sf.sfx ? '🔔' : '🔕');
    const heartsChip = $('btn-cam-hearts');
    const inf = sf.heartsMode !== 'challenge';
    setText(heartsChip, inf ? '♾️ 무한 하트 모드 (기본)' : '❤️ 하트 3개 도전 모드');
    setClass(heartsChip, 'on', inf);
    applyComfortClass();
    updateFullscreenLabels();
    if (MFA.Avatar) MFA.Avatar.refreshAnimations();
  }

  /* ---------- 홈 / 카메라 전환 ---------- */
  function goHome() {
    stopCamera();
    if (MFA.Battle && MFA.Battle.isActive && MFA.Battle.isActive()) MFA.Battle.close();
    Sound.stopBgm();
    Sound.setFever(false);
    Sound.setBattle(false);
    state.screen = 'home';
    state.paused = false; state.finished = false; state.countdown = null;
    state.modeId = null;
    game = null;
    $('playwrap').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('countdown').classList.add('hidden');
    $('stage-banner').classList.add('hidden');
    $('touchpad').classList.add('hidden');
    $('screen-exit').classList.add('hidden');
    $('screen-fail').classList.add('hidden');
    $('levelup-modal').classList.add('hidden');
    hideAllScreens();
    $('screen-home').classList.remove('hidden');
    refreshHome();
  }

  function getGuideInfo(modeId) {
    const info = getMode(modeId);
    if (!info) return null;
    return info;
  }

  function diagramTV() {
    return '<svg viewBox="0 0 220 120" class="cd-svg" aria-hidden="true">' +
      '<rect x="52" y="6" width="116" height="60" rx="8" fill="#0d1a33" stroke="#3ef0d0" stroke-width="3"/>' +
      '<text x="110" y="44" text-anchor="middle" font-size="20" fill="#eaf7ff" font-weight="900">TV</text>' +
      '<rect x="96" y="82" width="28" height="26" rx="5" fill="#17305a" stroke="#ffc14d" stroke-width="3"/>' +
      '<circle cx="110" cy="94" r="4.5" fill="#ffc14d"/>' +
      '<text x="110" y="119" text-anchor="middle" font-size="10.5" fill="#93a7c4">폰 세우기</text>' +
      '<path d="M148 100 Q168 94 184 96" fill="none" stroke="#3ef0d0" stroke-width="2" stroke-dasharray="4 4"/>' +
      '<text x="176" y="87" text-anchor="middle" font-size="11" fill="#3ef0d0" font-weight="800">2~3m</text>' +
      '<circle cx="200" cy="80" r="7" fill="#eaf7ff"/><path d="M200 88v18M190 94l10-4 10 4M200 106l-7 11M200 106l7 11" stroke="#eaf7ff" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '</svg>';
  }
  function diagramMat() {
    return '<svg viewBox="0 0 220 120" class="cd-svg" aria-hidden="true">' +
      '<rect x="24" y="86" width="128" height="20" rx="9" fill="#1b2a55" stroke="#9a8cff" stroke-width="3"/>' +
      '<circle cx="48" cy="80" r="10" fill="#eaf7ff"/><path d="M60 80h52l22 -14" stroke="#3ef0d0" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      '<path d="M60 80l22 -16" stroke="#ffc14d" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      '<rect x="152" y="32" width="28" height="44" rx="6" transform="rotate(24 166 54)" fill="#17305a" stroke="#ffc14d" stroke-width="3"/>' +
      '<text x="164" y="112" text-anchor="middle" font-size="10.5" fill="#93a7c4">매트 옆 · 대각선 아래</text>' +
      '</svg>';
  }

  function renderGuideSteps(info) {
    setText($('guide-place-text'), info.place || '');
    const demo = $('guide-demo');
    if (demo) {
      let demoKind = info.demo || info.id;
      if (info.id === 'cardio') demoKind = 'cardio';
      demo.dataset.demo = demoKind;
    }
    let demoText = info.demoText || '';
    if (info.id === 'cardio') {
      const sub = cardioSub();
      demoText = sub === 'slow' ? '🐢 슬로우 버피: 서기 → 앉아 손 짚기 → 한 발씩 뒤로/복귀 → 일어나기!'
        : sub === 'burpee' ? '⚡ 버피: 서기 → 엎드려 플랭크 → 돌아와 점프/만세!'
        : '🏃 제자리 뛰기: 무릎/골반 리듬 있게 바운스! (양팔 쭉 뻗으면 굿)';
      setText($('guide-title'), info.name + ' · ' + getExName('cardio', sub));
      const d = $('guide-demo');
      if (d) d.dataset.demo = sub === 'slow' ? 'burpee' : 'cardio';
    }
    setText($('guide-demo-text'), demoText);
    const rulesEl = $('guide-rules');
    if (rulesEl) rulesEl.innerHTML = (info.rules || []).map((r) => '<span class="gr-rule"><b>' + r[0] + '</b>' + r[1] + '</span>').join('');
    const dg = $('cam-diagram');
    if (dg) dg.innerHTML = info.mat ? diagramMat() : diagramTV();
    const gp = $('guide-player');
    if (gp) { const gav = gp.querySelector('canvas'); if (gav) gav.dataset.pid = Profiles.activeId(); }
    setText($('guide-player-name'), Profiles.active().name);
    /* 설정 칩 상태 */
    const sf = Profiles.settings();
    document.querySelectorAll('#reps-chips .chip').forEach((b) => b.classList.toggle('on', Number(b.dataset.reps) === sf.reps));
    document.querySelectorAll('#sets-chips .chip').forEach((b) => b.classList.toggle('on', Number(b.dataset.sets) === sf.sets));
    document.querySelectorAll('#cardio-chips-group .chip').forEach((b) => b.classList.toggle('on', b.dataset.cardio === sf.cardioSub));
    const cchips = $('cardio-chips');
    if (cchips) cchips.style.display = (info.id === 'cardio' || info.id === 'routine') ? '' : 'none';
    updateSetSummary(info);
    if (MFA.Avatar) MFA.Avatar.refreshAnimations();
  }
  function updateSetSummary(info) {
    const sf = Profiles.settings();
    let txt;
    if (info.type === 'relay') {
      const per = Math.max(6, Math.round(sf.reps / 2));
      const names = info.relay.map((x) => getExName(x.type, x.sub)).join(' → ');
      txt = '릴레이: 각 동작 ' + per + '회 (목표 ' + sf.reps + '회의 절반) · 휴식 보너스 ' + (info.restDur || 10) + '초 · ' + names;
    } else {
      txt = sf.reps + '회 × ' + sf.sets + '세트 · 세트 사이 휴식 보너스 ' + REST_SECS + '초 · 10초 준비 카운트다운';
    }
    setText($('cam-set-sum'), txt);
  }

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
    const info = getGuideInfo(modeId);
    if (!info) return;
    stopCamera();
    hideAllScreens();
    $('playwrap').classList.add('hidden');
    $('screen-exit').classList.add('hidden');
    $('screen-fail').classList.add('hidden');
    $('levelup-modal').classList.add('hidden');
    Sound.ensure();
    state.modeId = modeId;
    state.screen = 'camera';
    state.finished = false; state.paused = false; state.countdown = null;
    $('screen-camera').classList.remove('hidden');
    $('playwrap').classList.remove('hidden');   /* 카메라 파이프라인용(숨김 상태로 유지) */
    $('hud').classList.add('hidden');
    $('countdown').classList.add('hidden');
    $('stage-banner').classList.add('hidden');
    $('touchpad').classList.add('hidden');
    $('playwrap').classList.remove('has-touchpad');
    $('guide-emoji').textContent = info.emoji;
    $('guide-kicker').textContent = info.kicker;
    $('guide-title').textContent = info.name;
    $('guide-cam-tip').textContent = info.camTip;
    $('cam-frame-text').innerHTML = info.camFrame + '<br><small>' + info.camFrameSub + '</small>';
    $('cam-error').classList.add('hidden');
    $('cam-error').textContent = '';
    $('btn-cam-on').classList.remove('hidden');
    $('btn-cam-start').classList.add('hidden');
    renderGuideSteps(info);
    applyComfortClass();
    refreshCameraList();
    setGuideBadge('카메라 대기 중', '');
    updateGuideStatus();
    refreshHome();
  }

  function camFail(msg) {
    state.useCamera = false;
    const errEl = $('cam-error');
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    setGuideBadge('🔴 카메라를 쓸 수 없어요', 'err');
    $('btn-cam-start').classList.add('hidden');
    $('btn-cam-on').classList.remove('hidden');
  }

  async function startCamera(deviceId) {
    setGuideBadge('카메라 권한을 요청하는 중...', '');
    $('cam-error').classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camFail('이 브라우저에서는 카메라를 사용할 수 없어요. 터치·키보드로 플레이해 주세요.');
      return false;
    }
    stopCamera();
    let stream = null, err = null;
    try {
      stream = await openStream(deviceId || camCtl.deviceId);
    } catch (e1) { err = e1; }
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
    const track = stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
    applyMinZoom(track);   /* 지원 시 0.5x 최소 줌 */
    try {
      const s = track && track.getSettings ? track.getSettings() : {};
      if (s && s.deviceId) { camCtl.savePref(s.deviceId); const sel = $('cam-device-select'); if (sel) sel.value = s.deviceId; }
    } catch (e) { /* ignore */ }
    const cam = $('cam'), guide = $('cam-guide');
    cam.srcObject = stream; guide.srcObject = stream;
    try { await cam.play(); } catch (e) { /* ignore */ }
    try { await guide.play(); } catch (e) { /* ignore */ }
    state.useCamera = true;
    state.engine = new MotionEngine(cam);
    state.engine.onChange = function () { updateGuideStatus(); };
    state.engine.start();
    $('btn-cam-on').classList.add('hidden');
    $('btn-cam-start').classList.remove('hidden');
    $('cam-error').classList.add('hidden');
    updateGuideStatus();
    refreshCameraList();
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
   * 7. 게임 생성 · 세그먼트 진행
   * ---------------------------------------------------------------- */
  function createGame(modeId) {
    const segs = buildSegments(modeId);
    const total = segs.reduce((a, s) => a + (s.target || 0), 0);
    const info = getMode(modeId);
    const totalSafe = Math.max(1, total);
    return {
      modeId: modeId, segs: segs, segIdx: 0, segT: 0, elapsed: 0,
      score: 0, combo: 0, maxCombo: 0, fever: 0, feverGauge: 0, feverMax: 6,
      target: (segs[0] && segs[0].target) || 0, reps: 0, setIdx: (segs[0] && segs[0].setIdx) || 1, setTotal: (segs[0] && segs[0].setTotal) || 1,
      totalTarget: total, totalRepsDone: 0,
      lunge: { phase: 'left', leftTarget: 10, rightTarget: 10, leftDone: 0, rightDone: 0, transT: 0 },
      rep: { up: false, peak: 0, vis: 0, fdHold: 0, cool: 0, twistCd: 0, lastTwist: 0, touchTwist: 0, touchHeld: false },
      balloons: [], balloonSpawnT: 0.4, restT: 0, restTicked: 0, restPops: 0,
      boss: { hp: totalSafe, maxHp: totalSafe, x: 800, y: 470, r: 90, hitFlash: 0, dieT: 0, enraged: false, name: (info && info.bossName) || '보스', col: (info && info.bossCol) || '#9a8cff', emoji: (info && info.heroEmoji) || '👾' }, blasts: [], particles: [], popups: [],
      avatFx: { punchL: 0, punchR: 0, armL: 0, armR: 0, lunge: 0, twist: 0, row: 0, wing: 0, wingFx: 0, crunch: 0, hurt: 0 },
      stats: { perfect: 0, great: 0, reps: 0, twists: 0, wingJumps: 0, restPops: 0, coins: 0 },
      coachStats: { counts: {}, ticks: 0, depths: [], raises: [], lungeVals: [], crunchVals: [], armVals: [], backVals: [], jumps: [] },
      partsSet: {}, finished: false, victory: false, endT: null,
      flash: 0, flashColor: '#3ef0d0', shake: 0,
      metrics: null, coachShown: { state: null, text: '' }, coachShownT: 0, coachTick: 0, coachNoteUntil: 0,
      analyzer: new Analyzer(), titleCard: null, sawPose: false, sawDiff: false, usedTouch: !state.useCamera,
      infinite: Profiles.settings().heartsMode !== 'challenge',
      hearts: 3, maxHearts: 3, hurtFlash: 0,
      bossMaxHp: totalSafe, bossInfo: info,
      wingCombo: 0
    };
  }

  function makeBoss(g) {
    const info = g.bossInfo || {};
    return { hp: g.bossMaxHp, maxHp: g.bossMaxHp, x: 800, y: 470, r: 90, hitFlash: 0, dieT: 0, enraged: false, name: info.bossName || '보스', col: info.bossCol || '#9a8cff', emoji: info.heroEmoji || '👾' };
  }

  function curSeg(g) { return g.segs[Math.min(g.segIdx, g.segs.length - 1)]; }

  function onSegmentEnter(seg) {
    const g = game;
    g.segT = 0;
    g.reps = 0;
    g.target = seg.target || 0;
    g.balloons = [];
    g.restT = seg.type === 'rest' ? seg.dur : 0;
    g.restTicked = 0;
    g.rep = { up: false, peak: 0, vis: 0, fdHold: 0, cool: 0, twistCd: 0, lastTwist: 0, touchTwist: 0, touchHeld: false };
    g.avatFx = { punchL: 0, punchR: 0, armL: 0, armR: 0, lunge: 0, twist: 0, row: 0, wing: 0, wingFx: 0, crunch: 0, hurt: 0 };
    touchInput.repHeld = false; touchInput.holdStart = 0;
    if (seg.setIdx) g.setIdx = seg.setIdx;
    if (seg.setTotal) g.setTotal = seg.setTotal;
    if (seg.type === 'lunge') {
      const tgt = seg.target || repsSetting();
      g.lunge = { phase: 'left', leftTarget: Math.ceil(tgt / 2), rightTarget: Math.floor(tgt / 2), leftDone: 0, rightDone: 0, transT: 0 };
    } else {
      g.lunge = { phase: 'left', leftTarget: 0, rightTarget: 0, leftDone: 0, rightDone: 0, transT: 0 };
    }
    g.coachShown = { state: null, text: '' }; g.coachShownT = 0;
    if (seg.type === 'rest') {
      g.balloonSpawnT = 0.35;
      renderTouchpad('rest');
    } else if (seg.type === 'prep') {
      g.analyzer.beginCalibration('legraise');
      renderTouchpad('hidden');
    } else {
      g.analyzer.setMode(seg.type);
      g.analyzer.cardioSub = seg.sub || 'jump';
      const part = MODE_PART[seg.type]; if (part) g.partsSet[part] = true;
      renderTouchpad(seg.type === 'lunge' ? 'lunge-left' : seg.type);
    }
    updateBannerDom(g, seg);
  }

  function nextSegment() {
    const g = game; if (!g) return;
    const prev = g.segs[g.segIdx];
    if (prev && prev.type === 'prep') g.analyzer.finalizeCalibration();
    g.segIdx += 1;
    g.segT = 0;
    if (g.segIdx >= g.segs.length) { finishRound(g.victory ? 'victory' : 'time'); return; }
    const seg = g.segs[g.segIdx];
    onSegmentEnter(seg);
    if (seg.type !== 'rest' && seg.type !== 'prep') {
      const totalStages = g.segs.filter((s) => s.type !== 'rest' && s.type !== 'prep').length;
      const stageIdx = g.segs.slice(0, g.segIdx + 1).filter((s) => s.type !== 'rest' && s.type !== 'prep').length;
      const kicker = seg.relayStage ? 'STAGE ' + stageIdx + ' / ' + totalStages : 'SET ' + seg.setIdx + ' / ' + seg.setTotal;
      g.titleCard = { t: 1.2, dur: 1.2, kicker: kicker, title: seg.type === 'cardio' ? getExName('cardio', seg.sub) : seg.label, sub: (seg.target || 0) + '회 · 내 페이스로!' };
      Sound.stage();
    } else if (seg.type === 'rest') {
      Sound.tone ? Sound.tone() : Sound.cue();
    }
  }

  function totalRepsDone(g) { return g.totalRepsDone || 0; }

  /* ---------------------------------------------------------------- *
   * 8. 점수 · 피버 · 보스 · 반복 완료
   * ---------------------------------------------------------------- */
  function addScore(base, x, y, label, color) {
    const g = game; if (!g) return 0;
    const mult = g.fever > 0 ? 2 : 1;
    const pts = Math.round(base * mult);
    g.score += pts;
    g.popups.push({
      x: x, y: y,
      text: (label ? label + ' ' : '') + '+' + pts + (mult > 1 ? ' ×2' : ''),
      life: 0.95, max: 0.95, color: color || '#eaf7ff', size: base >= 120 ? 44 : 36
    });
    if (g.fever <= 0) {
      g.feverGauge = clamp(g.feverGauge + (base >= 120 ? 14 : base >= 80 ? 11 : 7), 0, 100);
    }
    maybeFever(g);
    return pts;
  }
  function popup(text, x, y, color, size) {
    const g = game; if (!g) return;
    g.popups.push({ x: x, y: y, text: text, life: 1.1, max: 1.1, color: color || '#eaf7ff', size: size || 42 });
  }
  function burst(x, y, color, n) {
    const g = game; if (!g) return;
    const cap = comfortOn() ? 12 : 22;
    n = Math.min(n || 10, cap);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), sp = rand(110, 460);
      g.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100, life: rand(0.3, 0.7), max: 0.7, color: color, size: rand(4, 10) });
    }
  }
  function flash(color, a) {
    const g = game; if (!g) return;
    g.flashColor = color || '#3ef0d0';
    g.flash = Math.max(g.flash, a == null ? 0.18 : a);
  }
  function maybeFever(g) {
    if (g.fever > 0) return;
    if (g.feverGauge >= 100) {
      g.feverGauge = 0;
      g.fever = g.feverMax || 6;
      Sound.fever();
      if (Sound.setFever) Sound.setFever(true);
      popup('🔥 FEVER ×2!', VW / 2, 250, '#ffc14d', 62);
      flash('#ffc14d', 0.2);
      burst(VW / 2, 250, '#ffc14d', 20);
    }
  }
  function hurtPlayer(n, x, y, msg) {
    /* v2 반복 세트 구조에서는 떨어지는 장애물이 없어 보통 호출되지 않음 (호환용) */
    const g = game; if (!g) return;
    g.combo = 0;
    g.feverGauge = Math.max(0, g.feverGauge - 25);
    if (g.fever > 0) { g.fever = 0; if (Sound.setFever) Sound.setFever(false); }
    g.hurtFlash = 0.5;
    popup(msg || '아야!', x, y, '#ff8f9d', 44);
    burst(x, y, '#ff6b7d', 12);
    flash('#ff6b7d', 0.22);
    g.shake = 10;
    Sound.hurt();
    if (!g.infinite) {
      g.hearts = Math.max(0, g.hearts - n);
    }
  }
  function completeRep(g, type, peak) {
    const seg = curSeg(g);
    const m = g.metrics;
    const isPose = !!(m && m.pose);
    const isDiff = !!(m && m.diff);
    g.rep.cool = 0.18;
    if (type === 'lunge') {
      if (g.lunge.phase === 'left') g.lunge.leftDone += 1;
      else if (g.lunge.phase === 'right') g.lunge.rightDone += 1;
      else return;
    }
    g.reps += 1;
    g.totalRepsDone += 1;
    const cfg = repCfg(seg);
    const peakEff = (isPose || isDiff) ? peak : Math.min(peak, 0.68);
    const perfect = peakEff >= cfg.perfect;
    if (perfect) g.stats.perfect += 1; else g.stats.great += 1;
    g.stats.reps += 1;
    g.combo += 1;
    g.maxCombo = Math.max(g.maxCombo, g.combo);
    maybeFever(g);
    const base = perfect ? 150 : 100;
    addScore(base, 800, 545, perfect ? '💎 PERFECT!' : '💪 굿!', perfect ? '#ffc14d' : '#3ef0d0');
    /* 아바타 ↔ 보스 사이 에너지 폭발 연출 */
    g.blasts.push({ t: 0, dur: 0.26, x: 800, y: 600, tx: 800, ty: 440 });
    g.avatFx.punchL = 0.26; g.avatFx.punchR = 0.26;
    if (type === 'abs') g.avatFx.crunch = 0.28;
    if (type === 'lunge') g.avatFx.lunge = 0.28 * (g.lunge.phase === 'left' ? -1 : 1);
    if (type === 'cardio') g.avatFx.armL = 0.26, g.avatFx.armR = 0.26;
    burst(800, 600, perfect ? '#ffc14d' : '#3ef0d0', perfect ? 12 : 8);
    Sound.squatGood(perfect);
    if (perfect) flash('#3ef0d0', 0.1);
    g.shake = Math.max(g.shake, 3);
    /* 등 모드: 3회마다 날개 점프 보너스 */
    if (type === 'back') {
      g.wingCombo += 1;
      if (g.wingCombo >= 3) {
        g.wingCombo = 0;
        g.stats.wingJumps += 1;
        addScore(150, 800, 470, '🦅 날개 점프!', '#ffc14d');
        g.avatFx.wingFx = 1; g.avatFx.wing = 0.5;
        burst(800, 500, '#3ee08f', 14);
        Sound.wing();
      }
    }
    damageBoss(g, 1);
    if (g.endT != null) return;
    checkSetProgress(g);
  }
  function damageBoss(g, dmg) {
    const B = g.boss; if (!B || B.hp <= 0) return;
    B.hp = Math.max(0, B.hp - dmg);
    B.hitFlash = 0.28;
    if (B.hp <= 0 && g.endT == null) {
      g.victory = true;
      g.endT = 1.7;
      g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo);
      popup('💥 보스 격파!!', 800, 410, '#ffc14d', 74);
      burst(800, 470, '#ffc14d', 30);
      burst(800, 470, '#3ef0d0', 24);
      burst(800, 470, '#ff6b7d', 20);
      flash('#ffc14d', 0.28);
      g.shake = 20;
      Sound.fanfare();
    }
  }
  function checkSetProgress(g) {
    const seg = curSeg(g);
    if (g.endT != null) return;
    if (seg.type === 'lunge') {
      const L = g.lunge;
      if (L.phase === 'left' && L.leftDone >= L.leftTarget) {
        if (L.rightTarget <= 0) { completeSet(g); return; }
        L.phase = 'trans'; L.transT = LUNGE_TRANS;
        Sound.cue();
        popup('⬅ 왼쪽 완료! 오른쪽 준비 ' + LUNGE_TRANS.toFixed(1) + '초!', 800, 560, '#ffc14d', 52);
        renderTouchpad('lunge-trans');
      } else if (L.phase === 'right' && L.rightDone >= L.rightTarget) {
        completeSet(g);
      }
      return;
    }
    if (g.reps >= g.target) completeSet(g);
  }
  function completeSet(g) {
    if (g.endT != null) return;
    if (g.segIdx >= g.segs.length - 1) {
      /* 마지막 세트였는데 보스 HP가 남아있으면 보스 격파 처리 */
      if (g.boss && g.boss.hp > 0) damageBoss(g, g.boss.hp);
      if (g.endT == null) { g.victory = true; g.endT = 1.5; }
      return;
    }
    nextSegment();
  }
  function triggerTwist(dir) {
    const g = game; if (!g) return;
    const seg = curSeg(g);
    if (!seg || seg.type !== 'abs') return;
    g.rep.touchTwist = dir;
  }
  function twistHit(g, dir) {
    const R = g.rep;
    if (R.twistCd > 0) return;
    R.twistCd = 0.5;
    g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); maybeFever(g);
    addScore(30, 800 + dir * 150, 560, dir < 0 ? '↔️ 왼쪽 트위스트!' : '↔️ 오른쪽 트위스트!', '#ffc14d');
    g.stats.twists += 1;
    if (g.boss && g.boss.hp > 0) {
      g.boss.hp = Math.max(0, g.boss.hp - 0.5);
      g.boss.hitFlash = 0.2;
      popup('-0.5', g.boss.x + rand(-50, 50), g.boss.y - 40, '#ff9aa6', 34);
      if (g.boss.hp <= 0 && g.endT == null) damageBoss(g, 0.01);
    }
    burst(800 + dir * 150, 640, '#ffc14d', 8);
    Sound.pop();
    g.avatFx.twist = 0.3 * dir;
  }

  /* ---------------------------------------------------------------- *
   * 9. 입력 → 지표
   * ---------------------------------------------------------------- */
  function getMetrics(dt) {
    const g = game;
    const m = {
      pose: false, diff: null,
      depth: 0, jumpH: 0, hipDrop: 0, torsoLean: 0, shoulderTilt: 0, kneeTilt: 0,
      lungeSide: null, lungeScore: 0, lungeActive: false,
      legRaise: 0, dRaise: 0, kneeBent: false,
      crunch: 0, dCrunch: 0, twist: 0, armRaiseL: 0, armRaiseR: 0, handSpeed: 0,
      wing: 0, row: 0, shoulderShrug: 0, handTilt: 0,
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
      if (d.energy > 0.004) m.bodyX = d.cxN;
      g.sawDiff = true;
    }
    return m;
  }

  function repRawVis(type, seg, m, dt) {
    const g = game, R = g.rep;
    if (touchInput.repHeld) { R.touchHeld = true; R.vis = Math.max(R.vis, 0.85); return R.vis; }
    if (R.touchHeld) { R.touchHeld = false; R.vis = 0; return 0; }   /* 터치/키보드 뗀 순간 바로 반복 판정 */
    let raw = 0;
    if (m.pose) {
      if (type === 'squat') raw = m.depth;
      else if (type === 'lunge') raw = (m.lungeSide === g.lunge.phase) ? m.lungeScore : 0;
      else if (type === 'legraise') raw = m.legRaise;
      else if (type === 'abs') raw = m.crunch;
      else if (type === 'arms') raw = (m.armRaiseL + m.armRaiseR) / 2;
      else if (type === 'back') raw = Math.max(m.row || 0, m.wing || 0);
      else if (type === 'cardio') {
        const sub = seg.sub || 'jump';
        raw = sub === 'jump' ? Math.max(m.jumpH || 0, (m.armRaiseL + m.armRaiseR) / 2 > 0.75 ? 0.22 : 0) : m.depth;
      }
    } else if (m.diff) {
      const kind = SEG_FD[type] || 'energy';
      let sensor = m.diff.energy, upT = 0.011, lowT = 0.0045;
      if (kind === 'bottom') { sensor = m.diff.bottomDensity; upT = 0.008; lowT = 0.0038; }
      else if (kind === 'top') { sensor = m.diff.topDensity; upT = 0.007; lowT = 0.0032; }
      else if (kind === 'both') { sensor = m.diff.topDensity + m.diff.bottomDensity; upT = 0.014; lowT = 0.006; }
      if (sensor > upT) R.fdHold = Math.min(1, R.fdHold + dt * 2.8);
      else if (sensor < lowT) R.fdHold = Math.max(0, R.fdHold - dt * 3.0);
      raw = R.fdHold;
    }
    raw = clamp(raw, 0, 1.4);
    R.vis += (raw - R.vis) * Math.min(1, dt * 16);
    return R.vis;
  }

  /* ---------------------------------------------------------------- *
   * 10. 스테이션 업데이트
   * ---------------------------------------------------------------- */
  function spawnBalloon(g) {
    const r = rand(62, 82);
    const x = rand(180, VW - 180), y = rand(240, 660);
    const kind = Math.random() < 0.3 ? 'star' : 'balloon';
    g.balloons.push({
      kind: kind, x: x, y: y, r: kind === 'star' ? r * 0.85 : r,
      vx: rand(-28, 28), vy: rand(-20, -6), age: 0, life: rand(3.6, 4.8), dead: false,
      phase: rand(0, TAU), bg: pick(['#3ef0d0', '#ff6b7d', '#ffc14d', '#9a8cff', '#3ee08f'])
    });
  }
  function popBalloon(b, by) {
    const g = game; if (!g || b.dead) return;
    b.dead = true;
    g.restPops += 1; g.stats.restPops += 1;
    const base = b.kind === 'star' ? 100 : 60;
    const mult = g.fever > 0 ? 2 : 1;
    const pts = base * mult;
    g.score += pts;
    g.popups.push({ x: b.x, y: b.y - 10, text: (b.kind === 'star' ? '⭐ ' : '🎈 ') + '+' + pts + ' (보너스 XP +' + (b.kind === 'star' ? 12 : 8) + ')', life: 1.0, max: 1.0, color: b.kind === 'star' ? '#ffc14d' : '#3ef0d0', size: 36 });
    for (let i = 0; i < (comfortOn() ? 6 : 12); i++) {
      const a = rand(0, TAU), sp = rand(90, 340);
      g.particles.push({ x: b.x, y: b.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.3, 0.6), max: 0.6, color: b.bg, size: rand(4, 9) });
    }
    Sound.pop();
    if (by === 'L') g.avatFx.armL = 0.3; else if (by === 'R') g.avatFx.armR = 0.3;
    else { g.avatFx.armL = 0.3; g.avatFx.armR = 0.3; }
  }
  function popNearestBalloon(side) {
    const g = game; if (!g || !g.balloons.length) return;
    const live = g.balloons.filter((b) => !b.dead);
    if (!live.length) return;
    let pool = live;
    if (side === 'L') pool = live.filter((b) => b.x < VW / 2);
    else if (side === 'R') pool = live.filter((b) => b.x >= VW / 2);
    if (!pool.length) pool = live;
    pool.sort((a, b) => b.age - a.age);
    popBalloon(pool[0], side === 'T' ? 'motion' : side);
  }

  function updateRestStation(dt, m, seg) {
    const g = game;
    g.restT -= dt;
    const rem = Math.ceil(Math.max(0, g.restT));
    if (g.restT <= 3.05 && g.restT > 0 && g.restTicked !== rem) {
      g.restTicked = rem;
      Sound.countdown();
    }
    g.balloonSpawnT -= dt;
    if (g.balloonSpawnT <= 0 && g.balloons.filter((b) => !b.dead).length < 4) {
      g.balloonSpawnT = rand(0.5, 0.85);
      spawnBalloon(g);
    }
    const eng = state.engine;
    const smap = (eng && eng.smap) ? eng.smap : { ox: 0, oy: 0, dw: VW, dh: VH };
    for (const b of g.balloons) {
      b.age += dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < 110 || b.x > VW - 110) b.vx *= -1;
      if (b.y < 190) b.vy = Math.abs(b.vy);
      if (b.age >= b.life) { b.dead = true; continue; }
      if (b.age < 0.12) continue;
      if (m.pose && m.hands && m.hands.length) {
        for (const h of m.hands) {
          if (h.speed < 0.4) continue;
          const hx = smap.ox + h.x * smap.dw, hy = smap.oy + h.y * smap.dh;
          if (Math.hypot(hx - b.x, hy - b.y) < b.r + 46) { popBalloon(b, h.side); break; }
        }
      }
      if (!b.dead && m.diff && b.age > 0.15) {
        if (m.diff.motionAt(b.x / VW, b.y / VH, (b.r / VW) * 1.05) > 0.014) popBalloon(b, 'motion');
      }
    }
    g.balloons = g.balloons.filter((b) => !b.dead);
    if (g.restT <= 0 && g.endT == null) nextSegment();
  }

  function updateWorkStation(dt, m, seg) {
    const g = game, type = seg.type, R = g.rep;
    const cfg = repCfg(seg);
    if (R.cool > 0) R.cool -= dt;
    if (R.twistCd > 0) R.twistCd -= dt;
    /* 런지 좌→우 전환: 1.5초 여유 (방향 고정 전환, 이 동안엔 카운트 안 함) */
    if (type === 'lunge' && g.lunge.phase === 'trans') {
      g.lunge.transT -= dt;
      R.up = false; R.vis = 0; R.fdHold = 0;
      if (g.lunge.transT <= 0) {
        g.lunge.phase = 'right';
        Sound.cue();
        popup('➡ 오른쪽 런지 시작!', 800, 420, '#3ef0d0', 50);
        renderTouchpad('lunge-right');
      }
      return;
    }
    /* Abs: 러시안 트위스트 보너스 (반복 카운트와 별개) */
    if (type === 'abs') {
      if (R.touchTwist !== 0) { const d = R.touchTwist; R.touchTwist = 0; twistHit(g, d); }
      else if (m.pose && Math.abs(m.twist) > 0.55 && R.twistCd <= 0) {
        const side = m.twist > 0 ? 1 : -1;
        if (side !== R.lastTwist || R.twistCd <= 0) { R.lastTwist = side; twistHit(g, side); }
      }
    }
    const vis = repRawVis(type, seg, m, dt);
    if (!R.up) {
      if (vis >= cfg.up) { R.up = true; R.peak = vis; }
    } else {
      R.peak = Math.max(R.peak, vis);
      if (vis < cfg.down) {
        R.up = false;
        if (R.cool <= 0) completeRep(g, type, R.peak);
      }
    }
  }

  function updateFx(dt) {
    const g = game; if (!g) return;
    const cap = comfortOn() ? 60 : 140;
    for (const p of g.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 700 * dt; p.vx *= 0.99; p.life -= dt;
    }
    g.particles = g.particles.filter((p) => p.life > 0).slice(-cap);
    for (const p of g.popups) { p.y -= 52 * dt; p.life -= dt; }
    g.popups = g.popups.filter((p) => p.life > 0).slice(-30);
    for (const b of g.blasts) b.t += dt;
    g.blasts = g.blasts.filter((b) => b.t < b.dur);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 45);
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.6);
    if (g.hurtFlash > 0) g.hurtFlash = Math.max(0, g.hurtFlash - dt);
    if (g.fever > 0) {
      g.fever -= dt;
      if (g.fever <= 0) { g.fever = 0; if (Sound.setFever) Sound.setFever(false); }
    }
    const af = g.avatFx;
    for (const k of ['punchL', 'punchR', 'armL', 'armR', 'lunge', 'twist', 'row', 'wing', 'wingFx', 'crunch']) {
      if (af[k] > 0) af[k] = Math.max(0, af[k] - dt);
      else if (af[k] < 0) af[k] = Math.min(0, af[k] + dt);
    }
    if (g.boss) g.boss.hitFlash = Math.max(0, g.boss.hitFlash - dt);
  }

  function updatePlay(dt) {
    if (state.countdown) { updateCountdown(dt); return; }
    if (state.paused || state.finished) return;
    const g = game; if (!g) return;
    g.elapsed += dt;
    g.segT += dt;
    const seg = curSeg(g);
    const m = getMetrics(dt);
    g.metrics = m;

    const c = m.coach || { state: null, text: '' };
    if (c.text) { g.coachShown = c; g.coachShownT = 0.5; }
    else if (g.coachShownT > 0) {
      g.coachShownT -= dt;
      if (g.coachShownT <= 0) g.coachShown = { state: null, text: '' };
    }
    g.coachTick -= dt;
    if (m.pose && g.coachTick <= 0) {
      g.coachTick = 0.25;
      const cs = g.coachStats;
      cs.ticks += 1;
      if (c.text) cs.counts[c.text] = (cs.counts[c.text] || 0) + 1;
      if (m.depth > 0.2) cs.depths.push(m.depth);
      if (m.lungeScore > 0.25) cs.lungeVals.push(m.lungeScore);
      if (m.legRaise > 0.2) cs.raises.push(m.legRaise);
      if (m.crunch > 0.2) cs.crunchVals.push(m.crunch);
      if (m.armRaiseL > 0.2 && m.armRaiseR > 0.2) cs.armVals.push((m.armRaiseL + m.armRaiseR) / 2);
      if (Math.max(m.row || 0, m.wing || 0) > 0.2) cs.backVals.push(Math.max(m.row || 0, m.wing || 0));
      if (m.jumpH > 0.1) cs.jumps.push(m.jumpH);
    }
    if (g.coachNoteUntil > 0) g.coachNoteUntil = Math.max(0, g.coachNoteUntil - dt);
    if (g.titleCard) { g.titleCard.t -= dt; if (g.titleCard.t <= 0) g.titleCard = null; }

    if (seg.type === 'rest') updateRestStation(dt, m, seg);
    else if (seg.type === 'prep') {
      g.playerBreath = g.elapsed;
      if (g.segT >= seg.dur) nextSegment();
    } else updateWorkStation(dt, m, seg);

    updateFx(dt);

    if (g.endT != null) {
      g.endT -= dt;
      if (g.endT <= 0) { finishRound(g.victory ? 'victory' : 'down'); return; }
    }
  }

  /* ---------- 10초 카운트다운 (마지막 3초 기준 자세 저장) ---------- */
  function startCountdown(modeId) {
    const info = getGuideInfo(modeId);
    if (!info) return;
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
    game.finished = false;
    $('touchpad').classList.add('hidden');
    $('playwrap').classList.remove('has-touchpad');
    $('stage-banner').classList.add('hidden');
    game.titleCard = null;
    state.countdown = { t: CD_SECS, modeId: modeId, lastNum: null, goShown: false, calibStarted: false };
    const first = game.segs[0];
    const lying = first && (first.type === 'legraise' || first.type === 'abs');
    const tip = lying ? '매트에 편히 누워 준비해 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
      : info.countTip || '폰을 세워두고 뒤로 2~3m 물러나 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.';
    setText($('count-tip'), tip);
    setText($('count-num'), '10');
    $('count-num').className = '';
    $('countdown').classList.remove('hidden');
    if (!state.useCamera) renderTouchpad(seg.type === 'rest' ? 'rest' : seg.type === 'lunge' ? 'lunge-left' : seg.type);
    resizeCanvas();
    updatePlaywrapLayout(seg.type);
    updateHudDom();
    Sound.setFever(false);
    Sound.startBgm({ battle: false });
  }

  function skipCountdown() {
    const cd = state.countdown; if (!cd) return;
    cd.t = Math.min(cd.t, 0.42);
  }

  function updateCountdown(dt) {
    const cd = state.countdown; if (!cd) return;
    const g = game;
    cd.t -= dt;
    const eng = state.engine;
    /* 마지막 3초: 기준 자세 자동 캘리브레이션 */
    if (!cd.calibStarted && cd.t <= 3.35) {
      cd.calibStarted = true;
      if (g) g.analyzer.beginCalibration(g.segs[0].type === 'cardio' ? 'cardio' : g.segs[0].type);
    }
    if (cd.calibStarted && g && state.useCamera && eng && eng.source === 'mediapipe' && eng.geom) {
      g.analyzer.update(eng.geom, dt);
      if (g.analyzer.calibrating && g.analyzer.sampleCount >= 12) g.analyzer.finalizeCalibration();
    }
    const numEl = $('count-num');
    if (cd.t > 0.42) {
      const n = Math.max(1, Math.min(10, Math.ceil(cd.t - 0.42)));
      if (cd.lastNum !== n) {
        cd.lastNum = n;
        setText(numEl, String(n));
        numEl.className = n <= 3 ? 'hot' : '';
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
          if (g.segs[0] && g.segs[0].type !== 'rest' && g.segs[0].type !== 'prep') {
            g.titleCard = { t: 1.0, dur: 1.0, kicker: (g.segs[0].relayStage ? 'STAGE 1 / ' + g.segs[0].setTotal : 'SET 1 / ' + g.segs[0].setTotal), title: g.segs[0].type === 'cardio' ? getExName('cardio', g.segs[0].sub) : getMode(cd.modeId).name, sub: (g.segs[0].target || 0) + '회 · 내 페이스로!' };
          }
        }
      }
    }
  }

  /* ---------------------------------------------------------------- *
   * 12. 결과 계산 · 표시
   * ---------------------------------------------------------------- */
  function avgArr(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
  const GOOD_COACH = ['깊이 PERFECT!', '자세 굿!', '런지 굿!', '복부 힘!', '슈퍼 점프!', '점프 굿!', '복부 힘! PERFECT!', '상체 말아 올리기 굿!', '러시안 트위스트 굿!', '사이드 레이즈 굿!', '숄더 프레스 굿!', '가슴 열기 굿!', '등 조이기 굿!', '양팔 쭉 뻗어요!', '리듬 일정하게!', '플랭크 자세 좋아요!', '천천히 바닥 짚고!'];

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
    const cAvg = avgArr(gcs.crunchVals), aAvg = avgArr(gcs.armVals), bAvg = avgArr(gcs.backVals), jAvg = avgArr(gcs.jumps);
    if (dAvg != null) lines.push('평균 스쿼트 깊이 <b>' + Math.round(clamp(dAvg, 0, 1.25) * 100) + '%</b> — PERFECT 기준 80%' + (dAvg >= 0.8 ? ' · 아주 좋아요!' : ' · 조금 더 깊게 앉아봐요!'));
    if (lAvg != null) lines.push('평균 런지 깊이 <b>' + Math.round(clamp(lAvg, 0, 1.2) * 100) + '%</b> — 골반을 더 낮추면 좋아요!');
    if (rAvg != null) lines.push('평균 레그레이즈 높이 <b>' + Math.round(clamp(rAvg, 0, 1.2) * 100) + '%</b>');
    if (cAvg != null) lines.push('평균 크런치 각도 <b>' + Math.round(clamp(cAvg, 0, 1.2) * 100) + '%</b>');
    if (aAvg != null) lines.push('평균 팔 레이즈 높이 <b>' + Math.round(clamp(aAvg, 0, 1.2) * 100) + '%</b> — 어깨 높이 기준 50%');
    if (bAvg != null) lines.push('평균 등 로우/윙 파워 <b>' + Math.round(clamp(bAvg, 0, 1.2) * 100) + '%</b>');
    if (jAvg != null) lines.push('평균 바운스 <b>' + Math.round(clamp(jAvg, 0, 1.5) * 100) + '%</b>');
    const goodCount = GOOD_COACH.reduce((s, k) => s + (cs[k] || 0), 0);
    if (goodCount > 0) lines.push('잘한 자세 <b>' + goodCount + '회</b> 기록! 👏');
    const tips = Object.entries(cs).filter(([k]) => GOOD_COACH.indexOf(k) < 0).sort((x, y) => y[1] - x[1]).slice(0, 2);
    if (tips.length) lines.push('코칭 포인트 TOP ' + tips.length + ': ' + tips.map(([k, v]) => '“' + k + '” <b>' + v + '회</b>').join(' · '));
    else lines.push('코칭 포인트: 오늘은 큰 교정 포인트 없이 깔끔했어요! 👏');
    return { muted: false, title: '🧍 오늘의 자세 요약', lines: lines, tip: '참고용 피드백이며 의료·전문 PT 진단이 아닙니다.' };
  }

  function computeResult(g, reason) {
    const victory = reason === 'victory';
    const bonus = victory ? 300 : 0;
    const score = g.score + bonus;
    const th = RANKS[g.modeId] || [5200, 3400, 1800];
    const rank = score >= th[0] ? 'S' : score >= th[1] ? 'A' : score >= th[2] ? 'B' : 'C';
    const s = g.stats;
    const info = getMode(g.modeId) || {};
    const tiles = [];
    const workSegs = g.segs.filter((x) => x.type !== 'rest' && x.type !== 'prep');
    const doneSets = g.segs.slice(0, g.segIdx + 1).filter((x) => x.type !== 'rest' && x.type !== 'prep' && (g.totalRepsDone >= g.totalTarget || x !== curSeg(g) || g.reps >= g.target)).length;
    tiles.push([info.type === 'relay' ? '완료 스테이지' : '완료 세트', Math.min(workSegs.length, doneSets) + ' / ' + workSegs.length]);
    tiles.push(['총 반복 횟수', g.totalRepsDone + '회']);
    tiles.push(['PERFECT 반복', s.perfect + '회']);
    tiles.push(['최대 콤보', g.maxCombo + '콤보']);
    tiles.push(['휴식 보너스 풍선', s.restPops + '개']);
    if (s.twists) tiles.push(['러시안 트위스트', s.twists + '회']);
    if (s.wingJumps) tiles.push(['날개 점프', s.wingJumps + '회']);
    if (g.boss) tiles.push(['보스 체력', Math.max(0, Math.round((g.boss.hp / g.boss.maxHp) * 100)) + '%']);
    if (bonus > 0) tiles.push(['격파 보너스', '+' + fmt(bonus) + '점']);
    return {
      victory: victory, natural: !victory, score: score, rank: rank, tiles: tiles,
      coach: buildCoachSummary(g), hearts: g.hearts,
      parts: Object.keys(g.partsSet || {}),
      restPops: s.restPops, totalReps: g.totalRepsDone, totalTarget: g.totalTarget
    };
  }

  function renderResult(res, rec) {
    const g = game;
    const info = getMode(g.modeId) || { emoji: '🏆', name: '운동' };
    const p = Profiles.active();
    const li = Profiles.levelInfo(p.xp);
    const st = Profiles.stageOf(li.level);
    setText($('res-mode'), info.name + (info.id === 'cardio' ? ' · ' + getExName('cardio', g.segs[0].sub) : ''));
    let title = '운동 완료! 🎉';
    if (res.victory) title = '보스 격파! 🎉';
    else if (g.modeId === 'relay3' || g.modeId === 'relay5' || g.modeId === 'routine') title = '릴레이 완주! 🎉';
    setText($('res-title'), title);
    setText($('res-player-line'), p.name + ' · LV.' + li.level + ' ' + st.emoji + ' ' + st.name);
    const av = $('res-avatar'); if (av) av.dataset.pid = p.id;
    $('res-score').textContent = fmt(res.score);
    const rankEl = $('res-rank');
    rankEl.textContent = res.rank;
    rankEl.className = 'res-rank rank-' + res.rank;
    const medal = { S: '🥇', A: '🥈', B: '🥉', C: '🎖️' }[res.rank] || '🎖️';
    setText($('res-rank-medal'), medal + ' ' + res.rank + ' 랭크');
    setClass($('res-record'), 'hidden', !(rec.isRecord && res.score > 0));
    $('res-best').textContent = '최고 기록 ' + fmt(rec.best) + '점';
    $('res-streak').textContent = '🔥 연속 ' + rec.streak + '일' + (Profiles.playedToday(p) ? ' · 오늘 완료!' : '');
    const grid = $('res-stats');
    grid.innerHTML = '';
    for (const kv of res.tiles) {
      const d = document.createElement('div'); d.className = 'res-stat';
      const sm = document.createElement('small'); sm.textContent = kv[0];
      const b = document.createElement('b'); b.textContent = kv[1];
      d.appendChild(sm); d.appendChild(b);
      grid.appendChild(d);
    }
    const mEl = $('res-missions');
    let mh = '';
    const newly = rec.missions || [];
    if (newly.length) {
      mh += newly.map((m) => '<span class="res-msn done">✅ ' + esc(m.title) + ' 완료! <b>+' + m.xp + ' XP</b></span>').join('');
    }
    if (rec.overall) mh += '<span class="res-msn">🎯 오늘의 미션 ' + rec.overall.done + '/' + rec.overall.total + ' 완료</span>';
    if (res.restPops > 0) mh += '<span class="res-msn">🎈 휴식 보너스 풍선 ' + res.restPops + '개</span>';
    mEl.innerHTML = mh;
    mEl.classList.toggle('hidden', !mh);
    const cEl = $('res-coach');
    cEl.className = 'res-coach' + (res.coach.muted ? ' muted' : '');
    cEl.innerHTML = '<h4>' + res.coach.title + '</h4>' +
      res.coach.lines.map((l) => '<div class="rc-line">' + l + '</div>').join('') +
      '<div class="rc-tip">' + res.coach.tip + '</div>';
    if (MFA.Avatar) MFA.Avatar.refreshAnimations();
  }

  let xpAnimId = 0, lvupTimer = null;

  function finishRound(reason) {
    if (!game || state.finished) return;
    state.finished = true;
    const g = game;
    g.finished = true;
    const res = computeResult(g, reason);
    const secs = Math.max(1, Math.round(g.elapsed));
    const p = Profiles.active();
    const restXp = Math.min(150, (g.restPops || 0) * 8);
    const baseXp = 40 + Math.round(res.score / 14) + g.maxCombo * 2 + (res.rank === 'S' ? 60 : res.rank === 'A' ? 35 : res.rank === 'B' ? 15 : 0) + (res.victory ? 40 : 0) + restXp;
    const parts = res.parts && res.parts.length ? res.parts : (MODE_PART[g.modeId] ? [MODE_PART[g.modeId]] : []);
    const rec = Profiles.recordRound(p.id, { modeId: g.modeId, score: res.score, secs: secs, maxCombo: g.maxCombo, parts: parts, baseXp: baseXp });
    res.xpGain = rec.xpGain; res.rec = rec; res.parts = parts; res.restXp = restXp;
    renderResult(res, rec);
    $('screen-result').classList.remove('hidden');
    refreshHome();
    Sound.stopBgm();
    if (reason === 'down') Sound.lose();
    else if (reason === 'victory') { /* fanfare already played */ }
    else Sound.fanfare();
    animateResultXp(rec, p.id, res);
  }

  function animateResultXp(rec, pid, res) {
    const p = Profiles.get(pid);
    const gain = rec.xpGain || 0;
    const endXp = p.xp;
    const startXp = Math.max(0, endXp - gain);
    const t0 = performance.now(), dur = 1100;
    const token = ++xpAnimId;
    const fill = $('res-xp-fill');
    function frame(now) {
      if (token !== xpAnimId) return;
      const k = clamp((now - t0) / dur, 0, 1);
      const eased = 1 - Math.pow(1 - k, 3);
      const cur = startXp + gain * eased;
      const info = Profiles.levelInfo(Math.round(cur));
      setText($('res-xp-gain'), '+' + fmt(Math.round(gain * eased)) + ' XP');
      setText($('res-xp-val'), 'LV.' + info.level + ' · ' + info.into + '/' + info.need + ' XP');
      if (fill) fill.style.width = (clamp(info.into / info.need, 0, 1) * 100).toFixed(1) + '%';
      if (k < 1) { requestAnimationFrame(frame); return; }
      setText($('res-xp-gain'), '+' + fmt(gain) + ' XP');
      const endInfo = Profiles.levelInfo(endXp);
      const st = Profiles.stageOf(endInfo.level);
      setText($('res-xp-val'), 'LV.' + endInfo.level + ' · ' + endInfo.into + '/' + endInfo.need + ' XP');
      setText($('res-xp-txt'), st.next ? '다음 진화 ' + st.next.emoji + ' ' + st.next.name + '까지 ' + Math.max(0, st.nextStageXp - endXp) + ' XP' : '👑 최고 단계 달성!');
      if (fill) fill.style.width = (clamp(endInfo.into / endInfo.need, 0, 1) * 100).toFixed(1) + '%';
      const ev = $('res-evolve'); const xr = rec.xp;
      if (ev) {
        if (xr && xr.evolved) {
          ev.classList.remove('hidden');
          ev.innerHTML = '🎉 <b>진화!</b> ' + xr.fromStage.emoji + ' ' + xr.fromStage.name + ' → ' + xr.toStage.emoji + ' <b>' + xr.toStage.name + '</b> · 새 장신구: ' + xr.toStage.gear;
        } else if (xr && xr.leveledUp) {
          ev.classList.remove('hidden');
          ev.innerHTML = '🎉 <b>LEVEL UP!</b> LV.' + xr.fromLevel + ' → <b>LV.' + xr.toLevel + '</b>';
        } else { ev.classList.add('hidden'); ev.innerHTML = ''; }
      }
      if (xr && xr.leveledUp) {
        clearTimeout(lvupTimer);
        lvupTimer = setTimeout(() => {
          if (!$('screen-result').classList.contains('hidden')) showLevelUpModal(pid, xr);
        }, 350);
      }
    }
    requestAnimationFrame(frame);
  }

  function showLevelUpModal(pid, xr) {
    const p = Profiles.get(pid);
    const info = Profiles.levelInfo(p.xp);
    const st = Profiles.stageOf(info.level);
    const av = $('lvup-avatar'); if (av) av.dataset.pid = pid;
    setText($('lvup-title'), 'LEVEL UP! LV.' + info.level);
    if (xr.evolved) {
      setText($('lvup-sub'), '진화! ' + xr.fromStage.emoji + ' ' + xr.fromStage.name + ' → ' + xr.toStage.emoji + ' ' + xr.toStage.name);
      setText($('lvup-gear'), '🎁 새 장신구 해금: ' + xr.toStage.gear);
      Sound.evolve();
    } else {
      setText($('lvup-sub'), st.emoji + ' ' + st.name + ' · LV.' + info.level);
      setText($('lvup-gear'), st.next ? '다음 진화 ' + st.next.emoji + ' ' + st.next.name + ' (LV.' + st.nextLevel + ')까지 ' + Math.max(0, st.nextStageXp - p.xp) + ' XP' : '👑 최고 단계 달성!');
      Sound.levelUp();
    }
    $('levelup-modal').classList.remove('hidden');
    if (MFA.Avatar) MFA.Avatar.refreshAnimations();
  }

  /* ---------------------------------------------------------------- *
   * 13. HUD · 배너 · 터치패드 DOM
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
    if (seg.type === 'prep') {
      let status = '👆 터치·키보드로도 플레이할 수 있어요';
      if (state.useCamera && state.engine) {
        if (state.engine.source === 'mediapipe') status = state.engine.poseVisible ? '🟢 몸 인식됨 — 기준 자세 저장 중!' : '🟢 몸이 화면 안에 들어오게 맞춰 주세요';
        else status = '🟡 모션 감지 중 (관절 정밀 인식은 준비 중/꺼짐)';
      }
      setB('눕기 준비', '매트에 편히 누워 주세요', status, String(Math.max(0, Math.ceil(seg.dur - g.segT))));
      return;
    }
    b.classList.add('hidden');
  }

  function drawHudAvatar(g) {
    const c = $('hud-avatar'); if (!c) return;
    const ctx = c.getContext('2d');
    const w = c.width, h = c.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const p = Profiles.active();
    const af = g.avatFx || {};
    const seg = curSeg(g);
    const pose = { t: g.elapsed, happy: g.victory };
    if (seg.type === 'squat' || seg.type === 'cardio') pose.squat = (g.metrics && g.metrics.pose) ? clamp(g.metrics.depth, 0, 1) : 0;
    if (af.punchL > 0) pose.punchL = 1; if (af.punchR > 0) pose.punchR = 1;
    if (af.armL > 0) pose.armL = 1; if (af.armR > 0) pose.armR = 1;
    if (af.row > 0) pose.row = 1; if (af.wing > 0) pose.wing = 1;
    if (seg.type === 'legraise' || seg.type === 'abs') pose.squat = 0.15;
    Avatar.draw(ctx, w / 2, h * 0.97, h * 0.86, p, pose, {});
  }

  function updateHudDom() {
    const g = game; if (!g) return;
    const seg = curSeg(g);
    const p = Profiles.active();
    const li = Profiles.levelInfo(p.xp);
    const st = Profiles.stageOf(li.level);
    setText($('hud-player-name'), p.name);
    setText($('hud-player-lv'), 'LV.' + li.level + ' · ' + st.emoji + ' ' + st.name);
    drawHudAvatar(g);

    const info = getMode(g.modeId) || {};
    if (info.type === 'relay') {
      if (seg.type === 'rest') setText($('hud-mode'), '🎉 휴식 보너스');
      else if (seg.type === 'prep') setText($('hud-mode'), '🛏️ 눕기 준비');
      else {
        const j = seg.type === 'cardio' ? getExName('cardio', seg.sub) : seg.label;
        setText($('hud-mode'), 'STAGE ' + Math.max(1, seg.setIdx) + '/' + seg.setTotal + ' · ' + j);
      }
    } else {
      setText($('hud-mode'), info.emoji + ' ' + info.name + (info.id === 'cardio' ? ' · ' + getExName('cardio', seg.sub) : ''));
    }
    setText($('hud-score'), fmt(g.score));
    const comboEl = $('hud-combo');
    setText(comboEl, '콤보 ' + g.combo + (g.fever > 0 ? ' 🔥×2' : ''));
    setClass(comboEl, 'hot', g.combo >= 5);

    /* 시간/진행 */
    let timeShown = 0, timeUnit = '초', barRatio = 0;
    if (seg.type === 'rest') {
      timeShown = Math.ceil(Math.max(0, g.restT)); timeUnit = '초';
      barRatio = clamp(g.restT / Math.max(1, seg.dur), 0, 1);
      setText($('hud-set'), '🎉 휴식 보너스');
      setText($('hud-rep-cur'), String(timeShown));
      setText($('hud-rep-mid'), '');
      setText($('hud-rep-tgt'), '');
      setText($('hud-rep-unit'), '초 남음');
    } else if (seg.type === 'prep') {
      timeShown = Math.ceil(Math.max(0, seg.dur - g.segT)); timeUnit = '초';
      barRatio = clamp(1 - g.segT / Math.max(1, seg.dur), 0, 1);
      setText($('hud-set'), '🛏️ 눕기 준비');
      setText($('hud-rep-cur'), String(timeShown));
      setText($('hud-rep-mid'), '');
      setText($('hud-rep-tgt'), '');
      setText($('hud-rep-unit'), '초');
    } else {
      timeShown = Math.floor(g.elapsed); timeUnit = '초';
      barRatio = g.totalTarget > 0 ? clamp(g.totalRepsDone / g.totalTarget, 0, 1) : 0;
      setText($('hud-set'), (seg.relayStage ? 'STAGE ' : 'SET ') + g.setIdx + ' / ' + g.setTotal);
      let curReps = g.reps;
      if (seg.type === 'lunge') curReps = g.lunge.leftDone + g.lunge.rightDone;
      setText($('hud-rep-cur'), String(curReps));
      setText($('hud-rep-mid'), '/');
      setText($('hud-rep-tgt'), String(g.target));
      setText($('hud-rep-unit'), '회');
    }
    setText($('hud-time'), String(timeShown));
    setText($('hud-time-unit'), timeUnit);
    const tb = $('hud-timebar'); if (tb) tb.style.width = (barRatio * 100).toFixed(1) + '%';
    const rf = $('hud-rep-fill');
    if (rf) {
      if (seg.type === 'rest') rf.style.width = (clamp(g.restT / Math.max(1, seg.dur), 0, 1) * 100).toFixed(1) + '%';
      else if (seg.type === 'prep') rf.style.width = (clamp(1 - g.segT / Math.max(1, seg.dur), 0, 1) * 100).toFixed(1) + '%';
      else {
        const cur = seg.type === 'lunge' ? (g.lunge.leftDone + g.lunge.rightDone) : g.reps;
        rf.style.width = (clamp(cur / Math.max(1, g.target), 0, 1) * 100).toFixed(1) + '%';
      }
    }

    /* 하트 */
    const heartsEl = $('hud-hearts');
    let hh;
    if (g.infinite) hh = '<span class="hud-inf">♾️ 무한 하트</span>' + (g.hurtFlash > 0 ? ' <span class="hud-hurt">아야!</span>' : '');
    else { hh = ''; for (let i = 0; i < g.maxHearts; i++) hh += (i < g.hearts ? '❤️' : '<span class="loss">🖤</span>'); }
    if (heartsEl.__h !== hh) { heartsEl.innerHTML = hh; heartsEl.__h = hh; }
    setClass($('hud-fever'), 'on', g.fever > 0);

    /* 3종 게이지: XP / FEVER / 오늘의 미션 */
    setText($('g-xp-lv'), 'LV.' + li.level);
    const xf = $('g-xp-fill'); if (xf) xf.style.width = (clamp(li.into / li.need, 0, 1) * 100).toFixed(1) + '%';
    setText($('g-xp-val'), li.into + '/' + li.need);
    const fv = g.fever > 0 ? 100 : g.feverGauge;
    setText($('g-fever-val'), g.fever > 0 ? '×2!' : Math.round(fv) + '%');
    const ff = $('g-fever-fill'); if (ff) { ff.style.width = clamp(fv, 0, 100).toFixed(0) + '%'; ff.classList.toggle('fever-on', g.fever > 0); }
    const pm = p.missions || { plays: 0, maxCombo: 0, parts: [] };
    const playsV = Math.min(2, (pm.plays || 0) + ((state.finished) ? 0 : 1));
    const comboV = Math.max(pm.maxCombo || 0, g.maxCombo);
    const partsSet = new Set(pm.parts || []); Object.keys(g.partsSet || {}).forEach((k) => partsSet.add(k));
    const partsV = Math.min(2, partsSet.size);
    const mProg = (playsV / 2 + Math.min(1, comboV / 10) + partsV / 2) / 3;
    const mDone = (playsV >= 2 ? 1 : 0) + (comboV >= 10 ? 1 : 0) + (partsV >= 2 ? 1 : 0);
    const mf = $('g-mission-fill'); if (mf) mf.style.width = (clamp(mProg, 0, 1) * 100).toFixed(0) + '%';
    setText($('g-mission-val'), mDone + '/3');

    /* 지금 해야 할 동작 (상단 중앙 큰 문구) */
    let cue = { text: '', cls: '' };
    if (!state.countdown && !state.paused && !state.finished) {
      if (seg.type === 'rest') {
        const rem = g.restT;
        if (rem <= 3.05) cue = { text: '⏰ 다음 세트 준비!', cls: 'cue-hot' };
        else cue = { text: '🎈 풍선·별을 터뜨려요!', cls: 'cue-good' };
      } else if (seg.type === 'prep') {
        cue = { text: '🛏️ 매트에 편히 누워 준비!', cls: '' };
      } else if (seg.type === 'squat') {
        cue = { text: '지금: 스쿼트!', cls: '' };
      } else if (seg.type === 'lunge') {
        const L = g.lunge;
        if (L.phase === 'trans') cue = { text: '⏳ 오른쪽 준비! ' + Math.max(0, L.transT).toFixed(1) + '초', cls: 'cue-hot' };
        else if (L.phase === 'left') cue = { text: '⬅️ 지금: 왼쪽 런지! (' + Math.max(0, L.leftTarget - L.leftDone) + '회 남음)', cls: '' };
        else cue = { text: '➡️ 지금: 오른쪽 런지! (' + Math.max(0, L.rightTarget - L.rightDone) + '회 남음)', cls: '' };
      } else if (seg.type === 'legraise') cue = { text: '지금: 다리 올리기!', cls: '' };
      else if (seg.type === 'abs') cue = { text: '지금: 크런치! (상체 말아 올리기)', cls: '' };
      else if (seg.type === 'arms') cue = { text: '지금: 팔 레이즈 / 숄더 프레스!', cls: '' };
      else if (seg.type === 'back') cue = { text: '지금: 로우 / W-레이즈!', cls: '' };
      else if (seg.type === 'cardio') {
        const sub = seg.sub || 'jump';
        cue = { text: sub === 'slow' ? '지금: 슬로우 버피!' : sub === 'burpee' ? '지금: 버피!' : '지금: 제자리 뛰기!', cls: '' };
      }
      if (g.endT != null) cue = { text: g.victory ? '💥 보스 격파!!' : '끝!', cls: 'cue-good' };
    }
    setText($('hud-cue'), cue.text);
    $('hud-cue').className = 'hud-cue' + (cue.cls ? ' ' + cue.cls : '');

    /* 코칭 배지 */
    const coachEl = $('coach');
    const m = g.metrics;
    let cText = '', cState = 'note';
    if (m && m.pose && g.coachShown && g.coachShown.text) {
      cText = g.coachShown.text; cState = g.coachShown.state || 'good';
    } else if (!state.countdown && !state.paused && !state.finished && g.coachNoteUntil > 0 && !(m && m.pose)) {
      cText = '카메라 관절 인식이 켜졌을 때 자세 코칭이 작동해요'; cState = 'note';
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

    let stTxt = '👆 터치/키보드 모드';
    const eng = state.engine;
    if (state.useCamera && eng) {
      if (eng.source === 'mediapipe') {
        stTxt = eng.poseVisible ? '🟢 AI 자세 인식 (MediaPipe Pose) · 관절 추적 중' : '🟢 AI 자세 인식 ON · 화면 안에 전신을 맞춰 주세요';
      } else if (eng.poseState === 'loading') stTxt = '🟡 프레임 차분 모션 · AI 자세 인식 준비 중...';
      else stTxt = '🟡 프레임 차분 모션 모드 · 정밀 자세 코칭 꺼짐';
    }
    setText($('source-tag'), stTxt);
    updateBannerDom(g, seg);
  }

  function updatePlaywrapLayout(type) {
    const pad = $('touchpad');
    const showPad = !state.useCamera && type !== 'rest' && type !== 'prep' && !state.countdown ? true : (!state.useCamera && (type === 'rest' || state.countdown));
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
    const holdDown = () => { touchInput.repHeld = true; };
    const holdUp = () => { touchInput.repHeld = false; };
    if (type === 'squat') {
      add('🦵 스쿼트', '누르고 있기 → 떼면 1회!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'lunge-left') {
      add('⬅️ 왼쪽 런지', '누르고 있기 → 떼면 1회!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'lunge-trans') {
      add('⏳ 오른쪽 준비 중...', '1.5초 여유 후 오른쪽으로 바뀌어요', 'tp-wide', null, null);
    } else if (type === 'lunge-right') {
      add('➡️ 오른쪽 런지', '누르고 있기 → 떼면 1회!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'legraise') {
      add('🦵 다리 올리기', '누르고 있기 → 떼면 에너지파!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'abs') {
      add('↔️ 왼쪽 트위스트', '보너스 타격', '', () => triggerTwist(-1));
      add('🔥 크런치', '누르고 있기 → 떼면 1회!', 'tp-primary', holdDown, holdUp);
      add('↔️ 오른쪽 트위스트', '보너스 타격', '', () => triggerTwist(1));
    } else if (type === 'arms') {
      add('💪 팔 레이즈 / 숄더 프레스', '누르고 있기 → 떼면 1회!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'back') {
      add('🦅 로우 / W-레이즈', '누르고 있기 → 떼면 1회!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'cardio') {
      add('⚡ 유산소 동작', '누르고 있기 → 떼면 1회!', 'tp-primary tp-wide', holdDown, holdUp);
    } else if (type === 'rest') {
      add('🎈 왼쪽 풍선 터뜨리기', '', 'tp-primary', () => popNearestBalloon('L'));
      add('🎈 오른쪽 풍선 터뜨리기', '', 'tp-primary', () => popNearestBalloon('R'));
    }
    updatePlaywrapLayout(type);
    resizeCanvas();
  }

  /* ---------------------------------------------------------------- *
   * 14. 캔버스 렌더링 (shadowBlur 0 · 저비용)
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
    ctx.fillStyle = 'rgba(6,12,24,.84)'; ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.09); ctx.strokeStyle = color; ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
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
    const mir = mirrorOn();
    ctx.save();
    ctx.fillStyle = '#3ef0d0';
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = grid[y * w + x];
        if (v > 0.12) {
          const mx = mir ? w - 1 - x : x;
          ctx.globalAlpha = Math.min(0.45, v * 0.5);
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
    ctx.strokeStyle = color; ctx.globalAlpha = 0.9; ctx.lineWidth = 10;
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
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(q.x, q.y, isHand ? 15 : 11, 0, TAU); ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(q.x, q.y, isHand ? 8 : 6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------- 보스 ---------- */
  function drawBoss(ctx, B, g) {
    if (!B) return;
    const x = B.x, y = B.y, R = B.r;
    const enraged = B.hp > 0 && B.hp < B.maxHp * 0.35;
    const bob = Math.sin(g.elapsed * 2.4) * 8;
    const yy = y + bob + (B.hitFlash > 0 ? Math.sin(g.elapsed * 40) * 4 : 0);
    const bodyCol = enraged ? '#ff6b7d' : B.col;
    ctx.save();
    /* 몸통 (그라데이션 1개 · shadowBlur 없음) */
    const gr = ctx.createRadialGradient(x - R * 0.3, yy - R * 0.4, 10, x, yy, R * 1.15);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.28, bodyCol); gr.addColorStop(1, '#1c1840');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, yy, R, 0, TAU); ctx.fill();
    /* 뿔 */
    ctx.fillStyle = enraged ? '#ffd0d6' : '#d6d0ff';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + s * R * 0.55, yy - R * 0.82);
      ctx.lineTo(x + s * R * 0.98, yy - R * 1.3);
      ctx.lineTo(x + s * R * 1.0, yy - R * 0.68);
      ctx.closePath(); ctx.fill();
    }
    /* 눈 */
    const eyeL = { x: x - R * 0.37, y: yy - R * 0.16 }, eyeR = { x: x + R * 0.37, y: yy - R * 0.16 };
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(eyeL.x, eyeL.y, R * 0.24, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(eyeR.x, eyeR.y, R * 0.24, 0, TAU); ctx.fill();
    ctx.fillStyle = '#0b1020';
    ctx.beginPath(); ctx.arc(eyeL.x + 2, eyeL.y + R * 0.05, R * 0.11, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(eyeR.x - 2, eyeR.y + R * 0.05, R * 0.11, 0, TAU); ctx.fill();
    /* 입 */
    ctx.strokeStyle = '#0b1020'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath();
    if (enraged || B.hitFlash > 0) ctx.arc(x, yy + R * 0.55, R * 0.32, Math.PI * 1.1, Math.PI * 1.9);
    else { ctx.moveTo(x - R * 0.26, yy + R * 0.48); ctx.lineTo(x + R * 0.26, yy + R * 0.48); }
    ctx.stroke();
    /* 피격 플래시 */
    if (B.hitFlash > 0) {
      ctx.globalAlpha = Math.min(0.8, B.hitFlash * 2.4);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, yy, R + 2, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    /* 보스 이름 + HP 바 (화면 상단 중앙 아래) */
    const bw = 560, bx = VW / 2 - bw / 2, by = 282;
    ctx.save();
    rr(ctx, bx - 6, by - 6, bw + 12, 40, 20); ctx.fillStyle = 'rgba(5,10,22,.82)'; ctx.fill();
    ctx.strokeStyle = enraged ? '#ff6b7d' : 'rgba(154,140,255,.7)'; ctx.lineWidth = 3;
    rr(ctx, bx - 6, by - 6, bw + 12, 40, 20); ctx.stroke();
    const ratio = clamp(B.hp / B.maxHp, 0, 1);
    if (ratio > 0) {
      const hg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      hg.addColorStop(0, enraged ? '#ff6b7d' : '#ff9b4a'); hg.addColorStop(1, '#ffc14d');
      ctx.fillStyle = hg;
      rr(ctx, bx, by, Math.max(18, bw * ratio), 28, 14); ctx.fill();
    }
    ctx.fillStyle = '#eaf7ff'; ctx.font = '900 26px ' + FONT; ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText(B.emoji + ' ' + B.name, bx - 16, by + 14);
    ctx.textAlign = 'left';
    ctx.fillText(Math.ceil(B.hp) + ' / ' + B.maxHp + (enraged ? ' ⚡격노!' : ''), bx + bw + 16, by + 14);
    ctx.restore();
  }

  function drawBlasts(ctx, g) {
    for (const b of g.blasts) {
      const k = clamp(b.t / b.dur, 0, 1);
      const x = lerp(b.x, b.tx, k), y = lerp(b.y, b.ty, k);
      const r = 34 * (1 - k * 0.4);
      ctx.save();
      ctx.fillStyle = 'rgba(62,240,208,.85)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  /* ---------- 작업 세션 씬 (보스 + 아바타) ---------- */
  function drawWorkScene(ctx, g, seg) {
    const type = seg.type;
    const info = getMode(g.modeId) || {};
    const isMat = type === 'legraise' || type === 'abs';

    /* 바닥 */
    ctx.save();
    if (isMat) {
      const matGr = ctx.createLinearGradient(0, 640, 0, 760);
      matGr.addColorStop(0, 'rgba(154,140,255,0)');
      matGr.addColorStop(0.5, type === 'abs' ? 'rgba(255,150,90,.16)' : 'rgba(154,140,255,.16)');
      matGr.addColorStop(1, 'rgba(154,140,255,0)');
      ctx.fillStyle = matGr; rr(ctx, 470, 648, 660, 92, 40); ctx.fill();
      ctx.strokeStyle = 'rgba(154,140,255,.25)'; ctx.lineWidth = 3; rr(ctx, 470, 648, 660, 92, 40); ctx.stroke();
    } else {
      const grd = ctx.createLinearGradient(0, 790, 0, 850);
      grd.addColorStop(0, 'rgba(62,240,208,.32)'); grd.addColorStop(1, 'rgba(62,240,208,0)');
      ctx.fillStyle = grd; ctx.fillRect(240, 790, VW - 480, 60);
    }
    ctx.restore();

    if (g.boss) drawBoss(ctx, g.boss, g);

    /* 아바타 */
    const prof = Profiles.active();
    const af = g.avatFx || {};
    const m = g.metrics || {};
    if (isMat) {
      const pose = {
        t: g.elapsed,
        legRaise: type === 'legraise' ? clamp(g.rep.vis, 0, 1.1) : 0.06,
        crunch: type === 'abs' ? clamp(g.rep.vis, 0, 1.15) : 0,
        twist: type === 'abs' ? (af.twist !== 0 ? Math.sign(af.twist) * 0.6 : (m.pose ? clamp(m.twist, -0.8, 0.8) : 0)) : 0
      };
      Avatar.drawMat(ctx, 770, 724, 330, prof, pose, {});
      glowText(ctx, Math.round(clamp(g.rep.vis, 0, 1) * 100) + '%', 1120, 690, 40, g.rep.vis >= 0.85 ? '#3ef0d0' : '#ffc14d');
    } else {
      const pose = { t: g.elapsed, happy: false };
      if (type === 'squat') pose.squat = (m.pose ? clamp(m.depth, 0, 1.15) : g.rep.vis * 0.95);
      else if (type === 'lunge') {
        const L = g.lunge;
        if (L.phase === 'trans') { pose.squat = 0.1; }
        else { pose.lunge = (m.pose && m.lungeSide === L.phase ? clamp(m.lungeScore, 0, 1) : g.rep.vis) * (L.phase === 'left' ? -1 : 1); pose.squat = g.rep.vis * 0.4; }
      } else if (type === 'arms') {
        pose.armL = m.pose ? clamp(m.armRaiseL, 0, 1.1) : g.rep.vis;
        pose.armR = m.pose ? clamp(m.armRaiseR, 0, 1.1) : g.rep.vis;
      } else if (type === 'back') {
        pose.row = m.pose ? clamp(m.row || 0, 0, 1.1) : g.rep.vis;
        pose.wing = m.pose ? clamp(m.wing || 0, 0, 1.1) : g.rep.vis;
        if (af.wingFx > 0) { pose.wings = Math.min(1, af.wingFx * 1.4); pose.jump = Math.sin(clamp(1 - af.wingFx, 0, 1) * Math.PI) * 0.9; }
      } else if (type === 'cardio') {
        const sub = seg.sub || 'jump';
        if (sub === 'jump') { pose.jump = m.pose ? clamp(m.jumpH * 2.2, 0, 1.0) : g.rep.vis * 0.6; pose.squat = g.rep.vis * 0.25; }
        else { pose.squat = m.pose ? clamp(m.depth, 0, 1.15) : g.rep.vis * 0.95; }
      }
      pose.punchL = af.punchL > 0 ? Math.min(1, af.punchL / 0.18) : 0;
      pose.punchR = af.punchR > 0 ? Math.min(1, af.punchR / 0.18) : 0;
      if (type === 'cardio' && pose.punchL > 0) { pose.armL = Math.max(pose.armL || 0, pose.punchL); pose.armR = Math.max(pose.armR || 0, pose.punchL); }
      Avatar.draw(ctx, 800, 838, 272, prof, pose, {});
      /* 런지 방향 안내 화살표 */
      if (type === 'lunge') {
        const L = g.lunge;
        if (L.phase === 'left' || L.phase === 'right') drawChip(ctx, (L.phase === 'left' ? '⬅ 왼쪽 ' : '오른쪽 ➡ ') + (L.phase === 'left' ? L.leftDone : L.rightDone) + ' / ' + (L.phase === 'left' ? L.leftTarget : L.rightTarget) + '회', 800, 690, 38, '#ffc14d');
      }
      /* 등 불꽃 게이지 */
      if (type === 'back') drawBackGauge(ctx, g);
    }
    drawBlasts(ctx, g);
  }

  function drawBackGauge(ctx, g) {
    if (!g.boss) return;
    const wc = g.wingCombo || 0;
    const bx = 440, by = 326, bw = 380;
    ctx.save();
    ctx.fillStyle = 'rgba(5,10,22,.8)';
    rr(ctx, bx - 4, by - 4, bw + 8, 24, 12); ctx.fill();
    ctx.fillStyle = '#3ee08f';
    rr(ctx, bx, by, Math.max(10, (bw * wc / 3)), 16, 8); ctx.fill();
    ctx.fillStyle = '#eaf7ff'; ctx.font = '900 19px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('🦅 날개 점프 ' + wc + '/3', bx + bw + 14, by + 9);
    ctx.restore();
  }

  function drawBalloon(ctx, b, g) {
    const y = b.y + Math.sin(g.elapsed * 2 + b.phase) * 8;
    ctx.save();
    if (b.kind === 'star') {
      ctx.fillStyle = '#ffc14d';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rr2 = i % 2 === 0 ? b.r : b.r * 0.48;
        const px = b.x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 4; ctx.stroke();
      glowText(ctx, '⭐', b.x, y + 2, b.r * 0.7, '#ffffff');
    } else {
      ctx.fillStyle = b.bg;
      ctx.beginPath(); ctx.ellipse(b.x, y, b.r * 0.86, b.r, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath(); ctx.ellipse(b.x - b.r * 0.3, y - b.r * 0.38, b.r * 0.18, b.r * 0.26, -0.5, 0, TAU); ctx.fill();
      /* 실 */
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(b.x, y + b.r); ctx.quadraticCurveTo(b.x + 10, y + b.r + 24, b.x - 6, y + b.r + 44); ctx.stroke();
    }
    /* 남은 시간 링 */
    const ratio = clamp(1 - b.age / b.life, 0, 1);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(b.x, y, b.r + 10, -Math.PI / 2, -Math.PI / 2 + TAU * ratio); ctx.stroke();
    ctx.restore();
  }

  function drawRestScene(ctx, g, seg) {
    const prof = Profiles.active();
    const af = g.avatFx || {};
    /* 배경 */
    ctx.save();
    const bg = ctx.createLinearGradient(0, 0, 0, VH);
    bg.addColorStop(0, 'rgba(20,40,80,.35)'); bg.addColorStop(1, 'rgba(10,20,40,.1)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, VW, VH);
    ctx.restore();
    /* 아바타 (신나게 양팔 흔들기) */
    Avatar.draw(ctx, 800, 838, 270, prof, {
      t: g.elapsed, happy: true,
      armL: 0.6 + Math.sin(g.elapsed * 5) * 0.35,
      armR: 0.6 + Math.cos(g.elapsed * 5) * 0.35,
      jump: Math.max(0, Math.sin(g.elapsed * 3)) * 0.25
    }, {});
    for (const b of g.balloons) drawBalloon(ctx, b, g);
    /* 큰 안내 */
    const rem = Math.max(0, g.restT);
    glowText(ctx, '🎉 휴식 보너스!', 800, 330, 64, '#ffc14d');
    glowText(ctx, '둥실 떠 있는 풍선·별을 터뜨려 보너스 XP를 받아요!', 800, 390, 30, '#eaf7ff');
    if (rem <= 3.05) {
      glowText(ctx, '⏰ 다음 세트 준비! ' + Math.ceil(rem) + '초', 800, 468, 52, '#3ef0d0');
    } else {
      glowText(ctx, Math.ceil(rem) + '초', 800, 472, 68, '#ffffff');
    }
    if (seg.nextLabel) glowText(ctx, '다음: ' + seg.nextLabel, 800, 534, 30, '#c3d7ef');
  }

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
      const grow = 1 + (1 - clamp(p.life / p.max, 0, 1)) * 0.1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.scale(grow, grow);
      glowText(ctx, p.text, 0, 0, p.size, p.color);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (g.fever > 0) {
      const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.36, VW / 2, VH / 2, VH * 0.78);
      vg.addColorStop(0, 'rgba(255,193,77,0)');
      vg.addColorStop(1, 'rgba(255,150,40,' + clamp(g.fever / 6, 0, 1) * 0.22 + ')');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
    }
    if (g.flash > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(g.flash, 0, 0.55);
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
      if (seg.type === 'rest') drawRestScene(ctx, g, seg);
      else if (seg.type === 'prep') {
        const prof = Profiles.active();
        Avatar.draw(ctx, 800, 838, 270, prof, { t: g.elapsed, squat: 0.05 }, {});
      } else drawWorkScene(ctx, g, seg);
      ctx.restore();
    }

    drawInputOverlay(ctx);
    if (g) drawFx(ctx, g);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /* ---------------------------------------------------------------- *
   * 15. 키보드 · 터치 · 화면 탭 입력
   * ---------------------------------------------------------------- */
  function canControl() {
    return state.screen === 'play' && game && !state.paused && !state.finished && !state.countdown;
  }
  function lungeTap(side) {
    const g = game; if (!g) return;
    const seg = curSeg(g);
    if (!seg || seg.type !== 'lunge') return;
    const L = g.lunge;
    if (L.phase === 'trans') return;
    if (side !== L.phase) {
      if (L.phase === 'left' || L.phase === 'right') {
        popup(L.phase === 'left' ? '지금은 왼쪽 런지!' : '지금은 오른쪽 런지!', 800, 470, '#ff8f9d', 42);
        Sound.missSoft();
      }
      return;
    }
    if (g.rep.cool > 0) return;
    g.rep.vis = 0.8;
    completeRep(g, 'lunge', 0.62);
  }
  function handleKeyDown(key) {
    if (MFA.Battle && MFA.Battle.isActive && MFA.Battle.isActive()) return;
    if (!canControl()) return;
    const g = game;
    const seg = curSeg(g);
    const k = key;
    if (seg.type === 'rest') {
      if (k === 'a' || k === 'A' || k === 'ArrowLeft' || k === 'j' || k === 'J') { popNearestBalloon('L'); return; }
      if (k === 'd' || k === 'D' || k === 'ArrowRight' || k === 'k' || k === 'K') { popNearestBalloon('R'); return; }
      if (k === ' ' || k === 'ArrowDown' || k === 's' || k === 'S') { popNearestBalloon('T'); return; }
      return;
    }
    if (seg.type === 'prep') return;
    if (seg.type === 'lunge') {
      if (k === 'a' || k === 'A' || k === 'ArrowLeft' || k === 'j' || k === 'J') { lungeTap('left'); return; }
      if (k === 'd' || k === 'D' || k === 'ArrowRight' || k === 'k' || k === 'K') { lungeTap('right'); return; }
      if (k === ' ' || k === 'ArrowDown' || k === 's' || k === 'S' || k === 'ArrowUp' || k === 'w' || k === 'W') { lungeTap(g.lunge.phase === 'left' ? 'left' : 'right'); return; }
      return;
    }
    if (seg.type === 'abs') {
      if (k === 'a' || k === 'A' || k === 'ArrowLeft') { triggerTwist(-1); return; }
      if (k === 'd' || k === 'D' || k === 'ArrowRight') { triggerTwist(1); return; }
    }
    if (k === ' ' || k === 's' || k === 'S' || k === 'ArrowDown' || k === 'w' || k === 'W' || k === 'ArrowUp') {
      if (!touchInput.repHeld) touchInput.holdStart = performance.now();
      touchInput.repHeld = true;
      return;
    }
  }
  function handleKeyUp(key) {
    if (key === ' ' || key === 's' || key === 'S' || key === 'ArrowDown' || key === 'w' || key === 'W' || key === 'ArrowUp') {
      touchInput.repHeld = false;
    }
  }
  function handleStageTap(vx, vy) {
    const g = game; if (!g || state.paused || state.finished || state.countdown) return;
    const seg = curSeg(g);
    if (seg.type !== 'rest') return;
    for (const b of g.balloons) {
      if (!b.dead && Math.hypot(b.x - vx, b.y - vy) < b.r + 30) { popBalloon(b, 'tap'); break; }
    }
  }

  /* ---------------------------------------------------------------- *
   * 16. 일시정지 · 종료 · 실패 흐름
   * ---------------------------------------------------------------- */
  function pauseGame() {
    if (state.screen !== 'play' || state.finished || state.countdown || state.paused) return;
    if (MFA.Battle && MFA.Battle.isActive && MFA.Battle.isActive()) return;
    state.paused = true;
    touchInput.repHeld = false;
    resetArm(btnPauseRestart, '↻ 처음부터');
    resetArm(btnPauseHome, '🏠 홈으로');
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
  function openExitConfirm() {
    if (state.screen !== 'play' || state.finished) return;
    if (state.paused) return;
    if (state.countdown) { goHome(); return; }
    state.paused = true;
    touchInput.repHeld = false;
    $('screen-exit').classList.remove('hidden');
  }
  function closeExitConfirm(resume) {
    $('screen-exit').classList.add('hidden');
    if (resume) { state.paused = false; lastFrame = performance.now(); }
  }
  function exitToResult() {
    $('screen-exit').classList.add('hidden');
    state.paused = false;
    if (game) finishRound('time');
  }

  /* 두 단계 확인 버튼 (실수로 눌러 바로 리셋/이탈되지 않게) */
  const armStates = new WeakMap();
  function armClick(btn, normalText, confirmText, fn) {
    if (!btn) return;
    btn.addEventListener('click', () => {
      const st = armStates.get(btn) || { armed: false, timer: null };
      if (!st.armed) {
        st.armed = true;
        btn.textContent = confirmText;
        btn.classList.add('armed');
        clearTimeout(st.timer);
        st.timer = setTimeout(() => { st.armed = false; btn.textContent = normalText; btn.classList.remove('armed'); armStates.set(btn, st); }, 2600);
        armStates.set(btn, st);
        return;
      }
      clearTimeout(st.timer); st.armed = false; btn.textContent = normalText; btn.classList.remove('armed');
      armStates.set(btn, st);
      fn();
    });
  }
  function resetArm(btn, normalText) {
    if (!btn) return;
    const st = armStates.get(btn);
    if (st) { clearTimeout(st.timer); st.armed = false; }
    btn.textContent = normalText; btn.classList.remove('armed');
  }
  const btnPauseRestart = $('btn-pause-restart');
  const btnPauseHome = $('btn-pause-home');

  /* ---------------------------------------------------------------- *
   * 17. 설정 토글 · 프로필 편집 · 체중 모달
   * ---------------------------------------------------------------- */
  function toggleBgm() {
    const cur = Profiles.settings().bgm;
    Profiles.updateSettings({ bgm: !cur });
    Sound.ensure();
    if (!cur) {
      if (state.screen === 'play' && !state.finished) Sound.startBgm({ battle: false });
      Sound.tick();
    } else {
      Sound.stopBgm();
    }
    refreshHome();
  }
  function toggleSfx() {
    const cur = Profiles.settings().sfx;
    Profiles.updateSettings({ sfx: !cur });
    Sound.ensure();
    refreshHome();
    if (!cur) Sound.tick();
  }
  function toggleComfort() {
    const cur = comfortOn();
    Profiles.updateSettings({ comfort: !cur });
    applyComfortClass();
    resizeCanvas();
    refreshHome();
    Sound.tick();
  }
  function toggleMirror() {
    const cur = mirrorOn();
    Profiles.updateSettings({ mirror: !cur });
    applyComfortClass();
    refreshHome();
    Sound.tick();
  }
  function toggleOverlay() {
    const sf = Profiles.settings();
    if (comfortOn()) Profiles.updateSettings({ comfort: false, overlay: true });
    else Profiles.updateSettings({ overlay: sf.overlay === false });
    applyComfortClass();
    resizeCanvas();
    refreshHome();
    Sound.tick();
  }
  function toggleHeartsMode() {
    const cur = Profiles.settings().heartsMode === 'challenge';
    Profiles.updateSettings({ heartsMode: cur ? 'infinite' : 'challenge' });
    refreshHome();
    Sound.tick();
  }

  let editingPid = null, editingColor = null;
  function renderSwatches() {
    const el = $('prof-swatches'); if (!el) return;
    el.innerHTML = Profiles.COLORS.map((c) => '<button type="button" class="swatch' + (String(c).toLowerCase() === String(editingColor).toLowerCase() ? ' on' : '') + '" data-color="' + c + '" style="--sw:' + c + '" aria-label="색상 ' + c + '"></button>').join('');
  }
  function openProfileModal(pid) {
    const p = Profiles.get(pid); if (!p) return;
    editingPid = pid; editingColor = p.color;
    $('prof-name-input').value = p.name;
    renderSwatches();
    const info = Profiles.levelInfo(p.xp); const st = Profiles.stageOf(info.level);
    $('prof-stats').innerHTML = '<span>LV.' + info.level + ' · ' + st.emoji + ' ' + st.name + '</span><span>누적 ' + p.totalPlays + '판 · 배틀 ' + p.battleWins + '승 ' + p.battleLosses + '패</span>';
    $('profile-modal').classList.remove('hidden');
    setTimeout(() => { try { $('prof-name-input').focus(); } catch (e) { /* ignore */ } }, 30);
  }
  function openWeightModal() {
    const p = Profiles.active();
    const c = Profiles.challengeOf(p);
    $('weight-modal-note').textContent = '체중은 ' + p.name + ' 프로필에만 저장되며 다른 가족 프로필에는 표시되지 않아요.';
    $('weight-start-input').value = c.startKg != null ? c.startKg : '';
    $('weight-current-input').value = c.currentKg != null ? c.currentKg : '';
    $('weight-modal').classList.remove('hidden');
  }

  /* ---------------------------------------------------------------- *
   * 18. 메인 루프 · 이벤트 · 초기화
   * ---------------------------------------------------------------- */
  function tick(now) {
    requestAnimationFrame(tick);
    const dtMs = Math.min(64, (now - lastFrame) || 16.7);
    lastFrame = now;
    const dt = dtMs / 1000;
    if (state.engine) {
      try { state.engine.update(now); } catch (e) { /* ignore */ }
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
    /* 홈 모드 카드 */
    document.querySelectorAll('.mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        const mode = card.getAttribute('data-mode');
        if (getMode(mode)) openCameraScreen(mode);
      });
    });
    /* 홈 토글 */
    $('btn-bgm').addEventListener('click', toggleBgm);
    $('btn-sfx').addEventListener('click', toggleSfx);
    $('btn-comfort').addEventListener('click', toggleComfort);
    $('btn-fullscreen-home').addEventListener('click', toggleFullscreen);
    $('btn-hud-bgm').addEventListener('click', toggleBgm);
    $('btn-hud-sfx').addEventListener('click', toggleSfx);
    $('btn-hud-comfort').addEventListener('click', toggleComfort);
    $('btn-overlay').addEventListener('click', toggleOverlay);
    $('btn-hud-mirror').addEventListener('click', toggleMirror);
    $('btn-fullscreen-hud').addEventListener('click', toggleFullscreen);
    $('btn-fullscreen-cam').addEventListener('click', toggleFullscreen);
    $('btn-cam-comfort').addEventListener('click', toggleComfort);
    $('btn-cam-mirror').addEventListener('click', toggleMirror);
    $('btn-cam-hearts').addEventListener('click', toggleHeartsMode);
    $('btn-bs-comfort').addEventListener('click', toggleComfort);
    $('btn-fullscreen-bs').addEventListener('click', toggleFullscreen);
    $('btn-battle-fullscreen').addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', updateFullscreenLabels);
    document.addEventListener('webkitfullscreenchange', updateFullscreenLabels);

    /* 가족 캐릭터 바 (이벤트 위임) */
    const fb = $('family-bar');
    fb.addEventListener('click', (e) => {
      const edit = e.target.closest('.prof-edit');
      if (edit) { e.stopPropagation(); openProfileModal(edit.getAttribute('data-edit')); return; }
      const card = e.target.closest('.prof-card');
      if (card) {
        const pid = card.getAttribute('data-pid');
        Profiles.setActive(pid);
        Sound.ensure(); Sound.tick();
        refreshHome();
      }
    });
    fb.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('.prof-card');
      if (card && !e.target.closest('.prof-edit')) {
        e.preventDefault();
        Profiles.setActive(card.getAttribute('data-pid'));
        refreshHome();
      }
    });
    /* 프로필 편집 모달 */
    $('prof-swatches').addEventListener('click', (e) => {
      const sw = e.target.closest('.swatch');
      if (!sw) return;
      editingColor = sw.getAttribute('data-color');
      renderSwatches();
    });
    $('btn-prof-save').addEventListener('click', () => {
      if (editingPid) Profiles.updateProfile(editingPid, { name: $('prof-name-input').value, color: editingColor });
      $('profile-modal').classList.add('hidden');
      Sound.tick();
      refreshHome();
    });
    $('btn-prof-cancel').addEventListener('click', () => { $('profile-modal').classList.add('hidden'); });

    /* 감량 챌린지 위젯 (이벤트 위임) */
    $('weight-widget').addEventListener('click', (e) => {
      if (e.target.closest('#btn-weight-enable')) {
        Profiles.updateChallenge(Profiles.activeId(), { enabled: true });
        Sound.tick(); refreshHome(); return;
      }
      if (e.target.closest('#btn-weight-input')) { openWeightModal(); return; }
      if (e.target.closest('#btn-routine')) {
        Sound.ensure();
        openCameraScreen('routine');
      }
    });
    $('btn-weight-save').addEventListener('click', () => {
      const s = $('weight-start-input').value.trim(), c = $('weight-current-input').value.trim();
      const patch = {};
      patch.startKg = s === '' ? null : Number(s);
      patch.currentKg = c === '' ? null : Number(c);
      if (patch.startKg == null && patch.currentKg == null) { Profiles.updateChallenge(Profiles.activeId(), { startKg: null, currentKg: null }); }
      else {
        if (patch.startKg == null) { const cur = Profiles.challengeOf(Profiles.active()); patch.startKg = cur.startKg; }
        if (patch.currentKg == null) { const cur2 = Profiles.challengeOf(Profiles.active()); patch.currentKg = cur2.currentKg; }
        Profiles.updateChallenge(Profiles.activeId(), patch);
      }
      $('weight-modal').classList.add('hidden');
      Sound.tick();
      refreshHome();
    });
    $('btn-weight-cancel').addEventListener('click', () => { $('weight-modal').classList.add('hidden'); });

    /* 2인 배틀 */
    $('btn-battle').addEventListener('click', () => { if (MFA.Battle) MFA.Battle.openSetup(); });
    $('btn-result-battle').addEventListener('click', () => { if (MFA.Battle) MFA.Battle.openSetup(); });

    /* 카메라 화면 */
    $('btn-cam-back').addEventListener('click', () => goHome());
    $('btn-cam-on').addEventListener('click', () => { startCamera(); });
    $('btn-cam-start').addEventListener('click', () => { if (state.modeId) startCountdown(state.modeId); });
    $('btn-cam-touch').addEventListener('click', () => { stopCamera(); if (state.modeId) startCountdown(state.modeId); });
    $('btn-cam-switch').addEventListener('click', async () => {
      await refreshCameraList();
      if (!camCtl.devices.length) { $('cam-error').textContent = '이 브라우저에서는 카메라 목록을 읽을 수 없어요. 카메라 권한을 허용해 보세요.'; $('cam-error').classList.remove('hidden'); return; }
      let idx = camCtl.devices.findIndex((d) => d.deviceId === camCtl.deviceId);
      const next = camCtl.devices[(idx + 1) % camCtl.devices.length];
      camCtl.savePref(next.deviceId);
      const sel = $('cam-device-select'); if (sel) sel.value = next.deviceId;
      await startCamera(next.deviceId);
    });
    $('cam-device-select').addEventListener('change', async (e) => {
      const id = e.target.value || null;
      camCtl.savePref(id);
      if (state.stream || state.useCamera) await startCamera(id);
    });
    document.querySelectorAll('#reps-chips .chip').forEach((b) => {
      b.addEventListener('click', () => {
        Profiles.updateSettings({ reps: Number(b.dataset.reps) });
        Sound.tick();
        renderGuideSteps(getGuideInfo(state.modeId));
      });
    });
    document.querySelectorAll('#sets-chips .chip').forEach((b) => {
      b.addEventListener('click', () => {
        Profiles.updateSettings({ sets: Number(b.dataset.sets) });
        Sound.tick();
        renderGuideSteps(getGuideInfo(state.modeId));
      });
    });
    document.querySelectorAll('#cardio-chips-group .chip').forEach((b) => {
      b.addEventListener('click', () => {
        Profiles.updateSettings({ cardioSub: b.dataset.cardio });
        Sound.tick();
        renderGuideSteps(getGuideInfo(state.modeId));
      });
    });

    /* 카운트다운 */
    $('btn-cd-skip').addEventListener('click', skipCountdown);
    $('btn-cd-cancel').addEventListener('click', () => goHome());

    /* 일시정지 / 종료 */
    $('btn-pause').addEventListener('click', pauseGame);
    $('btn-hud-quit').addEventListener('click', openExitConfirm);
    $('btn-resume').addEventListener('click', resumeGame);
    armClick($('btn-pause-restart'), '↻ 처음부터', '⚠️ 정말 처음부터? 한 번 더!', restartGame);
    armClick($('btn-pause-home'), '🏠 홈으로', '⚠️ 정말 홈으로? 한 번 더!', goHome);
    $('btn-exit-resume').addEventListener('click', () => closeExitConfirm(true));
    $('btn-exit-result').addEventListener('click', exitToResult);
    $('btn-exit-home').addEventListener('click', () => { closeExitConfirm(false); goHome(); });
    $('btn-fail-result').addEventListener('click', () => { $('screen-fail').classList.add('hidden'); if (game) finishRound('down'); });
    $('btn-fail-restart').addEventListener('click', () => { $('screen-fail').classList.add('hidden'); if (state.modeId) startCountdown(state.modeId); });
    $('btn-fail-home').addEventListener('click', () => { $('screen-fail').classList.add('hidden'); goHome(); });

    /* 결과 */
    $('btn-retry').addEventListener('click', () => {
      $('screen-result').classList.add('hidden');
      $('levelup-modal').classList.add('hidden');
      if (state.modeId) startCountdown(state.modeId);
    });
    $('btn-home').addEventListener('click', () => { $('levelup-modal').classList.add('hidden'); goHome(); });
    $('btn-lvup-ok').addEventListener('click', () => { $('levelup-modal').classList.add('hidden'); Sound.tick(); });

    /* 캔버스 탭 (휴식 풍선) */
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
      if (e.key === 'Escape' && state.screen === 'play' && !state.finished) {
        if (state.countdown) { goHome(); return; }
        if (state.paused) {
          if (!$('screen-exit').classList.contains('hidden')) closeExitConfirm(true);
          else resumeGame();
        } else pauseGame();
        return;
      }
      handleKeyDown(e.key);
    });
    document.addEventListener('keyup', (e) => { handleKeyUp(e.key); });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.screen === 'play' && !state.finished && !state.countdown && !state.paused) pauseGame();
    });
    window.addEventListener('resize', () => {
      resizeCanvas();
      if (game) updatePlaywrapLayout(curSeg(game).type);
    });
    window.addEventListener('orientationchange', () => setTimeout(() => { resizeCanvas(); if (game) updatePlaywrapLayout(curSeg(game).type); }, 250));
    if (window.ResizeObserver) {
      try { new ResizeObserver(() => resizeCanvas()).observe($('stage')); } catch (e) { /* ignore */ }
    }
    /* UNUSED hook guard for arm button var init order */
    function noop() {}
    void noop;
  }

  function init() {
    Profiles.load();
    fxCanvas.el = $('fx');
    if (fxCanvas.el) fxCanvas.ctx = fxCanvas.el.getContext('2d');
    bindEvents();
    applyComfortClass();
    updateFullscreenLabels();
    refreshHome();
    requestAnimationFrame(tick);

    /* QA/자동화용 훅 (게임 동작에는 영향 없음) */
    window.__motionFit = {
      get state() { return state; },
      get game() { return game; },
      Profiles: Profiles,
      setProfile: function (id) { Profiles.setActive(id); refreshHome(); },
      openMode: function (modeId) { openCameraScreen(modeId); },
      startMode: function (modeId, useTouch) { if (useTouch) stopCamera(); else { /* camera off */ stopCamera(); } state.useCamera = false; openCameraScreen(modeId); startCountdown(modeId); },
      skipCountdown: skipCountdown,
      finishNow: function (reason) { if (game) finishRound(reason || 'victory'); },
      grantXp: function (id, n) { const r = Profiles.addXp(id || Profiles.activeId(), n); refreshHome(); return r; },
      score: function (n) { if (game) game.score += n; },
      setReps: function (n) { Profiles.updateSettings({ reps: n }); },
      setSets: function (n) { Profiles.updateSettings({ sets: n }); },
      setCardioSub: function (s) { Profiles.updateSettings({ cardioSub: s }); },
      speedUp: function (dt) { if (state.screen === 'play' && !state.finished && !state.paused && !state.countdown && game) { updatePlay(dt); updateHudDom(); } },
      endRound: function (reason) { finishRound(reason || 'time'); },
      toggleFullscreen: toggleFullscreen,
      refreshHome: refreshHome
    };
    MFA.app = {
      goHome: goHome,
      hideAllScreens: hideAllScreens,
      refreshHome: refreshHome,
      openCameraScreen: openCameraScreen,
      startCountdown: startCountdown,
      applyComfortClass: applyComfortClass,
      updateFullscreenLabels: updateFullscreenLabels,
      toggleComfort: toggleComfort,
      toggleFullscreen: toggleFullscreen
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
