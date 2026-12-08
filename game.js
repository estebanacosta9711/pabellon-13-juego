'use strict';
/*
 * PABELLÓN 13 — juego de supervivencia y terror (versión lite)
 * Sobrevive de 12:00 a 6:00 AM. Duerme para ganar oro, refuerza la puerta
 * y construye armas, trampas y aparatos en las casillas del cuarto.
 *
 * Estructura pensada para el Plan B (en línea): cada jugador lee su entrada desde
 * p.input = { dx, dy, act }. Hoy la llena el teclado; luego puede llenarla la red.
 */
(() => {
  // ---------------------------------------------------------------- constantes
  // W x H: tamaño de la pantalla (canvas). 1280x720 horizontal; 720x1280 en un celular vertical (ver setViewport).
  let W = 1280, H = 720, portrait = false, HUD_H = 34;
  const TAU = Math.PI * 2;
  const T = 40;                                     // casilla
  const COLS = 44, ROWS = 27;                       // mapa en casillas (ver PLANO)
  const MAP_W = COLS * T, MAP_H = ROWS * T;         // mapa en píxeles (más grande que la pantalla)
  const ZOOM_MAX = 2.2;
  let ZOOM_MIN = Math.min(W / MAP_W, H / MAP_H);
  const HOUR_LEN = 45;           // segundos reales por hora de juego
  const NIGHT_HOURS = 6;         // 12:00 -> 6:00 AM
  // Noches (niveles). ghosts = hora de llegada de cada espectro (0 = al apagarse las luces).
  // hp/dmg multiplican la vida y el golpe del espectro. Ganar una noche desbloquea la siguiente.
  const NIGHTS = [
    { ghosts: [0], hp: 0.9, dmg: 0.85, prep: 25, desc: 'Un espectro' },
    { ghosts: [0], hp: 1.15, dmg: 1.15, prep: 24, desc: 'Un espectro más fuerte' },
    { ghosts: [0, 2], hp: 0.95, dmg: 0.9, prep: 24, desc: 'Llega otro a las 2 AM' },
    { ghosts: [0, 1], hp: 1.05, dmg: 1, prep: 22, desc: 'Llega otro a la 1 AM' },
    { ghosts: [0, 1, 3], hp: 1.15, dmg: 1.1, prep: 20, desc: 'Tres espectros' },
  ];
  const PR = 13;                 // radio del jugador
  const PLAYER_SPEED = 150;

  const BED_RATE = [2, 4, 7, 12, 20];
  const BED_COST = [30, 80, 180, 380];
  const DOOR_HP = [100, 220, 450, 900, 1700];
  const DOOR_COST = [20, 60, 150, 320];
  const REPAIR_COST = 20, REBUILD_COST = 40;
  // Objetos que se construyen en las casillas del cuarto (3 niveles).
  // cost[n] = precio del nivel n+1 (el primero es construir): { o: oro, e: energía ⚡ }
  const CATS = ['Armas', 'Trampas', 'Economía', 'Soporte'];
  const ITEMS = {
    grapas: { name: 'Lanzagrapas', cat: 0, desc: 'Dispara grapas al espectro.', cost: [{ o: 20 }, { o: 50 }, { o: 130 }], dmg: [6, 12, 22], int: 0.8, range: 220 },
    tesla: { name: 'Bobina', cat: 0, desc: 'Rayo de corto alcance.', cost: [{ o: 90 }, { o: 200, e: 10 }, { o: 420, e: 30 }], dmg: [18, 34, 60], int: 1.6, range: 160 },
    sal: { name: 'Cañón de sal', cat: 0, desc: 'Lento, de largo alcance y muy fuerte.', cost: [{ o: 150, e: 15 }, { o: 300, e: 30 }, { o: 600, e: 60 }], dmg: [45, 85, 150], int: 3, range: 320 },
    mina: { name: 'Mina de sal', cat: 1, desc: 'Explota si el espectro se acerca.', cost: [{ o: 30 }, { o: 70 }, { o: 160 }], dmg: [35, 70, 130], rearm: [14, 12, 10], range: 100 },
    velas: { name: 'Círculo de velas', cat: 1, desc: 'Ralentiza al espectro cercano.', cost: [{ o: 45 }, { o: 110 }, { o: 240, e: 20 }], slow: [0.75, 0.6, 0.45], range: 150 },
    consola: { name: 'Consola retro', cat: 2, desc: 'Genera energía ⚡ para mejoras avanzadas.', cost: [{ o: 60 }, { o: 140 }, { o: 300 }], rate: [0.5, 1, 2] },
    alcancia: { name: 'Alcancía', cat: 2, desc: 'Genera oro aunque no duermas.', cost: [{ o: 50 }, { o: 120 }, { o: 260 }], rate: [1, 2.5, 5] },
    herramientas: { name: 'Caja de herram.', cat: 3, desc: 'Repara la puerta poco a poco.', cost: [{ o: 70 }, { o: 150 }, { o: 320, e: 20 }], heal: [0.015, 0.03, 0.05] },
    espejo: { name: 'Espejo bendito', cat: 3, desc: 'Aturde al espectro cada cierto tiempo.', cost: [{ o: 110, e: 10 }, { o: 220, e: 25 }, { o: 450, e: 50 }], stun: [1.5, 2, 2.6], int: [14, 11, 8], range: 210 },
  };
  const CAT_ITEMS = CATS.map((_, i) => Object.keys(ITEMS).filter((k) => ITEMS[k].cat === i));
  const BLANKETS = ['#5a4a6b', '#3f6b57', '#7a3f3f', '#40557d', '#8a7340'];
  const DOOR_COLORS = ['#5b3d26', '#4a3020', '#5d6066', '#4f6378', '#7d6a35'];

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const dark = document.createElement('canvas');
  dark.width = MAP_W; dark.height = MAP_H;
  const dctx = dark.getContext('2d');

  // ---------------------------------------------------------------- utilidades
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  // ---------------------------------------------------------------- cámara
  // (x, y) = punto del mapa en el centro de la pantalla; z = zoom. Sigue a los jugadores salvo en modo libre.
  const cam = { x: MAP_W / 2, y: MAP_H / 2, z: 1, zUser: 1, free: false };
  const toScreen = (wx, wy) => ({ x: (wx - cam.x) * cam.z + W / 2, y: (wy - cam.y) * cam.z + H / 2 });
  const toWorld = (sx, sy) => ({ x: (sx - W / 2) / cam.z + cam.x, y: (sy - H / 2) / cam.z + cam.y });
  function clampCam() {
    cam.z = clamp(cam.z, ZOOM_MIN, ZOOM_MAX);
    const hw = W / 2 / cam.z, hh = H / 2 / cam.z;
    cam.x = hw * 2 >= MAP_W ? MAP_W / 2 : clamp(cam.x, hw, MAP_W - hw);
    cam.y = hh * 2 >= MAP_H ? MAP_H / 2 : clamp(cam.y, hh, MAP_H - hh);
  }
  // el sonido se oye a la izquierda o derecha según dónde esté respecto a lo que se ve
  const panOf = (x) => clamp(((x - cam.x) * cam.z) / (W / 2), -1, 1) * 0.8;
  // Paneo "en el mapa": se convierte en izquierda/derecha al sonar, con la cámara de cada aparato (sirve en línea).
  const at = (x) => ({ px: x });

  // ---------------------------------------------------------------- audio (todo sintetizado)
  const SFX = {
    ctx: null, master: null, noiseBuf: null, droneGain: null,
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = b;
      try { this.outputs = JSON.parse(localStorage.getItem('pab-audio') || '{}'); } catch (e) { this.outputs = {}; }
      this.applyOutputs().catch((e) => console.warn('Salida de audio:', e));
    },
    // ---- salidas: el sonido puede ir a dos dispositivos a la vez
    outputs: {},
    async applyOutputs() {
      if (!this.ctx) return;
      const main = this.outputs.main || '', second = this.outputs.second || '';
      if (this.ctx.setSinkId) await this.ctx.setSinkId(main);
      if (second && second !== main) {
        if (!this.el2) {
          this.dest2 = this.ctx.createMediaStreamDestination();
          this.master.connect(this.dest2);
          this.el2 = new Audio();
          this.el2.srcObject = this.dest2.stream;
        }
        await this.el2.setSinkId(second);
        await this.el2.play();
      } else if (this.el2) this.el2.pause();
    },
    out(node, pan) {
      if (pan && typeof pan === 'object') pan = panOf(pan.px);
      if (this.ctx.createStereoPanner) {
        const p = this.ctx.createStereoPanner();
        p.pan.value = pan || 0;
        node.connect(p); p.connect(this.master);
      } else node.connect(this.master);
    },
    noise(dur, o = {}) {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime + (o.delay || 0);
      const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = o.type || 'bandpass';
      f.frequency.setValueAtTime(o.freq || 1000, t);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
      f.Q.value = o.q || 1;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.gain || 0.3, t + (o.attack || 0.005));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); this.out(g, o.pan);
      src.start(t, Math.random()); src.stop(t + dur + 0.05);
    },
    tone(freq, dur, o = {}) {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime + (o.delay || 0);
      const osc = c.createOscillator(); osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.gain || 0.3, t + (o.attack || 0.005));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); this.out(g, o.pan);
      osc.start(t); osc.stop(t + dur + 0.05);
    },
    startDrone() {
      if (!this.ctx || this.droneGain) return;
      const c = this.ctx;
      this.droneGain = c.createGain(); this.droneGain.gain.value = 0;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.Q.value = 4;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
      const lfoG = c.createGain(); lfoG.gain.value = 90;
      lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
      [55, 55.7, 82.4, 116.5].forEach((f) => {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        o.connect(lp); o.start();
      });
      lp.connect(this.droneGain); this.droneGain.connect(this.master);
    },
    drone(v) { if (this.droneGain) this.droneGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.4); },

    knock(power = 1, pan = 0, delay = 0) {
      this.tone(75, 0.35, { freqEnd: 38, gain: 0.6 * power, pan, delay });
      this.noise(0.2, { freq: 320, q: 0.8, gain: 0.5 * power, freqEnd: 110, pan, delay });
      this.tone(150, 0.1, { type: 'square', gain: 0.05 * power, pan, delay });
    },
    heartbeat(v = 0.5) {
      this.tone(58, 0.18, { freqEnd: 34, gain: v });
      this.tone(52, 0.18, { freqEnd: 30, gain: v * 0.7, delay: 0.22 });
    },
    whisper(pan = 0) {
      for (let i = 0; i < 6; i++) {
        this.noise(rand(0.15, 0.4), { freq: rand(2300, 4800), q: 5, gain: 0.05, delay: i * rand(0.16, 0.32), pan, attack: 0.05 });
      }
    },
    scream() {
      for (let i = 0; i < 5; i++) {
        this.tone(rand(480, 950), 1.4, { type: 'sawtooth', gain: 0.1, freqEnd: rand(160, 380) });
      }
      this.noise(1.3, { freq: 2600, q: 0.6, gain: 0.45, freqEnd: 700 });
      this.tone(45, 1.2, { gain: 0.6, freqEnd: 25 });
    },
    // grito lejano: atraparon a un bot en otro cuarto
    farScream(pan) {
      for (let i = 0; i < 3; i++) this.tone(rand(520, 900), 1.1, { type: 'sawtooth', gain: 0.035, freqEnd: rand(180, 320), pan, delay: i * 0.05 });
      this.noise(1, { freq: 2200, q: 1.2, gain: 0.12, freqEnd: 600, pan });
    },
    shriek(pan) { this.tone(rand(650, 820), 0.3, { type: 'sawtooth', freqEnd: 260, gain: 0.06, pan }); },
    shoot(pan) { this.tone(1300, 0.16, { type: 'triangle', freqEnd: 480, gain: 0.05, pan }); },
    coin() { this.tone(1500, 0.06, { type: 'square', gain: 0.025 }); this.tone(2000, 0.08, { type: 'square', gain: 0.02, delay: 0.05 }); },
    build() { this.tone(520, 0.12, { type: 'triangle', gain: 0.12 }); this.tone(780, 0.16, { type: 'triangle', gain: 0.12, delay: 0.1 }); },
    deny() { this.tone(140, 0.18, { type: 'square', gain: 0.05 }); },
    doorClose(pan) { this.tone(110, 0.15, { type: 'square', gain: 0.07, freqEnd: 70, pan }); this.noise(0.08, { freq: 800, gain: 0.15, pan }); },
    breakDoor(pan) {
      this.noise(0.9, { type: 'lowpass', freq: 1800, gain: 0.8, freqEnd: 150, pan });
      this.tone(60, 0.9, { freqEnd: 28, gain: 0.7 });
    },
    lightsOut() {
      this.noise(0.15, { freq: 900, gain: 0.4 });
      this.tone(140, 1.8, { type: 'sawtooth', freqEnd: 30, gain: 0.15 });
    },
    bell() {
      this.tone(196, 3, { gain: 0.12, attack: 0.01 });
      this.tone(233, 3, { gain: 0.06, attack: 0.01 });
      this.tone(392.5, 2, { gain: 0.04 });
    },
    whoosh(pan) { this.noise(0.6, { freq: 400, q: 0.7, gain: 0.25, freqEnd: 2000, pan, attack: 0.2 }); },
    dawn() { [262, 330, 392, 523].forEach((f, i) => this.tone(f, 3, { gain: 0.08, delay: i * 0.15, attack: 0.3 })); },
    tick() { this.tone(900, 0.04, { type: 'square', gain: 0.02 }); },
    zap(pan) { this.noise(0.18, { freq: 3500, q: 3, gain: 0.12, pan }); this.tone(220, 0.15, { type: 'sawtooth', freqEnd: 90, gain: 0.06, pan }); },
    boom(pan) { this.noise(0.5, { type: 'lowpass', freq: 1200, gain: 0.5, freqEnd: 120, pan }); this.tone(70, 0.4, { freqEnd: 35, gain: 0.4, pan }); },
    chime(pan) { [1320, 1760, 2640].forEach((f, i) => this.tone(f, 0.8, { gain: 0.05, delay: i * 0.06, pan })); },
  };

  // Estado de la red (ver la sección "en línea"). role: off | host | client.
  const NET = { role: 'off', quietN: 0, events: [] };
  // En línea, el anfitrión reenvía a los invitados cada sonido de la partida (solo la llamada de afuera,
  // no las internas como tone/noise dentro de knock). Lo que suena solo para uno va dentro de quiet().
  {
    const LOCAL_ONLY = ['init', 'applyOutputs', 'out', 'startDrone', 'heartbeat'];
    let depth = 0;
    for (const k of Object.keys(SFX)) {
      const f = SFX[k];
      if (typeof f !== 'function' || LOCAL_ONLY.includes(k)) continue;
      SFX[k] = function (...a) {
        if (depth === 0 && NET.role === 'host' && !NET.quietN) NET.events.push(['s', k, a]);
        depth++;
        try { return f.apply(this, a); } finally { depth--; }
      };
    }
  }
  function quiet(fn) { NET.quietN++; try { return fn(); } finally { NET.quietN--; } }

  // ---------------------------------------------------------------- entrada
  const keys = new Set();
  const pressed = new Set();
  const PREVENT = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'];
  const isUiTarget = (e) => e.target && e.target.closest && e.target.closest('#audioPanel, #audioBtn, #lobby');
  addEventListener('keydown', (e) => {
    if (isUiTarget(e)) return; // el panel de audio usa su propio teclado
    if (PREVENT.includes(e.code)) e.preventDefault();
    SFX.init();
    if (!keys.has(e.code)) { pressed.add(e.code); onKey(e.code); }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); if (state === 'play') state = 'paused'; });
  // ---- mouse y dedos (pointer events): clic en menús; en partida, arrastrar mueve la cámara,
  // rueda o pellizco hacen zoom, doble clic / doble toque vuelve a seguir al jugador.
  canvas.style.touchAction = 'none';
  const pointers = new Map();          // pointerId -> { x, y } en coordenadas de pantalla (canvas)
  let gesture = null, lastTap = -1e9;
  const canvasPt = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const inGame = () => state === 'play' || state === 'paused';
  function zoomAt(sx, sy, factor) {
    const before = toWorld(sx, sy);
    cam.z = clamp(cam.z * factor, ZOOM_MIN, ZOOM_MAX);
    cam.zUser = cam.z;
    if (cam.free) { const after = toWorld(sx, sy); cam.x += before.x - after.x; cam.y += before.y - after.y; }
    clampCam();
  }
  function followCam() { cam.free = false; }
  const capture = (e) => { try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* puntero sintético o ya liberado */ } };
  const pauseButtons = () => [
    { k: 'resume', x: W / 2 - 170, y: H / 2 + 10, w: 340, h: 70, text: 'Continuar' },
    { k: 'menu', x: W / 2 - 170, y: H / 2 + 100, w: 340, h: 70, text: 'Menú principal' },
  ];
  canvas.addEventListener('pointerdown', (e) => {
    SFX.init();
    if (e.pointerType === 'touch') touchMode = true;
    const pt = canvasPt(e);
    if (state === 'menu') {
      for (const b of menuButtons) {
        if (!inRectPt(pt, b)) continue;
        if (b.bots) { cycleBots(); SFX.init(); SFX.tick(); } else if (b.night) { cycleNight(); SFX.init(); SFX.tick(); }
        else { if (e.pointerType === 'touch') goFullscreen(); if (b.n === 3) lobbyShow(true); else startGame(b.n); }
      }
      return;
    }
    if (state === 'lobby') return;
    if (state === 'over' || state === 'win') { playAgain(); return; }
    if (state === 'paused') {
      for (const b of pauseButtons()) if (inRectPt(pt, b)) { if (b.k === 'resume') state = 'play'; else toMenu(); return; }
    }
    if (!inGame()) return;
    // controles en pantalla (solo en modo táctil): joystick, acción y pausa
    if (touchMode && state === 'play') {
      const s = stickPos(), a = actPos();
      if (!touch.stick && dist(pt.x, pt.y, s.x, s.y) < s.r * 1.7) { touch.stick = { id: e.pointerId, x: pt.x, y: pt.y }; capture(e); return; }
      if (dist(pt.x, pt.y, a.x, a.y) < a.r * 1.3) { touch.actQueued = true; touch.actId = e.pointerId; touch.walk = null; return; }
      if (inRectPt(pt, pauseRect())) { state = 'paused'; return; }
      if (canFullscreen() && inRectPt(pt, fsRect())) { toggleFullscreen(); return; }
    }
    // toque dentro del menú de construcción del jugador
    const tp = touchPlayer();
    if (state === 'play' && tp && tp.alive && tp.menu && menuTap(tp, pt)) return;
    capture(e);
    pointers.set(e.pointerId, pt);
    const ps = [...pointers.values()];
    if (ps.length === 1) gesture = { kind: 'tap', start: pt, last: pt, moved: false };
    else if (ps.length === 2) {
      gesture = { kind: 'pinch', d: Math.max(1, dist(ps[0].x, ps[0].y, ps[1].x, ps[1].y)), mid: { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 } };
      cam.free = true;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (touch.stick && e.pointerId === touch.stick.id) {
      // el pulgar puede salirse del círculo: se limita al borde
      const s = stickPos(), pt = canvasPt(e), d = dist(pt.x, pt.y, s.x, s.y), k = d > s.r ? s.r / d : 1;
      touch.stick.x = s.x + (pt.x - s.x) * k; touch.stick.y = s.y + (pt.y - s.y) * k;
      return;
    }
    if (!pointers.has(e.pointerId) || !gesture) return;
    const pt = canvasPt(e);
    pointers.set(e.pointerId, pt);
    if (gesture.kind === 'tap' || gesture.kind === 'drag') {
      const slop = e.pointerType === 'touch' ? 14 : 8;
      if (gesture.kind === 'tap' && dist(pt.x, pt.y, gesture.start.x, gesture.start.y) > slop) { gesture.kind = 'drag'; cam.free = true; }
      if (gesture.kind === 'drag') {
        cam.x -= (pt.x - gesture.last.x) / cam.z; cam.y -= (pt.y - gesture.last.y) / cam.z;
        clampCam();
      }
      gesture.last = pt;
    } else if (gesture.kind === 'pinch' && pointers.size >= 2) {
      const ps = [...pointers.values()];
      const d = Math.max(1, dist(ps[0].x, ps[0].y, ps[1].x, ps[1].y));
      const mid = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 };
      cam.x -= (mid.x - gesture.mid.x) / cam.z; cam.y -= (mid.y - gesture.mid.y) / cam.z;
      zoomAt(mid.x, mid.y, d / gesture.d);
      gesture.d = d; gesture.mid = mid;
    }
  });
  function pointerEnd(e) {
    if (touch.stick && e.pointerId === touch.stick.id) { touch.stick = null; return; }
    if (e.pointerId === touch.actId) { touch.actId = null; return; }
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (gesture && gesture.kind === 'tap' && pointers.size === 0 && e.type === 'pointerup') {
      const now = performance.now();
      if (now - lastTap < 320) { followCam(); lastTap = -1e9; } // doble toque: volver al jugador
      else { lastTap = now; tapWorld(gesture.start); }     // toque simple: caminar hasta ahí
    }
    if (pointers.size === 0) gesture = null;
    else if (pointers.size === 1) { const p = [...pointers.values()][0]; gesture = { kind: 'drag', start: p, last: p, moved: true }; }
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('wheel', (e) => {
    if (!inGame()) return;
    e.preventDefault();
    const pt = canvasPt(e);
    zoomAt(pt.x, pt.y, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  // Cámara en modo seguir: centra a los jugadores vivos (en 2J encuadra a ambos). snap = sin suavizado.
  function updateCamera(dt, snap = false) {
    if (!G) return;
    if (!cam.free) {
      // los de este aparato; si ya los atraparon, se mira a los demás que siguen vivos
      const mine = G.humans.filter((p) => p.alive && p.local), alive = G.humans.filter((p) => p.alive);
      const list = mine.length ? mine : alive.length ? alive : G.humans;
      if (!list.length) return;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of list) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const fit = Math.min((W - 260) / Math.max(1, x1 - x0), (H - 220) / Math.max(1, y1 - y0));
      const tz = clamp(Math.min(cam.zUser, fit), ZOOM_MIN, ZOOM_MAX);
      const tx = (x0 + x1) / 2, ty = (y0 + y1) / 2, k = snap ? 1 : Math.min(1, dt * 5);
      cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k; cam.z += (tz - cam.z) * k;
    }
    clampCam();
  }

  const CONTROLS_1P = {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    act: ['KeyE', 'Space', 'Enter'], label: 'E',
  };
  const CONTROLS_P1 = { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], act: ['KeyE', 'Space'], label: 'E' };
  const CONTROLS_P2 = {
    up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    act: ['Enter', 'NumpadEnter', 'Numpad0', 'ShiftRight'], label: 'Enter',
  };
  const anyKey = (list) => list.some((k) => keys.has(k));
  const anyPressed = (list) => list.some((k) => pressed.has(k));

  function readKeyboard(p) {
    const c = p.ctrl;
    p.input.dx = (anyKey(c.right) ? 1 : 0) - (anyKey(c.left) ? 1 : 0);
    p.input.dy = (anyKey(c.down) ? 1 : 0) - (anyKey(c.up) ? 1 : 0);
    p.input.act = anyPressed(c.act);
  }

  // ---- controles táctiles y clic para caminar. Igual que el teclado, solo llenan p.input = { dx, dy, act }:
  // el juego (y más adelante la red) no distingue de dónde vino la entrada.
  // Modo táctil: muestra joystick y botón. Empieza activo en celulares/tabletas y se activa con el primer toque de dedo.
  let touchMode = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const touch = {
    stick: null,                      // { id, x, y }: dedo sobre el joystick
    actId: null, actQueued: false,    // botón de acción
    queue: [],                        // cuadros de entrada pendientes (toques en el menú -> flechas y acción)
    walk: null,                       // { path: [{x, y}], best, stuck, act }: caminar hasta una casilla tocada
  };
  const stickPos = () => ({ x: portrait ? 150 : 150, y: H - (portrait ? 200 : 150), r: 78 });
  const actPos = () => ({ x: W - (portrait ? 140 : 150), y: H - (portrait ? 200 : 150), r: 62 });
  const pauseRect = () => ({ x: W - 62, y: HUD_H + 8, w: 50, h: 50 });
  const fsRect = () => ({ x: W - 122, y: HUD_H + 8, w: 50, h: 50 });  // pantalla completa (si el navegador la permite)
  const canFullscreen = () => !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
  const inRectPt = (pt, r) => pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;
  const touchPlayer = () => (G ? G.players.find((p) => p.local) || null : null);

  function applyTouch(p) {
    if (p !== touchPlayer()) return;
    const inp = p.input;
    if (touch.queue.length) { const f = touch.queue.shift(); inp.dx = f.dx || 0; inp.dy = f.dy || 0; inp.act = !!f.act; return; }
    const keyboardMoving = inp.dx || inp.dy;
    if (touch.stick) {
      const s = stickPos(), dx = (touch.stick.x - s.x) / s.r, dy = (touch.stick.y - s.y) / s.r;
      inp.dx = Math.abs(dx) > 0.3 ? clamp(dx, -1, 1) : 0;
      inp.dy = Math.abs(dy) > 0.3 ? clamp(dy, -1, 1) : 0;
      touch.walk = null;
    } else if (keyboardMoving) touch.walk = null;
    else if (touch.walk && !p.menu) {
      const r = stepWalk(p, touch.walk, inp);
      if (r) touch.walk = null;
    }
    if (touch.actQueued) { inp.act = true; touch.actQueued = false; }
  }

  // Un paso siguiendo un camino de findPath: llena inp.dx/dy. Devuelve 'done' al llegar, 'stuck' si se atascó, o null.
  function stepWalk(p, w, inp) {
    const wp = w.path[0], d = dist(p.x, p.y, wp.x, wp.y);
    if (d < 8) {
      w.path.shift(); w.best = Infinity; w.stuck = 0;
      if (!w.path.length) { if (w.act) inp.act = true; return 'done'; }
      return null;
    }
    inp.dx = (wp.x - p.x) / d; inp.dy = (wp.y - p.y) / d;
    if (d < w.best - 0.5) { w.best = d; w.stuck = 0; } else if ((w.stuck += 1 / 60) > 1.2) return 'stuck';
    return null;
  }

  // Camino por casillas (BFS en 4 direcciones) desde el jugador hasta (tx, ty). Respeta puertas cerradas.
  function findPath(p, tx, ty) {
    const sx = Math.floor(p.x / T), sy = Math.floor(p.y / T);
    if (isSolid(tx, ty)) return null;
    const prev = new Int32Array(COLS * ROWS).fill(-1), start = sy * COLS + sx, goal = ty * COLS + tx;
    const q = [start]; prev[start] = start;
    for (let i = 0; i < q.length && prev[goal] < 0; i++) {
      const c = q[i], cx = c % COLS, cy = (c - cx) / COLS;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy, n = ny * COLS + nx;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || prev[n] >= 0 || isSolid(nx, ny)) continue;
        prev[n] = c; q.push(n);
      }
    }
    if (prev[goal] < 0) return null;
    const path = [];
    for (let c = goal; c !== start; c = prev[c]) path.push({ x: (c % COLS) * T + T / 2, y: Math.floor(c / COLS) * T + T / 2 });
    return path.reverse();
  }

  // Tocar o hacer clic en el mapa: caminar hasta esa casilla; en la propia casilla, hacer la acción.
  function tapWorld(pt) {
    const p = touchPlayer();
    if (!p || !p.alive || state !== 'play') return;
    if (p.menu) { menuTapOutside(p); return; }
    const w = toWorld(pt.x, pt.y), tx = Math.floor(w.x / T), ty = Math.floor(w.y / T);
    const here = tileOf(p);
    if (tx === here.tx && ty === here.ty) { touch.actQueued = true; return; }
    const path = findPath(p, tx, ty);
    if (!path) { if (!isSolid(tx, ty)) addFloat(w.x, w.y, 'No hay camino', '#ff8080'); return; }
    touch.walk = { path, best: Infinity, stuck: 0, act: false };
    burst(tx * T + T / 2, ty * T + T / 2, 6, 'rgba(125,224,143,0.8)', 60, 3);
  }

  // Toques en el menú de construcción -> secuencia de flechas y acción (la misma que haría el teclado).
  function queueMenu(p, cat, sel, confirm) { touch.queue = menuFrames(p, cat, sel, confirm); }
  function menuFrames(p, cat, sel, confirm) {
    const m = p.menu, q = [], nc = CATS.length;
    const dc = (cat - m.cat + nc) % nc;
    for (let i = 0; i < dc; i++) q.push({ dx: 1 }, {});
    const n = CAT_ITEMS[cat].length + 1, cur = dc ? 0 : m.sel;
    if (sel != null) {
      const ds = (sel - cur + n) % n;
      if (ds <= n / 2) for (let i = 0; i < ds; i++) q.push({ dy: 1 }, {});
      else for (let i = 0; i < n - ds; i++) q.push({ dy: -1 }, {});
    }
    if (confirm) q.push({ act: true }, {});
    return q;
  }
  function menuTapOutside(p) { queueMenu(p, p.menu.cat, CAT_ITEMS[p.menu.cat].length, true); } // ir a "Salir"
  function menuTap(p, pt) {
    const L = menuLayout(p), m = p.menu;
    if (!inRectPt(pt, { x: L.mx, y: L.my, w: L.MW, h: L.MH })) return false;
    const lx = (pt.x - L.mx) / L.s, ly = (pt.y - L.my) / L.s; // coordenadas locales del menú
    if (ly >= 46 && ly <= 76) {
      const c = clamp(Math.floor((lx - 10) / L.twu), 0, CATS.length - 1);
      if (c !== m.cat) queueMenu(p, c, null, false);
      return true;
    }
    const i = Math.floor((ly - 80) / L.rh), list = CAT_ITEMS[m.cat];
    if (i >= 0 && i <= list.length) {
      // primer toque elige (y muestra la descripción); tocar la fila ya elegida construye. "Salir" cierra de una vez.
      queueMenu(p, m.cat, i, i === m.sel || i === list.length);
    }
    return true;
  }

  // ---------------------------------------------------------------- estado global
  let state = 'menu';   // menu | play | paused | jumpscare | over | win
  let mode = 1;
  let G = null;
  let clock = 0;
  let menuButtons = [];
  const BOTS_MAX = 6;
  let botCount = 3;
  try { const v = parseInt(localStorage.getItem('pab-bots'), 10); if (v >= 0 && v <= BOTS_MAX) botCount = v; } catch (e) { /* sin almacenamiento */ }
  function cycleBots() {
    botCount = (botCount + 1) % (BOTS_MAX + 1);
    try { localStorage.setItem('pab-bots', String(botCount)); } catch (e) { /* sin almacenamiento */ }
  }
  // Noches: nightMax = la última desbloqueada en este aparato; nightSel = la que se va a jugar.
  let nightMax = 1, nightSel = 1;
  try {
    nightMax = clamp(parseInt(localStorage.getItem('pab-noche-max'), 10) || 1, 1, NIGHTS.length);
    nightSel = clamp(parseInt(localStorage.getItem('pab-noche'), 10) || nightMax, 1, nightMax);
  } catch (e) { /* sin almacenamiento */ }
  function setNight(n) {
    nightSel = clamp(n, 1, NIGHTS.length);
    nightMax = Math.max(nightMax, nightSel);
    try { localStorage.setItem('pab-noche', String(nightSel)); localStorage.setItem('pab-noche-max', String(nightMax)); } catch (e) { /* sin almacenamiento */ }
  }
  const cycleNight = () => setNight(nightSel % nightMax + 1);

  // Pantalla completa: en el celular esconde la barra de la dirección. Se pide al tocar "jugar" (necesita un toque)
  // y con el botón de las esquinas o la tecla F. En iPhone no existe: ahí sirve "Agregar a inicio" (ver index.html).
  const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function goFullscreen() {
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req || isFullscreen()) return;
    try { const pr = req.call(el, { navigationUI: 'hide' }); if (pr && pr.catch) pr.catch(() => {}); } catch (e) { /* el navegador no lo permite */ }
  }
  function toggleFullscreen() {
    if (!isFullscreen()) { goFullscreen(); return; }
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try { const pr = exit && exit.call(document); if (pr && pr.catch) pr.catch(() => {}); } catch (e) { /* ya salió */ }
  }

  // Orientación: horizontal 1280x720; si la ventana es más alta que ancha (celular vertical), 720x1280.
  function setViewport() {
    const wasPortrait = portrait;
    portrait = innerHeight > innerWidth;
    W = portrait ? 720 : 1280; H = portrait ? 1280 : 720; HUD_H = portrait ? 60 : 34;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    canvas.style.aspectRatio = `${W} / ${H}`;
    canvas.style.width = portrait ? 'min(100vw, 56.25vh)' : 'min(100vw, 177.78vh)';
    ZOOM_MIN = Math.min(W / MAP_W, H / MAP_H);
    if (portrait !== wasPortrait) cam.zUser = portrait ? 1.3 : 1; // vertical: un poco más cerca, el mapa llena el ancho
    vignette = makeVignette();
    const labels = ['1 · Un jugador', '2 · Dos jugadores', '3 · En línea'];
    menuButtons = portrait
      ? labels.map((text, i) => ({ n: i + 1, x: W / 2 - 220, y: 500 + i * 100, w: 440, h: 80, text }))
      : labels.map((text, i) => ({ n: i + 1, x: W / 2 - 405 + i * 275, y: 400, w: 260, h: 70, text }));
    menuButtons.push(portrait ? { bots: true, x: W / 2 - 220, y: 800, w: 440, h: 64 } : { bots: true, x: W / 2 - 405, y: 488, w: 395, h: 46 });
    menuButtons.push(portrait ? { night: true, x: W / 2 - 220, y: 880, w: 440, h: 64 } : { night: true, x: W / 2 + 10, y: 488, w: 395, h: 46 });
    if (G) clampCam();
  }
  addEventListener('resize', setViewport);

  // ---------------------------------------------------------------- mapa
  // PLANO del pabellón, en casillas. Rectángulos [x0, y0, x1, y1] con los bordes incluidos.
  // Tres franjas de cuartos separadas por dos pasillos horizontales y cruzadas por dos verticales.
  // Cada cuarto es una unión de rectángulos (menos `cut`) y tiene una sola puerta en un muro que da al pasillo.
  // Hay cuartos en L, en U, largos y angostos, y grupos pegados pared con pared para apoyarse entre vecinos.
  // La cama se pone sola en el fondo (lo más lejos de la puerta).
  const HALLS = [[1, 8, 42, 9], [1, 17, 42, 18], [14, 1, 15, 25], [28, 1, 29, 25]];
  const STAIRS = [0, 8, 0, 9];                       // guarida del espectro (solo él puede entrar)
  const LAIR = { x: 12, y: 9 * T };                  // de donde sale y adonde huye
  const SPAWN = { x: 21.5 * T, y: 9 * T };           // donde aparecen las personas
  const LAMP_TILES = [[7, 8], [21, 8], [36, 9], [7, 18], [22, 17], [36, 18], [14, 4], [29, 4], [14, 13], [29, 13], [15, 22], [28, 22]];
  const ROOM_DEFS = [
    // franja de arriba (puertas hacia abajo o hacia el pasillo vertical)
    { rects: [[1, 1, 4, 6]], cut: [[3, 1, 4, 2]], door: [2, 7] },
    { rects: [[6, 1, 8, 6]], door: [7, 7] },
    { rects: [[10, 1, 12, 6]], door: [13, 2] },
    { rects: [[17, 1, 22, 3], [17, 4, 19, 6]], door: [18, 7] },
    { rects: [[24, 1, 26, 4], [21, 5, 26, 6]], door: [25, 7] },
    { rects: [[31, 1, 36, 2], [31, 3, 32, 6]], door: [30, 4] },
    { rects: [[34, 4, 37, 6]], door: [35, 7] },
    { rects: [[39, 1, 42, 6]], door: [40, 7] },
    // franja del medio
    { rects: [[1, 11, 5, 15]], door: [3, 10] },
    { rects: [[7, 11, 12, 12]], door: [9, 10] },
    { rects: [[7, 14, 12, 15]], door: [9, 16] },
    { rects: [[17, 11, 19, 15], [20, 14, 21, 15]], door: [18, 10] },
    { rects: [[23, 11, 26, 15]], door: [25, 16] },
    { rects: [[31, 11, 35, 12], [31, 13, 32, 15]], door: [30, 13] },
    { rects: [[37, 11, 42, 15]], cut: [[37, 11, 38, 12]], door: [40, 16] },
    // franja de abajo
    { rects: [[1, 20, 12, 21]], door: [4, 19] },
    { rects: [[5, 23, 12, 25]], door: [13, 24] },
    { rects: [[17, 20, 20, 25]], door: [18, 19] },
    { rects: [[22, 20, 26, 21], [24, 22, 26, 25]], door: [23, 19] },
    { rects: [[31, 20, 34, 25]], door: [32, 19] },
    { rects: [[36, 20, 42, 21], [40, 22, 42, 25]], door: [39, 19] },
  ];
  const DIRS4 = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  const inRc = (rc, x, y) => x >= rc[0] && x <= rc[2] && y >= rc[1] && y <= rc[3];
  const rcPx = (rc) => ({ x: rc[0] * T, y: rc[1] * T, w: (rc[2] - rc[0] + 1) * T, h: (rc[3] - rc[1] + 1) * T });
  const HALL_PX = HALLS.map(rcPx);

  // grid: 0 pasillo, 1 muro, 2 cuarto, 3 puerta, 4 escaleras. roomOf: índice del cuarto de cada casilla (o -1).
  function buildMap() {
    const grid = [];
    for (let y = 0; y < ROWS; y++) grid.push(new Array(COLS).fill(1));
    const paint = (rc, v) => { for (let y = rc[1]; y <= rc[3]; y++) for (let x = rc[0]; x <= rc[2]; x++) grid[y][x] = v; };
    HALLS.forEach((h) => paint(h, 0));
    paint(STAIRS, 4);
    const roomOf = new Int16Array(COLS * ROWS).fill(-1);
    const rooms = [], doorMap = {};
    ROOM_DEFS.forEach((def, idx) => {
      const cells = [];
      for (const rc of def.rects) for (let y = rc[1]; y <= rc[3]; y++) for (let x = rc[0]; x <= rc[2]; x++) {
        if ((def.cut || []).some((c) => inRc(c, x, y)) || roomOf[y * COLS + x] === idx) continue;
        grid[y][x] = 2; roomOf[y * COLS + x] = idx; cells.push({ tx: x, ty: y, rd: 0 });
      }
      const [dtx, dty] = def.door;
      grid[dty][dtx] = 3;
      // dir: de la puerta hacia el pasillo
      const out = DIRS4.find(([dx, dy]) => roomOf[(dty - dy) * COLS + dtx - dx] === idx && grid[dty + dy][dtx + dx] === 0);
      if (!out) throw new Error('Puerta mal puesta en el cuarto ' + (101 + idx));
      const entry = { tx: dtx - out[0], ty: dty - out[1] };
      // distancia (en pasos) de cada casilla a la entrada
      const cellAt = (x, y) => cells.find((c) => c.tx === x && c.ty === y);
      const seen = new Set([cellAt(entry.tx, entry.ty)]), q = [...seen];
      for (let i = 0; i < q.length; i++) for (const [dx, dy] of DIRS4) {
        const n = cellAt(q[i].tx + dx, q[i].ty + dy);
        if (n && !seen.has(n)) { n.rd = q[i].rd + 1; seen.add(n); q.push(n); }
      }
      // cama (2 casillas en horizontal): el par más lejano de la puerta
      let bed = null;
      for (const c of cells) {
        const n = cellAt(c.tx + 1, c.ty);
        if (n && (!bed || Math.min(c.rd, n.rd) > bed.score)) bed = { tx: c.tx, ty: c.ty, score: Math.min(c.rd, n.rd) };
      }
      if (!bed) throw new Error('No cabe la cama en el cuarto ' + (101 + idx));
      // franjas horizontales del cuarto, en píxeles (para recortar las luces)
      const rects = [];
      for (const c of [...cells].sort((a, b) => a.ty - b.ty || a.tx - b.tx)) {
        const last = rects[rects.length - 1];
        if (last && last.ty === c.ty && last.tx1 === c.tx - 1) last.tx1 = c.tx;
        else rects.push({ tx: c.tx, ty: c.ty, tx1: c.tx });
      }
      const r = {
        idx, label: String(101 + idx), cells,
        x0: Math.min(...cells.map((c) => c.tx)), x1: Math.max(...cells.map((c) => c.tx)),
        y0: Math.min(...cells.map((c) => c.ty)), y1: Math.max(...cells.map((c) => c.ty)),
        rects: rects.map((s) => ({ x: s.tx * T, y: s.ty * T, w: (s.tx1 - s.tx + 1) * T, h: T })),
        dir: { x: out[0], y: out[1] },
        door: { tx: dtx, ty: dty, level: 1, maxHp: DOOR_HP[0], hp: DOOR_HP[0], closed: false, broken: false, shake: 0, flash: 0 },
        bed: { tx: bed.tx, ty: bed.ty, level: 1 },
        entry,                                   // casilla junto a la puerta: no se construye en ella
        items: [],                               // objetos construidos: { k, tx, ty, level, owner, ... }
        front: { x: (dtx + out[0]) * T + T / 2, y: (dty + out[1]) * T + T / 2 },
        doorPt: { x: dtx * T + T / 2, y: dty * T + T / 2 },
      };
      // casillas para construir, de la más cercana a la puerta a la más lejana (los bots las usan en ese orden);
      // a igual distancia, primero las de los costados de la entrada
      r.slots = cells.filter((c) => canBuildOn(r, c.tx, c.ty, roomOf))
        .sort((a, b) => a.rd - b.rd || (Math.abs(b.tx - entry.tx) + Math.abs(b.ty - entry.ty)) - (Math.abs(a.tx - entry.tx) + Math.abs(a.ty - entry.ty)) || a.tx - b.tx || a.ty - b.ty)
        .map((c) => ({ tx: c.tx, ty: c.ty }));
      doorMap[dtx + ',' + dty] = r;
      rooms.push(r);
    });
    const lamps = LAMP_TILES.map(([x, y]) => ({ x: x * T + T / 2, y: y * T + T / 2, on: 1, t: 0, dead: false }));
    return { grid, rooms, doorMap, roomOf, lamps };
  }

  function isSolid(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
    const v = G.grid[ty][tx];
    if (v === 1 || v === 4) return true;
    if (v === 3) { const d = G.doorMap[tx + ',' + ty].door; return d.closed && !d.broken; }
    return false;
  }
  function circleHits(x, y, r) {
    for (let ty = Math.floor((y - r) / T); ty <= Math.floor((y + r) / T); ty++) {
      for (let tx = Math.floor((x - r) / T); tx <= Math.floor((x + r) / T); tx++) {
        if (!isSolid(tx, ty)) continue;
        const nx = clamp(x, tx * T, tx * T + T), ny = clamp(y, ty * T, ty * T + T);
        if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
      }
    }
    return false;
  }
  function roomAt(x, y) {
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return -1;
    return G.roomOf[ty * COLS + tx];
  }
  const bedRect = (r) => ({ x: r.bed.tx * T, y: r.bed.ty * T, w: 2 * T, h: T });
  const inRect = (x, y, b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  const roomHasAlive = (r) => G.players.some((p) => p.alive && p.room === r.idx);
  function playerOnTile(tx, ty) {
    return G.players.some((p) => {
      if (!p.alive) return false;
      const nx = clamp(p.x, tx * T, tx * T + T), ny = clamp(p.y, ty * T, ty * T + T);
      return (p.x - nx) ** 2 + (p.y - ny) ** 2 < PR * PR;
    });
  }

  // ---------------------------------------------------------------- nueva partida
  const PLAYER_COLORS = ['#6fa8ff', '#7dff9a', '#ffb36b', '#ff8ad8'];
  // local: lo controla este aparato (teclado/táctil). remote: lo controla un invitado por la red (solo en el anfitrión).
  function makePlayer(id, x, y, color, ctrl) {
    const lookIdx = (id - 1) % LOOKS.length;
    return {
      id, x, y, color, ctrl, lookIdx, look: LOOKS[lookIdx], coins: 0, energy: 0, alive: true, room: -1, onBed: false, face: Math.PI,
      walk: 0, coinAcc: 0, zzz: 0, prompt: null, menu: null, input: { dx: 0, dy: 0, act: false }, prevIn: { dx: 0, dy: 0 },
      local: true, remote: false, moving: false,
    };
  }

  // Mundo vacío (mapa, espectro, listas). Lo usan la partida local, el anfitrión y el invitado.
  // i = número de espectro (0, 1, 2): cada uno se ve un poco distinto y llega a su hora (NIGHTS[].ghosts).
  function makeGhost(i, night) {
    const N = NIGHTS[night - 1], hp = Math.round(140 * N.hp);
    return {
      i, comeAt: N.ghosts[i] || 0, x: LAIR.x, y: LAIR.y, state: 'waiting', hp, maxHp: hp, level: 1, dmg: 9 * N.dmg, alpha: 0,
      targetRoom: -1, targetPlayer: null, route: [], timer: 0, hitCd: 0, flash: 0, retarget: 0, t: i * 1.3, ambushHour: -1,
      stun: 0, slowMul: 1,
    };
  }
  // Mundo vacío (mapa, espectros, listas). Lo usan la partida local, el anfitrión y el invitado.
  function newWorld(night = 1) {
    const m = buildMap(), N = NIGHTS[night - 1];
    const ghosts = N.ghosts.map((_, i) => makeGhost(i, night));
    return {
      grid: m.grid, rooms: m.rooms, doorMap: m.doorMap, roomOf: m.roomOf, lamps: m.lamps,
      night, players: [], phase: 'prep', prepT: N.prep, nightT: 0, hour: 0,
      ghosts, ghost: ghosts[0], // ghost: el primero (lo leen las pruebas)
      shots: [], bolts: [], parts: [], floats: [], msgs: [],
      shake: 0, flickerT: 0, lightMul: 1, scareT: rand(18, 26), shadow: null,
      danger: 0, hbT: 0, js: null, stats: { caught: 0 }, result: null, overT: 0, online: false,
    };
  }

  // Lo común al empezar en cualquier aparato: fondo, cámara, controles táctiles y consejos.
  function enterWorld() {
    G.humans = G.players.filter((p) => !p.bot);
    G.bg = renderBackground();
    cam.free = false; updateCamera(1, true);
    touch.queue = []; touch.walk = null; touch.stick = null; touch.actQueued = false;
    quiet(() => {
      msg('Elige un cuarto y acuéstate en la cama para ganar oro.', 6);
      msg('Párate en una casilla libre del cuarto y presiona E para construir.', 6, 6);
      msg('Arrastra para mirar el pabellón. Rueda o pellizco: zoom. C o doble clic: volver.', 6, 12);
      msg('Cuando entras, la puerta se cierra detrás de ti...', 6, 3);
    });
    state = 'play';
  }

  // n = personas en este aparato (1 o 2). net = lista de personas de la sala en línea (solo el anfitrión).
  function startGame(n, net = null) {
    mode = n;
    SFX.init(); SFX.startDrone(); SFX.drone(0.035);
    G = newWorld(nightSel);
    if (net) {
      G.online = true;
      net.forEach((h, i) => {
        const p = makePlayer(h.id, SPAWN.x + (i % 2 ? 18 : -18), SPAWN.y - 26 + i * 18, PLAYER_COLORS[h.id - 1], CONTROLS_1P);
        p.local = !h.conn; p.remote = !!h.conn; p.conn = h.conn || null;
        G.players.push(p);
      });
    } else if (n === 1) {
      G.players.push(makePlayer(1, SPAWN.x, SPAWN.y, PLAYER_COLORS[0], CONTROLS_1P));
    } else {
      G.players.push(makePlayer(1, SPAWN.x, SPAWN.y - 20, PLAYER_COLORS[0], CONTROLS_P1));
      G.players.push(makePlayer(2, SPAWN.x, SPAWN.y + 20, PLAYER_COLORS[1], CONTROLS_P2));
    }
    const nh = Math.max(...G.players.map((p) => p.id));
    for (let i = 0; i < botCount; i++) G.players.push(makeBot(nh + 1 + i, i)); // ids después de la última persona
    enterWorld();
  }

  // Mensajes, textos flotantes y partículas: en línea el anfitrión también los manda a los invitados.
  const shareFx = () => NET.role === 'host' && !NET.quietN;
  function msg(text, dur = 3.5, delay = 0) {
    G.msgs.push({ text, t: -delay, dur });
    if (shareFx()) NET.events.push(['m', text, dur, delay]);
  }
  function addFloat(x, y, text, color = '#ffe08a') {
    G.floats.push({ x, y, text, color, t: 0 });
    if (shareFx()) NET.events.push(['f', Math.round(x), Math.round(y), text, color]);
  }
  function burst(x, y, n, color, speed = 120, size = 3) {
    if (shareFx()) NET.events.push(['b', Math.round(x), Math.round(y), n, color, speed, size]);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), s = rand(speed * 0.3, speed);
      G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.9), max: 0.9, color, size: rand(size * 0.5, size) });
    }
  }

  // ---------------------------------------------------------------- jugadores
  // ---- precios en oro y energía
  const canPay = (p, c) => p.coins >= (c.o || 0) && p.energy >= (c.e || 0);
  function pay(p, c) { p.coins -= c.o || 0; p.energy -= c.e || 0; }
  const costText = (c) => `${c.o || 0}` + (c.e ? ` + ${c.e}⚡` : '');
  function denyFloat(p, c) { addFloat(p.x, p.y - 44, p.coins < (c.o || 0) ? 'Falta oro' : 'Falta energía', '#ff8080'); }

  // ---- casillas de construcción
  const tileOf = (p) => ({ tx: Math.floor(p.x / T), ty: Math.floor(p.y / T) });
  const itemAt = (r, tx, ty) => r.items.find((it) => it.tx === tx && it.ty === ty) || null;
  function canBuildOn(r, tx, ty, roomOf = G.roomOf) {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS || roomOf[ty * COLS + tx] !== r.idx) return false;
    if (ty === r.bed.ty && (tx === r.bed.tx || tx === r.bed.tx + 1)) return false;
    if (tx === r.entry.tx && ty === r.entry.ty) return false;
    return true;
  }
  function placeItem(p, r, tx, ty, k) {
    r.items.push({ k, tx, ty, level: 1, owner: p.id, cd: 0, pulse: 0, acc: 0, rearm: 0 });
    addFloat(tx * T + T / 2, ty * T, ITEMS[k].name);
  }

  // Lo que hace E según dónde está el jugador. Con cost: se paga y se llama fn. Con open: abre el menú.
  function getInteraction(p) {
    const r = p.room >= 0 ? G.rooms[p.room] : null;
    const doorRoom = r || G.rooms.find((R) => dist(p.x, p.y, R.doorPt.x, R.doorPt.y) < 50); // en el marco o justo afuera
    if (!doorRoom) return null;
    if (p.onBed) {
      const l = r.bed.level;
      if (l >= 5) return { text: 'Cama al máximo' };
      return { text: `Mejorar cama (${BED_COST[l - 1]})`, cost: { o: BED_COST[l - 1] }, fn: () => { r.bed.level++; addFloat(p.x, p.y - 30, `Cama Nv${r.bed.level}`); } };
    }
    const { tx, ty } = tileOf(p);
    const atEntry = !r || (tx === doorRoom.entry.tx && ty === doorRoom.entry.ty);
    if (atEntry) {
      const R = doorRoom, d = R.door;
      const repair = { text: `Reparar puerta (${REPAIR_COST})`, cost: { o: REPAIR_COST }, fn: () => { d.hp = Math.min(d.maxHp, d.hp + d.maxHp * 0.4); addFloat(R.doorPt.x, R.doorPt.y, '+40%', '#8f8'); } };
      if (d.broken) return { text: `Reconstruir puerta (${REBUILD_COST})`, cost: { o: REBUILD_COST }, fn: () => { d.broken = false; d.hp = Math.round(d.maxHp * 0.35); } };
      if (d.hp < d.maxHp * 0.5) return repair; // muy dañada: primero reparar (barato)
      if (d.level < 5) return { text: `Reforzar puerta (${DOOR_COST[d.level - 1]})`, cost: { o: DOOR_COST[d.level - 1] }, fn: () => { d.level++; d.maxHp = DOOR_HP[d.level - 1]; d.hp = d.maxHp; addFloat(R.doorPt.x, R.doorPt.y, `Puerta Nv${d.level}`); } };
      if (d.hp < d.maxHp) return repair;
      return { text: 'Puerta al máximo' };
    }
    const it = itemAt(r, tx, ty);
    if (it) {
      const D = ITEMS[it.k];
      if (it.level >= 3) return { text: `${D.name} al máximo` };
      const c = D.cost[it.level];
      return { text: `Mejorar ${D.name} a Nv${it.level + 1} (${costText(c)})`, cost: c, fn: () => { it.level++; addFloat(tx * T + T / 2, ty * T, `${D.name} Nv${it.level}`); } };
    }
    if (canBuildOn(r, tx, ty)) return { text: 'Construir aquí', open: { room: r.idx, tx, ty } };
    return null;
  }

  // Menú de construcción: se maneja solo con p.input (dx cambia de categoría, dy elige, act confirma).
  function menuInput(p) {
    const m = p.menu, inp = p.input, pr = p.prevIn, r = G.rooms[m.room];
    if (itemAt(r, m.tx, m.ty)) { p.menu = null; return; } // otro jugador construyó ahí
    // solo cuenta el cambio de dirección (el joystick da valores intermedios)
    const sx = Math.sign(inp.dx), sy = Math.sign(inp.dy);
    const S = (k) => sfxP(p, k); // solo suena en el aparato de esa persona
    if (sx && sx !== Math.sign(pr.dx)) { m.cat = (m.cat + sx + CATS.length) % CATS.length; m.sel = 0; S('tick'); }
    const list = CAT_ITEMS[m.cat], n = list.length + 1; // la última fila es "Salir"
    if (sy && sy !== Math.sign(pr.dy)) { m.sel = (m.sel + sy + n) % n; S('tick'); }
    if (!inp.act) return;
    if (m.sel >= list.length) { p.menu = null; S('tick'); return; }
    const k = list[m.sel], c = ITEMS[k].cost[0];
    if (!canPay(p, c)) { S('deny'); denyFloat(p, c); return; }
    pay(p, c); placeItem(p, r, m.tx, m.ty, k); S('build');
    p.lastCat = m.cat; p.menu = null;
  }

  function updatePlayer(p, dt) {
    if (!p.alive) return;
    if (p.bot) botThink(p, dt);
    else if (p.remote) netInput(p);          // lo que mandó el invitado por la red
    else { readKeyboard(p); applyTouch(p); }
    p.moving = !p.menu && !!(p.input.dx || p.input.dy);
    if (p.menu) {
      menuInput(p);
      p.prompt = null;
      p.prevIn = { dx: p.input.dx, dy: p.input.dy };
      return;
    }
    let { dx, dy } = p.input;
    const len = Math.hypot(dx, dy);
    if (len) { dx /= len; dy /= len; p.face = Math.atan2(dy, dx); p.walk += dt * 10; }
    const nx = p.x + dx * PLAYER_SPEED * dt;
    if (!circleHits(nx, p.y, PR)) p.x = nx;
    const ny = p.y + dy * PLAYER_SPEED * dt;
    if (!circleHits(p.x, ny, PR)) p.y = ny;
    p.x = clamp(p.x, PR, MAP_W - PR); p.y = clamp(p.y, PR, MAP_H - PR);
    p.room = roomAt(p.x, p.y);
    const r = p.room >= 0 ? G.rooms[p.room] : null;
    p.onBed = false;
    if (r && inRect(p.x, p.y, bedRect(r))) {
      const rate = BED_RATE[r.bed.level - 1];
      p.coins += rate * dt; p.coinAcc += rate * dt;
      if (p.coinAcc >= 5) { p.coinAcc -= 5; sfxP(p, 'coin'); }
      p.onBed = true;
      p.zzz -= dt;
      if (p.zzz <= 0) { p.zzz = 1.6; addFloat(p.x + 10, p.y - 14, 'z', '#9ab'); }
    }
    p.prompt = getInteraction(p);
    const pr = p.prompt;
    if (p.input.act && pr && pr.open) {
      p.menu = { ...pr.open, cat: p.lastCat || 0, sel: 0 };
      sfxP(p, 'tick');
    } else if (p.input.act && pr && pr.fn) {
      if (canPay(p, pr.cost)) { pay(p, pr.cost); pr.fn(); sfxP(p, 'build'); }
      else { sfxP(p, 'deny'); denyFloat(p, pr.cost); }
    }
    p.prevIn = { dx: p.input.dx, dy: p.input.dy };
  }

  // ---------------------------------------------------------------- bots
  // Los bots juegan con las mismas reglas que una persona: solo llenan p.input = { dx, dy, act }
  // (caminan por casillas, presionan acción y navegan el menú de construcción con flechas).
  // Planes por "ranura": s = índice en r.slots (casillas para construir, de la más cercana a la puerta a la más lejana).
  // En un cuarto chico puede no existir la ranura: ese paso se salta.
  const relTile = (r, s) => r.slots[s] || null;
  const BOT_PLANS = [
    // defensor: dos torretas de grapas y puerta fuerte
    [{ door: 2 }, { k: 'grapas', s: 0 }, { door: 3 }, { k: 'grapas', s: 1 }, { bed: 2 }, { door: 4 }, { bed: 3 },
      { k: 'grapas', s: 0, lv: 2 }, { k: 'grapas', s: 1, lv: 2 }, { door: 5 }, { bed: 4 },
      { k: 'grapas', s: 0, lv: 3 }, { k: 'grapas', s: 1, lv: 3 }],
    // constructor: usa de todo
    [{ door: 2 }, { k: 'grapas', s: 0 }, { door: 3 }, { k: 'grapas', s: 1 }, { bed: 2 }, { door: 4 }, { bed: 3 },
      { k: 'consola', s: 5 }, { k: 'velas', s: 2 }, { k: 'mina', s: 3 }, { k: 'herramientas', s: 6 },
      { k: 'grapas', s: 0, lv: 2 }, { k: 'grapas', s: 1, lv: 2 }, { k: 'tesla', s: 4 }, { k: 'espejo', s: 7 },
      { door: 5 }, { bed: 4 }, { k: 'alcancia', s: 9 }, { k: 'sal', s: 8 }, { k: 'velas', s: 2, lv: 2 },
      { k: 'tesla', s: 4, lv: 2 }, { k: 'grapas', s: 0, lv: 3 }, { k: 'grapas', s: 1, lv: 3 }],
    // ahorrador: primero la cama, después se defiende
    [{ bed: 2 }, { door: 2 }, { k: 'grapas', s: 0 }, { bed: 3 }, { door: 3 }, { k: 'consola', s: 5 },
      { k: 'grapas', s: 1 }, { door: 4 }, { bed: 4 }, { k: 'velas', s: 2 }, { k: 'grapas', s: 0, lv: 2 },
      { k: 'grapas', s: 1, lv: 2 }, { door: 5 }, { bed: 5 }, { k: 'grapas', s: 0, lv: 3 }, { k: 'grapas', s: 1, lv: 3 }],
    // dormilón: confía en la cama y en una sola torreta
    [{ bed: 2 }, { bed: 3 }, { k: 'grapas', s: 1 }, { door: 2 }, { bed: 4 }, { door: 3 }, { k: 'grapas', s: 1, lv: 2 },
      { bed: 5 }, { door: 4 }, { k: 'grapas', s: 1, lv: 3 }],
  ];

  function makeBot(id, i) {
    let x, y;
    // en una casilla del pasillo, lejos de donde aparecen las personas
    do { const h = pick(HALLS); x = rand(h[0] + 0.4, h[2] + 0.6) * T; y = rand(h[1] + 0.4, h[3] + 0.6) * T; } while (dist(x, y, SPAWN.x, SPAWN.y) < 4 * T);
    const p = makePlayer(id, x, y, '#c8b8a0', null);
    p.bot = true; p.local = false; p.name = BOT_NAMES[i % BOT_NAMES.length];
    p.lookIdx = (i + 2) % LOOKS.length; p.look = LOOKS[p.lookIdx];
    // habilidad 0..1: los torpes reaccionan lento y a veces no reparan a tiempo (alguien tiene que caer)
    const skill = i === 0 ? rand(0.7, 1) : rand(0.05, 1);
    p.ai = newAi(skill, skill < 0.4 ? 3 : (i + Math.floor(rand(0, 3))) % 3);
    return p;
  }
  function newAi(skill, plan) {
    return {
      state: 'wait', t: rand(1.2, 4), room: -1, walk: null, queue: [], want: null, cd: 0, lazy: 0, skill,
      plan: BOT_PLANS[plan],
      quick: 0.3 + (1 - skill) * 0.9,       // pausa corta entre acciones
      react: 0.4 + (1 - skill) ** 2 * 24,   // tras gastar: los torpes se quedan dormidos un buen rato
    };
  }
  // Si un invitado se desconecta a mitad de partida, un bot sigue jugando por él (en su mismo cuarto).
  function botTakeOver(p) {
    p.remote = false; p.conn = null; p.bot = true; p.name = `J${p.id} (bot)`; p.menu = null;
    p.ai = newAi(0.8, 0);
    if (p.room >= 0) { p.ai.room = p.room; p.ai.state = 'home'; } else p.ai.state = 'pick';
    G.humans = G.players.filter((q) => !q.bot);
    msg(`J${p.id} se desconectó. Un bot sigue por él.`, 4);
    if (G.online && !G.humans.some((h) => h.alive)) G.overT = 1.6;
  }

  // Un cuarto está libre si nadie está adentro ni lo reclamó otro bot. Se evitan los cuartos junto a una persona.
  function pickRoom(p) {
    const taken = new Set();
    for (const q of G.players) {
      if (!q.alive) continue;
      if (q.room >= 0) taken.add(q.room);
      if (q.bot && q !== p && q.ai.room >= 0) taken.add(q.ai.room);
    }
    const free = G.rooms.filter((r) => !taken.has(r.idx) && !r.door.closed && !r.door.broken
      && !G.humans.some((h) => h.alive && dist(h.x, h.y, r.front.x, r.front.y) < 170));
    if (!free.length) return null;
    free.sort((a, b) => dist(p.x, p.y, a.front.x, a.front.y) - dist(p.x, p.y, b.front.x, b.front.y));
    return pick(free.slice(0, 2));
  }

  // ¿Ya se cumplió este paso del plan? (o es imposible: la casilla tiene otro objeto)
  function stepDone(r, s) {
    if (s.door) return r.door.level >= s.door;
    if (s.bed) return r.bed.level >= s.bed;
    const t = relTile(r, s.s);
    if (!t) return true; // el cuarto es chico: no hay esa casilla
    const it = itemAt(r, t.tx, t.ty);
    if (!it) return !!s.lv; // mejorar algo que no existe: saltar
    return it.k !== s.k || it.level >= (s.lv || 1);
  }
  function stepCost(r, s) {
    if (s.door) return { o: DOOR_COST[r.door.level - 1] };
    if (s.bed) return { o: BED_COST[r.bed.level - 1] };
    const t = relTile(r, s.s), it = itemAt(r, t.tx, t.ty);
    return ITEMS[s.k].cost[it ? it.level : 0];
  }

  // Elige qué hacer en su cuarto: casilla a la que ir y si presionar acción al llegar.
  function botTask(p, r) {
    const d = r.door, ai = p.ai, bed = { tx: r.bed.tx, ty: r.bed.ty, act: false, sleep: true };
    if (d.broken) return p.coins >= REBUILD_COST ? { ...r.entry, act: true } : bed;
    if (ai.skill > 0.35 && d.hp < d.maxHp * (0.35 * ai.skill) + 0.15 * d.maxHp && p.coins >= REPAIR_COST) return { ...r.entry, act: true }; // los torpes no reparan
    if (ai.lazy > 0) return bed; // todavía no tiene ganas de levantarse
    while (ai.plan.length && stepDone(r, ai.plan[0])) ai.plan = ai.plan.slice(1);
    const s = ai.plan[0];
    if (!s || !canPay(p, stepCost(r, s))) return bed;
    if (s.door) return { ...r.entry, act: true };
    if (s.bed) return { ...bed, act: true, sleep: false };
    const t = relTile(r, s.s);
    return { tx: t.tx, ty: t.ty, act: true, want: s.lv ? null : s.k };
  }

  function botThink(p, dt) {
    const ai = p.ai, inp = p.input;
    inp.dx = 0; inp.dy = 0; inp.act = false;
    if (ai.queue.length) { const f = ai.queue.shift(); inp.dx = f.dx || 0; inp.dy = f.dy || 0; inp.act = !!f.act; return; }
    if (p.menu) { // menú abierto: ir al objeto que quería (o a "Salir") y confirmar
      const m = p.menu, w = ai.want;
      let cat = m.cat, sel = CAT_ITEMS[m.cat].length;
      if (w && w.tx === m.tx && w.ty === m.ty) {
        const c = CAT_ITEMS.findIndex((l) => l.includes(w.k));
        if (c >= 0) { cat = c; sel = CAT_ITEMS[c].indexOf(w.k); }
      }
      ai.queue = menuFrames(p, cat, sel, true); ai.want = null; ai.cd = ai.quick;
      return;
    }
    ai.cd -= dt;
    if (ai.state === 'wait') { if ((ai.t -= dt) <= 0) ai.state = 'pick'; return; }
    if (ai.state === 'pick') {
      const r = pickRoom(p);
      if (!r) { ai.state = 'wait'; ai.t = 1; return; }
      ai.room = r.idx; ai.state = 'go'; ai.walk = null;
    }
    const r = G.rooms[ai.room];
    if (ai.state === 'go') {
      if (p.room === r.idx) { ai.state = 'home'; ai.walk = null; ai.cd = ai.quick; return; }
      // alguien más entró o la puerta quedó cerrada: buscar otro
      if (G.players.some((q) => q !== p && q.alive && q.room === r.idx) || (r.door.closed && !r.door.broken)) {
        ai.room = -1; ai.state = 'pick'; ai.walk = null; return;
      }
      if (!ai.walk) {
        const path = findPath(p, r.bed.tx, r.bed.ty);
        if (!path) { ai.room = -1; ai.state = 'wait'; ai.t = 0.5; return; }
        ai.walk = { path, best: Infinity, stuck: 0, act: false };
      }
      if (stepWalk(p, ai.walk, inp)) ai.walk = null;
      return;
    }
    // en su cuarto
    ai.lazy -= dt;
    if (ai.walk) {
      if (stepWalk(p, ai.walk, inp)) { if (ai.walk.act) ai.lazy = ai.react; ai.walk = null; ai.cd = ai.quick; }
      return;
    }
    if (ai.cd > 0) return;
    const task = botTask(p, r), here = tileOf(p);
    if (task.sleep && !task.act && p.onBed) { ai.cd = 0.5; return; } // dormir
    ai.want = task.want ? { k: task.want, tx: task.tx, ty: task.ty } : null;
    if (here.tx === task.tx && here.ty === task.ty) { inp.act = task.act; if (task.act) ai.lazy = ai.react; ai.cd = ai.quick; return; }
    const path = findPath(p, task.tx, task.ty);
    if (!path) { ai.cd = 1; return; }
    ai.walk = { path, best: Infinity, stuck: 0, act: task.act };
  }

  // ---------------------------------------------------------------- espectro
  function ghostRoom(gh) {
    const r = roomAt(gh.x, gh.y);
    if (r >= 0) return r;
    const d = G.doorMap[Math.floor(gh.x / T) + ',' + Math.floor(gh.y / T)];
    return d ? d.idx : -1;
  }
  // Ruta del espectro: BFS por casillas (pasillos, puertas, cuartos y escaleras; no atraviesa muros).
  // Se dejan solo las esquinas, y el último punto es el destino exacto.
  const ghostPrev = new Int32Array(COLS * ROWS);
  function buildRoute(gh, goalRoom, gx, gy) {
    const tile = (x, y) => clamp(Math.floor(y / T), 0, ROWS - 1) * COLS + clamp(Math.floor(x / T), 0, COLS - 1);
    const start = tile(gh.x, gh.y), goal = tile(gx, gy), path = [];
    ghostPrev.fill(-1); ghostPrev[start] = start;
    const q = [start];
    for (let i = 0; i < q.length && ghostPrev[goal] < 0; i++) {
      const c = q[i], cx = c % COLS, cy = (c - cx) / COLS;
      for (const [dx, dy] of DIRS4) {
        const nx = cx + dx, ny = cy + dy, n = ny * COLS + nx;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || ghostPrev[n] >= 0 || G.grid[ny][nx] === 1) continue;
        ghostPrev[n] = c; q.push(n);
      }
    }
    if (ghostPrev[goal] >= 0) for (let c = goal; c !== start; c = ghostPrev[c]) path.push(c);
    path.reverse(); path.pop(); // la última casilla la reemplaza el punto exacto
    const pts = path.map((c) => ({ x: (c % COLS) * T + T / 2, y: Math.floor(c / COLS) * T + T / 2 }));
    pts.push({ x: gx, y: gy });
    // quitar los puntos intermedios de los tramos rectos
    gh.route = pts.filter((p, i) => {
      if (i === 0 || i === pts.length - 1) return true;
      const a = pts[i - 1], b = pts[i + 1];
      return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
    });
  }
  function followRoute(gh, speed, dt) {
    let step = speed * dt;
    while (gh.route.length && step > 0) {
      const wp = gh.route[0];
      const d = dist(gh.x, gh.y, wp.x, wp.y);
      if (d <= step) { gh.x = wp.x; gh.y = wp.y; step -= d; gh.route.shift(); }
      else { gh.x += ((wp.x - gh.x) / d) * step; gh.y += ((wp.y - gh.y) / d) * step; step = 0; }
    }
    if (Math.random() < dt * 12) G.parts.push({ x: gh.x + rand(-10, 10), y: gh.y + rand(0, 16), vx: rand(-8, 8), vy: rand(-20, -5), life: 0.8, max: 0.8, color: 'rgba(200,210,230,0.5)', size: rand(2, 4) });
    return gh.route.length === 0;
  }
  // En el mapa grande, el espectro se desliza más rápido por la oscuridad cuando su destino está lejos
  // (hasta 2.6x a más de ~1000 px). Así los cuartos del fondo no quedan demasiado seguros.
  function travelSpeed(gh, base) {
    let left = 0, x = gh.x, y = gh.y;
    for (const wp of gh.route) { left += dist(x, y, wp.x, wp.y); x = wp.x; y = wp.y; }
    return base * (1 + clamp((left - 320) / 400, 0, 1.6));
  }
  const ghostActive = (gh) => !['waiting', 'healing', 'vanish'].includes(gh.state) && gh.alpha > 0.5;

  function levelUp(gh) {
    gh.level++;
    gh.maxHp = Math.round(gh.maxHp * 1.3);
    gh.hp = Math.min(gh.maxHp, gh.hp + gh.maxHp * 0.3);
    gh.dmg *= 1.32;
  }

  function chooseTarget(gh) {
    const alive = G.players.filter((p) => p.alive);
    if (!alive.length) return;
    const exposed = alive.filter((p) => p.room < 0 || !G.rooms[p.room].door.closed || G.rooms[p.room].door.broken);
    if (exposed.length) {
      exposed.sort((a, b) => dist(gh.x, gh.y, a.x, a.y) - dist(gh.x, gh.y, b.x, b.y));
      gh.targetPlayer = exposed[0];
      gh.targetRoom = -1;
      gh.state = exposed[0].room >= 0 ? 'invade' : 'hunt';
      gh.retarget = 0;
      return;
    }
    gh.targetPlayer = null;
    const occ = G.rooms.filter(roomHasAlive);
    let total = 0;
    // más peso a las puertas dañadas; menos a los cuartos que ya está atacando otro espectro
    const taken = (r) => G.ghosts.some((o) => o !== gh && o.targetRoom === r.idx && ['hunt', 'attack', 'vanish'].includes(o.state));
    const ws = occ.map((r) => { const w = (1.6 - r.door.hp / r.door.maxHp) * (taken(r) ? 0.25 : 1); total += w; return w; });
    let roll = Math.random() * total, chosen = occ[0];
    for (let i = 0; i < occ.length; i++) { roll -= ws[i]; if (roll <= 0) { chosen = occ[i]; break; } }
    gh.targetRoom = chosen.idx;
    if (G.hour >= 2 && gh.ambushHour !== G.hour && Math.random() < 0.45) {
      gh.state = 'vanish'; gh.timer = rand(3, 5.5); gh.ambushHour = G.hour;
      SFX.drone(0); // silencio total antes del golpe
      return;
    }
    buildRoute(gh, -1, chosen.front.x, chosen.front.y);
    gh.state = 'hunt';
    gh.retarget = rand(5, 9);
  }

  function hitDoor(r, gh) {
    const d = r.door;
    d.hp -= gh.dmg; d.shake = 0.3; d.flash = 0.2;
    const local = roomHasAlive(r);
    G.shake = Math.max(G.shake, local ? 7 : 3);
    SFX.knock(1, at(r.doorPt.x));
    burst(r.doorPt.x, r.doorPt.y, 6, '#6b4a30', 140, 3);
    if (d.hp <= 0) {
      d.hp = 0; d.broken = true; d.closed = false;
      SFX.breakDoor(at(r.doorPt.x));
      G.shake = 16; G.flickerT = 1;
      burst(r.doorPt.x, r.doorPt.y, 30, '#7a5535', 260, 5);
      msg(`¡La puerta del ${r.label} se rompió!`, 3);
      const victims = G.players.filter((p) => p.alive && p.room === r.idx);
      if (victims.length) {
        victims.sort((a, b) => dist(gh.x, gh.y, a.x, a.y) - dist(gh.x, gh.y, b.x, b.y));
        gh.targetPlayer = victims[0]; gh.state = 'invade'; gh.retarget = 0;
      } else gh.state = 'choose';
    }
  }

  function catchPlayer(p, gh) {
    p.alive = false; p.onBed = false; p.menu = null;
    gh.state = 'choose'; gh.targetPlayer = null;
    if (p.bot) { p.ai.queue = []; p.ai.walk = null; } else G.stats.caught++;
    // cada aparato lo vive distinto: la víctima ve el susto; los demás lo oyen de lejos
    if (NET.role === 'host') NET.events.push(['c', p.id]);
    quiet(() => caughtFx(p));
    if (G.online && !G.humans.some((h) => h.alive)) G.overT = 1.6; // en línea la partida sigue mientras quede alguien
  }
  function caughtFx(p) {
    if (p.local) {
      G.js = { t: 0, dur: 1.5, victim: p };
      SFX.scream();
      state = 'jumpscare';
      return;
    }
    SFX.farScream(at(p.x));
    G.flickerT = Math.max(G.flickerT, 0.7); G.shake = Math.max(G.shake, 6);
    burst(p.x, p.y, 18, '#8a0f14', 160, 4);
    msg(`Atraparon a ${p.bot ? p.name : 'J' + p.id}...`, 3.5);
  }

  function updateGhost(gh, dt) {
    gh.t += dt; gh.flash = Math.max(0, gh.flash - dt);
    const fade = (target, k = 3) => { gh.alpha += (target - gh.alpha) * Math.min(1, dt * k); };
    // espejo bendito: aturdido no se mueve ni golpea
    if (gh.stun > 0) {
      gh.stun -= dt;
      if (['hunt', 'attack', 'invade'].includes(gh.state)) return;
    }
    const sdt = dt * (gh.slowMul || 1); // círculo de velas: más lento al moverse y al golpear
    switch (gh.state) {
      case 'waiting':
        fade(0);
        if (G.phase === 'night' && G.nightT >= gh.comeAt * HOUR_LEN) {
          if (!gh.spawning) {
            gh.spawning = true; gh.timer = 3.5;
            msg(['Algo sube por las escaleras...', 'Se oyen otros pasos en la escalera...', 'Algo más viene subiendo...'][gh.i] || 'Algo sube...', 4);
            SFX.whisper(-0.9);
            for (let i = 0; i < 4; i++) SFX.knock(0.25 + i * 0.08, -0.9, 0.6 + i * 0.7); // pasos que suben
          }
          gh.timer -= dt;
          if (gh.timer <= 0) { gh.state = 'choose'; gh.x = LAIR.x; gh.y = LAIR.y; }
        }
        break;
      case 'choose':
        fade(1);
        chooseTarget(gh);
        break;
      case 'hunt': {
        fade(1);
        gh.retarget -= dt;
        if (gh.targetPlayer) {
          const p = gh.targetPlayer;
          if (!p.alive) { gh.state = 'choose'; break; }
          const pr = p.room >= 0 ? G.rooms[p.room] : null;
          if (pr && pr.door.closed && !pr.door.broken && ghostRoom(gh) !== p.room) { gh.state = 'choose'; break; }
          if (gh.retarget <= 0) { buildRoute(gh, p.room, p.x, p.y); gh.retarget = 0.4; }
          followRoute(gh, 95 + gh.level * 5, sdt);
          if (dist(gh.x, gh.y, p.x, p.y) < 26) catchPlayer(p, gh);
        } else {
          const r = G.rooms[gh.targetRoom];
          if (!roomHasAlive(r)) { gh.state = 'choose'; break; }
          if (gh.retarget <= 0) {
            gh.retarget = rand(5, 9);
            const others = G.rooms.filter((o) => o !== r && roomHasAlive(o));
            if (others.length && Math.random() < 0.3) {
              const o = pick(others); gh.targetRoom = o.idx; buildRoute(gh, -1, o.front.x, o.front.y);
            }
          }
          if (followRoute(gh, travelSpeed(gh, 75 + gh.level * 4), sdt)) { gh.state = 'attack'; gh.hitCd = 0.7; }
        }
        break;
      }
      case 'attack': {
        fade(1);
        const r = G.rooms[gh.targetRoom];
        if (!roomHasAlive(r)) { gh.state = 'choose'; break; }
        // si alguien quedó expuesto en el pasillo, va por él
        if (G.players.some((p) => p.alive && p.room < 0) && Math.random() < dt * 0.3) { gh.state = 'choose'; break; }
        gh.hitCd -= sdt;
        if (gh.hitCd <= 0) { gh.hitCd = 1.0; hitDoor(r, gh); }
        break;
      }
      case 'invade': {
        fade(1);
        const p = gh.targetPlayer;
        if (!p || !p.alive) { gh.state = 'choose'; break; }
        gh.retarget -= dt;
        if (gh.retarget <= 0) { buildRoute(gh, p.room, p.x, p.y); gh.retarget = 0.3; }
        followRoute(gh, 165 + gh.level * 6, sdt);
        if (dist(gh.x, gh.y, p.x, p.y) < 26) catchPlayer(p, gh);
        break;
      }
      case 'retreat':
        fade(0.7);
        gh.retreatT = (gh.retreatT || 0) + dt;
        // si huyó desde cerca de las escaleras descansa más: así los cuartos vecinos de la guarida no reciben
        // golpes casi sin pausa (el viaje de ida y vuelta de un cuarto lejano dura ~5 s más)
        if (followRoute(gh, travelSpeed(gh, 135), dt)) { gh.state = 'healing'; gh.timer = 8 + 2 * Math.max(0, 5 - gh.retreatT); gh.retreatT = 0; }
        break;
      case 'healing':
        fade(0);
        gh.timer -= dt;
        if (gh.timer <= 0) {
          levelUp(gh); gh.hp = gh.maxHp; gh.state = 'choose';
          msg(gh.i ? 'Uno de los espectros regresa... más furioso.' : 'El espectro regresa... más furioso.', 3.5);
          SFX.whisper(-0.8);
        }
        break;
      case 'vanish': {
        fade(0, 2);
        gh.timer -= dt;
        if (gh.timer <= 0) {
          SFX.drone(0.035);
          const r = G.rooms[gh.targetRoom];
          if (!roomHasAlive(r)) { gh.state = 'choose'; break; }
          gh.x = r.front.x; gh.y = r.front.y; gh.alpha = 1;
          gh.state = 'attack'; gh.hitCd = 0;
          G.flickerT = 0.8; G.shake = 12;
          SFX.tone(900, 0.6, { type: 'sawtooth', freqEnd: 200, gain: 0.15 });
        }
        break;
      }
    }
  }

  function damageGhost(gh, dmg) {
    gh.hp -= dmg; gh.flash = 0.15;
    burst(gh.x, gh.y, 5, '#c9a6ff', 100, 3);
    if (Math.random() < 0.35) SFX.shriek(at(gh.x));
    if (gh.hp <= gh.maxHp * 0.3 && ['hunt', 'attack', 'invade'].includes(gh.state)) {
      gh.state = 'retreat'; gh.targetPlayer = null; gh.retreatT = 0;
      buildRoute(gh, -1, LAIR.x, LAIR.y);
      msg('El espectro huye chillando...', 3);
      SFX.tone(1100, 1, { type: 'sawtooth', freqEnd: 150, gain: 0.12, pan: at(gh.x) });
    }
  }

  // ---------------------------------------------------------------- bucle de juego
  function updateGame(dt) {
    if (G.result) return;
    if (G.overT > 0 && (G.overT -= dt) <= 0) { G.result = 'over'; return; }
    // fases y reloj
    if (G.phase === 'prep') {
      G.prepT -= dt;
      if (G.prepT <= 0) {
        G.phase = 'night'; G.flickerT = 1.2; G.shake = 6;
        pick(G.lamps).dead = true;
        SFX.lightsOut(); SFX.drone(0.05);
        msg('Se apagaron las luces.', 3);
      }
    } else {
      G.nightT += dt;
      const h = Math.floor(G.nightT / HOUR_LEN);
      if (h !== G.hour) {
        G.hour = h;
        if (h >= NIGHT_HOURS) { G.result = 'win'; return; }
        SFX.bell();
        msg(`${h}:00 AM`, 3);
        if (h === 2 || h === 4) { G.ghosts.forEach(levelUp); msg('El aire se vuelve más frío...', 3.5, 2); }
      }
    }

    for (const p of G.players) updatePlayer(p, dt);

    // puertas: se cierran cuando alguien entra y nadie está en el marco
    for (const r of G.rooms) {
      const d = r.door;
      d.shake = Math.max(0, d.shake - dt); d.flash = Math.max(0, d.flash - dt);
      if (!d.broken && !d.closed && roomHasAlive(r) && !playerOnTile(d.tx, d.ty)) {
        d.closed = true; SFX.doorClose(at(r.doorPt.x));
      }
    }

    for (const gh of G.ghosts) updateGhost(gh, dt);

    updateItems(dt);
    for (const s of G.shots) {
      s.life -= dt;
      const gh = s.gh, d = dist(s.x, s.y, gh.x, gh.y);  // cada disparo persigue al espectro al que apuntó
      if (!ghostActive(gh)) { s.life = Math.min(s.life, 0.2); continue; }
      if (d < 16) {
        damageGhost(gh, s.dmg); s.life = 0;
        if (s.big) { burst(gh.x, gh.y, 18, '#f4f4f4', 180, 4); SFX.boom(at(gh.x)); G.shake = Math.max(G.shake, 5); }
        continue;
      }
      s.x += ((gh.x - s.x) / d) * s.speed * dt; s.y += ((gh.y - s.y) / d) * s.speed * dt;
    }
    G.shots = G.shots.filter((s) => s.life > 0);
    for (const b of G.bolts) b.t -= dt;
    G.bolts = G.bolts.filter((b) => b.t > 0);
  }

  // Efectos que cada aparato calcula por su cuenta (también los invitados): partículas, textos, parpadeos,
  // sustos aleatorios y latidos según el peligro de SU jugador. No cambian la partida.
  function updateFx(dt) {
    for (const s of G.shots) if (Math.random() < 0.6) G.parts.push({ x: s.x, y: s.y, vx: 0, vy: 0, life: 0.3, max: 0.3, color: s.trail, size: s.size * 0.7 });
    for (const q of G.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92; q.life -= dt; }
    G.parts = G.parts.filter((q) => q.life > 0);
    for (const f of G.floats) f.t += dt;
    G.floats = G.floats.filter((f) => f.t < 1.4);
    for (const m of G.msgs) m.t += dt;
    G.msgs = G.msgs.filter((m) => m.t < m.dur);

    // luces del pasillo
    for (const l of G.lamps) {
      if (G.phase === 'prep') { l.on = 1; continue; }
      if (l.dead) { l.on = 0; continue; }
      const near = G.ghosts.some((gh) => gh.alpha > 0.3 && dist(l.x, l.y, gh.x, gh.y) < 230);
      l.t -= dt;
      if (l.t <= 0) {
        if (near) { l.on = Math.random() < 0.35 ? 1 : 0; l.t = rand(0.03, 0.14); }
        else { l.on = Math.random() < 0.9 ? 1 : 0; l.t = l.on ? rand(1, 5) : rand(0.05, 0.25); }
      }
    }
    // parpadeo general
    if (G.flickerT > 0) {
      G.flickerT -= dt;
      if (Math.random() < dt * 18) G.lightMul = Math.random() < 0.55 ? 0.12 : 1;
    } else G.lightMul = 1;

    // sustos aleatorios (cada aparato tiene los suyos)
    if (G.phase === 'night' && state !== 'over' && state !== 'win') {
      G.scareT -= dt;
      if (G.scareT <= 0) { G.scareT = rand(14, 28); quiet(randomScare); }
    }
    if (G.shadow) {
      G.shadow.x += G.shadow.v * dt; G.shadow.t += dt;
      if (G.shadow.t > 3) G.shadow = null;
    }

    // peligro -> latidos: solo cuenta el jugador de este aparato
    let danger = 0;
    for (const p of G.humans) {
      if (!p.alive || !p.local) continue;
      for (const gh of G.ghosts) {
        if (gh.state === 'attack' && p.room === gh.targetRoom) {
          const d = G.rooms[p.room].door;
          danger = Math.max(danger, 0.35 + 0.65 * (1 - d.hp / d.maxHp));
        }
        if ((gh.state === 'invade' || gh.state === 'hunt') && gh.targetPlayer === p) danger = Math.max(danger, 0.85);
        if (gh.alpha > 0.3) {
          const dd = dist(gh.x, gh.y, p.x, p.y);
          if (dd < 300) danger = Math.max(danger, (1 - dd / 300) * 0.9);
        }
      }
    }
    G.danger += (danger - G.danger) * Math.min(1, dt * 3);
    G.hbT -= dt;
    if (G.danger > 0.08 && G.hbT <= 0) { SFX.heartbeat(0.25 + G.danger * 0.4); G.hbT = 1.25 - G.danger * 0.8; }

    G.shake = Math.max(0, G.shake - dt * 25);
  }

  // Objetos construidos: armas, trampas, economía y soporte. Con varios espectros, cada arma apunta al más cercano.
  function nearestGhost(x, y) {
    let best = null, bd = Infinity;
    for (const gh of G.ghosts) {
      if (!ghostActive(gh)) continue;
      const d = dist(x, y, gh.x, gh.y);
      if (d < bd) { bd = d; best = gh; }
    }
    return { gh: best, d: bd };
  }
  function updateItems(dt) {
    for (const gh of G.ghosts) gh.slowNext = 1;
    for (const r of G.rooms) for (const it of r.items) {
      const D = ITEMS[it.k], L = it.level - 1, cx = it.tx * T + T / 2, cy = it.ty * T + T / 2;
      it.cd -= dt; it.pulse = Math.max(0, it.pulse - dt);
      const { gh, d } = nearestGhost(cx, cy);
      const owner = G.players.find((p) => p.id === it.owner && p.alive);
      switch (it.k) {
        case 'grapas':
          if (it.cd <= 0 && d <= D.range) {
            it.cd = D.int; it.pulse = 0.25;
            G.shots.push({ gh, x: cx, y: cy - 8, dmg: D.dmg[L], life: 2.5, speed: 430, size: 3, color: '#d8dde6', trail: '#9aa3b0' });
            SFX.shoot(at(cx));
          }
          break;
        case 'sal':
          if (it.cd <= 0 && d <= D.range) {
            it.cd = D.int; it.pulse = 0.4;
            G.shots.push({ gh, x: cx, y: cy - 6, dmg: D.dmg[L], life: 3, speed: 300, size: 6, color: '#ffffff', trail: '#e8e2d0', big: true });
            SFX.knock(0.4, at(cx));
          }
          break;
        case 'tesla':
          if (it.cd <= 0 && d <= D.range) {
            it.cd = D.int; it.pulse = 0.3;
            G.bolts.push({ x1: cx, y1: cy - 14, x2: gh.x, y2: gh.y - 8, t: 0.22 });
            damageGhost(gh, D.dmg[L]); SFX.zap(at(cx));
          }
          break;
        case 'mina':
          if (it.rearm > 0) it.rearm -= dt;
          else if (d <= D.range) {
            it.rearm = D.rearm[L]; it.pulse = 0.5;
            burst(cx, cy, 26, '#f4f4f4', 220, 4); burst(cx, cy, 10, '#ff8040', 160, 4);
            for (const o of G.ghosts) if (ghostActive(o) && dist(cx, cy, o.x, o.y) <= D.range) damageGhost(o, D.dmg[L]);
            SFX.boom(at(cx)); G.shake = Math.max(G.shake, 8);
          }
          break;
        case 'velas':
          for (const o of G.ghosts) if (ghostActive(o) && dist(cx, cy, o.x, o.y) <= D.range) { o.slowNext = Math.min(o.slowNext, D.slow[L]); it.pulse = 0.2; }
          break;
        case 'consola':
        case 'alcancia':
          if (owner) {
            const v = D.rate[L] * dt;
            if (it.k === 'consola') owner.energy += v; else owner.coins += v;
            it.acc += v;
            if (it.acc >= 5) { it.acc -= 5; addFloat(cx, cy - 22, it.k === 'consola' ? '+5⚡' : '+5', it.k === 'consola' ? '#9fe8ff' : '#ffe08a'); }
          }
          break;
        case 'herramientas': {
          const dr = r.door;
          if (!dr.broken && dr.hp < dr.maxHp) { dr.hp = Math.min(dr.maxHp, dr.hp + dr.maxHp * D.heal[L] * dt); it.pulse = 0.1; }
          break;
        }
        case 'espejo':
          if (it.cd <= 0 && d <= D.range) {
            it.cd = D.int[L]; it.pulse = 0.6;
            for (const o of G.ghosts) {
              if (!ghostActive(o) || dist(cx, cy, o.x, o.y) > D.range) continue;
              o.stun = D.stun[L]; o.flash = 0.3;
              burst(o.x, o.y - 10, 16, '#dff4ff', 150, 3);
            }
            SFX.chime(at(cx));
          }
          break;
      }
    }
    for (const gh of G.ghosts) gh.slowMul = gh.slowNext;
  }

  function randomScare() {
    const ev = pick(['flicker', 'whisper', 'knock', 'shadow', 'knock']);
    if (ev === 'flicker') { G.flickerT = rand(0.6, 1.4); SFX.noise(0.3, { freq: 5000, q: 2, gain: 0.04 }); }
    else if (ev === 'whisper') SFX.whisper(rand(-1, 1));
    else if (ev === 'knock') {
      const rooms = G.rooms.filter((r) => roomHasAlive(r) && !G.ghosts.some((gh) => gh.targetRoom === r.idx));
      if (!rooms.length) { SFX.whisper(rand(-1, 1)); return; }
      const r = pick(rooms);
      for (let i = 0; i < 3; i++) setTimeout(() => { if (G && state === 'play') { r.door.shake = 0.2; quiet(() => SFX.knock(0.45, at(r.doorPt.x))); } }, i * 380);
    } else {
      const fromLeft = Math.random() < 0.5;
      // cruza lo que se ve en pantalla, de borde a borde
      const left = toWorld(0, 0).x, right = toWorld(W, 0).x, v = (right - left + 80) / 2;
      // a la altura del pasillo horizontal más cercano a la cámara
      const hy = HALLS.filter((h) => h[1] === h[3] - 1).map((h) => (h[1] + 1) * T).sort((a, b) => Math.abs(a - cam.y) - Math.abs(b - cam.y))[0];
      G.shadow = { x: fromLeft ? left - 40 : right + 40, v: fromLeft ? v : -v, y: hy + rand(-15, 25), t: 0 };
      SFX.whoosh(fromLeft ? -0.6 : 0.6);
    }
  }

  // ---------------------------------------------------------------- render: fondo estático
  function renderBackground() {
    const c = document.createElement('canvas'); c.width = MAP_W; c.height = MAP_H;
    const g = c.getContext('2d');
    const v = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS ? 1 : G.grid[y][x]);
    const noise = (x, y) => Math.abs((x * 73856093) ^ (y * 19349663)) % 7 / 7; // variación fija por casilla
    g.fillStyle = '#07080b'; g.fillRect(0, 0, MAP_W, MAP_H);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const t = v(x, y), px = x * T, py = y * T, n = noise(x, y);
      if (t === 0 || t === 3) {
        // pasillo: losas de piedra gastada, 2x2 por casilla
        g.fillStyle = '#1b2023'; g.fillRect(px, py, T, T);
        for (let k = 0; k < 4; k++) {
          const sx = px + (k % 2) * 20, sy = py + Math.floor(k / 2) * 20, m = noise(x * 2 + (k % 2), y * 2 + (k >> 1));
          g.fillStyle = `rgb(${52 + m * 12},${60 + m * 12},${64 + m * 10})`; g.fillRect(sx + 1, sy + 1, 18, 18);
          g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(sx + 1, sy + 1, 18, 2);
          if (m > 0.8) { g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(sx + 4, sy + 6); g.lineTo(sx + 10, sy + 11); g.lineTo(sx + 9, sy + 16); g.stroke(); }
        }
      } else if (t === 2) {
        // cuarto: baldosas grandes con junta y bisel; cada cuarto tiene su tono
        const r = G.rooms[G.roomOf[y * COLS + x]], base = ROOM_FLOORS[r.idx % ROOM_FLOORS.length];
        g.fillStyle = '#0c1216'; g.fillRect(px, py, T, T);
        g.fillStyle = shade(base, (n - 0.5) * 0.12); g.fillRect(px + 2, py + 2, T - 4, T - 4);
        g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(px + 2, py + 2, T - 4, 3); g.fillRect(px + 2, py + 2, 3, T - 4);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(px + 2, py + T - 5, T - 4, 3); g.fillRect(px + T - 5, py + 2, 3, T - 4);
      } else if (t === 4) {
        g.fillStyle = '#050506'; g.fillRect(px, py, T, T);
      } else {
        // muro grueso: cara superior oscura con ladrillos tenues
        g.fillStyle = '#15171d'; g.fillRect(px, py, T, T);
        g.save(); g.beginPath(); g.rect(px, py, T, T); g.clip(); g.fillStyle = '#1b1e26';
        for (let row = 0; row < 4; row++) for (let col = 0; col < 3; col++) g.fillRect(px + col * 20 + (row % 2) * 10 - 9, py + row * 10 + 1, 18, 8);
        g.restore();
      }
    }
    // bordes y relieve de los muros (después de todo, para que no los tape el piso vecino)
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (v(x, y) !== 1) continue;
      const px = x * T, py = y * T;
      g.fillStyle = '#2c303b';
      if (v(x, y - 1) !== 1) g.fillRect(px, py, T, 3);
      if (v(x - 1, y) !== 1) g.fillRect(px, py, 3, T);
      if (v(x + 1, y) !== 1) g.fillRect(px + T - 3, py, 3, T);
      if (v(x, y + 1) !== 1) {
        // cara frontal del muro, que se ve desde arriba
        g.fillStyle = '#0d0e12'; g.fillRect(px, py + T - 12, T, 12);
        g.fillStyle = '#20232c'; g.fillRect(px, py + T - 13, T, 1);
        g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(px, py + T - 7, T, 1);
      }
    }
    // sombra de los muros sobre el piso
    for (let y = 1; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (v(x, y) === 1 || v(x, y - 1) !== 1) continue;
      const gr = g.createLinearGradient(0, y * T, 0, y * T + 14);
      gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x * T, y * T, T, 14);
    }
    // manchas y suciedad en los pasillos
    const hallTiles = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (v(x, y) === 0) hallTiles.push([x, y]);
    for (let i = 0; i < 70; i++) {
      const [tx, ty] = pick(hallTiles), x = tx * T + rand(4, T - 4), y = ty * T + rand(4, T - 4);
      g.fillStyle = Math.random() < 0.3 ? 'rgba(90,10,10,0.35)' : 'rgba(0,0,0,0.3)';
      g.beginPath(); g.ellipse(x, y, rand(4, 20), rand(3, 9), rand(0, 3), 0, TAU); g.fill();
    }
    // rastro de arrastre que sale de las escaleras
    g.strokeStyle = 'rgba(70,8,8,0.35)'; g.lineWidth = 5; g.beginPath(); g.moveTo(LAIR.x + 20, LAIR.y - 10);
    for (let x = LAIR.x + 20; x < LAIR.x + 400; x += 30) g.lineTo(x, LAIR.y - 10 + Math.sin(x * 0.03) * 12);
    g.stroke();
    // escaleras (guarida)
    const sx = STAIRS[0] * T, sy = STAIRS[1] * T, sh = (STAIRS[3] - STAIRS[1] + 1) * T;
    const grd = g.createLinearGradient(sx, 0, sx + 90, 0);
    grd.addColorStop(0, '#000'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(sx, sy, 90, sh);
    g.strokeStyle = 'rgba(60,60,70,0.4)'; g.lineWidth = 1;
    for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(sx + 6 + k * 7, sy + 6); g.lineTo(sx + 6 + k * 7, sy + sh - 6); g.stroke(); }
    // placas de los cuartos, en el muro junto a la puerta, del lado del pasillo
    g.font = 'bold 11px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const r of G.rooms) {
      const d = r.door;
      let px, py;
      if (r.dir.y) { px = (d.tx + 1) * T + 6; py = r.dir.y > 0 ? d.ty * T + 24 : d.ty * T + 3; }
      else { px = d.tx * T + 6; py = (d.ty + 1) * T + 6; }
      g.fillStyle = '#3a3326'; g.fillRect(px, py, 28, 12);
      g.strokeStyle = '#0d0b08'; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, 27, 11);
      g.fillStyle = '#c8b98f'; g.fillText(r.label, px + 14, py + 6.5);
    }
    return c;
  }
  // tonos del piso de los cuartos (fríos y apagados) y un ayudante para aclarar u oscurecer un color
  const ROOM_FLOORS = ['#3c5d6e', '#36605f', '#46546f', '#3f6457', '#57596b', '#3a566a'];
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16), f = (c) => clamp(Math.round(c + (k > 0 ? (255 - c) * k : c * k)), 0, 255);
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }

  // ---------------------------------------------------------------- render: arte chibi (todo dibujado por código)
  const OUT = '#14101a';   // contorno oscuro común a personajes y objetos
  const PLAYER_SCALE = 0.44, GHOST_SCALE = 0.38, GHOST_DROP = 24;
  // Aspecto de cada estudiante (jugadores y, más adelante, bots)
  const LOOKS = [
    { skin: '#f1cfa4', hair: '#2b1d14', style: 'short', shirt: '#4a6fa5', pants: '#2c3340' },
    { skin: '#e9b98c', hair: '#151515', style: 'long', shirt: '#c25a7c', pants: '#3a2b3a' },
    { skin: '#c68a5e', hair: '#3b2412', style: 'spiky', shirt: '#4f8a5b', pants: '#33302a', glasses: true },
    { skin: '#f3d6b5', hair: '#8a5a2b', style: 'bun', shirt: '#d9c36a', pants: '#4a3f2a' },
    // aspectos extra para los bots
    { skin: '#dcb48c', hair: '#222', style: 'short', shirt: '#eeeeee', pants: '#555', glasses: true },
    { skin: '#8d5a3b', hair: '#111', style: 'bun', shirt: '#6a4fa0', pants: '#2c2a3a' },
    { skin: '#f0c8a0', hair: '#c9a04a', style: 'long', shirt: '#3f7f8a', pants: '#2c3340' },
    { skin: '#b07850', hair: '#2a1a10', style: 'spiky', shirt: '#a04a3a', pants: '#3a3a3a' },
  ];
  const BOT_NAMES = ['Lucía', 'Mateo', 'Ana', 'Tomás', 'Valentina', 'Diego', 'Sofía', 'Martín', 'Camila', 'Joaquín'];

  function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
  function fillStroke(g, fill, lw = 3) { g.fillStyle = fill; g.fill(); g.lineWidth = lw; g.strokeStyle = OUT; g.stroke(); }
  function groundShadow(g, x, y, w) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x, y, w, w * 0.32, 0, 0, TAU); g.fill(); }

  // Estudiante con los pies en (x, y). v = { t, walk (fase o null), dir: 'down' | 'up' | 'side', flip: ±1, scared }
  function drawStudent(g, x, y, s, o, v) {
    const walking = v.walk != null;
    const bob = walking ? -Math.abs(Math.sin(v.walk)) * 1.5 : Math.sin(v.t * 3 + x * 0.1) * 1.2;
    const step = walking ? Math.sin(v.walk) * 4 : 0;
    const back = v.dir === 'up', fx = v.dir === 'side' ? 4 * v.flip : 0;
    g.save(); g.translate(x, y); g.scale(s, s);
    groundShadow(g, 0, 0, 18);
    // piernas y zapatos
    rr(g, -9, -22 + bob, 8, 20 + step, 3); fillStroke(g, o.pants, 2.5);
    rr(g, 1, -22 + bob, 8, 20 - step, 3); fillStroke(g, o.pants, 2.5);
    rr(g, -11, -4 + step + bob, 11, 5, 2); fillStroke(g, '#2a2a30', 2);
    rr(g, 0, -4 - step + bob, 11, 5, 2); fillStroke(g, '#2a2a30', 2);
    // cuerpo
    rr(g, -14, -46 + bob, 28, 28, 8); fillStroke(g, o.shirt);
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(-10, -43 + bob, 6, 20);
    if (!back) { g.beginPath(); g.moveTo(-6, -46 + bob); g.lineTo(0, -38 + bob); g.lineTo(6, -46 + bob); fillStroke(g, '#f2f2f2', 2); }
    // brazos (se balancean al caminar)
    rr(g, -20, -44 + bob - step * 0.5, 8, 20, 4); fillStroke(g, o.shirt, 2.5);
    rr(g, 12, -44 + bob + step * 0.5, 8, 20, 4); fillStroke(g, o.shirt, 2.5);
    g.beginPath(); g.arc(-16, -22 + bob - step * 0.5, 4, 0, TAU); fillStroke(g, o.skin, 2);
    g.beginPath(); g.arc(16, -22 + bob + step * 0.5, 4, 0, TAU); fillStroke(g, o.skin, 2);
    // cabeza
    g.beginPath(); g.ellipse(0, -66 + bob, 21, 20, 0, 0, TAU); fillStroke(g, o.skin);
    // pelo (de espaldas, la nuca lo cubre todo)
    g.fillStyle = o.hair; g.strokeStyle = OUT; g.lineWidth = 3;
    if (back) { g.beginPath(); g.ellipse(0, -66 + bob, 21, 20, 0, 0, TAU); g.fill(); g.stroke(); }
    g.beginPath();
    if (o.style === 'long') {
      g.moveTo(-23, -40 + bob); g.quadraticCurveTo(-28, -92 + bob, 0, -90 + bob); g.quadraticCurveTo(28, -92 + bob, 23, -40 + bob);
      g.lineTo(15, -42 + bob); g.lineTo(16, -66 + bob); g.quadraticCurveTo(0, -74 + bob, -16, -66 + bob); g.lineTo(-15, -42 + bob); g.closePath();
    } else if (o.style === 'bun') {
      g.arc(0, -92 + bob, 9, 0, TAU); g.fill(); g.stroke(); g.beginPath();
      g.moveTo(-22, -62 + bob); g.quadraticCurveTo(-24, -90 + bob, 0, -88 + bob); g.quadraticCurveTo(24, -90 + bob, 22, -62 + bob);
      g.quadraticCurveTo(10, -76 + bob, -22, -62 + bob); g.closePath();
    } else if (o.style === 'spiky') {
      g.moveTo(-22, -60 + bob);
      for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; g.lineTo(Math.cos(a) * (i % 2 ? 30 : 22), -68 + bob + Math.sin(a) * (i % 2 ? 30 : 22)); }
      g.quadraticCurveTo(4, -74 + bob, -22, -60 + bob); g.closePath();
    } else {
      g.moveTo(-22, -60 + bob); g.quadraticCurveTo(-24, -90 + bob, 2, -88 + bob); g.quadraticCurveTo(26, -88 + bob, 22, -60 + bob);
      g.lineTo(18, -68 + bob); g.lineTo(6, -72 + bob); g.lineTo(-4, -68 + bob); g.lineTo(-14, -72 + bob); g.closePath();
    }
    g.fill(); g.stroke();
    if (!back) {
      // cara
      const blink = Math.sin(v.t * 1.3 + x * 0.05) > 0.97;
      g.fillStyle = OUT;
      if (blink) { g.fillRect(-10 + fx, -62 + bob, 7, 2); g.fillRect(3 + fx, -62 + bob, 7, 2); }
      else {
        g.beginPath(); g.ellipse(-7 + fx, -61 + bob, 3, 4, 0, 0, TAU); g.ellipse(7 + fx, -61 + bob, 3, 4, 0, 0, TAU); g.fill();
        g.fillStyle = '#fff'; g.fillRect(-7 + fx, -64 + bob, 1.5, 1.5); g.fillRect(7 + fx, -64 + bob, 1.5, 1.5);
      }
      if (o.glasses) {
        g.strokeStyle = OUT; g.lineWidth = 2; g.beginPath();
        g.arc(-7 + fx, -61 + bob, 6, 0, TAU); g.moveTo(13 + fx, -61 + bob); g.arc(7 + fx, -61 + bob, 6, 0, TAU);
        g.moveTo(-1 + fx, -61 + bob); g.lineTo(1 + fx, -61 + bob); g.stroke();
      }
      g.fillStyle = 'rgba(255,120,120,0.35)'; g.beginPath();
      g.ellipse(-12 + fx, -54 + bob, 4, 2.5, 0, 0, TAU); g.ellipse(12 + fx, -54 + bob, 4, 2.5, 0, 0, TAU); g.fill();
      g.strokeStyle = OUT; g.lineWidth = 2; g.beginPath();
      if (v.scared) g.ellipse(fx, -51 + bob, 3, 4, 0, 0, TAU); else g.arc(fx, -54 + bob, 3, 0.2, Math.PI - 0.2);
      g.stroke();
    }
    g.restore();
  }

  // El espectro: vestido largo, brazos que cuelgan y un solo ojo rojo. Pies en (x, y).
  // Cada espectro de la noche tiene su tono: el primero pálido de ojo rojo, el segundo verdoso de ojo ámbar,
  // el tercero oscuro de ojo violeta.
  const SPECTRE_TINTS = [
    { top: '#d9dce2', bot: '#6d7280', arm: '#c9ccd4', head: '#e4e1da', aura: 'rgba(120,10,20,0.35)', aura0: 'rgba(120,10,20,0)', eye: '#ff3030' },
    { top: '#c3d6c9', bot: '#3d5a4e', arm: '#b0c7b8', head: '#d8e2d6', aura: 'rgba(20,100,70,0.35)', aura0: 'rgba(20,100,70,0)', eye: '#ffb020' },
    { top: '#6b6672', bot: '#1d1a24', arm: '#59545f', head: '#b9b3bd', aura: 'rgba(90,0,140,0.4)', aura0: 'rgba(90,0,140,0)', eye: '#c060ff' },
  ];
  function drawSpectre(g, x, y, s, t, flash, v = 0) {
    const K = SPECTRE_TINTS[v % SPECTRE_TINTS.length];
    g.save(); g.translate(x, y); g.scale(s, s);
    const au = g.createRadialGradient(0, -70, 10, 0, -70, 110);
    au.addColorStop(0, flash > 0 ? 'rgba(255,40,40,0.5)' : K.aura); au.addColorStop(1, K.aura0);
    g.fillStyle = au; g.beginPath(); g.arc(0, -70, 110, 0, TAU); g.fill();
    // vestido con el borde ondulando
    g.beginPath(); g.moveTo(-16, -110); g.quadraticCurveTo(-30, -40, -34, 0);
    for (let i = 0; i <= 8; i++) g.lineTo(-34 + i * 8.5, 6 + Math.sin(t * 6 + i * 1.4) * 5 + (i % 2) * 8);
    g.quadraticCurveTo(30, -40, 16, -110); g.closePath();
    const dg = g.createLinearGradient(0, -110, 0, 10);
    dg.addColorStop(0, flash > 0 ? '#ffb0b0' : K.top); dg.addColorStop(1, flash > 0 ? '#8a3030' : K.bot);
    fillStroke(g, dg);
    g.strokeStyle = 'rgba(90,10,10,0.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(-6, -80); g.lineTo(-10, -40); g.lineTo(-4, -10); g.stroke();
    // brazos largos: contorno y luego relleno
    g.lineCap = 'round';
    for (const [col, lw] of [[OUT, 9], [K.arm, 5]]) {
      g.strokeStyle = col; g.lineWidth = lw;
      g.beginPath(); g.moveTo(-16, -100); g.quadraticCurveTo(-40, -60, -36 + Math.sin(t * 3) * 4, -20); g.stroke();
      g.beginPath(); g.moveTo(16, -100); g.quadraticCurveTo(42, -60, 38 + Math.cos(t * 3) * 4, -22); g.stroke();
    }
    g.strokeStyle = OUT; g.lineWidth = 2;
    for (const sx of [-36, 38]) for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(sx + Math.sin(t * 3) * 4, -20); g.lineTo(sx + k * 5, -8); g.stroke(); }
    g.lineCap = 'butt';
    // cabeza y pelo largo que tapa la mitad de la cara
    g.beginPath(); g.ellipse(0, -128, 18, 21, 0, 0, TAU); fillStroke(g, K.head);
    g.fillStyle = '#060608'; g.beginPath();
    g.moveTo(-22, -120); g.quadraticCurveTo(-24, -156, 0, -154); g.quadraticCurveTo(24, -156, 22, -120);
    g.lineTo(26, -50 + Math.sin(t * 4) * 3); g.lineTo(12, -60); g.lineTo(9, -128); g.lineTo(2, -136); g.lineTo(-4, -120); g.lineTo(-8, -60);
    g.lineTo(-24, -52 + Math.cos(t * 4) * 3); g.closePath(); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.ellipse(4.5, -128, 3.5, 4.5, 0, 0, TAU); g.fill();
    g.fillStyle = K.eye; g.shadowColor = K.eye; g.shadowBlur = 10; g.beginPath(); g.arc(4.5, -127, 1.6, 0, TAU); g.fill(); g.shadowBlur = 0;
    g.fillStyle = '#1a0000'; g.beginPath(); g.ellipse(3, -113, 3, 5, 0, 0, TAU); g.fill();
    g.restore();
  }
  // (x, y) del espectro en el juego = su centro aproximado; los pies quedan GHOST_DROP más abajo.
  const ghostFloat = (t) => Math.sin(t * 2) * 3;
  const ghostEye = (x, y, t, scale = 1) => ({ x: x + 4.5 * GHOST_SCALE * scale, y: y + (GHOST_DROP + ghostFloat(t)) * scale - 127 * GHOST_SCALE * scale });

  // ---------------------------------------------------------------- render: objetos
  function drawBed(r) {
    const b = bedRect(r), l = r.bed.level, g = ctx;
    groundShadow(g, b.x + b.w / 2, b.y + b.h - 3, b.w * 0.48);
    rr(g, b.x + 2, b.y + 3, b.w - 4, b.h - 6, 5); fillStroke(g, '#6b4a30', 2);
    rr(g, b.x + 5, b.y + 6, b.w - 10, b.h - 12, 4); fillStroke(g, '#dcd6ca', 1.5);
    rr(g, b.x + 8, b.y + 9, 16, b.h - 18, 4); fillStroke(g, '#fff', 1.5);
    const sleeper = G.players.find((p) => p.alive && p.onBed && p.room === r.idx);
    rr(g, b.x + 28, b.y + 6, b.w - 33, b.h - 12, 4); fillStroke(g, BLANKETS[l - 1], 1.5);
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(b.x + 30, b.y + 8, b.w - 37, 3);
    if (sleeper) {
      const o = sleeper.look, cy = b.y + b.h / 2;
      // bulto bajo la manta
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(b.x + 50, cy, 20, 6, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.ellipse(b.x + 50, cy - 2, 18, 3, 0, 0, TAU); g.fill();
      // cabeza de lado sobre la almohada: la coronilla hacia la izquierda
      g.beginPath(); g.ellipse(b.x + 19, cy, 8.5, 8, 0, 0, TAU); fillStroke(g, o.skin, 1.5);
      g.fillStyle = o.hair; g.beginPath(); g.ellipse(b.x + 17, cy, 8.5, 8.5, 0, Math.PI * 0.5, Math.PI * 1.5); g.fill();
      g.lineWidth = 1.5; g.strokeStyle = OUT; g.stroke();
      g.fillStyle = OUT; g.fillRect(b.x + 21, cy - 4, 1.5, 3); g.fillRect(b.x + 21, cy + 1.5, 1.5, 3);
    }
    for (let i = 0; i < l; i++) { g.beginPath(); g.arc(b.x + b.w - 8 - i * 7, b.y + 3, 2.5, 0, TAU); fillStroke(g, '#ffd54a', 1); }
  }

  // Arte de los objetos construibles, dibujado en coordenadas de "tamaño vista previa" (~ ±22 x, -30..+24 y)
  // alrededor de (cx, cy). En el juego se dibuja a escala ITEM_SCALE. a = estado (rotación, pulso) o null.
  const ITEM_SCALE = 0.62;
  const ITEM_ART = {
    grapas(g, cx, cy, t, a) {
      const ang = a && a.aim != null ? a.aim : Math.sin(t * 1.5) * 0.6;
      groundShadow(g, cx, cy + 22, 20);
      g.strokeStyle = OUT; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, cy + 4); g.lineTo(cx - 14, cy + 22); g.moveTo(cx, cy + 4); g.lineTo(cx + 14, cy + 22); g.moveTo(cx, cy + 4); g.lineTo(cx, cy + 24); g.stroke();
      g.save(); g.translate(cx, cy); g.rotate(ang);
      rr(g, -18, -12, 36, 16, 5); fillStroke(g, '#c0392b');
      rr(g, -20, -2, 40, 8, 3); fillStroke(g, '#555b66', 2.5);
      g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(-14, -9, 18, 3);
      g.restore();
    },
    tesla(g, cx, cy, t, a) {
      groundShadow(g, cx, cy + 24, 18);
      rr(g, cx - 14, cy + 8, 28, 14, 3); fillStroke(g, '#3d4450');
      rr(g, cx - 8, cy - 14, 16, 24, 3); fillStroke(g, '#b87333');
      g.strokeStyle = '#7a4a1f'; g.lineWidth = 1.5;
      for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(cx - 8, cy - 10 + i * 5); g.lineTo(cx + 8, cy - 8 + i * 5); g.stroke(); }
      g.beginPath(); g.arc(cx, cy - 20, 9, 0, TAU); fillStroke(g, '#9fb3c8');
      g.strokeStyle = '#8ef'; g.lineWidth = 2; g.shadowColor = '#6cf'; g.shadowBlur = 10;
      const arcs = a && a.pulse > 0 ? 5 : 3;
      for (let k = 0; k < arcs; k++) {
        g.beginPath(); let px = cx, py = cy - 20; g.moveTo(px, py); const ang = t * 4 + k * 2.1;
        for (let j = 0; j < 4; j++) { px += Math.cos(ang) * 6 + (Math.random() - 0.5) * 8; py += Math.sin(ang) * 6 + (Math.random() - 0.5) * 8; g.lineTo(px, py); }
        g.stroke();
      }
      g.shadowBlur = 0;
    },
    sal(g, cx, cy, t, a) {
      const ang = a && a.aim != null ? a.aim : -0.5 + Math.sin(t) * 0.15;
      groundShadow(g, cx, cy + 22, 20);
      g.beginPath(); g.arc(cx - 10, cy + 14, 8, 0, TAU); fillStroke(g, '#6b4a30'); g.beginPath(); g.arc(cx + 10, cy + 14, 8, 0, TAU); fillStroke(g, '#6b4a30');
      g.save(); g.translate(cx, cy + 4); g.rotate(ang);
      rr(g, -6, -10, 34, 14, 6); fillStroke(g, '#2f3540'); g.fillStyle = '#eee'; g.fillRect(24, -7, 4, 8);
      g.restore();
      rr(g, cx - 22, cy - 10, 14, 16, 3); fillStroke(g, '#e8e2d0', 2);
      g.fillStyle = '#555'; g.font = 'bold 10px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('S', cx - 15, cy - 2);
    },
    mina(g, cx, cy, t, a) {
      groundShadow(g, cx, cy + 14, 18);
      g.beginPath(); g.ellipse(cx, cy + 6, 20, 11, 0, 0, TAU); fillStroke(g, '#3a3f48');
      g.beginPath(); g.ellipse(cx, cy + 2, 14, 7, 0, 0, TAU); fillStroke(g, '#525966', 2);
      g.fillStyle = '#f4f4f4'; for (let i = 0; i < 6; i++) g.fillRect(cx - 12 + i * 4.5, cy + 10 + (i % 2) * 2, 2.5, 2.5);
      const armed = !a || !(a.rearm > 0), on = armed && Math.sin(t * 6) > 0;
      g.fillStyle = on ? '#ff3030' : armed ? '#601010' : '#2a2a2a'; g.shadowColor = '#f00'; g.shadowBlur = on ? 12 : 0;
      g.beginPath(); g.arc(cx, cy + 1, 3.5, 0, TAU); g.fill(); g.shadowBlur = 0;
    },
    velas(g, cx, cy, t, a) {
      g.strokeStyle = a && a.pulse > 0 ? 'rgba(255,80,60,0.8)' : 'rgba(200,40,40,0.5)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy + 6, 20, 0, TAU); g.stroke();
      for (let i = 0; i < 5; i++) {
        const an = -Math.PI / 2 + (i / 5) * TAU, x = cx + Math.cos(an) * 20, y = cy + 6 + Math.sin(an) * 12;
        rr(g, x - 3, y - 10, 6, 12, 2); fillStroke(g, '#efe6d0', 1.5);
        g.fillStyle = '#ffb030'; g.shadowColor = '#ffa000'; g.shadowBlur = 10;
        g.beginPath(); g.ellipse(x, y - 14 + Math.sin(t * 12 + i) * 0.8, 2.5, 4.5, 0, 0, TAU); g.fill(); g.shadowBlur = 0;
      }
    },
    consola(g, cx, cy, t) {
      groundShadow(g, cx, cy + 24, 22);
      rr(g, cx - 20, cy + 2, 40, 20, 3); fillStroke(g, '#6b4a30');
      rr(g, cx - 18, cy - 24, 36, 28, 4); fillStroke(g, '#2a2d34');
      rr(g, cx - 14, cy - 20, 28, 20, 2); g.fillStyle = '#0d2b1e'; g.fill();
      g.fillStyle = '#3cff8a'; const px = Math.floor(t * 6) % 6;
      for (let i = 0; i < 4; i++) g.fillRect(cx - 12 + ((px + i * 3) % 18), cy - 16 + i * 4, 4, 3);
      g.fillStyle = 'rgba(60,255,138,0.15)'; g.fillRect(cx - 14, cy - 20, 28, 20);
      rr(g, cx - 10, cy + 8, 20, 9, 3); fillStroke(g, '#c33', 2);
    },
    alcancia(g, cx, cy, t) {
      groundShadow(g, cx, cy + 20, 18);
      g.beginPath(); g.ellipse(cx, cy + 4, 20, 15, 0, 0, TAU); fillStroke(g, '#f2a3b8');
      g.beginPath(); g.ellipse(cx + 18, cy + 4, 6, 5, 0, 0, TAU); fillStroke(g, '#e88aa3', 2);
      g.fillStyle = OUT; g.fillRect(cx + 16, cy + 3, 1.5, 2); g.fillRect(cx + 19, cy + 3, 1.5, 2); g.beginPath(); g.arc(cx + 8, cy - 2, 1.8, 0, TAU); g.fill();
      g.fillRect(cx - 6, cy - 10, 10, 2.5);
      const cy2 = cy - 22 + ((t * 30) % 14);
      g.beginPath(); g.arc(cx - 1, cy2, 5, 0, TAU); fillStroke(g, '#ffd54a', 2);
      for (const lx of [-10, -2, 6]) { rr(g, cx + lx, cy + 14, 5, 7, 2); fillStroke(g, '#e88aa3', 1.5); }
    },
    herramientas(g, cx, cy, t, a) {
      groundShadow(g, cx, cy + 20, 20);
      rr(g, cx - 20, cy - 4, 40, 22, 3); fillStroke(g, '#c0392b');
      rr(g, cx - 8, cy - 12, 16, 9, 3); g.lineWidth = 3; g.strokeStyle = OUT; g.stroke();
      g.fillStyle = '#922'; g.fillRect(cx - 20, cy + 4, 40, 3);
      const busy = !a || a.pulse > 0;
      g.save(); g.translate(cx + 6, cy - 14); g.rotate(-0.6 + (busy ? Math.sin(t * 8) * 0.4 : 0));
      rr(g, -2, -2, 4, 22, 2); fillStroke(g, '#aab', 1.5); g.beginPath(); g.arc(0, -4, 5, Math.PI * 0.2, Math.PI * 1.8); g.lineWidth = 3; g.strokeStyle = '#aab'; g.stroke();
      g.restore();
      if (busy) { g.fillStyle = '#7f7'; g.font = 'bold 13px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('+', cx - 14, cy - 12 - ((t * 20) % 10)); }
    },
    espejo(g, cx, cy, t, a) {
      groundShadow(g, cx, cy + 24, 16);
      g.strokeStyle = OUT; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, cy + 8); g.lineTo(cx, cy + 24); g.stroke();
      g.beginPath(); g.ellipse(cx, cy - 8, 15, 19, 0, 0, TAU); fillStroke(g, '#b8962e');
      const mg = g.createLinearGradient(cx - 10, cy - 24, cx + 10, cy + 8);
      mg.addColorStop(0, '#dff4ff'); mg.addColorStop(0.5, a && a.pulse > 0 ? '#ffffff' : '#7fa6c4'); mg.addColorStop(1, '#cfe8ff');
      g.beginPath(); g.ellipse(cx, cy - 8, 10, 14, 0, 0, TAU); g.fillStyle = mg; g.fill();
      g.fillStyle = `rgba(255,255,255,${0.4 + Math.sin(t * 3) * 0.3})`; g.fillRect(cx - 5, cy - 16, 3, 10);
    },
  };

  function drawItem(it) {
    const cx = it.tx * T + T / 2, cy = it.ty * T + T / 2, g = ctx, { gh, d } = nearestGhost(cx, cy);
    const st = { pulse: it.pulse, rearm: it.rearm, aim: null };
    if ((it.k === 'grapas' || it.k === 'sal') && gh && d <= ITEMS[it.k].range) st.aim = Math.atan2(gh.y - cy, gh.x - cx);
    g.save(); g.translate(cx, cy - 2); g.scale(ITEM_SCALE, ITEM_SCALE);
    ITEM_ART[it.k](g, 0, 0, clock + it.tx * 0.7, st);
    g.restore();
    for (let i = 0; i < it.level; i++) { g.beginPath(); g.arc(cx - (it.level - 1) * 3.5 + i * 7, cy + 16, 2, 0, TAU); fillStroke(g, '#ffd54a', 1); }
  }

  // Casillas libres con "+" en los cuartos donde hay alguien; la casilla bajo el jugador se resalta.
  function drawBuildTiles(r) {
    const here = G.humans.filter((p) => p.alive && p.local && p.room === r.idx);
    if (!here.length) return;
    const g = ctx, sel = new Set(here.map((p) => { const m = p.menu || tileOf(p); return m.tx + ',' + m.ty; }));
    for (let ty = r.y0; ty <= r.y1; ty++) for (let tx = r.x0; tx <= r.x1; tx++) {
      if (!canBuildOn(r, tx, ty) || itemAt(r, tx, ty)) continue;
      const x = tx * T, y = ty * T, hi = sel.has(tx + ',' + ty);
      rr(g, x + 3, y + 3, T - 6, T - 6, 4);
      if (hi) { g.fillStyle = 'rgba(63,106,76,0.45)'; g.fill(); }
      g.strokeStyle = hi ? 'rgba(125,224,143,0.9)' : 'rgba(200,215,230,0.12)'; g.lineWidth = hi ? 2 : 1; g.stroke();
      g.fillStyle = hi ? 'rgba(125,224,143,0.9)' : 'rgba(200,215,230,0.22)';
      g.fillRect(x + T / 2 - 5, y + T / 2 - 1, 10, 2); g.fillRect(x + T / 2 - 1, y + T / 2 - 5, 2, 10);
    }
  }

  // Geometría del menú de construcción (la usan el dibujo y los toques). Medidas en "unidades de menú";
  // en pantalla se escala por s (más grande en modo táctil, para el dedo).
  function menuLayout(p) {
    const m = p.menu, r = G.rooms[m.room], rows = CAT_ITEMS[m.cat].length + 1;
    const s = touchMode ? (portrait ? 1.6 : 1.3) : 1;
    const MW = 300, RH = 34, MH = 92 + rows * RH + 40, tw = (MW - 20) / CATS.length;
    // anclado al borde del cuarto que da al pasillo; abajo se deja libre la zona del joystick y el botón
    let mx, my;
    if (touchMode && !portrait) {
      // horizontal táctil: no cabe encima/debajo sin tapar el cuarto, va al costado
      const a1 = toScreen(r.x0 * T, r.y0 * T), a2 = toScreen((r.x1 + 1) * T, (r.y1 + 1) * T);
      mx = a2.x + 8 + MW * s <= W - 8 ? a2.x + 8 : a1.x - 8 - MW * s;
      mx = clamp(mx, 8, W - MW * s - 8);
      my = clamp((a1.y + a2.y) / 2 - (MH * s) / 2, HUD_H + 6, Math.max(HUD_H + 6, H - MH * s - 150));
    } else {
      // sobre el pasillo, frente a la puerta (la puerta puede mirar a cualquier lado)
      const a = toScreen(r.front.x, r.front.y), dx = r.dir.x, dy = r.dir.y;
      const bottom = touchMode ? 300 : 40;
      mx = dx > 0 ? a.x + 8 : dx < 0 ? a.x - 8 - MW * s : a.x - (MW * s) / 2;
      my = dy > 0 ? a.y + 8 : dy < 0 ? a.y - MH * s - 8 : a.y - (MH * s) / 2;
      mx = clamp(mx, 8, W - MW * s - 8);
      my = clamp(my, HUD_H + 6, Math.max(HUD_H + 6, H - MH * s - bottom));
    }
    return { mx, my, MW: MW * s, MH: MH * s, s, RH: RH * s, tw: tw * s, rows, w: MW, h: MH, rh: RH, twu: tw };
  }

  // Menú de construcción de un jugador. Va sobre el pasillo, frente a su cuarto, para no tapar el cuarto.
  function drawBuildMenu(p) {
    const m = p.menu, g = ctx, list = CAT_ITEMS[m.cat], r = G.rooms[m.room], L = menuLayout(p);
    const MW = L.w, MH = L.h, RH = L.rh, rows = L.rows, tw = L.twu;
    const ts = toScreen(m.tx * T + T / 2, m.ty * T + T / 2);
    g.strokeStyle = 'rgba(125,224,143,0.6)'; g.lineWidth = 1.5; g.setLineDash([5, 5]);
    g.beginPath(); g.moveTo(ts.x, ts.y); g.lineTo(clamp(ts.x, L.mx, L.mx + L.MW), clamp(ts.y, L.my, L.my + L.MH)); g.stroke(); g.setLineDash([]);
    g.save(); g.translate(L.mx, L.my); g.scale(L.s, L.s); // desde aquí, coordenadas locales del menú
    rr(g, 0, 0, MW, MH, 10); g.fillStyle = 'rgba(12,8,8,0.95)'; g.fill(); g.strokeStyle = p.color; g.lineWidth = 2; g.stroke();
    text(G.humans.length > 1 ? `Construir · J${p.id}` : 'Construir', MW / 2, 18, 16, '#ff9a5a');
    text(`${Math.floor(p.coins)} oro   ${Math.floor(p.energy)}⚡`, MW / 2, 38, 12, '#ffe08a');
    CATS.forEach((c, i) => {
      rr(g, 10 + i * tw, 50, tw - 4, 22, 4); g.fillStyle = i === m.cat ? '#6a3a3a' : '#2a2a30'; g.fill();
      text(c, 8 + i * tw + tw / 2, 61.5, 11, i === m.cat ? '#fff' : '#9a917e');
    });
    for (let i = 0; i < rows; i++) {
      const y = 80 + i * RH, on = i === m.sel;
      rr(g, 10, y, MW - 20, RH - 4, 5); g.fillStyle = on ? '#3a2f2a' : '#1f2228'; g.fill();
      if (on) { g.strokeStyle = '#ff9a5a'; g.lineWidth = 1.5; g.stroke(); }
      if (i === list.length) { text('Salir', MW / 2, y + 15, 13, on ? '#fff' : '#9a917e'); continue; }
      const k = list[i], D = ITEMS[k], c = D.cost[0];
      g.save(); g.translate(30, y + 16); g.scale(0.42, 0.42); ITEM_ART[k](g, 0, 0, clock, null); g.restore();
      text(D.name, 54, y + 15, 13, '#e8d9a8', 'left');
      text(costText(c), MW - 18, y + 15, 12, canPay(p, c) ? '#ffe08a' : '#c77', 'right');
    }
    const selK = list[m.sel];
    if (selK) text(ITEMS[selK].desc, MW / 2, 86 + rows * RH, 11, '#c9bfa8');
    const keysTxt = touchMode && p === touchPlayer() ? 'Toca para elegir · toca de nuevo para construir'
      : p.ctrl === CONTROLS_P2 ? '◄ ► categoría · ▲ ▼ elegir · Enter'
        : p.ctrl === CONTROLS_P1 ? 'A D categoría · W S elegir · E' : '◄ ► categoría · ▲ ▼ elegir · E';
    text(keysTxt, MW / 2, MH - 14, 11, '#8f877a');
    g.restore();
  }

  function drawDoor(r) {
    // se dibuja en el marco local de la puerta: el cuarto queda "arriba" (-y) y el pasillo "abajo"
    const d = r.door, px = -T / 2, py = -T / 2, g = ctx;
    g.save(); g.translate(r.doorPt.x, r.doorPt.y); g.rotate(Math.atan2(-r.dir.x, r.dir.y));
    const sx = d.shake > 0 ? rand(-3, 3) : 0;
    const col = DOOR_COLORS[d.level - 1];
    if (d.broken) {
      g.lineCap = 'round';
      for (const [c, lw] of [[OUT, 5], ['#5b3d26', 3]]) {
        g.strokeStyle = c; g.lineWidth = lw;
        for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(px + 4 + i * 9, py + 12 + (i % 2) * 14); g.lineTo(px + 8 + i * 9, py + 20 + (i % 2) * 6); g.stroke(); }
      }
      g.lineCap = 'butt'; g.restore();
      return;
    }
    if (!d.closed) {
      rr(g, px + 1, py - 30, 7, 34, 2); // la hoja abierta, hacia adentro
      fillStroke(g, col, 1.5); g.restore();
      return;
    }
    rr(g, px + 1 + sx, py + 8, T - 2, T - 16, 3); fillStroke(g, col, 2);
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(px + 4 + sx, py + 10, T - 8, 2);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px + 4 + sx, py + T - 12, T - 8, 2);
    if (d.level >= 3) { g.fillStyle = 'rgba(200,200,210,0.45)'; g.fillRect(px + 3 + sx, py + 13, T - 6, 2); g.fillRect(px + 3 + sx, py + T - 15, T - 6, 2); }
    if (d.level === 5) { g.fillStyle = 'rgba(255,220,120,0.7)'; g.fillRect(px + T / 2 - 2 + sx, py + 9, 4, T - 18); }
    g.beginPath(); g.arc(px + T - 8 + sx, py + T / 2, 2.5, 0, TAU); fillStroke(g, '#c9b25a', 1);
    const ratio = d.hp / d.maxHp;
    g.strokeStyle = OUT; g.lineWidth = 1.5;
    if (ratio < 0.66) { g.beginPath(); g.moveTo(px + 10 + sx, py + 9); g.lineTo(px + 16 + sx, py + 18); g.lineTo(px + 12 + sx, py + 30); g.stroke(); }
    if (ratio < 0.33) { g.beginPath(); g.moveTo(px + 30 + sx, py + 9); g.lineTo(px + 24 + sx, py + 20); g.lineTo(px + 30 + sx, py + 31); g.moveTo(px + 24 + sx, py + 20); g.lineTo(px + 18 + sx, py + 22); g.stroke(); }
    if (d.flash > 0) { g.fillStyle = `rgba(255,255,255,${d.flash * 2})`; g.fillRect(px + sx, py + 8, T, T - 16); }
    g.restore();
  }

  function drawPlayer(p) {
    if (!p.alive || p.onBed) return;
    const fx = Math.cos(p.face), fy = Math.sin(p.face);
    const dir = fy < -0.6 ? 'up' : Math.abs(fx) > 0.6 ? 'side' : 'down';
    const moving = p.moving;
    drawStudent(ctx, p.x, p.y + 12, PLAYER_SCALE, p.look, {
      t: clock + p.id * 1.7, walk: moving ? p.walk : null, dir, flip: fx < 0 ? -1 : 1, scared: G.danger > 0.6,
    });
  }

  function drawGhost(x, y, a, t, flash, scale = 1, v = 0) {
    if (a <= 0.01) return;
    ctx.save(); ctx.globalAlpha = a;
    drawSpectre(ctx, x, y + (GHOST_DROP + ghostFloat(t)) * scale, GHOST_SCALE * scale, t, flash, v);
    ctx.restore();
  }

  // ---------------------------------------------------------------- render: oscuridad
  const doorRectPx = (r) => ({ x: r.door.tx * T, y: r.door.ty * T, w: T, h: T });
  const doorOpen = (r) => !r.door.closed || r.door.broken;
  const roomCenter = (r) => (r.center ||= {
    x: (r.cells.reduce((s, c) => s + c.tx, 0) / r.cells.length + 0.5) * T,
    y: (r.cells.reduce((s, c) => s + c.ty, 0) / r.cells.length + 0.5) * T,
  });

  function light(x, y, radius, intensity, clipRects) {
    if (radius <= 1) return;
    dctx.save();
    if (clipRects) { dctx.beginPath(); for (const c of clipRects) dctx.rect(c.x, c.y, c.w, c.h); dctx.clip(); }
    const g = dctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(0,0,0,${intensity})`);
    g.addColorStop(0.55, `rgba(0,0,0,${intensity * 0.6})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = g; dctx.beginPath(); dctx.arc(x, y, radius, 0, TAU); dctx.fill();
    dctx.restore();
  }

  // Hasta dónde llega una luz: el cuarto (y el pasillo si la puerta está abierta) o el pasillo (y los cuartos abiertos).
  function regionFor(roomIdx) {
    if (roomIdx >= 0) {
      const r = G.rooms[roomIdx];
      const rects = [...r.rects, doorRectPx(r)];
      if (doorOpen(r)) rects.push(...HALL_PX);
      return rects;
    }
    const rects = [...HALL_PX];
    for (const r of G.rooms) { rects.push(doorRectPx(r)); if (doorOpen(r)) rects.push(...r.rects); }
    return rects;
  }

  function renderDarkness() {
    const night = G.phase === 'night';
    dctx.globalCompositeOperation = 'source-over';
    dctx.clearRect(0, 0, MAP_W, MAP_H);
    dctx.fillStyle = `rgba(2,2,6,${night ? 0.9 : 0.42})`;
    dctx.fillRect(0, 0, MAP_W, MAP_H);
    dctx.globalCompositeOperation = 'destination-out';
    const lm = G.lightMul;
    for (const r of G.rooms) {
      // de día todos los cuartos tienen luz; de noche, una luz tenue en los ocupados (la lámpara del velador)
      const c = roomCenter(r), size = Math.max(r.x1 - r.x0, r.y1 - r.y0) + 1;
      if (!night) light(c.x, c.y, size * T * 0.75 + 60, 0.6, r.rects);
      else if (roomHasAlive(r)) light(c.x, c.y, (size * T * 0.6 + 50) * (0.4 + 0.6 * lm), 0.4, r.rects);
    }
    for (const l of G.lamps) if (l.on) light(l.x, l.y, (night ? 180 : 200) * lm, night ? 0.72 : 0.85, HALL_PX);
    for (const p of G.players) {
      if (!p.alive) continue;
      const fl = 1 + Math.sin(clock * 13 + p.id) * 0.02 + Math.sin(clock * 3.1) * 0.03;
      light(p.x, p.y, (p.bot ? 140 : 230) * fl * (0.35 + 0.65 * lm), p.bot ? 0.75 : 1, regionFor(p.room)); // los bots alumbran menos
    }
    for (const r of G.rooms) for (const it of r.items) {
      const glow = it.k === 'velas' ? 90 : it.k === 'consola' || it.k === 'tesla' ? 60 : 42;
      light(it.tx * T + T / 2, it.ty * T + T / 2, glow + it.pulse * 120, 0.6, r.rects);
    }
    for (const s of G.shots) light(s.x, s.y, 45, 0.7);
    for (const b of G.bolts) { light(b.x1, b.y1, 70, 0.8); light(b.x2, b.y2, 90, 0.8); }
    dctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(dark, 0, 0);
  }

  // ---------------------------------------------------------------- render: efectos de pantalla
  const grain = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d'), img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0); return c;
  })();
  const grainPattern = ctx.createPattern(grain, 'repeat');
  function makeVignette() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), R = Math.hypot(W, H) / 2;
    const gr = g.createRadialGradient(W / 2, H / 2, R * 0.34, W / 2, H / 2, R * 0.93);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.8)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H); return c;
  }
  let vignette = makeVignette();

  function drawGrain(alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
    ctx.translate(-Math.random() * 256, -Math.random() * 256);
    ctx.fillStyle = grainPattern; ctx.fillRect(0, 0, W + 256, H + 256);
    ctx.restore();
  }

  function text(str, x, y, size, color, align = 'center', font = '"Courier New", monospace', weight = 'bold') {
    ctx.font = `${weight} ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = 'middle';
    const mw = W - 24; // en pantallas angostas (celular vertical) el texto largo se comprime en vez de salirse
    ctx.fillStyle = 'rgba(0,0,0,0.8)'; ctx.fillText(str, x + 2, y + 2, mw);
    ctx.fillStyle = color; ctx.fillText(str, x, y, mw);
  }

  // ---------------------------------------------------------------- render: partida
  function renderGame() {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (G.shake > 0) ctx.translate(rand(-G.shake, G.shake), rand(-G.shake, G.shake));
    // de aquí hasta el restore se dibuja en coordenadas del mapa, a través de la cámara
    ctx.translate(W / 2, H / 2); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -cam.y);
    ctx.drawImage(G.bg, 0, 0);
    for (const r of G.rooms) { drawBuildTiles(r); drawBed(r); drawDoor(r); }
    for (const r of G.rooms) for (const it of [...r.items].sort((a, b) => a.ty - b.ty)) drawItem(it);
    for (const p of G.players) if (!p.alive) {
      ctx.fillStyle = 'rgba(80,0,0,0.6)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 16, 10, 0.4, 0, TAU); ctx.fill();
    }
    for (const q of G.parts) { ctx.globalAlpha = Math.max(0, q.life / q.max); ctx.fillStyle = q.color; ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size); }
    ctx.globalAlpha = 1;
    for (const p of [...G.players].sort((a, b) => a.y - b.y)) drawPlayer(p);
    for (const s of G.shots) { ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, TAU); fillStroke(ctx, s.color, 1); }
    for (const gh of G.ghosts) {
      drawGhost(gh.x, gh.y, gh.alpha, gh.t, gh.flash, 1, gh.i);
      // aturdido por el espejo: destellos girando sobre la cabeza
      if (gh.stun > 0 && gh.alpha > 0.3) {
        const e = ghostEye(gh.x, gh.y, gh.t);
        ctx.fillStyle = '#dff4ff';
        for (let i = 0; i < 3; i++) { const a = clock * 6 + (i * TAU) / 3; ctx.fillRect(e.x + Math.cos(a) * 12 - 1.5, e.y - 14 + Math.sin(a) * 4 - 1.5, 3, 3); }
      }
    }
    // rayos de la bobina
    ctx.save(); ctx.lineCap = 'round';
    for (const b of G.bolts) {
      ctx.globalAlpha = Math.min(1, b.t * 6);
      for (const [col, lw] of [['rgba(100,200,255,0.5)', 5], ['#e8faff', 2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(b.x1, b.y1);
        for (let k = 1; k < 6; k++) { const f = k / 6; ctx.lineTo(b.x1 + (b.x2 - b.x1) * f + rand(-7, 7), b.y1 + (b.y2 - b.y1) * f + rand(-7, 7)); }
        ctx.lineTo(b.x2, b.y2); ctx.stroke();
      }
    }
    ctx.restore();
    if (G.shadow) {
      const s = G.shadow;
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      ctx.beginPath(); ctx.ellipse(s.x, s.y - 10, 9, 26, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(s.x, s.y - 40, 8, 0, TAU); ctx.fill();
    }
    renderDarkness();

    // el ojo de cada espectro: se ve en la oscuridad si está cerca
    for (const gh of G.ghosts) {
      if (gh.alpha <= 0.3 || !G.humans.some((p) => p.alive && dist(p.x, p.y, gh.x, gh.y) < 340)) continue;
      const e = ghostEye(gh.x, gh.y, gh.t), col = SPECTRE_TINTS[gh.i % SPECTRE_TINTS.length].eye;
      ctx.save(); ctx.globalAlpha = gh.alpha * (0.6 + 0.3 * Math.sin(clock * 6 + gh.i));
      ctx.shadowColor = col; ctx.shadowBlur = 12; ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(e.x, e.y, 1.9, 0, TAU); ctx.fill();
      ctx.restore();
    }
    if (G.shadow) {
      ctx.fillStyle = 'rgba(230,230,230,0.7)';
      ctx.fillRect(G.shadow.x - 4, G.shadow.y - 42, 2, 2); ctx.fillRect(G.shadow.x + 2, G.shadow.y - 42, 2, 2);
    }

    // barras de vida de puertas ocupadas o bajo ataque
    for (const r of G.rooms) {
      const d = r.door;
      const hit = G.ghosts.some((gh) => gh.targetRoom === r.idx && gh.state === 'attack');
      if (!(roomHasAlive(r) || hit)) continue;
      // del lado del cuarto, pegada a la puerta
      const bx = r.doorPt.x - T / 2 - 4 - r.dir.x * (T / 2 + 4), by = r.doorPt.y - 3 - r.dir.y * (T / 2 + 1), ratio = d.hp / d.maxHp;
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(bx, by, T + 8, 6);
      ctx.fillStyle = ratio > 0.6 ? '#5fd35f' : ratio > 0.3 ? '#e6c040' : '#e04040';
      ctx.fillRect(bx + 1, by + 1, (T + 6) * ratio, 4);
      if (hit && Math.sin(clock * 12) > 0) text('!', r.doorPt.x + r.dir.x * 30 + (r.dir.x ? 0 : T / 2 + 14), r.doorPt.y + r.dir.y * 26, 22, '#ff4040');
    }

    ctx.restore();

    // textos sobre el mapa, a tamaño fijo en pantalla (no cambian con el zoom)
    for (const f of G.floats) {
      const s = toScreen(f.x, f.y);
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.4); text(f.text, s.x, s.y - f.t * 30, 13, f.color);
    }
    ctx.globalAlpha = 1;
    for (const p of G.players) {
      if (!p.alive) continue;
      const sp = toScreen(p.x, p.y), z = cam.z;
      if (sp.x < -40 || sp.x > W + 40 || sp.y < -40 || sp.y > H + 40) continue;
      if (p.bot) { // los bots solo muestran su nombre, pequeño
        if (!p.onBed && z > 0.6) text(p.name, sp.x, sp.y - 38 * z - 6, 10, 'rgba(220,210,190,0.75)');
        continue;
      }
      if (G.humans.length > 1 && !p.onBed) text('J' + p.id, sp.x, sp.y - 38 * z - 6, 11, p.color);
      if (p.prompt && p.local) {
        const key = touchMode && p === touchPlayer() ? 'Acción' : p.ctrl.label;
        const s = p.prompt.fn || p.prompt.open ? `[${key}] ${p.prompt.text}` : p.prompt.text;
        ctx.font = 'bold 13px "Courier New", monospace';
        // encima de la cabeza; si no cabe bajo el HUD, debajo del jugador (p. ej. dormido en un cuarto de arriba)
        const above = sp.y - (p.onBed ? 22 : 40) * z - 16;
        const w = ctx.measureText(s).width + 14, py = above >= 48 ? above : sp.y + 22 * z + 14;
        ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(sp.x - w / 2, py - 10, w, 20);
        const afford = !p.prompt.fn || canPay(p, p.prompt.cost);
        text(s, sp.x, py, 13, afford ? '#f3e6c0' : '#c77');
      }
    }

    // pulso rojo de peligro + viñeta + grano
    if (G.danger > 0.3) {
      const a = (G.danger - 0.3) * 0.45 * (0.6 + 0.4 * Math.sin(clock * (4 + G.danger * 6)));
      const gr = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.9);
      gr.addColorStop(0, 'rgba(120,0,0,0)'); gr.addColorStop(1, `rgba(150,0,0,${a})`);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    }
    ctx.drawImage(vignette, 0, 0);
    drawGrain(0.08);
    drawOffscreenMarkers();
    for (const p of G.humans) if (p.alive && p.local && p.menu) drawBuildMenu(p);
    if (touchMode) drawTouchControls();
    renderHUD();
    if (cam.free) {
      const y = HUD_H + (touchMode ? 50 : 16);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(W / 2 - 190, y - 11, 380, 22);
      text(touchMode ? 'Cámara libre · doble toque para volver' : 'Cámara libre · C o doble clic para volver', W / 2, y, 13, '#9fd8ff');
    }
  }

  // Joystick, botón de acción y pausa (solo en modo táctil).
  function drawTouchControls() {
    const g = ctx, s = stickPos(), a = actPos(), p = touchPlayer();
    g.save();
    g.globalAlpha = 0.55;
    g.beginPath(); g.arc(s.x, s.y, s.r, 0, TAU); g.fillStyle = 'rgba(20,20,28,0.8)'; g.fill();
    g.lineWidth = 3; g.strokeStyle = 'rgba(200,215,230,0.35)'; g.stroke();
    const kx = touch.stick ? touch.stick.x : s.x, ky = touch.stick ? touch.stick.y : s.y;
    g.globalAlpha = touch.stick ? 0.9 : 0.6;
    g.beginPath(); g.arc(kx, ky, s.r * 0.42, 0, TAU); fillStroke(g, '#5a6270', 3);
    // botón de acción: se ilumina cuando hay algo que hacer
    const can = p && p.alive && (p.menu || (p.prompt && (p.prompt.fn || p.prompt.open)));
    g.globalAlpha = can ? 0.9 : 0.45;
    g.beginPath(); g.arc(a.x, a.y, a.r, 0, TAU); fillStroke(g, touch.actId != null ? '#7a3a2a' : can ? '#5a2a22' : '#2a2a30', 3);
    g.globalAlpha = 1;
    text(p && p.menu ? 'OK' : 'Acción', a.x, a.y, 18, can ? '#ffd0a0' : '#8f877a');
    // pausa
    const pr = pauseRect();
    rr(g, pr.x, pr.y, pr.w, pr.h, 8); g.fillStyle = 'rgba(0,0,0,0.55)'; g.fill(); g.strokeStyle = 'rgba(200,215,230,0.35)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#e8d9a8'; g.fillRect(pr.x + 17, pr.y + 14, 6, 22); g.fillRect(pr.x + 28, pr.y + 14, 6, 22);
    // pantalla completa: cuatro esquinas (hacia afuera para entrar, hacia adentro para salir)
    if (canFullscreen()) {
      const fr = fsRect(), on = isFullscreen(), cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2;
      rr(g, fr.x, fr.y, fr.w, fr.h, 8); g.fillStyle = 'rgba(0,0,0,0.55)'; g.fill(); g.strokeStyle = 'rgba(200,215,230,0.35)'; g.lineWidth = 2; g.stroke();
      g.strokeStyle = '#e8d9a8'; g.lineWidth = 3; g.lineCap = 'square';
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const ox = cx + sx * 12, oy = cy + sy * 12, k = on ? 1 : -1; // esquina y sentido de los brazos
        g.beginPath(); g.moveTo(ox + k * sx * 7, oy); g.lineTo(ox, oy); g.lineTo(ox, oy + k * sy * 7); g.stroke();
      }
      g.lineCap = 'butt';
    }
    g.restore();
  }

  // Flecha en el borde de la pantalla hacia cada jugador que quedó fuera de la vista.
  function drawOffscreenMarkers() {
    const M = 26, bot = touchMode ? (portrait ? 300 : 230) : 34, top = HUD_H + M, bottom = H - bot - M;
    for (const p of G.humans) {
      if (!p.alive) continue;
      const s = toScreen(p.x, p.y);
      if (s.x >= 0 && s.x <= W && s.y >= HUD_H && s.y <= H - 34) continue;
      const cx = W / 2, cy = H / 2, dx = s.x - cx, dy = s.y - cy;
      const k = Math.min((W / 2 - M) / Math.max(1e-3, Math.abs(dx)), (bottom - cy) / Math.max(1e-3, Math.abs(dy)));
      const x = clamp(cx + dx * k, M, W - M), y = clamp(cy + dy * k, top, bottom), a = Math.atan2(dy, dx);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-6, -9); ctx.lineTo(-6, 9); ctx.closePath();
      fillStroke(ctx, p.color, 2);
      ctx.restore();
      text('J' + p.id, x - Math.cos(a) * 20, y - Math.sin(a) * 20, 12, p.color);
    }
  }

  function renderHUD() {
    // horizontal: una línea (jugadores a los lados, hora al centro). Vertical: hora arriba y jugadores debajo.
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, HUD_H);
    if (G.phase === 'prep') text(`Noche ${G.night} · Luces fuera en ${Math.ceil(G.prepT)}`, W / 2, 17, 18, '#e8d9a8');
    else {
      const h = Math.min(G.hour, NIGHT_HOURS - 1);
      const mm = String(Math.floor(((G.nightT % HOUR_LEN) / HOUR_LEN) * 60)).padStart(2, '0');
      text(`${h === 0 ? 12 : h}:${mm} AM`, W / 2, 17, 20, '#e8d9a8');
      const out = G.ghosts.filter((gh) => gh.state !== 'waiting');
      const gs = out.length > 1 ? 'Espectros ' + out.map((gh) => 'Nv' + gh.level).join(' ') : `Espectro Nv${(out[0] || G.ghosts[0]).level}`;
      text(`Noche ${G.night} · ${gs}`, portrait ? W - 14 : W / 2 + 120, 17, 12, '#d06060', portrait ? 'right' : 'left');
    }
    const rowY = portrait ? 43 : 17;
    const bots = G.players.filter((p) => p.bot);
    if (bots.length) {
      const alive = bots.filter((p) => p.alive).length;
      text(`Bots ${alive}/${bots.length}`, portrait ? 14 : W / 2 - (G.phase === 'prep' ? 200 : 130), 17, 12, alive < bots.length ? '#c98a7a' : '#a8b4a0', portrait ? 'left' : 'right');
    }
    // en línea: tus datos a la izquierda y, a la derecha, cómo van los demás
    const mine = G.humans.filter((p) => p.local), others = G.humans.filter((p) => !p.local);
    if (others.length && mine.length < 2) {
      const s = others.map((p) => `J${p.id}${p.alive ? '' : ' ✝'}`).join('  ');
      text(s, W - 14, rowY, 14, others.some((p) => p.alive) ? '#c8d8c0' : '#a33', 'right');
    }
    mine.forEach((p, i) => {
      const left = i === 0, x = left ? 14 : W - 14, align = left ? 'left' : 'right';
      let s;
      if (!p.alive) s = `J${p.id} · ATRAPADO`;
      else {
        const r = p.room >= 0 ? G.rooms[p.room] : null;
        const rate = r ? BED_RATE[r.bed.level - 1] : 0;
        s = `J${p.id} · ${Math.floor(p.coins)} oro · ${Math.floor(p.energy)}⚡`;
        if (!portrait) s += r ? ` · +${rate}/s · Cuarto ${r.label}` : ' · Pasillo';
        else if (G.humans.length === 1) s += r ? ` · +${rate}/s · ${r.label}` : '';
      }
      text(s, x, rowY, 14, p.alive ? p.color : '#a33', align);
    });
    // mensajes: abajo; en modo táctil, arriba (abajo están el joystick y el botón)
    const visible = G.msgs.filter((m) => m.t >= 0);
    if (visible.length) {
      const m = visible[visible.length - 1];
      const a = Math.min(1, m.t * 3, (m.dur - m.t) * 2), y = touchMode ? HUD_H : H - 34;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, y, W, 34);
      text(m.text, W / 2, y + 17, portrait ? 15 : 17, '#e8d9a8');
      ctx.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- susto (jumpscare)
  function drawFace(t) {
    const s = Math.min(1.25, 0.5 + t * 5) + t * 0.15;
    ctx.save();
    ctx.translate(W / 2 + rand(-18, 18), H / 2 + 40 + rand(-14, 14));
    ctx.scale(s, s);
    // pelo detrás
    ctx.fillStyle = '#030303';
    ctx.beginPath(); ctx.moveTo(-300, 500); ctx.lineTo(-260, -260); ctx.quadraticCurveTo(0, -470, 260, -260); ctx.lineTo(300, 500); ctx.closePath(); ctx.fill();
    // cara
    const fg = ctx.createRadialGradient(0, -40, 40, 0, 0, 320);
    fg.addColorStop(0, '#dcd8cf'); fg.addColorStop(1, '#6e6b63');
    ctx.fillStyle = fg; ctx.beginPath(); ctx.ellipse(0, 0, 215, 290, 0, 0, TAU); ctx.fill();
    // venas
    ctx.strokeStyle = 'rgba(60,20,40,0.5)'; ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath(); let x = rand(-180, 180), y = rand(-200, 200); ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += rand(-30, 30); y += rand(-30, 30); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // ojos
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(-90, -60, 58, 44, -0.15, 0, TAU); ctx.ellipse(90, -60, 58, 44, 0.15, 0, TAU); ctx.fill();
    ctx.shadowColor = '#ff0000'; ctx.shadowBlur = 25; ctx.fillStyle = '#ff2a2a';
    ctx.beginPath(); ctx.arc(-85 + rand(-2, 2), -55, 7, 0, TAU); ctx.arc(85 + rand(-2, 2), -55, 7, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    // lágrimas negras
    ctx.fillStyle = '#000';
    ctx.fillRect(-100, -20, 8, 120 + t * 200); ctx.fillRect(96, -20, 7, 90 + t * 260);
    // boca
    const mg = ctx.createRadialGradient(0, 150, 10, 0, 150, 140);
    mg.addColorStop(0, '#000'); mg.addColorStop(1, '#1a0000');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(0, 150, 70, 125 + Math.sin(t * 40) * 8, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#cfc6b0';
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(i * 17 - 7, 40); ctx.lineTo(i * 17, 62); ctx.lineTo(i * 17 + 7, 40); ctx.fill();
    }
    // pelo delante: mechones largos y húmedos que caen sobre la cara
    ctx.fillStyle = '#030303';
    ctx.beginPath(); ctx.ellipse(0, -255, 235, 95, 0, Math.PI, TAU); ctx.fill();
    ctx.strokeStyle = '#030303'; ctx.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1;
      const k = Math.floor(i / 2) / 23;                 // 0 = centro, 1 = borde
      const x0 = side * (10 + k * 225);
      const len = k < 0.62 ? 40 + Math.abs(Math.sin(i * 7.3)) * 60 : 260 + Math.abs(Math.sin(i * 3.1)) * 260;
      const sway = Math.sin(i * 1.7 + t * 6) * 10;
      ctx.lineWidth = 6 + Math.abs(Math.sin(i * 5.1)) * 12;
      ctx.beginPath(); ctx.moveTo(x0, -250);
      ctx.quadraticCurveTo(x0 + side * 25 + sway, -250 + len * 0.5, x0 + side * (10 + k * 30) + sway, -250 + len);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderJumpscare() {
    const js = G.js, t = js.t;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (t > 0.05 && !(t > 0.5 && t < 0.56) && !(t > 0.9 && t < 0.95)) drawFace(t);
    ctx.fillStyle = `rgba(180,0,0,${0.15 + Math.random() * 0.2})`; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.15})`; ctx.fillRect(0, rand(0, H), W, rand(1, 6)); }
    drawGrain(0.35);
    if (G.humans.length > 1 && t > 0.8) text(`J${js.victim.id} fue atrapado`, W / 2, H - 60, 30, '#ff5050', 'center', 'Georgia, serif');
  }

  // ---------------------------------------------------------------- menú y pantallas finales
  function renderMenu() {
    ctx.fillStyle = '#040406'; ctx.fillRect(0, 0, W, H);
    // pasillo de fondo
    // vertical: título arriba, botones al medio y el pasillo con el espectro abajo
    const cy = portrait ? 1100 : 360, titleY = portrait ? 250 : 150, subY = portrait ? 330 : 220, linesY = portrait ? 985 : 568;
    ctx.fillStyle = '#0d0f10'; ctx.fillRect(0, cy - 60, W, 120);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = '#16100c'; ctx.fillRect(60 + i * 160, cy - 140, 70, 80); ctx.fillStyle = '#0b0807'; ctx.fillRect(60 + i * 160, cy + 60, 70, 80); }
    const gx = W / 2 + Math.sin(clock * 0.3) * (W / 2 - 220);
    drawGhost(gx, cy, 0.25 + 0.15 * Math.sin(clock * 1.7), clock, 0, 1.4);
    ctx.drawImage(vignette, 0, 0);
    const flick = Math.random() < 0.04 ? 0.3 : 1;
    ctx.globalAlpha = flick;
    text('PABELLÓN 13', W / 2, titleY, portrait ? 76 : 84, '#d8d0c0', 'center', 'Georgia, serif');
    ctx.globalAlpha = 1;
    text('Sobrevive hasta el amanecer', W / 2, subY, 22, '#a33', 'center', 'Georgia, serif', 'italic');
    for (const b of menuButtons) {
      ctx.fillStyle = 'rgba(30,10,10,0.85)'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = '#7a2a2a'; ctx.lineWidth = 2; ctx.strokeRect(b.x, b.y, b.w, b.h);
      if (b.bots) {
        const s = `Otros estudiantes (bots): ${botCount}` + (touchMode || portrait ? '' : '  ·  B');
        text(s, b.x + b.w / 2, b.y + b.h / 2, portrait ? 20 : 18, botCount ? '#c8bca0' : '#8a8070');
      } else if (b.night) {
        const s = nightMax > 1 ? `Noche ${nightSel}: ${NIGHTS[nightSel - 1].desc}` + (touchMode || portrait ? '' : '  ·  N') : 'Noche 1 · gana para desbloquear la 2';
        text(s, b.x + b.w / 2, b.y + b.h / 2, portrait ? 20 : 16, nightSel > 1 ? '#e0a080' : '#8a8070');
      } else text(b.text, b.x + b.w / 2, b.y + b.h / 2, 22, '#e8d9a8');
    }
    const lines = portrait || touchMode ? [
      'Duerme para ganar oro. Refuerza la puerta',
      'y construye defensas en tu cuarto.',
      'Joystick o toca el mapa para caminar.',
      'Botón Acción: construir, mejorar, reparar.',
      'Usa audífonos.',
    ] : [
      'Duerme en la cama para ganar oro. Refuerza tu puerta y construye defensas en el cuarto.',
      'El espectro golpeará tu puerta. Si la rompe... te atrapa.',
      '1 jugador: WASD/flechas + E/Espacio      2 jugadores: J1 WASD + E  ·  J2 flechas + Enter',
      'Clic: caminar · Arrastrar: mirar · Rueda: zoom · P / Esc: pausa',
      'Usa audífonos.',
    ];
    lines.forEach((l, i) => text(l, W / 2, linesY + i * (portrait ? 34 : 28), portrait ? 18 : 15, i === lines.length - 1 ? '#c66' : '#9a917e'));
    drawGrain(0.1);
  }

  function renderEnd(win) {
    renderGame();
    ctx.fillStyle = win ? 'rgba(40,30,10,0.7)' : 'rgba(0,0,0,0.82)'; ctx.fillRect(0, 0, W, H);
    if (win) {
      const gr = ctx.createLinearGradient(0, H, 0, 0);
      gr.addColorStop(0, 'rgba(255,170,80,0.35)'); gr.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      text('AMANECIÓ', W / 2, H / 2 - 120, 80, '#ffd890', 'center', 'Georgia, serif');
      text(G.night < NIGHTS.length ? `Noche ${G.night} superada` : '¡Sobreviviste a todas las noches!', W / 2, H / 2 - 62, 24, '#ffb86a');
      const alive = G.humans.filter((p) => p.alive).map((p) => 'J' + p.id).join(' y ');
      text(G.humans.length > 1 ? `Sobrevivió: ${alive}` : 'Sobreviviste a la noche.', W / 2, H / 2 - 20, 24, '#f3e6c0');
      const bots = G.players.filter((p) => p.bot);
      if (bots.length) {
        const ok = bots.filter((p) => p.alive).map((p) => p.name);
        text(ok.length ? `También despertaron: ${ok.join(', ')}` : 'Ninguno de los demás despertó.', W / 2, H / 2 + 20, 18, '#b8ad94');
      }
    } else {
      text('NADIE DESPERTÓ', W / 2, H / 2 - 100, 76, '#c03030', 'center', 'Georgia, serif');
      const h = Math.min(G.hour, NIGHT_HOURS - 1);
      text(`Noche ${G.night} · Llegaron hasta las ${h === 0 ? 12 : h}:00 AM · Espectro Nv${Math.max(...G.ghosts.map((gh) => gh.level))}`, W / 2, H / 2 - 20, 22, '#c9bfa8');
    }
    const next = win && G.night < NIGHTS.length;
    const again = G.online && NET.role === 'client' ? 'Esperando al anfitrión...  ·  M: salir de la sala'
      : touchMode ? (next ? `Toca para seguir: Noche ${G.night + 1}` : 'Toca la pantalla para jugar de nuevo')
        : next ? `R: siguiente noche (${G.night + 1})      M: menú` : 'R: jugar de nuevo      M: menú';
    text(again, W / 2, H / 2 + 80, 20, '#e8d9a8');
  }

  function renderPause() {
    renderGame();
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(0, 0, W, H);
    text('PAUSA', W / 2, H / 2 - 70, 60, '#e8d9a8', 'center', 'Georgia, serif');
    if (G.online) text('En línea la noche sigue corriendo para todos.', W / 2, H / 2 - 22, 16, '#c98a7a');
    for (const b of pauseButtons()) {
      ctx.fillStyle = 'rgba(30,10,10,0.85)'; ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = '#7a2a2a'; ctx.lineWidth = 2; ctx.strokeRect(b.x, b.y, b.w, b.h);
      text(b.text, b.x + b.w / 2, b.y + b.h / 2, 22, '#e8d9a8');
    }
    if (!touchMode) text('P / Esc: continuar      M: menú', W / 2, H / 2 + 210, 18, '#9a917e');
  }

  // ---------------------------------------------------------------- en línea (PeerJS / WebRTC)
  // El anfitrión corre la partida completa. Cada invitado manda su entrada { dx, dy, act } cuando cambia,
  // y recibe ~20 veces por segundo una foto del estado más los eventos (sonidos, mensajes, partículas).
  // Los aparatos se encuentran con el servidor público de PeerJS usando el código de la sala.
  const NET_PREFIX = 'pab13-sala-';
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const MAX_HUMANS = 4, SNAP_DT = 1 / 20;
  const ITEM_KEYS = Object.keys(ITEMS);
  Object.assign(NET, {
    peer: null, code: '', guests: [], // anfitrión: [{ conn, id, q: [], last: { dx, dy }, pend: [] }]
    conn: null, myId: 0,              // invitado
    snapT: 0, lastSent: null, started: false,
  });
  const newCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

  // sonido que solo debe oír una persona (moneda, menú): en su aparato y en ningún otro
  function sfxP(p, k) {
    if (p.bot) return;
    if (p.remote) { const g = NET.guests.find((x) => x.id === p.id); if (g) g.pend.push(['s', k, []]); return; }
    quiet(() => SFX[k]());
  }

  // Anfitrión: entrada del invitado. Se aplica en orden, un mensaje por cuadro, para no perder toques ni flechas.
  function netInput(p) {
    const g = NET.guests.find((x) => x.id === p.id), inp = p.input;
    inp.act = false;
    if (!g) { inp.dx = 0; inp.dy = 0; return; }
    while (g.q.length > 6 && !g.q[0].act) g.q.shift(); // si se atrasó, se salta lo que no tenga acción
    const f = g.q.shift();
    if (f) { g.last = { dx: f.dx, dy: f.dy }; inp.act = !!f.act; }
    inp.dx = g.last.dx; inp.dy = g.last.dy;
  }

  function netSay(text, cls = '') { NET.status = text; NET.statusCls = cls; lobbyRender(); }

  function netClose(reason) {
    const was = NET.role;
    try { if (NET.conn) NET.conn.close(); } catch (e) { /* ya cerrada */ }
    for (const g of NET.guests) { try { g.conn.send({ t: 'bye' }); g.conn.close(); } catch (e) { /* ya cerrada */ } }
    try { if (NET.peer) NET.peer.destroy(); } catch (e) { /* ya cerrado */ }
    Object.assign(NET, { role: 'off', peer: null, conn: null, guests: [], myId: 0, started: false, events: [] });
    if (was !== 'off' && reason) { NET.status = reason; NET.statusCls = 'err'; }
    lobbyRender();
  }

  function makePeer(id) {
    const P = window.Peer;
    if (!P) throw new Error('No se cargó PeerJS (vendor/peerjs.min.js).');
    return id ? new P(id, { debug: 0 }) : new P({ debug: 0 });
  }

  // ---- anfitrión
  function hostOpen() {
    netClose();
    NET.role = 'host'; NET.code = newCode();
    netSay('Creando la sala...');
    let peer;
    try { peer = NET.peer = makePeer(NET_PREFIX + NET.code); } catch (e) { netClose(e.message); return; }
    peer.on('open', () => netSay('Sala lista. Comparte el código.', 'ok'));
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id') { hostOpen(); return; } // código ocupado: otro
      if (NET.role === 'host') netSay('Error de conexión: ' + (e.type || e.message), 'err');
    });
    peer.on('connection', (conn) => {
      conn.on('open', () => {
        if (NET.started || NET.guests.length >= MAX_HUMANS - 1) { conn.send({ t: 'full', started: NET.started }); setTimeout(() => conn.close(), 300); return; }
        const used = new Set([1, ...NET.guests.map((g) => g.id)]);
        let id = 2; while (used.has(id)) id++;
        NET.guests.push({ conn, id, q: [], last: { dx: 0, dy: 0 }, pend: [] });
        hostLobbySend();
        SFX.init(); quiet(() => SFX.chime(0));
      });
      conn.on('data', (m) => hostData(conn, m));
      conn.on('close', () => hostLost(conn));
      conn.on('error', () => hostLost(conn));
    });
  }
  function hostLobbySend() {
    const ids = [1, ...NET.guests.map((g) => g.id)];
    for (const g of NET.guests) g.conn.send({ t: 'lobby', code: NET.code, you: g.id, ids, bots: botCount, night: nightSel });
    lobbyRender();
  }
  function hostData(conn, m) {
    const g = NET.guests.find((x) => x.conn === conn);
    if (!g || !m) return;
    if (m.t === 'i') g.q.push({ dx: clamp(+m.dx || 0, -1, 1), dy: clamp(+m.dy || 0, -1, 1), act: !!m.a });
  }
  function hostLost(conn) {
    const i = NET.guests.findIndex((x) => x.conn === conn);
    if (i < 0) return;
    const g = NET.guests[i];
    NET.guests.splice(i, 1);
    if (G && G.online && NET.started) {
      const p = G.players.find((q) => q.id === g.id);
      if (p && p.remote) botTakeOver(p);
    }
    hostLobbySend();
  }
  function hostStart() {
    if (NET.role !== 'host') return;
    NET.started = true;
    const roster = [{ id: 1 }, ...NET.guests.map((g) => ({ id: g.id, conn: g.conn }))].sort((a, b) => a.id - b.id);
    for (const g of NET.guests) { g.q = []; g.last = { dx: 0, dy: 0 }; g.pend = []; }
    NET.events = [];
    lobbyShow(false);
    startGame(1, roster);
    for (const g of NET.guests) g.conn.send({ t: 'start', you: g.id, night: G.night });
    NET.snapT = 0;
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  function makeSnap() {
    return {
      t: 's', ph: G.phase, pt: r2(G.prepT), nt: r2(G.nightT), h: G.hour, res: G.result, sh: r2(G.shake), fl: r2(G.flickerT),
      GH: G.ghosts.map((gh) => [Math.round(gh.x), Math.round(gh.y), r2(gh.alpha), gh.state, gh.level, Math.round(gh.hp), gh.maxHp, r2(gh.flash), r2(gh.stun),
        gh.targetRoom, gh.targetPlayer ? gh.targetPlayer.id : 0, r2(gh.t)]),
      P: G.players.map((p) => [p.id, Math.round(p.x), Math.round(p.y), r2(p.face), r2(p.walk), p.alive ? 1 : 0, p.room, p.onBed ? 1 : 0,
        Math.floor(p.coins), Math.floor(p.energy), p.moving ? 1 : 0,
        p.menu ? [p.menu.room, p.menu.tx, p.menu.ty, p.menu.cat, p.menu.sel] : 0,
        p.prompt ? [p.prompt.text, p.prompt.fn ? 1 : p.prompt.open ? 2 : 0, p.prompt.cost ? p.prompt.cost.o || 0 : 0, p.prompt.cost ? p.prompt.cost.e || 0 : 0] : 0,
        p.bot ? 1 : 0, p.lookIdx, p.bot ? p.name : '', p.color]),
      R: G.rooms.map((r) => [r.door.level, Math.round(r.door.hp), r.door.maxHp, r.door.closed ? 1 : 0, r.door.broken ? 1 : 0, r2(r.door.shake), r2(r.door.flash),
        r.bed.level, r.items.map((it) => [ITEM_KEYS.indexOf(it.k), it.tx, it.ty, it.level, r2(it.pulse), it.rearm > 0 ? 1 : 0, it.owner])]),
      L: G.lamps.map((l) => (l.dead ? 1 : 0)),
      S: G.shots.map((s) => [Math.round(s.x), Math.round(s.y), s.big ? 1 : 0]),
      B: G.bolts.map((b) => [Math.round(b.x1), Math.round(b.y1), Math.round(b.x2), Math.round(b.y2), r2(b.t)]),
    };
  }
  // tras cada cuadro del anfitrión: foto del estado + eventos (los comunes y los de cada uno)
  function hostTick(dt) {
    NET.snapT -= dt;
    if (NET.snapT > 0 || !G) return;
    NET.snapT = SNAP_DT;
    const snap = makeSnap(), ev = NET.events;
    NET.events = [];
    for (const g of NET.guests) {
      snap.e = g.pend.length ? ev.concat(g.pend) : ev; g.pend = [];
      try { g.conn.send(snap); } catch (e) { /* se reintenta en la próxima foto */ }
    }
  }

  // ---- invitado
  function clientJoin(code) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) { netSay('El código tiene 4 letras o números.', 'err'); return; }
    netClose();
    NET.role = 'client'; NET.code = code;
    netSay('Conectando con la sala ' + code + '...');
    let peer;
    try { peer = NET.peer = makePeer(null); } catch (e) { netClose(e.message); return; }
    peer.on('error', (e) => {
      if (NET.role !== 'client') return;
      netClose(e.type === 'peer-unavailable' ? `No existe la sala ${code} (o ya se cerró).` : 'Error de conexión: ' + (e.type || e.message));
    });
    peer.on('open', () => {
      const conn = NET.conn = peer.connect(NET_PREFIX + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => netSay('Conectado. Esperando la sala...', 'ok'));
      conn.on('data', clientData);
      conn.on('close', () => {
        if (NET.role !== 'client') return;
        const inGame = state !== 'menu' && state !== 'lobby';
        netClose('Se cerró la conexión con el anfitrión.');
        if (inGame) { state = 'lobby'; SFX.drone(0); lobbyShow(true); }
      });
    });
  }
  function clientData(m) {
    if (!m || NET.role !== 'client') return;
    if (m.t === 'full') { netClose(m.started ? 'La partida ya empezó. Espera a la siguiente.' : 'La sala está llena.'); return; }
    if (m.t === 'bye') { const inGame = state !== 'lobby'; netClose('El anfitrión cerró la sala.'); if (inGame) { state = 'lobby'; SFX.drone(0); lobbyShow(true); } return; }
    if (m.t === 'lobby') { NET.myId = m.you; NET.lobby = m; lobbyRender(); return; }
    if (m.t === 'start') { NET.myId = m.you; clientStart(m.night); return; }
    if (m.t === 's' && G && G.online) applySnap(m);
  }
  function clientStart(night) {
    SFX.init(); SFX.startDrone(); SFX.drone(0.035);
    lobbyShow(false);
    G = newWorld(clamp(night || 1, 1, NIGHTS.length)); G.online = true;
    NET.lastSent = null;
    enterWorld();
  }
  function clientPlayer(a) {
    let p = G.players.find((q) => q.id === a[0]);
    if (!p) {
      p = makePlayer(a[0], a[1], a[2], a[16], CONTROLS_1P);
      p.local = a[0] === NET.myId;
      G.players.push(p);
      G.players.sort((x, y) => x.id - y.id);
    }
    return p;
  }
  function applySnap(s) {
    const first = !G.snapped; G.snapped = true;
    G.phase = s.ph; G.prepT = s.pt; G.nightT = s.nt; G.hour = s.h;
    if (s.res) G.result = s.res;
    G.shake = Math.max(G.shake, s.sh); G.flickerT = Math.max(G.flickerT, s.fl);
    // espectros (en la foto van todos los de la noche, también los que aún no llegan)
    while (G.ghosts.length < s.GH.length) G.ghosts.push(makeGhost(G.ghosts.length, G.night));
    G.ghosts.length = s.GH.length;
    s.GH.forEach((a, i) => {
      const gh = G.ghosts[i];
      gh.nx = a[0]; gh.ny = a[1]; if (first || dist(gh.x, gh.y, a[0], a[1]) > 200) { gh.x = a[0]; gh.y = a[1]; }
      [gh.alpha, gh.state, gh.level, gh.hp, gh.maxHp, gh.flash, gh.stun, gh.targetRoom] = a.slice(2, 10);
      gh.t = a[11]; gh.tp = a[10];
    });
    let rosterChanged = false;
    for (const q of s.P) {
      const p = clientPlayer(q);
      p.nx = q[1]; p.ny = q[2]; if (first || dist(p.x, p.y, q[1], q[2]) > 120) { p.x = q[1]; p.y = q[2]; }
      p.face = q[3]; p.walk = q[4]; p.alive = !!q[5]; p.room = q[6]; p.onBed = !!q[7]; p.coins = q[8]; p.energy = q[9]; p.moving = !!q[10];
      p.menu = q[11] ? { room: q[11][0], tx: q[11][1], ty: q[11][2], cat: q[11][3], sel: q[11][4] } : null;
      p.prompt = q[12] ? { text: q[12][0], fn: q[12][1] === 1, open: q[12][1] === 2, cost: { o: q[12][2], e: q[12][3] } } : null;
      if (!!q[13] !== !!p.bot) rosterChanged = true;
      p.bot = !!q[13]; if (p.bot) { p.name = q[15]; p.local = false; }
      if (p.lookIdx !== q[14]) { p.lookIdx = q[14]; p.look = LOOKS[q[14]]; }
      p.color = q[16];
    }
    if (rosterChanged || G.humans.length + G.players.filter((p) => p.bot).length !== G.players.length) G.humans = G.players.filter((p) => !p.bot);
    for (const gh of G.ghosts) gh.targetPlayer = G.players.find((p) => p.id === gh.tp) || null;
    s.R.forEach((q, i) => {
      const r = G.rooms[i], d = r.door;
      d.level = q[0]; d.hp = q[1]; d.maxHp = q[2]; d.closed = !!q[3]; d.broken = !!q[4]; d.shake = Math.max(d.shake, q[5]); d.flash = q[6];
      r.bed.level = q[7];
      r.items = q[8].map((it) => ({ k: ITEM_KEYS[it[0]], tx: it[1], ty: it[2], level: it[3], pulse: it[4], rearm: it[5], owner: it[6] }));
    });
    s.L.forEach((dead, i) => { G.lamps[i].dead = !!dead; });
    G.shots = s.S.map((q) => (q[2] ? { x: q[0], y: q[1], size: 6, color: '#ffffff', trail: '#e8e2d0', big: true } : { x: q[0], y: q[1], size: 3, color: '#d8dde6', trail: '#9aa3b0' }));
    G.bolts = s.B.map((q) => ({ x1: q[0], y1: q[1], x2: q[2], y2: q[3], t: q[4] }));
    for (const e of s.e || []) clientEvent(e);
  }
  function clientEvent(e) {
    const k = e[0];
    if (k === 's') { if (SFX[e[1]]) SFX[e[1]](...e[2]); }
    else if (k === 'm') msg(e[1], e[2], e[3]);
    else if (k === 'f') addFloat(e[1], e[2], e[3], e[4]);
    else if (k === 'b') burst(e[1], e[2], e[3], e[4], e[5], e[6]);
    else if (k === 'c') { const p = G.players.find((q) => q.id === e[1]); if (p) { p.alive = false; caughtFx(p); } }
  }
  // invitado: cada cuadro manda su entrada (si cambió), suaviza lo que se mueve y calcula sus efectos
  function clientUpdate(dt) {
    const me = G.players.find((p) => p.local);
    if (me) {
      const inp = me.input;
      inp.dx = 0; inp.dy = 0; inp.act = false;
      if (me.alive && state === 'play') { readKeyboard(me); applyTouch(me); }
      const m = { t: 'i', dx: r2(inp.dx), dy: r2(inp.dy), a: inp.act ? 1 : 0 }, l = NET.lastSent;
      if (!l || l.dx !== m.dx || l.dy !== m.dy || l.a !== m.a) { try { NET.conn.send(m); NET.lastSent = m; } catch (e) { /* conexión cayendo */ } }
    }
    const k = Math.min(1, dt * 14);
    for (const p of G.players) if (p.nx != null) { p.x += (p.nx - p.x) * k; p.y += (p.ny - p.y) * k; }
    for (const gh of G.ghosts) if (gh.nx != null) { gh.x += (gh.nx - gh.x) * k; gh.y += (gh.ny - gh.y) * k; }
    for (const r of G.rooms) { r.door.shake = Math.max(0, r.door.shake - dt); for (const it of r.items) it.pulse = Math.max(0, it.pulse - dt); }
  }

  // ---- sala: panel en HTML encima del canvas (escribir el código es más fácil así, sobre todo en el celular)
  let lobbyEl = null;
  function lobbyBuild() {
    if (lobbyEl) return lobbyEl;
    const st = document.createElement('style');
    st.textContent = `
      #lobby { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 20; width: min(92vw, 460px);
        max-height: 92vh; overflow: auto; box-sizing: border-box;
        background: rgba(12,6,6,0.97); color: #e8d9a8; border: 1px solid #7a2a2a; padding: 18px; font: 15px "Courier New", monospace; }
      #lobby h2 { margin: 0 0 12px; color: #d06060; font: bold 24px Georgia, serif; text-align: center; }
      #lobby p { margin: 8px 0; line-height: 1.4; color: #c9bfa8; }
      #lobby .code { font: bold 54px "Courier New", monospace; letter-spacing: 10px; text-align: center; color: #ffe08a; margin: 6px 0; }
      #lobby button { width: 100%; padding: 12px; margin: 6px 0; background: #3a1414; color: #e8d9a8; border: 1px solid #7a2a2a;
        font: bold 17px "Courier New", monospace; cursor: pointer; }
      #lobby button:hover { background: #5a1c1c; } #lobby button:disabled { opacity: 0.45; cursor: default; }
      #lobby input { width: 100%; box-sizing: border-box; padding: 10px; font: bold 32px "Courier New", monospace; letter-spacing: 10px;
        text-align: center; text-transform: uppercase; background: #1a1010; color: #ffe08a; border: 1px solid #7a2a2a; }
      #lobby .row { display: flex; gap: 8px; } #lobby .row button { flex: 1; }
      #lobby .who { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin: 8px 0; }
      #lobby .who span { padding: 4px 10px; border: 1px solid #5a3a2a; font-weight: bold; }
      #lobby .st { min-height: 18px; font-size: 13px; margin-top: 8px; } #lobby .st.ok { color: #7d7; } #lobby .st.err { color: #f77; }
      #lobby .small { font-size: 12px; color: #8f877a; }`;
    document.head.appendChild(st);
    lobbyEl = document.createElement('div');
    lobbyEl.id = 'lobby'; lobbyEl.hidden = true;
    document.body.appendChild(lobbyEl);
    lobbyEl.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      SFX.init(); quiet(() => SFX.tick());
      const act = b.dataset.a;
      if (act === 'create') hostOpen();
      else if (act === 'join') clientJoin(lobbyEl.querySelector('input').value);
      else if (act === 'start') hostStart();
      else if (act === 'bots') { cycleBots(); if (NET.role === 'host') hostLobbySend(); }
      else if (act === 'night') { cycleNight(); if (NET.role === 'host') hostLobbySend(); }
      else if (act === 'copy') shareLink();
      else if (act === 'leave') { netClose(); NET.status = ''; lobbyRender(); }
      else if (act === 'back') { netClose(); NET.status = ''; lobbyShow(false); state = 'menu'; }
    });
    lobbyEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') clientJoin(e.target.value); });
    return lobbyEl;
  }
  const joinLink = () => `${location.origin}${location.pathname}#${NET.code}`;
  async function shareLink() {
    const url = joinLink();
    try {
      if (navigator.share && touchMode) { await navigator.share({ title: 'Pabellón 13', text: `Sala ${NET.code}`, url }); return; }
      await navigator.clipboard.writeText(url);
      netSay('Enlace copiado. Pégalo en WhatsApp o donde quieras.', 'ok');
    } catch (e) { netSay('Comparte este enlace: ' + url, 'ok'); }
  }
  function lobbyShow(on) {
    lobbyBuild().hidden = !on;
    if (on) { state = 'lobby'; lobbyRender(); }
  }
  function lobbyRender() {
    if (!lobbyEl || lobbyEl.hidden) return;
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const tag = (id, me) => `<span style="color:${PLAYER_COLORS[id - 1]}">J${id}${me ? ' (tú)' : ''}</span>`;
    let h = '<h2>Jugar en línea</h2>';
    const typed = lobbyEl.querySelector('input') ? lobbyEl.querySelector('input').value : (location.hash.slice(1, 5) || '');
    if (NET.role === 'host') {
      const ready = NET.peer && NET.peer.open;
      h += `<p>Código de la sala:</p><div class="code">${ready ? NET.code : '····'}</div>`;
      h += `<button data-a="copy" ${ready ? '' : 'disabled'}>Compartir enlace</button>`;
      h += `<div class="who">${tag(1, true)}${NET.guests.map((g) => tag(g.id)).join('')}</div>`;
      h += `<p class="small">Hasta ${MAX_HUMANS} personas. Los cuartos libres los ocupan bots.</p>`;
      h += `<button data-a="bots">Bots: ${botCount}</button>`;
      h += `<button data-a="night">Noche ${nightSel}: ${NIGHTS[nightSel - 1].desc}</button>`;
      h += `<button data-a="start" ${ready ? '' : 'disabled'}>Empezar (${1 + NET.guests.length} ${NET.guests.length ? 'personas' : 'persona'})</button>`;
      h += '<button data-a="leave">Cerrar sala</button>';
    } else if (NET.role === 'client' && NET.myId) {
      const L = NET.lobby || { ids: [], bots: 0 };
      h += `<p>Estás en la sala <b>${esc(NET.code)}</b>.</p><div class="who">${L.ids.map((id) => tag(id, id === NET.myId)).join('')}</div>`;
      h += `<p>Noche ${L.night || 1} · Bots: ${L.bots}. Esperando a que el anfitrión (J1) empiece...</p>`;
      h += '<button data-a="leave">Salir de la sala</button>';
    } else if (NET.role === 'client') {
      h += '<p>Conectando...</p><button data-a="leave">Cancelar</button>';
    } else {
      h += '<p>Una persona crea la sala y comparte el código. Las demás lo escriben aquí.</p>';
      h += '<button data-a="create">Crear sala</button>';
      h += `<p style="margin-top:16px">Código de una sala:</p><input maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(typed)}">`;
      h += '<button data-a="join">Unirse</button>';
    }
    h += `<div class="st ${NET.statusCls || ''}">${esc(NET.status || '')}</div>`;
    h += '<button data-a="back">Volver al menú</button>';
    lobbyEl.innerHTML = h;
  }

  // ---------------------------------------------------------------- teclas globales
  function onKey(code) {
    if (code === 'KeyF') { toggleFullscreen(); return; }
    if (state === 'menu') {
      if (code === 'Digit1' || code === 'Numpad1') startGame(1);
      if (code === 'Digit2' || code === 'Numpad2') startGame(2);
      if (code === 'Digit3' || code === 'Numpad3') lobbyShow(true);
      if (code === 'KeyB') cycleBots();
      if (code === 'KeyN') cycleNight();
    } else if (state === 'play') {
      if (code === 'KeyP' || code === 'Escape') state = 'paused';
      if (code === 'KeyC') followCam();
    } else if (state === 'paused') {
      if (code === 'KeyP' || code === 'Escape') state = 'play';
      if (code === 'KeyM') toMenu();
    } else if (state === 'over' || state === 'win') {
      if (code === 'KeyR') playAgain();
      if (code === 'KeyM') toMenu();
    }
  }
  // en línea, salir al menú cierra la sala (anfitrión) o deja la sala (invitado)
  function toMenu() {
    if (G && G.online) netClose();
    G = null; state = 'menu'; SFX.drone(0);
  }
  function playAgain() {
    if (!G || !G.online) startGame(mode);
    else if (NET.role === 'host') { NET.started = false; hostStart(); }
  }

  // ---------------------------------------------------------------- bucle principal
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; clock += dt;
    const inMatch = G && state !== 'menu' && state !== 'lobby';
    if (inMatch && G.online && NET.role === 'client') {
      // invitado: la partida la corre el anfitrión; aquí solo se manda la entrada y se dibuja
      clientUpdate(dt); updateFx(dt); updateCamera(dt);
    } else if (state === 'play' || (inMatch && G.online && NET.role === 'host')) {
      // en línea la partida no se detiene por la pausa ni por el susto del anfitrión
      updateGame(dt);
      if (G.online && NET.role === 'host') hostTick(dt);
      updateFx(dt); updateCamera(dt);
    } else if (state === 'paused') updateCamera(dt);
    if (state === 'jumpscare') {
      G.js.t += dt;
      if (G.js.t >= G.js.dur) {
        if (!G.online && !G.humans.some((p) => p.alive)) G.result = 'over';
        state = 'play'; G.flickerT = 1;
      }
    }
    // fin de la noche: cada aparato hace su propio sonido de cierre
    if (G && G.result && (state === 'play' || state === 'paused')) {
      state = G.result;
      quiet(() => { if (state === 'win') { SFX.drone(0); SFX.dawn(); } else SFX.drone(0.02); });
      // ganar desbloquea la noche siguiente y la deja elegida (la revancha la usa)
      if (state === 'win' && G.night < NIGHTS.length) setNight(G.night + 1);
      else if (state === 'over') setNight(G.night);
    }
    if (state === 'menu' || state === 'lobby') renderMenu();
    else if (state === 'play') renderGame();
    else if (state === 'paused') renderPause();
    else if (state === 'jumpscare') renderJumpscare();
    else if (state === 'over') renderEnd(false);
    else if (state === 'win') renderEnd(true);
    pressed.clear();
    requestAnimationFrame(frame);
  }
  setViewport();
  requestAnimationFrame(frame);
  // enlace de invitación (…/#ABCD): abre la sala y se une solo
  if (/^#[A-Za-z0-9]{4}$/.test(location.hash)) { lobbyShow(true); clientJoin(location.hash.slice(1)); }

  // API para el panel de audio (index.html)
  window.PAB_AUDIO = {
    get outputs() { return { ...SFX.outputs }; },
    async set(main, second) {
      SFX.init();
      SFX.outputs = { main, second };
      localStorage.setItem('pab-audio', JSON.stringify(SFX.outputs));
      await SFX.applyOutputs();
    },
    test() {
      SFX.init();
      SFX.knock(1, -0.6); SFX.knock(1, 0, 0.35); SFX.knock(1, 0.6, 0.7);
      SFX.whisper(0); SFX.heartbeat(0.6);
    },
    pause() { if (state === 'play') state = 'paused'; },
  };

  // gancho de solo lectura para pruebas automáticas
  window.__pab = {
    get G() { return G; }, get state() { return state; }, get cam() { return { ...cam }; },
    get net() { return { role: NET.role, code: NET.code, myId: NET.myId, guests: NET.guests.map((g) => g.id), status: NET.status || '' }; },
  };
})();
