/* ---------------------------------------------------------------------------
 * blocks.js — Block- und Item-Register samt prozedural erzeugten 16x16-Texturen.
 *
 * Es werden bewusst keine Bilddateien geladen: alles wird zur Laufzeit aus
 * einem seedbaren PRNG gezeichnet. Damit laeuft das Spiel auch von der
 * SD-Karte / ohne Netzwerk und spart auf dem 2DS jede Menge Speicher.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var I32 = Compat.I32;
  var U8 = Compat.U8;
  var Rng = global.Rng;

  var TS = 16;               /* Texturkantenlaenge */
  var TA = TS * TS;

  var textures = [];         /* Array<Int32Array(256)>, Farbe als 0xRRGGBB */
  var texNames = [];

  var rng = new Rng(1337);

  /* --- kleine Zeichenhelfer --------------------------------------------- */
  function clamp255(v) { return v < 0 ? 0 : (v > 255 ? 255 : v | 0); }
  function rgb(r, g, b) { return (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b); }

  function newTex(name) {
    var t = new I32(TA);
    textures.push(t);
    texNames.push(name);
    t.__index = textures.length - 1;
    return t;
  }
  function texIndex(t) { return t.__index; }

  function set(t, x, y, c) {
    if (x < 0 || y < 0 || x >= TS || y >= TS) { return; }
    t[y * TS + x] = c;
  }
  function get(t, x, y) { return t[y * TS + x]; }

  /* Grundflaeche: Basisfarbe mit koernigem Rauschen. */
  function fillNoise(t, r, g, b, amp, coarse) {
    var x, y, n;
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        n = (rng.next() - 0.5) * 2 * amp;
        if (coarse && ((x >> 1) + (y >> 1)) % 2 === 0) { n += amp * 0.35; }
        set(t, x, y, rgb(r + n, g + n, b + n));
      }
    }
  }

  /* Dunkle/helle Flecken, wie sie Minecraft-Texturen ihre Struktur geben. */
  function speckle(t, count, amp) {
    var i, x, y, n, c;
    for (i = 0; i < count; i++) {
      x = rng.int(TS); y = rng.int(TS);
      n = (rng.next() - 0.5) * 2 * amp;
      c = get(t, x, y);
      set(t, x, y, rgb(((c >> 16) & 255) + n, ((c >> 8) & 255) + n, (c & 255) + n));
    }
  }

  function shadeRegion(t, x0, y0, w, h, delta) {
    var x, y, c;
    for (y = y0; y < y0 + h; y++) {
      for (x = x0; x < x0 + w; x++) {
        c = get(t, x, y);
        set(t, x, y, rgb(((c >> 16) & 255) + delta, ((c >> 8) & 255) + delta, (c & 255) + delta));
      }
    }
  }

  /* --- konkrete Texturen ------------------------------------------------ */
  function plainTex(name, r, g, b, amp, spots) {
    var t = newTex(name);
    fillNoise(t, r, g, b, amp === undefined ? 10 : amp);
    if (spots) { speckle(t, spots, 26); }
    return t;
  }

  function grassTopTex() {
    var t = newTex('grass_top');
    fillNoise(t, 106, 158, 74, 14);
    speckle(t, 60, 30);
    return t;
  }

  function grassSideTex(dirtR, dirtG, dirtB, topR, topG, topB, name) {
    var t = newTex(name);
    var x, y, edge;
    fillNoise(t, dirtR, dirtG, dirtB, 12);
    speckle(t, 40, 22);
    for (x = 0; x < TS; x++) {
      edge = 3 + rng.int(3);                      /* ausgefranste Grasnarbe */
      for (y = 0; y < edge; y++) {
        var n = (rng.next() - 0.5) * 26;
        set(t, x, y, rgb(topR + n, topG + n, topB + n));
      }
    }
    return t;
  }

  function stoneTex() {
    var t = newTex('stone');
    fillNoise(t, 124, 124, 124, 9);
    speckle(t, 70, 20);
    return t;
  }

  function cobbleTex(name, r, g, b) {
    var t = newTex(name);
    var x, y, i, cx, cy, cr, n;
    fillNoise(t, r * 0.72, g * 0.72, b * 0.72, 6);      /* Fugenmoertel */
    for (i = 0; i < 12; i++) {
      cx = rng.int(TS); cy = rng.int(TS); cr = 2 + rng.int(2);
      for (y = -cr; y <= cr; y++) {
        for (x = -cr; x <= cr; x++) {
          if (x * x + y * y <= cr * cr) {
            n = (rng.next() - 0.5) * 24;
            set(t, (cx + x + TS) % TS, (cy + y + TS) % TS, rgb(r + n, g + n, b + n));
          }
        }
      }
    }
    return t;
  }

  function logSideTex(name, r, g, b) {
    var t = newTex(name);
    var x, y, n, stripe;
    for (x = 0; x < TS; x++) {
      stripe = (rng.next() - 0.5) * 26;
      for (y = 0; y < TS; y++) {
        n = stripe + (rng.next() - 0.5) * 10;
        set(t, x, y, rgb(r + n, g + n, b + n));
      }
    }
    return t;
  }

  function logTopTex(name, r, g, b, br, bg, bb) {
    var t = newTex(name);
    var x, y, d, n;
    fillNoise(t, br, bg, bb, 8);
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        d = Math.sqrt((x - 7.5) * (x - 7.5) + (y - 7.5) * (y - 7.5));
        if (d < 6.5) {
          n = Math.sin(d * 2.1) * 14 + (rng.next() - 0.5) * 8;
          set(t, x, y, rgb(r + n, g + n, b + n));
        }
      }
    }
    return t;
  }

  function leavesTex(name, r, g, b) {
    var t = newTex(name);
    var x, y, n;
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        n = (rng.next() - 0.5) * 48;
        if (rng.next() < 0.14) { n -= 40; }            /* Luecken im Laub */
        set(t, x, y, rgb(r + n, g + n, b + n));
      }
    }
    return t;
  }

  function planksTex(name, r, g, b) {
    var t = newTex(name);
    var x, y, band, n;
    for (y = 0; y < TS; y++) {
      band = (y % 4 === 0) ? -30 : ((y % 4 === 3) ? -10 : 0);
      for (x = 0; x < TS; x++) {
        n = band + (rng.next() - 0.5) * 12;
        if ((y % 4 === 1 || y % 4 === 2) && ((x + (y >> 2) * 5) % 8 === 0)) { n -= 24; }
        set(t, x, y, rgb(r + n, g + n, b + n));
      }
    }
    return t;
  }

  function glassTex() {
    var t = newTex('glass');
    var x, y;
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        var edge = (x === 0 || y === 0 || x === TS - 1 || y === TS - 1);
        set(t, x, y, edge ? rgb(196, 222, 232) : rgb(228, 246, 252));
      }
    }
    /* angedeutetes Glanzlicht */
    for (x = 2; x < 7; x++) { set(t, x, 9 - x + 2, rgb(255, 255, 255)); }
    return t;
  }

  function oreTex(name, baseTex, r, g, b, blobs) {
    var t = newTex(name);
    var i, x, y, cx, cy, n;
    for (i = 0; i < TA; i++) { t[i] = baseTex[i]; }
    for (i = 0; i < (blobs || 5); i++) {
      cx = 1 + rng.int(TS - 3); cy = 1 + rng.int(TS - 3);
      for (y = 0; y < 3; y++) {
        for (x = 0; x < 3; x++) {
          if (rng.next() < 0.62) {
            n = (rng.next() - 0.5) * 26;
            set(t, cx + x, cy + y, rgb(r + n, g + n, b + n));
          }
        }
      }
    }
    return t;
  }

  function bricksTex(name, r, g, b) {
    var t = newTex(name);
    var x, y, n, row, off;
    fillNoise(t, r * 0.62, g * 0.62, b * 0.62, 4);          /* Fuge */
    for (row = 0; row < 4; row++) {
      off = (row % 2) ? 4 : 0;
      for (y = row * 4; y < row * 4 + 3; y++) {
        for (x = 0; x < TS; x++) {
          if (((x + off) % 8) === 7) { continue; }
          n = (rng.next() - 0.5) * 16;
          set(t, x, y, rgb(r + n, g + n, b + n));
        }
      }
    }
    return t;
  }

  function stoneBrickTex() {
    var t = newTex('stone_bricks');
    var x, y, n, row, off;
    fillNoise(t, 82, 82, 82, 4);
    for (row = 0; row < 2; row++) {
      off = (row % 2) ? 8 : 0;
      for (y = row * 8; y < row * 8 + 7; y++) {
        for (x = 0; x < TS; x++) {
          if (((x + off) % 16) === 15 || ((x + off) % 8) === 7) { continue; }
          n = (rng.next() - 0.5) * 16;
          set(t, x, y, rgb(126 + n, 126 + n, 126 + n));
        }
      }
    }
    return t;
  }

  function glowTex() {
    var t = newTex('glowstone');
    var x, y, d, n;
    fillNoise(t, 176, 136, 74, 12);
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        d = ((x * 5 + y * 3) % 7);
        if (d < 3) {
          n = (rng.next() - 0.5) * 30;
          set(t, x, y, rgb(250 + n, 224 + n, 138 + n));
        }
      }
    }
    return t;
  }

  function lavaTex() {
    var t = newTex('lava');
    var x, y, v;
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        v = Math.sin(x * 0.9) * Math.cos(y * 0.7) * 0.5 + 0.5;
        v = v * 0.7 + rng.next() * 0.3;
        set(t, x, y, rgb(210 + v * 45, 70 + v * 100, 12 + v * 30));
      }
    }
    return t;
  }

  function waterTex() {
    var t = newTex('water');
    var x, y, v;
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        v = Math.sin((x + y * 0.6) * 0.8) * 0.5 + 0.5;
        v = v * 0.6 + rng.next() * 0.4;
        set(t, x, y, rgb(44 + v * 26, 96 + v * 40, 196 + v * 40));
      }
    }
    return t;
  }

  function cactusSideTex() {
    var t = newTex('cactus_side');
    var x, y, n;
    fillNoise(t, 74, 122, 52, 10);
    for (y = 0; y < TS; y++) {
      set(t, 0, y, rgb(52, 88, 36));
      set(t, TS - 1, y, rgb(52, 88, 36));
      if (y % 4 === 1) { for (x = 3; x < TS - 3; x += 5) { set(t, x, y, rgb(212, 220, 190)); } }
    }
    return t;
  }

  function craftingTopTex() {
    var t = newTex('crafting_top');
    var x, y;
    fillNoise(t, 150, 112, 70, 10);
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        if (x % 5 === 0 || y % 5 === 0) { set(t, x, y, rgb(92, 66, 40)); }
      }
    }
    return t;
  }

  function furnaceFrontTex() {
    var t = newTex('furnace_front');
    fillNoise(t, 108, 108, 108, 9);
    speckle(t, 40, 18);
    shadeRegion(t, 3, 8, 10, 6, -70);
    var x;
    for (x = 4; x < 12; x++) { set(t, x, 13, rgb(70, 70, 70)); }
    return t;
  }

  function tntSideTex() {
    var t = newTex('tnt_side');
    var x, y;
    fillNoise(t, 168, 54, 44, 10);
    for (y = 5; y < 11; y++) {
      for (x = 0; x < TS; x++) { set(t, x, y, rgb(232, 232, 226)); }
    }
    /* "TNT" grob angedeutet */
    var glyph = [
      '111 1 1 111',
      ' 1  11 1  1 ',
      ' 1  1 11  1 ',
      ' 1  1  1  1 '
    ];
    for (y = 0; y < glyph.length; y++) {
      for (x = 0; x < glyph[y].length; x++) {
        if (glyph[y].charAt(x) === '1') { set(t, x + 2, y + 6, rgb(24, 24, 24)); }
      }
    }
    return t;
  }

  function bookshelfTex() {
    var t = newTex('bookshelf');
    var x, y, c;
    fillNoise(t, 150, 112, 70, 8);
    for (y = 1; y < 7; y++) { for (x = 0; x < TS; x++) { set(t, x, y, rgb(90, 66, 42)); } }
    for (y = 9; y < 15; y++) { for (x = 0; x < TS; x++) { set(t, x, y, rgb(90, 66, 42)); } }
    var palette = [rgb(168, 56, 48), rgb(64, 96, 168), rgb(72, 140, 72), rgb(180, 156, 64), rgb(140, 72, 150)];
    for (var band = 0; band < 2; band++) {
      var y0 = band === 0 ? 1 : 9;
      x = 0;
      while (x < TS) {
        var w = 1 + rng.int(2);
        c = palette[rng.int(palette.length)];
        for (var yy = y0; yy < y0 + 6; yy++) {
          for (var xx = x; xx < x + w && xx < TS; xx++) { set(t, xx, yy, c); }
        }
        x += w + 1;
      }
    }
    return t;
  }

  function obsidianTex() {
    var t = newTex('obsidian');
    fillNoise(t, 24, 20, 34, 8);
    var i;
    for (i = 0; i < 26; i++) {
      set(t, rng.int(TS), rng.int(TS), rgb(70, 56, 96));
    }
    return t;
  }

  function iceTex() {
    var t = newTex('ice');
    var x, y, n;
    for (y = 0; y < TS; y++) {
      for (x = 0; x < TS; x++) {
        n = (rng.next() - 0.5) * 18 + Math.sin((x - y) * 0.7) * 10;
        set(t, x, y, rgb(158 + n, 198 + n, 240 + n));
      }
    }
    return t;
  }

  function pumpkinFaceTex() {
    var t = newTex('pumpkin_face');
    var x, y;
    fillNoise(t, 200, 122, 24, 10);
    for (x = 0; x < TS; x++) { if (x % 3 === 0) { for (y = 0; y < TS; y++) { set(t, x, y, rgb(168, 96, 16)); } } }
    var face = [
      '  11      11  ',
      '   11    11   ',
      '              ',
      '  1111111111  ',
      '  1  11  1 1  '
    ];
    for (y = 0; y < face.length; y++) {
      for (x = 0; x < face[y].length; x++) {
        if (face[y].charAt(x) === '1') { set(t, x + 1, y + 5, rgb(40, 26, 8)); }
      }
    }
    return t;
  }

  /* --- Texturregister --------------------------------------------------- */
  var T = {};
  T.grassTop    = texIndex(grassTopTex());
  T.grassSide   = texIndex(grassSideTex(134, 96, 67, 106, 158, 74, 'grass_side'));
  T.dirt        = texIndex(plainTex('dirt', 134, 96, 67, 14, 50));
  T.stone       = texIndex(stoneTex());
  var stoneTexRef = textures[T.stone];
  T.cobble      = texIndex(cobbleTex('cobblestone', 128, 128, 128));
  T.mossyCobble = texIndex(cobbleTex('mossy_cobblestone', 104, 124, 92));
  T.logSide     = texIndex(logSideTex('log_side', 106, 82, 50));
  T.logTop      = texIndex(logTopTex('log_top', 158, 128, 78, 106, 82, 50));
  T.birchSide   = texIndex(logSideTex('birch_side', 208, 204, 190));
  T.birchTop    = texIndex(logTopTex('birch_top', 194, 172, 122, 208, 204, 190));
  T.leaves      = texIndex(leavesTex('leaves', 62, 118, 42));
  T.birchLeaves = texIndex(leavesTex('birch_leaves', 106, 150, 62));
  T.sand        = texIndex(plainTex('sand', 218, 208, 158, 12, 40));
  T.sandstone   = texIndex(plainTex('sandstone', 212, 202, 152, 8, 20));
  T.water       = texIndex(waterTex());
  T.planks      = texIndex(planksTex('planks', 178, 138, 92));
  T.birchPlanks = texIndex(planksTex('birch_planks', 206, 190, 140));
  T.darkPlanks  = texIndex(planksTex('dark_planks', 96, 68, 40));
  T.glass       = texIndex(glassTex());
  T.coalOre     = texIndex(oreTex('coal_ore', stoneTexRef, 32, 32, 32, 5));
  T.ironOre     = texIndex(oreTex('iron_ore', stoneTexRef, 200, 158, 122, 5));
  T.goldOre     = texIndex(oreTex('gold_ore', stoneTexRef, 232, 202, 78, 4));
  T.diamondOre  = texIndex(oreTex('diamond_ore', stoneTexRef, 110, 224, 222, 4));
  T.emeraldOre  = texIndex(oreTex('emerald_ore', stoneTexRef, 76, 210, 108, 4));
  T.redstoneOre = texIndex(oreTex('redstone_ore', stoneTexRef, 214, 44, 36, 5));
  T.lapisOre    = texIndex(oreTex('lapis_ore', stoneTexRef, 48, 76, 190, 5));
  T.bedrock     = texIndex(plainTex('bedrock', 86, 86, 86, 34, 90));
  T.gravel      = texIndex(plainTex('gravel', 140, 134, 130, 26, 90));
  T.clay        = texIndex(plainTex('clay', 160, 166, 180, 8, 20));
  T.bricks      = texIndex(bricksTex('bricks', 154, 88, 68));
  T.stoneBricks = texIndex(stoneBrickTex());
  T.glowstone   = texIndex(glowTex());
  T.snow        = texIndex(plainTex('snow', 238, 246, 250, 8, 20));
  T.cactusSide  = texIndex(cactusSideTex());
  T.cactusTop   = texIndex(plainTex('cactus_top', 88, 138, 60, 10, 20));
  T.craftTop    = texIndex(craftingTopTex());
  T.craftSide   = texIndex(planksTex('crafting_side', 150, 112, 70));
  T.furnaceFront = texIndex(furnaceFrontTex());
  T.furnaceSide = texIndex(plainTex('furnace_side', 108, 108, 108, 9, 40));
  T.tntSide     = texIndex(tntSideTex());
  T.tntTop      = texIndex(plainTex('tnt_top', 188, 62, 48, 10, 30));
  T.bookshelf   = texIndex(bookshelfTex());
  T.obsidian    = texIndex(obsidianTex());
  T.lava        = texIndex(lavaTex());
  T.iron        = texIndex(plainTex('iron_block', 216, 216, 216, 8, 16));
  T.gold        = texIndex(plainTex('gold_block', 246, 226, 106, 8, 16));
  T.diamond     = texIndex(plainTex('diamond_block', 108, 224, 220, 8, 16));
  T.lapis       = texIndex(plainTex('lapis_block', 52, 82, 178, 12, 30));
  T.ice         = texIndex(iceTex());
  T.netherrack  = texIndex(plainTex('netherrack', 110, 54, 54, 22, 70));
  T.sponge      = texIndex(plainTex('sponge', 198, 194, 78, 20, 80));
  T.melon       = texIndex(plainTex('melon', 122, 172, 58, 18, 60));
  T.pumpkinTop  = texIndex(plainTex('pumpkin_top', 196, 132, 40, 10, 20));
  T.pumpkinSide = texIndex(pumpkinFaceTex());

  var woolColors = [
    ['weiß',   232, 236, 236], ['rot',    166, 44, 40],  ['orange', 216, 126, 50],
    ['gelb',   224, 200, 62],  ['grün',   62, 132, 48],  ['blau',   50, 76, 178],
    ['lila',   126, 62, 178],  ['schwarz', 32, 32, 36]
  ];
  var woolTex = [];
  (function () {
    var i, c;
    for (i = 0; i < woolColors.length; i++) {
      c = woolColors[i];
      woolTex.push(texIndex(plainTex('wool_' + c[0], c[1], c[2], c[3], 10, 90)));
    }
  }());

  /* --- Blockregister ---------------------------------------------------- */
  /* tex = [oben, unten, seite]; col = Kollision; opaque = Strahl stoppt;
     att = Lichtdaempfung; light = Eigenlicht; alpha = Deckkraft (<1 = durchsichtig) */
  var defs = [];

  function def(id, name, tex, opt) {
    opt = opt || {};
    var d = {
      id: id,
      name: name,
      tex: tex,
      col: opt.col !== false,
      opaque: opt.opaque !== false,
      att: opt.att === undefined ? 15 : opt.att,
      light: opt.light || 0,
      alpha: opt.alpha === undefined ? 1 : opt.alpha,
      liquid: !!opt.liquid,
      hardness: opt.hardness === undefined ? 1 : opt.hardness,
      tool: opt.tool || null,          /* 'pickaxe' | 'axe' | 'shovel' | null */
      drop: opt.drop === undefined ? id : opt.drop,
      dropCount: opt.dropCount || 1,
      placeable: opt.placeable !== false,
      tint: opt.tint || 0
    };
    defs[id] = d;
    return d;
  }

  var B = {
    AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COBBLE: 4, LOG: 5, LEAVES: 6, SAND: 7,
    WATER: 8, PLANKS: 9, GLASS: 10, COAL_ORE: 11, IRON_ORE: 12, GOLD_ORE: 13,
    DIAMOND_ORE: 14, BEDROCK: 15, GRAVEL: 16, BRICKS: 17, GLOWSTONE: 18,
    SNOW: 19, CACTUS: 20, CRAFTING_TABLE: 21, FURNACE: 22, TNT: 23,
    BOOKSHELF: 24, OBSIDIAN: 25, LAVA: 26, IRON_BLOCK: 27, GOLD_BLOCK: 28,
    DIAMOND_BLOCK: 29, EMERALD_ORE: 30, SANDSTONE: 31, STONE_BRICKS: 32,
    MOSSY_COBBLE: 33, CLAY: 34, PUMPKIN: 35, MELON: 36, SPONGE: 37, ICE: 38,
    NETHERRACK: 39, REDSTONE_ORE: 40, LAPIS_ORE: 41, LAPIS_BLOCK: 42,
    BIRCH_LOG: 43, BIRCH_LEAVES: 44, BIRCH_PLANKS: 45, DARK_PLANKS: 46,
    WOOL0: 47   /* 47..54 = acht Wollfarben */
  };

  def(B.AIR, 'Luft', null, { col: false, opaque: false, att: 0, placeable: false, hardness: 0 });

  def(B.GRASS, 'Grasblock', [T.grassTop, T.dirt, T.grassSide],
      { hardness: 0.6, tool: 'shovel', drop: B.DIRT });
  def(B.DIRT, 'Erde', [T.dirt, T.dirt, T.dirt], { hardness: 0.5, tool: 'shovel' });
  def(B.STONE, 'Stein', [T.stone, T.stone, T.stone],
      { hardness: 1.5, tool: 'pickaxe', drop: B.COBBLE });
  def(B.COBBLE, 'Bruchstein', [T.cobble, T.cobble, T.cobble], { hardness: 2, tool: 'pickaxe' });
  def(B.LOG, 'Eichenstamm', [T.logTop, T.logTop, T.logSide], { hardness: 2, tool: 'axe' });
  def(B.LEAVES, 'Eichenlaub', [T.leaves, T.leaves, T.leaves],
      { hardness: 0.2, att: 2, drop: B.AIR });
  def(B.SAND, 'Sand', [T.sand, T.sand, T.sand], { hardness: 0.5, tool: 'shovel' });
  def(B.WATER, 'Wasser', [T.water, T.water, T.water],
      { col: false, opaque: false, att: 2, alpha: 0.14, liquid: true,
        hardness: 0, placeable: true, drop: B.AIR });
  def(B.PLANKS, 'Eichenbretter', [T.planks, T.planks, T.planks], { hardness: 1.4, tool: 'axe' });
  def(B.GLASS, 'Glas', [T.glass, T.glass, T.glass],
      { opaque: false, att: 0, alpha: 0.10, hardness: 0.3, drop: B.AIR });
  def(B.COAL_ORE, 'Kohleerz', [T.coalOre, T.coalOre, T.coalOre],
      { hardness: 2.5, tool: 'pickaxe', drop: 129 });
  def(B.IRON_ORE, 'Eisenerz', [T.ironOre, T.ironOre, T.ironOre], { hardness: 3, tool: 'pickaxe' });
  def(B.GOLD_ORE, 'Golderz', [T.goldOre, T.goldOre, T.goldOre], { hardness: 3, tool: 'pickaxe' });
  def(B.DIAMOND_ORE, 'Diamanterz', [T.diamondOre, T.diamondOre, T.diamondOre],
      { hardness: 3.5, tool: 'pickaxe', drop: 132 });
  def(B.BEDROCK, 'Grundgestein', [T.bedrock, T.bedrock, T.bedrock],
      { hardness: -1, placeable: false, drop: B.AIR });
  def(B.GRAVEL, 'Kies', [T.gravel, T.gravel, T.gravel], { hardness: 0.6, tool: 'shovel' });
  def(B.BRICKS, 'Ziegel', [T.bricks, T.bricks, T.bricks], { hardness: 2, tool: 'pickaxe' });
  def(B.GLOWSTONE, 'Glowstone', [T.glowstone, T.glowstone, T.glowstone],
      { hardness: 0.4, light: 14 });
  def(B.SNOW, 'Schnee', [T.snow, T.snow, T.snow], { hardness: 0.3, tool: 'shovel' });
  def(B.CACTUS, 'Kaktus', [T.cactusTop, T.cactusTop, T.cactusSide], { hardness: 0.5 });
  def(B.CRAFTING_TABLE, 'Werkbank', [T.craftTop, T.planks, T.craftSide],
      { hardness: 1.6, tool: 'axe' });
  def(B.FURNACE, 'Ofen', [T.furnaceSide, T.furnaceSide, T.furnaceFront],
      { hardness: 2.5, tool: 'pickaxe' });
  def(B.TNT, 'TNT', [T.tntTop, T.tntTop, T.tntSide], { hardness: 0.4 });
  def(B.BOOKSHELF, 'Bücherregal', [T.planks, T.planks, T.bookshelf],
      { hardness: 1.2, tool: 'axe' });
  def(B.OBSIDIAN, 'Obsidian', [T.obsidian, T.obsidian, T.obsidian],
      { hardness: 12, tool: 'pickaxe' });
  def(B.LAVA, 'Lava', [T.lava, T.lava, T.lava],
      { col: false, opaque: false, att: 1, alpha: 0.9, liquid: true, light: 15,
        hardness: 0, drop: B.AIR });
  def(B.IRON_BLOCK, 'Eisenblock', [T.iron, T.iron, T.iron], { hardness: 4, tool: 'pickaxe' });
  def(B.GOLD_BLOCK, 'Goldblock', [T.gold, T.gold, T.gold], { hardness: 3.5, tool: 'pickaxe' });
  def(B.DIAMOND_BLOCK, 'Diamantblock', [T.diamond, T.diamond, T.diamond],
      { hardness: 5, tool: 'pickaxe' });
  def(B.EMERALD_ORE, 'Smaragderz', [T.emeraldOre, T.emeraldOre, T.emeraldOre],
      { hardness: 3, tool: 'pickaxe' });
  def(B.SANDSTONE, 'Sandstein', [T.sandstone, T.sandstone, T.sandstone],
      { hardness: 1.6, tool: 'pickaxe' });
  def(B.STONE_BRICKS, 'Steinziegel', [T.stoneBricks, T.stoneBricks, T.stoneBricks],
      { hardness: 2, tool: 'pickaxe' });
  def(B.MOSSY_COBBLE, 'Bemooster Bruchstein', [T.mossyCobble, T.mossyCobble, T.mossyCobble],
      { hardness: 2, tool: 'pickaxe' });
  def(B.CLAY, 'Ton', [T.clay, T.clay, T.clay],
      { hardness: 0.7, tool: 'shovel', drop: 134 /* CLAY_BALL */, dropCount: 4 });
  def(B.PUMPKIN, 'Kürbis', [T.pumpkinTop, T.pumpkinTop, T.pumpkinSide], { hardness: 1 });
  def(B.MELON, 'Melone', [T.melon, T.melon, T.melon], { hardness: 1 });
  def(B.SPONGE, 'Schwamm', [T.sponge, T.sponge, T.sponge], { hardness: 0.6 });
  def(B.ICE, 'Eis', [T.ice, T.ice, T.ice],
      { opaque: false, att: 3, alpha: 0.35, hardness: 0.5, drop: B.AIR });
  def(B.NETHERRACK, 'Netherrack', [T.netherrack, T.netherrack, T.netherrack],
      { hardness: 0.4, tool: 'pickaxe' });
  def(B.REDSTONE_ORE, 'Redstone-Erz', [T.redstoneOre, T.redstoneOre, T.redstoneOre],
      { hardness: 3, tool: 'pickaxe' });
  def(B.LAPIS_ORE, 'Lapiserz', [T.lapisOre, T.lapisOre, T.lapisOre],
      { hardness: 3, tool: 'pickaxe' });
  def(B.LAPIS_BLOCK, 'Lapisblock', [T.lapis, T.lapis, T.lapis], { hardness: 3, tool: 'pickaxe' });
  def(B.BIRCH_LOG, 'Birkenstamm', [T.birchTop, T.birchTop, T.birchSide],
      { hardness: 2, tool: 'axe' });
  def(B.BIRCH_LEAVES, 'Birkenlaub', [T.birchLeaves, T.birchLeaves, T.birchLeaves],
      { hardness: 0.2, att: 2, drop: B.AIR });
  def(B.BIRCH_PLANKS, 'Birkenbretter', [T.birchPlanks, T.birchPlanks, T.birchPlanks],
      { hardness: 1.4, tool: 'axe' });
  def(B.DARK_PLANKS, 'Dunkle Bretter', [T.darkPlanks, T.darkPlanks, T.darkPlanks],
      { hardness: 1.4, tool: 'axe' });

  (function () {
    var i, t;
    for (i = 0; i < woolColors.length; i++) {
      t = woolTex[i];
      def(B.WOOL0 + i, 'Wolle (' + woolColors[i][0] + ')', [t, t, t], { hardness: 0.8 });
    }
  }());

  var MAX_BLOCK = B.WOOL0 + woolColors.length - 1;

  /* Luecken schliessen, damit defs[id] nie undefined ist. */
  (function () {
    var i;
    for (i = 0; i <= MAX_BLOCK; i++) {
      if (!defs[i]) { defs[i] = defs[0]; }
    }
  }());

  /* --- Items (nicht platzierbar) ---------------------------------------- */
  var ITEM_BASE = 128;
  var items = {};

  function item(id, name, opt) {
    opt = opt || {};
    items[id] = {
      id: id, name: name, isItem: true,
      tool: opt.tool || null, tier: opt.tier || 0,
      speed: opt.speed || 1, color: opt.color || 0xC0C0C0,
      stack: opt.stack === undefined ? 64 : opt.stack
    };
    return id;
  }

  var I = {
    STICK: item(128, 'Stock', { color: 0x8A6A3C }),
    COAL: item(129, 'Kohle', { color: 0x2A2A2A }),
    IRON_INGOT: item(130, 'Eisenbarren', { color: 0xD8D8D8 }),
    GOLD_INGOT: item(131, 'Goldbarren', { color: 0xF4DE5A }),
    DIAMOND: item(132, 'Diamant', { color: 0x5CE0DE }),
    EMERALD: item(133, 'Smaragd', { color: 0x35C05A }),
    CLAY_BALL: item(134, 'Tonklumpen', { color: 0xA0A6B4 }),
    LAPIS: item(135, 'Lapislazuli', { color: 0x2C48B4 }),
    APPLE: item(136, 'Apfel', { color: 0xC42A24 }),
    MELON_SLICE: item(137, 'Melonenscheibe', { color: 0xE0473A }),
    BREAD: item(138, 'Brot', { color: 0xC29A54 }),
    STRING: item(139, 'Faden', { color: 0xDCDCDC })
  };

  /* Nahrungswerte (Punkte auf der Hungerleiste) */
  var FOOD = {};
  FOOD[I.APPLE] = 4;
  FOOD[I.MELON_SLICE] = 2;
  FOOD[I.BREAD] = 5;

  /* Werkzeuge: 4 Typen x 4 Stufen, Icons werden aus Vorlagen gezeichnet. */
  var TOOL_TYPES = ['pickaxe', 'axe', 'shovel', 'sword'];
  var TOOL_NAMES = { pickaxe: 'Spitzhacke', axe: 'Axt', shovel: 'Schaufel', sword: 'Schwert' };
  var TIERS = [
    { key: 'wood',    name: 'Holz',    color: 0xB08A5C, speed: 2,  dmg: 2 },
    { key: 'stone',   name: 'Stein',   color: 0x8A8A8A, speed: 4,  dmg: 3 },
    { key: 'iron',    name: 'Eisen',   color: 0xD8D8D8, speed: 6,  dmg: 4 },
    { key: 'diamond', name: 'Diamant', color: 0x5CE0DE, speed: 9,  dmg: 6 }
  ];

  var TOOL_BASE = 144;
  var toolId = {};
  (function () {
    var ti, tt, id = TOOL_BASE;
    for (tt = 0; tt < TOOL_TYPES.length; tt++) {
      for (ti = 0; ti < TIERS.length; ti++) {
        item(id, TIERS[ti].name + '-' + TOOL_NAMES[TOOL_TYPES[tt]], {
          tool: TOOL_TYPES[tt], tier: ti + 1, speed: TIERS[ti].speed,
          color: TIERS[ti].color, stack: 1
        });
        items[id].dmg = TIERS[ti].dmg;
        toolId[TOOL_TYPES[tt] + '_' + TIERS[ti].key] = id;
        id++;
      }
    }
  }());

  /* --- Nachschlagen ----------------------------------------------------- */
  function isItem(id) { return id >= ITEM_BASE; }
  function getDef(id) { return isItem(id) ? items[id] : defs[id]; }
  function getName(id) { var d = getDef(id); return d ? d.name : '?'; }
  function maxStack(id) { var d = getDef(id); return (d && d.stack) ? d.stack : 64; }

  global.Blocks = {
    TS: TS, TA: TA,
    textures: textures, texNames: texNames, T: T,
    defs: defs, B: B, MAX_BLOCK: MAX_BLOCK,
    items: items, I: I, ITEM_BASE: ITEM_BASE, TOOL_BASE: TOOL_BASE, FOOD: FOOD,
    toolId: toolId, TIERS: TIERS, TOOL_TYPES: TOOL_TYPES, TOOL_NAMES: TOOL_NAMES,
    woolCount: woolColors.length,
    isItem: isItem, getDef: getDef, getName: getName, maxStack: maxStack,
    /* Alle platzierbaren Bloecke in Menue-Reihenfolge */
    palette: (function () {
      var out = [], i;
      for (i = 1; i <= MAX_BLOCK; i++) {
        if (defs[i] && defs[i].placeable && defs[i].id === i) { out.push(i); }
      }
      return out;
    }())
  };
}(this));
