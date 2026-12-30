/* =====================================================================
   profiles.js — 모션 핏 아케이드 v2
   가족 4인조 캐릭터 프로필 · XP/레벨/진화 · 오늘의 미션 · 설정 · -4kg 챌린지
   ===================================================================== */
'use strict';
(function () {
  const MFA = (window.MFA = window.MFA || {});
  const KEY = 'motion-fit-arcade-v2';
  const V1KEY = 'motion-fit-arcade-v1';

  const FAMILY = [
    { id: 'mom',  name: '엄마', color: '#ff6b7d', hair: '#3a2230' },
    { id: 'dad',  name: '아빠', color: '#3ea6ff', hair: '#1b2a44' },
    { id: 'rion', name: '리온', color: '#ffc14d', hair: '#4a3214' },
    { id: 'ria',  name: '리아', color: '#9a8cff', hair: '#33276a' }
  ];
  const COLORS = ['#3ef0d0', '#ff6b7d', '#3ea6ff', '#ffc14d', '#9a8cff', '#3ee08f', '#ff9b4a', '#f47bd0'];
  const PARTS = { lower: '하체', core: '복근', arms: '팔뚝·어깨', back: '등', cardio: '유산소' };
  const MODE_KEYS = ['squat', 'lunge', 'legraise', 'abs', 'arms', 'back', 'cardio', 'relay3', 'relay5'];

  const MISSIONS = [
    { id: 'plays', title: '오늘 2판 완주', short: '2판 완주', target: 2, xp: 50 },
    { id: 'combo', title: '콤보 10회 달성', short: '콤보 10회', target: 10, xp: 50 },
    { id: 'parts', title: '2개 이상 부위 운동', short: '2부위 운동', target: 2, xp: 50 }
  ];

  /* 진화 단계: LV.1~2 새싹 루키 → LV.3~4 땀방울 러너 → LV.5~7 파워 파이터 → LV.8~11 네온 히어로 → LV.12+ 챔피언 마스터 */
  const STAGES = [
    { idx: 0, min: 1,  name: '새싹 루키',     short: '루키',   emoji: '🌱', gear: '기본 모습' },
    { idx: 1, min: 3,  name: '땀방울 러너',   short: '러너',   emoji: '🏃', gear: '스포츠 머리띠' },
    { idx: 2, min: 5,  name: '파워 파이터',   short: '파이터', emoji: '🥊', gear: '미니 덤벨 + 글러브' },
    { idx: 3, min: 8,  name: '네온 히어로',   short: '히어로', emoji: '🦸', gear: '망토 + 빛나는 오라' },
    { idx: 4, min: 12, name: '챔피언 마스터', short: '챔피언', emoji: '👑', gear: '황금 왕관 + 번개' }
  ];

  /* 오늘의 추천 루틴 (요일별 순환) */
  const ROUTINES = [
    [{ type: 'cardio', sub: 'slow' }, { type: 'squat' }, { type: 'legraise' }],
    [{ type: 'squat' }, { type: 'lunge' }, { type: 'abs' }],
    [{ type: 'cardio', sub: 'jump' }, { type: 'arms' }, { type: 'back' }],
    [{ type: 'cardio', sub: 'burpee' }, { type: 'squat' }, { type: 'abs' }],
    [{ type: 'lunge' }, { type: 'arms' }, { type: 'legraise' }],
    [{ type: 'cardio', sub: 'slow' }, { type: 'back' }, { type: 'squat' }],
    [{ type: 'cardio', sub: 'jump' }, { type: 'squat' }, { type: 'lunge' }]
  ];
  const EX_NAMES = {
    squat: '스쿼트', lunge: '런지', legraise: '레그레이즈', abs: 'Abs 크런치', arms: '팔뚝·어깨', back: '등 로우',
    'cardio:jump': '제자리 뛰기', 'cardio:slow': '슬로우 버피', 'cardio:burpee': '버피'
  };

  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* 레벨 l 에서 l+1 로 가는 데 필요한 XP */
  function xpNeedForLevel(l) { return 80 + (l - 1) * 45; }
  function xpTotalForLevel(l) {
    let s = 0;
    for (let i = 1; i < l; i++) s += xpNeedForLevel(i);
    return s;
  }
  function levelInfo(xp) {
    let level = 1, rem = Math.max(0, Math.floor(xp || 0));
    while (level < 99 && rem >= xpNeedForLevel(level)) { rem -= xpNeedForLevel(level); level++; }
    return { level: level, into: rem, need: xpNeedForLevel(level), total: Math.max(0, Math.floor(xp || 0)) };
  }
  function stageOf(level) {
    let st = STAGES[0];
    for (const s of STAGES) if (level >= s.min) st = s;
    const next = STAGES[st.idx + 1] || null;
    return Object.assign({}, st, {
      next: next,
      nextLevel: next ? next.min : null,
      nextStageXp: next ? xpTotalForLevel(next.min) : null
    });
  }

  function newMissions(tk) {
    return { date: tk, plays: 0, maxCombo: 0, parts: [], claimed: [] };
  }
  function newChallenge(id, prev) {
    const c = prev && typeof prev === 'object' ? prev : {};
    const num = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null);
    return {
      enabled: typeof c.enabled === 'boolean' ? c.enabled : (id === 'mom'),
      startKg: num(c.startKg),
      currentKg: num(c.currentKg),
      goalKg: 4,
      log: Array.isArray(c.log) ? c.log.filter((x) => x && typeof x.date === 'string' && typeof x.kg === 'number').slice(-120) : []
    };
  }
  function newProfile(def) {
    return {
      id: def.id, name: def.name, color: def.color, hair: def.hair,
      xp: 0, totalPlays: 0, totalSeconds: 0,
      streakDays: [], bestScores: {},
      battleWins: 0, battleLosses: 0,
      missions: newMissions(todayKey()),
      challenge: newChallenge(def.id)
    };
  }

  const Profiles = {
    KEY: KEY, FAMILY: FAMILY, COLORS: COLORS, PARTS: PARTS, MISSIONS: MISSIONS, STAGES: STAGES, MODE_KEYS: MODE_KEYS, ROUTINES: ROUTINES,
    _data: null,

    load: function () {
      let raw = null;
      try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
      const d = {
        version: 2,
        activeId: 'mom',
        settings: { bgm: true, sfx: true, overlay: true, comfort: true, heartsMode: 'infinite', mirror: true, reps: 20, sets: 3, cardioSub: 'jump' },
        profiles: {}
      };
      for (const def of FAMILY) d.profiles[def.id] = newProfile(def);

      if (raw && typeof raw === 'object') {
        if (raw.settings && typeof raw.settings === 'object') {
          const s = raw.settings;
          d.settings.bgm = s.bgm !== false;
          d.settings.sfx = s.sfx !== false;
          d.settings.overlay = s.overlay !== false;
          d.settings.comfort = s.comfort !== false;
          d.settings.mirror = s.mirror !== false;
          d.settings.heartsMode = s.heartsMode === 'challenge' ? 'challenge' : 'infinite';
          d.settings.reps = [10, 15, 20].indexOf(Number(s.reps)) >= 0 ? Number(s.reps) : 20;
          d.settings.sets = [2, 3].indexOf(Number(s.sets)) >= 0 ? Number(s.sets) : 3;
          d.settings.cardioSub = ['jump', 'slow', 'burpee'].indexOf(s.cardioSub) >= 0 ? s.cardioSub : 'jump';
        }
        if (raw.profiles && typeof raw.profiles === 'object') {
          for (const def of FAMILY) {
            const src = raw.profiles[def.id];
            if (!src || typeof src !== 'object') continue;
            const p = d.profiles[def.id];
            if (typeof src.name === 'string' && src.name.trim()) p.name = src.name.trim().slice(0, 10);
            if (typeof src.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(src.color)) p.color = src.color;
            p.xp = Math.max(0, Number(src.xp) || 0);
            p.totalPlays = Math.max(0, Number(src.totalPlays) || 0);
            p.totalSeconds = Math.max(0, Number(src.totalSeconds) || 0);
            p.streakDays = Array.isArray(src.streakDays) ? src.streakDays.filter((x) => typeof x === 'string').sort().slice(-200) : [];
            p.bestScores = (src.bestScores && typeof src.bestScores === 'object') ? src.bestScores : {};
            p.battleWins = Math.max(0, Number(src.battleWins) || 0);
            p.battleLosses = Math.max(0, Number(src.battleLosses) || 0);
            if (src.missions && typeof src.missions === 'object') {
              p.missions = {
                date: typeof src.missions.date === 'string' ? src.missions.date : todayKey(),
                plays: Math.max(0, Number(src.missions.plays) || 0),
                maxCombo: Math.max(0, Number(src.missions.maxCombo) || 0),
                parts: Array.isArray(src.missions.parts) ? src.missions.parts.filter((x) => PARTS[x]) : [],
                claimed: Array.isArray(src.missions.claimed) ? src.missions.claimed.filter((x) => typeof x === 'string') : []
              };
            }
            p.challenge = newChallenge(def.id, src.challenge);
          }
        }
        if (raw.activeId && d.profiles[raw.activeId]) d.activeId = raw.activeId;
      } else {
        try {
          const v1 = JSON.parse(localStorage.getItem(V1KEY) || 'null');
          if (v1 && typeof v1 === 'object') {
            if (typeof v1.overlay === 'boolean') d.settings.overlay = v1.overlay;
            if (v1.mute === true) { d.settings.bgm = false; d.settings.sfx = false; }
            if (v1.best && typeof v1.best === 'object') {
              const p = d.profiles.mom;
              for (const k of ['squat', 'lunge', 'legraise']) if (Number(v1.best[k]) > 0) p.bestScores[k] = Number(v1.best[k]);
              if (Number(v1.best.relay) > 0) p.bestScores.relay3 = Number(v1.best.relay);
              p.totalPlays = Math.max(0, Number(v1.plays) || 0);
              p.totalSeconds = Math.max(0, Number(v1.seconds) || 0);
              p.streakDays = Array.isArray(v1.days) ? v1.days.slice(-90) : [];
            }
          }
        } catch (e) { /* ignore */ }
      }
      this._data = d;
      this.ensureMissions(this.active(), todayKey());
      return d;
    },

    save: function () {
      if (!this._data) return;
      try { localStorage.setItem(KEY, JSON.stringify(this._data)); } catch (e) { /* ignore */ }
    },

    reset: function () {
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      return this.load();
    },

    list: function () {
      if (!this._data) this.load();
      return FAMILY.map((f) => this._data.profiles[f.id]);
    },
    get: function (id) {
      if (!this._data) this.load();
      return this._data.profiles[id] || null;
    },
    activeId: function () { return this._data ? this._data.activeId : 'mom'; },
    active: function () { return this.get(this.activeId()) || this.list()[0]; },
    setActive: function (id) {
      if (!this._data || !this._data.profiles[id]) return;
      this._data.activeId = id;
      this.save();
    },
    settings: function () {
      if (!this._data) this.load();
      return this._data.settings;
    },
    updateSettings: function (patch) {
      if (!this._data) this.load();
      Object.assign(this._data.settings, patch || {});
      this.save();
      return this._data.settings;
    },
    updateProfile: function (id, patch) {
      const p = this.get(id);
      if (!p) return null;
      if (patch && typeof patch.name === 'string' && patch.name.trim()) p.name = patch.name.trim().slice(0, 10);
      if (patch && typeof patch.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.color)) p.color = patch.color;
      this.save();
      return p;
    },

    xpNeedForLevel: xpNeedForLevel,
    xpTotalForLevel: xpTotalForLevel,
    levelInfo: levelInfo,
    stageOf: stageOf,
    stageInfoFor: function (profile) {
      const info = levelInfo(profile.xp);
      const st = stageOf(info.level);
      return { level: info.level, into: info.into, need: info.need, xp: profile.xp, stage: st };
    },

    addXp: function (id, amount) {
      const p = this.get(id);
      if (!p) return null;
      const before = levelInfo(p.xp);
      const beforeStage = stageOf(before.level);
      const gain = Math.max(0, Math.round(amount || 0));
      p.xp += gain;
      const after = levelInfo(p.xp);
      const afterStage = stageOf(after.level);
      this.save();
      return {
        gain: gain,
        fromLevel: before.level, toLevel: after.level,
        fromInto: before.into, toInto: after.into, need: after.need,
        leveledUp: after.level > before.level,
        evolved: afterStage.idx > beforeStage.idx,
        fromStageIdx: beforeStage.idx, toStageIdx: afterStage.idx,
        fromStage: beforeStage, toStage: afterStage
      };
    },

    ensureMissions: function (p, tk) {
      if (!p) return;
      tk = tk || todayKey();
      if (!p.missions || p.missions.date !== tk) p.missions = newMissions(tk);
      if (!Array.isArray(p.missions.parts)) p.missions.parts = [];
      if (!Array.isArray(p.missions.claimed)) p.missions.claimed = [];
    },

    missionProgress: function (p, def) {
      this.ensureMissions(p);
      const m = p.missions;
      let value = 0;
      if (def.id === 'plays') value = Math.min(def.target, m.plays || 0);
      else if (def.id === 'combo') value = Math.min(def.target, m.maxCombo || 0);
      else if (def.id === 'parts') value = Math.min(def.target, (m.parts || []).length);
      const done = value >= def.target;
      const claimed = (m.claimed || []).indexOf(def.id) >= 0;
      return {
        id: def.id, title: def.title, short: def.short, xp: def.xp, target: def.target,
        value: value, done: done, claimed: claimed,
        progress: def.target > 0 ? clamp(value / def.target, 0, 1) : 0
      };
    },
    missionState: function (p) {
      return MISSIONS.map((def) => this.missionProgress(p, def));
    },
    missionOverall: function (p) {
      const st = this.missionState(p);
      const done = st.filter((x) => x.done).length;
      const prog = st.reduce((s, x) => s + x.progress, 0) / st.length;
      return { done: done, total: st.length, progress: prog, list: st };
    },

    streakOf: function (p) {
      if (!p) return 0;
      const days = new Set(p.streakDays || []);
      let streak = 0;
      const d = new Date();
      if (!days.has(todayKey(d))) d.setDate(d.getDate() - 1);
      while (days.has(todayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
      return streak;
    },
    playedToday: function (p) {
      return !!(p && (p.streakDays || []).indexOf(todayKey()) >= 0);
    },
    /* 추정 소모 kcal (참고용 추정치: 분당 약 7kcal) */
    kcalOf: function (p) {
      return Math.round((Number(p && p.totalSeconds) || 0) / 60 * 7);
    },

    recordRound: function (id, o) {
      const p = this.get(id);
      if (!p) return null;
      o = o || {};
      const tk = todayKey();
      p.totalPlays += 1;
      p.totalSeconds += Math.max(0, Math.round(o.secs || 0));
      if (p.streakDays.indexOf(tk) < 0) {
        p.streakDays.push(tk); p.streakDays.sort(); p.streakDays = p.streakDays.slice(-200);
      }
      const prevBest = Number(p.bestScores[o.modeId]) || 0;
      let isRecord = false;
      if ((Number(o.score) || 0) > prevBest) { p.bestScores[o.modeId] = Math.round(o.score); isRecord = true; }
      this.ensureMissions(p, tk);
      const m = p.missions;
      m.plays = (m.plays || 0) + 1;
      m.maxCombo = Math.max(m.maxCombo || 0, o.maxCombo || 0);
      for (const part of (o.parts || [])) {
        if (PARTS[part] && m.parts.indexOf(part) < 0) m.parts.push(part);
      }
      const newly = [];
      let missionXp = 0;
      for (const def of MISSIONS) {
        const st = this.missionProgress(p, def);
        if (st.done && m.claimed.indexOf(def.id) < 0) {
          m.claimed.push(def.id);
          newly.push({ id: def.id, title: def.title, xp: def.xp });
          missionXp += def.xp;
        }
      }
      const baseXp = Math.max(0, Math.round(o.baseXp || 0));
      const xpResult = this.addXp(id, baseXp + missionXp);
      this.save();
      return {
        isRecord: isRecord,
        best: Number(p.bestScores[o.modeId]) || 0,
        streak: this.streakOf(p),
        playedToday: true,
        missions: newly,
        missionXp: missionXp,
        baseXp: baseXp,
        xpGain: baseXp + missionXp,
        xp: xpResult,
        overall: this.missionOverall(p)
      };
    },

    recordBattle: function (winnerId, loserId, xpWin, xpLose) {
      const w = this.get(winnerId), l = this.get(loserId);
      if (!w || !l) return null;
      w.battleWins += 1;
      l.battleLosses += 1;
      const wr = this.addXp(winnerId, xpWin == null ? 120 : xpWin);
      const lr = this.addXp(loserId, xpLose == null ? 60 : xpLose);
      this.save();
      return { winner: wr, loser: lr };
    },
    recordBattleDraw: function (id1, id2, xpEach) {
      const a = this.addXp(id1, xpEach == null ? 70 : xpEach);
      const b = this.addXp(id2, xpEach == null ? 70 : xpEach);
      return { a: a, b: b };
    },

    /* ----------------------- -4kg 감량 챌린지 ----------------------- */
    challengeOf: function (p) {
      if (!p.challenge) p.challenge = newChallenge(p.id);
      return p.challenge;
    },
    updateChallenge: function (id, patch) {
      const p = this.get(id); if (!p) return null;
      const c = this.challengeOf(p);
      if (patch && typeof patch.enabled === 'boolean') c.enabled = patch.enabled;
      if (patch && patch.startKg !== undefined) {
        const v = Number(patch.startKg);
        c.startKg = (isFinite(v) && v > 20 && v < 400) ? Math.round(v * 10) / 10 : null;
        if (c.startKg != null && c.currentKg == null) c.currentKg = c.startKg;
      }
      if (patch && patch.currentKg !== undefined) {
        const v = Number(patch.currentKg);
        c.currentKg = (isFinite(v) && v > 20 && v < 400) ? Math.round(v * 10) / 10 : null;
      }
      if (patch && patch.startKg == null && patch.currentKg == null) { c.startKg = null; c.currentKg = null; c.log = []; }
      if (c.startKg != null && c.currentKg != null && (patch.startKg !== undefined || patch.currentKg !== undefined)) {
        c.log.push({ date: todayKey(), kg: c.currentKg });
        c.log = c.log.slice(-120);
      }
      this.save();
      return c;
    },
    challengeInfo: function (p) {
      const c = this.challengeOf(p);
      const has = c.startKg != null && c.currentKg != null;
      const lost = has ? Math.round((c.startKg - c.currentKg) * 10) / 10 : 0;
      const progress = has ? clamp(lost / c.goalKg, 0, 1) : 0;
      return {
        enabled: c.enabled, has: has, startKg: c.startKg, currentKg: c.currentKg, goalKg: c.goalKg,
        lost: lost, progress: progress,
        remaining: has ? Math.max(0, Math.round((c.goalKg - lost) * 10) / 10) : c.goalKg,
        kcal: this.kcalOf(p), streak: this.streakOf(p)
      };
    },

    /* 오늘의 추천 루틴 (요일별 고정 순환) */
    todayRoutine: function () {
      const idx = new Date().getDay();
      const list = ROUTINES[idx % ROUTINES.length];
      return {
        idx: idx,
        list: list.map((x) => ({ type: x.type, sub: x.sub || null })),
        names: list.map((x) => EX_NAMES[x.type === 'cardio' ? 'cardio:' + x.sub : x.type] || x.type),
        text: list.map((x) => EX_NAMES[x.type === 'cardio' ? 'cardio:' + x.sub : x.type] || x.type).join(' → ')
      };
    },
    exName: function (seg) {
      if (seg.type === 'cardio') return EX_NAMES['cardio:' + (seg.sub || 'jump')] || '유산소';
      return EX_NAMES[seg.type] || seg.type;
    },

    /* ----------------------- DOM 렌더 (홈) ----------------------- */
    renderFamilyBar: function () {
      const el = document.getElementById('family-bar');
      if (!el) return;
      const activeId = this.activeId();
      const html = this.list().map((p) => {
        const info = levelInfo(p.xp);
        const st = stageOf(info.level);
        const on = p.id === activeId;
        return '<div class="prof-card' + (on ? ' active' : '') + '" data-pid="' + p.id + '" style="--pc:' + p.color + '" role="button" tabindex="0" aria-pressed="' + on + '" aria-label="' + esc(p.name) + ' 캐릭터 선택">' +
          '<div class="prof-av-wrap"><canvas class="avatar-canvas" data-pid="' + p.id + '" data-kind="card" width="72" height="72" aria-hidden="true"></canvas>' +
          (on ? '<span class="prof-on">플레이 중</span>' : '') + '</div>' +
          '<div class="prof-info">' +
            '<div class="prof-name">' + esc(p.name) + '</div>' +
            '<div class="prof-lv">LV.' + info.level + ' · ' + st.emoji + ' ' + st.name + '</div>' +
            '<div class="prof-mini"><span class="prof-xpmini"><i style="width:' + (info.into / info.need * 100).toFixed(0) + '%"></i></span><span>' + info.into + '/' + info.need + ' XP</span></div>' +
          '</div>' +
          '<button type="button" class="prof-edit" data-edit="' + p.id + '" title="이름·색상 수정" aria-label="' + esc(p.name) + ' 이름·색상 수정">✏️</button>' +
        '</div>';
      }).join('');
      el.innerHTML = html;
      if (MFA.Avatar) MFA.Avatar.refreshAnimations();
    },

    renderMissions: function () {
      const el = document.getElementById('home-missions');
      if (!el) return;
      const p = this.active();
      const ov = this.missionOverall(p);
      let html = ov.list.map((m) => {
        const icon = m.done ? '✅' : '⬜';
        const valTxt = m.id === 'plays' ? m.value + '/' + m.target + '판'
          : m.id === 'combo' ? m.value + '/' + m.target + '콤보'
          : m.value + '/' + m.target + '부위';
        return '<div class="msn-row' + (m.done ? ' done' : '') + '">' +
          '<span class="msn-ic">' + icon + '</span>' +
          '<div class="msn-main">' +
            '<div class="msn-top"><b>' + m.title + '</b><span>' + valTxt + ' · +' + m.xp + ' XP</span></div>' +
            '<div class="msn-bar"><i style="width:' + (m.progress * 100).toFixed(0) + '%"></i></div>' +
          '</div></div>';
      }).join('');
      html += '<div class="msn-foot"><span>오늘의 미션 ' + ov.done + '/' + ov.total + ' 완료</span><span class="msn-foot-bar"><i style="width:' + (ov.progress * 100).toFixed(0) + '%"></i></span></div>';
      el.innerHTML = html;
    },

    renderWeightWidget: function () {
      const el = document.getElementById('weight-widget');
      if (!el) return;
      const p = this.active();
      const c = this.challengeOf(p);
      const info = this.challengeInfo(p);
      const routine = this.todayRoutine();
      if (!c.enabled) {
        el.innerHTML =
          '<div class="ww-head"><h3>🔥 -4kg 감량 챌린지</h3><span class="ww-priv">🔒 ' + esc(p.name) + ' 전용</span></div>' +
          '<button type="button" class="ww-start" id="btn-weight-enable">🔥 -4kg 감량 챌린지 시작하기</button>' +
          '<div class="ww-priv-note">체중 기록은 ' + esc(p.name) + ' 프로필에만 저장되고 다른 가족에게는 보이지 않아요.</div>';
        return;
      }
      let middle;
      if (!info.has) {
        middle = '<button type="button" class="ww-input-btn" id="btn-weight-input">⚖️ 시작 체중 입력 → -4kg 도전!</button>' +
          '<div class="ww-priv-note">기록을 원할 때만 체중을 입력해요 · ' + esc(p.name) + ' 프로필에만 저장(다른 프로필에 표시 안 됨)</div>';
      } else {
        const sign = info.lost >= 0 ? '-' : '+';
        middle =
          '<div class="ww-numbers"><span>시작 ' + info.startKg.toFixed(1) + 'kg → 현재 <b>' + info.currentKg.toFixed(1) + 'kg</b></span>' +
          '<span class="ww-delta">' + sign + Math.abs(info.lost).toFixed(1) + 'kg / -' + info.goalKg.toFixed(1) + 'kg</span></div>' +
          '<div class="ww-bar"><i style="width:' + (info.progress * 100).toFixed(0) + '%"></i></div>' +
          '<div class="ww-meta"><span>남은 목표 <b>' + info.remaining.toFixed(1) + 'kg</b></span><button type="button" class="ww-mini-btn" id="btn-weight-input">⚖️ 체중 기록</button></div>' +
          '<div class="ww-priv-note">🔒 체중 기록은 ' + esc(p.name) + ' 프로필에만 저장돼요</div>';
      }
      el.innerHTML =
        '<div class="ww-head"><h3>🔥 -4kg 감량 챌린지</h3><span class="ww-goal">목표 -4.0kg</span></div>' +
        middle +
        '<div class="ww-stats"><span>🔥 ' + info.streak + '일 연속</span><span>약 ' + info.kcal + ' kcal 소모 <small>(참고용 추정치)</small></span></div>' +
        '<button type="button" class="ww-routine" id="btn-routine">▶ 오늘 추천: ' + esc(routine.text) + '</button>';
    }
  };

  Profiles.escapeHtml = esc;
  MFA.Profiles = Profiles;
})();
