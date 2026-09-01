/* ---------------------------------------------------------------------------
 * input.js — Tastatur, Maus (mit und ohne Pointer Lock) sowie Touch/Stylus.
 *
 * Wichtig fuer den 2DS: der NetFront-Browser kennt keine Touch-Events, er
 * erzeugt beim Stylus-Kontakt gewoehnliche Mausereignisse. Alle Zeiger-
 * eingaben laufen deshalb ueber eine gemeinsame Abstraktion, und es wird
 * nie mehr als ein Kontaktpunkt gleichzeitig vorausgesetzt.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var doc = global.document;

  var K = {
    W: 87, A: 65, S: 83, D: 68, Q: 81, E: 69, F: 70, R: 82, T: 84, G: 71,
    SPACE: 32, SHIFT: 16, CTRL: 17, ALT: 18, ESC: 27, TAB: 9, ENTER: 13,
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    N1: 49, N9: 57, F3: 114, F5: 116, PLUS: 187, MINUS: 189
  };

  function Input(canvas) {
    this.canvas = canvas;
    this.keys = {};
    this.locked = false;

    this.state = {
      forward: 0, strafe: 0,
      jump: false, sneak: false, sprint: false
    };

    this.lookX = 0; this.lookY = 0;      /* aufgelaufene Blickaenderung */
    this.mine = false;                   /* Abbauen gedrueckt          */
    this.place = false;                  /* Platzieren gedrueckt       */
    /* Rastet beim Druck ein und bleibt gesetzt, bis das Spiel es abholt.
       Ohne diese Latches gehen kurze Tipper verloren, wenn zwischen
       Druck und Loslassen kein Spieltakt liegt — auf einem 2DS mit
       wenigen Bildern pro Sekunde ist genau das der Regelfall. */
    this.placeEdge = false;
    this.mineEdge = false;
    this.events = [];                    /* Aktionen fuer game.js      */

    this.virtual = { forward: 0, strafe: 0, jump: false, sneak: false, sprint: false };
    this.autoWalk = false;

    this.dragLook = false;
    this.dragId = null;
    this.lastX = 0; this.lastY = 0;
    this.dragMoved = 0;
    this.dragStart = 0;

    this.sensitivity = 0.0026;
    this.touchSensitivity = 0.0060;
    this.invertY = false;
    this.enabled = true;

    this.bindKeyboard();
    this.bindPointer();
    this.bindVirtual();
  }

  Input.K = K;

  Input.prototype.push = function (name, data) {
    this.events.push({ name: name, data: data });
  };

  Input.prototype.drain = function () {
    var e = this.events;
    this.events = [];
    return e;
  };

  /* --- Tastatur ---------------------------------------------------------- */
  Input.prototype.bindKeyboard = function () {
    var self = this;

    Compat.on(doc, 'keydown', function (e) {
      if (!self.enabled) { return; }
      var c = e.keyCode || e.which;
      if (self.keys[c]) { Compat.stop(e); return; }
      self.keys[c] = true;

      if (c >= K.N1 && c <= K.N9) { self.push('hotbar', c - K.N1); }
      else if (c === K.E) { self.push('inventory'); }
      else if (c === K.ESC) { self.push('escape'); }
      else if (c === K.F) { self.push('fly'); }
      else if (c === K.Q) { self.push('drop'); }
      else if (c === K.R) { self.push('respawn'); }
      else if (c === K.G) { self.push('gamemode'); }
      else if (c === K.F3) { self.push('debug'); }
      else if (c === K.F5) { self.push('save'); }

      /* Pfeiltasten und Leertaste duerfen die Seite nicht scrollen. */
      if (c === K.SPACE || (c >= K.LEFT && c <= K.DOWN) || c === K.TAB) {
        Compat.stop(e);
      }
    });

    Compat.on(doc, 'keyup', function (e) {
      self.keys[e.keyCode || e.which] = false;
    });

    /* Fokusverlust: alles loslassen, sonst laeuft der Spieler weiter. */
    Compat.on(global, 'blur', function () {
      self.keys = {};
      self.mine = false;
      self.place = false;
    });
  };

  /* --- Zeiger (Maus + Touch ueber eine gemeinsame Abstraktion) ----------- */
  Input.prototype.bindPointer = function () {
    var self = this;
    var cv = this.canvas;

    function pos(e) {
      var r = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { left: 0, top: 0 };
      var cx, cy;
      if (e.touches && e.touches.length) { cx = e.touches[0].clientX; cy = e.touches[0].clientY; }
      else if (e.changedTouches && e.changedTouches.length) {
        cx = e.changedTouches[0].clientX; cy = e.changedTouches[0].clientY;
      } else { cx = e.clientX; cy = e.clientY; }
      return { x: cx - r.left, y: cy - r.top };
    }

    /* Pointer Lock: Blick ueber movementX/Y, Klicks direkt als Aktion. */
    Compat.on(cv, 'mousedown', function (e) {
      if (!self.enabled) { return; }
      Compat.stop(e);
      if (Compat.hasPointerLock && !self.locked && !Compat.hasTouch) {
        Compat.requestPointerLock(cv);
        return;
      }
      if (self.locked) {
        if (e.button === 2) { self.place = true; self.placeEdge = true; }
        else { self.mine = true; self.mineEdge = true; }
        return;
      }
      /* ohne Lock: ziehen zum Umsehen, kurzer Tipp = Abbauen */
      var p = pos(e);
      self.dragLook = true;
      self.lastX = p.x; self.lastY = p.y;
      self.dragMoved = 0;
      self.dragStart = Compat.now();
      self.dragButton = e.button || 0;
    });

    Compat.on(doc, 'mousemove', function (e) {
      if (!self.enabled) { return; }
      if (self.locked) {
        var mx = e.movementX || e.webkitMovementX || e.mozMovementX || 0;
        var my = e.movementY || e.webkitMovementY || e.mozMovementY || 0;
        self.lookX += mx * self.sensitivity;
        self.lookY += my * self.sensitivity * (self.invertY ? -1 : 1);
        return;
      }
      if (!self.dragLook) { return; }
      var p = pos(e);
      var dx = p.x - self.lastX, dy = p.y - self.lastY;
      self.lastX = p.x; self.lastY = p.y;
      self.dragMoved += Math.abs(dx) + Math.abs(dy);
      self.lookX += dx * self.touchSensitivity;
      self.lookY += dy * self.touchSensitivity * (self.invertY ? -1 : 1);
    });

    Compat.on(doc, 'mouseup', function (e) {
      if (self.locked) {
        if (e.button === 2) { self.place = false; }
        else { self.mine = false; }
        return;
      }
      if (!self.dragLook) { return; }
      self.dragLook = false;
      /* kurzer Tipp ohne nennenswerte Bewegung = Aktion auf das Ziel */
      if (self.dragMoved < 12 && (Compat.now() - self.dragStart) < 400) {
        if (self.dragButton === 2) { self.push('tapPlace'); }
        else { self.push('tapMine'); }
      }
    });

    /* Touch-Geraete (Smartphone/Tablet): eigener Pfad, damit Scrollen aus ist */
    Compat.on(cv, 'touchstart', function (e) {
      if (!self.enabled) { return; }
      Compat.stop(e);
      var p = pos(e);
      self.dragLook = true;
      self.lastX = p.x; self.lastY = p.y;
      self.dragMoved = 0;
      self.dragStart = Compat.now();
      self.dragButton = 0;
    });
    Compat.on(cv, 'touchmove', function (e) {
      if (!self.enabled || !self.dragLook) { return; }
      Compat.stop(e);
      var p = pos(e);
      var dx = p.x - self.lastX, dy = p.y - self.lastY;
      self.lastX = p.x; self.lastY = p.y;
      self.dragMoved += Math.abs(dx) + Math.abs(dy);
      self.lookX += dx * self.touchSensitivity;
      self.lookY += dy * self.touchSensitivity * (self.invertY ? -1 : 1);
    });
    Compat.on(cv, 'touchend', function (e) {
      if (!self.dragLook) { return; }
      Compat.stop(e);
      self.dragLook = false;
      if (self.dragMoved < 14 && (Compat.now() - self.dragStart) < 400) {
        self.push('tapMine');
      } else if (self.dragMoved < 14) {
        self.push('tapPlace');            /* langes Halten = setzen */
      }
    });

    Compat.on(cv, 'contextmenu', function (e) { Compat.stop(e); });

    Compat.on(cv, 'mousewheel', function (e) { self.wheel(e); });
    Compat.on(cv, 'DOMMouseScroll', function (e) { self.wheel(e); });
    Compat.on(cv, 'wheel', function (e) { self.wheel(e); });

    function lockChange() {
      self.locked = (Compat.pointerLockElement() === cv);
      self.push(self.locked ? 'locked' : 'unlocked');
    }
    Compat.on(doc, 'pointerlockchange', lockChange);
    Compat.on(doc, 'webkitpointerlockchange', lockChange);
    Compat.on(doc, 'mozpointerlockchange', lockChange);
  };

  Input.prototype.wheel = function (e) {
    if (!this.enabled) { return; }
    var d = e.wheelDelta ? -e.wheelDelta : (e.deltaY || e.detail || 0);
    this.push('scroll', d > 0 ? 1 : -1);
    Compat.stop(e);
  };

  /* --- Bildschirmtasten -------------------------------------------------- */
  /* Jedes Element mit data-act wird zu einer Taste; gedrueckt gehalten
     wirkt es dauerhaft, ein Tipp loest ein einmaliges Ereignis aus. */
  Input.prototype.bindVirtual = function () {
    var self = this;
    var nodes = doc.querySelectorAll ? doc.querySelectorAll('[data-act]') : [];
    var i;

    function down(act, node) {
      switch (act) {
        case 'up': self.virtual.forward = 1; break;
        case 'down': self.virtual.forward = -1; break;
        case 'left': self.virtual.strafe = -1; break;
        case 'right': self.virtual.strafe = 1; break;
        case 'jump': self.virtual.jump = true; break;
        case 'sneak': self.virtual.sneak = true; break;
        case 'sprint': self.virtual.sprint = !self.virtual.sprint; break;
        case 'mine': self.mine = true; self.mineEdge = true; break;
        case 'place': self.place = true; self.placeEdge = true; break;
        default: self.push(act); break;
      }
      if (node) { node.className += ' pressed'; }
    }

    function up(act, node) {
      switch (act) {
        case 'up': case 'down': self.virtual.forward = 0; break;
        case 'left': case 'right': self.virtual.strafe = 0; break;
        case 'jump': self.virtual.jump = false; break;
        case 'sneak': self.virtual.sneak = false; break;
        case 'mine': self.mine = false; break;
        case 'place': self.place = false; break;
        default: break;
      }
      if (node) { node.className = node.className.replace(/\s*pressed/g, ''); }
    }

    function attach(node) {
      var act = node.getAttribute('data-act');
      var held = false;

      function onDown(e) {
        Compat.stop(e);
        if (held) { return; }
        held = true;
        down(act, node);
      }
      function onUp(e) {
        if (!held) { return; }
        held = false;
        Compat.stop(e);
        up(act, node);
      }

      Compat.on(node, 'mousedown', onDown);
      Compat.on(node, 'touchstart', onDown);
      Compat.on(node, 'mouseup', onUp);
      Compat.on(node, 'mouseleave', onUp);
      Compat.on(node, 'touchend', onUp);
      Compat.on(node, 'touchcancel', onUp);
      Compat.on(node, 'contextmenu', function (e) { Compat.stop(e); });
    }

    for (i = 0; i < nodes.length; i++) { attach(nodes[i]); }
    this.rebindVirtual = function () {
      var ns = doc.querySelectorAll('[data-act]');
      for (var j = 0; j < ns.length; j++) {
        if (!ns[j].__bound) { ns[j].__bound = true; attach(ns[j]); }
      }
    };
    for (i = 0; i < nodes.length; i++) { nodes[i].__bound = true; }
  };

  /* --- Zusammenfuehrung -------------------------------------------------- */
  Input.prototype.poll = function () {
    var k = this.keys, s = this.state, v = this.virtual;

    var f = 0, st = 0;
    if (k[K.W] || k[K.UP]) { f += 1; }
    if (k[K.S] || k[K.DOWN]) { f -= 1; }
    if (k[K.A] || k[K.LEFT]) { st -= 1; }
    if (k[K.D] || k[K.RIGHT]) { st += 1; }

    if (v.forward) { f = v.forward; }
    if (v.strafe) { st = v.strafe; }
    if (this.autoWalk && f === 0) { f = 1; }

    s.forward = f;
    s.strafe = st;
    s.jump = !!k[K.SPACE] || v.jump;
    s.sneak = !!k[K.SHIFT] || v.sneak;
    s.sprint = !!k[K.CTRL] || v.sprint;
    return s;
  };

  Input.prototype.consumeLook = function () {
    var r = { x: this.lookX, y: this.lookY };
    this.lookX = 0; this.lookY = 0;
    return r;
  };

  Input.prototype.consumePlaceEdge = function () {
    var e = this.placeEdge;
    this.placeEdge = false;
    return e;
  };

  Input.prototype.consumeMineEdge = function () {
    var e = this.mineEdge;
    this.mineEdge = false;
    return e;
  };

  Input.prototype.releaseAll = function () {
    this.keys = {};
    this.mine = false;
    this.place = false;
    this.mineEdge = false;
    this.placeEdge = false;
    this.virtual.forward = 0;
    this.virtual.strafe = 0;
    this.virtual.jump = false;
    this.virtual.sneak = false;
    this.dragLook = false;
  };

  global.Input = Input;
}(this));
