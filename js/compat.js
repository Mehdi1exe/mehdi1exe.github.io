/* ---------------------------------------------------------------------------
 * compat.js — Laufzeit-Feature-Erkennung und ES5-Fallbacks.
 *
 * Zielplattformen reichen von aktuellem Chrome/Safari bis hinunter zum
 * Nintendo 3DS / 2DS (NetFront NX). Deshalb im gesamten Projekt:
 *   kein let/const, keine Arrow-Functions, keine Klassen, keine Template-
 *   Literals, kein Object.assign, keine ES-Module.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = {};

  /* --- Typed Arrays ------------------------------------------------------ */
  /* NetFront NX kennt Typed Arrays teilweise nicht. Der Fallback liefert ein
     normales Array zurueck; "new Fallback(n)" funktioniert, weil ein
     Konstruktor, der ein Objekt zurueckgibt, dieses Objekt liefert. */
  function arrayFallback(n) {
    var a, i;
    if (typeof n === 'number') {
      a = new Array(n);
      for (i = 0; i < n; i++) { a[i] = 0; }
    } else {
      a = [];
      for (i = 0; i < n.length; i++) { a[i] = n[i]; }
    }
    return a;
  }

  function pick(name) {
    return (typeof global[name] !== 'undefined') ? global[name] : arrayFallback;
  }

  Compat.hasTypedArrays = (typeof global.Uint8Array !== 'undefined');
  Compat.U8  = pick('Uint8Array');
  Compat.U16 = pick('Uint16Array');
  Compat.U32 = pick('Uint32Array');
  Compat.I32 = pick('Int32Array');
  Compat.F32 = pick('Float32Array');

  /* --- Zeit -------------------------------------------------------------- */
  var t0 = +new Date();
  Compat.now = (global.performance && global.performance.now)
    ? function () { return global.performance.now(); }
    : function () { return (+new Date()) - t0; };

  /* --- requestAnimationFrame -------------------------------------------- */
  var raf = global.requestAnimationFrame || global.webkitRequestAnimationFrame ||
            global.mozRequestAnimationFrame || global.msRequestAnimationFrame;
  var caf = global.cancelAnimationFrame || global.webkitCancelAnimationFrame ||
            global.mozCancelAnimationFrame;

  Compat.hasRAF = !!raf;
  Compat.raf = raf
    ? function (fn) { return raf.call(global, fn); }
    : function (fn) { return global.setTimeout(function () { fn(Compat.now()); }, 16); };
  Compat.caf = caf
    ? function (h) { caf.call(global, h); }
    : function (h) { global.clearTimeout(h); };

  /* --- Plattform-Erkennung ---------------------------------------------- */
  var ua = (global.navigator && global.navigator.userAgent) || '';
  Compat.ua = ua;
  /* Alt-3DS/2DS:  "Mozilla/5.0 (Nintendo 3DS; U; ; de) Version/1.7566.EU"
     New 3DS:      "Mozilla/5.0 (New Nintendo 3DS like iPhone) AppleWebKit/536.30" */
  Compat.isNintendo   = /Nintendo\s*(New\s*)?[32]DS/i.test(ua) || /New Nintendo 3DS/i.test(ua);
  Compat.isWiiU       = /Nintendo WiiU/i.test(ua);
  Compat.hasTouch     = ('ontouchstart' in global) ||
                        (global.navigator && global.navigator.maxTouchPoints > 0);
  Compat.isMobile     = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) && !Compat.isNintendo;

  /* Kleiner Bildschirm => Handheld-Layout, auch wenn die UA luegt. */
  Compat.smallScreen  = (global.screen && global.screen.width <= 480) || false;
  Compat.isHandheld   = Compat.isNintendo || Compat.isWiiU;

  /* --- Pointer Lock ------------------------------------------------------ */
  var el = global.document && global.document.documentElement;
  Compat.hasPointerLock = !!(el && (el.requestPointerLock || el.webkitRequestPointerLock ||
                                    el.mozRequestPointerLock));

  Compat.requestPointerLock = function (node) {
    var f = node.requestPointerLock || node.webkitRequestPointerLock || node.mozRequestPointerLock;
    if (f) { try { f.call(node); } catch (e) {} }
  };
  Compat.exitPointerLock = function () {
    var d = global.document;
    var f = d.exitPointerLock || d.webkitExitPointerLock || d.mozExitPointerLock;
    if (f) { try { f.call(d); } catch (e) {} }
  };
  Compat.pointerLockElement = function () {
    var d = global.document;
    return d.pointerLockElement || d.webkitPointerLockElement || d.mozPointerLockElement || null;
  };

  /* --- Canvas-Faehigkeiten ---------------------------------------------- */
  Compat.hasCanvas = false;
  Compat.hasImageData = false;
  (function () {
    try {
      var c = global.document.createElement('canvas');
      if (!c || !c.getContext) { return; }
      var ctx = c.getContext('2d');
      if (!ctx) { return; }
      Compat.hasCanvas = true;
      if (ctx.createImageData) {
        var img = ctx.createImageData(2, 2);
        Compat.hasImageData = !!(img && img.data && img.data.length === 16);
      }
    } catch (e) { /* ohne Canvas laeuft der DOM-Renderer */ }
  }());

  /* Uint32-Sicht auf ImageData ist deutlich schneller, aber nicht ueberall da. */
  Compat.hasBufferView = Compat.hasImageData && Compat.hasTypedArrays &&
    (function () {
      try {
        var c = global.document.createElement('canvas').getContext('2d');
        var d = c.createImageData(2, 2);
        return !!(d.data.buffer && new global.Uint32Array(d.data.buffer).length === 4);
      } catch (e) { return false; }
    }());

  /* --- Speicher ---------------------------------------------------------- */
  Compat.storage = {
    available: (function () {
      try {
        global.localStorage.setItem('__mc_t', '1');
        global.localStorage.removeItem('__mc_t');
        return true;
      } catch (e) { return false; }
    }()),
    get: function (k) {
      try { return global.localStorage.getItem(k); } catch (e) { return null; }
    },
    set: function (k, v) {
      try { global.localStorage.setItem(k, v); return true; } catch (e) { return false; }
    },
    remove: function (k) {
      try { global.localStorage.removeItem(k); } catch (e) {}
    }
  };

  /* --- Event-Helfer ------------------------------------------------------ */
  Compat.on = function (node, type, fn, capture) {
    if (node.addEventListener) { node.addEventListener(type, fn, !!capture); }
    else if (node.attachEvent) { node.attachEvent('on' + type, fn); }
  };
  Compat.off = function (node, type, fn, capture) {
    if (node.removeEventListener) { node.removeEventListener(type, fn, !!capture); }
    else if (node.detachEvent) { node.detachEvent('on' + type, fn); }
  };
  Compat.stop = function (e) {
    if (!e) { return; }
    if (e.preventDefault) { e.preventDefault(); } else { e.returnValue = false; }
    if (e.stopPropagation) { e.stopPropagation(); } else { e.cancelBubble = true; }
  };

  /* --- Empfohlene Startqualitaet ---------------------------------------- */
  /* Auf dem 3DS/2DS ist alles jenseits weniger tausend Rays pro Bild
     unspielbar; der Adaptive-Regler in game.js korrigiert danach live. */
  Compat.suggestedPreset = (function () {
    if (Compat.isNintendo) { return 'nintendo'; }
    if (Compat.isWiiU) { return 'low'; }
    if (Compat.isMobile || Compat.smallScreen) { return 'medium'; }
    return 'high';
  }());

  global.Compat = Compat;
}(this));
