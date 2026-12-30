/* =====================================================================
   avatar.js — 모션 핏 아케이드 v2
   순수 Canvas 2D 진화 아바타 (외부 이미지 0개 · shadowBlur 0개 저비용 렌더)
   LV.1~2 새싹 루키 → LV.3~4 땀방울 러너(머리띠) → LV.5~7 파워 파이터(글러브+덤벨)
   → LV.8~11 네온 히어로(망토+오라) → LV.12+ 챔피언 마스터(왕관+번개)
   ===================================================================== */
'use strict';
(function () {
  const MFA = (window.MFA = window.MFA || {});
  const TAU = Math.PI * 2;
  const clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  const lerp = function (a, b, t) { return a + (b - a) * t; };

  function shade(hex, amt) {
    let h = String(hex || '#3ef0d0').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (amt >= 0) { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; }
    else { r *= (1 + amt); g *= (1 + amt); b *= (1 + amt); }
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
  }
  function rgba(hex, a) {
    let h = String(hex || '#3ef0d0').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function stageIdxOf(profile) {
    let lv = 1;
    if (profile && MFA.Profiles) lv = MFA.Profiles.levelInfo(profile.xp || 0).level;
    else if (profile && profile._lv) lv = profile._lv;
    let idx = 0;
    for (let i = 0; i < 5; i++) { if (lv >= [1, 3, 5, 8, 12][i]) idx = i; }
    return idx;
  }

  /* ---------- 공통 파츠 ---------- */
  function drawHeadband(ctx, hx, hy, r, color, t, dir) {
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = r * 0.24;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(hx, hy, r * 0.94, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.13;
    ctx.beginPath();
    ctx.arc(hx, hy, r * 0.94, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    /* 머리띠 꼬리 */
    const fl = Math.sin(t * 7) * r * 0.22;
    ctx.strokeStyle = color;
    ctx.lineWidth = r * 0.16;
    const bx = hx + dir * r * 0.9, by = hy - r * 0.42;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + dir * r * 0.55, by + fl, bx + dir * r * 0.95, by + r * 0.28 + fl); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + dir * r * 0.4, by + r * 0.2 - fl, bx + dir * r * 0.8, by + r * 0.52 - fl); ctx.stroke();
    ctx.restore();
  }

  function drawCrown(ctx, hx, hy, r, t) {
    ctx.save();
    ctx.fillStyle = '#ffd24a';
    ctx.strokeStyle = '#a06a00';
    ctx.lineWidth = r * 0.08;
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.72, hy - r * 0.62);
    ctx.lineTo(hx - r * 0.86, hy - r * 1.28);
    ctx.lineTo(hx - r * 0.32, hy - r * 0.92);
    ctx.lineTo(hx, hy - r * 1.46);
    ctx.lineTo(hx + r * 0.32, hy - r * 0.92);
    ctx.lineTo(hx + r * 0.86, hy - r * 1.28);
    ctx.lineTo(hx + r * 0.72, hy - r * 0.62);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff5c8a';
    ctx.beginPath(); ctx.arc(hx, hy - r * 0.78, r * 0.14, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3ef0d0';
    ctx.beginPath(); ctx.arc(hx - r * 0.48, hy - r * 0.76, r * 0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(hx + r * 0.48, hy - r * 0.76, r * 0.1, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawBolts(ctx, cx, cy, span, t, u) {
    ctx.save();
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 2.2 * u;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const ph = (t * 1.7 + i * 1.3) % 3;
      if (ph > 1.25) continue;
      const side = i === 1 ? -1 : 1;
      const bx = cx + side * span * (0.55 + 0.1 * i);
      const by = cy - span * (0.5 + 0.25 * Math.sin(t * 3 + i));
      ctx.globalAlpha = 0.85 - ph * 0.5;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + side * 2.5 * u, by + 4.5 * u);
      ctx.lineTo(bx - side * 1.5 * u, by + 5 * u);
      ctx.lineTo(bx + side * 3.5 * u, by + 11 * u);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCape(ctx, sx, sy, hx, hy, w, color, t, u) {
    ctx.save();
    const wave = Math.sin(t * 5) * 3 * u;
    ctx.fillStyle = shade(color, -0.38);
    ctx.strokeStyle = rgba('#ffffff', 0.35);
    ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    ctx.moveTo(sx - w, sy - 2 * u);
    ctx.quadraticCurveTo(sx - w * 2.2, (sy + hy) / 2 + wave, sx - w * 2.0 + wave, hy + 20 * u);
    ctx.quadraticCurveTo(sx - w * 0.8, hy + 15 * u - wave, sx, hy + 18 * u);
    ctx.quadraticCurveTo(sx + w * 0.8, hy + 15 * u + wave, sx + w * 2.0 + wave, hy + 20 * u);
    ctx.quadraticCurveTo(sx + w * 2.2, (sy + hy) / 2 - wave, sx + w, sy - 2 * u);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function drawAura(ctx, cx, cy, r, color, t) {
    ctx.save();
    const g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
    g.addColorStop(0, rgba(color, 0.28));
    g.addColorStop(0.6, rgba(color, 0.12));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(color, 0.55);
    ctx.lineWidth = Math.max(1.5, r * 0.012);
    ctx.setLineDash([r * 0.12, r * 0.1]);
    ctx.lineDashOffset = -t * r * 0.35;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.82, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  function drawWings(ctx, cx, cy, span, color, t, alpha) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    const flap = Math.sin(t * 9) * 0.16;
    for (let side = -1; side <= 1; side += 2) {
      ctx.fillStyle = rgba(color, 0.42);
      ctx.strokeStyle = rgba('#ffffff', 0.65);
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 3; i++) {
        const len = span * (1 - i * 0.22);
        const a = (side > 0 ? -0.55 : Math.PI + 0.55) + side * (i * 0.28) + side * flap;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(cx + Math.cos(a) * len * 0.55, cy + Math.sin(a) * len * 0.55 - len * 0.3,
          cx + Math.cos(a) * len, cy + Math.sin(a) * len * 0.75 + len * 0.1);
        ctx.quadraticCurveTo(cx + Math.cos(a) * len * 0.5, cy + Math.sin(a) * len * 0.4 + len * 0.22, cx, cy + 8);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* =====================================================================
     서 있는 아바타
     draw(ctx, cx, feetY, height, profile, pose, opts)
     ===================================================================== */
  function draw(ctx, cx, feetY, height, profile, pose, opts) {
    pose = pose || {};
    opts = opts || {};
    const t = pose.t || 0;
    const stIdx = opts.stageIdx != null ? opts.stageIdx : stageIdxOf(profile);
    const color = (profile && profile.color) || '#3ef0d0';
    const hair = (profile && profile.hair) || '#2b2136';
    const u = height / 100;
    const sq = clamp(pose.squat || 0, 0, 1.3);
    const jp = clamp(pose.jump || 0, 0, 1.5);
    const ln = clamp(pose.lunge || 0, -1, 1) + clamp(pose.lungeDir || 0, -1, 1);
    const pL = clamp(pose.punchL || 0, 0, 1);
    const pR = clamp(pose.punchR || 0, 0, 1);
    const aL = clamp(pose.armL || 0, 0, 1.2);
    const aR = clamp(pose.armR || 0, 0, 1.2);
    const rw = clamp(pose.row || 0, 0, 1.2);
    const wg = clamp(pose.wing || 0, 0, 1.2);
    const wings = clamp(pose.wings || 0, 0, 1);

    const breathe = Math.sin(t * 2.6) * 0.7 * u;
    const bobX = ln * 5 * u;
    const jumpY = -jp * 24 * u;

    ctx.save();
    ctx.translate(cx + bobX, feetY + jumpY);

    /* 오라 (네온 히어로+) */
    if (stIdx >= 3) drawAura(ctx, 0, -50 * u, 78 * u, color, t);
    /* 날개 (등 모드 날개 점프/비행) */
    if (wings > 0.02) drawWings(ctx, 0, -52 * u, 64 * u, color, t, wings);

    const hipY = (-40 + sq * 12 + Math.abs(ln) * 8) * u;
    const shY = (-67 + sq * 10 + Math.abs(ln) * 6) * u + breathe;
    const headY = (-84 + sq * 12 + Math.abs(ln) * 6) * u + breathe;
    const headR = 15.5 * u;

    /* 망토 (몸 뒤) */
    if (stIdx >= 3) drawCape(ctx, 0, shY + 4 * u, 0, hipY, 13 * u, color, t, u);

    /* --- 다리 --- */
    const kneeOut = (8 + sq * 6 + Math.abs(ln) * 5) * u;
    const footSpread = (11 + Math.abs(ln) * 4) * u;
    const midKneeY = (-19 + sq * 3) * u;
    const legCol = shade(color, -0.52);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = legCol;
    ctx.lineWidth = 7.5 * u;
    ctx.beginPath(); ctx.moveTo(-6 * u, hipY); ctx.lineTo(-kneeOut, midKneeY); ctx.lineTo(-footSpread, -2 * u); ctx.stroke();
    ctx.strokeStyle = shade(color, -0.4);
    ctx.beginPath(); ctx.moveTo(6 * u, hipY); ctx.lineTo(kneeOut, midKneeY); ctx.lineTo(footSpread, -2 * u); ctx.stroke();
    /* 신발 */
    ctx.fillStyle = shade(color, -0.05);
    ctx.beginPath(); ctx.ellipse(-footSpread - 2 * u, -1.5 * u, 8 * u, 4.2 * u, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(footSpread + 2 * u, -1.5 * u, 8 * u, 4.2 * u, 0, 0, TAU); ctx.fill();

    /* --- 몸통 --- */
    const bw = 13 * u, tw = 11.5 * u;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-tw, shY);
    ctx.quadraticCurveTo(-bw - 1 * u, (shY + hipY) / 2, -9.5 * u, hipY + 1 * u);
    ctx.quadraticCurveTo(0, hipY + 5 * u, 9.5 * u, hipY + 1 * u);
    ctx.quadraticCurveTo(bw + 1 * u, (shY + hipY) / 2, tw, shY);
    ctx.quadraticCurveTo(0, shY - 5 * u, -tw, shY);
    ctx.closePath();
    ctx.fill();
    /* 배 부분 포인트 */
    ctx.fillStyle = shade(color, 0.35);
    ctx.beginPath(); ctx.ellipse(0, lerp(hipY, shY, 0.38), 5.2 * u, 7.5 * u, 0, 0, TAU); ctx.fill();

    /* --- 팔 --- */
    function arm(side, punch, raise, row) {
      /* side: -1 왼쪽, +1 오른쪽 */
      const sx = side * 11 * u, sy = shY + 4 * u;
      let ex, ey, hx, hy;
      const restX = side * (17 + sq * 3) * u, restY = sy + 18 * u;
      const restHX = side * 19 * u, restHY = sy + 29 * u;
      /* 기본 (걷기 흔들림) */
      ex = restX; ey = restY; hx = restHX; hy = restHY;
      if (punch > 0.01) {
        /* 펀치: 앞으로 쭉 뻗기 */
        ex = side * lerp(17, 24, punch) * u;
        ey = sy + lerp(18, 2, punch) * u;
        hx = side * lerp(19, 34, punch) * u;
        hy = sy + lerp(29, -4, punch) * u;
      } else if (raise > 0.01) {
        /* 사이드 레이즈 / 숄더 프레스 */
        ex = side * lerp(17, 24, raise) * u;
        ey = sy + lerp(18, -4, raise) * u;
        hx = side * lerp(19, 20 + 10 * raise, raise) * u;
        hy = sy + lerp(29, -26, raise) * u;
      } else if (row > 0.01) {
        /* 로우: 팔꿈치를 뒤로 당김 */
        ex = side * lerp(17, 27, row) * u;
        ey = sy + lerp(18, 8, row) * u;
        hx = side * lerp(19, 11, row) * u;
        hy = sy + lerp(29, 12, row) * u;
      } else if (wg > 0.01) {
        /* W-레이즈: 양팔을 넓게 벌려 위로 */
        ex = side * lerp(17, 25, wg) * u;
        ey = sy + lerp(18, -2, wg) * u;
        hx = side * lerp(19, 30, wg) * u;
        hy = sy + lerp(29, -20, wg) * u;
      }
      /* 소매 */
      ctx.strokeStyle = shade(color, 0.12);
      ctx.lineWidth = 6.5 * u;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
      /* 팔뚝(피부) */
      ctx.strokeStyle = '#ffdfc4';
      ctx.lineWidth = 5.2 * u;
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
      /* 손 / 글러브 */
      if (stIdx >= 2) {
        ctx.fillStyle = (punch > 0.05 || raise > 0.05 || row > 0.05) ? '#ff6b7d' : shade(color, -0.15);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4 * u;
        ctx.beginPath(); ctx.arc(hx, hy, 5.4 * u, 0, TAU); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = '#ffdfc4';
        ctx.beginPath(); ctx.arc(hx, hy, 4.2 * u, 0, TAU); ctx.fill();
      }
      /* 미니 덤벨 (파워 파이터+, 대기 중일 때 오른손에) */
      if (stIdx >= 2 && pose.idle && side > 0 && punch < 0.05 && raise < 0.05 && row < 0.05) {
        ctx.save();
        ctx.translate(hx, hy + 5 * u);
        ctx.strokeStyle = '#c9d7ea'; ctx.lineWidth = 2 * u;
        ctx.beginPath(); ctx.moveTo(-6 * u, 0); ctx.lineTo(6 * u, 0); ctx.stroke();
        ctx.fillStyle = '#9a8cff';
        ctx.fillRect(-8 * u, -3 * u, 3.2 * u, 6 * u);
        ctx.fillRect(4.8 * u, -3 * u, 3.2 * u, 6 * u);
        ctx.restore();
      }
    }
    /* 뒤쪽 팔 먼저 그리지 않고 단순하게 양팔 함께 */
    arm(-1, pL, aL, rw, wg);
    arm(1, pR, aR, rw, wg);

    /* --- 머리 --- */
    ctx.fillStyle = '#ffe4c9';
    ctx.beginPath(); ctx.arc(0, headY, headR, 0, TAU); ctx.fill();
    /* 머리카락 */
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(0, headY, headR * 1.04, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(headR * 0.55, headY - headR * 0.22, 0, headY - headR * 0.42);
    ctx.quadraticCurveTo(-headR * 0.6, headY - headR * 0.2, -headR * 1.0, headY - headR * 0.14);
    ctx.closePath();
    ctx.fill();
    /* 얼굴 */
    const blink = (t % 3.4) > 3.22;
    ctx.fillStyle = '#231a2b';
    if (blink || pose.happy) {
      ctx.strokeStyle = '#231a2b'; ctx.lineWidth = 1.6 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-headR * 0.36, headY + headR * 0.02, headR * 0.16, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(headR * 0.36, headY + headR * 0.02, headR * 0.16, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.ellipse(-headR * 0.36, headY, headR * 0.13, headR * 0.18, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(headR * 0.36, headY, headR * 0.13, headR * 0.18, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-headR * 0.3, headY - headR * 0.07, headR * 0.05, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(headR * 0.42, headY - headR * 0.07, headR * 0.05, 0, TAU); ctx.fill();
    }
    /* 볼터치 */
    ctx.fillStyle = 'rgba(255,120,140,.35)';
    ctx.beginPath(); ctx.ellipse(-headR * 0.62, headY + headR * 0.32, headR * 0.16, headR * 0.1, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(headR * 0.62, headY + headR * 0.32, headR * 0.16, headR * 0.1, 0, 0, TAU); ctx.fill();
    /* 입 */
    ctx.strokeStyle = '#7a3540'; ctx.lineWidth = 1.5 * u; ctx.lineCap = 'round';
    ctx.beginPath();
    if (pose.happy || pL > 0.3 || pR > 0.3) ctx.arc(0, headY + headR * 0.34, headR * 0.26, 0.15, Math.PI - 0.15);
    else ctx.arc(0, headY + headR * 0.3, headR * 0.2, 0.3, Math.PI - 0.3);
    ctx.stroke();

    /* 장신구 */
    if (stIdx >= 1) drawHeadband(ctx, 0, headY, headR, shade(color, 0.25), t, 1);
    if (stIdx >= 4) { drawCrown(ctx, 0, headY, headR, t); drawBolts(ctx, 0, -55 * u, 70 * u, t, u); }

    ctx.restore();
  }

  /* =====================================================================
     매트에 누운 아바타 (레그레이즈 · Abs)
     drawMat(ctx, hipX, hipY, len, profile, pose, opts)
     pose: { t, crunch, twist, legRaise, legsUp, stageIdx }
     ===================================================================== */
  function drawMat(ctx, hipX, hipY, len, profile, pose, opts) {
    pose = pose || {};
    opts = opts || {};
    const t = pose.t || 0;
    const stIdx = opts.stageIdx != null ? opts.stageIdx : stageIdxOf(profile);
    const color = (profile && profile.color) || '#3ef0d0';
    const hair = (profile && profile.hair) || '#2b2136';
    const u = len / 150;
    const cr = clamp(pose.crunch || 0, 0, 1.25);
    const tw = clamp(pose.twist || 0, -1.2, 1.2);
    const lr = clamp(pose.legRaise || 0, 0, 1.2);

    const torsoLen = 52 * u, legLen = 62 * u;
    const angT = (cr * 58 * Math.PI / 180) + tw * 0.12;         /* 상체 들기 각도 */
    const angL = lr * 82 * Math.PI / 180;                        /* 다리 올리기 각도 */

    const shX = hipX - Math.cos(angT) * torsoLen;
    const shY = hipY - Math.sin(angT) * torsoLen;
    const headX = hipX - Math.cos(angT) * (torsoLen + 17 * u);
    const headY = hipY - Math.sin(angT) * (torsoLen + 17 * u);
    const footX = hipX + Math.cos(angL) * legLen;
    const footY = hipY - Math.sin(angL) * legLen;
    const headR = 15 * u;

    ctx.save();
    /* 망토 (히어로+) — 매트에 깔린 느낌 */
    if (stIdx >= 3) {
      ctx.fillStyle = shade(color, -0.4);
      ctx.beginPath();
      ctx.moveTo(hipX + 8 * u, hipY + 4 * u);
      ctx.quadraticCurveTo(hipX - 20 * u, hipY + 24 * u, hipX - 60 * u, hipY + 20 * u + Math.sin(t * 5) * 3 * u);
      ctx.lineTo(hipX - 58 * u, hipY + 8 * u);
      ctx.closePath(); ctx.fill();
      drawAura(ctx, hipX - 8 * u, hipY - 14 * u, 72 * u, color, t);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    /* 다리 */
    const legCol = shade(color, -0.45);
    const perpX = Math.cos(angL + Math.PI / 2), perpY = -Math.sin(angL + Math.PI / 2);
    for (let i = -1; i <= 1; i += 2) {
      const off = i * 5 * u;
      ctx.strokeStyle = i < 0 ? legCol : shade(color, -0.3);
      ctx.lineWidth = 8.5 * u;
      const mx = (hipX + footX) / 2 + perpX * off * 0.5;
      const my = (hipY + footY) / 2 + perpY * off * 0.5;
      ctx.beginPath(); ctx.moveTo(hipX + perpX * off * 0.5, hipY + perpY * off * 0.5); ctx.lineTo(mx, my); ctx.lineTo(footX + perpX * off, footY + perpY * off); ctx.stroke();
      ctx.fillStyle = shade(color, 0);
      ctx.beginPath(); ctx.arc(footX + perpX * off, footY + perpY * off, 5.2 * u, 0, TAU); ctx.fill();
    }
    /* 몸통 */
    ctx.strokeStyle = color;
    ctx.lineWidth = 17 * u;
    ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(shX, shY); ctx.stroke();
    ctx.strokeStyle = shade(color, 0.35);
    ctx.lineWidth = 5.5 * u;
    ctx.beginPath(); ctx.moveTo(lerp(hipX, shX, 0.25), lerp(hipY, shY, 0.25)); ctx.lineTo(lerp(hipX, shX, 0.68), lerp(hipY, shY, 0.68)); ctx.stroke();

    /* 팔: 크런치하면 무릎 쪽으로 뻗기 */
    const handX = lerp(shX, hipX + 18 * u, 0.55 + cr * 0.25);
    const handY = lerp(shY, hipY - 6 * u, 0.55 + cr * 0.25);
    ctx.strokeStyle = shade(color, 0.12);
    ctx.lineWidth = 6.5 * u;
    ctx.beginPath(); ctx.moveTo(shX, shY + 2 * u); ctx.lineTo(handX, handY + 3 * u); ctx.stroke();
    if (stIdx >= 2) {
      ctx.fillStyle = '#ff6b7d'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4 * u;
      ctx.beginPath(); ctx.arc(handX, handY + 2 * u, 5.2 * u, 0, TAU); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = '#ffdfc4';
      ctx.beginPath(); ctx.arc(handX, handY + 2 * u, 4 * u, 0, TAU); ctx.fill();
    }

    /* 머리 */
    ctx.fillStyle = '#ffe4c9';
    ctx.beginPath(); ctx.arc(headX, headY, headR, 0, TAU); ctx.fill();
    /* 머리카락 (뒤통수 쪽) */
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(headX, headY, headR * 1.04, Math.PI * 0.75, Math.PI * 1.75);
    ctx.quadraticCurveTo(headX - headR * 0.2, headY + headR * 0.2, headX - headR * 0.1, headY + headR * 0.55);
    ctx.closePath(); ctx.fill();
    /* 얼굴 (약간 위쪽을 바라보는 느낌) */
    const blink = (t % 3.4) > 3.22;
    ctx.fillStyle = '#231a2b';
    if (blink || cr > 0.6) {
      ctx.strokeStyle = '#231a2b'; ctx.lineWidth = 1.5 * u;
      ctx.beginPath(); ctx.arc(headX + headR * 0.1, headY - headR * 0.18, headR * 0.16, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(headX + headR * 0.55, headY - headR * 0.18, headR * 0.16, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.ellipse(headX + headR * 0.12, headY - headR * 0.18, headR * 0.12, headR * 0.17, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(headX + headR * 0.55, headY - headR * 0.18, headR * 0.12, headR * 0.17, 0, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = '#7a3540'; ctx.lineWidth = 1.4 * u;
    ctx.beginPath(); ctx.arc(headX + headR * 0.32, headY + headR * 0.08, headR * 0.22, 0.25, Math.PI - 0.25); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,140,.35)';
    ctx.beginPath(); ctx.ellipse(headX + headR * 0.72, headY + headR * 0.12, headR * 0.14, headR * 0.1, 0, 0, TAU); ctx.fill();

    if (stIdx >= 1) drawHeadband(ctx, headX, headY, headR, shade(color, 0.25), t, -1);
    if (stIdx >= 4) drawCrown(ctx, headX, headY, headR, t);
    ctx.restore();
  }

  /* =====================================================================
     애니메이션 레지스트리 (홈 카드 · 결과 · 레벨업 · 가이드 시범)
     ===================================================================== */
  const canvases = new Set();
  let raf = null;

  function demoPose(kind, t) {
    const p = { t: t };
    switch (kind) {
      case 'squat': {
        const k = (Math.sin(t * 2.6 - Math.PI / 2) + 1) / 2;
        p.squat = k * 0.95;
        return { mat: false, pose: p };
      }
      case 'lunge': {
        const k = Math.sin(t * 2.2);
        p.lunge = k * 0.9;
        p.squat = Math.abs(k) * 0.5;
        return { mat: false, pose: p };
      }
      case 'punch': {
        const k = Math.sin(t * 6.5);
        p.punchL = Math.max(0, k);
        p.punchR = Math.max(0, -k);
        return { mat: false, pose: p };
      }
      case 'legraise': {
        const k = (Math.sin(t * 2.4 - Math.PI / 2) + 1) / 2;
        p.legRaise = k * 0.95;
        return { mat: true, pose: p };
      }
      case 'abs': {
        const k = (Math.sin(t * 2.6 - Math.PI / 2) + 1) / 2;
        p.crunch = k * 1.0;
        p.twist = Math.sin(t * 5.2) * 0.5;
        return { mat: true, pose: p };
      }
      case 'arms': {
        const k = (Math.sin(t * 2.8 - Math.PI / 2) + 1) / 2;
        p.armL = k * 1.0; p.armR = k * 1.0;
        return { mat: false, pose: p };
      }
      case 'back': {
        const k = (Math.sin(t * 2.4 - Math.PI / 2) + 1) / 2;
        if (Math.floor(t / 1.8) % 2 === 0) { p.wing = k * 1.0; }
        else { p.row = k * 1.0; }
        return { mat: false, pose: p };
      }
      case 'battle': {
        const k = Math.sin(t * 3.2);
        p.squat = Math.max(0, k) * 0.8;
        p.punchL = Math.max(0, -k) * 0.7;
        return { mat: false, pose: p };
      }
      case 'cardio': {
        const k = Math.abs(Math.sin(t * 4.2));
        p.jump = k * 0.55;
        p.armL = 0.75 + 0.3 * Math.sin(t * 4.2);
        p.armR = 0.75 + 0.3 * Math.sin(t * 4.2);
        return { mat: false, pose: p };
      }
      case 'burpee': {
        const ph = (t % 2.2) / 2.2;
        if (ph < 0.45) { p.squat = (Math.sin(t * 14) * 0.5 + 0.5) * 0.9; p.armL = 0.1; p.armR = 0.1; }
        else if (ph < 0.8) { p.squat = 0.85; p.armL = 0.55; p.armR = 0.55; }
        else { p.jump = 0.5; p.armL = 1.0; p.armR = 1.0; }
        return { mat: false, pose: p };
      }
      case 'relay': {
        const seq = ['squat', 'lunge', 'arms', 'back', 'legraise', 'abs'];
        const kind = seq[Math.floor(t / 1.7) % seq.length];
        return demoPose(kind, t);
      }
      default: {
        const k = (Math.sin(t * 2.4 - Math.PI / 2) + 1) / 2;
        p.squat = k * 0.8;
        return { mat: false, pose: p };
      }
    }
  }

  function drawCanvas(c, t) {
    const P = MFA.Profiles;
    if (!P) return;
    const pid = c.dataset.pid || P.activeId();
    const profile = P.get(pid) || P.active();
    const kind = c.dataset.kind || 'card';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = c.getBoundingClientRect();
    const cssW = Math.max(8, Math.round(rect.width)), cssH = Math.max(8, Math.round(rect.height));
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    if (kind === 'demo') {
      const d = demoPose(c.dataset.demo || 'squat', t);
      if (d.mat) {
        drawMat(ctx, cssW * 0.5 + cssW * 0.05, cssH * 0.72, cssH * 0.95, profile, d.pose, {});
      } else {
        draw(ctx, cssW * 0.5, cssH * 0.97, cssH * 0.86, profile, d.pose, {});
      }
      return;
    }
    if (kind === 'result' || kind === 'lvup') {
      const pose = {
        t: t, happy: true,
        jump: Math.abs(Math.sin(t * 3.4)) * 0.42,
        armL: 0.75 + Math.sin(t * 5) * 0.2,
        armR: 0.75 + Math.cos(t * 5) * 0.2
      };
      draw(ctx, cssW * 0.5, cssH * 0.95, cssH * 0.86, profile, pose, {});
      return;
    }
    if (kind === 'big') {
      const pose = { t: t, armR: Math.max(0, Math.sin(t * 2.2)) * 0.75, squat: Math.max(0, Math.sin(t * 2.2 + 2)) * 0.18, idle: true };
      draw(ctx, cssW * 0.5, cssH * 0.97, cssH * 0.86, profile, pose, {});
      return;
    }
    /* card: 활성 캐릭터는 살짝 미니 스쿼트, 나머지는 잔잔한 아이들 */
    const active = pid === P.activeId();
    const pose = {
      t: t, idle: true,
      squat: active ? (Math.sin(t * 2.8 - Math.PI / 2) + 1) * 0.14 : 0,
      armR: active ? Math.max(0, Math.sin(t * 1.4)) * 0.45 : 0
    };
    draw(ctx, cssW * 0.5, cssH * 0.95, cssH * 0.86, profile, pose, {});
  }

  function loop(now) {
    raf = null;
    const t = now / 1000;
    for (const c of Array.from(canvases)) {
      if (!document.body.contains(c)) { canvases.delete(c); continue; }
      if (c.getClientRects().length === 0) continue;
      try { drawCanvas(c, t); } catch (e) { /* ignore */ }
    }
    if (canvases.size) raf = requestAnimationFrame(loop);
  }

  function refreshAnimations() {
    const found = document.querySelectorAll('canvas.avatar-canvas');
    const keep = new Set(found);
    for (const c of Array.from(canvases)) if (!keep.has(c)) canvases.delete(c);
    found.forEach((c) => canvases.add(c));
    if (canvases.size && !raf) raf = requestAnimationFrame(loop);
  }

  MFA.Avatar = {
    draw: draw,
    drawMat: drawMat,
    stageIdxOf: stageIdxOf,
    demoPose: demoPose,
    refreshAnimations: refreshAnimations,
    shade: shade,
    rgba: rgba
  };
})();
