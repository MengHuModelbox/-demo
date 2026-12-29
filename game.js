/* =========================================================
   烬天门 · Ember Gate — gameplay
   A compact, hand-tuned boss fight:
   long i-frame slide, slide-jump momentum, double jump,
   ground / air katana combos, an Ember-meter finisher and
   a two-phase double-hammer gate guardian.
   ========================================================= */
(function () {
  'use strict';

  const W = 480, H = 270, FLOOR_Y = 232, WORLD_W = 720;
  const TAU = Math.PI * 2;
  const Art = window.EmberArt;
  const Audio = window.EmberAudio;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function moveToward(v, target, maxDelta) {
    if (v < target) return Math.min(v + maxDelta, target);
    if (v > target) return Math.max(v - maxDelta, target);
    return v;
  }
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  function easeInOutQuad(t) { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeInCubic(t) { t = clamp(t, 0, 1); return t * t * t; }
  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function hash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* ------------------------------------------------ tuning */
  const GRAVITY = 1080;
  const RUN_SPEED = 168;
  const AIR_SPEED = 160;
  const JUMP_VEL = -338;
  const DOUBLE_JUMP_VEL = -312;
  const MAX_FALL = 560;
  const SLIDE_SPEED = 405;
  const SLIDE_END_SPEED = 250;
  const SLIDE_DURATION = 0.50;
  const SLIDE_COOLDOWN = 0.72;
  const SLIDE_JUMP_SPEED = 334;
  const SLIDE_JUMP_MOMENTUM = 0.52;
  const SLIDE_IFRAME_START = 0.035;
  const SLIDE_IFRAME_END = 0.325;
  const COYOTE = 0.09;
  const JUMP_BUFFER = 0.13;
  const ATTACK_BUFFER = 0.32;
  const COMBO_WINDOW = 0.46;
  const COMBO_HUD_WINDOW = 2.2;
  const HURT_INVULN = 1.0;
  const INTRO_DURATION = 1.85;
  const METER_MAX = 100;
  const BOSS_MAX_HP = 1600;
  const POISE_BASE = 180;
  const POISE_STEP = 48;
  const POISE_CAP = 380;
  const POISE_PHASE2 = 240;
  const HEAL_AMOUNT = 28;

  const GROUND_ATTACKS = [
    { name: '横斩', windup: 0.065, active: 0.085, recover: 0.165, dmg: 22, reach: 66, top: -40, bottom: 3, lunge: 78, stagger: 16, meter: 5, hitstop: 0.045, shake: 2.4 },
    { name: '回斩', windup: 0.065, active: 0.085, recover: 0.175, dmg: 24, reach: 68, top: -42, bottom: 3, lunge: 88, stagger: 18, meter: 5, hitstop: 0.048, shake: 2.6 },
    { name: '烬·断岳', windup: 0.125, active: 0.105, recover: 0.255, dmg: 42, reach: 82, top: -56, bottom: 4, lunge: 120, stagger: 31, meter: 8, hitstop: 0.078, shake: 4.8 }
  ];
  const AIR_ATTACK = { name: '空斩', windup: 0.055, active: 0.14, recover: 0.155, dmg: 26, reach: 70, top: -56, bottom: 8, stagger: 18, meter: 6, hitstop: 0.058, shake: 2.8 };
  const SPECIAL_ATTACK = { windup: 0.17, active: 0.23, recover: 0.26, dmg: 165, stagger: 240, reach: 78, top: -76, bottom: 2, hitstop: 0.115, shake: 11 };

  /* ------------------------------------------------ DOM */
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const ui = {
    shell: $('game-shell'), title: $('title-screen'), intro: $('intro-card'), pause: $('pause-screen'), result: $('result-screen'),
    hud: $('hud'), playerHpFill: $('player-hp-fill'), playerHpGhost: $('player-hp-ghost'), playerHpText: $('player-hp-text'),
    emberFill: $('ember-fill'), emberRow: $('ember-row'),
    gourdPips: [$('gourd-1'), $('gourd-2')],
    bossHud: $('hud-boss'), bossPhaseTag: $('boss-phase-tag'), bossHpFill: $('boss-hp-fill'), bossHpGhost: $('boss-hp-ghost'), bossPoiseFill: $('boss-stagger-fill'),
    timer: $('timer'), combo: $('combo'), comboNum: $('combo-num'), comboLine: $('combo-line'),
    toast: $('toast'),
    startBtn: $('btn-start'), muteBtn: $('mute-btn'), pauseBtn: $('pause-btn'), resumeBtn: $('btn-resume'),
    restartPauseBtn: $('btn-restart-pause'), titlePauseBtn: $('btn-title-pause'), retryBtn: $('btn-retry'), titleResultBtn: $('btn-title-result'),
    resultCard: $('result-screen').querySelector('.result-card'), resultKicker: $('result-kicker'), resultTitle: $('result-title'), resultDesc: $('result-desc'),
    gradeWrap: $('result-grade-wrap'), grade: $('result-grade'), statTime: $('stat-time'), statCombo: $('stat-combo'), statDamage: $('stat-damage'),
    resultRecord: $('result-record'), titleRecord: $('title-record')
  };
  const hpBar = ui.playerHpFill.parentElement;

  /* ------------------------------------------------ input */
  const ACTIONS = {
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    jump: ['KeyK', 'Space'],
    attack: ['KeyJ', 'Mouse0'],
    slide: ['KeyL', 'ShiftLeft', 'ShiftRight'],
    special: ['KeyE'],
    heal: ['KeyR']
  };
  const KEY_CODES = new Set();
  Object.keys(ACTIONS).forEach(k => ACTIONS[k].forEach(c => { if (c !== 'Mouse0') KEY_CODES.add(c); }));
  ['Enter', 'NumpadEnter', 'KeyP', 'KeyM', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Space'].forEach(c => KEY_CODES.add(c));
  const held = new Set();
  let pressed = new Set();

  function isHeld(a) { return ACTIONS[a].some(c => held.has(c)); }
  function took(a) {
    let hit = false;
    for (const c of ACTIONS[a]) {
      if (pressed.has(c)) { pressed.delete(c); hit = true; }
    }
    return hit;
  }
  function readInput() {
    const left = isHeld('left'), right = isHeld('right');
    return {
      left, right, moveAxis: (right ? 1 : 0) - (left ? 1 : 0),
      jumpHeld: isHeld('jump'), jumpPressed: took('jump'), attackPressed: took('attack'),
      slidePressed: took('slide'), specialPressed: took('special'), healPressed: took('heal')
    };
  }

  /* ------------------------------------------------ state */
  const game = {
    mode: 'title', paused: false, time: 0, fightTime: 0, introT: 0, introRoared: false,
    cameraX: 14, shake: 0, hitstop: 0, slowmoT: 0, flash: 0, flashColor: '255,240,210',
    phaseBlend: 0, ambientT: 0, toastT: 0, endTimer: 0, uiWarnCd: 0, dodgeTextCd: 0, hitstopRaw: 0,
    debugInvincible: false,
    combo: 0, comboTimer: 0, lastCombo: 0, attackSeq: 0,
    particles: [], rings: [], arcs: [], numbers: [], shockwaves: [], hazards: [], waves: [], afterimages: [], cracks: [], deathBursts: [],
    stats: { damageTaken: 0, damageDealt: 0, maxCombo: 0, hits: 0 },
    hitLog: [],
    player: null, boss: null
  };
  let muted = false;
  let best = null;
  let introTimeout = null;
  let resultKind = 'victory';
  let resultLockUntil = 0;

  function makePose() {
    return { bob: 0, crouch: 0.04, lean: 0, armR: 6, armL: -6, stride: 0, spinR: 0, spinL: 0, jump: 0, headTilt: 0 };
  }
  function makeHero() {
    return {
      x: 260, y: FLOOR_Y, vx: 0, vy: 0, facing: 1, onGround: true, state: 'idle', runT: 0, stepT: 0,
      slide: false, slideT: 0, slideDir: 1, slideCooldown: 0, slideDustT: 0, slideGhostT: 0,
      slideJumpMomentum: 0, slideJumpDir: 1, slideJumpDust: false,
      jumpsLeft: 1, airAttacksLeft: 2, airJumpsUsed: 0, justDoubleJumped: 0,
      jumpBuffer: 0, attackBuffer: 0, specialBuffer: 0,
      attack: null, comboStep: 0, comboReset: 0,
      hp: 100, maxHp: 100, meter: 0, invuln: 0, hurtT: 0, flash: 0, dead: false, deathT: 0, coyote: 0,
      heals: 2, maxHeals: 2
    };
  }
  function makeBoss() {
    return {
      x: 470, y: FLOOR_Y, facing: -1, hp: BOSS_MAX_HP, maxHp: BOSS_MAX_HP, phase: 1, state: 'idle', timer: 0.7,
      attack: null, attackId: null, pose: makePose(), flash: 0, walkT: 0,
      poise: 0, poiseMax: POISE_BASE, dead: false, deathT: 0, invulnerable: false, staggerDur: 1.45,
      transitionT: 0, transitionRoared: false, hazardTimer: 999, lastAttack: null, lastAttack2: null, staggerT: 0
    };
  }
  game.player = makeHero();
  game.boss = makeBoss();

  /* ------------------------------------------------ small helpers */
  function formatTimer(sec) {
    sec = Math.max(0, sec);
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const d = Math.floor((sec * 10) % 10);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + d;
  }
  function formatShort(sec) {
    const m = Math.floor(sec / 60);
    const s = (sec % 60).toFixed(1).padStart(4, '0');
    return String(m).padStart(2, '0') + ':' + s;
  }
  function loadBest() {
    try {
      const raw = localStorage.getItem('embergate.best.v1');
      if (raw) {
        const b = JSON.parse(raw);
        if (b && typeof b.time === 'number') return b;
      }
    } catch (err) { /* file:// or privacy mode */ }
    return null;
  }
  function saveBest() {
    try { localStorage.setItem('embergate.best.v1', JSON.stringify(best)); } catch (err) { /* ignore */ }
  }
  function loadMuted() {
    try { return localStorage.getItem('embergate.muted') === '1'; } catch (err) { return false; }
  }
  function storeMuted() {
    try { localStorage.setItem('embergate.muted', muted ? '1' : '0'); } catch (err) { /* ignore */ }
  }
  function updateTitleRecord() {
    if (best) {
      ui.titleRecord.textContent = '最佳用时 ' + formatShort(best.time) + ' · 评定 ' + best.grade;
    } else {
      ui.titleRecord.textContent = '尚无试炼记录';
    }
  }

  /* =========================================================
     EFFECT SPAWNERS
     ========================================================= */
  const FX_LIMIT = 660;
  function addParticle(o) {
    if (game.particles.length >= FX_LIMIT) return;
    const life = o.life == null ? 0.5 : o.life;
    game.particles.push({
      x: o.x, y: o.y, vx: o.vx || 0, vy: o.vy || 0, life, maxLife: life,
      size: o.size || 2, color: o.color || '#ffcf8a', gravity: o.gravity || 0,
      drag: o.drag == null ? 0.7 : o.drag, kind: o.kind || 'pixel', blend: !!o.blend,
      alpha: o.alpha == null ? 1 : o.alpha
    });
  }
  function burst(x, y, n, opt) {
    const o = opt || {};
    const cols = o.colors || ['#ffe3a8', '#ffad5a', '#ff6c3a'];
    for (let i = 0; i < n; i++) {
      const ang = (o.angle || 0) + (Math.random() - 0.5) * (o.spread == null ? TAU : o.spread);
      const sp = lerp(o.spMin == null ? 45 : o.spMin, o.spMax == null ? 190 : o.spMax, Math.random());
      const life = lerp(o.lifeMin == null ? 0.22 : o.lifeMin, o.lifeMax == null ? 0.58 : o.lifeMax, Math.random());
      addParticle({
        x: x + (Math.random() - 0.5) * (o.jitter || 2), y: y + (Math.random() - 0.5) * (o.jitter || 2),
        vx: Math.cos(ang) * sp + (o.vx || 0), vy: Math.sin(ang) * sp + (o.vy || 0),
        life, size: lerp(o.sizeMin == null ? 1 : o.sizeMin, o.sizeMax == null ? 2.2 : o.sizeMax, Math.random()),
        color: cols[i % cols.length], gravity: o.gravity == null ? 420 : o.gravity,
        drag: o.drag == null ? 1.7 : o.drag, kind: o.kind || 'spark', blend: o.blend == null ? true : o.blend, alpha: o.alpha
      });
    }
  }
  function spawnDust(x, y, count, dir) {
    for (let i = 0; i < count; i++) {
      const d = dir || (Math.random() < 0.5 ? -1 : 1);
      addParticle({
        x: x + (Math.random() - 0.5) * 8, y: y - Math.random() * 2,
        vx: d * (18 + Math.random() * 46) + (Math.random() - 0.5) * 12,
        vy: -8 - Math.random() * 28,
        life: 0.28 + Math.random() * 0.34, size: 2 + Math.random() * 2.4,
        color: pick(['#819b9b', '#a7b9ae', '#52737e', '#c5c6b1']),
        gravity: 26, drag: 2.2, kind: 'dust', blend: false, alpha: 0.55
      });
    }
  }
  function addRing(x, y, r0, r1, life, color, squash, width) {
    if (game.rings.length > 26) game.rings.shift();
    game.rings.push({ x, y, r0, r1, life, maxLife: life, color: color || '#ffd68a', squash: squash == null ? 0.36 : squash, width: width || 2 });
  }
  function spawnFloat(x, y, text, color, size, kind) {
    if (game.numbers.length > 24) game.numbers.shift();
    game.numbers.push({
      x, y, text: String(text), color: color || '#fff1c5', size: size || 10,
      life: kind === 'skill' ? 0.85 : 0.68, maxLife: kind === 'skill' ? 0.85 : 0.68,
      vy: kind === 'skill' ? -16 : -27, vx: (Math.random() - 0.5) * 14, kind: kind || 'dmg'
    });
  }
  function addArc(o) {
    if (game.arcs.length > 16) game.arcs.shift();
    game.arcs.push(Object.assign({ life: 0.26, maxLife: 0.26, alpha: 1, echo: false, ccw: false, width: 9 }, o));
  }
  function addCrack(x) {
    if (game.cracks.length > 10) game.cracks.shift();
    game.cracks.push({ x, life: 2.6, maxLife: 2.6, seed: Math.random() * 1000 });
  }
  function pushHeroAfterimage(alpha, life, slideLike) {
    const p = game.player;
    if (game.afterimages.length > 22) game.afterimages.shift();
    let atk = null;
    if (p.attack) atk = { kind: p.attack.kind, step: p.attack.step, t: p.attack.t, windup: p.attack.windup, active: p.attack.active, recover: p.attack.recover };
    game.afterimages.push({
      kind: 'hero', x: p.x, y: p.y, facing: p.facing, state: slideLike ? 'slide' : p.state, vy: p.vy,
      onGround: p.onGround, airJumpsUsed: p.airJumpsUsed, attack: atk, alpha: alpha || 0.4, life: life || 0.22, maxLife: life || 0.22
    });
  }
  function pushBossAfterimage(alpha, life) {
    const b = game.boss;
    if (game.afterimages.length > 22) game.afterimages.shift();
    game.afterimages.push({
      kind: 'boss', x: b.x, y: b.y, facing: b.facing, phase: b.phase, pose: Object.assign({}, b.pose),
      alpha: alpha || 0.3, life: life || 0.2, maxLife: life || 0.2
    });
  }
  function pushBossAfterimageFor(b, alpha, life) {
    if (game.afterimages.length > 22) game.afterimages.shift();
    game.afterimages.push({
      kind: 'boss', x: b.x, y: b.y, facing: b.facing, phase: b.phase, pose: Object.assign({}, b.pose),
      alpha: alpha || 0.3, life: life || 0.2, maxLife: life || 0.2
    });
  }
  function addShockwave(x, dir, speed, dmg, life) {
    const l = life || 0.72;
    game.shockwaves.push({ x, dir, speed, dmg, life: l, maxLife: l, hit: false, rage: game.boss.phase === 2, trailT: 0 });
  }
  function clearDanger() {
    game.shockwaves.length = 0;
    game.hazards.length = 0;
  }
  function spawnExplosion(x, y, scale, colors) {
    const k = scale || 1;
    burst(x, y, Math.round(22 * k), {
      colors: colors || ['#fff3cb', '#ffd078', '#ff8a45', '#e34a2b'], spMin: 50, spMax: 260 * k,
      lifeMin: 0.28, lifeMax: 0.75, sizeMin: 1, sizeMax: 2.8, kind: 'spark', gravity: 380, drag: 1.4, jitter: 6
    });
    burst(x, y, Math.round(14 * k), {
      colors: ['#ffb24d', '#ff6d39', '#ffe4a0'], spMin: 20, spMax: 150 * k,
      lifeMin: 0.45, lifeMax: 1.0, sizeMin: 1, sizeMax: 2, kind: 'ember', gravity: -40, drag: 1.1, blend: true, jitter: 10
    });
    addRing(x, y, 8, 48 * k, 0.34, '#ffd68a', 0.5, 2.4);
  }

  /* =========================================================
     UI / MODES
     ========================================================= */
  function setMode(mode) {
    game.mode = mode;
    ui.shell.dataset.mode = mode;
    ui.title.classList.toggle('show', mode === 'title');
    ui.pause.classList.toggle('show', mode === 'paused');
    ui.result.classList.toggle('show', mode === 'victory' || mode === 'defeat');
    if (mode !== 'victory' && mode !== 'defeat') ui.result.classList.remove('show');
    ui.intro.setAttribute('aria-hidden', mode === 'intro' ? 'false' : 'true');
    ui.pause.setAttribute('aria-hidden', String(mode !== 'paused'));
    ui.result.setAttribute('aria-hidden', String(mode !== 'victory' && mode !== 'defeat'));
    ui.title.setAttribute('aria-hidden', String(mode !== 'title'));
    ui.hud.setAttribute('aria-hidden', String(mode === 'title' || mode === 'victory' || mode === 'defeat'));
    if (mode === 'paused') held.clear();
  }
  function showToast(text, tone, duration) {
    ui.toast.textContent = text;
    ui.toast.dataset.tone = tone || 'fire';
    ui.toast.classList.add('show');
    game.toastT = duration == null ? 1.9 : duration;
  }
  function hideToast() {
    game.toastT = 0;
    ui.toast.classList.remove('show');
  }
  function setMuted(value, persist) {
    muted = !!value;
    Audio.setMuted(muted);
    ui.shell.classList.toggle('is-muted', muted);
    ui.muteBtn.setAttribute('aria-pressed', String(muted));
    if (persist !== false) storeMuted();
  }
  function toggleMute() {
    setMuted(!muted);
    if (!muted) {
      const ctx0 = Audio.init();
      Audio.unlock();
      if (game.mode === 'title' && !Audio.mode) Audio.startMusic('title');
      else if ((game.mode === 'fight' || game.mode === 'intro') && (!Audio.mode || Audio.mode === 'title')) Audio.startMusic('battle', game.boss.phase === 2 ? 2 : 1);
      Audio.play('ui');
    }
  }

  function updateHUD(immediate) {
    const p = game.player, b = game.boss;
    const php = clamp(p.hp / p.maxHp * 100, 0, 100);
    const bhp = clamp(b.hp / b.maxHp * 100, 0, 100);
    const fillEls = [ui.playerHpFill, ui.playerHpGhost, ui.bossHpFill, ui.bossHpGhost];
    if (immediate) fillEls.forEach(el => el.classList.add('immediate'));
    ui.playerHpFill.style.width = php + '%';
    ui.playerHpGhost.style.width = php + '%';
    ui.playerHpText.textContent = Math.ceil(p.hp) + ' / ' + p.maxHp;
    hpBar.classList.toggle('is-low', p.hp <= 30 && p.hp > 0);
    ui.emberFill.style.width = clamp(p.meter, 0, METER_MAX) + '%';
    ui.emberRow.classList.toggle('ready', p.meter >= METER_MAX);
    for (let i = 0; i < ui.gourdPips.length; i++) {
      ui.gourdPips[i].classList.toggle('empty', i >= p.heals);
    }
    ui.bossHpFill.style.width = bhp + '%';
    ui.bossHpGhost.style.width = bhp + '%';
    ui.bossHud.classList.toggle('enraged', b.phase === 2);
    ui.bossPhaseTag.textContent = b.phase === 2 ? '二阶段 · 狂怒' : '一阶段';
    ui.shell.dataset.bossPhase = String(b.phase);
    ui.bossPoiseFill.style.width = clamp(b.poise / b.poiseMax * 100, 0, 100) + '%';
    ui.timer.textContent = formatTimer(game.fightTime);
    if (immediate) {
      void ui.playerHpFill.offsetWidth;
      fillEls.forEach(el => el.classList.remove('immediate'));
    }
    const showCombo = game.combo >= 2 && game.comboTimer > 0 && game.mode === 'fight';
    ui.combo.classList.toggle('show', showCombo);
    if (showCombo) {
      if (game.lastCombo !== game.combo) {
        ui.comboNum.textContent = String(game.combo);
        ui.combo.classList.remove('pop');
        void ui.comboNum.offsetWidth;
        ui.combo.classList.add('pop');
        game.lastCombo = game.combo;
      }
      ui.comboLine.style.transform = 'scaleX(' + clamp(game.comboTimer / COMBO_HUD_WINDOW, 0, 1).toFixed(3) + ')';
    } else {
      game.lastCombo = 0;
      ui.combo.classList.remove('pop');
    }
  }

  /* =========================================================
     RESET / MODE TRANSITIONS
     ========================================================= */
  function clearEffects() {
    game.particles.length = 0;
    game.rings.length = 0;
    game.arcs.length = 0;
    game.numbers.length = 0;
    game.shockwaves.length = 0;
    game.hazards.length = 0;
    game.waves.length = 0;
    game.afterimages.length = 0;
    game.cracks.length = 0;
    game.deathBursts.length = 0;
  }

  function resetTitleScene() {
    clearEffects();
    game.paused = false;
    game.hitstop = 0;
    game.slowmoT = 0;
    game.shake = 0;
    game.flash = 0;
    game.phaseBlend = 0;
    game.cameraX = 14;
    game.hitstop = 0;
    game.combo = 0; game.comboTimer = 0; game.lastCombo = 0;
    game.player = makeHero();
    game.boss = makeBoss();
    const p = game.player, b = game.boss;
    p.x = 268; p.facing = 1; p.state = 'idle';
    b.x = 404; b.facing = -1; b.timer = 999; b.hazardTimer = 999;
    game.fightTime = 0;
    hideToast();
    updateTitleRecord();
  }

  function resetFight() {
    clearEffects();
    game.paused = false;
    game.hitstop = 0;
    game.slowmoT = 0;
    game.shake = 0;
    game.flash = 0;
    game.phaseBlend = 0;
    game.fightTime = 0;
    game.combo = 0; game.comboTimer = 0; game.lastCombo = 0;
    game.endTimer = 0;
    game.introT = INTRO_DURATION;
    game.introRoared = false;
    game.ambientT = 0;
    game.stats = { damageTaken: 0, damageDealt: 0, maxCombo: 0, hits: 0 };
    game.hitLog.length = 0;
    game.player = makeHero();
    game.boss = makeBoss();
    const p = game.player, b = game.boss;
    p.x = 258; p.facing = 1;
    b.x = 468; b.facing = -1; b.timer = 0.74; b.hazardTimer = 999;
    game.cameraX = fightCameraTarget();
    held.clear();
    pressed.clear();
    hideToast();
    ui.resultCard.classList.remove('is-defeat');
    updateHUD(true);
  }

  function startFight() {
    resultLockUntil = performance.now() + 350;
    if (introTimeout) clearTimeout(introTimeout);
    resetFight();
    setMode('intro');
    ui.intro.classList.remove('show');
    void ui.intro.offsetWidth;
    ui.intro.classList.add('show');
    introTimeout = setTimeout(() => { ui.intro.classList.remove('show'); }, 2250);
    Audio.unlock();
    Audio.startMusic('battle', 1);
    Audio.play('uiStart');
    updateHUD(true);
  }

  function togglePause(force) {
    if (typeof force === 'boolean' && force === false && game.mode === 'paused') {
      game.paused = false;
      setMode('fight');
      Audio.play('ui');
      lastTs = performance.now();
      return;
    }
    if (game.mode === 'fight') {
      if (game.player.dead || game.boss.dead) return;
      game.paused = true;
      setMode('paused');
      Audio.play('ui');
      held.clear();
    } else if (game.mode === 'paused') {
      game.paused = false;
      setMode('fight');
      Audio.play('ui');
      lastTs = performance.now();
    }
  }

  function returnToTitle() {
    if (introTimeout) clearTimeout(introTimeout);
    ui.intro.classList.remove('show');
    resetTitleScene();
    setMode('title');
    Audio.unlock();
    if (Audio.ctx) Audio.startMusic('title');
    Audio.play('ui');
    updateHUD(true);
    held.clear(); pressed.clear();
  }

  function showResult(kind) {
    resultKind = kind;
    const win = kind === 'victory';
    resultLockUntil = performance.now() + 420;
    setMode(win ? 'victory' : 'defeat');
    ui.combo.classList.remove('show');
    Audio.stopMusic();
    if (win) Audio.play('victory');

    ui.resultCard.classList.toggle('is-defeat', !win);
    ui.resultKicker.textContent = win ? '试炼终了 · 胜' : '试炼终了 · 败';
    ui.statTime.textContent = formatShort(game.fightTime);
    ui.statCombo.textContent = String(game.stats.maxCombo);
    ui.statDamage.textContent = String(Math.round(game.stats.damageTaken));

    if (win) {
      let grade = '丙';
      if (game.stats.damageTaken <= 30 && game.fightTime <= 210) grade = '甲';
      else if (game.stats.damageTaken <= 60) grade = '乙';
      ui.grade.textContent = grade;
      ui.gradeWrap.className = 'grade' + (grade === '甲' ? '' : ' is-soft');
      ui.resultTitle.textContent = '天门已开';
      ui.resultDesc.textContent = grade === '甲' ? '刀光破云，双锤坠海。' : grade === '乙' ? '天门洞开，余烬未冷。' : '险胜半招，亦是无畏。';
      let recordText = '';
      if (!best || game.fightTime < best.time) {
        best = { time: game.fightTime, grade, damage: Math.round(game.stats.damageTaken) };
        saveBest();
        recordText = '新纪录 · 最快踏破南天门';
      } else {
        recordText = '最佳用时 ' + formatShort(best.time) + ' · 评定 ' + best.grade;
      }
      ui.resultRecord.textContent = recordText;
      updateTitleRecord();
    } else {
      ui.resultTitle.textContent = '道消云海';
      ui.resultDesc.textContent = '长刀未折，起身再叩天门。';
      ui.resultRecord.textContent = best ? '最佳用时 ' + formatShort(best.time) + ' · 评定 ' + best.grade : '滑铲带无敌帧 · 看准锤势再穿身';
      ui.grade.textContent = '丙';
      ui.gradeWrap.className = 'grade is-soft';
    }
    updateHUD(false);
  }

  function fightCameraTarget() {
    const p = game.player, b = game.boss;
    // Frame both combatants whenever the arena width allows it.
    let target = (p.x + b.x) * 0.5 - W * 0.5 + p.facing * 7;
    target = clamp(target, 0, WORLD_W - W);
    // The player always stays comfortably on screen, even if the boss is far away.
    target = clamp(target, p.x - (W - 86), p.x - 86);
    return clamp(target, 0, WORLD_W - W);
  }

  /* =========================================================
     TITLE / INTRO / FRAME FLOW
     ========================================================= */
  function idleBossPose(b, walking, time) {
    const pose = makePose();
    if (walking) {
      const s = Math.sin(b.walkT * 5.2);
      pose.bob = Math.abs(s) * 1.5;
      pose.stride = s * 0.9;
      pose.armR = 6 + s * 5 + Math.sin(time * 2) * 0.8;
      pose.armL = -6 - s * 5 - Math.sin(time * 2) * 0.8;
      pose.crouch = 0.12 + Math.abs(s) * 0.08;
      pose.lean = 1.8;
    } else {
      const br = Math.sin(time * 2.0);
      pose.bob = br * 1.1;
      pose.armR = 6 + br * 1.5;
      pose.armL = -6 - br * 1.5;
      pose.crouch = 0.04;
    }
    return pose;
  }

  function updateTitle(dt) {
    const p = game.player, b = game.boss;
    p.x = 268; p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.onGround = true; p.facing = 1; p.state = 'idle';
    p.attack = null; p.slide = false; p.hurtT = 0; p.invuln = 0; p.dead = false; p.deathT = 0; p.flash = 0; p.runT = 0; p.airJumpsUsed = 0;
    b.x = 404; b.y = FLOOR_Y; b.facing = -1; b.phase = 1; b.dead = false; b.state = 'idle'; b.attack = null; b.walkT = 0; b.deathT = 0; b.invulnerable = false;
    b.pose = idleBossPose(b, false, game.time);
  }

  function updateIntro(dt) {
    game.introT -= dt;
    const p = game.player, b = game.boss;
    p.x = 258; p.y = FLOOR_Y; p.vx = 0; p.vy = 0; p.onGround = true; p.facing = 1; p.state = 'idle';
    p.attack = null; p.slide = false; p.hurtT = 0; p.invuln = 0; p.dead = false; p.deathT = 0; p.flash = 0; p.runT = 0; p.airJumpsUsed = 0;
    b.x = 468; b.y = FLOOR_Y; b.facing = -1; b.phase = 1; b.dead = false; b.state = 'idle'; b.attack = null; b.walkT = 0; b.deathT = 0; b.invulnerable = false;
    const k = 1 - clamp(game.introT / INTRO_DURATION, 0, 1);
    let raise = 0;
    if (k > 0.22 && k <= 0.4) raise = easeOutCubic((k - 0.22) / 0.18);
    else if (k > 0.4 && k <= 0.74) raise = 1;
    else if (k > 0.74) raise = 1 - easeInOutQuad((k - 0.74) / 0.26);
    const pose = makePose();
    pose.armR = lerp(6, 150, raise);
    pose.armL = lerp(-6, -150, raise);
    pose.crouch = lerp(0.04, 0.16, Math.sin(clamp(k, 0, 1) * Math.PI));
    pose.lean = lerp(0, -2.4, raise);
    pose.headTilt = lerp(0, -0.05, raise);
    pose.bob = Math.sin(game.time * 2.6) * 0.7 * (1 - raise) + Math.sin(game.time * 32) * 0.35 * raise;
    b.pose = pose;
    if (!game.introRoared && k >= 0.25) {
      game.introRoared = true;
      Audio.play('roar');
      game.shake = Math.max(game.shake, 6);
      game.flash = Math.max(game.flash, 0.1);
      game.flashColor = '255,224,180';
      addRing(b.x, FLOOR_Y - 4, 16, 112, 0.5, '#ffd68a', 0.34, 2.4);
      addRing(b.x, FLOOR_Y - 4, 8, 70, 0.4, '#8ae6d7', 0.34, 1.6);
      burst(b.x, FLOOR_Y - 44, 26, {
        colors: ['#ffe6ad', '#ffb067', '#ff814b', '#82e2d3'], spMin: 30, spMax: 210, lifeMin: 0.35, lifeMax: 0.9,
        sizeMin: 1, sizeMax: 2.3, gravity: 60, drag: 1.4, kind: 'spark', jitter: 26
      });
      spawnDust(b.x - 30, FLOOR_Y - 1, 8, -1);
      spawnDust(b.x + 30, FLOOR_Y - 1, 8, 1);
    }
    if (game.introT <= 0) {
      game.introT = 0;
      setMode('fight');
      b.state = 'idle'; b.timer = 0.78; b.pose = makePose(); b.attack = null;
      game.fightTime = 0;
      showToast('滑铲带无敌帧 · 滑铲中按 K 可滑铲跳', 'jade', 3.0);
      Audio.play('ui');
    }
  }

  function updateEnd(dt) {
    const b = game.boss, p = game.player;
    if (game.mode === 'victory') {
      if (b.dead) updateBossDead(dt);
      p.state = 'idle'; p.vx = 0; p.attack = null; p.slide = false; p.hurtT = 0; p.runT = 0; p.flash = 0;
      if (!p.onGround) { p.vy += GRAVITY * dt; p.y += p.vy * dt; if (p.y >= FLOOR_Y) { p.y = FLOOR_Y; p.vy = 0; p.onGround = true; } }
    } else {
      updateDeadHero(dt);
      if (b.state === 'idle') {
        b.walkT = 0;
        b.pose = idleBossPose(b, false, game.time);
      }
    }
  }

  let lastTs = performance.now();
  function tick(raw) {
    raw = Math.min(raw, 0.05);
    if (raw <= 0) return;
    if (game.mode === 'paused') {
      held.clear();
      pressed.clear();
      return;
    }
    // timers that use real seconds
    game.shake = Math.max(0, game.shake - (game.shake * 5.2 + 10) * raw);
    if (game.flash > 0) game.flash = Math.max(0, game.flash - raw * 2.7);
    if (game.dodgeTextCd > 0) game.dodgeTextCd = Math.max(0, game.dodgeTextCd - raw);
    if (game.uiWarnCd > 0) game.uiWarnCd = Math.max(0, game.uiWarnCd - raw);
    if (game.toastT > 0) {
      game.toastT -= raw;
      if (game.toastT <= 0) ui.toast.classList.remove('show');
    }
    if (game.hitstop > 0) {
      game.hitstop = Math.max(0, game.hitstop - raw);
      updateHUD(false);
      return;
    }
    if (game.slowmoT > 0) game.slowmoT = Math.max(0, game.slowmoT - raw);
    const dt = raw * (game.slowmoT > 0 ? 0.36 : 1);
    game.time += dt;

    if (game.mode === 'title') updateTitle(dt);
    else if (game.mode === 'intro') updateIntro(dt);
    else if (game.mode === 'fight') updateFight(dt);
    else if (game.mode === 'victory' || game.mode === 'defeat') updateEnd(dt);

    updateEffects(dt);
    updateCamera(dt);
    const phaseTarget = (game.boss.phase === 2 && game.mode !== 'title') ? 1 : 0;
    game.phaseBlend += (phaseTarget - game.phaseBlend) * (1 - Math.exp(-3.5 * dt));
    updateHUD(false);
    pressed.clear();
  }

  /* =========================================================
     COMBAT — player
     ========================================================= */
  function overlapBossWith(rect) {
    const b = game.boss;
    if (b.dead) return false;
    return overlap(rect, bossHurtRect());
  }
  function bossHurtRect() {
    const b = game.boss;
    return { x: b.x - 27, y: b.y - 91, w: 54, h: 91 };
  }
  function playerHurtRect() {
    const p = game.player;
    if (p.slide) return { x: p.x - 10, y: p.y - 19, w: 20, h: 19 };
    return { x: p.x - 9, y: p.y - 37, w: 18, h: 37 };
  }
  function isSlideIframe(p) {
    return p.slide && p.slideT >= SLIDE_IFRAME_START && p.slideT <= SLIDE_IFRAME_END;
  }
  function isPlayerInvulnerable(p) {
    return p.invuln > 0 || isSlideIframe(p) || (p.attack && p.attack.kind === 'special');
  }

  function gainMeter(n) {
    const p = game.player;
    if (p.meter >= METER_MAX) return;
    const before = p.meter;
    p.meter = Math.min(METER_MAX, p.meter + n);
    if (before < METER_MAX && p.meter >= METER_MAX) {
      Audio.play('emberReady');
      showToast('刃势已满 · 烬月斩 就绪  [ E ]', 'fire', 2.2);
      addRing(p.x, p.y - 22, 8, 34, 0.36, '#ffc777', 0.9, 2);
      burst(p.x, p.y - 24, 12, { colors: ['#ffe6ae', '#ffac5d', '#ff6d3b'], spMin: 20, spMax: 100, lifeMin: 0.3, lifeMax: 0.7, kind: 'ember', gravity: -70, drag: 1.2 });
    }
  }

  function syncPlayerState(dt) {
    const p = game.player;
    if (p.dead) p.state = 'dead';
    else if (p.hurtT > 0) p.state = 'hurt';
    else if (p.slide) p.state = 'slide';
    else if (p.attack) p.state = 'attack';
    else if (p.onGround) p.state = Math.abs(p.vx) > 24 ? 'run' : 'idle';
    else p.state = p.vy < 0 ? 'jump' : 'fall';
    if (p.state === 'run') p.runT += dt;
    else if (p.onGround && Math.abs(p.vx) <= 24) p.runT = 0;
  }

  function updateDeadHero(dt) {
    const p = game.player;
    p.deathT += dt;
    if (!p.onGround) {
      p.vy += GRAVITY * dt;
      p.y += p.vy * dt;
      p.x = clamp(p.x + p.vx * dt, 22, 698);
      if (p.y >= FLOOR_Y) { p.y = FLOOR_Y; p.vy = 0; p.onGround = true; }
    } else {
      p.vx = moveToward(p.vx, 0, 900 * dt);
      p.x = clamp(p.x + p.vx * dt, 22, 698);
      p.y = FLOOR_Y;
    }
  }

  function startGroundAttack(step) {
    const p = game.player;
    const d = GROUND_ATTACKS[step];
    p.attack = {
      kind: 'ground', step, name: d.name, t: 0, windup: d.windup, active: d.active, recover: d.recover,
      dmg: d.dmg, reach: d.reach, top: d.top, bottom: d.bottom, lunge: d.lunge,
      stagger: d.stagger, meter: d.meter, hitstop: d.hitstop, shake: d.shake,
      hit: false, swung: false, id: ++game.attackSeq
    };
    p.comboStep = step;
    p.comboReset = 0;
    p.attackBuffer = 0;
    p.jumpBuffer = 0;
    p.airJumpsUsed = 0;
    p.vx = p.facing * d.lunge;
  }

  function startAirAttack() {
    const p = game.player;
    const d = AIR_ATTACK;
    p.attack = {
      kind: 'air', step: 0, name: d.name, t: 0, windup: d.windup, active: d.active, recover: d.recover,
      dmg: d.dmg, reach: d.reach, top: d.top, bottom: d.bottom, stagger: d.stagger, meter: d.meter,
      hitstop: d.hitstop, shake: d.shake, hit: false, swung: false, id: ++game.attackSeq
    };
    p.airAttacksLeft = Math.max(0, p.airAttacksLeft - 1);
    p.attackBuffer = 0;
    p.jumpBuffer = 0;
    if (p.vy > 30) p.vy = 30;
    p.vx += p.facing * 24;
    p.vx = clamp(p.vx, -270, 270);
    p.comboStep = 0;
    p.comboReset = 0;
  }

  function startSpecial() {
    const p = game.player, b = game.boss;
    if (p.meter < METER_MAX || !p.onGround || p.dead) return false;
    if (p.attack && p.attack.kind === 'special') return false;
    p.attackBuffer = 0; p.jumpBuffer = 0; p.specialBuffer = 0;
    p.slide = false; p.vx = 0; p.vy = 0; p.y = FLOOR_Y; p.onGround = true;
    if (!b.dead && Math.abs(b.x - p.x) < 330) p.facing = b.x >= p.x ? 1 : -1;
    const dist = b.dead ? 150 : Math.abs(b.x - p.x);
    const dashDist = clamp(dist + 32, 110, 286);
    const d = SPECIAL_ATTACK;
    p.attack = {
      kind: 'special', step: 0, name: '烬月斩', t: 0, windup: d.windup, active: d.active, recover: d.recover,
      dmg: d.dmg, stagger: d.stagger, reach: d.reach, top: d.top, bottom: d.bottom, dashDist,
      dashSpeed: dashDist / d.active, hit: false, swung: false, id: ++game.attackSeq
    };
    p.meter = 0;
    p.comboStep = 0; p.comboReset = 0; p.airJumpsUsed = 0;
    p.invuln = Math.max(p.invuln, d.windup + d.active + d.recover + 0.14);
    game.hitstop = Math.max(game.hitstop, 0.07);
    game.flash = Math.max(game.flash, 0.16);
    game.flashColor = '255,128,66';
    game.shake = Math.max(game.shake, 3.4);
    Audio.play('special');
    spawnFloat(p.x + p.facing * 8, p.y - 53, '烬月斩', '#ffe3a2', 12, 'skill');
    addRing(p.x, p.y - 2, 8, 38, 0.3, '#ffc777', 0.38, 2.2);
    burst(p.x, p.y - 22, 18, {
      colors: ['#ffe8b0', '#ffab58', '#ff6d3a', '#fff4d8'], spMin: 25, spMax: 150,
      lifeMin: 0.25, lifeMax: 0.7, kind: 'ember', gravity: -80, drag: 1.2, jitter: 16
    });
    return true;
  }

  function groundJump() {
    const p = game.player;
    p.vy = JUMP_VEL;
    p.onGround = false;
    p.coyote = 0;
    p.jumpsLeft = 1;
    p.airAttacksLeft = 2;
    p.airJumpsUsed = 0;
    p.jumpBuffer = 0;
    p.justDoubleJumped = 0;
    p.slideJumpMomentum = 0;
    p.attack = null;
    p.comboStep = 0; p.comboReset = 0;
    p.y -= 0.5;
    spawnDust(p.x, FLOOR_Y - 1, 4, 0);
    Audio.play('jump');
  }

  function doubleJump() {
    const p = game.player;
    p.vy = DOUBLE_JUMP_VEL;
    p.jumpsLeft = 0;
    p.airAttacksLeft = 2;
    p.airJumpsUsed = 1;
    p.justDoubleJumped = 0.25;
    p.jumpBuffer = 0;
    p.attack = null;
    p.comboStep = 0; p.comboReset = 0;
    p.airJumpsUsed = 1;
    Audio.play('doubleJump');
    addRing(p.x, p.y - 3, 6, 26, 0.28, '#ffd38c', 0.42, 2);
    addRing(p.x, p.y - 3, 3, 16, 0.22, '#8ce4d6', 0.42, 1.4);
    burst(p.x, p.y - 3, 10, {
      colors: ['#ffe6af', '#ffb15d', '#ffd990'], angle: Math.PI * 0.5, spread: Math.PI * 1.05,
      spMin: 35, spMax: 125, lifeMin: 0.2, lifeMax: 0.45, kind: 'spark', gravity: 260, drag: 2.2, sizeMin: 1, sizeMax: 2
    });
    spawnDust(p.x, p.y + 3, 3, 0);
  }

  function slideJump() {
    const p = game.player;
    p.slide = false;
    p.slideJumpMomentum = SLIDE_JUMP_MOMENTUM;
    p.slideJumpDir = p.slideDir;
    p.onGround = false;
    p.vy = -326;
    p.y -= 1;
    p.vx = p.slideDir * SLIDE_JUMP_SPEED;
    p.facing = p.slideDir;
    p.jumpsLeft = 1;
    p.airAttacksLeft = 2;
    p.airJumpsUsed = 0;
    p.justDoubleJumped = 0;
    p.jumpBuffer = 0;
    p.airJumpsUsed = 0;
    p.coyote = 0;
    p.slideCooldown = Math.max(p.slideCooldown, 0.20);
    Audio.play('slideJump');
    addRing(p.x, p.y - 2, 7, 30, 0.26, '#ffd08a', 0.36, 2);
    burst(p.x, FLOOR_Y - 2, 14, {
      colors: ['#ffe6b0', '#ffad5a', '#ff6e3c', '#ffd188'], angle: Math.PI, spread: Math.PI * 1.1,
      spMin: 50, spMax: 190, lifeMin: 0.22, lifeMax: 0.5, kind: 'spark', gravity: 240, drag: 1.8, sizeMin: 1, sizeMax: 2.2
    });
    spawnDust(p.x - p.slideDir * 6, FLOOR_Y - 1, 6, -p.slideDir);
  }

  function landPlayer() {
    const p = game.player;
    const wasAttack = p.attack;
    const impact = p.vy;
    p.y = FLOOR_Y; p.vy = 0; p.onGround = true; p.coyote = COYOTE; p.landT = 0.1;
    p.jumpsLeft = 1; p.airJumpsUsed = 0; p.justDoubleJumped = 0; p.airAttacksLeft = 2;
    if (p.slideJumpMomentum > 0) { p.slideJumpMomentum = 0; p.vx = clamp(p.vx, -RUN_SPEED * 1.15, RUN_SPEED * 1.15); }
    if (p.attack && (p.attack.kind === 'air' || p.attack.kind === 'ground')) {
      p.attack = null;
      p.comboReset = 0.26;
      p.comboStep = 0;
    }
    if (impact > 130) {
      spawnDust(p.x, FLOOR_Y - 1, 5, 0);
      Audio.play('land');
    }
  }

  function tryStartSlide(moveAxis) {
    const p = game.player;
    if (!p.onGround || p.slide || p.slideCooldown > 0 || p.hurtT > 0 || p.dead) return false;
    if (p.attack && p.attack.kind === 'special') return false;
    const dir = moveAxis !== 0 ? moveAxis : p.facing;
    p.slide = true; p.slideT = 0; p.slideDir = dir; p.facing = dir;
    p.attack = null; p.attackBuffer = 0; p.comboStep = 0; p.comboReset = 0;
    p.vx = dir * SLIDE_SPEED; p.vy = 0; p.y = FLOOR_Y; p.onGround = true;
    p.slideCooldown = SLIDE_COOLDOWN; p.slideDustT = 0; p.slideGhostT = 0; p.airJumpsUsed = 0;
    p.landT = 0;
    Audio.play('slide');
    spawnDust(p.x - dir * 8, FLOOR_Y - 1, 7, -dir);
    addRing(p.x, FLOOR_Y - 1, 5, 22, 0.2, '#d8c194', 0.28, 1.4);
    return true;
  }

  function playerMeleeRect(a) {
    const p = game.player;
    if (a.kind === 'special') {
      const reach = a.reach || 78;
      return { x: p.x - 26, y: p.y - 72, w: reach + 26, h: 72 };
    }
    const reach = a.reach;
    const x = p.facing > 0 ? p.x - 5 : p.x - reach + 5;
    return { x, y: p.y + a.top, w: reach, h: (a.bottom - a.top) };
  }

  function checkPlayerMelee(a) {
    if (a.hit) return;
    const p = game.player, b = game.boss;
    if (b.dead) return;
    const rect = playerMeleeRect(a);
    if (!overlapBossWith(rect)) return;
    a.hit = true;
    const hitX = clamp(b.x, rect.x + 4, rect.x + rect.w - 4);
    const hitY = a.kind === 'special' ? b.y - 44 : (a.kind === 'air' ? clamp(p.y - 28, b.y - 84, b.y - 22) : clamp(b.y - 46, b.y - 86, b.y - 20));
    let applied;
    if (a.kind === 'special') {
      applied = damageBoss(a.dmg, a.stagger, hitX, hitY, 'special');
      if (applied) {
        burst(hitX, hitY, 36, { colors: ['#fff5d8', '#ffd080', '#ff8d48', '#ff5e30'], spMin: 80, spMax: 360, lifeMin: 0.28, lifeMax: 0.8, sizeMin: 1, sizeMax: 3, gravity: 380, drag: 1.2, jitter: 10 });
        burst(hitX, hitY, 18, { colors: ['#ffc875', '#ff7c42', '#ffe9b5'], spMin: 30, spMax: 170, lifeMin: 0.5, lifeMax: 1.1, sizeMin: 1, sizeMax: 2.2, kind: 'ember', gravity: -70, drag: 1.0, blend: true, jitter: 12 });
        addRing(hitX, hitY, 10, 92, 0.46, '#ffe1a0', 0.42, 3);
        addRing(hitX, hitY, 5, 54, 0.34, '#ff8246', 0.42, 2);
        for (let i = 0; i < 4; i++) {
          game.arcs.push({ x: hitX, y: hitY, facing: i % 2 ? 1 : -1, start: -2.2, end: 1.0, ccw: i % 2 === 1, radius: 48 + i * 10, width: 5, palette: 'gold', life: 0.38, maxLife: 0.38, alpha: 0.7, echo: true });
        }
      }
    } else {
      const heavy = (a.kind === 'ground' && a.step === 2) || a.kind === 'air';
      applied = damageBoss(a.dmg, a.stagger, hitX, hitY, a.kind === 'air' ? 'air' : (a.step === 2 ? 'heavy' : 'light'));
      if (applied) {
        gainMeter(a.meter);
        const cols = ['#fff2c8', '#ffbf6f', '#ff8045'];
        burst(hitX, hitY, heavy ? 18 : 10, { colors: cols, spMin: 60, spMax: heavy ? 280 : 210, lifeMin: 0.18, lifeMax: 0.48, sizeMin: 1, sizeMax: 2.4, gravity: 620, drag: 2.0 });
        burst(hitX, hitY, heavy ? 7 : 3, { colors: ['#ffbb64', '#ff703d', '#ffe0a0'], spMin: 20, spMax: 110, lifeMin: 0.35, lifeMax: 0.8, sizeMin: 1, sizeMax: 2, kind: 'ember', gravity: -50, drag: 1.0, blend: true });
        addRing(hitX, hitY, 4, heavy ? 30 : 18, 0.22, '#ffd591', 0.55, heavy ? 2 : 1.4);
      }
    }
  }

  function startWaveProjectile() {
    const p = game.player;
    game.waves.push({ x: p.x + p.facing * 30, y: p.y - 21, dir: p.facing, speed: 245, life: 0.86, maxLife: 0.86, hit: false, dmg: 18, stagger: 20 });
    burst(p.x + p.facing * 26, p.y - 22, 10, {
      colors: ['#ffe4aa', '#ffab5a', '#ff6c3b'], angle: p.facing > 0 ? 0 : Math.PI, spread: 1.4,
      spMin: 40, spMax: 160, lifeMin: 0.2, lifeMax: 0.5, kind: 'spark', gravity: 100, drag: 1.8
    });
  }

  function onPlayerSwing(a) {
    const p = game.player;
    if (a.kind === 'special') {
      Audio.play('specialSlash');
      return;
    }
    if (a.kind === 'air') Audio.play('airSlash');
    else Audio.play('slash', { step: a.step });
    if (a.kind === 'ground' && a.step === 2) startWaveProjectile();
    if (a.kind === 'air') {
      addRing(p.x + p.facing * 26, p.y - 26, 8, 34, 0.2, '#ffcf8c', 0.8, 1.6);
    }
  }

  function finishGroundAttack() {
    const p = game.player;
    const prev = p.comboStep;
    p.attack = null;
    p.comboReset = COMBO_WINDOW;
    p.comboStep = prev;
    if (p.attackBuffer > 0 && prev < 2) {
      startGroundAttack(prev + 1);
    }
  }

  function updatePlayerAttack(dt, inp) {
    const p = game.player;
    const a = p.attack;
    a.t += dt;
    if (!a.swung && a.t >= a.windup) {
      a.swung = true;
      onPlayerSwing(a);
    }
    if (a.kind === 'ground') {
      if (a.t < a.windup + a.active * 0.8) p.vx = p.facing * a.lunge;
      else p.vx = moveToward(p.vx, 0, 1750 * dt);
      if (a.t >= a.windup && a.t < a.windup + a.active) checkPlayerMelee(a);
      if (a.t >= a.windup + a.active + a.recover) finishGroundAttack();
    } else if (a.kind === 'air') {
      if (a.t >= a.windup && a.t < a.windup + a.active + 0.045) checkPlayerMelee(a);
      if (a.t >= a.windup + a.active + a.recover) {
        p.attack = null;
        p.comboReset = 0.18;
      }
    }
  }

  function updateSpecialAttack(dt) {
    const p = game.player;
    const a = p.attack;
    a.t += dt;
    if (!a.swung && a.t >= a.windup) {
      a.swung = true;
      Audio.play('specialSlash');
      game.shake = Math.max(game.shake, 4.5);
      game.hitstop = Math.max(game.hitstop, 0.02);
      addRing(p.x, p.y - 22, 8, 70, 0.3, '#ffd08a', 0.42, 2.2);
      burst(p.x + p.facing * 16, p.y - 22, 20, {
        colors: ['#fff2cc', '#ffd080', '#ff8e4a', '#ff6438'], angle: p.facing > 0 ? 0 : Math.PI, spread: 1.2,
        spMin: 90, spMax: 360, lifeMin: 0.2, lifeMax: 0.55, kind: 'spark', gravity: 120, drag: 1.8
      });
    }
    p.vx = 0; p.vy = 0; p.y = FLOOR_Y; p.onGround = true;
    if (a.t >= a.windup && a.t < a.windup + a.active) {
      p.x = clamp(p.x + p.facing * a.dashSpeed * dt, 22, 698);
      p.slideGhostT -= dt;
      if (p.slideGhostT <= 0) {
        p.slideGhostT = 0.032;
        pushHeroAfterimage(0.42, 0.26, false);
      }
      if (Math.random() < 0.7) {
        addParticle({
          x: p.x - p.facing * (10 + Math.random() * 20), y: p.y - 8 - Math.random() * 36,
          vx: -p.facing * (30 + Math.random() * 80), vy: -10 + Math.random() * 28,
          life: 0.35 + Math.random() * 0.4, size: 1 + Math.random() * 1.8, color: pick(['#ffb25b', '#ff7a3e', '#ffe3a3']),
          gravity: -30, drag: 1.2, kind: 'ember', blend: true
        });
      }
      if (!a.hit) checkPlayerMelee(a);
    } else if (a.t >= a.windup + a.active + a.recover) {
      p.attack = null;
      p.invuln = Math.max(p.invuln, 0.2);
      p.attackBuffer = 0;
      p.comboStep = 0; p.comboReset = 0.2;
    }
  }

  function useHeal() {
    const p = game.player;
    if (p.dead || p.heals <= 0 || p.hp >= p.maxHp) return false;
    if (p.attack && p.attack.kind === 'special') return false;
    p.heals -= 1;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + HEAL_AMOUNT);
    p.invuln = Math.max(p.invuln, 0.45);
    spawnFloat(p.x, p.y - 44, '+' + Math.round(p.hp - before), '#a8f0c8', 11, 'heal');
    addRing(p.x, p.y - 2, 6, 32, 0.34, '#9eeac2', 0.4, 1.8);
    addRing(p.x, p.y - 22, 4, 22, 0.28, '#e6d79a', 0.9, 1.2);
    burst(p.x, p.y - 24, 14, {
      colors: ['#b8f6d4', '#8ae6c0', '#f4e6ae', '#ffffff'], spMin: 18, spMax: 90,
      lifeMin: 0.35, lifeMax: 0.8, sizeMin: 1, sizeMax: 2, kind: 'ember', gravity: -75, drag: 1.1, blend: true, jitter: 12
    });
    Audio.play('heal');
    return true;
  }

  function updatePlayer(dt, inp) {
    const p = game.player;
    // timers
    p.invuln = Math.max(0, p.invuln - dt);
    p.flash = Math.max(0, p.flash - dt);
    p.comboReset = Math.max(0, p.comboReset - dt);
    p.slideCooldown = Math.max(0, p.slideCooldown - dt);
    p.justDoubleJumped = Math.max(0, p.justDoubleJumped - dt);
    p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    p.attackBuffer = Math.max(0, p.attackBuffer - dt);
    p.specialBuffer = Math.max(0, p.specialBuffer - dt);
    p.landT = Math.max(0, p.landT - dt);
    if (p.comboReset <= 0 && p.comboStep !== 0 && !p.attack) p.comboStep = 0;

    if (inp.jumpPressed) p.jumpBuffer = JUMP_BUFFER;
    if (inp.attackPressed) p.attackBuffer = ATTACK_BUFFER;
    if (inp.specialPressed) {
      p.specialBuffer = 0.16;
      if (p.meter < METER_MAX && game.uiWarnCd <= 0) {
        game.uiWarnCd = 1.2;
        showToast('刃势未满 · 命中巨灵神可积攒刃势', 'jade', 1.2);
      }
    }

    if (p.dead) {
      updateDeadHero(dt);
      syncPlayerState(dt);
      return;
    }

    // ---- Gourd dew (two healing draughts per attempt; usable during knockback)
    if (inp.healPressed) {
      if (!useHeal() && p.hp < p.maxHp && p.heals <= 0 && game.uiWarnCd <= 0) {
        game.uiWarnCd = 1.0;
        showToast('葫露已尽', 'jade', 1.0);
      }
    }

    if (p.hurtT > 0) {
      p.hurtT -= dt;
      p.vy = Math.min(MAX_FALL, p.vy + GRAVITY * dt);
      p.x = clamp(p.x + p.vx * dt, 22, 698);
      p.y += p.vy * dt;
      if (p.y >= FLOOR_Y) {
        p.y = FLOOR_Y; p.vy = 0; p.onGround = true;
        p.vx = moveToward(p.vx, 0, 1600 * dt);
      } else {
        p.onGround = false;
      }
      if (p.hurtT <= 0) { p.hurtT = 0; p.runT = 0; }
      syncPlayerState(dt);
      return;
    }

    // ---- Ember finisher
    if (p.specialBuffer > 0 && p.meter >= METER_MAX && p.onGround && !p.slide) {
      if (startSpecial()) {
        updateSpecialAttack(dt);
        syncPlayerState(dt);
        return;
      }
    }
    if (p.attack && p.attack.kind === 'special') {
      updateSpecialAttack(dt);
      syncPlayerState(dt);
      return;
    }

    // ---- Slide
    if (inp.slidePressed && !p.slide) tryStartSlide(inp.moveAxis);
    if (p.slide) {
      p.slideT += dt;
      // slide -> jump
      if (p.jumpBuffer > 0) {
        slideJump();
      } else {
        p.vx = p.slideDir * lerp(SLIDE_SPEED, SLIDE_END_SPEED, clamp(p.slideT / SLIDE_DURATION, 0, 1));
        p.x = clamp(p.x + p.vx * dt, 22, 698);
        p.y = FLOOR_Y; p.vy = 0; p.onGround = true; p.coyote = COYOTE;
        p.slideDustT -= dt; p.slideGhostT -= dt;
        if (p.slideDustT <= 0) {
          p.slideDustT = 0.045;
          spawnDust(p.x - p.slideDir * 10, FLOOR_Y - 1, 1, -p.slideDir);
          if (Math.random() < 0.6) {
            addParticle({
              x: p.x - p.slideDir * (12 + Math.random() * 8), y: FLOOR_Y - 3 - Math.random() * 6,
              vx: -p.slideDir * (20 + Math.random() * 50), vy: -15 - Math.random() * 30,
              life: 0.3 + Math.random() * 0.35, size: 1 + Math.random() * 1.5, color: pick(['#ffb15b', '#ff7c3f', '#ffe0a0']),
              gravity: -20, drag: 1.4, kind: 'ember', blend: true
            });
          }
        }
        if (p.slideGhostT <= 0) {
          p.slideGhostT = 0.07;
          pushHeroAfterimage(0.28, 0.17, true);
        }
        if (p.slideT >= SLIDE_DURATION) {
          p.slide = false;
          p.vx = p.slideDir * RUN_SPEED * 0.62;
          p.slideJumpMomentum = 0;
        }
        syncPlayerState(dt);
        return;
      }
    }

    // ---- Facing
    if (!p.attack && inp.moveAxis !== 0) p.facing = inp.moveAxis;

    // ---- Jumping / double jump
    if (p.onGround) p.coyote = COYOTE;
    else p.coyote = Math.max(0, p.coyote - dt);

    if (p.jumpBuffer > 0) {
      const canCancelAtk = !p.attack ||
        (p.attack.kind === 'ground' && p.attack.t > p.attack.windup + p.attack.active * 0.5) ||
        (p.attack.kind === 'air' && p.attack.t > p.attack.windup * 0.55);
      if (p.onGround && canCancelAtk) {
        groundJump();
      } else if (!p.onGround && p.jumpsLeft > 0 && canCancelAtk) {
        doubleJump();
      }
    }

    // ---- Start attacks
    if (p.attackBuffer > 0 && !p.attack) {
      if (p.onGround) {
        let step = 0;
        if (p.comboReset > 0 && p.comboStep < 2) step = p.comboStep + 1;
        startGroundAttack(step);
      } else if (p.airAttacksLeft > 0) {
        startAirAttack();
      }
    }

    // ---- Attack timers & hits
    if (p.attack) updatePlayerAttack(dt, inp);

    // ---- Physics: gravity
    if (!p.onGround) {
      let gscale = 1;
      if (p.attack && p.attack.kind === 'air' && p.attack.t < p.attack.windup + p.attack.active + 0.04) {
        gscale = 0.36;
        if (p.vy > 120) p.vy = 120;
      }
      p.vy = Math.min(MAX_FALL, p.vy + GRAVITY * gscale * dt);
      if (!inp.jumpHeld && p.vy < -125) p.vy += GRAVITY * 1.75 * dt;
      if (!inp.left && !inp.right && !p.attack) {
        // gentle air drag only when there is no momentum to preserve
        if (p.slideJumpMomentum <= 0) p.vx = moveToward(p.vx, 0, 680 * dt);
      }
    }

    // ---- Physics: horizontal
    if (p.onGround) {
      if (!p.attack) {
        p.vx = moveToward(p.vx, inp.moveAxis * RUN_SPEED, 2500 * dt);
        if (Math.abs(p.vx) > RUN_SPEED + 1) p.vx = moveToward(p.vx, inp.moveAxis * RUN_SPEED, 2400 * dt);
      }
    } else {
      if (p.attack && p.attack.kind === 'air') {
        p.vx = moveToward(p.vx, inp.moveAxis * AIR_SPEED * 0.72, 760 * dt);
      } else if (p.slideJumpMomentum > 0) {
        if (inp.moveAxis === p.slideJumpDir) {
          p.vx = inp.moveAxis * Math.max(RUN_SPEED, Math.abs(p.vx) - 78 * dt);
        } else if (inp.moveAxis === 0) {
          p.vx = moveToward(p.vx, 0, 140 * dt);
        } else {
          p.vx = moveToward(p.vx, inp.moveAxis * RUN_SPEED, 980 * dt);
        }
        p.slideJumpMomentum = Math.max(0, p.slideJumpMomentum - dt);
      } else {
        if (inp.moveAxis !== 0) p.vx = moveToward(p.vx, inp.moveAxis * AIR_SPEED, 1450 * dt);
        else p.vx = moveToward(p.vx, 0, 760 * dt);
      }
      p.vx = clamp(p.vx, -330, 330);
    }

    // ---- Integrate
    p.x = clamp(p.x + p.vx * dt, 22, 698);
    if (!p.onGround) {
      p.y += p.vy * dt;
      if (p.y >= FLOOR_Y) landPlayer();
    } else {
      p.y = FLOOR_Y; p.vy = 0;
    }
    if (p.onGround) { p.jumpsLeft = 1; }
    if (p.slide) { p.slide = false; p.vx = 0; }

    // running footsteps / dust
    if (p.onGround && !p.attack) {
      const speed = Math.abs(p.vx);
      if (speed > 95) {
        p.stepT -= dt;
        if (p.stepT <= 0) {
          p.stepT = clamp(0.25 - speed / 900, 0.11, 0.2);
          spawnDust(p.x - p.facing * 7, FLOOR_Y - 1, 1, -p.facing);
        }
      } else {
        p.stepT = 0.06;
      }
    }

    syncPlayerState(dt);
  }

  function hurtPlayer(amount, sourceX, kind) {
    const p = game.player;
    if (game.mode !== 'fight' || p.dead) return false;
    if (game.boss.dead) return false;
    if (game.debugInvincible) return false;
    if (p.hurtT > 0) return false;
    if (game.player.invuln > 0) return false;
    if (isSlideIframe(p)) {
      if (game.dodgeTextCd <= 0) {
        game.dodgeTextCd = 0.32;
        spawnFloat(p.x, p.y - 29, '闪避', '#a7eee4', 9, 'dodge');
        addRing(p.x, p.y - 10, 5, 24, 0.2, '#9fe9df', 0.8, 1.4);
      }
      return false;
    }
    if (p.attack && p.attack.kind === 'special') return false;

    p.hp = Math.max(0, p.hp - amount);
    p.flash = 0.2;
    p.invuln = HURT_INVULN;
    p.hurtT = 0.36;
    p.slide = false; p.attack = null; p.attackBuffer = 0; p.jumpBuffer = 0; p.specialBuffer = 0;
    p.slideJumpMomentum = 0; p.slideCooldown = Math.max(p.slideCooldown, 0.3);
    p.comboStep = 0; p.comboReset = 0; p.airAttacksLeft = 0;
    const dir = p.x < sourceX ? -1 : 1;
    p.vx = dir * 182; p.vy = -182; p.onGround = false; p.y -= 0.5;
    p.coyote = 0; p.jumpsLeft = 0; p.dead = false;
    game.stats.damageTaken += amount;
    game.hitLog.push({ amount, kind: kind || 'unknown', at: game.fightTime });
    if (game.hitLog.length > 24) game.hitLog.shift();
    game.combo = 0; game.hitCombo = 0; game.comboTimer = 0; game.lastCombo = 0;
    game.shake = Math.max(game.shake, 6.2);
    game.hitstop = Math.max(game.hitstop, 0.07);
    game.flash = Math.max(game.flash, 0.18);
    game.flashColor = '255,90,58';
    spawnFloat(p.x, p.y - 42, amount, '#ff7d66', 12, 'player');
    burst(p.x, p.y - 22, 14, { colors: ['#ffdf9d', '#ff8f56', '#ff5b40'], spMin: 60, spMax: 230, lifeMin: 0.2, lifeMax: 0.5, sizeMin: 1, sizeMax: 2.3, gravity: 500, drag: 1.8 });
    burst(p.x, p.y - 22, 6, { colors: ['#ffb75f', '#ff6e44'], spMin: 20, spMax: 100, lifeMin: 0.35, lifeMax: 0.75, sizeMin: 1, sizeMax: 1.8, kind: 'ember', gravity: -50, drag: 1.0, blend: true });
    addRing(p.x, p.y - 20, 5, 28, 0.24, '#ff8a63', 0.7, 2);
    Audio.play('hurt');

    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true; p.deathT = 0; p.hurtT = 0; p.state = 'dead';
      p.vx = dir * 120; p.vy = -190; p.onGround = false;
      p.invuln = 99;
      game.slowmoT = Math.max(game.slowmoT, 0.95);
      game.hitstop = Math.max(game.hitstop, 0.09);
      game.shake = Math.max(game.shake, 10);
      game.flash = Math.max(game.flash, 0.35);
      game.flashColor = '255,92,58';
      clearDanger();
      game.waves.length = 0;
      Audio.stopMusic();
      Audio.play('defeat');
      burst(p.x, p.y - 22, 32, { colors: ['#fff1ca', '#ffbf71', '#ff7b49', '#d8412f'], spMin: 40, spMax: 260, lifeMin: 0.4, lifeMax: 1.0, sizeMin: 1, sizeMax: 2.6, gravity: 240, drag: 1.2 });
      addRing(p.x, p.y - 18, 8, 66, 0.48, '#ff9970', 0.42, 2.4);
    }
    return true;
  }

  /* =========================================================
     COMBAT — boss
     ========================================================= */
  function bossSweepImpact(a, dmg, isDouble) {
    const b = game.boss, p = game.player;
    const rect = b.facing > 0
      ? { x: b.x - 4, y: FLOOR_Y - 46, w: 90, h: 46 }
      : { x: b.x - 86, y: FLOOR_Y - 46, w: 90, h: 46 };
    if (overlap(rect, playerHurtRect())) {
      hurtPlayer(dmg == null ? 20 : dmg, b.x + b.facing * 26, 'sweep');
    }
    addArc({
      x: b.x + b.facing * 14, y: FLOOR_Y - 14, facing: b.facing, start: -0.74, end: 0.52, ccw: false,
      radius: 64, width: 10, palette: b.phase === 2 ? 'rage' : 'gold', life: 0.26, maxLife: 0.26, alpha: 0.95, echo: true
    });
    burst(b.x + b.facing * 46, FLOOR_Y - 22, 10, {
      colors: ['#fff0c2', '#f0c173', '#8fe0d1'], angle: b.facing > 0 ? 0 : Math.PI, spread: 1.0,
      spMin: 50, spMax: 190, lifeMin: 0.16, lifeMax: 0.4, kind: 'spark', gravity: 140, drag: 1.8
    });
    for (let i = 0; i < 3; i++) spawnDust(b.x + b.facing * (30 + i * 14), FLOOR_Y - 1, 1, b.facing);
    game.shake = Math.max(game.shake, 3.4);
    game.hitstop = Math.max(game.hitstop, 0.025);
    Audio.play('slash', { step: 2 });
  }

  function bossSlamImpact(targetX, arm, a) {
    const b = game.boss, p = game.player;
    const x = clamp(targetX, 8, WORLD_W - 8);
    const dmg = b.phase === 2 ? 26 : 24;
    const rect = { x: x - 40, y: FLOOR_Y - 78, w: 80, h: 78 };
    if (overlap(rect, playerHurtRect())) hurtPlayer(dmg, x, 'slam');
    addShockwave(x + 20, 1, b.phase === 2 ? 200 : 180, b.phase === 2 ? 14 : 13, 0.52);
    addShockwave(x - 20, -1, b.phase === 2 ? 200 : 180, b.phase === 2 ? 14 : 13, 0.52);
    addRing(x, FLOOR_Y - 2, 10, 50, 0.3, '#ffd68a', 0.34, 2.2);
    addRing(x, FLOOR_Y - 2, 4, 26, 0.22, '#8be5d8', 0.34, 1.4);
    addCrack(x);
    burst(x, FLOOR_Y - 6, 26, { colors: ['#c0aa84', '#7f9d9f', '#e6cc98', '#f3dfb4'], angle: -Math.PI / 2, spread: 2.6, spMin: 60, spMax: 240, lifeMin: 0.32, lifeMax: 0.8, sizeMin: 2, sizeMax: 4.4, kind: 'pixel', gravity: 660, drag: 0.7, blend: false, jitter: 14 });
    burst(x, FLOOR_Y - 16, 16, { colors: ['#ffe7af', '#ffbf71', '#ff8d4e'], spMin: 80, spMax: 290, lifeMin: 0.2, lifeMax: 0.6, sizeMin: 1, sizeMax: 2.4, kind: 'spark', gravity: 480, drag: 1.4 });
    for (let i = 0; i < 6; i++) spawnDust(x + (Math.random() - 0.5) * 46, FLOOR_Y - 1, 1, i % 2 ? 1 : -1);
    game.shake = Math.max(game.shake, 9.5);
    game.hitstop = Math.max(game.hitstop, 0.06);
    Audio.play('slam');
  }

  function bossLeapLand() {
    const b = game.boss, p = game.player;
    const x = b.x;
    b.y = FLOOR_Y;
    const rect = { x: x - 64, y: FLOOR_Y - 72, w: 128, h: 72 };
    if (overlap(rect, playerHurtRect())) hurtPlayer(b.phase === 2 ? 28 : 26, x, 'leap');
    addShockwave(x + 24, 1, b.phase === 2 ? 202 : 182, 14, 0.52);
    addShockwave(x - 24, -1, b.phase === 2 ? 202 : 182, 14, 0.52);
    addRing(x, FLOOR_Y - 2, 18, 94, 0.42, '#ffd68a', 0.32, 2.8);
    addRing(x, FLOOR_Y - 2, 8, 58, 0.32, '#fff3d1', 0.32, 1.8);
    addRing(x, FLOOR_Y - 2, 4, 36, 0.26, '#8ce4d6', 0.32, 1.4);
    addCrack(x); addCrack(x - 38); addCrack(x + 38);
    burst(x, FLOOR_Y - 6, 34, { colors: ['#b9a784', '#7c9a9d', '#ead3a0', '#f7e8c4'], angle: -Math.PI / 2, spread: 2.8, spMin: 70, spMax: 280, lifeMin: 0.36, lifeMax: 0.9, sizeMin: 2, sizeMax: 4.5, kind: 'pixel', gravity: 650, drag: 0.7, blend: false, jitter: 26 });
    burst(x, FLOOR_Y - 26, 26, { colors: ['#ffe7af', '#ffbf71', '#ff8d4e', '#f0d18c'], spMin: 100, spMax: 360, lifeMin: 0.22, lifeMax: 0.68, sizeMin: 1, sizeMax: 2.6, kind: 'spark', gravity: 480, drag: 1.4, jitter: 18 });
    for (let i = 0; i < 10; i++) spawnDust(x + (Math.random() - 0.5) * 96, FLOOR_Y - 1, 1, i % 2 ? 1 : -1);
    game.shake = Math.max(game.shake, 12);
    game.hitstop = Math.max(game.hitstop, 0.07);
    game.flash = Math.max(game.flash, 0.09);
    game.flashColor = b.phase === 2 ? '255,136,86' : '255,226,180';
    Audio.play('slam');
  }

  function startBossAttack(id, dx, dist) {
    const b = game.boss, p = game.player;
    const p2 = b.phase === 2;
    const s = p2 ? 0.86 : 1;
    b.state = 'attack';
    b.walkT = 0;
    b.y = FLOOR_Y;
    b.lastAttack2 = b.lastAttack;
    b.lastAttack = id;
    if (Math.abs(dx) > 4) b.facing = dx >= 0 ? 1 : -1;
    let a;
    switch (id) {
      case 'slam':
        a = { id: 'slam', t: 0, windup: 0.70 * s, active: 0.11, recover: 0.86 * s, fired: false, arm: 'R', targetX: clamp(p.x, b.x - 56, b.x + 56) };
        break;
      case 'sweep':
        a = { id: 'sweep', t: 0, windup: 0.46 * s, active: 0.10, recover: 0.64 * s, fired: false };
        break;
      case 'double':
        a = {
          id: 'double', t: 0, stage: 0, stageT: 0, w1: 0.43 * s, a1: 0.10, r1: 0.22 * s, w2: 0.51 * s, a2: 0.10, r2: 0.80 * s,
          fired1: false, fired2: false, targetX: clamp(p.x, b.x - 56, b.x + 56), sweepHit: false
        };
        break;
      case 'leap':
        a = { id: 'leap', t: 0, windup: 0.52 * s, travel: 0.62, recover: 0.85 * s, startX: b.x, landX: clamp(p.x, 48, 672), targetX: clamp(p.x, 48, 672), launched: false, landed: false, fired: false };
        break;
      case 'rush':
        a = { id: 'rush', t: 0, windup: 0.54 * s, travel: 0.56, recover: 0.80 * s, dir: b.facing, speed: p2 ? 352 : 325, started: false, hitPlayer: false, skid: false };
        break;
      default:
        a = { id: 'slam', t: 0, windup: 0.70, active: 0.11, recover: 0.86, fired: false, arm: 'R', targetX: clamp(p.x, b.x - 56, b.x + 56) };
    }
    b.attack = a; b.attackId = a.id;
    b.pose = makePose();
    Audio.play('bossWindup');
  }

  function endBossAttack() {
    const b = game.boss, p = game.player;
    b.state = 'idle';
    b.attack = null; b.attackId = null;
    b.y = FLOOR_Y;
    b.walkT = 0;
    b.pose = makePose();
    b.facing = p.x >= b.x ? 1 : -1;
    b.timer = b.phase === 2 ? 0.30 + Math.random() * 0.20 : 0.52 + Math.random() * 0.22;
  }

  function chooseBossAttack(dx, dist) {
    const b = game.boss;
    const p2 = b.phase === 2;
    let opts;
    if (dist < 96) {
      opts = p2
        ? [['double', 0.40], ['slam', 0.24], ['sweep', 0.22], ['leap', 0.08], ['rush', 0.06]]
        : [['sweep', 0.48], ['slam', 0.32], ['leap', 0.20]];
    } else if (dist < 192) {
      opts = p2
        ? [['slam', 0.26], ['leap', 0.26], ['rush', 0.30], ['double', 0.18]]
        : [['slam', 0.40], ['leap', 0.36], ['double', 0.24]];
    } else {
      opts = p2
        ? [['leap', 0.36], ['rush', 0.42], ['slam', 0.22]]
        : [['leap', 0.62], ['slam', 0.38]];
    }
    // Discourage repeating the exact same move three times in a row.
    const weighted = opts.map(([id, w]) => {
      let ww = w;
      if (id === b.lastAttack) ww *= 0.35;
      if (id === b.lastAttack && id === b.lastAttack2) ww *= 0.15;
      if (id === 'rush' && (b.x < 70 || b.x > WORLD_W - 70)) ww *= 0.35;
      return [id, ww];
    });
    const total = weighted.reduce((s, o) => s + o[1], 0);
    let r = Math.random() * total;
    let chosen = weighted[0][0];
    for (const [id, w] of weighted) {
      r -= w;
      if (r <= 0) { chosen = id; break; }
    }
    startBossAttack(chosen, dx, dist);
  }

  function updateBossAttack(dt) {
    const b = game.boss, p = game.player, a = b.attack;
    if (!a) { endBossAttack(); return; }
    const T = game.time;
    const pose = makePose();
    a.t += dt;
    b.y = FLOOR_Y;

    if (a.id === 'slam') {
      if (a.t < a.windup * 0.62) a.targetX = clamp(p.x, b.x - 56, b.x + 56);
      const dx = clamp(a.targetX - b.x, -56, 56);
      const land = -Math.asin(clamp(dx / 56, -1, 1)) * 180 / Math.PI * 0.62 - 2;
      if (a.t < a.windup) {
        const k = easeOutCubic(a.t / a.windup);
        pose.armR = lerp(6, 166, k); pose.armL = lerp(-6, -16, k);
        pose.lean = lerp(0, -2.6, k); pose.crouch = 0.1 + 0.12 * k;
        pose.bob = Math.sin(T * 18) * 0.3 * k;
      } else if (a.t < a.windup + a.active) {
        const k = easeInCubic((a.t - a.windup) / a.active);
        pose.armR = lerp(166, land, k); pose.armL = lerp(-16, -6, k);
        pose.lean = lerp(-2.6, 4.4, k); pose.crouch = lerp(0.22, 0.42, k);
      } else {
        const k = clamp((a.t - a.windup - a.active) / a.recover, 0, 1);
        const e = k < 0.26 ? 0 : easeInOutQuad((k - 0.26) / 0.74);
        pose.armR = lerp(land, 6, e); pose.armL = -6;
        pose.lean = lerp(4.4, 0, e); pose.crouch = lerp(0.42, 0.04, e);
      }
      b.pose = pose;
      if (!a.fired && a.t >= a.windup) {
        a.fired = true;
        b.pose = pose;
        bossSlamImpact(a.targetX, 'R', a);
      }
      if (a.t >= a.windup + a.active + a.recover) endBossAttack();
      return;
    }

    if (a.id === 'sweep') {
      if (a.t < a.windup) {
        const k = easeOutCubic(a.t / a.windup);
        pose.armR = lerp(6, 58, k); pose.armL = -12;
        pose.lean = lerp(0, -2, k); pose.crouch = 0.12 + 0.12 * k;
        pose.bob = Math.sin(T * 18) * 0.25 * k;
      } else if (a.t < a.windup + a.active) {
        const k = easeOutCubic((a.t - a.windup) / a.active);
        pose.armR = lerp(58, -84, k); pose.armL = lerp(-12, 8, k);
        pose.lean = lerp(-2, 3.5, k); pose.crouch = lerp(0.24, 0.34, k);
      } else {
        const k = clamp((a.t - a.windup - a.active) / a.recover, 0, 1);
        const e = easeInOutQuad(k);
        pose.armR = lerp(-84, 6, e); pose.armL = lerp(8, -6, e);
        pose.lean = lerp(3.5, 0, e); pose.crouch = lerp(0.34, 0.04, e);
      }
      b.pose = pose;
      if (!a.fired && a.t >= a.windup) {
        a.fired = true;
        bossSweepImpact(a, 18, false);
      }
      if (a.t >= a.windup + a.active + a.recover) endBossAttack();
      return;
    }

    if (a.id === 'double') {
      a.stageT += dt;
      if (a.stage === 0) {
        const w = a.w1, tt = a.stageT;
        if (tt < w) {
          const k = easeOutCubic(tt / w);
          pose.armR = lerp(6, 58, k); pose.armL = lerp(-6, -14, k);
          pose.lean = lerp(0, -2, k); pose.crouch = 0.12 + 0.12 * k;
          pose.bob = Math.sin(T * 18) * 0.25 * k;
        } else if (tt < w + a.a1) {
          const k = easeOutCubic((tt - w) / a.a1);
          pose.armR = lerp(58, -84, k); pose.armL = lerp(-14, 8, k);
          pose.lean = lerp(-2, 3.5, k); pose.crouch = lerp(0.24, 0.34, k);
        } else {
          const k = easeInOutQuad(clamp((tt - w - a.a1) / a.r1, 0, 1));
          pose.armR = lerp(-84, 10, k); pose.armL = lerp(8, -18, k);
          pose.lean = lerp(3.5, -1.5, k); pose.crouch = lerp(0.34, 0.16, k);
        }
        b.pose = pose;
        if (!a.fired1 && tt >= w) {
          a.fired1 = true;
          bossSweepImpact(a, 17, true);
        }
        if (tt >= w + a.a1 + a.r1) {
          a.stage = 1; a.stageT = 0;
          // one small reset step between the twin blows
        }
      } else {
        const w = a.w2, tt = a.stageT;
        if (tt < w * 0.62) a.targetX = clamp(p.x, b.x - 56, b.x + 56);
        const dx = clamp(a.targetX - b.x, -56, 56);
        const land = -Math.asin(clamp(dx / 56, -1, 1)) * 180 / Math.PI * 0.58 - 4;
        if (tt < w) {
          const k = easeOutCubic(tt / w);
          pose.armL = lerp(-18, -164, k); pose.armR = lerp(10, 24, k);
          pose.lean = lerp(-1.5, -2.6, k); pose.crouch = lerp(0.16, 0.30, k);
          pose.bob = Math.sin(T * 18) * 0.3 * k;
        } else if (tt < w + a.a2) {
          const k = easeInCubic((tt - w) / a.a2);
          pose.armL = lerp(-164, land, k); pose.armR = lerp(24, 10, k);
          pose.lean = lerp(-2.6, 4.6, k); pose.crouch = lerp(0.30, 0.44, k);
        } else {
          const k = clamp((tt - w - a.a2) / a.r2, 0, 1);
          const e = k < 0.24 ? 0 : easeInOutQuad((k - 0.24) / 0.76);
          pose.armL = lerp(land, -6, e); pose.armR = lerp(10, 6, e);
          pose.lean = lerp(4.6, 0, e); pose.crouch = lerp(0.44, 0.04, e);
        }
        b.pose = pose;
        if (!a.fired2 && tt >= w) {
          a.fired2 = true;
          b.pose = pose;
          bossSlamImpact(a.targetX, 'L', a);
        }
        if (tt >= w + a.a2 + a.r2) endBossAttack();
      }
      return;
    }

    if (a.id === 'leap') {
      const activeStart = a.windup, activeEnd = a.windup + a.travel;
      if (a.t < activeStart) {
        if (a.t < activeStart * 0.70) a.targetX = clamp(p.x, 48, 672);
        const k = easeOutCubic(clamp(a.t / activeStart, 0, 1));
        pose.crouch = lerp(0.06, 0.94, k); pose.lean = lerp(0, -3, k);
        pose.armR = lerp(6, 34, k); pose.armL = lerp(-6, -30, k);
        pose.bob = 0;
        b.y = FLOOR_Y; b.attackId = a.id;
        b.pose = pose;
      } else if (a.t < activeEnd) {
        if (!a.launched) {
          a.launched = true; a.startX = b.x; a.landX = a.targetX;
          if (Math.abs(a.landX - a.startX) > 10) b.facing = a.landX > a.startX ? 1 : -1;
          Audio.play('leap');
          spawnDust(a.startX, FLOOR_Y - 1, 10, -b.facing);
          addRing(a.startX, FLOOR_Y - 2, 8, 40, 0.28, '#ffd68a', 0.34, 2);
        }
        const k = clamp((a.t - activeStart) / a.travel, 0, 1);
        b.x = lerp(a.startX, a.landX, k);
        b.y = FLOOR_Y - Math.sin(k * Math.PI) * 94;
        pose.crouch = 0.06; pose.jump = 1;
        pose.armR = 164; pose.armL = -164; pose.lean = 3; pose.bob = 0;
        b.pose = pose;
        if (!a.ghostT || game.time - a.ghostT > 0.055) {
          a.ghostT = game.time;
          pushBossAfterimageFor(b, 0.28, 0.22);
        }
        // touchdown threshold handled next frame; allow immediate landing when k hits 1
        if (a.t >= activeEnd) {
          b.y = FLOOR_Y; b.x = a.landX;
        }
      } else {
        if (!a.landed) {
          a.landed = true; a.fired = true;
          b.x = a.landX; b.y = FLOOR_Y;
          bossLeapLand();
        }
        const k = clamp((a.t - activeEnd) / a.recover, 0, 1);
        const e = easeOutCubic(k);
        pose.crouch = lerp(0.82, 0.05, e); pose.lean = lerp(4.5, 0, e);
        pose.armR = lerp(-24, 6, e); pose.armL = lerp(26, -6, e);
        b.pose = pose;
        if (k >= 1) endBossAttack();
      }
      return;
    }

    if (a.id === 'rush') {
      if (a.t < a.windup) {
        const k = easeOutCubic(a.t / a.windup);
        pose.crouch = lerp(0.06, 0.30, k); pose.lean = lerp(0, 6, k);
        pose.armR = lerp(6, -78, k); pose.armL = lerp(-6, -78, k);
        pose.stride = Math.sin(a.t * 30) * 0.5 * k;
        b.pose = pose;
      } else if (a.t < a.windup + a.travel) {
        if (!a.started) {
          a.started = true; a.dir = b.facing;
          Audio.play('rush');
        }
        b.x = clamp(b.x + a.dir * a.speed * dt, 42, 678);
        pose.crouch = 0.34; pose.lean = 9; pose.armR = -82; pose.armL = -82;
        pose.stride = Math.sin(a.t * 34) * 1.1;
        pose.spinR = (a.t * 880) % 360; pose.spinL = -(a.t * 880) % 360;
        pose.bob = Math.abs(Math.sin(a.t * 34)) * 0.8;
        b.pose = pose;
        if (!a.ghostT || game.time - a.ghostT > 0.055) {
          a.ghostT = game.time;
          pushBossAfterimageFor(b, 0.26, 0.2);
        }
        if (Math.random() < 0.55) spawnDust(b.x - a.dir * 24, FLOOR_Y - 1, 1, -a.dir);
        if (!a.hitPlayer) {
          const x = a.dir > 0 ? b.x - 24 : b.x - 42;
          const hr = { x, y: FLOOR_Y - 72, w: 68, h: 72 };
          if (overlap(hr, playerHurtRect())) {
            a.hitPlayer = true;
            hurtPlayer(22, b.x + a.dir * 20, 'rush');
          }
        }
        if ((a.dir > 0 && b.x >= 677) || (a.dir < 0 && b.x <= 43)) {
          a.t = a.windup + a.travel;
        }
      } else {
        if (!a.skid) {
          a.skid = true;
          spawnDust(b.x, FLOOR_Y - 1, 8, -a.dir);
          spawnDust(b.x - a.dir * 12, FLOOR_Y - 1, 6, -a.dir);
          addRing(b.x, FLOOR_Y - 2, 6, 36, 0.25, '#ffd68a', 0.34, 2);
          game.shake = Math.max(game.shake, 3.4);
          Audio.play('shockwave');
        }
        const k = clamp((a.t - a.windup - a.travel) / a.recover, 0, 1);
        const e = easeInOutQuad(k);
        pose.crouch = lerp(0.55, 0.05, e); pose.lean = lerp(7, 0, e);
        pose.armR = lerp(-66, 6, e); pose.armL = lerp(-66, -6, e);
        b.pose = pose;
        if (k >= 1) endBossAttack();
      }
      return;
    }
  }

  function triggerPhaseTransition() {
    const b = game.boss;
    if (b.phaseTriggered) return;
    b.phaseTriggered = true;
    b.state = 'transition';
    b.attack = null; b.attackId = null;
    b.invulnerable = true;
    b.transitionT = 0; b.transitionRoared = false;
    b.pose = makePose();
    b.hp = Math.min(b.hp, Math.round(b.maxHp * 0.5));
    b.poise = 0; b.poiseMax = Math.max(b.poiseMax, POISE_PHASE2);
    clearDanger();
    game.waves.length = 0;
    game.slowmoT = Math.max(game.slowmoT, 0.45);
    game.flash = Math.max(game.flash, 0.2);
    game.flashColor = '255,118,68';
    game.shake = Math.max(game.shake, 5);
    showToast('天门震怒', 'danger', 1.6);
    addRing(b.x, b.y - 34, 12, 90, 0.5, '#ff9b67', 0.46, 2.6);
  }

  function updateBossTransition(dt) {
    const b = game.boss, p = game.player;
    b.transitionT += dt;
    const T = b.transitionT, dur = 1.45;
    const pose = makePose();
    if (T < 0.34) {
      const k = easeInOutQuad(T / 0.34);
      pose.crouch = lerp(0.05, 0.62, k); pose.lean = lerp(0, 2.4, k);
      pose.armR = lerp(6, 30, k); pose.armL = lerp(-6, -30, k);
      pose.bob = Math.sin(T * 30) * 0.3;
    } else if (T < 1.08) {
      const k = easeOutCubic(clamp((T - 0.34) / 0.62, 0, 1));
      pose.crouch = lerp(0.62, 0.08, k); pose.lean = lerp(2.4, -2.2, k);
      pose.armR = lerp(30, 154, k); pose.armL = lerp(-30, -154, k);
      pose.headTilt = -0.05 * Math.sin(clamp((T - 0.34) / 0.74, 0, 1) * Math.PI);
      pose.bob = Math.sin(T * 38) * 0.35 * Math.sin(clamp((T - 0.34) / 0.74, 0, 1) * Math.PI);
    } else {
      const k = easeInOutQuad(clamp((T - 1.08) / (dur - 1.08), 0, 1));
      pose.crouch = lerp(0.08, 0.04, k); pose.lean = lerp(-2.2, 0, k);
      pose.armR = lerp(154, 6, k); pose.armL = lerp(-154, -6, k);
    }
    b.pose = pose;
    b.y = FLOOR_Y;
    b.x = clamp(b.x, 42, 678);
    if (!b.transitionRoared && T >= 0.36) {
      b.transitionRoared = true;
      b.phase = 2;
      b.hazardTimer = 2.1;
      Audio.stopMusic();
      Audio.startMusic('battle', 2);
      Audio.play('roar');
      game.shake = Math.max(game.shake, 11);
      game.flash = Math.max(game.flash, 0.28);
      game.flashColor = '255,104,62';
      addRing(b.x, FLOOR_Y - 4, 18, 152, 0.56, '#ff9a67', 0.34, 3);
      addRing(b.x, FLOOR_Y - 4, 10, 98, 0.46, '#ffd68a', 0.34, 2.2);
      addRing(b.x, FLOOR_Y - 4, 6, 64, 0.38, '#8de4d6', 0.34, 1.6);
      burst(b.x, FLOOR_Y - 40, 46, {
        colors: ['#ffdca0', '#ff9b5e', '#ff5d38', '#ffe7d1', '#8fe5d7'], spMin: 40, spMax: 320,
        lifeMin: 0.35, lifeMax: 1.0, sizeMin: 1, sizeMax: 2.8, gravity: 80, drag: 1.3, kind: 'spark', jitter: 34
      });
      burst(b.x, FLOOR_Y - 30, 26, {
        colors: ['#ffb25d', '#ff6b3c', '#ffe0a0'], spMin: 30, spMax: 210, lifeMin: 0.5, lifeMax: 1.2,
        sizeMin: 1, sizeMax: 2.2, kind: 'ember', gravity: -70, drag: 1.1, jitter: 30
      });
      for (let i = 0; i < 10; i++) spawnDust(b.x + (Math.random() - 0.5) * 110, FLOOR_Y - 1, 1, i % 2 ? 1 : -1);
      showToast('二阶段 · 天门震怒', 'danger', 1.9);
    }
    if (T >= dur) {
      b.state = 'idle';
      b.timer = 0.42;
      b.invulnerable = false;
      b.attack = null; b.attackId = null;
      b.pose = makePose();
      b.facing = p.x >= b.x ? 1 : -1;
    }
  }

  function updateBossDead(dt) {
    const b = game.boss, p = game.player;
    b.deathT += dt;
    b.y = FLOOR_Y;
    const k = clamp(b.deathT / 0.9, 0, 1);
    const pose = makePose();
    pose.crouch = k * 0.82;
    pose.lean = k * 5.2;
    pose.armR = lerp(6, 34, k); pose.armL = lerp(-6, -34, k);
    pose.headTilt = k * 0.3;
    pose.bob = Math.sin(b.deathT * 55) * 1.2 * (1 - clamp(b.deathT / 0.8, 0, 1));
    if (b.deathT > 0.8) pose.crouch = 0.82 + Math.sin(game.time * 2.2) * 0.01;
    b.pose = pose;
    while (game.deathBursts.length && b.deathT >= game.deathBursts[0]) {
      game.deathBursts.shift();
      const ex = clamp(b.x + (Math.random() - 0.5) * 76, 20, WORLD_W - 20);
      const ey = clamp(FLOOR_Y - 20 - Math.random() * 74, 80, FLOOR_Y - 6);
      spawnExplosion(ex, ey, 1.25, ['#fff4d4', '#ffd27e', '#ff9550', '#ff6038', '#78dccf']);
      if (Math.random() < 0.65) {
        spawnExplosion(clamp(b.x + (Math.random() - 0.5) * 100, 20, WORLD_W - 20), clamp(FLOOR_Y - 30 - Math.random() * 58, 90, FLOOR_Y - 8), 0.7);
      }
      game.shake = Math.max(game.shake, 6 + Math.random() * 4);
      Audio.play(Math.random() < 0.5 ? 'slam' : 'hitHeavy');
    }
    if (b.deathT < 1.0 && Math.random() < 0.8) {
      addParticle({
        x: b.x + (Math.random() - 0.5) * 100, y: b.y - 10 - Math.random() * 90,
        vx: (Math.random() - 0.5) * 70, vy: -30 - Math.random() * 80,
        life: 0.5 + Math.random() * 0.7, size: 1 + Math.random() * 2.2, color: pick(['#ffd17a', '#ff8f4d', '#ffe9b8', '#84e3d5']),
        gravity: -30, drag: 1.0, kind: 'ember', blend: true
      });
    }
  }

  function startLightningHazards() {
    const b = game.boss, p = game.player;
    const cols = [];
    const c1 = p.x + clamp(p.vx * 0.10, -32, 32);
    cols.push(clamp(c1, 30, 690));
    const side = Math.random() < 0.5 ? -1 : 1;
    let c2 = p.x + side * (64 + Math.random() * 30) + clamp(p.vx * 0.16, -24, 24);
    c2 = clamp(c2, 30, 690);
    if (Math.abs(c2 - cols[0]) < 34) c2 = clamp(cols[0] + side * 52, 30, 690);
    cols.push(c2);
    for (const x of cols) {
      if (game.hazards.length >= 6) break;
      game.hazards.push({ x, t: 0, warn: 0.82, strike: 0.14, fired: false, hitChecked: false, seed: Math.random() * 1000 });
    }
    Audio.play('bossWindup');
  }

  function updateBoss(dt) {
    const b = game.boss, p = game.player;
    b.flash = Math.max(0, b.flash - dt);
    if (b.dead) {
      updateBossDead(dt);
      return;
    }
    if (b.state === 'transition') {
      updateBossTransition(dt);
      return;
    }
    if (p.dead) {
      b.state = 'idle'; b.attack = null; b.attackId = null; b.walkT = 0; b.y = FLOOR_Y;
      b.pose = idleBossPose(b, false, game.time);
      return;
    }
    if (b.state === 'stagger') {
      b.staggerT -= dt;
      const pose = makePose();
      pose.crouch = 0.72 + Math.sin(game.time * 4) * 0.02;
      pose.lean = 4.2;
      pose.armR = 26; pose.armL = -22;
      pose.headTilt = 0.15 + Math.sin(game.time * 3.2) * 0.03;
      pose.bob = Math.sin(game.time * 3.1) * 0.5;
      b.pose = pose;
      b.y = FLOOR_Y;
      if (b.staggerT <= 0) {
        b.state = 'idle';
        b.timer = b.phase === 2 ? 0.28 : 0.46;
        b.poise = 0;
        b.facing = p.x >= b.x ? 1 : -1;
      }
      return;
    }
    if (b.phase === 2) {
      b.hazardTimer -= dt;
      if (b.hazardTimer <= 0) {
        startLightningHazards();
        b.hazardTimer = 2.65 + Math.random() * 1.15;
      }
    }
    if (b.state === 'idle') {
      const dx = p.x - b.x;
      const dist = Math.abs(dx);
      if (dist > 8) b.facing = dx >= 0 ? 1 : -1;
      b.timer -= dt;
      const ideal = b.phase === 2 ? 102 : 112;
      const walking = dist > ideal && b.timer > 0.14;
      if (walking) {
        const sp = b.phase === 2 ? 60 : 46;
        b.x = clamp(b.x + Math.sign(dx) * sp * dt, 42, 678);
        b.walkT += dt;
      } else {
        b.walkT = 0;
      }
      b.y = FLOOR_Y;
      b.pose = idleBossPose(b, walking, game.time);
      if (b.timer <= 0) chooseBossAttack(dx, Math.abs(p.x - b.x));
      return;
    }
    if (b.state === 'attack') {
      updateBossAttack(dt);
      b.x = clamp(b.x, 42, 678);
    }
  }

  /* =========================================================
     COMBAT — projectiles / shockwaves / hazards
     ========================================================= */
  function damageBoss(amount, staggerAdd, hitX, hitY, type) {
    const b = game.boss;
    if (b.dead || game.mode !== 'fight') return false;
    if (b.invulnerable) {
      burst(hitX, hitY, 8, { colors: ['#d5f4ee', '#ffd995', '#9adfd4'], spMin: 50, spMax: 170, lifeMin: 0.15, lifeMax: 0.35, sizeMin: 1, sizeMax: 2, gravity: 240, drag: 2 });
      game.hitstop = Math.max(game.hitstop, 0.02);
      return false;
    }
    const special = type === 'special';
    const heavy = type === 'heavy' || type === 'wave';
    b.hp = Math.max(0, b.hp - amount);
    b.flash = 0.12;
    game.stats.damageDealt += amount;
    game.stats.hits += 1;
    game.combo += 1;
    game.comboTimer = COMBO_HUD_WINDOW;
    if (game.combo > game.stats.maxCombo) game.stats.maxCombo = game.combo;
    const hs = special ? 0.115 : heavy ? 0.07 : type === 'air' ? 0.056 : 0.043;
    game.hitstop = Math.max(game.hitstop, hs);
    game.shake = Math.max(game.shake, special ? 11.5 : heavy ? 5 : type === 'air' ? 3.2 : 2.5);
    spawnFloat(hitX, hitY - 14, amount, special ? '#ffe8a8' : heavy ? '#ffe0a0' : type === 'air' ? '#ffd79a' : '#fff1ca', special ? 15 : heavy ? 12 : 10, 'dmg');
    if (type === 'wave') {
      addRing(hitX, hitY, 5, 26, 0.22, '#ffd490', 0.56, 1.8);
    } else if (type === 'air') {
      addRing(hitX, hitY, 4, 22, 0.2, '#ffd490', 0.55, 1.5);
    }
    Audio.play(special || heavy ? 'hitHeavy' : 'hit');
    if (special) {
      Audio.play('specialHit');
      game.flash = Math.max(game.flash, 0.26);
      game.flashColor = '255,150,86';
      game.slowmoT = Math.max(game.slowmoT, 0.26);
    }

    if (b.hp <= 0) {
      killBoss(hitX, hitY);
      return true;
    }
    if (b.phase === 1 && b.hp <= b.maxHp * 0.5) {
      triggerPhaseTransition();
      return true;
    }
    if (b.state !== 'transition' && b.state !== 'stagger') {
      b.poise = Math.min(b.poiseMax, b.poise + staggerAdd);
      if (b.poise >= b.poiseMax) {
        b.poise = 0;
        b.poiseMax = Math.min(POISE_CAP, b.poiseMax + POISE_STEP);
        b.state = 'stagger';
        b.staggerT = b.phase === 2 ? 1.25 : 1.45;
        b.staggerDur = b.staggerT;
        b.attack = null; b.attackId = null;
        b.y = FLOOR_Y;
        b.pose = makePose();
        spawnFloat(b.x, b.y - 102, '破势', '#ffe5a6', 13, 'skill');
        addRing(b.x, FLOOR_Y - 4, 12, 76, 0.4, '#ffd68a', 0.34, 2.4);
        addRing(b.x, FLOOR_Y - 4, 6, 48, 0.32, '#96eadc', 0.34, 1.6);
        burst(b.x, b.y - 42, 24, { colors: ['#fff1cb', '#ffd186', '#9ce7db'], spMin: 50, spMax: 260, lifeMin: 0.25, lifeMax: 0.65, sizeMin: 1, sizeMax: 2.4, gravity: 240, drag: 1.5, jitter: 22 });
        game.hitstop = Math.max(game.hitstop, 0.085);
        game.shake = Math.max(game.shake, 6.5);
        Audio.play('stagger');
        showToast('破势 · 巨灵神失衡', 'fire', 1.1);
      }
    }
    return true;
  }

  function killBoss(hitX, hitY) {
    const b = game.boss, p = game.player;
    b.hp = 0; b.dead = true; b.state = 'dead'; b.deathT = 0; b.invulnerable = true;
    b.attack = null; b.attackId = null;
    b.poise = 0;
    game.endTimer = 1.75;
    game.slowmoT = Math.max(game.slowmoT, 0.82);
    game.hitstop = Math.max(game.hitstop, 0.16);
    game.flash = Math.max(game.flash, 0.36);
    game.flashColor = '255,226,170';
    game.shake = Math.max(game.shake, 13.5);
    game.waves.length = 0;
    clearDanger();
    game.comboTimer = COMBO_HUD_WINDOW;
    game.deathBursts = [0.05, 0.24, 0.46, 0.7, 0.95, 1.2, 1.45];
    spawnExplosion(b.x, b.y - 48, 1.9, ['#fff6d9', '#ffd27e', '#ff9550', '#ff5f38', '#86e4d6']);
    addRing(b.x, b.y - 40, 16, 150, 0.64, '#ffe3a6', 0.46, 3.2);
    addRing(b.x, b.y - 40, 10, 100, 0.5, '#ff8e54', 0.46, 2.2);
    addCrack(b.x);
    spawnFloat(b.x, b.y - 112, '天门已开', '#ffe8b2', 15, 'skill');
    Audio.stopMusic();
    Audio.play('bossDeath');
    game.stats.maxCombo = Math.max(game.stats.maxCombo, game.combo);
    updateHUD(false);
  }

  function updateProjectiles(dt) {
    const b = game.boss;
    for (let i = game.waves.length - 1; i >= 0; i--) {
      const w = game.waves[i];
      w.x += w.dir * w.speed * dt;
      w.life -= dt;
      if (Math.random() < 0.5) {
        addParticle({
          x: w.x - w.dir * (6 + Math.random() * 10), y: w.y + (Math.random() - 0.5) * 22,
          vx: -w.dir * (20 + Math.random() * 40), vy: -10 + Math.random() * 25,
          life: 0.22 + Math.random() * 0.3, size: 1 + Math.random() * 1.6, color: pick(['#ffb059', '#ff7a3f', '#ffe1a1']),
          gravity: -20, drag: 1.4, kind: 'ember', blend: true
        });
      }
      if (!w.hit && !b.dead) {
        const pr = { x: w.x - 11, y: w.y - 20, w: 22, h: 40 };
        if (overlap(pr, bossHurtRect())) {
          w.hit = true;
          const ok = damageBoss(w.dmg, w.stagger, clamp(w.x, b.x - 24, b.x + 24), clamp(w.y, b.y - 86, b.y - 16), 'wave');
          if (ok) gainMeter(3);
          if (game.waves.length === 0) break;
        }
      }
      if (w.life <= 0 || w.hit || w.x < 10 || w.x > WORLD_W - 10) game.waves.splice(i, 1);
    }
  }

  function updateShockwaves(dt) {
    const p = game.player;
    for (let i = game.shockwaves.length - 1; i >= 0; i--) {
      const w = game.shockwaves[i];
      w.life -= dt;
      w.x += w.dir * w.speed * dt;
      w.trailT -= dt;
      if (w.trailT <= 0) {
        w.trailT = 0.055;
        addParticle({
          x: w.x - w.dir * 8, y: FLOOR_Y - 3 - Math.random() * 10,
          vx: -w.dir * (15 + Math.random() * 45), vy: -15 - Math.random() * 35,
          life: 0.25 + Math.random() * 0.3, size: 1 + Math.random() * 2, color: pick(['#ffe1a5', '#ffb562', '#ff8648', '#bfe2ce']),
          gravity: 140, drag: 1.4, kind: 'ember', blend: true
        });
      }
      if (!w.hit && Math.abs(p.x - w.x) < 16 && p.y > FLOOR_Y - 23) {
        w.hit = true;
        hurtPlayer(w.dmg, w.x, 'shock');
      }
      if (game.shockwaves.length === 0) break;
      if (w.life <= 0 || w.x < -40 || w.x > WORLD_W + 40) game.shockwaves.splice(i, 1);
    }
  }

  function updateHazards(dt) {
    const p = game.player;
    for (let i = game.hazards.length - 1; i >= 0; i--) {
      const h = game.hazards[i];
      h.t += dt;
      if (!h.fired && h.t >= h.warn) {
        h.fired = true;
        Audio.play('lightning');
        game.shake = Math.max(game.shake, 4.6);
        game.flash = Math.max(game.flash, 0.06);
        game.flashColor = '255,228,180';
        const hx = h.x, hy = FLOOR_Y - 4;
        addRing(hx, hy, 6, 38, 0.28, '#ffe1a6', 0.34, 2);
        addRing(hx, hy, 3, 22, 0.22, '#bff3ea', 0.34, 1.4);
        burst(hx, hy, 18, { colors: ['#fff3d4', '#ffd484', '#8be3d7', '#ff9a5c'], angle: -Math.PI / 2, spread: 2.4, spMin: 60, spMax: 250, lifeMin: 0.2, lifeMax: 0.55, sizeMin: 1, sizeMax: 2.4, gravity: 520, drag: 1.5 });
        if (!h.hitChecked) {
          h.hitChecked = true;
          if (Math.abs(p.x - h.x) < 20) {
            hurtPlayer(17, h.x, 'lightning');
          }
        }
      }
      if (game.hazards.length === 0) break;
      if (h.fired && h.t >= h.warn + h.strike + 0.15) game.hazards.splice(i, 1);
    }
  }

  function updateFight(dt) {
    const p = game.player, b = game.boss;
    if (!p.dead && !b.dead) game.fightTime += dt;
    if (game.comboTimer > 0) {
      game.comboTimer -= dt;
      if (game.comboTimer <= 0) { game.comboTimer = 0; game.combo = 0; }
    }
    const inp = readInput();
    updatePlayer(dt, inp);
    updateBoss(dt);
    updateProjectiles(dt);
    updateShockwaves(dt);
    updateHazards(dt);

    if (b.dead) {
      game.endTimer -= dt;
      if (game.endTimer <= 0) {
        showResult('victory');
        return;
      }
    }
    if (p.dead) {
      if (p.deathT >= 0.98) {
        showResult('defeat');
      }
    }
  }

  /* =========================================================
     EFFECT UPDATES
     ========================================================= */
  function updateAmbient(dt) {
    const p = game.player, b = game.boss;
    if (game.mode === 'victory' || game.mode === 'defeat') return;
    game.ambientT -= dt;
    let guard = 0;
    while (game.ambientT <= 0 && guard++ < 4) {
      game.ambientT += 0.06 + Math.random() * 0.045;
      // embers drifting off the katana and coat
      if (!p.dead) {
        addParticle({
          x: p.x + p.facing * (7 + Math.random() * 12) + (Math.random() - 0.5) * 8, y: p.y - 4 - Math.random() * 30,
          vx: (Math.random() - 0.5) * 16 + p.facing * 5, vy: -14 - Math.random() * 22,
          life: 0.7 + Math.random() * 0.7, size: 1 + (Math.random() < 0.35 ? 1 : 0),
          color: pick(['#ffb457', '#ff7c40', '#ffe1a1', '#ff964c']),
          gravity: -14, drag: 0.5, kind: 'ember', blend: true
        });
      }
      // jade motes floating through the gate-light
      if (Math.random() < 0.85) {
        const wx = game.cameraX + Math.random() * W;
        addParticle({
          x: wx, y: 70 + Math.random() * 150, vx: 3 + Math.random() * 7, vy: -6 - Math.random() * 10,
          life: 1.6 + Math.random() * 1.3, size: 1, color: pick(['#8fe7da', '#b9f2e6', '#d8ddb9', '#ffd7a0']),
          gravity: 0, drag: 0.15, kind: 'ember', blend: true, alpha: 0.55
        });
      }
      // enraged boss exudes burning cinders
      if (b.phase === 2 && !b.dead && game.mode === 'fight' && Math.random() < 0.8) {
        addParticle({
          x: b.x + (Math.random() - 0.5) * 86, y: b.y - 8 - Math.random() * 88,
          vx: (Math.random() - 0.5) * 26, vy: -22 - Math.random() * 32,
          life: 0.5 + Math.random() * 0.6, size: 1 + (Math.random() < 0.3 ? 1 : 0),
          color: pick(['#ff904e', '#ffb45f', '#ff6038', '#ffd89e']),
          gravity: -24, drag: 0.5, kind: 'ember', blend: true
        });
      }
    }
  }

  function updateEffects(dt) {
    updateAmbient(dt);
    // particles
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.life -= dt;
      if (p.life <= 0) { game.particles.splice(i, 1); continue; }
      p.vx -= p.vx * p.drag * dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'dust') { p.vx -= p.vx * 0.8 * dt; }
    }
    if (game.particles.length > FX_LIMIT) game.particles.splice(0, game.particles.length - FX_LIMIT);
    // rings
    for (let i = game.rings.length - 1; i >= 0; i--) {
      const r = game.rings[i];
      r.life -= dt;
      if (r.life <= 0) game.rings.splice(i, 1);
    }
    // arcs
    for (let i = game.arcs.length - 1; i >= 0; i--) {
      const a = game.arcs[i];
      a.life -= dt;
      if (a.life <= 0) game.arcs.splice(i, 1);
    }
    // floating numbers
    for (let i = game.numbers.length - 1; i >= 0; i--) {
      const n = game.numbers[i];
      n.life -= dt;
      if (n.life <= 0) { game.numbers.splice(i, 1); continue; }
      n.y += n.vy * dt;
      n.x += n.vx * dt;
      n.vy += 30 * dt;
    }
    // afterimages
    for (let i = game.afterimages.length - 1; i >= 0; i--) {
      const a = game.afterimages[i];
      a.life -= dt;
      if (a.life <= 0) game.afterimages.splice(i, 1);
    }
    // cracks
    for (let i = game.cracks.length - 1; i >= 0; i--) {
      const c = game.cracks[i];
      c.life -= dt;
      if (c.life <= 0) game.cracks.splice(i, 1);
    }
  }

  function updateCamera(dt) {
    let target;
    if (game.mode === 'title') {
      target = 14;
      game.cameraX += (target - game.cameraX) * (1 - Math.exp(-2.5 * dt));
      return;
    }
    if (game.mode === 'victory' || game.mode === 'defeat') return;
    target = fightCameraTarget();
    game.cameraX += (target - game.cameraX) * (1 - Math.exp(-5.5 * dt));
  }

  /* =========================================================
     RENDER
     ========================================================= */
  function drawCracks() {
    for (const c of game.cracks) {
      const a = clamp(c.life / c.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, a * 1.8) * 0.85;
      ctx.translate(Math.round(c.x), FLOOR_Y + 2);
      ctx.strokeStyle = '#f4cd84';
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      for (let l = 0; l < 3; l++) {
        const dir = l === 0 ? -1 : l === 1 ? 1 : 0;
        const len = l === 2 ? 26 : 34;
        ctx.beginPath();
        ctx.moveTo(dir * 2, 0);
        for (let k = 1; k <= 4; k++) {
          const t = k / 4;
          const xx = dir * (l === 2 ? len * (t - 0.5) * 2 : len * t) + (hash(c.seed + l * 7 + k) - 0.5) * 5;
          const yy = hash(c.seed + l * 13 + k * 3) * 6;
          ctx.lineTo(xx, yy);
        }
        ctx.stroke();
      }
      ctx.globalAlpha *= 0.45;
      ctx.strokeStyle = '#1a0f0c';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-22, 1); ctx.lineTo(22, 1);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawTargetMarker(x, radius, progress, isLeap) {
    const p2 = game.boss.phase === 2;
    const rgb = p2 ? '255,126,76' : '243,198,124';
    const pulse = 0.65 + 0.35 * Math.sin(game.time * 28);
    const rx = radius, ry = radius * 0.32;
    ctx.save();
    ctx.translate(Math.round(x), FLOOR_Y + 2);
    ctx.fillStyle = 'rgba(48,10,8,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.42 + 0.45 * progress * pulse).toFixed(3) + ')';
    ctx.lineWidth = isLeap ? 2 : 1.6;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.stroke();
    const k = 1 - progress * 0.68;
    ctx.strokeStyle = 'rgba(255,241,205,' + (0.45 + 0.42 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 0, rx * k, ry * k, 0, 0, TAU); ctx.stroke();
    // inner danger fill grows as the blow nears
    ctx.fillStyle = 'rgba(' + rgb + ',' + (0.05 + progress * 0.14 * pulse).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(0, 0, rx * k, ry * k, 0, 0, TAU); ctx.fill();
    // rune ticks
    ctx.strokeStyle = 'rgba(' + rgb + ',0.72)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU;
      const c = Math.cos(a), s = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(c * rx * 1.04, s * ry * 1.04);
      ctx.lineTo(c * rx * 1.13, s * ry * 1.13);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,242,210,0.7)';
    ctx.beginPath();
    ctx.moveTo(0, -3); ctx.lineTo(3, 0); ctx.lineTo(0, 3); ctx.lineTo(-3, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawTelegraphs() {
    const b = game.boss, p = game.player;
    if (game.mode === 'title' || game.mode === 'victory' || b.dead) return;
    const a = b.attack;
    if (!a) return;
    if (a.id === 'slam') {
      if (a.t < a.windup + 0.06) drawTargetMarker(a.targetX, 40, clamp(a.t / a.windup, 0, 1), false);
    } else if (a.id === 'double') {
      if (a.stage === 0) {
        const tt = a.stageT;
        if (tt < a.w1 + 0.12) {
          let alpha;
          if (tt < a.w1) { const k = tt / a.w1; alpha = 0.18 + 0.32 * k + 0.12 * Math.sin(game.time * 28); }
          else alpha = 0.6 * clamp(1 - (tt - a.w1) / 0.12, 0, 1);
          Art.drawArc(ctx, {
            x: b.x + b.facing * 8, y: FLOOR_Y - 14, facing: b.facing, start: -0.74, end: 0.52, ccw: false,
            radius: 64, width: 3.2, palette: b.phase === 2 ? 'rage' : 'gold', alpha, echo: false
          });
        }
      } else if (a.stageT < a.w2 + 0.06) {
        drawTargetMarker(a.targetX, 40, clamp(a.stageT / a.w2, 0, 1), false);
      }
    } else if (a.id === 'leap') {
      const total = a.windup + a.travel;
      if (!a.landed && a.t < total + 0.04) drawTargetMarker(a.landX, 64, clamp(a.t / total, 0, 1), true);
    } else if (a.id === 'rush') {
      if (a.t < a.windup) {
        const start = b.x + a.dir * 26;
        const end = clamp(start + a.dir * (a.speed * a.travel + 30), 22, WORLD_W - 22);
        const x1 = Math.min(start, end), x2 = Math.max(start, end);
        const k = clamp(a.t / a.windup, 0, 1);
        const pulse = 0.55 + 0.35 * Math.sin(game.time * 26);
        const rgb = b.phase === 2 ? '255,112,64' : '243,190,118';
        ctx.save();
        ctx.fillStyle = 'rgba(' + rgb + ',' + (0.06 + 0.12 * k) + ')';
        ctx.fillRect(x1, FLOOR_Y - 66, x2 - x1, 66);
        ctx.strokeStyle = 'rgba(' + rgb + ',' + ((0.35 + 0.2 * k) * pulse).toFixed(3) + ')';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([7, 6]);
        ctx.lineDashOffset = -a.dir * game.time * 54;
        ctx.beginPath();
        ctx.moveTo(x1, FLOOR_Y - 66); ctx.lineTo(x2, FLOOR_Y - 66);
        ctx.moveTo(x1, FLOOR_Y - 2); ctx.lineTo(x2, FLOOR_Y - 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // chevrons pointing in the charge direction
        ctx.strokeStyle = 'rgba(255,238,201,' + (0.25 + 0.35 * k).toFixed(3) + ')';
        ctx.lineWidth = 1.5;
        for (let cx = x1 + 20; cx < x2 - 12; cx += 34) {
          ctx.beginPath();
          ctx.moveTo(cx - a.dir * 5, FLOOR_Y - 41); ctx.lineTo(cx + a.dir * 3, FLOOR_Y - 34); ctx.lineTo(cx - a.dir * 5, FLOOR_Y - 27);
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (a.id === 'sweep') {
      const tt = a.t;
      if (tt < a.windup + 0.12) {
        let alpha;
        if (tt < a.windup) { const k = tt / a.windup; alpha = 0.18 + 0.32 * k + 0.12 * Math.sin(game.time * 28); }
        else alpha = 0.6 * clamp(1 - (tt - a.windup) / 0.12, 0, 1);
        Art.drawArc(ctx, {
          x: b.x + b.facing * 8, y: FLOOR_Y - 14, facing: b.facing, start: -0.74, end: 0.52, ccw: false,
          radius: 64, width: 3.2, palette: b.phase === 2 ? 'rage' : 'gold', alpha, echo: false
        });
      }
    }
  }

  function drawShadows() {
    const p = game.player, b = game.boss;
    if (!p.dead || p.deathT < 0.5) {
      const airK = clamp((FLOOR_Y - p.y) / 110, 0, 1);
      Art.drawShadow(ctx, p.x, FLOOR_Y + 2, 12 * (1 - 0.32 * airK), 3.2 * (1 - 0.16 * airK), 1 - 0.38 * airK);
    }
    if (!b.dead || b.deathT < 1.2) {
      const airK = clamp((FLOOR_Y - b.y) / 100, 0, 1);
      Art.drawShadow(ctx, b.x, FLOOR_Y + 3, 36 * (1 - 0.32 * airK), 6.4 * (1 - 0.3 * airK), 1 - 0.28 * airK);
    }
  }

  function drawAfterimages() {
    for (const a of game.afterimages) {
      const k = clamp(a.life / a.maxLife, 0, 1);
      if (a.kind === 'hero') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        Art.drawHero(ctx, a, game.time, { alpha: a.alpha * k });
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        Art.drawBoss(ctx, a, game.time, { alpha: a.alpha * k });
        ctx.restore();
      }
    }
  }

  function drawHeroNow() {
    const p = game.player;
    let alpha = 1;
    if ((p.invuln > 0 && p.hurtT <= 0 && !(p.attack && p.attack.kind === 'special') && game.mode === 'fight' && !p.dead) ) {
      if (Math.floor(game.time * 28) % 2 === 0) alpha = 0.48;
    }
    if (p.dead && p.deathT > 1.55) alpha = clamp(1 - (p.deathT - 1.55) / 0.6, 0.25, 1);
    if (alpha > 0.01) Art.drawHero(ctx, p, game.time, { alpha });
    if (p.flash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6;
      Art.drawHero(ctx, p, game.time, { alpha: 1 });
      ctx.restore();
    }
  }

  function drawBossNow() {
    const b = game.boss;
    let alpha = 1;
    if (b.dead) alpha = clamp(1 - (b.deathT - 1.1) / 0.62, 0, 1);
    if (alpha > 0.01) {
      Art.drawBoss(ctx, b, game.time, { flash: b.flash > 0.01, alpha });
    }
    if (b.flash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 * alpha;
      Art.drawBoss(ctx, b, game.time, { alpha: 1 });
      ctx.restore();
    }
    // ground aura ring while the boss winds up a heavy move
    if (b.state === 'transition') {
      const k = clamp(b.transitionT / 1.45, 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 + 0.25 * Math.sin(game.time * 20);
      ctx.strokeStyle = b.phase === 2 ? '#ff9a66' : '#ffd58f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(b.x, FLOOR_Y + 2, 46 + k * 12, 14, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawProjectiles() {
    for (const w of game.waves) {
      const k = clamp(w.life / w.maxLife, 0, 1);
      Art.drawArc(ctx, {
        x: w.x, y: w.y, facing: w.dir, start: -1.62, end: 0.28, ccw: false,
        radius: 21, width: 8.5, palette: 'fire', alpha: 0.42 + 0.5 * k, echo: true
      });
      Art.drawArc(ctx, {
        x: w.x - w.dir * 5, y: w.y + 1, facing: w.dir, start: -1.3, end: 0.05, ccw: false,
        radius: 14, width: 3.6, palette: 'fire', alpha: 0.35 * k, echo: false
      });
    }
  }

  function drawShockwaves() {
    for (const w of game.shockwaves) {
      const a = clamp(w.life / w.maxLife * 2.4, 0, 1);
      const t = game.time * 22;
      const main = w.rage ? '#ff8c52' : '#f0bd73';
      const inner = w.rage ? '#ffdfb1' : '#fff2ce';
      const accent = w.rage ? '#ffd07c' : '#8ee3d6';
      ctx.save();
      ctx.translate(Math.round(w.x), FLOOR_Y + 1);
      ctx.scale(w.dir, 1);
      ctx.globalAlpha = a;
      // ground glow
      ctx.fillStyle = 'rgba(255,178,98,0.22)';
      ctx.beginPath(); ctx.ellipse(0, 0, 20, 4.5, 0, 0, TAU); ctx.fill();
      // jagged ground wave
      const jag = Math.sin(t + w.x * 0.1) * 2;
      polyPath([
        [-13, 0], [-8, -8], [-5, -18 + jag], [0, -11], [5, -23 - jag], [10, -9], [14, 0]
      ], main);
      polyPath([
        [-8, 0], [-3, -7], [1, -17 + jag * 0.5], [5, -8], [9, 0]
      ], inner);
      ctx.fillStyle = accent;
      ctx.fillRect(-5, -18 + jag, 2, 4);
      ctx.fillRect(7, -12 - jag, 2, 3);
      // trailing slices
      ctx.globalAlpha = a * 0.65;
      ctx.fillStyle = main;
      ctx.beginPath(); ctx.moveTo(-19, 0); ctx.lineTo(-13, -11); ctx.lineTo(-8, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-27, 0); ctx.lineTo(-22, -7); ctx.lineTo(-18, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function polyPath(pts, fill) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawHazardWarnings() {
    for (const h of game.hazards) {
      const k = clamp(h.t / h.warn, 0, 1);
      const rgb = game.boss.phase === 2 ? '255,126,78' : '240,196,124';
      const pulse = 0.55 + 0.45 * Math.sin(game.time * 28);
      ctx.save();
      ctx.translate(Math.round(h.x), FLOOR_Y + 2);
      // pillar of warning light
      const grad = ctx.createLinearGradient(0, -120, 0, 0);
      grad.addColorStop(0, 'rgba(' + rgb + ',0)');
      grad.addColorStop(0.45, 'rgba(' + rgb + ',' + (0.06 + 0.12 * k) + ')');
      grad.addColorStop(1, 'rgba(' + rgb + ',' + (0.20 + 0.26 * k) + ')');
      ctx.fillStyle = grad;
      ctx.fillRect(-5 - k * 2, -130, 10 + k * 4, 130);
      // bright descending core
      const core = ctx.createLinearGradient(0, -130, 0, 0);
      core.addColorStop(0, 'rgba(255,244,214,0)');
      core.addColorStop(0.55, 'rgba(255,222,168,' + (0.12 + 0.2 * k) + ')');
      core.addColorStop(1, 'rgba(255,247,224,' + (0.55 + 0.35 * k * pulse) + ')');
      ctx.fillStyle = core;
      ctx.fillRect(-1.4 - k * 0.8, -130, 2.8 + k * 1.6, 130);
      // drawing-in bracket that slides down the pillar
      const tickY = -Math.round((((game.time * 90 + h.seed) % 90)) + 10);
      ctx.fillStyle = 'rgba(255,241,209,' + (0.45 + 0.35 * k) + ')';
      ctx.beginPath();
      ctx.moveTo(-7, tickY - 5); ctx.lineTo(0, tickY + 2); ctx.lineTo(7, tickY - 5);
      ctx.lineTo(7, tickY - 1); ctx.lineTo(0, tickY + 6); ctx.lineTo(-7, tickY - 1);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.45 + 0.45 * k * pulse).toFixed(3) + ')';
      ctx.lineWidth = 1.7;
      ctx.beginPath(); ctx.ellipse(0, 0, 21, 6.4, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(' + rgb + ',0.28)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU + game.time * 0.7;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 25, Math.sin(a) * 7.6);
        ctx.lineTo(Math.cos(a) * 29, Math.sin(a) * 8.8);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,242,208,' + (0.45 + 0.4 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, 21 * (1 - k * 0.68), 6.4 * (1 - k * 0.68), 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,241,208,0.75)';
      for (let i = 0; i < 4; i++) {
        const ang = i / 4 * TAU + Math.PI / 4;
        ctx.fillRect(Math.cos(ang) * 21 - 1, Math.sin(ang) * 6.4 - 1, 2, 2);
      }
      ctx.restore();
    }
  }

  function drawHazardStrikes() {
    for (const h of game.hazards) {
      if (!h.fired) continue;
      const age = h.t - h.warn;
      const lifeK = clamp(1 - age / (h.strike + 0.15), 0, 1);
      if (lifeK <= 0) continue;
      const flick = Math.floor(game.time * 48);
      const pts = [];
      const topY = FLOOR_Y - 150;
      const segs = 7;
      for (let i = 0; i <= segs; i++) {
        const k = i / segs;
        const off = i === 0 || i === segs ? 0 : (hash(h.seed + i * 9.3 + flick * 1.7) - 0.5) * 20 * (1 - Math.abs(k - 0.5));
        pts.push([h.x + off, lerp(topY, FLOOR_Y + 1, k)]);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const drawBolt = (width, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]); else ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.stroke();
      };
      ctx.globalAlpha = lifeK;
      drawBolt(8, 'rgba(255,103,56,0.32)');
      drawBolt(4.6, 'rgba(255,183,100,0.72)');
      drawBolt(2.2, 'rgba(255,244,208,0.98)');
      drawBolt(0.9, 'rgba(255,255,255,0.9)');
      // impact flare
      ctx.globalAlpha = lifeK;
      ctx.fillStyle = 'rgba(255,214,150,0.55)';
      ctx.beginPath(); ctx.ellipse(h.x, FLOOR_Y + 1, 20 * (0.5 + lifeK * 0.6), 5.2 * (0.5 + lifeK * 0.6), 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,250,228,0.8)';
      ctx.beginPath(); ctx.ellipse(h.x, FLOOR_Y + 1, 7 * lifeK + 2, 2.2 * lifeK + 1, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of game.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1) * p.alpha;
      if (a <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = a;
      if (p.blend) ctx.globalCompositeOperation = 'lighter';
      if (p.kind === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.032, p.y - p.vy * 0.032);
        ctx.stroke();
      } else if (p.kind === 'ember') {
        const s = Math.max(1, Math.round(p.size * (0.4 + a * 0.6)));
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s);
        if (s > 1) {
          ctx.globalAlpha = a * 0.25;
          ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, s + 2, 2);
          ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y) - 2, 1, s + 4);
        }
      } else if (p.kind === 'dust') {
        const s = Math.max(1, Math.round(p.size * (0.5 + a * 0.5)));
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
      } else {
        const s = Math.max(1, Math.round(p.size * (0.45 + a * 0.55)));
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
      }
      ctx.restore();
    }
  }

  function drawRings() {
    for (const r of game.rings) {
      const k = 1 - clamp(r.life / r.maxLife, 0, 1);
      const e = easeOutCubic(k);
      const rad0 = lerp(r.r0, r.r1, e);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (0.5 + (1 - k) * 0.7);
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, rad0, rad0 * r.squash, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawNumbers() {
    for (const n of game.numbers) {
      const a = clamp(n.life / n.maxLife, 0, 1);
      const pop = n.kind === 'skill' ? 1 : (n.life > n.maxLife - 0.09 ? 1 + (n.life - (n.maxLife - 0.09)) / 0.09 * 0.25 : 1);
      ctx.save();
      ctx.translate(Math.round(n.x), Math.round(n.y));
      ctx.scale(pop, pop);
      ctx.globalAlpha = Math.min(1, a * 1.8);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + n.size + 'px "Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(10,14,18,0.9)';
      ctx.lineWidth = Math.max(2.2, n.size * 0.3);
      ctx.strokeText(n.text, 0, 0);
      ctx.fillStyle = n.color;
      ctx.fillText(n.text, 0, 0);
      if (n.kind === 'special' || n.kind === 'skill') {
        ctx.globalAlpha *= 0.65;
        ctx.fillStyle = '#fff7dc';
        ctx.fillText(n.text, 0, 0);
      }
      ctx.restore();
    }
  }

  function drawBossIndicator() {
    const b = game.boss;
    if (game.mode !== 'fight' || b.dead) return;
    const sx = b.x - game.cameraX;
    if (sx >= 30 && sx <= W - 30) return;
    const dir = sx < W * 0.5 ? -1 : 1;
    const x = dir < 0 ? 17 : W - 17;
    const y = clamp(b.y - 46, 92, FLOOR_Y - 42);
    const pulse = 0.65 + 0.35 * Math.sin(game.time * 9);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(dir, 1);
    ctx.globalAlpha = 0.72 + 0.25 * pulse;
    ctx.fillStyle = 'rgba(6,22,26,0.82)';
    ctx.strokeStyle = 'rgba(255,198,122,' + (0.55 + 0.35 * pulse).toFixed(2) + ')';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-6, -10); ctx.lineTo(6, 0); ctx.lineTo(-6, 10); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,224,168,0.95)';
    ctx.beginPath();
    ctx.moveTo(-6, -5); ctx.lineTo(1, 0); ctx.lineTo(-6, 5); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function renderWorld() {
    drawCracks();
    drawTelegraphs();
    drawHazardWarnings();
    drawShadows();
    drawAfterimages();
    drawBossNow();
    drawHeroNow();
    for (const a of game.arcs) {
      const lifeK = clamp(a.life / a.maxLife, 0, 1);
      Art.drawArc(ctx, {
        x: a.x, y: a.y, facing: a.facing, start: a.start, end: a.end, ccw: !!a.ccw,
        radius: a.radius, width: a.width, palette: a.palette, alpha: a.alpha * (0.35 + 0.65 * lifeK), echo: !!a.echo
      });
    }
    Art.drawHeroSlashes(ctx, game.player);
    drawProjectiles();
    drawShockwaves();
    drawHazardStrikes();
    drawParticles();
    drawRings();
    drawNumbers();
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);

    let sx = 0, sy = 0;
    if (game.shake > 0.15 && game.mode !== 'paused') {
      sx = Math.round((Math.random() * 2 - 1) * game.shake);
      sy = Math.round((Math.random() * 2 - 1) * game.shake * 0.55);
    }
    ctx.save();
    ctx.translate(sx, sy);
    Art.drawBackground(ctx, { time: game.time, cameraX: game.cameraX, phaseBlend: game.phaseBlend });

    ctx.save();
    ctx.translate(-Math.round(game.cameraX), 0);
    ctx.drawImage(Art.floor, 0, FLOOR_Y);
    renderWorld();
    ctx.restore();

    Art.drawForeground(ctx, { time: game.time, cameraX: game.cameraX });
    drawBossIndicator();
    ctx.restore();

    if (game.flash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(' + game.flashColor + ',' + (game.flash * 0.72).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  /* =========================================================
     EVENTS
     ========================================================= */
  function onKeyDown(e) {
    const code = e.code;
    const onButton = e.target && e.target.tagName === 'BUTTON';
    const activateKey = code === 'Enter' || code === 'NumpadEnter' || code === 'Space';
    if (KEY_CODES.has(code) && !(onButton && activateKey)) e.preventDefault();
    if (e.repeat) return;

    if (code === 'KeyM') {
      toggleMute();
      return;
    }
    if (code === 'Escape' || code === 'KeyP') {
      if (game.mode === 'fight' || game.mode === 'paused') {
        togglePause();
        return;
      }
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      if (onButton) return;
      if (game.mode === 'title') { startFight(); return; }
      if (game.mode === 'paused') { togglePause(false); return; }
      if (game.mode === 'victory' || game.mode === 'defeat') {
        if (performance.now() >= resultLockUntil) startFight();
        return;
      }
    }
    if (code === 'Space' && game.mode === 'title') {
      if (onButton) return; // let a focused button receive its click
      startFight();
      return;
    }
    if (game.mode === 'fight' || game.mode === 'intro') {
      if (KEY_CODES.has(code)) {
        held.add(code);
        pressed.add(code);
      }
    }
  }
  function onKeyUp(e) {
    held.delete(e.code);
  }
  function bindUI() {
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', () => { held.clear(); pressed.clear(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        held.clear(); pressed.clear();
        if (game.mode === 'fight' && !game.player.dead && !game.boss.dead) togglePause();
      }
    });
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (game.mode !== 'fight') return;
      held.add('Mouse0'); pressed.add('Mouse0');
      e.preventDefault();
    });
    window.addEventListener('pointerup', e => {
      if (e.pointerType !== 'mouse' || e.button === 0) held.delete('Mouse0');
    });
    window.addEventListener('pointercancel', () => held.delete('Mouse0'));
    ui.shell.addEventListener('contextmenu', e => e.preventDefault());

    const bind = (el, fn) => el.addEventListener('click', e => {
      e.preventDefault();
      if (e.currentTarget && e.currentTarget.blur) e.currentTarget.blur();
      fn();
    });
    bind(ui.startBtn, startFight);
    bind(ui.resumeBtn, () => togglePause(false));
    bind(ui.restartPauseBtn, startFight);
    bind(ui.titlePauseBtn, returnToTitle);
    bind(ui.retryBtn, startFight);
    bind(ui.titleResultBtn, returnToTitle);
    bind(ui.pauseBtn, () => togglePause());
    bind(ui.muteBtn, toggleMute);
  }

  // Start music on the first interaction if the page opened on the title screen.
  function firstInteraction(e) {
    if (e.type === 'keydown' && e.repeat) return;
    if (!Audio.ctx) Audio.unlock(); else Audio.unlock();
    if (game.mode === 'title' && !Audio.mode) Audio.startMusic('title');
  }

  /* =========================================================
     BOOT + DEBUG API
     ========================================================= */
  function boot() {
    Art.init();
    best = loadBest();
    muted = loadMuted();
    Audio.muted = muted;
    ui.shell.classList.toggle('is-muted', muted);
    ui.muteBtn.setAttribute('aria-pressed', String(muted));
    resetTitleScene();
    setMode('title');
    updateHUD(true);
    bindUI();
    window.addEventListener('pointerdown', firstInteraction, { passive: true });
    window.addEventListener('keydown', firstInteraction);
    lastTs = performance.now();
    requestAnimationFrame(loop);
  }

  function loop(ts) {
    const raw = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    try {
      tick(raw);
      render();
    } catch (err) {
      // Keep the demo alive even if a single frame hits an unexpected edge.
      console.error('[EmberGate] frame error', err);
    }
    requestAnimationFrame(loop);
  }

  function debugState() {
    const p = game.player, b = game.boss;
    return {
      mode: game.mode, time: game.time, fightTime: game.fightTime, cameraX: game.cameraX,
      paused: game.paused, hitstop: game.hitstop, slowmoT: game.slowmoT, shake: game.shake,
      player: {
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, facing: p.facing, onGround: p.onGround, state: p.state,
        hp: p.hp, heals: p.heals, maxHeals: p.maxHeals, meter: p.meter, slide: p.slide, slideT: p.slideT, slideCooldown: p.slideCooldown,
        jumpsLeft: p.jumpsLeft, airJumpsUsed: p.airJumpsUsed, airAttacksLeft: p.airAttacksLeft, slideJumpMomentum: p.slideJumpMomentum,
        invuln: p.invuln, hurtT: p.hurtT, dead: p.dead, deathT: p.deathT, coyote: p.coyote,
        attack: p.attack ? { kind: p.attack.kind, step: p.attack.step, t: p.attack.t, hit: p.attack.hit, windup: p.attack.windup, active: p.attack.active, recover: p.attack.recover } : null,
        comboStep: p.comboStep
      },
      boss: {
        x: b.x, y: b.y, hp: b.hp, maxHp: b.maxHp, phase: b.phase, state: b.state, attackId: b.attackId,
        timer: b.timer, poise: b.poise, poiseMax: b.poiseMax, dead: b.dead, deathT: b.deathT, invulnerable: b.invulnerable,
        facing: b.facing, transitionT: b.transitionT,
        attack: b.attack ? { id: b.attack.id, t: b.attack.t, stage: b.attack.stage, stageT: b.attack.stageT, targetX: b.attack.targetX, fired: b.attack.fired, landed: b.attack.landed } : null
      },
      stats: Object.assign({}, game.stats), combo: game.combo, comboTimer: game.comboTimer,
      hazards: game.hazards.map(h => ({ x: h.x, t: h.t, warn: h.warn, fired: h.fired })),
      hitLog: game.hitLog.slice(-8),
      counts: { particles: game.particles.length, shockwaves: game.shockwaves.length, hazards: game.hazards.length, waves: game.waves.length, arcs: game.arcs.length, afterimages: game.afterimages.length },
      audio: { unlocked: Audio.unlocked, mode: Audio.mode, muted: Audio.muted, ctx: !!Audio.ctx, music: Audio.mode, intensity: Audio.intensity }
    };
  }

  window.EmberGate = {
    start: startFight,
    restart: startFight,
    pause: togglePause,
    togglePause,
    title: returnToTitle,
    setMuted,
    state: debugState,
    debug: {
      skipIntro() { if (game.mode === 'intro') { game.introT = 0.0001; } },
      fillMeter() { game.player.meter = METER_MAX; },
      hurtBoss(n) { return damageBoss(n == null ? 50 : n, 0, game.boss.x, game.boss.y - 48, 'light'); },
      poiseBoss() { const b = game.boss; if (!b.dead) { b.state = 'stagger'; b.staggerT = 1.8; b.attack = null; b.attackId = null; b.poise = 0; } },
      forcePhase2() { if (!game.boss.dead) { game.boss.hp = Math.min(game.boss.hp, game.boss.maxHp * 0.5); triggerPhaseTransition(); } },
      hurtPlayer(n) { return hurtPlayer(n == null ? 20 : n, game.player.x + 1, 'test'); },
      setPlayerX(x) { game.player.x = clamp(x, 22, 698); game.cameraX = fightCameraTarget(); },
      setBossX(x) { game.boss.x = clamp(x, 42, 678); },
      setBossIdle() { const b = game.boss; if (!b.dead) { b.state = 'idle'; b.attack = null; b.attackId = null; b.timer = 0.3; b.y = FLOOR_Y; } },
      holdBoss(seconds) { const b = game.boss; if (!b.dead) { b.state = 'idle'; b.attack = null; b.attackId = null; b.timer = seconds == null ? 3 : seconds; b.y = FLOOR_Y; clearDanger(); } },
      forceAttack(id) { startBossAttack(id, game.player.x - game.boss.x, Math.abs(game.player.x - game.boss.x)); },
      spawnHazard() { startLightningHazards(); },
      defeatBoss() { if (!game.boss.dead) killBoss(game.boss.x, game.boss.y - 40); },
      setTimeScale(v) { game._debugScale = v; },
      setInvincible(v) { game.debugInvincible = !!v; },
      renderOnce() { render(); updateHUD(false); }
    }
  };

  boot();
})();
