/* =====================================================================
   audio.js — 모션 핏 아케이드 v2
   AudioContext 100% 합성(저작권 0): 아케이드 BGM + 효과음 분리 토글
   - 일반 모드 128 BPM / 피버·배틀 142 BPM
   ===================================================================== */
'use strict';
(function () {
  const MFA = (window.MFA = window.MFA || {});
  const Profiles = MFA.Profiles;

  /* 32스텝(2마디) 패턴: 업비트 신스 베이스 + 경쾌한 아케이드 멜로디 (A 마이너) */
  const BASS_PAT = [
    45, 45, 45, 45, 48, 45, 45, 40,
    45, 45, 52, 45, 48, 45, 43, 40,
    41, 41, 41, 41, 45, 41, 41, 36,
    43, 43, 47, 43, 45, 43, 40, 40
  ];
  const LEAD_PAT = [
    69, 0, 72, 0, 76, 0, 74, 72,
    69, 0, 72, 0, 79, 0, 76, 74,
    77, 0, 72, 0, 69, 0, 72, 76,
    74, 0, 72, 0, 76, 79, 81, 0
  ];
  const KICK_STEPS = [0, 4, 8, 12, 16, 20, 24, 28];

  function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  const Audio = {
    ctx: null,
    master: null,
    bgmGain: null,
    _timer: null,
    _next: 0,
    _step: 0,
    _bpm: 128,
    _playing: false,
    _fever: false,
    _battle: false,

    ensure: function () {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') { try { this.ctx.resume().catch(function () {}); } catch (e) { /* ignore */ } }
        return this.ctx;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.85;
        this.master.connect(this.ctx.destination);
        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.34;
        this.bgmGain.connect(this.master);
      } catch (e) { this.ctx = null; return null; }
      return this.ctx;
    },

    sfxEnabled: function () { return !!(Profiles && Profiles.settings().sfx); },
    bgmEnabled: function () { return !!(Profiles && Profiles.settings().bgm); },

    /* ---------------- 효과음 프리미티브 (sfx 토글 적용) ---------------- */
    _tone: function (freq, dur, opts) {
      if (!this.sfxEnabled()) return;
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
      o.connect(g).connect(this.master);
      o.start(t0); o.stop(t0 + dur + 0.05);
    },
    _noise: function (dur, vol, delay, hp) {
      if (!this.sfxEnabled()) return;
      const c = this.ensure(); if (!c) return;
      dur = dur || 0.09; vol = vol == null ? 0.18 : vol; delay = delay || 0;
      const t0 = c.currentTime + delay;
      const len = Math.max(1, Math.floor(c.sampleRate * dur));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource(); src.buffer = buf;
      const g = c.createGain(); g.gain.value = vol;
      const f = c.createBiquadFilter(); f.type = hp ? 'highpass' : 'lowpass'; f.frequency.value = hp || 1700;
      src.connect(f).connect(g).connect(this.master);
      src.start(t0);
    },

    /* ---------------- 효과음 ---------------- */
    countdown: function () { this._tone(520, 0.12, { type: 'triangle', vol: 0.16 }); },
    go: function () { this._tone(880, 0.3, { to: 1320, type: 'triangle', vol: 0.2 }); },
    pop: function () { this._tone(620, 0.09, { to: 980, type: 'sine', vol: 0.2 }); this._noise(0.05, 0.1); },
    coin: function () { this._tone(1046, 0.08, { type: 'square', vol: 0.08 }); this._tone(1568, 0.16, { type: 'square', vol: 0.08, delay: 0.07 }); },
    jump: function () { this._tone(280, 0.2, { to: 720, type: 'triangle', vol: 0.18 }); },
    squatGood: function (perfect) {
      this._tone(perfect ? 660 : 520, 0.12, { type: 'triangle', vol: 0.16 });
      if (perfect) this._tone(990, 0.2, { type: 'triangle', vol: 0.16, delay: 0.09 });
    },
    lunge: function () { this._tone(392, 0.1, { to: 523, type: 'triangle', vol: 0.18 }); this._tone(659, 0.14, { type: 'triangle', vol: 0.14, delay: 0.08 }); },
    wave: function (k) {
      k = k || 1;
      this._tone(180, 0.28, { to: 900 * k, type: 'sawtooth', vol: 0.09 });
      this._tone(360, 0.22, { to: 1400 * k, type: 'sine', vol: 0.12, delay: 0.03 });
    },
    cue: function () { this._tone(440, 0.08, { type: 'square', vol: 0.05 }); },
    tick: function () { this._tone(300, 0.05, { type: 'square', vol: 0.05 }); },
    stage: function () { this._tone(523, 0.12, { type: 'triangle', vol: 0.14 }); this._tone(784, 0.18, { type: 'triangle', vol: 0.14, delay: 0.1 }); },
    hurt: function () { this._tone(220, 0.26, { to: 70, type: 'sawtooth', vol: 0.16 }); this._noise(0.12, 0.14); },
    miss: function () { this._tone(240, 0.18, { to: 160, type: 'triangle', vol: 0.1 }); },
    missSoft: function () { this._tone(320, 0.1, { to: 260, type: 'triangle', vol: 0.08 }); },
    fever: function () { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.14, { type: 'triangle', vol: 0.14, delay: i * 0.07 })); },
    combo: function (n) { this._tone(440 + (n % 10) * 55, 0.11, { to: 660 + (n % 10) * 55, type: 'triangle', vol: 0.11 }); },
    fanfare: function () {
      const seq = [523, 659, 784, 1046, 1318];
      seq.forEach((f, i) => {
        this._tone(f, 0.22, { type: 'triangle', vol: 0.16, delay: i * 0.11 });
        this._tone(f / 2, 0.22, { type: 'sine', vol: 0.1, delay: i * 0.11 });
      });
    },
    lose: function () { this._tone(330, 0.3, { to: 110, type: 'sawtooth', vol: 0.12 }); },
    /* v2 신규 */
    levelUp: function () {
      const seq = [523, 659, 784, 1046, 1318, 1568];
      seq.forEach((f, i) => {
        this._tone(f, 0.2, { type: 'triangle', vol: 0.17, delay: i * 0.09 });
        this._tone(f / 2, 0.2, { type: 'square', vol: 0.05, delay: i * 0.09 });
      });
      this._tone(2093, 0.5, { type: 'triangle', vol: 0.12, delay: seq.length * 0.09 });
    },
    evolve: function () {
      const seq = [659, 784, 988, 1318, 1568, 1976];
      seq.forEach((f, i) => this._tone(f, 0.26, { type: 'sine', vol: 0.15, delay: i * 0.08 }));
      this._noise(0.4, 0.05, 0, 6000);
    },
    mission: function () {
      this._tone(784, 0.12, { type: 'triangle', vol: 0.14 });
      this._tone(1046, 0.22, { type: 'triangle', vol: 0.14, delay: 0.09 });
    },
    hit: function () {
      this._tone(160, 0.14, { to: 60, type: 'sawtooth', vol: 0.16 });
      this._noise(0.07, 0.16);
    },
    rep: function () { this._tone(480, 0.09, { to: 720, type: 'triangle', vol: 0.12 }); },
    ring: function () { this._tone(740, 0.1, { to: 1180, type: 'sine', vol: 0.18 }); this._noise(0.05, 0.08, 0, 4000); },
    wing: function () {
      [392, 523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.2, { type: 'triangle', vol: 0.14, delay: i * 0.05 }));
      this._noise(0.3, 0.08, 0, 2500);
    },
    ko: function () {
      this._tone(220, 0.5, { to: 44, type: 'sawtooth', vol: 0.2 });
      this._noise(0.25, 0.2);
      [392, 523, 659, 784].forEach((f, i) => this._tone(f, 0.24, { type: 'triangle', vol: 0.16, delay: 0.25 + i * 0.09 }));
    },

    /* ---------------- BGM 신스 ---------------- */
    startBgm: function (opts) {
      this.ensure();
      this._battle = !!(opts && opts.battle);
      this._bpm = (this._battle || this._fever) ? 142 : 128;
      if (!this.bgmEnabled()) return;
      if (!this.ctx) return;
      this._playing = true;
      if (this._timer) return;
      this._step = 0;
      this._next = this.ctx.currentTime + 0.08;
      const self = this;
      this._timer = setInterval(function () { self._sched(); }, 45);
    },
    stopBgm: function () {
      this._playing = false;
      if (this._timer) { clearInterval(this._timer); this._timer = null; }
    },
    isPlaying: function () { return !!(this._playing && this._timer); },
    setFever: function (on) {
      this._fever = !!on;
      if (!this._battle) this._bpm = this._fever ? 142 : 128;
    },
    setBattle: function (on) {
      this._battle = !!on;
      this._bpm = (this._battle || this._fever) ? 142 : 128;
    },
    /* 설정 토글 반영: BGM 꺼지면 정지, 켜지면 재생 재개 */
    refreshSettings: function () {
      if (!this.bgmEnabled()) { this.stopBgm(); return; }
      if (this._playing && this.ctx) {
        this._next = this.ctx.currentTime + 0.08;
        if (!this._timer) {
          const self = this;
          this._timer = setInterval(function () { self._sched(); }, 45);
          this._next = this.ctx.currentTime + 0.08;
        }
      }
    },

    _sched: function () {
      const c = this.ctx;
      if (!c || !this._playing) return;
      if (c.state === 'suspended') { try { c.resume().catch(function () {}); } catch (e) { /* ignore */ } return; }
      const stepDur = 60 / this._bpm / 4;
      let guard = 0;
      while (this._next < c.currentTime + 0.16 && guard++ < 16) {
        this._playStep(this._step, this._next, stepDur);
        this._step = (this._step + 1) % 32;
        this._next += stepDur;
      }
    },

    _playStep: function (step, t0, stepDur) {
      if (!this.bgmEnabled()) return;
      const out = this.bgmGain;
      const fever = this._fever;
      if (KICK_STEPS.indexOf(step) >= 0 || (fever && (step === 14 || step === 30))) this._kick(t0, out);
      if (step % 2 === 0) this._hat(t0, out, step % 4 === 2 ? 0.05 : 0.032, false);
      else if (fever) this._hat(t0, out, 0.045, true);
      const bn = BASS_PAT[step];
      if (bn) this._bass(midi(bn), t0, stepDur * 1.65, out);
      const ln = LEAD_PAT[step];
      if (ln) this._lead(midi(ln + (fever ? 12 : 0)), t0, stepDur * 1.25, out, step % 4 === 0 ? 0.075 : 0.05);
      if (fever && (step % 8 === 0)) this._lead(midi(ln || 69), t0, stepDur * 2, out, 0.035);
    },
    _kick: function (t0, out) {
      const c = this.ctx;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t0);
      o.frequency.exponentialRampToValueAtTime(44, t0 + 0.13);
      g.gain.setValueAtTime(0.55, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
      o.connect(g).connect(out);
      o.start(t0); o.stop(t0 + 0.2);
    },
    _hat: function (t0, out, vol, open) {
      const c = this.ctx;
      const dur = open ? 0.09 : 0.03;
      const len = Math.max(1, Math.floor(c.sampleRate * dur));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource(); src.buffer = buf;
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
      const g = c.createGain(); g.gain.value = vol * 3;
      src.connect(f).connect(g).connect(out);
      src.start(t0);
    },
    _bass: function (freq, t0, dur, out) {
      const c = this.ctx;
      const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t0);
      f.type = 'lowpass'; f.frequency.setValueAtTime(520, t0);
      f.Q.value = 5;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.30, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(f).connect(g).connect(out);
      o.start(t0); o.stop(t0 + dur + 0.03);
    },
    _lead: function (freq, t0, dur, out, vol) {
      const c = this.ctx;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.05, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(out);
      o.start(t0); o.stop(t0 + dur + 0.03);
    }
  };

  MFA.Audio = Audio;
})();
