/* ---------------------------------------------------------------------------
 * ui.js — HUD und alle Bildschirme (Inventar, Werkbank, Ofen, Menue).
 * Reines DOM + CSS; der Canvas darunter bleibt unberuehrt.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var Blocks = global.Blocks;
  var Icons = global.Icons;
  var Crafting = global.Crafting;
  var doc = global.document;

  function el(id) { return doc.getElementById(id); }
  function make(tag, cls, parent) {
    var n = doc.createElement(tag);
    if (cls) { n.className = cls; }
    if (parent) { parent.appendChild(n); }
    return n;
  }
  function clear(node) { while (node.firstChild) { node.removeChild(node.firstChild); } }
  function show(node, on) { node.style.display = on ? '' : 'none'; }

  function UI(game) {
    this.game = game;
    this.screen = null;              /* null | 'inventory' | 'furnace' | 'menu' | 'dead' */
    this.craftSize = 2;
    this.craftGrid = [null, null, null, null];
    this.craftOut = null;
    this.furnace = null;
    this.paletteBuilt = false;
    this.toastTimer = 0;

    this.root = el('hud');
    this.overlay = el('overlay');
    this.buildHotbar();
    this.buildVitals();
    this.buildInventory();
    this.buildFurnace();
    this.buildMenu();
    this.buildCursor();
    this.bindTouchExtras();
  }

  /* =====================================================================
   * Schnellzugriffsleiste
   * =================================================================== */
  UI.prototype.buildHotbar = function () {
    var self = this;
    var bar = el('hotbar');
    clear(bar);
    this.hotSlots = [];
    for (var i = 0; i < 9; i++) {
      (function (idx) {
        var s = make('div', 'slot hot', bar);
        var c = make('span', 'count', s);
        self.hotSlots.push({ node: s, count: c });
        Compat.on(s, 'mousedown', function (e) {
          Compat.stop(e);
          self.game.selectHotbar(idx);
        });
        Compat.on(s, 'touchstart', function (e) {
          Compat.stop(e);
          self.game.selectHotbar(idx);
        });
      }(i));
    }
  };

  UI.prototype.buildVitals = function () {
    var i;
    var hearts = el('hearts');
    clear(hearts);
    this.heartNodes = [];
    for (i = 0; i < 10; i++) { this.heartNodes.push(make('div', 'pip heart', hearts)); }

    var food = el('foodbar');
    clear(food);
    this.foodNodes = [];
    for (i = 0; i < 10; i++) { this.foodNodes.push(make('div', 'pip food', food)); }

    var air = el('airbar');
    clear(air);
    this.airNodes = [];
    for (i = 0; i < 10; i++) { this.airNodes.push(make('div', 'pip air', air)); }
  };

  /* =====================================================================
   * Inventar + Handwerk
   * =================================================================== */
  UI.prototype.buildInventory = function () {
    var self = this;
    var scr = el('screen-inventory');
    clear(scr);

    var panel = make('div', 'panel', scr);

    var head = make('div', 'panel-head', panel);
    this.invTitle = make('span', 'title', head);
    this.invTitle.appendChild(doc.createTextNode('Inventar'));
    var close = make('button', 'x', head);
    close.appendChild(doc.createTextNode('X'));
    Compat.on(close, 'click', function () { self.game.closeScreen(); });

    /* --- Handwerksbereich --- */
    var craftRow = make('div', 'craft-row', panel);
    this.craftGridNode = make('div', 'grid craft', craftRow);
    make('div', 'arrow', craftRow).appendChild(doc.createTextNode('→'));
    this.craftOutNode = this.makeSlot(make('div', 'grid out', craftRow), -1, 'out');

    /* --- Hauptinventar --- */
    make('div', 'sep', panel);
    this.mainGridNode = make('div', 'grid main', panel);
    this.mainSlots = [];
    var i;
    for (i = 9; i < 36; i++) {
      this.mainSlots.push(this.makeSlot(this.mainGridNode, i, 'inv'));
    }
    make('div', 'sep', panel);
    this.invHotNode = make('div', 'grid hotrow', panel);
    this.invHotSlots = [];
    for (i = 0; i < 9; i++) {
      this.invHotSlots.push(this.makeSlot(this.invHotNode, i, 'inv'));
    }

    /* --- Kreativ-Palette --- */
    var tabs = make('div', 'tabs', panel);
    this.tabInv = make('button', 'tab active', tabs);
    this.tabInv.appendChild(doc.createTextNode('Rucksack'));
    this.tabPal = make('button', 'tab', tabs);
    this.tabPal.appendChild(doc.createTextNode('Alle Blöcke'));
    Compat.on(this.tabInv, 'click', function () { self.showPalette(false); });
    Compat.on(this.tabPal, 'click', function () { self.showPalette(true); });

    this.paletteNode = make('div', 'grid palette', panel);
    show(this.paletteNode, false);

    this.rebuildCraftGrid(2);
  };

  UI.prototype.makeSlot = function (parent, index, kind) {
    var self = this;
    var node = make('div', 'slot', parent);
    var icon = make('div', 'icon', node);
    var count = make('span', 'count', node);
    var rec = { node: node, icon: icon, count: count, index: index, kind: kind };

    function activate(e, right) {
      Compat.stop(e);
      self.onSlotClick(rec, right);
    }
    Compat.on(node, 'mousedown', function (e) {
      activate(e, (e.button === 2) || e.shiftKey);
    });
    Compat.on(node, 'contextmenu', function (e) { Compat.stop(e); });

    /* Touch: kurz = alles, lang = die Haelfte */
    var timer = null;
    Compat.on(node, 'touchstart', function (e) {
      Compat.stop(e);
      var fired = false;
      timer = global.setTimeout(function () { fired = true; self.onSlotClick(rec, true); }, 420);
      node.__fired = function () { return fired; };
    });
    Compat.on(node, 'touchend', function (e) {
      Compat.stop(e);
      if (timer) { global.clearTimeout(timer); timer = null; }
      if (node.__fired && node.__fired()) { return; }
      self.onSlotClick(rec, false);
    });

    return rec;
  };

  UI.prototype.rebuildCraftGrid = function (size) {
    this.craftSize = size;
    this.craftGrid = [];
    for (var i = 0; i < size * size; i++) { this.craftGrid.push(null); }

    clear(this.craftGridNode);
    this.craftGridNode.className = 'grid craft s' + size;
    this.craftSlots = [];
    for (i = 0; i < size * size; i++) {
      this.craftSlots.push(this.makeSlot(this.craftGridNode, i, 'craft'));
    }
    this.updateCraftOutput();
  };

  UI.prototype.updateCraftOutput = function () {
    var out = Crafting.match(this.craftGrid, this.craftSize);
    this.craftOut = out ? { id: out.id, n: out.n } : null;
  };

  /* --- Klicklogik auf Feldern ------------------------------------------- */
  UI.prototype.onSlotClick = function (rec, right) {
    var inv = this.game.inventory;
    var cur = inv.cursor;
    var stack = this.getStack(rec);

    if (rec.kind === 'out') {
      this.takeCraftResult(right);
      this.refresh();
      return;
    }

    if (rec.kind === 'palette') {
      /* Kreativmodus: unbegrenzter Nachschub */
      var id = rec.blockId;
      var n = right ? 1 : Blocks.maxStack(id);
      inv.cursor = { id: id, n: n };
      this.refresh();
      return;
    }

    if (!cur) {
      if (!stack) { return; }
      if (right) {                       /* Haelfte nehmen */
        var half = Math.ceil(stack.n / 2);
        inv.cursor = { id: stack.id, n: half };
        stack.n -= half;
        if (stack.n <= 0) { this.setStack(rec, null); }
      } else {
        inv.cursor = stack;
        this.setStack(rec, null);
      }
    } else {
      if (!stack) {
        if (right) {
          this.setStack(rec, { id: cur.id, n: 1 });
          cur.n -= 1;
          if (cur.n <= 0) { inv.cursor = null; }
        } else {
          this.setStack(rec, cur);
          inv.cursor = null;
        }
      } else if (stack.id === cur.id) {
        var max = Blocks.maxStack(stack.id);
        var give = right ? 1 : cur.n;
        var room = max - stack.n;
        if (give > room) { give = room; }
        stack.n += give;
        cur.n -= give;
        if (cur.n <= 0) { inv.cursor = null; }
      } else {
        this.setStack(rec, cur);
        inv.cursor = stack;
      }
    }

    if (rec.kind === 'craft') { this.updateCraftOutput(); }
    this.refresh();
  };

  UI.prototype.getStack = function (rec) {
    if (rec.kind === 'inv') { return this.game.inventory.get(rec.index); }
    if (rec.kind === 'craft') { return this.craftGrid[rec.index]; }
    if (rec.kind === 'furnace') { return this.furnace ? this.furnace[rec.slot] : null; }
    return null;
  };

  UI.prototype.setStack = function (rec, st) {
    if (rec.kind === 'inv') { this.game.inventory.set(rec.index, st); }
    else if (rec.kind === 'craft') { this.craftGrid[rec.index] = st; }
    else if (rec.kind === 'furnace' && this.furnace) { this.furnace[rec.slot] = st; }
  };

  UI.prototype.takeCraftResult = function (all) {
    var inv = this.game.inventory;
    var guard = 0;
    do {
      this.updateCraftOutput();
      if (!this.craftOut) { break; }
      var out = this.craftOut;
      if (inv.cursor) {
        if (inv.cursor.id !== out.id) { break; }
        if (inv.cursor.n + out.n > Blocks.maxStack(out.id)) { break; }
        inv.cursor.n += out.n;
      } else {
        inv.cursor = { id: out.id, n: out.n };
      }
      Crafting.consume(this.craftGrid, this.craftSize);
      this.game.sound('craft');
    } while (all && guard++ < 64);
    this.updateCraftOutput();
  };

  /* Rueckgabe des Handwerksrasters ins Inventar (beim Schliessen). */
  UI.prototype.dumpCraftGrid = function () {
    var inv = this.game.inventory, i, s;
    for (i = 0; i < this.craftGrid.length; i++) {
      s = this.craftGrid[i];
      if (s) { inv.add(s.id, s.n); this.craftGrid[i] = null; }
    }
    if (inv.cursor) { inv.add(inv.cursor.id, inv.cursor.n); inv.cursor = null; }
    this.updateCraftOutput();
  };

  /* =====================================================================
   * Kreativ-Palette
   * =================================================================== */
  UI.prototype.buildPalette = function () {
    if (this.paletteBuilt) { return; }
    var self = this;
    var list = Blocks.palette;
    var i, id, rec;
    for (i = 0; i < list.length; i++) {
      id = list[i];
      rec = this.makeSlot(this.paletteNode, i, 'palette');
      rec.blockId = id;
      Icons.apply(rec.icon, id);
      rec.node.title = Blocks.getName(id);
    }
    /* Gegenstaende und Werkzeuge hinten anhaengen */
    var extra = [];
    for (var k in Blocks.items) {
      if (Blocks.items.hasOwnProperty(k)) { extra.push(parseInt(k, 10)); }
    }
    extra.sort(function (a, b) { return a - b; });
    for (i = 0; i < extra.length; i++) {
      rec = this.makeSlot(this.paletteNode, list.length + i, 'palette');
      rec.blockId = extra[i];
      Icons.apply(rec.icon, extra[i]);
      rec.node.title = Blocks.getName(extra[i]);
    }
    this.paletteBuilt = true;
  };

  UI.prototype.showPalette = function (on) {
    if (on) { this.buildPalette(); }
    show(this.paletteNode, on);
    show(this.mainGridNode, !on);
    this.tabPal.className = on ? 'tab active' : 'tab';
    this.tabInv.className = on ? 'tab' : 'tab active';
  };

  /* =====================================================================
   * Ofen
   * =================================================================== */
  UI.prototype.buildFurnace = function () {
    var self = this;
    var scr = el('screen-furnace');
    clear(scr);
    var panel = make('div', 'panel', scr);

    var head = make('div', 'panel-head', panel);
    make('span', 'title', head).appendChild(doc.createTextNode('Ofen'));
    var close = make('button', 'x', head);
    close.appendChild(doc.createTextNode('X'));
    Compat.on(close, 'click', function () { self.game.closeScreen(); });

    var body = make('div', 'furnace-body', panel);
    var col = make('div', 'fcol', body);
    this.fInput = this.makeSlot(col, 0, 'furnace'); this.fInput.slot = 'input';
    this.fFlame = make('div', 'flame', col);
    this.fFuel = this.makeSlot(col, 1, 'furnace'); this.fFuel.slot = 'fuel';

    var mid = make('div', 'fmid', body);
    this.fProgress = make('div', 'progress', mid);
    this.fProgressFill = make('div', 'fill', this.fProgress);

    var col2 = make('div', 'fcol', body);
    this.fOutput = this.makeSlot(col2, 2, 'furnace'); this.fOutput.slot = 'output';

    make('div', 'sep', panel);
    this.furnHotNode = make('div', 'grid hotrow', panel);
    this.furnHotSlots = [];
    for (var i = 0; i < 9; i++) {
      this.furnHotSlots.push(this.makeSlot(this.furnHotNode, i, 'inv'));
    }
    make('div', 'sep', panel);
    this.furnMainNode = make('div', 'grid main', panel);
    this.furnMainSlots = [];
    for (i = 9; i < 36; i++) {
      this.furnMainSlots.push(this.makeSlot(this.furnMainNode, i, 'inv'));
    }
  };

  /* =====================================================================
   * Menue / Einstellungen
   * =================================================================== */
  UI.prototype.buildMenu = function () {
    var self = this;
    var g = this.game;
    var scr = el('screen-menu');
    clear(scr);
    var panel = make('div', 'panel menu', scr);

    make('div', 'panel-head', panel).appendChild(doc.createTextNode('Pause'));

    var btns = make('div', 'btnrow', panel);
    function button(label, fn) {
      var b = make('button', 'mc-btn', btns);
      b.appendChild(doc.createTextNode(label));
      Compat.on(b, 'click', function (e) { Compat.stop(e); fn(); });
      return b;
    }
    button('Weiterspielen', function () { g.closeScreen(); });
    button('Speichern', function () { g.save(); });
    button('Laden', function () { g.load(); });
    button('Neue Welt', function () { g.confirmNewWorld(); });
    this.modeBtn = button('Modus: –', function () { g.toggleCreative(); });

    make('div', 'sep', panel);
    var opts = make('div', 'options', panel);

    function slider(label, min, max, step, get, set, fmt) {
      var row = make('div', 'orow', opts);
      var lab = make('label', '', row);
      var val = make('span', 'val', row);
      var inp = make('input', '', row);
      inp.type = 'range';
      inp.min = min; inp.max = max; inp.step = step;
      inp.value = get();
      function upd() {
        val.innerHTML = '';
        val.appendChild(doc.createTextNode(fmt ? fmt(inp.value) : inp.value));
      }
      lab.appendChild(doc.createTextNode(label));
      upd();
      Compat.on(inp, 'input', function () { set(parseFloat(inp.value)); upd(); });
      Compat.on(inp, 'change', function () { set(parseFloat(inp.value)); upd(); });
      return { input: inp, update: function () { inp.value = get(); upd(); } };
    }

    function toggle(label, get, set) {
      var row = make('div', 'orow', opts);
      make('label', '', row).appendChild(doc.createTextNode(label));
      var b = make('button', 'mc-btn small', row);
      function upd() {
        b.innerHTML = '';
        b.appendChild(doc.createTextNode(get() ? 'An' : 'Aus'));
      }
      upd();
      Compat.on(b, 'click', function (e) { Compat.stop(e); set(!get()); upd(); });
      return { update: upd };
    }

    this.optRefs = [];
    this.optRefs.push(slider('Sichtweite', 8, 96, 4,
      function () { return g.settings.renderDistance; },
      function (v) { g.setRenderDistance(v); },
      function (v) { return v + ' Blöcke'; }));

    this.optRefs.push(slider('Auflösung', 1, 10, 1,
      function () { return g.settings.pixelScale; },
      function (v) { g.setPixelScale(v); },
      function (v) { return '1:' + v; }));

    this.optRefs.push(slider('Sichtfeld', 50, 100, 5,
      function () { return g.settings.fov; },
      function (v) { g.setFov(v); },
      function (v) { return v + '°'; }));

    this.optRefs.push(slider('Empfindlichkeit', 1, 20, 1,
      function () { return Math.round(g.input.sensitivity * 4000); },
      function (v) {
        g.input.sensitivity = v / 4000;
        g.input.touchSensitivity = v / 1800;
        g.settings.sensitivity = v;
      }));

    this.optRefs.push(toggle('Texturen',
      function () { return g.settings.textures; },
      function (v) { g.setTextures(v); }));

    this.optRefs.push(toggle('Wolken',
      function () { return g.settings.clouds; },
      function (v) { g.setClouds(v); }));

    this.optRefs.push(toggle('Automatisch anpassen',
      function () { return g.settings.adaptive; },
      function (v) { g.settings.adaptive = v; }));

    this.optRefs.push(toggle('Dauerlauf (2DS)',
      function () { return g.input.autoWalk; },
      function (v) { g.input.autoWalk = v; }));

    this.optRefs.push(toggle('Y invertieren',
      function () { return g.input.invertY; },
      function (v) { g.input.invertY = v; }));

    this.optRefs.push(toggle('Bildschirmtasten',
      function () { return g.settings.touchControls; },
      function (v) { g.setTouchControls(v); }));

    make('div', 'sep', panel);
    var info = make('div', 'menu-info', panel);
    info.appendChild(doc.createTextNode(
      'WASD laufen · Maus umsehen · Linksklick abbauen · ' +
      'Rechtsklick setzen · E Inventar · F fliegen · G Modus · ' +
      'Q wegwerfen · F3 Debug'));
  };

  UI.prototype.refreshMenu = function () {
    var i;
    for (i = 0; i < this.optRefs.length; i++) {
      if (this.optRefs[i].update) { this.optRefs[i].update(); }
    }
    if (this.modeBtn) {
      this.modeBtn.innerHTML = '';
      this.modeBtn.appendChild(doc.createTextNode(
        'Modus: ' + (this.game.player.creative ? 'Kreativ' : 'Überleben')));
    }
  };

  /* =====================================================================
   * Cursor-Stapel (folgt der Maus)
   * =================================================================== */
  UI.prototype.buildCursor = function () {
    var self = this;
    this.cursorNode = make('div', 'cursor-stack', doc.body);
    this.cursorIcon = make('div', 'icon', this.cursorNode);
    this.cursorCount = make('span', 'count', this.cursorNode);
    show(this.cursorNode, false);

    Compat.on(doc, 'mousemove', function (e) {
      self.cursorNode.style.left = (e.clientX + 10) + 'px';
      self.cursorNode.style.top = (e.clientY + 10) + 'px';
    });
  };

  UI.prototype.bindTouchExtras = function () {
    var self = this;
    var t = el('btn-inv');
    if (t) {
      Compat.on(t, 'click', function (e) { Compat.stop(e); self.game.toggleInventory(); });
    }
    var m = el('btn-menu');
    if (m) {
      Compat.on(m, 'click', function (e) { Compat.stop(e); self.game.toggleMenu(); });
    }
  };

  /* =====================================================================
   * Aktualisierung
   * =================================================================== */
  UI.prototype.renderSlot = function (rec, stack) {
    if (!stack) {
      if (rec.__id !== 0) {
        Icons.apply(rec.icon, 0);
        rec.__id = 0;
      }
      if (rec.__n !== 0) { rec.count.innerHTML = ''; rec.__n = 0; }
      return;
    }
    if (rec.__id !== stack.id) {
      Icons.apply(rec.icon, stack.id);
      rec.__id = stack.id;
      rec.node.title = Blocks.getName(stack.id);
    }
    if (rec.__n !== stack.n) {
      rec.count.innerHTML = '';
      if (stack.n > 1) { rec.count.appendChild(doc.createTextNode(String(stack.n))); }
      rec.__n = stack.n;
    }
  };

  UI.prototype.refresh = function () {
    var inv = this.game.inventory;
    var i;

    for (i = 0; i < 9; i++) {
      var hs = this.hotSlots[i];
      var st = inv.get(i);
      if (hs.__id !== (st ? st.id : 0)) {
        Icons.apply(hs.node, st ? st.id : 0);
        hs.__id = st ? st.id : 0;
      }
      var n = st ? st.n : 0;
      if (hs.__n !== n) {
        hs.count.innerHTML = '';
        if (n > 1) { hs.count.appendChild(doc.createTextNode(String(n))); }
        hs.__n = n;
      }
      hs.node.className = 'slot hot' + (i === inv.selected ? ' sel' : '');
    }

    if (this.screen === 'inventory') {
      for (i = 0; i < this.mainSlots.length; i++) {
        this.renderSlot(this.mainSlots[i], inv.get(this.mainSlots[i].index));
      }
      for (i = 0; i < this.invHotSlots.length; i++) {
        this.renderSlot(this.invHotSlots[i], inv.get(this.invHotSlots[i].index));
      }
      for (i = 0; i < this.craftSlots.length; i++) {
        this.renderSlot(this.craftSlots[i], this.craftGrid[i]);
      }
      this.renderSlot(this.craftOutNode, this.craftOut);
    } else if (this.screen === 'furnace' && this.furnace) {
      this.renderSlot(this.fInput, this.furnace.input);
      this.renderSlot(this.fFuel, this.furnace.fuel);
      this.renderSlot(this.fOutput, this.furnace.output);
      for (i = 0; i < this.furnHotSlots.length; i++) {
        this.renderSlot(this.furnHotSlots[i], inv.get(this.furnHotSlots[i].index));
      }
      for (i = 0; i < this.furnMainSlots.length; i++) {
        this.renderSlot(this.furnMainSlots[i], inv.get(this.furnMainSlots[i].index));
      }
      var f = this.furnace;
      this.fProgressFill.style.width =
        Math.round(Math.min(1, f.cook / global.Smelting.TIME) * 100) + '%';
      this.fFlame.className = 'flame' + (f.burn > 0 ? ' lit' : '');
    }

    /* Cursor-Stapel */
    if (inv.cursor) {
      show(this.cursorNode, true);
      if (this.cursorNode.__id !== inv.cursor.id) {
        Icons.apply(this.cursorIcon, inv.cursor.id);
        this.cursorNode.__id = inv.cursor.id;
      }
      this.cursorCount.innerHTML = '';
      if (inv.cursor.n > 1) {
        this.cursorCount.appendChild(doc.createTextNode(String(inv.cursor.n)));
      }
    } else {
      show(this.cursorNode, false);
      this.cursorNode.__id = -1;
    }
  };

  UI.prototype.updateVitals = function () {
    var p = this.game.player;
    var i, v;

    var creative = p.creative;
    show(el('vitals'), !creative);
    if (creative) { return; }

    for (i = 0; i < 10; i++) {
      v = p.health - i * 2;
      this.heartNodes[i].className = 'pip heart' +
        (v >= 2 ? ' full' : (v >= 1 ? ' half' : ''));
    }
    for (i = 0; i < 10; i++) {
      v = p.food - i * 2;
      this.foodNodes[i].className = 'pip food' +
        (v >= 2 ? ' full' : (v >= 1 ? ' half' : ''));
    }
    var showAir = p.air < p.maxAir;
    show(el('airbar'), showAir);
    if (showAir) {
      var bubbles = Math.ceil(p.air / p.maxAir * 10);
      for (i = 0; i < 10; i++) {
        this.airNodes[i].className = 'pip air' + (i < bubbles ? ' full' : '');
      }
    }
  };

  UI.prototype.setItemName = function (text) {
    var n = el('itemname');
    if (this.__itemName === text) { return; }
    this.__itemName = text;
    n.innerHTML = '';
    if (text) { n.appendChild(doc.createTextNode(text)); }
    n.className = text ? 'visible' : '';
  };

  UI.prototype.toast = function (msg, secs) {
    var n = el('toast');
    n.innerHTML = '';
    n.appendChild(doc.createTextNode(msg));
    n.className = 'visible';
    this.toastTimer = secs || 2.2;
  };

  UI.prototype.tick = function (dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) { el('toast').className = ''; }
    }
  };

  UI.prototype.setDebug = function (lines) {
    var n = el('debug');
    n.innerHTML = '';
    for (var i = 0; i < lines.length; i++) {
      var d = make('div', '', n);
      d.appendChild(doc.createTextNode(lines[i]));
    }
  };

  /* =====================================================================
   * Bildschirme wechseln
   * =================================================================== */
  UI.prototype.openScreen = function (name) {
    this.screen = name;
    show(this.overlay, !!name);
    show(el('screen-inventory'), name === 'inventory');
    show(el('screen-furnace'), name === 'furnace');
    show(el('screen-menu'), name === 'menu');
    show(el('screen-dead'), name === 'dead');
    if (name === 'menu') { this.refreshMenu(); }
    if (name) { this.refresh(); }
  };

  UI.prototype.openInventory = function (tableSize) {
    this.rebuildCraftGrid(tableSize || 2);
    this.invTitle.innerHTML = '';
    this.invTitle.appendChild(doc.createTextNode(
      tableSize === 3 ? 'Werkbank' : 'Inventar'));
    this.showPalette(false);
    show(this.tabPal, this.game.player.creative);
    this.openScreen('inventory');
  };

  UI.prototype.openFurnace = function (furnace) {
    this.furnace = furnace;
    this.openScreen('furnace');
  };

  global.UI = UI;
}(this));
