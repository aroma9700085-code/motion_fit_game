/* =====================================================================
   battle.js — 모션 핏 아케이드 v2 · TV 가로모드 2인 배틀 (1P vs 2P)
   - 가족 4인 중 1P·2P 선택(중복 불가·자동 스왑) · 종목: 스쿼트 / 펀치&어깨 / 런지
   - 10초 준비 카운트다운(바로 시작/취소) → 60초 라운드
   - 카메라: 화면 왼쪽 절반 = 1P, 오른쪽 절반 = 2P (좌/우 독립 프레임 차분)
   - 터치/키보드 폴백: 1P A/S/D · 2P ←/↓/→ (또는 아래 큰 터치 버튼)
   - 런지 배틀: 왼쪽 3회 → 1.5초 여유 → 오른쪽 3회 고정 세트
   - 상대 HP 0 또는 배틀 게이지 100% → K.O. · 승/패 + XP 저장
   ===================================================================== */
'use strict';
(function () {
  const MFA = window.MFA = window.MFA || {};
  const Profiles = MFA.Profiles, Avatar = MFA.Avatar, Sound = MFA.Audio;
  const $ = (id) => document.getElementById(id);
  const VW = 1600, VH = 900, TAU = Math.PI * 2;
  const ROUND_TIME = 60, MAX_HP = 100, CD_SECS = 10.4;
  const LUNGE_SET = 3, LUNGE_TRANS = 1.5;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
  const FONT = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  const comfortOn = () => Profiles.settings().comfort !== false;

  const BTYPES = {
    squat: { id: 'squat', emoji: '🦵', name: '스쿼트 배틀', hint: '스쿼트!', camHint: '아래쪽 움직임' },
    punch: { id: 'punch', emoji: '🥊', name: '펀치 & 어깨 배틀', hint: '펀치!', camHint: '위쪽 움직임' },
    lunge: { id: 'lunge', emoji: '🔥', name: '런지 배틀', hint: '런지!', camHint: '좌우 3회 세트' }
  };

  const state = {
    open: false,
    mode: 'setup',      // setup | battle | result
    p1: 'rion', p2: 'ria', type: 'squat',
    useCamera: false, wantCam: false, stream: null, cam: null, diff: null,
    status: 'idle',     // idle | countdown | fight | end
    time: ROUND_TIME, cd: CD_SECS, cdLast: null, cdGo: false,
    paused: false, active: false, raf: null, last: 0,
    players: [], result: null, rec: null, endT: 0, resultShown: false, reason: '',
    canvas: null, ctx: null,
    particles: [], popups: [], shake: 0, flash: 0,
    confettiT: 0
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function setText(el, s) { if (el && el.__t !== s) { el.textContent = s; el.__t = s; } }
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

  /* ---------------------------------------------------------------- *
   * 1. 설정 화면
   * ---------------------------------------------------------------- */
  function openSetup() {
    close();
    if (MFA.app && MFA.app.hideAllScreens) MFA.app.hideAllScreens();
    $('playwrap').classList.add('hidden');
    $('levelup-modal').classList.add('hidden');
    Sound.stopBgm();
    Sound.setBattle(false);
    state.open = true;
    state.mode = 'setup';
    $('screen-battle-setup').classList.remove('hidden');
    renderSetup();
  }

  function renderSetup() {
    const P = Profiles;
    const a = P.get(state.p1), b = P.get(state.p2);
    const av1 = $('bs-p1-av'), av2 = $('bs-p2-av');
    if (av1) av1.dataset.pid = a.id;
    if (av2) av2.dataset.pid = b.id;
    const info1 = P.levelInfo(a.xp), info2 = P.levelInfo(b.xp);
    const st1 = P.stageOf(info1.level), st2 = P.stageOf(info2.level);
    $('bs-p1-name').innerHTML = esc(a.name) + ' <small>LV.' + info1.level + ' ' + st1.emoji + '</small>';
    $('bs-p2-name').innerHTML = esc(b.name) + ' <small>LV.' + info2.level + ' ' + st2.emoji + '</small>';
    $('bs-chars').innerHTML = P.list().map((p) => {
      const li = P.levelInfo(p.xp), st = P.stageOf(li.level);
      const is1 = p.id === state.p1, is2 = p.id === state.p2;
      return '<div class="bs-char' + (is1 ? ' in-p1' : is2 ? ' in-p2' : '') + '" data-pid="' + p.id + '" style="--pc:' + p.color + '">' +
        '<canvas class="avatar-canvas bs-char-av" data-kind="card" data-pid="' + p.id + '" width="84" height="84" aria-hidden="true"></canvas>' +
        '<div class="bs-char-info"><b>' + esc(p.name) + '</b><small>LV.' + li.level + ' · ' + st.emoji + ' ' + st.short + '</small></div>' +
        '<div class="bs-char-btns">' +
          '<button type="button" class="bs-pick bs-pick1' + (is1 ? ' on' : '') + '" data-slot="1" data-pid="' + p.id + '">1P</button>' +
          '<button type="button" class="bs-pick bs-pick2' + (is2 ? ' on' : '') + '" data-slot="2" data-pid="' + p.id + '">2P</button>' +
        '</div>' +
        (is1 ? '<span class="bs-badge b1">1P</span>' : '') + (is2 ? '<span class="bs-badge b2">2P</span>' : '') +
      '</div>';
    }).join('');
    document.querySelectorAll('#bs-types .bs-type').forEach((b2) => b2.classList.toggle('active', b2.dataset.btype === state.type));
    $('bs-error').classList.add('hidden');
    if (MFA.app && MFA.app.applyComfortClass) MFA.app.applyComfortClass();
    if (Avatar) Avatar.refreshAnimations();
  }

  function assign(slot, pid) {
    if (slot === 1) {
      if (state.p2 === pid) { state.p2 = state.p1; }
      state.p1 = pid;
    } else {
      if (state.p1 === pid) { state.p1 = state.p2; }
      state.p2 = pid;
    }
    Sound.ensure(); Sound.tick();
    renderSetup();
  }

  function showErr(msg) {
    const el = $('bs-error');
    if (el) { el.textContent = msg; el.classList.remove('hidden'); }
  }

  /* ---------------------------------------------------------------- *
   * 2. 카메라 (배틀용 · 후면 기본 · 480p · 최소 줌)
   * ---------------------------------------------------------------- */
  function stopCam() {
    if (state.stream) {
      try { state.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
      state.stream = null;
    }
    if (state.cam) { try { state.cam.srcObject = null; } catch (e) { /* ignore */ } }
    state.diff = null;
  }

  async function startCamBattle() {
    $('bs-error').classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showErr('이 브라우저에서는 카메라를 사용할 수 없어요. 터치·키보드로 배틀해 주세요.');
      return;
    }
    const base = { width: { ideal: 480, max: 640 }, height: { ideal: 360, max: 480 }, frameRate: { ideal: 24, max: 30 } };
    const tries = [
      { audio: false, video: Object.assign({ facingMode: { ideal: 'environment' } }, base) },
      { audio: false, video: Object.assign({ facingMode: 'environment' }, base) },
      { audio: false, video: Object.assign({ facingMode: { ideal: 'user' } }, base) },
      { audio: false, video: Object.assign({ facingMode: 'user' }, base) },
      { audio: false, video: true }
    ];
    let stream = null, lastErr = null;
    for (const c of tries) { try { stream = await navigator.mediaDevices.getUserMedia(c); break; } catch (e) { lastErr = e; } }
    if (!stream) {
      const nm = lastErr && lastErr.name;
      let msg = '카메라를 켜지 못했어요. 터치·키보드로도 똑같이 배틀할 수 있어요.';
      if (nm === 'NotAllowedError' || nm === 'SecurityError') msg = '카메라 권한이 거부됐어요. 주소창의 카메라 아이콘에서 “허용”으로 바꾸거나 터치·키보드로 배틀해 주세요.';
      else if (nm === 'NotFoundError' || nm === 'OverconstrainedError') msg = '카메라를 찾을 수 없어요. 터치·키보드로 배틀해 주세요.';
      else if (nm === 'NotReadableError') msg = '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫거나 터치·키보드로 배틀해 주세요.';
      showErr(msg);
      return;
    }
    stopCam();
    state.stream = stream;
    const track = stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
    try {
      const caps = track && track.getCapabilities ? track.getCapabilities() : null;
      if (caps && caps.zoom && typeof caps.zoom.min === 'number' && caps.zoom.min < 1) {
        track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] }).catch(() => {});
      }
    } catch (e) { /* ignore */ }
    state.cam = $('bcam');
    state.cam.srcObject = stream;
    try { await state.cam.play(); } catch (e) { /* ignore */ }
    state.diff = new MFA.FrameDiff(state.cam, () => Profiles.settings().mirror !== false);
    state.useCamera = true;
    state.wantCam = true;
    beginBattle();
  }

  function beginBattle() {
    if (MFA.app && MFA.app.hideAllScreens) MFA.app.hideAllScreens();
    $('playwrap').classList.add('hidden');
    $('battle-wrap').classList.remove('hidden');
    $('battle-cd').classList.remove('hidden');
    $('battle-pause').classList.add('hidden');
    $('battle-exit').classList.add('hidden');
    $('battle-pads').classList.toggle('hidden', state.useCamera);
    $('battle-wrap').classList.toggle('no-pads', state.useCamera);
    state.mode = 'battle';
    state.status = 'countdown';
    state.cd = CD_SECS; state.cdLast = null; state.cdGo = false;
    state.time = ROUND_TIME;
    state.paused = false; state.result = null; state.rec = null;
    state.endT = 0; state.resultShown = false; state.reason = '';
    state.particles = []; state.popups = []; state.shake = 0; state.flash = 0; state.confettiT = 0;
    state.players = [mkPlayer(state.p1, 0), mkPlayer(state.p2, 1)];
    setText($('bp1-name'), state.players[0].name);
    setText($('bp2-name'), state.players[1].name);
    setText($('battle-cd-num'), '10');
    $('battle-cd-num').className = '';
    setText($('battle-cd-tip'), state.useCamera
      ? '왼쪽 절반 = 1P · 오른쪽 절반 = 2P — 폰 앞에 나란히 서 주세요! 기준 자세는 마지막 3초에 자동 저장돼요.'
      : '1P: A/S/D · 2P: ←/↓/→ (또는 아래 큰 터치 버튼!) — 10초 뒤 시작!');
    state.canvas = $('bfx');
    state.ctx = state.canvas.getContext('2d');
    resize();
    Sound.ensure();
    Sound.setBattle(true);
    Sound.setFever(false);
    Sound.startBgm({ battle: true });
    state.active = true;
    state.last = performance.now();
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(frame);
    if (Avatar) Avatar.refreshAnimations();
  }

  function mkPlayer(id, idx) {
    const p = Profiles.get(id);
    return {
      idx: idx, id: id, name: p.name, color: p.color, hair: p.hair, profile: p,
      hp: MAX_HP, gauge: 0, score: 0, combo: 0, maxCombo: 0, reps: 0,
      hitT: 0, anim: 0, animSide: '', cool: 0, charge: 0, up: false, vis: 0,
      lungePhase: 'left', lungeNext: 'right', lungeCount: 0, lungeTrans: 0
    };
  }

  function resize() {
    const stage = $('bstage');
    if (!stage || !state.canvas) return;
    const r = stage.getBoundingClientRect();
    if (r.width < 10) return;
    const dpr = comfortOn() ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.width * 9 / 16 * dpr);
    if (state.canvas.width !== w || state.canvas.height !== h) { state.canvas.width = w; state.canvas.height = h; }
    stage.style.setProperty('--k', (r.width / 1280).toFixed(4));
  }

  /* ---------------------------------------------------------------- *
   * 3. 배틀 로직
   * ---------------------------------------------------------------- */
  function halfMetrics(diff) {
    const w = diff.w, h = diff.h, grid = diff.grid;
    const mir = diff.getMirror ? diff.getMirror() : true;
    const q = [0, 0, 0, 0], qt = [0, 0, 0, 0], qb = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) {
      const my = (y + 0.5) / h, top = my < 0.5;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const v = grid[row + x];
        if (v <= 0.02) continue;
        const nx = (x + 0.5) / w;
        const mx = mir ? 1 - nx : nx;
        const qi = Math.min(3, Math.floor(mx * 4));
        q[qi] += v;
        if (top) qt[qi] += v; else qb[qi] += v;
      }
    }
    const cellsQ = w * h / 4;
    for (let i = 0; i < 4; i++) { q[i] /= cellsQ; qt[i] /= cellsQ; qb[i] /= cellsQ; }
    return { q: q, qt: qt, qb: qb };
  }

  function playerVal(pl, m) {
    const i = pl.idx * 2;
    if (state.type === 'squat') return m.qb[i] + m.qb[i + 1];
    if (state.type === 'punch') return (m.qt[i] + m.qt[i + 1]) + 0.2 * (m.q[i] + m.q[i + 1]);
    /* lunge: 왼쪽/오른쪽 3회 세트 — 해당 쪽 4분면 에너지 */
    if (pl.lungePhase === 'trans') return 0;
    return pl.lungePhase === 'left' ? m.q[i] : m.q[i + 1];
  }

  function act(idx, side) {
    if (state.status !== 'fight' || state.paused) return;
    const p = state.players[idx]; if (!p) return;
    if (state.type === 'lunge') {
      if (p.lungePhase === 'trans') return;
      const want = side === 'left' || side === 'right' ? side : p.lungePhase;
      if (want !== p.lungePhase) {
        if (p.cool <= 0) {
          p.cool = 0.35;
          state.popups.push({ x: idx === 0 ? 420 : 1180, y: 600, text: p.lungePhase === 'left' ? '지금은 왼쪽!' : '지금은 오른쪽!', life: 0.7, max: 0.7, color: '#ff9aa6', size: 34 });
        }
        return;
      }
      registerRep(idx, side || p.lungePhase, 'input');
      return;
    }
    registerRep(idx, side || 'down', 'input');
  }

  function registerRep(idx, side, source) {
    if (state.status !== 'fight' || state.paused) return;
    const p = state.players[idx], d = state.players[1 - idx];
    if (!p || p.cool > 0) return;
    p.cool = 0.24;
    if (state.type === 'lunge') {
      if (p.lungePhase === 'trans') return;
      p.lungeCount += 1;
      if (p.lungeCount >= LUNGE_SET) {
        p.lungeNext = p.lungePhase === 'left' ? 'right' : 'left';
        p.lungePhase = 'trans';
        p.lungeTrans = LUNGE_TRANS;
        p.lungeCount = 0;
      }
    }
    p.reps += 1;
    p.combo += 1;
    p.maxCombo = Math.max(p.maxCombo, p.combo);
    const bonus = Math.min(6, Math.floor(p.combo / 3));
    const dmg = 9 + bonus;
    p.score += 100 + Math.min(60, p.combo * 6);
    p.gauge = Math.min(100, p.gauge + 10 + (p.combo % 4 === 0 ? 2 : 0));
    d.hp = Math.max(0, d.hp - dmg);
    d.hitT = 0.32;
    d.combo = 0;
    p.anim = 0.34;
    p.animSide = side;
    const ox = idx === 0 ? 1180 : 420;
    state.popups.push({ x: ox, y: 470, text: '-' + dmg, life: 0.75, max: 0.75, color: '#ffffff', size: 52 });
    burst(ox, 500, idx === 0 ? '#3ef0d0' : '#ffb066', 8);
    state.shake = Math.max(state.shake, 8);
    state.flash = Math.max(state.flash, 0.1);
    Sound.hit();
    if (p.combo > 0 && p.combo % 3 === 0) Sound.combo(p.combo);
    if (d.hp <= 0) { endBattle(idx, 'ko'); return; }
    if (p.gauge >= 100) { endBattle(idx, 'gauge'); return; }
  }

  function resolveWinner() {
    const a = state.players[0], b = state.players[1];
    if (a.hp !== b.hp) return a.hp > b.hp ? 0 : 1;
    if (a.gauge !== b.gauge) return a.gauge > b.gauge ? 0 : 1;
    if (a.score !== b.score) return a.score > b.score ? 0 : 1;
    return null;
  }

  function endBattle(winnerIdx, reason) {
    if (state.status === 'end') return;
    state.status = 'end';
    state.endT = 0;
    state.reason = reason;
    state.result = { winnerIdx: winnerIdx, reason: reason };
    state.shake = 22;
    state.flash = 0.2;
    const a = state.players[0], b = state.players[1];
    if (winnerIdx == null) {
      state.rec = { draw: true, a: Profiles.addXp(a.id, 70), b: Profiles.addXp(b.id, 70), xpA: 70, xpB: 70 };
    } else {
      const wi = winnerIdx, li = 1 - winnerIdx;
      const r = Profiles.recordBattle(state.players[wi].id, state.players[li].id, 120, 60);
      state.rec = { draw: false, winner: r.winner, loser: r.loser, xpA: wi === 0 ? 120 : 60, xpB: wi === 0 ? 60 : 120 };
    }
    if (reason === 'time') Sound.fanfare(); else Sound.ko();
    if (Avatar) Avatar.refreshAnimations();
  }

  function spawnConfetti(n) {
    const cx = 800, cy = 360;
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), sp = rand(120, 620);
      state.particles.push({
        x: cx + rand(-160, 160), y: cy + rand(-80, 80),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 220,
        life: rand(0.5, 1.1), max: 1.1,
        color: ['#ffc14d', '#3ef0d0', '#ff6b7d', '#9a8cff', '#3ee08f'][i % 5], size: rand(5, 11)
      });
    }
  }

  /* ---------------------------------------------------------------- *
   * 4. 메인 루프
   * ---------------------------------------------------------------- */
  function frame(now) {
    if (!state.active) return;
    state.raf = requestAnimationFrame(frame);
    const dt = Math.min(0.06, (now - state.last) / 1000 || 0.016);
    state.last = now;
    update(dt, now);
    draw(now / 1000);
  }

  function update(dt, now) {
    /* FX 타이머 */
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 45);
    if (state.flash > 0) state.flash = Math.max(0, state.flash - dt * 1.6);
    for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 640 * dt; p.life -= dt; }
    state.particles = state.particles.filter((p) => p.life > 0).slice(-(comfortOn() ? 60 : 140));
    for (const p of state.popups) { p.y -= 46 * dt; p.life -= dt; }
    state.popups = state.popups.filter((p) => p.life > 0).slice(-24);
    for (const p of state.players) {
      if (p.hitT > 0) p.hitT = Math.max(0, p.hitT - dt);
      if (p.anim > 0) p.anim = Math.max(0, p.anim - dt);
      if (p.cool > 0) p.cool = Math.max(0, p.cool - dt);
    }
    if (state.paused) return;

    if (state.status === 'countdown') {
      state.cd -= dt;
      if (state.cd > 0.42) {
        const n = Math.max(1, Math.min(10, Math.ceil(state.cd - 0.42)));
        if (state.cdLast !== n) {
          state.cdLast = n;
          setText($('battle-cd-num'), String(n));
          $('battle-cd-num').className = n <= 3 ? 'hot' : '';
          Sound.countdown();
        }
      } else if (!state.cdGo) {
        state.cdGo = true;
        setText($('battle-cd-num'), '시작!');
        $('battle-cd-num').className = 'go';
        Sound.go();
      }
      if (state.cd <= 0) {
        $('battle-cd').classList.add('hidden');
        state.status = 'fight';
        state.time = ROUND_TIME;
      }
      return;
    }

    if (state.status === 'fight') {
      state.time -= dt;
      /* 카메라 좌/우 독립 프레임 차분 */
      if (state.useCamera && state.diff) {
        state.diff.update();
        const m = halfMetrics(state.diff);
        const upT = state.type === 'lunge' ? 0.010 : state.type === 'punch' ? 0.013 : 0.016;
        const lowT = state.type === 'lunge' ? 0.004 : state.type === 'punch' ? 0.006 : 0.007;
        for (const p of state.players) {
          const val = playerVal(p, m);
          if (val > upT) p.charge = Math.min(1, p.charge + dt * 3.2);
          else if (val < lowT) p.charge = Math.max(0, p.charge - dt * 3.6);
          if (!p.up && p.charge >= 0.55) p.up = true;
          else if (p.up && p.charge < 0.2) { p.up = false; if (p.cool <= 0) registerRep(p.idx, state.type === 'punch' ? 'right' : (state.type === 'lunge' ? p.lungePhase : 'down'), 'cam'); }
          p.vis = p.charge;
        }
      }
      /* 런지 1.5초 전환 타이머 */
      for (const p of state.players) {
        if (p.lungePhase === 'trans') {
          p.lungeTrans -= dt;
          p.vis = 0;
          if (p.lungeTrans <= 0) {
            p.lungePhase = p.lungeNext || 'right';
            p.lungeCount = 0;
            Sound.cue();
            state.popups.push({ x: p.idx === 0 ? 420 : 1180, y: 560, text: (p.lungePhase === 'left' ? '⬅ 왼쪽!' : '오른쪽! ➡') + ' 시작', life: 0.9, max: 0.9, color: '#ffc14d', size: 40 });
          }
        }
      }
      if (state.time <= 0) {
        endBattle(resolveWinner(), 'time');
      }
      return;
    }

    if (state.status === 'end') {
      state.endT += dt;
      state.confettiT -= dt;
      if (state.confettiT <= 0 && state.endT < 1.3) {
        state.confettiT = 0.16;
        spawnConfetti(comfortOn() ? 14 : 26);
      }
      if (state.endT >= 1.35 && !state.resultShown) showBattleResult();
    }
  }

  function burst(x, y, color, n) {
    n = Math.min(n, comfortOn() ? 8 : 16);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), sp = rand(100, 420);
      state.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90, life: rand(0.3, 0.65), max: 0.65, color: color, size: rand(4, 9) });
    }
  }

  /* ---------------------------------------------------------------- *
   * 5. 렌더링
   * ---------------------------------------------------------------- */
  function draw(nowSec) {
    const ctx = state.ctx; if (!ctx) return;
    const scale = state.canvas.width / VW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (state.shake > 0) ctx.translate(rand(-1, 1) * state.shake, rand(-1, 1) * state.shake);

    /* 좌(민트/시안) · 우(코랄/앰버) 분할 배경 */
    let gL = ctx.createLinearGradient(0, 0, VW / 2, 0);
    gL.addColorStop(0, 'rgba(62,240,208,.20)'); gL.addColorStop(1, 'rgba(62,240,208,.03)');
    ctx.fillStyle = gL; ctx.fillRect(0, 0, VW / 2, VH);
    let gR = ctx.createLinearGradient(VW / 2, 0, VW, 0);
    gR.addColorStop(0, 'rgba(255,140,77,.03)'); gR.addColorStop(1, 'rgba(255,107,125,.22)');
    ctx.fillStyle = gR; ctx.fillRect(VW / 2, 0, VW / 2, VH);
    /* 중앙선 */
    ctx.fillStyle = 'rgba(190,220,255,.16)'; ctx.fillRect(VW / 2 - 3, 0, 6, VH);
    /* 바닥 라인 */
    let fL = ctx.createLinearGradient(0, 790, 0, 850);
    fL.addColorStop(0, 'rgba(62,240,208,.42)'); fL.addColorStop(1, 'rgba(62,240,208,0)');
    ctx.fillStyle = fL; ctx.fillRect(90, 790, VW / 2 - 110, 60);
    let fR = ctx.createLinearGradient(0, 790, 0, 850);
    fR.addColorStop(0, 'rgba(255,140,77,.45)'); fR.addColorStop(1, 'rgba(255,140,77,0)');
    ctx.fillStyle = fR; ctx.fillRect(VW / 2 + 20, 790, VW / 2 - 110, 60);
    /* 아레나 링 */
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(400, 590, 230, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(1200, 590, 230, 0, TAU); ctx.stroke();

    if (state.players.length === 2) {
      drawFighter(ctx, 0, 410, 780, 320, nowSec);
      drawFighter(ctx, 1, 1190, 780, 320, nowSec);
      drawHud(ctx);
    }

    /* 팝업 */
    for (const p of state.popups) {
      const a = clamp(p.life / 0.35, 0, 1);
      ctx.save(); ctx.globalAlpha = a;
      glowText(ctx, p.text, p.x, p.y, p.size, p.color);
      ctx.restore();
    }
    /* 파티클 */
    for (const p of state.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a; ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;

    /* K.O. 연출 */
    if (state.status === 'end' && state.result) {
      const k = Math.min(1, state.endT / 0.32);
      const w = state.result.winnerIdx;
      glowText(ctx, 'K.O.!', 800, 470, 130 + k * 40, '#ffc14d');
      if (w != null) glowText(ctx, state.players[w].name + ' 승리!', 800, 330, 66, '#ffffff');
      else glowText(ctx, '무승부!', 800, 330, 66, '#ffffff');
    }

    if (state.flash > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(state.flash, 0, 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-40, -40, VW + 80, VH + 80);
      ctx.restore();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawFighter(ctx, idx, x, feetY, height, nowSec) {
    const p = state.players[idx]; if (!p) return;
    const pose = { t: nowSec + idx * 1.7, happy: false };
    const a = p.anim > 0 ? 1 - p.anim / 0.34 : 0;
    if (state.type === 'squat') {
      pose.squat = Math.max(p.up ? 0.85 : 0, p.vis * 0.8);
      if (a > 0) pose.squat = Math.max(pose.squat, Math.sin(a * Math.PI) * 0.9);
    } else if (state.type === 'punch') {
      pose.armL = p.vis * 0.8; pose.armR = p.vis * 0.8;
      if (a > 0) {
        const s = Math.sin(a * Math.PI);
        if (p.animSide === 'right') pose.punchR = s;
        else if (p.animSide === 'left') pose.punchL = s;
        else { pose.punchL = s; pose.punchR = s; }
      }
    } else {
      if (p.lungePhase === 'trans') pose.squat = 0.12;
      else {
        const side = p.lungePhase === 'right' ? 1 : -1;
        if (a > 0) { pose.lunge = side * Math.sin(a * Math.PI) * 0.9; pose.squat = Math.sin(a * Math.PI) * 0.55; }
        else pose.squat = p.vis * 0.3;
      }
    }
    if (state.status === 'end' && state.result) {
      if (state.result.winnerIdx === idx && state.endT > 0.15) {
        pose.happy = true;
        pose.jump = Math.abs(Math.sin(state.endT * 6)) * 0.42;
        pose.armL = 0.85; pose.armR = 0.85;
      } else if (state.result.winnerIdx !== null && state.result.winnerIdx !== idx && state.endT > 0.1) {
        pose.squat = Math.max(pose.squat, 0.55);
      }
    }
    Avatar.draw(ctx, x, feetY, height, p.profile, pose, {});
    /* 피격 표시 */
    if (p.hitT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.6, p.hitT * 1.8);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(x, feetY - height * 0.5, height * 0.42, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    /* 런지 방향/남은 횟수 */
    if (state.type === 'lunge' && state.status === 'fight') {
      if (p.lungePhase === 'trans') drawChip(ctx, '⏳ ' + (p.lungeNext === 'left' ? '왼쪽' : '오른쪽') + ' 준비 ' + Math.max(0, p.lungeTrans).toFixed(1) + '초', x, feetY - height - 40, 34, '#ffc14d');
      else drawChip(ctx, (p.lungePhase === 'left' ? '⬅ 왼쪽 ' : '오른쪽 ➡ ') + p.lungeCount + ' / ' + LUNGE_SET + '회', x, feetY - height - 40, 36, idx === 0 ? '#3ef0d0' : '#ffb066');
    } else if (state.status === 'fight') {
      const hint = state.type === 'squat' ? (p.up ? '스쿼트!' : '준비!') : state.type === 'punch' ? '펀치!' : '';
      if (hint) drawChip(ctx, hint, x, feetY - height - 40, 32, idx === 0 ? '#3ef0d0' : '#ffb066');
    }
  }

  function drawHud(ctx) {
    const p0 = state.players[0], p1 = state.players[1];
    if (!p0 || !p1) return;
    const BT = BTYPES[state.type] || BTYPES.squat;

    /* 상단 중앙: 종목 + 남은 시간 */
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#c3d7ef'; ctx.font = '900 24px ' + FONT;
    ctx.fillText(BT.emoji + ' ' + BT.name + ' · 60초', 800, 26);
    const tcol = state.time <= 10 ? '#ff8f8f' : '#ffffff';
    ctx.font = '900 66px ' + FONT;
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(3,7,16,.85)'; ctx.strokeText(String(Math.max(0, Math.ceil(state.time))), 800, 78);
    ctx.fillStyle = tcol; ctx.fillText(String(Math.max(0, Math.ceil(state.time))), 800, 78);
    ctx.restore();

    /* 좌우 HP·게이지 패널 */
    drawPanel(ctx, p0, 1, p0.color, '#3ef0d0');
    drawPanel(ctx, p1, 2, p1.color, '#ffb066');

    /* 중앙 VS 줄다리기 바 */
    const power1 = p0.gauge * 0.7 + (MAX_HP - p1.hp) + p0.hp * 0.3;
    const power2 = p1.gauge * 0.7 + (MAX_HP - p0.hp) + p1.hp * 0.3;
    const diff = (power1 - power2) / (power1 + power2 + 1);
    const fracL = clamp(0.5 + diff * 0.45, 0.06, 0.94);
    const bw = 500, bx = 800 - bw / 2, by = 122, bh = 24;
    ctx.save();
    rr(ctx, bx - 4, by - 4, bw + 8, bh + 8, 16); ctx.fillStyle = 'rgba(5,10,22,.82)'; ctx.fill();
    ctx.strokeStyle = 'rgba(190,220,255,.35)'; ctx.lineWidth = 2; rr(ctx, bx - 4, by - 4, bw + 8, bh + 8, 16); ctx.stroke();
    ctx.fillStyle = 'rgba(255,140,77,.85)';
    rr(ctx, bx, by, bw, bh, 12); ctx.fill();
    ctx.fillStyle = '#3ef0d0';
    rr(ctx, bx, by, Math.max(12, bw * fracL), bh, 12); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + bw * fracL - 2, by - 8, 4, bh + 16);
    ctx.font = '900 22px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3ef0d0'; ctx.fillText('1P ' + p0.name, bx - 4, by + bh + 24);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffb066'; ctx.fillText(p1.name + ' 2P', bx + bw + 4, by + bh + 24);
    ctx.textAlign = 'center'; ctx.fillStyle = '#eaf7ff'; ctx.fillText('VS', 800, by + bh + 24);
    ctx.restore();
  }

  function drawPanel(ctx, p, num, color, barCol) {
    const left = num === 1;
    const pw = 560, ph = 32;
    const px = left ? 40 : VW - 40 - pw;
    const py = 74;
    ctx.save();
    /* 이름 */
    ctx.font = '900 36px ' + FONT; ctx.textBaseline = 'middle';
    ctx.textAlign = left ? 'left' : 'right';
    const li = Profiles.levelInfo(p.profile.xp); const st = Profiles.stageOf(li.level);
    ctx.fillStyle = '#eaf7ff';
    ctx.fillText(num + 'P ' + p.name, left ? px : px + pw, 38);
    ctx.font = '800 22px ' + FONT;
    ctx.fillStyle = barCol;
    ctx.fillText('LV.' + li.level + ' ' + st.emoji + ' ' + st.short + ' · ' + p.reps + '회', left ? px : px + pw, 68);
    /* HP 바 */
    rr(ctx, px, py + 8, pw, ph, 16); ctx.fillStyle = 'rgba(5,10,22,.82)'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 3; rr(ctx, px, py + 8, pw, ph, 16); ctx.stroke();
    const hpR = clamp(p.hp / MAX_HP, 0, 1);
    if (hpR > 0) {
      const hg = ctx.createLinearGradient(px, 0, px + pw, 0);
      if (left) { hg.addColorStop(0, '#3ef0d0'); hg.addColorStop(1, '#8df6c9'); }
      else { hg.addColorStop(0, '#ffc14d'); hg.addColorStop(1, '#ff6b7d'); }
      ctx.fillStyle = hg;
      rr(ctx, px + 4, py + 12, Math.max(16, (pw - 8) * hpR), ph - 8, 12); ctx.fill();
    }
    ctx.font = '900 22px ' + FONT; ctx.fillStyle = '#ffffff';
    ctx.textAlign = left ? 'right' : 'left';
    ctx.fillText('HP ' + Math.ceil(p.hp), left ? px + pw - 12 : px + 12, py + 8 + ph / 2);
    /* 배틀 게이지 */
    const gy = py + ph + 20, gh = 16;
    rr(ctx, px, gy, pw, gh, 10); ctx.fillStyle = 'rgba(5,10,22,.75)'; ctx.fill();
    ctx.fillStyle = p.gauge >= 80 ? '#ffc14d' : '#9a8cff';
    rr(ctx, px, gy, Math.max(10, pw * clamp(p.gauge / 100, 0, 1)), gh, 10); ctx.fill();
    ctx.font = '800 20px ' + FONT; ctx.fillStyle = '#c3d7ef';
    ctx.textAlign = left ? 'left' : 'right';
    ctx.fillText('배틀 게이지 ' + Math.round(p.gauge) + '%' + (p.gauge >= 80 ? ' 🔥' : '') + (p.combo >= 2 ? ' · 콤보 ' + p.combo : ''), left ? px : px + pw, gy + gh + 18);
    ctx.restore();
  }

  /* ---------------------------------------------------------------- *
   * 6. 결과 화면
   * ---------------------------------------------------------------- */
  function showBattleResult() {
    state.resultShown = true;
    stopCam();
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = null; }
    Sound.stopBgm();
    Sound.setBattle(false);
    Sound.setFever(false);
    const BT = BTYPES[state.type] || BTYPES.squat;
    const a = state.players[0], b = state.players[1];
    const w = state.result.winnerIdx;
    const reasonTxt = state.reason === 'time' ? '시간 종료 판정' : state.reason === 'gauge' ? '배틀 게이지 100% K.O.' : '상대 HP 0 K.O.';
    const titleEl = $('br-title');
    if (w == null) titleEl.innerHTML = '무승부! <em>DRAW</em>';
    else titleEl.innerHTML = esc(state.players[w].name) + ' 승리! <em>' + (state.reason === 'time' ? '판정승!' : 'K.O.!') + '</em>';
    $('br-trophy').textContent = w == null ? '🤝' : '🏆';
    $('br-sub').textContent = BT.emoji + ' ' + BT.name + ' · 60초 라운드 · ' + reasonTxt;

    const sideHtml = (p, idx) => {
      const isWin = w === idx;
      const isDraw = w == null;
      const cls = isDraw ? 'draw' : isWin ? 'win' : 'lose';
      const xp = idx === 0 ? state.rec.xpA : state.rec.xpB;
      const xr = state.rec.draw ? (idx === 0 ? state.rec.a : state.rec.b) : (isWin ? state.rec.winner : state.rec.loser);
      const lvTxt = xr ? (xr.leveledUp ? ' · 🎉 LEVEL UP! LV.' + xr.toLevel + (xr.evolved ? ' (' + xr.toStage.name + ' 진화!)' : '') : ' · LV.' + xr.toLevel) : '';
      return '<div class="br-side ' + cls + '" style="--pc:' + p.color + '">' +
        '<span class="br-tag ' + (idx === 0 ? 't1' : 't2') + '">' + (idx === 0 ? '1P' : '2P') + '</span>' +
        '<canvas class="avatar-canvas br-av" data-kind="' + (isWin ? 'result' : 'card') + '" data-pid="' + p.id + '" width="110" height="110" aria-hidden="true"></canvas>' +
        '<div class="br-name">' + esc(p.name) + ' <small>' + (isDraw ? '🤝 무승부' : isWin ? '🏆 승리' : '패배') + '</small></div>' +
        '<div class="br-stats">' +
          '<span>남은 HP <b>' + Math.ceil(p.hp) + '</b></span>' +
          '<span>게이지 <b>' + Math.round(p.gauge) + '%</b></span>' +
          '<span>반복 <b>' + p.reps + '회</b></span>' +
          '<span>점수 <b>' + fmt(p.score) + '</b></span>' +
        '</div>' +
        '<div class="br-xp">✨ +' + xp + ' XP' + lvTxt + '</div>' +
      '</div>';
    };
    $('br-versus').innerHTML = sideHtml(a, 0) + '<div class="br-vs">VS</div>' + sideHtml(b, 1);
    $('screen-battle-result').classList.remove('hidden');
    state.mode = 'result';
    if (MFA.app && MFA.app.refreshHome) MFA.app.refreshHome();
    if (Avatar) Avatar.refreshAnimations();
  }

  function close() {
    state.active = false;
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = null; }
    stopCam();
    Sound.stopBgm();
    Sound.setBattle(false);
    Sound.setFever(false);
    ['battle-wrap', 'battle-pause', 'battle-exit', 'screen-battle-result', 'screen-battle-setup'].forEach((id) => {
      const el = $(id); if (el) el.classList.add('hidden');
    });
    state.open = false;
    state.mode = 'setup';
    state.status = 'idle';
    state.paused = false;
  }

  /* ---------------------------------------------------------------- *
   * 7. 일시정지 · 종료 · 입력
   * ---------------------------------------------------------------- */
  const armStates = new WeakMap();
  function armClick(btn, normalText, confirmText, fn) {
    if (!btn) return;
    btn.addEventListener('click', () => {
      const st = armStates.get(btn) || { armed: false, timer: null };
      if (!st.armed) {
        st.armed = true; btn.textContent = confirmText; btn.classList.add('armed');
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

  function pauseBattle() {
    if (!state.open || state.mode !== 'battle' || state.paused || state.status === 'end') return;
    state.paused = true;
    resetArm($('btn-battle-restart'), '↻ 처음부터');
    resetArm($('btn-battle-home'), '🏠 홈으로');
    $('battle-pause').classList.remove('hidden');
  }
  function resumeBattle() {
    if (!state.paused) return;
    state.paused = false;
    $('battle-pause').classList.add('hidden');
    $('battle-exit').classList.add('hidden');
    state.last = performance.now();
  }
  function openExitBattle() {
    if (!state.open || state.mode !== 'battle' || state.status === 'end') return;
    if (state.status === 'countdown') { close(); if (MFA.app) MFA.app.goHome(); return; }
    state.paused = true;
    $('battle-exit').classList.remove('hidden');
  }
  function exitBattleToResult() {
    $('battle-exit').classList.add('hidden');
    state.paused = false;
    if (state.status === 'fight') {
      endBattle(resolveWinner(), 'time');
    } else if (state.status === 'countdown') {
      close(); if (MFA.app) MFA.app.goHome();
    }
  }
  function rematch() {
    $('screen-battle-result').classList.add('hidden');
    state.mode = 'battle';
    if (state.wantCam) startCamBattle();
    else { state.useCamera = false; beginBattle(); }
  }

  function onKeyDown(e) {
    if (!state.open || state.mode !== 'battle') return;
    if (e.key === 'Escape') {
      if (state.paused) {
        if (!$('battle-exit').classList.contains('hidden')) resumeBattle();
        else resumeBattle();
      } else pauseBattle();
      return;
    }
    if (e.repeat) return;
    if (e.key === 'a' || e.key === 'A') { act(0, 'left'); e.preventDefault(); }
    else if (e.key === 's' || e.key === 'S') { act(0, 'down'); e.preventDefault(); }
    else if (e.key === 'd' || e.key === 'D') { act(0, 'right'); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { act(1, 'left'); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { act(1, 'down'); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { act(1, 'right'); e.preventDefault(); }
  }

  function bind() {
    $('btn-bs-back').addEventListener('click', () => { close(); if (MFA.app) MFA.app.goHome(); });
    $('bs-chars').addEventListener('click', (e) => {
      const btn = e.target.closest('.bs-pick');
      if (!btn) return;
      assign(Number(btn.dataset.slot), btn.dataset.pid);
    });
    $('bs-types').addEventListener('click', (e) => {
      const btn = e.target.closest('.bs-type');
      if (!btn) return;
      state.type = btn.dataset.btype;
      Sound.ensure(); Sound.tick();
      renderSetup();
    });
    $('btn-battle-cam').addEventListener('click', startCamBattle);
    $('btn-battle-touch').addEventListener('click', () => {
      stopCam();
      state.useCamera = false; state.wantCam = false;
      Sound.ensure();
      beginBattle();
    });
    $('btn-battle-pause').addEventListener('click', pauseBattle);
    $('btn-battle-quit').addEventListener('click', openExitBattle);
    $('btn-battle-resume').addEventListener('click', resumeBattle);
    armClick($('btn-battle-restart'), '↻ 처음부터', '⚠️ 정말 처음부터? 한 번 더!', () => {
      $('battle-pause').classList.add('hidden');
      state.paused = false;
      if (state.wantCam) startCamBattle(); else beginBattle();
    });
    armClick($('btn-battle-home'), '🏠 홈으로', '⚠️ 정말 홈으로? 한 번 더!', () => { close(); if (MFA.app) MFA.app.goHome(); });
    $('btn-battle-exit-resume').addEventListener('click', resumeBattle);
    $('btn-battle-exit-result').addEventListener('click', exitBattleToResult);
    $('btn-battle-exit-home').addEventListener('click', () => { close(); if (MFA.app) MFA.app.goHome(); });
    $('btn-battle-cd-skip').addEventListener('click', () => { state.cd = Math.min(state.cd, 0.42); });
    $('btn-battle-cd-cancel').addEventListener('click', () => { close(); if (MFA.app) MFA.app.goHome(); });
    $('battle-pads').addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('.bp-btn');
      if (!btn) return;
      e.preventDefault();
      act(Number(btn.dataset.player), btn.dataset.act);
    });
    $('btn-br-rematch').addEventListener('click', rematch);
    $('btn-br-change').addEventListener('click', () => { close(); openSetup(); });
    $('btn-br-home').addEventListener('click', () => { close(); if (MFA.app) MFA.app.goHome(); });
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', () => { if (state.open && state.mode === 'battle') resize(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  MFA.Battle = {
    openSetup: openSetup,
    close: close,
    isActive: function () { return !!(state.open && state.mode !== 'setup'); },
    get state() { return state; },
    /* QA 훅 */
    act: act,
    skipCountdown: function () { state.cd = Math.min(state.cd, 0.42); },
    endNow: function (winnerIdx, reason) { endBattle(winnerIdx, reason || 'ko'); }
  };
  window.__motionFitBattle = MFA.Battle;
})();
