/* =========================================================
   烬天门 · Ember Gate — procedural audio
   Every sound and every note of music is synthesized with
   the Web Audio API. No samples, no network needed.
   ========================================================= */
(function () {
  'use strict';

  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  const PENTA = {
    D2: 73.42, F2: 87.31, G2: 98.0, A2: 110.0, C2: 65.41,
    D3: 146.83, F3: 174.61, G3: 196.0, A3: 220.0, C3: 130.81,
    C4: 261.63, D4: 293.66, F4: 349.23, G4: 392.0, A4: 440.0,
    C5: 523.25, D5: 587.33, F5: 698.46, G5: 783.99, A5: 880.0
  };

  // Battle melody: 32 sixteenth-note steps (2 bars). D minor pentatonic.
  const BATTLE_LEAD = [
    'D5', null, 'C5', 'A4', 'G4', null, 'A4', 'C5',
    'D5', null, 'F5', 'D5', 'C5', null, 'A4', 'G4',
    'F4', null, 'G4', 'A4', 'C5', null, 'D5', 'C5',
    'A4', 'G4', 'F4', null, 'D4', 'F4', null, 'A4'
  ];
  const BATTLE_LEAD_P2 = [
    'D5', 'F5', 'C5', 'D5', 'A4', 'C5', 'A4', 'G4',
    'F4', 'G4', 'A4', 'C5', 'D5', 'F5', 'G5', 'A5',
    'G5', 'F5', 'D5', 'C5', 'A4', 'C5', 'D5', 'A4',
    'F4', 'G4', 'A4', 'G4', 'F4', 'D4', 'C4', 'D4'
  ];
  const BATTLE_BASS = ['D2', 'D2', 'A2', 'G2', 'D2', 'F2', 'C2', 'A2'];
  const TITLE_PLUCK = [
    'D4', null, null, 'A4', null, 'G4', null, 'F4',
    'D4', null, 'C5', null, 'A4', null, 'G4', null,
    'F4', null, null, 'C5', null, 'A4', null, 'G4',
    'D4', null, 'F4', 'G4', 'A4', null, 'D4', null
  ];

  const Audio = {
    ctx: null,
    master: null,
    musicBus: null,
    sfxBus: null,
    noiseBuffer: null,
    muted: false,
    unlocked: false,
    mode: null,
    intensity: 1,
    timer: null,
    step: 0,
    stepDur: 0.15,
    nextTime: 0,

    init() {
      if (this.ctx || !AudioCtor) return this.ctx;
      try {
        this.ctx = new AudioCtor();
      } catch (err) {
        this.ctx = null;
        return null;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.82;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.22;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.5;
      this.musicBus.connect(this.master);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.92;
      this.sfxBus.connect(this.master);

      // Two seconds of cached white noise for impacts, winds, and echoes.
      const len = Math.floor(ctx.sampleRate * 2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.06 * white) / 1.06;
        data[i] = white * 0.82 + last * 2.2;
      }
      this.noiseBuffer = buf;
      return ctx;
    },

    unlock() {
      const ctx = this.init();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      this.unlocked = true;
    },

    setMuted(value) {
      this.muted = !!value;
      if (this.master && this.ctx) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.82, t, 0.025);
      }
    },

    /* ------------------------------------------------ low level voices */
    _tone(dest, t, opts) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, opts.f0), t);
      if (opts.f1 && opts.f1 !== opts.f0) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f1), t + (opts.glide || opts.dur));
      }
      if (opts.detune) osc.detune.setValueAtTime(opts.detune, t);
      let node = osc;
      if (opts.filter) {
        const filter = ctx.createBiquadFilter();
        filter.type = opts.filter;
        filter.frequency.setValueAtTime(opts.cutoff || 1200, t);
        if (opts.cutoffEnd) {
          filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.cutoffEnd), t + opts.dur);
        }
        filter.Q.value = opts.q || 0.7;
        node.connect(filter);
        node = filter;
      }
      node.connect(gain);
      gain.connect(dest || this.sfxBus);
      const peak = Math.max(0.0002, opts.gain || 0.08);
      const atk = opts.attack == null ? 0.005 : opts.attack;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + atk);
      if (opts.hold) {
        gain.gain.setValueAtTime(peak, t + atk + opts.hold);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + atk + opts.hold + (opts.release || opts.dur));
      } else {
        gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(opts.dur, atk + 0.01));
      }
      osc.start(t);
      osc.stop(t + opts.dur + (opts.hold || 0) + (opts.release || 0) + 0.06);
    },

    _noise(dest, t, opts) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      if (opts.rate) src.playbackRate.setValueAtTime(opts.rate, t);
      const filter = ctx.createBiquadFilter();
      filter.type = opts.filter || 'lowpass';
      filter.frequency.setValueAtTime(opts.f0 || 1000, t);
      if (opts.f1) filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.f1), t + opts.dur);
      filter.Q.value = opts.q || 0.8;
      const gain = ctx.createGain();
      const peak = Math.max(0.0002, opts.gain || 0.08);
      const atk = opts.attack == null ? 0.004 : opts.attack;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + atk);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest || this.sfxBus);
      src.start(t, Math.random() * 1.5);
      src.stop(t + opts.dur + 0.05);
    },

    /* ------------------------------------------------ percussion / instruments */
    _pluck(t, freq, dur, gain, opts) {
      const o = opts || {};
      this._tone(o.dest || this.musicBus, t, {
        type: 'triangle', f0: freq, dur: dur || 0.34, gain: gain || 0.05,
        attack: 0.006, filter: 'lowpass', cutoff: o.cutoff || 2400, q: 0.6
      });
      this._tone(o.dest || this.musicBus, t, {
        type: 'sine', f0: freq * 2.003, dur: (dur || 0.34) * 0.55, gain: (gain || 0.05) * 0.22,
        attack: 0.004
      });
      if (o.octave) {
        this._tone(o.dest || this.musicBus, t + 0.006, {
          type: 'triangle', f0: freq * 0.5, dur: (dur || 0.34) * 1.2, gain: (gain || 0.05) * 0.35,
          attack: 0.008, filter: 'lowpass', cutoff: 900
        });
      }
    },

    _pad(t, freqs, dur, gain) {
      for (let i = 0; i < freqs.length; i++) {
        const f = freqs[i];
        this._tone(this.musicBus, t, {
          type: i % 2 ? 'sine' : 'triangle', f0: f, dur, gain, attack: dur * 0.35,
          hold: dur * 0.25, release: dur * 0.45, detune: i * 3 - 4,
          filter: 'lowpass', cutoff: 720, q: 0.4
        });
        this._tone(this.musicBus, t, {
          type: 'sine', f0: f * 2.004, dur, gain: gain * 0.3, attack: dur * 0.4,
          hold: dur * 0.2, release: dur * 0.45
        });
      }
    },

    _dizi(t, freq, dur, gain) {
      // A breathy bamboo-flute gesture for phase two.
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.linearRampToValueAtTime(freq * 1.012, t + 0.05);
      lfo.frequency.value = 5.4;
      lfoGain.gain.value = freq * 0.009;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      filter.type = 'lowpass';
      filter.frequency.value = Math.min(3400, freq * 3.2);
      gainNode.gain.setValueAtTime(0.0001, t);
      gainNode.gain.linearRampToValueAtTime(gain, t + 0.028);
      gainNode.gain.exponentialRampToValueAtTime(gain * 0.55, t + dur * 0.5);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(this.musicBus);
      osc.start(t); lfo.start(t);
      osc.stop(t + dur + 0.06); lfo.stop(t + dur + 0.06);
    },

    _taiko(t, gain, pitch) {
      this._tone(this.musicBus, t, {
        type: 'sine', f0: (pitch || 105), f1: (pitch || 105) * 0.42, dur: 0.26, gain,
        attack: 0.003
      });
      this._noise(this.musicBus, t, {
        filter: 'lowpass', f0: 420, f1: 130, dur: 0.11, gain: gain * 0.65
      });
    },

    _kick(t, gain) {
      this._tone(this.musicBus, t, {
        type: 'sine', f0: 128, f1: 42, dur: 0.2, gain, attack: 0.003
      });
      this._tone(this.musicBus, t, {
        type: 'triangle', f0: 62, f1: 36, dur: 0.16, gain: gain * 0.35, attack: 0.003
      });
    },

    _hat(t, gain, open) {
      this._noise(this.musicBus, t, {
        filter: 'highpass', f0: 6200, dur: open ? 0.09 : 0.032, gain
      });
    },

    _snare(t, gain) {
      this._noise(this.musicBus, t, {
        filter: 'bandpass', f0: 1850, q: 0.9, dur: 0.11, gain
      });
      this._tone(this.musicBus, t, {
        type: 'triangle', f0: 190, f1: 95, dur: 0.09, gain: gain * 0.75, attack: 0.003
      });
    },

    /* ------------------------------------------------ music */
    startMusic(mode, intensity) {
      const ctx = this.init();
      if (!ctx) return;
      this.mode = mode;
      this.intensity = intensity || 1;
      this.stepDur = mode === 'battle' ? 60 / 112 / 4 : 60 / 76 / 4;
      this.step = 0;
      this.nextTime = ctx.currentTime + 0.08;
      if (this.timer) clearInterval(this.timer);
      this._schedule();
      this.timer = setInterval(() => this._schedule(), 40);
    },

    stopMusic() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.mode = null;
    },

    setIntensity(level) {
      this.intensity = level;
    },

    _schedule() {
      const ctx = this.ctx;
      if (!ctx || !this.mode) return;
      const horizon = ctx.currentTime + 0.16;
      let guard = 0;
      while (this.nextTime < horizon && guard++ < 16) {
        this._playStep(this.step, Math.max(ctx.currentTime + 0.01, this.nextTime));
        this.nextTime += this.stepDur;
        this.step = (this.step + 1) % 32;
      }
    },

    _playStep(step, t) {
      if (this.mode === 'title') {
        this._titleStep(step, t);
      } else if (this.mode === 'battle') {
        this._battleStep(step, t);
      }
    },

    _titleStep(step, t) {
      const sd = this.stepDur;
      if (step === 0) {
        this._pad(t, [PENTA.D3, PENTA.A3, PENTA.C4, PENTA.F4], sd * 16, 0.036);
      }
      if (step === 16) {
        this._pad(t, [PENTA.D3, PENTA.G3, PENTA.C4, PENTA.F4], sd * 16, 0.034);
      }
      const note = TITLE_PLUCK[step];
      if (note) {
        this._pluck(t, PENTA[note], 0.65, 0.05, { cutoff: 2000, octave: true });
      }
      if (step === 8 || step === 24) {
        this._tone(this.musicBus, t, { type: 'sine', f0: 2200, dur: 0.9, gain: 0.009, attack: 0.004 });
        this._tone(this.musicBus, t + 0.24, { type: 'sine', f0: 1760, dur: 0.8, gain: 0.006, attack: 0.004 });
      }
      if (step === 0 || step === 16) {
        this._hat(t, 0.004, true);
      }
    },

    _battleStep(step, t) {
      const sd = this.stepDur;
      const p2 = this.intensity >= 2;
      const bar = step % 16;

      // Low pulse + percussion
      if (step % 8 === 0) {
        const bass = BATTLE_BASS[Math.floor(step / 4) % 8];
        this._tone(this.musicBus, t, {
          type: 'sawtooth', f0: PENTA[bass], dur: sd * 7.2, gain: 0.055,
          attack: 0.012, filter: 'lowpass', cutoff: 380, q: 0.9
        });
        this._tone(this.musicBus, t, {
          type: 'triangle', f0: PENTA[bass], dur: sd * 5.5, gain: 0.06, attack: 0.01
        });
      }
      if (step % 8 === 4) {
        const bass = BATTLE_BASS[Math.floor(step / 4) % 8];
        this._tone(this.musicBus, t, {
          type: 'triangle', f0: PENTA[bass] * 1.5, dur: sd * 3.5, gain: 0.028, attack: 0.01
        });
      }

      const kickSteps = p2 ? [0, 6, 8, 11, 14] : [0, 8, 11];
      const taikoSteps = p2 ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 4, 6, 8, 12, 14];
      if (kickSteps.indexOf(bar) !== -1) this._kick(t, 0.1);
      if (taikoSteps.indexOf(bar) !== -1) this._taiko(t, bar === 0 || bar === 8 ? 0.085 : 0.055, bar === 6 || bar === 14 ? 130 : 98);
      if (bar === 4 || bar === 12) this._snare(t, p2 ? 0.05 : 0.038);
      if (p2 && (bar === 7 || bar === 15)) this._snare(t, 0.028);
      // hats: soft 8ths, 16ths when enraged
      if (step % 2 === 0) this._hat(t, step % 4 === 2 ? 0.014 : 0.01, false);
      if (p2 && step % 2 === 1) this._hat(t, 0.007, false);

      // Melody
      if (p2) {
        const n2 = BATTLE_LEAD_P2[step];
        if (n2) {
          this._pluck(t, PENTA[n2], 0.23, 0.044, { cutoff: 2600 });
          if (step % 2 === 0) this._dizi(t, PENTA[n2] * 2, 0.19, 0.013);
        }
      } else {
        const n = BATTLE_LEAD[step];
        if (n) {
          this._pluck(t, PENTA[n], 0.27, 0.05, { cutoff: 2400, octave: step % 4 === 0 });
        }
        // A quiet low harmony answer to keep the loop moving.
        if (step === 20) this._pluck(t, PENTA.F4, 0.3, 0.022, { cutoff: 1500 });
        if (step === 28) this._pluck(t, PENTA.D4, 0.45, 0.024, { cutoff: 1500, octave: true });
      }

      // Distant gong marks each two-bar cycle.
      if (step === 0) {
        this._tone(this.musicBus, t, {
          type: 'sine', f0: 146.8, dur: 1.3, gain: 0.035, attack: 0.01,
          filter: 'lowpass', cutoff: 520
        });
        this._tone(this.musicBus, t, { type: 'sine', f0: 293.6, dur: 0.8, gain: 0.012, attack: 0.01 });
      }
    },

    /* ------------------------------------------------ sound effects */
    play(name, param) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime + 0.002;
      const p = param || {};
      switch (name) {
        case 'ui':
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 620, f1: 880, dur: 0.07, gain: 0.045 });
          break;
        case 'uiStart':
          this._tone(this.sfxBus, t, { type: 'sine', f0: 110, dur: 1.2, gain: 0.13, attack: 0.008 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 165, dur: 1.0, gain: 0.06, attack: 0.008 });
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 330, f1: 300, dur: 0.7, gain: 0.035, attack: 0.008 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 1800, f1: 500, dur: 0.5, gain: 0.05 });
          break;
        case 'slash':
          this._noise(this.sfxBus, t, {
            filter: 'bandpass', f0: p.step === 2 ? 1700 : 2600, f1: p.step === 2 ? 380 : 600,
            q: 0.9, dur: p.step === 2 ? 0.2 : 0.14, gain: p.step === 2 ? 0.16 : 0.115
          });
          this._tone(this.sfxBus, t, {
            type: 'sawtooth', f0: p.step === 2 ? 360 : 560, f1: p.step === 2 ? 100 : 190,
            dur: p.step === 2 ? 0.18 : 0.1, gain: 0.032, filter: 'lowpass', cutoff: 1500
          });
          break;
        case 'airSlash':
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 3200, f1: 850, q: 1.1, dur: 0.17, gain: 0.105 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 980, f1: 1760, dur: 0.08, gain: 0.025 });
          break;
        case 'hit':
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 1600, f1: 260, dur: 0.095, gain: 0.17 });
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 190, f1: 70, dur: 0.12, gain: 0.11 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 3400, dur: 0.045, gain: 0.06 });
          break;
        case 'hitHeavy':
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 2000, f1: 180, dur: 0.16, gain: 0.22 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 98, f1: 36, dur: 0.25, gain: 0.2 });
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 240, f1: 80, dur: 0.14, gain: 0.08 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 4200, f1: 1800, dur: 0.11, gain: 0.06 });
          break;
        case 'slide':
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 1250, f1: 260, dur: 0.36, gain: 0.095, attack: 0.025 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 520, f1: 180, q: 1.2, dur: 0.3, gain: 0.045 });
          break;
        case 'jump':
          this._tone(this.sfxBus, t, { type: 'sine', f0: 260, f1: 520, dur: 0.12, gain: 0.065 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 950, f1: 1800, dur: 0.06, gain: 0.03 });
          break;
        case 'doubleJump':
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 390, f1: 780, dur: 0.14, gain: 0.06 });
          this._tone(this.sfxBus, t + 0.03, { type: 'sine', f0: 760, f1: 1220, dur: 0.13, gain: 0.03 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 2600, f1: 900, dur: 0.14, gain: 0.05 });
          break;
        case 'slideJump':
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 1500, f1: 3200, dur: 0.13, gain: 0.07 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 300, f1: 620, dur: 0.13, gain: 0.06 });
          break;
        case 'land':
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 420, f1: 120, dur: 0.08, gain: 0.055 });
          break;
        case 'hurt':
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 190, f1: 68, dur: 0.24, gain: 0.09, filter: 'lowpass', cutoff: 900 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 900, f1: 300, q: 0.9, dur: 0.2, gain: 0.12 });
          break;
        case 'special':
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 380, f1: 4200, q: 1.1, dur: 0.24, gain: 0.13, attack: 0.03 });
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 110, f1: 620, dur: 0.24, gain: 0.05, filter: 'lowpass', cutoff: 900 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 880, f1: 1320, dur: 0.3, gain: 0.02 });
          break;
        case 'specialSlash':
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 4200, f1: 500, q: 1.0, dur: 0.34, gain: 0.18 });
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 760, f1: 90, dur: 0.3, gain: 0.06, filter: 'lowpass', cutoff: 2000 });
          break;
        case 'specialHit':
          this._tone(this.sfxBus, t, { type: 'sine', f0: 96, f1: 34, dur: 0.45, gain: 0.23 });
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 2600, f1: 180, dur: 0.38, gain: 0.2 });
          this._tone(this.sfxBus, t + 0.02, { type: 'triangle', f0: 1400, f1: 500, dur: 0.3, gain: 0.045 });
          break;
        case 'bossWindup':
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 68, f1: 108, dur: 0.26, gain: 0.055, filter: 'lowpass', cutoff: 300 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 260, f1: 880, q: 1.2, dur: 0.24, gain: 0.04, attack: 0.04 });
          break;
        case 'slam':
          this._tone(this.sfxBus, t, { type: 'sine', f0: 118, f1: 34, dur: 0.4, gain: 0.25 });
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 235, f1: 80, dur: 0.14, gain: 0.06 });
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 1100, f1: 110, dur: 0.32, gain: 0.2 });
          this._noise(this.sfxBus, t + 0.01, { filter: 'highpass', f0: 2800, dur: 0.06, gain: 0.04 });
          break;
        case 'shockwave':
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 620, f1: 140, dur: 0.26, gain: 0.085, attack: 0.02 });
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 96, f1: 48, dur: 0.24, gain: 0.045, filter: 'lowpass', cutoff: 380 });
          break;
        case 'leap':
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 260, f1: 1100, q: 0.9, dur: 0.3, gain: 0.1, attack: 0.03 });
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 88, f1: 170, dur: 0.28, gain: 0.06 });
          break;
        case 'rush':
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 280, f1: 1350, q: 0.9, dur: 0.46, gain: 0.13, attack: 0.02 });
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 52, f1: 74, dur: 0.46, gain: 0.055, filter: 'lowpass', cutoff: 260 });
          break;
        case 'roar':
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 88, f1: 54, dur: 0.95, gain: 0.11, attack: 0.05, filter: 'lowpass', cutoff: 520, cutoffEnd: 240 });
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 119, f1: 72, dur: 0.9, gain: 0.06, attack: 0.06, filter: 'lowpass', cutoff: 460 });
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 720, f1: 180, dur: 0.85, gain: 0.1, attack: 0.06 });
          break;
        case 'lightning':
          this._noise(this.sfxBus, t, { filter: 'highpass', f0: 1400, dur: 0.2, gain: 0.13, attack: 0.002 });
          this._noise(this.sfxBus, t, { filter: 'bandpass', f0: 3200, f1: 1100, dur: 0.26, gain: 0.07 });
          this._tone(this.sfxBus, t, { type: 'sawtooth', f0: 1900, f1: 240, dur: 0.19, gain: 0.04 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 130, f1: 38, dur: 0.28, gain: 0.07 });
          break;
        case 'stagger':
          this._tone(this.sfxBus, t, { type: 'triangle', f0: 680, f1: 340, dur: 0.34, gain: 0.05 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 196, dur: 0.6, gain: 0.06, attack: 0.004 });
          this._noise(this.sfxBus, t, { filter: 'highpass', f0: 2200, dur: 0.16, gain: 0.05 });
          break;
        case 'emberReady':
          ['D5', 'F5', 'A5', 'D5'].forEach((n, i) => {
            this._pluck(t + i * 0.065, PENTA[n] * (i === 3 ? 2 : 1), 0.3, 0.055, { dest: this.sfxBus, cutoff: 3600, octave: true });
          });
          this._noise(this.sfxBus, t, { filter: 'highpass', f0: 5000, dur: 0.3, gain: 0.025, attack: 0.05 });
          break;
        case 'bossDeath':
          this._tone(this.sfxBus, t, { type: 'sine', f0: 130, f1: 28, dur: 0.9, gain: 0.26 });
          this._noise(this.sfxBus, t, { filter: 'lowpass', f0: 2600, f1: 120, dur: 0.9, gain: 0.22 });
          this._noise(this.sfxBus, t + 0.08, { filter: 'bandpass', f0: 3600, f1: 1200, q: 0.8, dur: 0.65, gain: 0.07 });
          break;
        case 'heal':
          this._pluck(t, PENTA.A4, 0.42, 0.055, { dest: this.sfxBus, cutoff: 2600, octave: true });
          this._pluck(t + 0.09, PENTA.D5, 0.48, 0.045, { dest: this.sfxBus, cutoff: 2800 });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 587.3, f1: 880, dur: 0.28, gain: 0.022, attack: 0.03 });
          this._noise(this.sfxBus, t, { filter: 'highpass', f0: 4200, dur: 0.32, gain: 0.02, attack: 0.08 });
          break;
        case 'victory':
          ['D5', 'A4', 'C5', 'D5', 'F5', 'A5', 'F5', 'D5'].forEach((n, i) => {
            this._pluck(t + i * 0.16, PENTA[n], i === 5 ? 1.1 : 0.5, 0.075, { dest: this.sfxBus, cutoff: 3600, octave: true });
          });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 146.8, dur: 1.6, gain: 0.08, attack: 0.01 });
          this._tone(this.sfxBus, t + 0.6, { type: 'sine', f0: 220, dur: 1.4, gain: 0.05, attack: 0.01 });
          break;
        case 'defeat':
          ['A4', 'G4', 'F4', 'D4', 'A3'].forEach((n, i) => {
            this._pluck(t + i * 0.22, PENTA[n], 0.7, 0.06, { dest: this.sfxBus, cutoff: 1600, octave: true });
          });
          this._tone(this.sfxBus, t, { type: 'sine', f0: 73.4, dur: 1.7, gain: 0.08, attack: 0.03 });
          break;
        default:
          break;
      }
    }
  };

  window.EmberAudio = Audio;
})();
