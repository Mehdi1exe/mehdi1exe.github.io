/* ---------------------------------------------------------------------------
 * game.js — Spielschleife, Abbauen/Setzen, Tag-Nacht-Wechsel, Speicherstand
 * und die automatische Qualitaetsanpassung.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var Blocks = global.Blocks;
  var B = Blocks.B;
  var defs = Blocks.defs;
  var doc = global.document;

  var SAVE_KEY = 'mc_html_save_v1';
  var DAY_LENGTH = 600;          /* Sekunden pro voller Zyklus */
  var REACH = 5.0;
  var PLACE_COOLDOWN = 0.18;

  /* --- Qualitaetsvorgaben ------------------------------------------------
   * rayBudget statt fester pixelScale: die Kosten des Raycasters haengen an
   * der Zahl der Strahlen, nicht an der Fenstergroesse. Aus Budget und
   * tatsaechlicher Anzeigegroesse ergibt sich der Skalierungsfaktor — so
   * trifft dieselbe Vorgabe auf einem 400x240-Handheld und auf einem
   * 2560x1440-Monitor jeweils die gleiche Bildrate.
   */
  var PRESETS = {
    /* Bewusst defensiv: der NetFront-Browser des 3DS/2DS hat keinen JIT.
       Lieber grob starten — die Nachregelung in adapt() erhoeht die
       Aufloesung binnen Sekunden, wenn das Geraet Luft hat. */
    nintendo: { sx: 64,  sy: 48, sz: 64,  renderDistance: 16, rayBudget: 3000,
                textures: true,  clouds: false, adaptive: true, relight: 8 },
    low:      { sx: 96,  sy: 56, sz: 96,  renderDistance: 24, rayBudget: 18000,
                textures: true,  clouds: true,  adaptive: true, relight: 10 },
    medium:   { sx: 128, sy: 64, sz: 128, renderDistance: 36, rayBudget: 40000,
                textures: true,  clouds: true,  adaptive: true, relight: 13 },
    high:     { sx: 160, sy: 64, sz: 160, renderDistance: 48, rayBudget: 75000,
                textures: true,  clouds: true,  adaptive: true, relight: 16 }
  };

  /* =====================================================================
   * Kleine Tonerzeugung — ohne Audiodateien, faellt still aus,
   * wenn der Browser keine Web Audio API hat (u. a. auf dem 2DS).
   * =================================================================== */
  function Sfx() {
    this.ok = false;
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) { return; }
      this.ctx = new AC();
      this.ok = true;
      this.volume = 0.25;
    } catch (e) { this.ok = false; }
  }

  Sfx.prototype.resume = function () {
    if (this.ok && this.ctx.resume) { try { this.ctx.resume(); } catch (e) {} }
  };

  Sfx.prototype.noise = function (dur, freq, gainv, type) {
    if (!this.ok) { return; }
    try {
      var ctx = this.ctx, t = ctx.currentTime;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), t + dur);
      g.gain.setValueAtTime(gainv * this.volume, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t); osc.stop(t + dur);
    } catch (e) {}
  };

  Sfx.prototype.play = function (kind) {
    if (!this.ok) { return; }
    switch (kind) {
      case 'break': this.noise(0.13, 220, 0.5, 'square'); break;
      case 'place': this.noise(0.08, 400, 0.4, 'square'); break;
      case 'step':  this.noise(0.05, 150, 0.22, 'triangle'); break;
      case 'craft': this.noise(0.10, 640, 0.35, 'sine'); break;
      case 'hurt':  this.noise(0.22, 160, 0.55, 'sawtooth'); break;
      case 'eat':   this.noise(0.09, 300, 0.3, 'triangle'); break;
      default: break;
    }
  };

  /* Bildschirmtasten standardmaessig zeigen, wenn Maus + Pointer Lock nicht
     zur Verfuegung stehen oder das Fenster zu klein fuer Tastaturspiel ist.
     Der Menuepunkt "Bildschirmtasten" ueberschreibt das dauerhaft. */
  function defaultTouchControls() {
    if (Compat.hasTouch || Compat.isHandheld) { return true; }
    if (!Compat.hasPointerLock) { return true; }
    var w = global.innerWidth || (global.screen && global.screen.width) || 1024;
    var h = global.innerHeight || (global.screen && global.screen.height) || 768;
    return (w <= 520 || h <= 400);
  }

  /* =====================================================================
   * Spiel
   * =================================================================== */
  function Game(opts) {
    opts = opts || {};
    this.canvas = doc.getElementById('view');
    this.presetName = opts.preset || Compat.suggestedPreset;

    var p = PRESETS[this.presetName] || PRESETS.medium;
    this.settings = {
      renderDistance: p.renderDistance,
      rayBudget: p.rayBudget,
      autoRes: true,            /* aus, sobald der Regler von Hand bewegt wird */
      pixelScale: 3,            /* Platzhalter, wird aus dem Budget berechnet */
      fov: 70,
      textures: p.textures,
      clouds: p.clouds,
      adaptive: p.adaptive,
      sensitivity: 10,
      touchControls: defaultTouchControls(),
      touchUserSet: false       /* true, sobald der Menuepunkt benutzt wurde */
    };
    this.worldSize = { sx: p.sx, sy: p.sy, sz: p.sz };
    this.relightRadius = p.relight || 16;

    this.sfx = new Sfx();
    this.time = DAY_LENGTH * 0.28;      /* Vormittag */
    this.env = { daylight: 1, sunAngle: 0, time: 0 };

    this.mineTarget = null;
    this.mineProgress = 0;
    this.placeTimer = 0;
    this.furnaces = {};
    this.debugOn = false;
    this.paused = false;
    this.running = false;

    this.frameTimes = [];
    this.fps = 0;
    this.adaptTimer = 0;
    this.stepTimer = 0;

    this.loadSettings();

    /* Wurde die Vorgabe ausdruecklich per ?preset= verlangt, gewinnt sie
       gegen die gespeicherten Qualitaetswerte — sonst haette der Aufruf
       keinerlei Wirkung, sobald einmal etwas gespeichert wurde. Persoenliche
       Vorlieben (Empfindlichkeit, Bildschirmtasten) bleiben erhalten. */
    if (opts.forcePreset) {
      this.settings.renderDistance = p.renderDistance;
      this.settings.rayBudget = p.rayBudget;
      this.settings.textures = p.textures;
      this.settings.clouds = p.clouds;
      this.settings.adaptive = p.adaptive;
      this.settings.autoRes = true;
    }
  }

  /* --- Start ------------------------------------------------------------ */
  Game.prototype.boot = function (savedString) {
    var self = this;
    this.setLoading(true, 0, 'Welt wird erzeugt');

    if (savedString) {
      global.setTimeout(function () {
        try {
          self.applySave(savedString);
          self.finishBoot();
        } catch (e) {
          self.setLoading(true, 0, 'Speicherstand defekt – neue Welt');
          global.setTimeout(function () { self.newWorld(); }, 600);
        }
      }, 30);
      return;
    }
    this.newWorld();
  };

  Game.prototype.newWorld = function (seed) {
    var self = this;
    var ws = this.worldSize;
    this.world = new global.World({
      sx: ws.sx, sy: ws.sy, sz: ws.sz,
      seed: seed || ((Math.random() * 0x7ffffff) | 0)
    });
    this.world.relightRadius = this.relightRadius;
    this.furnaces = {};
    this.setLoading(true, 0.02, 'Gelaende');

    this.world.generateAsync(function (pct, label) {
      self.setLoading(true, pct, label);
    }, function () {
      var spawn = self.world.findSpawn();
      self.player = new global.Player(self.world, spawn);
      self.inventory = new global.Inventory();
      self.giveStartingItems();
      self.finishBoot();
    });
  };

  /* Kleine Starthilfe: eine Holzspitzhacke, Bretter und eine Werkbank —
     damit ist die Rezeptkette sofort erreichbar, ohne den Anfang zu
     verschenken. */
  Game.prototype.giveStartingItems = function () {
    var inv = this.inventory;
    inv.add(Blocks.toolId.pickaxe_wood, 1);
    inv.add(B.PLANKS, 16);
    inv.add(B.CRAFTING_TABLE, 1);
    inv.add(B.GLOWSTONE, 2);
  };

  Game.prototype.finishBoot = function () {
    if (!this.player) {
      var spawn = this.world.findSpawn();
      this.player = new global.Player(this.world, spawn);
    }
    if (!this.inventory) { this.inventory = new global.Inventory(); }

    this.input = new global.Input(this.canvas);
    this.input.sensitivity = this.settings.sensitivity / 4000;
    this.input.touchSensitivity = this.settings.sensitivity / 1800;

    this.renderer = new global.Renderer(this.canvas, this.world, {
      maxDist: this.settings.renderDistance,
      fov: this.settings.fov,
      pixelScale: this.settings.pixelScale,
      useTextures: this.settings.textures,
      showClouds: this.settings.clouds
    });

    this.ui = new global.UI(this);
    if (!this.settings.touchUserSet) {
      this.settings.touchControls = defaultTouchControls();
    }
    this.setTouchControls(this.settings.touchControls, false);
    this.ui.refresh();
    this.ui.updateVitals();

    this.handleResize();
    var self = this;
    Compat.on(global, 'resize', function () { self.handleResize(); });
    Compat.on(global, 'orientationchange', function () {
      global.setTimeout(function () { self.handleResize(); }, 250);
    });

    this.setLoading(false);
    this.running = true;
    this.lastTime = Compat.now();
    this.loop();
    this.ui.toast('Willkommen! E = Inventar, F = Fliegen', 4);
  };

  /* --- Ladebildschirm ---------------------------------------------------- */
  Game.prototype.setLoading = function (on, pct, label) {
    var node = doc.getElementById('loading');
    if (!node) { return; }
    node.style.display = on ? '' : 'none';
    if (!on) { return; }
    var bar = doc.getElementById('loadbar');
    var txt = doc.getElementById('loadtext');
    if (bar) { bar.style.width = Math.round((pct || 0) * 100) + '%'; }
    if (txt && label) {
      txt.innerHTML = '';
      txt.appendChild(doc.createTextNode(label + ' … ' + Math.round((pct || 0) * 100) + '%'));
    }
  };

  /* --- Groessenanpassung ------------------------------------------------- */
  /* Die eigentliche Anzeigegroesse steht per CSS auf 100 %; hier wird nur der
     Zeichenpuffer nachgezogen. Weil resize-Events auf manchen Geraeten fehlen
     oder zu frueh feuern (Layout noch nicht fertig, Bildschirmwechsel auf dem
     3DS), prueft loop() die Groesse zusaetzlich regelmaessig nach. */
  Game.prototype.measure = function () {
    var cv = this.canvas;
    var wrap = doc.getElementById('app');
    var w = cv.clientWidth || wrap.clientWidth || global.innerWidth || 0;
    var h = cv.clientHeight || wrap.clientHeight || global.innerHeight || 0;
    if (w < 1 || h < 1) { return null; }        /* Layout steht noch nicht */
    return { w: w, h: h };
  };

  Game.prototype.handleResize = function () {
    var m = this.measure();
    if (!m) {
      /* Noch keine brauchbaren Masse — mit einem Notformat starten und
         beim naechsten Durchlauf erneut messen. */
      if (!this.renderer.dw) { this.renderer.resize(320, 240); }
      return;
    }
    if (m.w === this.renderer.dw && m.h === this.renderer.dh) { return; }
    this.renderer.resize(m.w, m.h);
    if (this.settings.autoRes) { this.applyRayBudget(); }
  };

  /* Skalierungsfaktor so waehlen, dass rw*rh ungefaehr dem Budget entspricht. */
  Game.prototype.applyRayBudget = function () {
    var px = this.renderer.dw * this.renderer.dh;
    var s = Math.sqrt(px / this.settings.rayBudget);
    s = Math.round(s);
    if (s < 1) { s = 1; }
    if (s > 12) { s = 12; }
    this.settings.pixelScale = s;
    this.renderer.setPixelScale(s);
  };

  /* =====================================================================
   * Hauptschleife
   * =================================================================== */
  Game.prototype.loop = function () {
    var self = this;
    if (!this.running) { return; }

    var now = Compat.now();
    var dt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (dt > 0.25) { dt = 0.25; }
    if (dt < 0) { dt = 0; }

    /* Alle 20 Bilder nachmessen — deckt fehlende resize-Events und den
       Bildschirmwechsel des 3DS-Browsers ab. */
    this.sizeCheck = (this.sizeCheck || 0) + 1;
    if (this.sizeCheck >= 20) { this.sizeCheck = 0; this.handleResize(); }

    this.update(dt);
    this.draw();

    /* Bildzeit fuer FPS-Anzeige und Qualitaetsregelung */
    var spent = Compat.now() - now;
    this.frameTimes.push(spent);
    if (this.frameTimes.length > 20) { this.frameTimes.shift(); }
    this.adapt(dt, spent);

    Compat.raf(function () { self.loop(); });
  };

  Game.prototype.update = function (dt) {
    var ui = this.ui;
    ui.tick(dt);

    this.handleEvents();

    /* Tag-Nacht */
    this.time += dt;
    var prog = (this.time % DAY_LENGTH) / DAY_LENGTH;
    var ang = prog * Math.PI * 2;
    var elev = Math.sin(ang);
    var day = (elev + 0.22) / 0.85;
    if (day < 0.05) { day = 0.05; }
    if (day > 1) { day = 1; }
    this.env.daylight = day;
    this.env.sunAngle = ang;
    this.env.time = this.time;

    /* Oefen laufen auch bei geschlossenem Fenster weiter */
    var k;
    for (k in this.furnaces) {
      if (this.furnaces.hasOwnProperty(k)) { this.furnaces[k].update(dt); }
    }
    if (ui.screen === 'furnace') { ui.refresh(); }

    if (this.paused || ui.screen) {
      this.input.releaseAll();
      return;
    }

    /* Blick */
    var look = this.input.consumeLook();
    if (look.x || look.y) { this.player.look(look.x, look.y); }

    /* Bewegung */
    var st = this.input.poll();
    var hpBefore = this.player.health;
    this.player.update(dt, st);
    if (this.player.health < hpBefore) { this.sfx.play('hurt'); }

    /* Schrittgeraeusche */
    var hs = Math.sqrt(this.player.vx * this.player.vx + this.player.vz * this.player.vz);
    if (this.player.onGround && hs > 1) {
      this.stepTimer += dt * hs;
      if (this.stepTimer > 2.6) { this.stepTimer = 0; this.sfx.play('step'); }
    }

    if (this.player.dead) {
      var cause = doc.getElementById('deadcause');
      if (cause) {
        cause.innerHTML = '';
        cause.appendChild(doc.createTextNode('Ursache: ' + (this.player.lastCause || 'unbekannt')));
      }
      this.ui.openScreen('dead');
      return;
    }

    /* Zielerfassung, Abbauen, Setzen */
    this.updateTargeting(dt);

    /* Anzeige */
    ui.updateVitals();
    this.updateItemName();
    if (this.debugOn) { this.updateDebug(); }
  };

  Game.prototype.draw = function () {
    var cam = this.player.getCamera();
    var sel = this.mineTarget;
    if (sel) { sel.progress = this.mineProgress; }
    this.renderer.render(cam, this.env, sel);
    this.drawDamageFlash();
  };

  Game.prototype.drawDamageFlash = function () {
    var f = doc.getElementById('flash');
    if (!f) { return; }
    var p = this.player;
    var a = 0;
    if (p.damageFlash > 0) { a = p.damageFlash * 0.45; }
    if (p.inLava) { a = Math.max(a, 0.4); }
    if (a > 0) {
      f.style.display = '';
      f.style.background = p.inLava ? 'rgba(220,90,10,' + a + ')'
                                    : 'rgba(190,20,20,' + a + ')';
    } else {
      f.style.display = 'none';
    }
  };

  /* =====================================================================
   * Zielen, Abbauen, Setzen
   * =================================================================== */
  Game.prototype.updateTargeting = function (dt) {
    var cam = this.player.getCamera();
    var hit = this.renderer.pick(cam, REACH, false);

    if (!hit.hit) {
      this.mineTarget = null;
      this.mineProgress = 0;
    } else {
      if (!this.mineTarget || this.mineTarget.x !== hit.x ||
          this.mineTarget.y !== hit.y || this.mineTarget.z !== hit.z) {
        this.mineProgress = 0;
      }
      this.mineTarget = hit;
    }

    if (this.placeTimer > 0) { this.placeTimer -= dt; }

    /* Gedrueckt gehalten ODER seit dem letzten Takt einmal angetippt. Der
       Latch ist noetig, weil bei niedriger Bildrate ein kurzer Tipp sonst
       komplett zwischen zwei Takte faellt. */
    var mining = this.input.mine || this.input.consumeMineEdge();
    var placing = this.input.place || this.input.consumePlaceEdge();

    if (mining && this.mineTarget) {
      /* Mindestschritt, damit auch ein einzelner Tipp sichtbar vorankommt. */
      var step = dt > 0.05 ? dt : 0.05;
      this.mineProgress += step / this.breakTime(this.mineTarget.block);
      this.mineIdle = 0;
      if (this.mineProgress >= 1) {
        this.breakBlock(this.mineTarget);
        this.mineProgress = 0;
      }
    } else {
      /* Fortschritt erst nach kurzer Pause verwerfen — sonst liesse sich
         ein Block per Tippen nie abbauen. */
      this.mineIdle = (this.mineIdle || 0) + dt;
      if (this.mineIdle > 0.6) { this.mineProgress = 0; }
    }

    /* Setzen / Benutzen */
    if (placing && this.placeTimer <= 0) {
      this.useOrPlace();
      this.placeTimer = PLACE_COOLDOWN;
    }
  };

  Game.prototype.breakTime = function (id) {
    if (this.player.creative) { return 0.06; }
    var d = defs[id];
    if (!d || d.hardness < 0) { return 1e9; }        /* Grundgestein */
    if (d.hardness === 0) { return 0.05; }
    var tool = this.inventory.bestTool(d.tool);
    var t;
    if (d.tool && tool) { t = d.hardness * 1.5 / tool.speed; }
    else if (!d.tool && tool) { t = d.hardness * 1.5 / (tool.speed * 0.5); }
    else { t = d.hardness * 2.6; }
    return t < 0.06 ? 0.06 : t;
  };

  Game.prototype.breakBlock = function (hit) {
    var id = hit.block;
    var d = defs[id];
    if (!d || d.hardness < 0) { return; }

    this.world.setBlock(hit.x, hit.y, hit.z, B.AIR);
    this.removeFurnaceAt(hit.x, hit.y, hit.z);
    this.sfx.play('break');

    if (this.player.creative) { return; }

    /* Beute einsammeln */
    if (id === B.LEAVES || id === B.BIRCH_LEAVES) {
      if (Math.random() < 0.05) { this.inventory.add(Blocks.I.APPLE, 1); }
      return;
    }
    var drop = d.drop;
    if (!drop) { return; }
    var n = d.dropCount || 1;
    var left = this.inventory.add(drop, n);
    if (left > 0) { this.ui.toast('Inventar voll'); }
    this.ui.refresh();
  };

  Game.prototype.useOrPlace = function () {
    var hit = this.mineTarget;
    var p = this.player;
    var inv = this.inventory;

    /* 1. Blockinteraktion (Werkbank, Ofen) — ausser beim Schleichen */
    if (hit && hit.hit && !p.sneaking) {
      if (hit.block === B.CRAFTING_TABLE) { this.openCraftingTable(); return; }
      if (hit.block === B.FURNACE) { this.openFurnaceAt(hit.x, hit.y, hit.z); return; }
    }

    /* 2. Essen */
    var held = inv.held();
    if (held && Blocks.FOOD[held.id]) {
      if (p.eat(Blocks.FOOD[held.id])) {
        inv.consumeSelected(1);
        this.sfx.play('eat');
        this.ui.refresh();
      }
      return;
    }

    /* 3. Block setzen */
    if (!hit || !hit.hit || !held) { return; }
    if (Blocks.isItem(held.id)) { return; }
    var d = defs[held.id];
    if (!d || !d.placeable) { return; }

    var x = hit.px, y = hit.py, z = hit.pz;
    if (!this.world.inBounds(x, y, z)) { return; }
    var existing = this.world.get(x, y, z);
    if (existing !== B.AIR && !defs[existing].liquid) { return; }
    if (d.col && p.intersectsBlock(x, y, z)) { return; }

    this.world.setBlock(x, y, z, held.id);
    if (held.id === B.FURNACE) { this.furnaces[x + ',' + y + ',' + z] = new global.Furnace(); }
    this.sfx.play('place');
    if (!p.creative) {
      inv.consumeSelected(1);
      this.ui.refresh();
    }
  };

  /* --- Werkbank / Ofen ---------------------------------------------------- */
  Game.prototype.openCraftingTable = function () {
    this.ui.openInventory(3);
    this.releasePointer();
  };

  Game.prototype.openFurnaceAt = function (x, y, z) {
    var key = x + ',' + y + ',' + z;
    if (!this.furnaces[key]) { this.furnaces[key] = new global.Furnace(); }
    this.ui.openFurnace(this.furnaces[key]);
    this.releasePointer();
  };

  Game.prototype.removeFurnaceAt = function (x, y, z) {
    var key = x + ',' + y + ',' + z;
    var f = this.furnaces[key];
    if (!f) { return; }
    /* Inhalt zurueckgeben */
    var slots = ['input', 'fuel', 'output'], i, s;
    for (i = 0; i < slots.length; i++) {
      s = f[slots[i]];
      if (s) { this.inventory.add(s.id, s.n); }
    }
    delete this.furnaces[key];
  };

  /* =====================================================================
   * Ereignisse aus der Eingabe
   * =================================================================== */
  Game.prototype.handleEvents = function () {
    var evs = this.input.drain();
    var i, e;
    for (i = 0; i < evs.length; i++) {
      e = evs[i];
      switch (e.name) {
        case 'hotbar': this.selectHotbar(e.data); break;
        case 'scroll': this.scrollHotbar(e.data); break;
        case 'inventory': this.toggleInventory(); break;
        case 'escape': this.onEscape(); break;
        case 'fly': this.toggleFly(); break;
        case 'gamemode': this.toggleCreative(); break;
        case 'drop': this.dropSelected(); break;
        case 'respawn': if (this.player.dead) { this.respawn(); } break;
        case 'debug': this.toggleDebug(); break;
        case 'save': this.save(); break;
        case 'menu': this.toggleMenu(); break;
        case 'tapMine': this.tapMine(); break;
        case 'tapPlace': this.useOrPlace(); break;
        case 'locked': this.sfx.resume(); break;
        case 'unlocked': if (!this.ui.screen) { this.toggleMenu(); } break;
        default: break;
      }
    }
  };

  /* Auf Touchgeraeten: ein Tipp baut den Zielblock in einem Rutsch ab. */
  Game.prototype.tapMine = function () {
    if (!this.mineTarget) { return; }
    var t = this.breakTime(this.mineTarget.block);
    if (this.player.creative || t <= 0.4) { this.breakBlock(this.mineTarget); }
    else { this.mineProgress += 0.34; }
  };

  Game.prototype.selectHotbar = function (i) {
    if (i < 0 || i > 8) { return; }
    this.inventory.selected = i;
    this.ui.refresh();
    this.showHeldName();
  };

  Game.prototype.scrollHotbar = function (dir) {
    var s = this.inventory.selected + dir;
    if (s < 0) { s = 8; }
    if (s > 8) { s = 0; }
    this.selectHotbar(s);
  };

  Game.prototype.showHeldName = function () {
    var h = this.inventory.held();
    this.heldNameTimer = 1.8;
    this.ui.setItemName(h ? Blocks.getName(h.id) : '');
  };

  Game.prototype.updateItemName = function () {
    if (this.heldNameTimer > 0) {
      this.heldNameTimer -= 1 / 60;
      if (this.heldNameTimer <= 0) { this.ui.setItemName(''); }
    }
  };

  Game.prototype.dropSelected = function () {
    var s = this.inventory.held();
    if (!s) { return; }
    this.inventory.consumeSelected(1);
    this.ui.refresh();
    this.ui.toast('Weggeworfen: ' + Blocks.getName(s.id));
  };

  Game.prototype.toggleFly = function () {
    this.player.flying = !this.player.flying;
    if (this.player.flying) { this.player.vy = 0; }
    this.ui.toast(this.player.flying ? 'Fliegen an' : 'Fliegen aus');
  };

  Game.prototype.toggleCreative = function () {
    var p = this.player;
    p.creative = !p.creative;
    if (!p.creative) { p.flying = false; }
    this.ui.toast(p.creative ? 'Kreativmodus' : 'Überlebensmodus');
    this.ui.updateVitals();
    this.ui.refreshMenu();
  };

  Game.prototype.toggleDebug = function () {
    this.debugOn = !this.debugOn;
    var n = doc.getElementById('debug');
    n.style.display = this.debugOn ? '' : 'none';
  };

  Game.prototype.toggleInventory = function () {
    if (this.ui.screen === 'inventory') { this.closeScreen(); }
    else { this.ui.openInventory(2); this.releasePointer(); }
  };

  Game.prototype.toggleMenu = function () {
    if (this.ui.screen === 'menu') { this.closeScreen(); }
    else { this.ui.openScreen('menu'); this.releasePointer(); }
  };

  Game.prototype.onEscape = function () {
    if (this.ui.screen) { this.closeScreen(); }
    else { this.toggleMenu(); }
  };

  Game.prototype.closeScreen = function () {
    if (this.ui.screen === 'inventory') { this.ui.dumpCraftGrid(); }
    if (this.ui.screen === 'furnace') { this.ui.furnace = null; }
    this.ui.openScreen(null);
    this.ui.refresh();
    this.input.releaseAll();
    this.saveSettings();
  };

  Game.prototype.releasePointer = function () {
    if (this.input.locked) { Compat.exitPointerLock(); }
  };

  Game.prototype.respawn = function () {
    this.player.respawn();
    this.ui.openScreen(null);
    this.ui.updateVitals();
  };

  /* =====================================================================
   * Einstellungen
   * =================================================================== */
  Game.prototype.setRenderDistance = function (v) {
    this.settings.renderDistance = v;
    this.renderer.maxDist = v;
    this.saveSettings();
  };
  /* Vom Regler aufgerufen: schaltet die Budgetautomatik ab. */
  Game.prototype.setPixelScale = function (v) {
    this.settings.autoRes = false;
    this.applyPixelScale(v);
    this.saveSettings();
  };
  /* Intern (Budget und Nachregelung) — laesst autoRes unangetastet. */
  Game.prototype.applyPixelScale = function (v) {
    this.settings.pixelScale = v;
    this.renderer.setPixelScale(v);
  };
  Game.prototype.setFov = function (v) {
    this.settings.fov = v;
    this.renderer.setFov(v);
    this.saveSettings();
  };
  Game.prototype.setTextures = function (v) {
    this.settings.textures = v;
    this.renderer.useTextures = v;
    this.saveSettings();
  };
  Game.prototype.setClouds = function (v) {
    this.settings.clouds = v;
    this.renderer.showClouds = v;
    this.saveSettings();
  };
  /* fromUser=true merkt sich die Entscheidung dauerhaft. Ohne dieses Flag
     wuerde eine automatisch eingeschaltete Tastenleiste (etwa nach einer
     Sitzung im kleinen Fenster) auch am Rechner kleben bleiben. */
  Game.prototype.setTouchControls = function (v, fromUser) {
    this.settings.touchControls = v;
    if (fromUser !== false) { this.settings.touchUserSet = true; }
    var t = doc.getElementById('touch');
    if (t) { t.style.display = v ? '' : 'none'; }
    this.saveSettings();
  };

  Game.prototype.saveSettings = function () {
    if (!Compat.storage.available) { return; }
    var s = this.settings;
    Compat.storage.set('mc_settings', [
      s.renderDistance, s.pixelScale, s.fov, s.textures ? 1 : 0,
      s.clouds ? 1 : 0, s.adaptive ? 1 : 0, s.sensitivity,
      s.touchControls ? 1 : 0, s.autoRes ? 1 : 0, s.rayBudget,
      s.touchUserSet ? 1 : 0
    ].join(','));
  };

  Game.prototype.loadSettings = function () {
    if (!Compat.storage.available) { return; }
    var raw = Compat.storage.get('mc_settings');
    if (!raw) { return; }
    var a = raw.split(',');
    if (a.length < 7) { return; }
    var s = this.settings;
    s.renderDistance = parseFloat(a[0]) || s.renderDistance;
    s.pixelScale = parseFloat(a[1]) || s.pixelScale;
    s.fov = parseFloat(a[2]) || s.fov;
    s.textures = a[3] === '1';
    s.clouds = a[4] === '1';
    s.adaptive = a[5] === '1';
    s.sensitivity = parseFloat(a[6]) || s.sensitivity;
    if (a.length > 7) { s.touchControls = a[7] === '1'; }
    if (a.length > 9) {
      s.autoRes = a[8] === '1';
      s.rayBudget = parseFloat(a[9]) || s.rayBudget;
    }
    if (a.length > 10) { s.touchUserSet = a[10] === '1'; }
  };

  /* =====================================================================
   * Automatische Qualitaetsanpassung
   * =================================================================== */
  Game.prototype.adapt = function (dt, spent) {
    var n = this.frameTimes.length;
    if (n < 10) { return; }
    var sum = 0, i;
    for (i = 0; i < n; i++) { sum += this.frameTimes[i]; }
    var avg = sum / n;
    this.fps = avg > 0 ? Math.round(1000 / Math.max(avg, 1)) : 0;

    if (!this.settings.adaptive) { return; }
    this.adaptTimer += dt;
    if (this.adaptTimer < 1.2) { return; }
    this.adaptTimer = 0;

    /* Zielkorridor 13–42 ms Rechenzeit pro Bild. Ausserhalb wird die interne
       Aufloesung um eine Stufe nachgezogen; die Wartezeit von 1.2 s zwischen
       Anpassungen verhindert Pendeln. */
    var scale = this.settings.pixelScale;
    if (avg > 42 && scale < 12) { this.applyPixelScale(scale + 1); }
    else if (avg < 13 && scale > 1) { this.applyPixelScale(scale - 1); }
  };

  Game.prototype.updateDebug = function () {
    var p = this.player, w = this.world;
    var lines = [
      'FPS ' + this.fps + '   ' + this.renderer.rw + 'x' + this.renderer.rh +
        ' (1:' + this.settings.pixelScale + ')',
      'XYZ ' + p.x.toFixed(1) + ' / ' + p.y.toFixed(1) + ' / ' + p.z.toFixed(1),
      'Welt ' + w.sx + 'x' + w.sy + 'x' + w.sz + '  Sicht ' + this.settings.renderDistance,
      'Zeit ' + Math.floor((this.time % DAY_LENGTH) / DAY_LENGTH * 24) + ':00' +
        '  Licht ' + this.env.daylight.toFixed(2),
      'Modus ' + (p.creative ? 'Kreativ' : 'Überleben') + (p.flying ? ' + Fliegen' : '')
    ];
    if (this.mineTarget) {
      lines.push('Ziel ' + Blocks.getName(this.mineTarget.block) +
                 ' @ ' + this.mineTarget.x + ',' + this.mineTarget.y + ',' + this.mineTarget.z);
    }
    this.ui.setDebug(lines);
  };

  /* =====================================================================
   * Speichern / Laden
   * =================================================================== */
  Game.prototype.save = function () {
    if (!Compat.storage.available) {
      this.ui.toast('Speichern nicht möglich (kein localStorage)');
      return;
    }
    var p = this.player;
    var payload = [
      'v1',
      [p.x, p.y, p.z, p.yaw, p.pitch, p.health, p.food, p.creative ? 1 : 0,
       p.flying ? 1 : 0, this.time].join(';'),
      this.inventory.serialize(),
      this.serializeFurnaces(),
      this.world.serialize()
    ].join('\n');

    if (Compat.storage.set(SAVE_KEY, payload)) {
      this.ui.toast('Welt gespeichert (' + Math.round(payload.length / 1024) + ' kB)');
    } else {
      this.ui.toast('Speichern fehlgeschlagen – zu wenig Platz');
    }
  };

  Game.prototype.serializeFurnaces = function () {
    var out = [], k, f;
    function st(s) { return s ? (s.id + ':' + s.n) : ''; }
    for (k in this.furnaces) {
      if (this.furnaces.hasOwnProperty(k)) {
        f = this.furnaces[k];
        out.push(k + '=' + st(f.input) + '|' + st(f.fuel) + '|' + st(f.output) +
                 '|' + f.burn.toFixed(1) + '|' + f.cook.toFixed(1));
      }
    }
    return out.join(';');
  };

  Game.prototype.load = function () {
    var raw = Compat.storage.get(SAVE_KEY);
    if (!raw) { this.ui.toast('Kein Speicherstand gefunden'); return; }
    this.running = false;
    var self = this;
    this.setLoading(true, 0.1, 'Welt wird geladen');
    global.setTimeout(function () {
      try {
        self.applySave(raw);
        self.setLoading(false);
        self.ui.openScreen(null);
        self.renderer.world = self.world;
        self.player.world = self.world;
        self.running = true;
        self.lastTime = Compat.now();
        self.loop();
        self.ui.refresh();
        self.ui.toast('Welt geladen');
      } catch (e) {
        self.setLoading(false);
        self.running = true;
        self.lastTime = Compat.now();
        self.loop();
        self.ui.toast('Speicherstand konnte nicht gelesen werden');
      }
    }, 30);
  };

  Game.prototype.applySave = function (raw) {
    var parts = raw.split('\n');
    if (parts[0] !== 'v1') { throw new Error('Version'); }

    this.world = global.World.deserialize(parts[4]);
    this.world.relightRadius = this.relightRadius;

    var st = parts[1].split(';');
    var spawn = { x: parseFloat(st[0]), y: parseFloat(st[1]), z: parseFloat(st[2]) };
    this.player = new global.Player(this.world, spawn);
    this.player.yaw = parseFloat(st[3]);
    this.player.pitch = parseFloat(st[4]);
    this.player.health = parseFloat(st[5]);
    this.player.food = parseFloat(st[6]);
    this.player.creative = st[7] === '1';
    this.player.flying = st[8] === '1';
    this.time = parseFloat(st[9]) || 0;

    this.inventory = new global.Inventory();
    this.inventory.deserialize(parts[2]);

    this.furnaces = {};
    if (parts[3]) { this.deserializeFurnaces(parts[3]); }
  };

  Game.prototype.deserializeFurnaces = function (str) {
    var entries = str.split(';'), i, eq, key, f, fields;
    function parse(s) {
      if (!s) { return null; }
      var c = s.split(':');
      return { id: parseInt(c[0], 10), n: parseInt(c[1], 10) };
    }
    for (i = 0; i < entries.length; i++) {
      if (!entries[i]) { continue; }
      eq = entries[i].indexOf('=');
      key = entries[i].substring(0, eq);
      fields = entries[i].substring(eq + 1).split('|');
      f = new global.Furnace();
      f.input = parse(fields[0]);
      f.fuel = parse(fields[1]);
      f.output = parse(fields[2]);
      f.burn = parseFloat(fields[3]) || 0;
      f.cook = parseFloat(fields[4]) || 0;
      this.furnaces[key] = f;
    }
  };

  Game.prototype.confirmNewWorld = function () {
    if (!global.confirm || global.confirm('Neue Welt erzeugen? Nicht gespeicherter Fortschritt geht verloren.')) {
      this.running = false;
      this.ui.openScreen(null);
      var self = this;
      global.setTimeout(function () {
        self.player = null;
        self.inventory = null;
        self.newWorld();
      }, 30);
    }
  };

  Game.prototype.sound = function (k) { this.sfx.play(k); };

  /* =====================================================================
   * Einstieg
   * =================================================================== */
  Game.start = function (opts) {
    var g = new Game(opts);
    global.game = g;
    var saved = null;
    if (Compat.storage.available && (!opts || opts.autoload !== false)) {
      saved = Compat.storage.get(SAVE_KEY);
    }
    g.boot(saved);
    return g;
  };

  Game.PRESETS = PRESETS;
  global.Game = Game;
}(this));
