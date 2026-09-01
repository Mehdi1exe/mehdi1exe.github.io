/* ---------------------------------------------------------------------------
 * noise.js — deterministisches Perlin-Rauschen (2D + 3D) fuer die Weltgenerierung.
 * ES5, keine Abhaengigkeiten ausser Compat.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var U8 = global.Compat.U8;

  /* --- Mulberry32: kleiner, schneller, seedbarer PRNG -------------------- */
  function Rng(seed) {
    this.s = (seed | 0) || 1;
  }
  Rng.prototype.next = function () {
    /* Bewusst ohne Math.imul: NetFront NX kennt es nicht. */
    this.s = (this.s + 0x6D2B79F5) | 0;
    var t = this.s;
    t = (t ^ (t >>> 15)) * (1 | t);
    t = (t + ((t ^ (t >>> 7)) * (61 | t))) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Rng.prototype.int = function (n) {
    return (this.next() * n) | 0;
  };
  Rng.prototype.range = function (a, b) {
    return a + this.next() * (b - a);
  };

  /* --- Perlin ------------------------------------------------------------ */
  function Noise(seed) {
    var rng = new Rng(seed);
    var p = new U8(512);
    var perm = [];
    var i, j, t;

    for (i = 0; i < 256; i++) { perm[i] = i; }
    for (i = 255; i > 0; i--) {
      j = rng.int(i + 1);
      t = perm[i]; perm[i] = perm[j]; perm[j] = t;
    }
    for (i = 0; i < 512; i++) { p[i] = perm[i & 255]; }

    this.p = p;
    this.rng = rng;
  }

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + t * (b - a); }

  function grad2(h, x, y) {
    switch (h & 7) {
      case 0: return  x + y;
      case 1: return  x - y;
      case 2: return -x + y;
      case 3: return -x - y;
      case 4: return  x;
      case 5: return -x;
      case 6: return  y;
      default: return -y;
    }
  }

  function grad3(h, x, y, z) {
    switch (h & 15) {
      case 0:  return  x + y;
      case 1:  return -x + y;
      case 2:  return  x - y;
      case 3:  return -x - y;
      case 4:  return  x + z;
      case 5:  return -x + z;
      case 6:  return  x - z;
      case 7:  return -x - z;
      case 8:  return  y + z;
      case 9:  return -y + z;
      case 10: return  y - z;
      case 11: return -y - z;
      case 12: return  y + x;
      case 13: return -y + z;
      case 14: return  y - x;
      default: return -y - z;
    }
  }

  /* Normierung auf einen praktischen Bereich von etwa -1 .. 1.
     Die theoretische Schranke von Perlin liegt tiefer als der real erreichte
     Wertebereich; die Faktoren sind empirisch so gewaehlt, dass die
     Standardabweichung bei ~0.30 und das Maximum bei ~1.0 liegt. */
  var NORM2 = 1.13;
  var NORM3 = 1.10;

  Noise.prototype.n2 = function (x, y) {
    var p = this.p;
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = x - xi, yf = y - yi;
    xi = xi & 255; yi = yi & 255;

    var u = fade(xf), v = fade(yf);
    var aa = p[p[xi] + yi],       ab = p[p[xi] + yi + 1];
    var ba = p[p[xi + 1] + yi],   bb = p[p[xi + 1] + yi + 1];

    var x1 = lerp(grad2(aa, xf, yf),     grad2(ba, xf - 1, yf),     u);
    var x2 = lerp(grad2(ab, xf, yf - 1), grad2(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v) * NORM2;
  };

  Noise.prototype.n3 = function (x, y, z) {
    var p = this.p;
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    var xf = x - xi, yf = y - yi, zf = z - zi;
    xi = xi & 255; yi = yi & 255; zi = zi & 255;

    var u = fade(xf), v = fade(yf), w = fade(zf);

    var a  = p[xi] + yi,     aa = p[a] + zi,     ab = p[a + 1] + zi;
    var b  = p[xi + 1] + yi, ba = p[b] + zi,     bb = p[b + 1] + zi;

    var x1 = lerp(grad3(p[aa],     xf,     yf,     zf), grad3(p[ba],     xf - 1, yf,     zf), u);
    var x2 = lerp(grad3(p[ab],     xf,     yf - 1, zf), grad3(p[bb],     xf - 1, yf - 1, zf), u);
    var y1 = lerp(x1, x2, v);

    x1 = lerp(grad3(p[aa + 1], xf,     yf,     zf - 1), grad3(p[ba + 1], xf - 1, yf,     zf - 1), u);
    x2 = lerp(grad3(p[ab + 1], xf,     yf - 1, zf - 1), grad3(p[bb + 1], xf - 1, yf - 1, zf - 1), u);
    var y2 = lerp(x1, x2, v);

    return lerp(y1, y2, w) * NORM3;
  };

  /* Fraktales Rauschen (fBm) */
  Noise.prototype.fbm2 = function (x, y, octaves, lacunarity, gain) {
    var amp = 1, freq = 1, sum = 0, norm = 0, i;
    lacunarity = lacunarity || 2;
    gain = gain || 0.5;
    for (i = 0; i < octaves; i++) {
      sum += this.n2(x * freq, y * freq) * amp;
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  };

  Noise.prototype.fbm3 = function (x, y, z, octaves, lacunarity, gain) {
    var amp = 1, freq = 1, sum = 0, norm = 0, i;
    lacunarity = lacunarity || 2;
    gain = gain || 0.5;
    for (i = 0; i < octaves; i++) {
      sum += this.n3(x * freq, y * freq, z * freq) * amp;
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  };

  global.Noise = Noise;
  global.Rng = Rng;
}(this));
