/* ---------------------------------------------------------------------------
 * icons.js — Symbole fuer Schnellzugriff, Inventar und Handwerksfenster.
 *
 * Bloecke werden als isometrischer Wuerfel aus ihren eigenen Texturen
 * gezeichnet, Gegenstaende aus kleinen Pixelvorlagen. Ergebnis ist jeweils
 * eine data-URL, die gecacht wird — erzeugt wird ein Symbol erst beim
 * ersten Gebrauch (wichtig fuer die schwache 2DS-CPU).
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var Blocks = global.Blocks;
  var defs = Blocks.defs;
  var items = Blocks.items;
  var TS = Blocks.TS;

  var SIZE = Compat.isHandheld ? 24 : 32;
  var cache = {};

  var FACE_TOP = 1.0, FACE_LEFT = 0.74, FACE_RIGHT = 0.55;

  function makeCanvas(w, h) {
    var c = global.document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function shadeChannel(v, f) {
    v = (v * f) | 0;
    return v < 0 ? 0 : (v > 255 ? 255 : v);
  }

  /* --- Blockwuerfel ------------------------------------------------------ */
  /* 2:1-Isometrie. Fuer jeden Zielpixel wird bestimmt, auf welcher der drei
     sichtbaren Flaechen er liegt, und dort die Textur abgetastet. */
  function drawCube(id) {
    var d = defs[id];
    if (!d || !d.tex) { return null; }

    var S = SIZE;
    var half = S / 2, q = S / 4;
    var cv = makeCanvas(S, S);
    var ctx = cv.getContext('2d');
    var img, data;

    if (Compat.hasImageData) {
      img = ctx.createImageData(S, S);
      data = img.data;
    } else {
      return drawFlat(id);            /* ohne ImageData: einfache Farbflaeche */
    }

    var texs = Blocks.textures;
    var top = texs[d.tex[0]], side = texs[d.tex[2]];
    var alpha = d.alpha;

    var x, y, u, v, tex, face, c, o;
    for (y = 0; y < S; y++) {
      for (x = 0; x < S; x++) {
        o = (y * S + x) * 4;
        face = 0;

        /* Oberseite */
        var a = (x - half) / half;         /* -1..1 quer  */
        var b = y / q;                     /* 0..2 hoch   */
        u = (b + a) / 2;
        v = (b - a) / 2;
        if (u >= 0 && u < 1 && v >= 0 && v < 1) {
          tex = top; face = 1;
        } else {
          /* linke Seite */
          u = x / half;
          v = (y - q - u * q) / half;
          if (u >= 0 && u < 1 && v >= 0 && v < 1) {
            tex = side; face = 2;
          } else {
            /* rechte Seite */
            u = (x - half) / half;
            v = (y - half + u * q) / half;
            if (u >= 0 && u < 1 && v >= 0 && v < 1) {
              tex = side; face = 3;
            }
          }
        }

        if (!face) { data[o + 3] = 0; continue; }

        var tu = (u * TS) | 0; if (tu < 0) { tu = 0; } else if (tu >= TS) { tu = TS - 1; }
        var tv = (v * TS) | 0; if (tv < 0) { tv = 0; } else if (tv >= TS) { tv = TS - 1; }
        c = tex[tv * TS + tu];

        var f = face === 1 ? FACE_TOP : (face === 2 ? FACE_LEFT : FACE_RIGHT);
        data[o]     = shadeChannel((c >> 16) & 255, f);
        data[o + 1] = shadeChannel((c >> 8) & 255, f);
        data[o + 2] = shadeChannel(c & 255, f);
        data[o + 3] = alpha < 1 ? 150 : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  }

  /* Sparvariante: nur die Durchschnittsfarbe als Quadrat. */
  function drawFlat(id) {
    var d = defs[id];
    var S = SIZE;
    var cv = makeCanvas(S, S);
    var ctx = cv.getContext('2d');
    var tex = d && d.tex ? Blocks.textures[d.tex[2]] : null;
    var r = 128, g = 128, b = 128, i;
    if (tex) {
      r = g = b = 0;
      for (i = 0; i < tex.length; i++) {
        r += (tex[i] >> 16) & 255; g += (tex[i] >> 8) & 255; b += tex[i] & 255;
      }
      r = (r / tex.length) | 0; g = (g / tex.length) | 0; b = (b / tex.length) | 0;
    }
    ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
    ctx.fillRect(2, 2, S - 4, S - 4);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(2, 2, S - 4, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(2, S - 5, S - 4, 3);
    return cv.toDataURL('image/png');
  }

  /* --- Gegenstandsvorlagen ---------------------------------------------- */
  /* M = Material, D = dunkler, L = heller, H = Holzgriff, . = leer */
  var TPL = {};

  TPL.pickaxe = [
    '                ',
    '   MM      MM   ',
    '  MDDM    MDDM  ',
    '  MDDDMMMMDDDM  ',
    '   MDDDDDDDDM   ',
    '     MM  MM     ',
    '         HH     ',
    '        HH      ',
    '       HH       ',
    '      HH        ',
    '     HH         ',
    '    HH          ',
    '   HH           ',
    '  HH            ',
    '                ',
    '                '
  ];

  TPL.axe = [
    '                ',
    '      MMMM      ',
    '     MLLLDM     ',
    '    MDLLLDM     ',
    '    MDDLLDM     ',
    '    MDDDDM      ',
    '     MDDM HH    ',
    '      MM HH     ',
    '        HH      ',
    '       HH       ',
    '      HH        ',
    '     HH         ',
    '    HH          ',
    '   HH           ',
    '                ',
    '                '
  ];

  TPL.shovel = [
    '                ',
    '                ',
    '      MMMM      ',
    '     MLLLLM     ',
    '     MLDDLM     ',
    '     MDDDDM     ',
    '      MDDM      ',
    '       HH       ',
    '       HH       ',
    '      HH        ',
    '      HH        ',
    '     HH         ',
    '     HH         ',
    '    HH          ',
    '                ',
    '                '
  ];

  TPL.sword = [
    '                ',
    '            MM  ',
    '           MLM  ',
    '          MLDM  ',
    '         MLDM   ',
    '        MLDM    ',
    '       MLDM     ',
    '      MLDM      ',
    '     MLDM       ',
    '   H MDM        ',
    '  HHHHM         ',
    '   HHHH         ',
    '  HH   HH       ',
    ' HH             ',
    '                ',
    '                '
  ];

  TPL.ingot = [
    '                ',
    '                ',
    '                ',
    '                ',
    '     MMMMMM     ',
    '    MLLLLLLM    ',
    '   MLLLLLLLLM   ',
    '   MDDDDDDDDM   ',
    '    MMMMMMMM    ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  TPL.gem = [
    '                ',
    '                ',
    '                ',
    '      MMMM      ',
    '     MLLLLM     ',
    '    MLLLLLLM    ',
    '    MLDDDDM     ',
    '     MDDDDM     ',
    '      MDDM      ',
    '       MM       ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  TPL.lump = [
    '                ',
    '                ',
    '                ',
    '      MMM       ',
    '     MMLMMM     ',
    '    MMLLMMMM    ',
    '    MMMMMMDM    ',
    '     MMMMDDM    ',
    '      MMMDM     ',
    '        M       ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  TPL.stick = [
    '                ',
    '                ',
    '           MM   ',
    '          MLM   ',
    '         MLM    ',
    '        MLM     ',
    '       MLM      ',
    '      MLM       ',
    '     MLM        ',
    '    MLM         ',
    '   MDM          ',
    '   MM           ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  TPL.apple = [
    '                ',
    '                ',
    '        G       ',
    '       GG       ',
    '     MMLMM      ',
    '    MLLLLMM     ',
    '   MLLLLLMMM    ',
    '   MLLLLMMMM    ',
    '   MMLLMMMMM    ',
    '   MMMMMMMMM    ',
    '    MMMMMMM     ',
    '     MMMMM      ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  TPL.slice = [
    '                ',
    '                ',
    '     GGGGGG     ',
    '    GLLLLLLG    ',
    '   GLMMMMMMLG   ',
    '   GLMMLMMMLG   ',
    '    GLMMMMLG    ',
    '     GLMMLG     ',
    '      GLLG      ',
    '       GG       ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  TPL.bread = [
    '                ',
    '                ',
    '                ',
    '     MMMMM      ',
    '    MLLLLLM     ',
    '   MLLDLLDLM    ',
    '   MLLLLLLLM    ',
    '   MDLLLLLDM    ',
    '    MDDDDDM     ',
    '     MMMMM      ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                ',
    '                '
  ];

  function pickTemplate(def) {
    if (def.tool) { return TPL[def.tool]; }
    switch (def.id) {
      case Blocks.I.STICK: return TPL.stick;
      case Blocks.I.COAL: return TPL.lump;
      case Blocks.I.CLAY_BALL: return TPL.lump;
      case Blocks.I.IRON_INGOT:
      case Blocks.I.GOLD_INGOT: return TPL.ingot;
      case Blocks.I.DIAMOND:
      case Blocks.I.EMERALD:
      case Blocks.I.LAPIS: return TPL.gem;
      case Blocks.I.APPLE: return TPL.apple;
      case Blocks.I.MELON_SLICE: return TPL.slice;
      case Blocks.I.BREAD: return TPL.bread;
      default: return TPL.lump;
    }
  }

  function drawItem(id) {
    var d = items[id];
    if (!d) { return null; }
    var tpl = pickTemplate(d);
    var S = SIZE, sc = S / 16;
    var cv = makeCanvas(S, S);
    var ctx = cv.getContext('2d');

    var base = d.color;
    var mr = (base >> 16) & 255, mg = (base >> 8) & 255, mb = base & 255;

    var colors = {
      M: 'rgb(' + mr + ',' + mg + ',' + mb + ')',
      L: 'rgb(' + shadeChannel(mr, 1.28) + ',' + shadeChannel(mg, 1.28) + ',' +
         shadeChannel(mb, 1.28) + ')',
      D: 'rgb(' + shadeChannel(mr, 0.62) + ',' + shadeChannel(mg, 0.62) + ',' +
         shadeChannel(mb, 0.62) + ')',
      H: 'rgb(140,104,58)',
      G: 'rgb(74,142,58)'
    };

    var x, y, ch, row;
    for (y = 0; y < 16; y++) {
      row = tpl[y] || '';
      for (x = 0; x < 16; x++) {
        ch = row.charAt(x);
        if (!ch || ch === ' ') { continue; }
        if (!colors[ch]) { continue; }
        ctx.fillStyle = colors[ch];
        ctx.fillRect(x * sc, y * sc, sc, sc);
      }
    }
    return cv.toDataURL('image/png');
  }

  /* --- Notfarbe, wenn toDataURL fehlt (manche eingebetteten Browser) ----- */
  var colorCache = {};
  function colorFor(id) {
    if (colorCache[id]) { return colorCache[id]; }
    var r = 136, g = 136, b = 136, i, tex;
    if (Blocks.isItem(id)) {
      var it = items[id];
      if (it) { r = (it.color >> 16) & 255; g = (it.color >> 8) & 255; b = it.color & 255; }
    } else if (defs[id] && defs[id].tex) {
      tex = Blocks.textures[defs[id].tex[2]];
      r = g = b = 0;
      for (i = 0; i < tex.length; i++) {
        r += (tex[i] >> 16) & 255; g += (tex[i] >> 8) & 255; b += tex[i] & 255;
      }
      r = (r / tex.length) | 0; g = (g / tex.length) | 0; b = (b / tex.length) | 0;
    }
    colorCache[id] = 'rgb(' + r + ',' + g + ',' + b + ')';
    return colorCache[id];
  }

  /* --- oeffentliche Schnittstelle --------------------------------------- */
  var mode = Compat.isHandheld ? 'flat' : 'cube';   /* cube | flat | color */

  function iconFor(id) {
    if (mode === 'color') { return null; }
    if (cache[id] !== undefined) { return cache[id]; }
    var url = null;
    try {
      if (Blocks.isItem(id)) { url = drawItem(id); }
      else if (mode === 'flat') { url = drawFlat(id); }
      else { url = drawCube(id); }
    } catch (e) { url = null; }
    cache[id] = url;
    return url;
  }

  /* Fuellt ein DOM-Element mit dem Symbol. */
  function apply(node, id) {
    if (!id) {
      node.style.backgroundImage = '';
      node.style.backgroundColor = '';
      node.title = '';
      return;
    }
    var url = iconFor(id);
    if (url) {
      node.style.backgroundImage = 'url(' + url + ')';
      node.style.backgroundColor = '';
    } else {
      node.style.backgroundImage = '';
      node.style.backgroundColor = colorFor(id);
    }
    node.title = Blocks.getName(id);
  }

  global.Icons = {
    size: SIZE,
    iconFor: iconFor,
    colorFor: colorFor,
    apply: apply,
    setMode: function (m) { mode = m; cache = {}; },
    getMode: function () { return mode; },
    clearCache: function () { cache = {}; }
  };
}(this));
