/* ---------------------------------------------------------------------------
 * inventory.js — Inventar, Handwerksrezepte (2x2 und 3x3) und Ofenlogik.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Blocks = global.Blocks;
  var B = Blocks.B;
  var I = Blocks.I;
  var TID = Blocks.toolId;

  var HOTBAR = 9;
  var MAIN = 27;
  var TOTAL = HOTBAR + MAIN;      /* 0..8 Schnellzugriff, 9..35 Rucksack */

  /* --- Inventar --------------------------------------------------------- */
  function Inventory() {
    this.slots = [];
    for (var i = 0; i < TOTAL; i++) { this.slots[i] = null; }
    this.selected = 0;
    this.cursor = null;           /* Stapel "an der Maus" */
  }

  Inventory.HOTBAR = HOTBAR;
  Inventory.TOTAL = TOTAL;

  Inventory.prototype.get = function (i) { return this.slots[i] || null; };
  Inventory.prototype.set = function (i, st) { this.slots[i] = st || null; };
  Inventory.prototype.held = function () { return this.slots[this.selected]; };

  Inventory.prototype.add = function (id, n) {
    if (!id || n <= 0) { return 0; }
    var max = Blocks.maxStack(id);
    var i, s;

    /* zuerst vorhandene Stapel auffuellen */
    for (i = 0; i < TOTAL && n > 0; i++) {
      s = this.slots[i];
      if (s && s.id === id && s.n < max) {
        var room = max - s.n;
        var give = n < room ? n : room;
        s.n += give; n -= give;
      }
    }
    /* dann freie Plaetze — Schnellzugriff zuerst */
    for (i = 0; i < TOTAL && n > 0; i++) {
      if (!this.slots[i]) {
        var put = n < max ? n : max;
        this.slots[i] = { id: id, n: put };
        n -= put;
      }
    }
    return n;                      /* Rest, der nicht passte */
  };

  Inventory.prototype.count = function (id) {
    var i, c = 0;
    for (i = 0; i < TOTAL; i++) {
      if (this.slots[i] && this.slots[i].id === id) { c += this.slots[i].n; }
    }
    return c;
  };

  Inventory.prototype.consumeSelected = function (n) {
    var s = this.slots[this.selected];
    if (!s) { return false; }
    s.n -= (n || 1);
    if (s.n <= 0) { this.slots[this.selected] = null; }
    return true;
  };

  /* Bestes Werkzeug des gewuenschten Typs — die Hand zaehlt als Stufe 0. */
  Inventory.prototype.bestTool = function (type) {
    var s = this.slots[this.selected];
    if (s && Blocks.isItem(s.id)) {
      var d = Blocks.items[s.id];
      if (d && d.tool === type) { return d; }
    }
    return null;
  };

  Inventory.prototype.clear = function () {
    for (var i = 0; i < TOTAL; i++) { this.slots[i] = null; }
    this.cursor = null;
  };

  Inventory.prototype.serialize = function () {
    var out = [], i, s;
    for (i = 0; i < TOTAL; i++) {
      s = this.slots[i];
      out.push(s ? (s.id + ':' + s.n) : '');
    }
    return out.join(',');
  };

  Inventory.prototype.deserialize = function (str) {
    var parts = String(str).split(','), i, p, c;
    this.clear();
    for (i = 0; i < TOTAL && i < parts.length; i++) {
      p = parts[i];
      if (!p) { continue; }
      c = p.split(':');
      this.slots[i] = { id: parseInt(c[0], 10), n: parseInt(c[1], 10) };
    }
  };

  /* --- Zutatengruppen --------------------------------------------------- */
  var ANY_PLANKS = [B.PLANKS, B.BIRCH_PLANKS, B.DARK_PLANKS];
  var ANY_LOG = [B.LOG, B.BIRCH_LOG];

  function matches(spec, id) {
    if (spec === null || spec === undefined) { return id === 0 || id === null; }
    if (typeof spec === 'number') { return spec === id; }
    for (var i = 0; i < spec.length; i++) { if (spec[i] === id) { return true; } }
    return false;
  }

  /* --- Rezepte ---------------------------------------------------------- */
  /* shaped: rows[] mit Zeichen, key: Zeichen -> Zutat; ' ' = leer.
     shapeless: Liste von Zutaten in beliebiger Anordnung. */
  var recipes = [];

  function shaped(rows, key, outId, outN) {
    recipes.push({ rows: rows, key: key, out: { id: outId, n: outN || 1 } });
  }
  function shapeless(list, outId, outN) {
    recipes.push({ list: list, out: { id: outId, n: outN || 1 } });
  }

  /* Je Holzart ein eigenes Rezept — mit ANY_LOG wuerde das erste Rezept
     auch Birkenstaemme schlucken und das Birkenrezept nie greifen. */
  shapeless([B.LOG], B.PLANKS, 4);
  shapeless([B.BIRCH_LOG], B.BIRCH_PLANKS, 4);
  shaped(['P', 'P'], { P: ANY_PLANKS }, I.STICK, 4);
  shaped(['PP', 'PP'], { P: ANY_PLANKS }, B.CRAFTING_TABLE, 1);
  shaped(['CCC', 'C C', 'CCC'], { C: B.COBBLE }, B.FURNACE, 1);
  shaped(['SS', 'SS'], { S: B.SAND }, B.SANDSTONE, 1);
  shaped(['SS', 'SS'], { S: B.STONE }, B.STONE_BRICKS, 4);
  shaped(['CC', 'CC'], { C: I.CLAY_BALL }, B.BRICKS, 1);
  shaped(['PPP', 'PPP', 'PPP'], { P: ANY_PLANKS }, B.BOOKSHELF, 1);

  /* Werkzeuge: Material x 4 Stufen */
  var TOOL_MATS = [
    { key: 'wood',    mat: ANY_PLANKS },
    { key: 'stone',   mat: B.COBBLE },
    { key: 'iron',    mat: I.IRON_INGOT },
    { key: 'diamond', mat: I.DIAMOND }
  ];
  (function () {
    var i, m;
    for (i = 0; i < TOOL_MATS.length; i++) {
      m = TOOL_MATS[i];
      shaped(['MMM', ' S ', ' S '], { M: m.mat, S: I.STICK }, TID['pickaxe_' + m.key]);
      shaped(['MM', 'MS', ' S'],    { M: m.mat, S: I.STICK }, TID['axe_' + m.key]);
      shaped(['M', 'S', 'S'],       { M: m.mat, S: I.STICK }, TID['shovel_' + m.key]);
      shaped(['M', 'M', 'S'],       { M: m.mat, S: I.STICK }, TID['sword_' + m.key]);
    }
  }());

  /* Kompaktbloecke und ihre Rueckumwandlung */
  var PACKS = [
    [I.IRON_INGOT, B.IRON_BLOCK], [I.GOLD_INGOT, B.GOLD_BLOCK],
    [I.DIAMOND, B.DIAMOND_BLOCK], [I.LAPIS, B.LAPIS_BLOCK]
  ];
  (function () {
    var i;
    for (i = 0; i < PACKS.length; i++) {
      shaped(['MMM', 'MMM', 'MMM'], { M: PACKS[i][0] }, PACKS[i][1], 1);
      shapeless([PACKS[i][1]], PACKS[i][0], 9);
    }
  }());

  /* TNT und eine kraftbare Lichtquelle */
  shaped(['SCS', 'CSC', 'SCS'], { S: B.SAND, C: I.COAL }, B.TNT, 1);
  shaped(['GGG', 'GCG', 'GGG'], { G: I.GOLD_INGOT, C: I.COAL }, B.GLOWSTONE, 2);
  shapeless([B.MELON], I.MELON_SLICE, 6);

  /* --- Rezeptabgleich ---------------------------------------------------- */
  /* grid: flaches Array der Groesse size*size mit Stapeln oder null. */
  function idAt(grid, i) { return grid[i] ? grid[i].id : 0; }

  function matchShapeless(rec, grid, size) {
    var used = [], i, j, found;
    var present = [];
    for (i = 0; i < size * size; i++) {
      if (grid[i]) { present.push(grid[i].id); }
    }
    if (present.length !== rec.list.length) { return null; }
    for (i = 0; i < rec.list.length; i++) {
      found = -1;
      for (j = 0; j < present.length; j++) {
        if (used[j]) { continue; }
        if (matches(rec.list[i], present[j])) { found = j; break; }
      }
      if (found < 0) { return null; }
      used[found] = true;
    }
    return rec.out;
  }

  function matchShaped(rec, grid, size) {
    var rh = rec.rows.length;
    var rwid = 0, r, c;
    for (r = 0; r < rh; r++) { if (rec.rows[r].length > rwid) { rwid = rec.rows[r].length; } }
    if (rh > size || rwid > size) { return null; }

    var oy, ox, y, x, ch, spec, id;
    for (oy = 0; oy + rh <= size; oy++) {
      for (ox = 0; ox + rwid <= size; ox++) {
        var ok = true;
        for (y = 0; y < size && ok; y++) {
          for (x = 0; x < size && ok; x++) {
            id = idAt(grid, y * size + x);
            var inside = (y >= oy && y < oy + rh && x >= ox && x < ox + rwid);
            if (inside) {
              ch = rec.rows[y - oy].charAt(x - ox) || ' ';
              if (ch === ' ') { if (id !== 0) { ok = false; } }
              else {
                spec = rec.key[ch];
                if (!matches(spec, id)) { ok = false; }
              }
            } else if (id !== 0) { ok = false; }
          }
        }
        if (ok) { return rec.out; }
      }
    }
    return null;
  }

  function craftMatch(grid, size) {
    var i, res;
    for (i = 0; i < recipes.length; i++) {
      if (recipes[i].list) { res = matchShapeless(recipes[i], grid, size); }
      else { res = matchShaped(recipes[i], grid, size); }
      if (res) { return res; }
    }
    return null;
  }

  /* Nach dem Herausnehmen: jede belegte Zelle um eins verringern. */
  function craftConsume(grid, size) {
    for (var i = 0; i < size * size; i++) {
      if (grid[i]) {
        grid[i].n -= 1;
        if (grid[i].n <= 0) { grid[i] = null; }
      }
    }
  }

  /* --- Ofen -------------------------------------------------------------- */
  var SMELT = {};
  SMELT[B.IRON_ORE] = { id: I.IRON_INGOT, n: 1 };
  SMELT[B.GOLD_ORE] = { id: I.GOLD_INGOT, n: 1 };
  SMELT[B.COBBLE] = { id: B.STONE, n: 1 };
  SMELT[B.SAND] = { id: B.GLASS, n: 1 };
  SMELT[B.LOG] = { id: I.COAL, n: 1 };
  SMELT[B.BIRCH_LOG] = { id: I.COAL, n: 1 };
  SMELT[B.NETHERRACK] = { id: B.BRICKS, n: 1 };

  /* Brennwert in Sekunden Ofenlaufzeit */
  var FUEL = {};
  FUEL[I.COAL] = 80;
  FUEL[B.PLANKS] = 15;
  FUEL[B.BIRCH_PLANKS] = 15;
  FUEL[B.DARK_PLANKS] = 15;
  FUEL[B.LOG] = 15;
  FUEL[B.BIRCH_LOG] = 15;
  FUEL[I.STICK] = 5;
  FUEL[B.BOOKSHELF] = 15;
  FUEL[B.LAVA] = 200;

  var SMELT_TIME = 9;             /* Sekunden pro Vorgang */

  function Furnace() {
    this.input = null;
    this.fuel = null;
    this.output = null;
    this.burn = 0;                /* Restbrennzeit  */
    this.burnMax = 0;
    this.cook = 0;                /* Fortschritt    */
  }

  Furnace.prototype.canSmelt = function () {
    if (!this.input) { return false; }
    var r = SMELT[this.input.id];
    if (!r) { return false; }
    if (!this.output) { return true; }
    if (this.output.id !== r.id) { return false; }
    return this.output.n + r.n <= Blocks.maxStack(r.id);
  };

  Furnace.prototype.update = function (dt) {
    var changed = false;

    if (this.burn <= 0 && this.canSmelt() && this.fuel && FUEL[this.fuel.id]) {
      this.burnMax = FUEL[this.fuel.id];
      this.burn = this.burnMax;
      this.fuel.n -= 1;
      if (this.fuel.n <= 0) { this.fuel = null; }
      changed = true;
    }

    if (this.burn > 0) {
      this.burn -= dt;
      if (this.burn < 0) { this.burn = 0; }
      if (this.canSmelt()) {
        this.cook += dt;
        if (this.cook >= SMELT_TIME) {
          this.cook = 0;
          var r = SMELT[this.input.id];
          if (this.output) { this.output.n += r.n; }
          else { this.output = { id: r.id, n: r.n }; }
          this.input.n -= 1;
          if (this.input.n <= 0) { this.input = null; }
          changed = true;
        }
      } else {
        this.cook = 0;
      }
    } else {
      this.cook -= dt * 2;
      if (this.cook < 0) { this.cook = 0; }
    }
    return changed;
  };

  global.Inventory = Inventory;
  global.Crafting = {
    recipes: recipes,
    match: craftMatch,
    consume: craftConsume,
    ANY_PLANKS: ANY_PLANKS,
    ANY_LOG: ANY_LOG
  };
  global.Furnace = Furnace;
  global.Smelting = { SMELT: SMELT, FUEL: FUEL, TIME: SMELT_TIME };
}(this));
