/* ---------------------------------------------------------------------------
 * render.js — Software-Voxel-Raycaster (3D-DDA).
 *
 * Pro Bildschirmpixel wird ein Strahl durch das Voxelgitter geschickt
 * (Amanatides/Woo). Das braucht kein WebGL und laeuft damit auch im
 * NetFront-Browser des 2DS — die Kosten skalieren rein ueber die interne
 * Aufloesung, die das Spiel zur Laufzeit nachregelt.
 *
 * Zwei Ausgabepfade:
 *   1. ImageData + Uint32-Sicht (schnell, alle modernen Browser)
 *   2. fillRect mit Lauflaengen je Zeile (Fallback ohne ImageData)
 *
 * Optimierungen im Hot-Loop:
 *   - Richtungsvektoren bleiben unnormiert; die Strecke ergibt sich am Ende
 *     aus t * |dir|. Dadurch ist dy pro Bildzeile konstant und die komplette
 *     Y-Vorbereitung der DDA laesst sich aus der inneren Schleife ziehen.
 *   - Helligkeit ueber eine 32x256-Tabelle statt Gleitkommarechnung.
 *   - Alle Blockeigenschaften liegen flach in typisierten Arrays.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var U8 = Compat.U8, U16 = Compat.U16, I32 = Compat.I32, F32 = Compat.F32;
  var Blocks = global.Blocks;
  var defs = Blocks.defs;
  var TS = Blocks.TS;

  var SHADE_LEVELS = 32;
  var BIG = 1e30;

  /* Flaechenhelligkeit je Wuerfelseite — gibt der Szene ohne echte
     Beleuchtungsrechnung sofort raeumliche Tiefe. */
  var FACE_TOP = 1.00, FACE_BOTTOM = 0.50, FACE_X = 0.82, FACE_Z = 0.66;

  function Renderer(canvas, world, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;

    this.maxDist = opts.maxDist || 48;
    this.fov = (opts.fov || 70) * Math.PI / 180;
    this.pixelScale = opts.pixelScale || 3;
    this.useTextures = opts.useTextures !== false;
    this.showClouds = opts.showClouds !== false;

    this.rw = 0; this.rh = 0;
    this.dw = canvas.width || 320;
    this.dh = canvas.height || 240;
    this.frame = 0;

    this.buildLUTs();
    this.buildCrack();
    this.buildClouds();
    this.resize(this.dw, this.dh);
  }

  /* ---------------------------------------------------------------------
   * Nachschlagetabellen
   * ------------------------------------------------------------------- */
  Renderer.prototype.buildLUTs = function () {
    var i, l, v;

    /* Helligkeits-LUT: shade[level * 256 + wert] */
    var sh = new U8(SHADE_LEVELS * 256);
    for (l = 0; l < SHADE_LEVELS; l++) {
      var f = l / (SHADE_LEVELS - 1);
      for (v = 0; v < 256; v++) { sh[l * 256 + v] = (v * f) | 0; }
    }
    this.shade = sh;

    var cnt = 256;
    this.fOpaque = new U8(cnt);
    this.fAlpha = new F32(cnt);
    this.texTop = new U16(cnt);
    this.texBot = new U16(cnt);
    this.texSide = new U16(cnt);
    this.avgR = new F32(cnt);
    this.avgG = new F32(cnt);
    this.avgB = new F32(cnt);

    var texs = Blocks.textures;

    /* Durchschnittsfarbe je Textur — fuer Faerbung durch Wasser/Glas und
       fuer den texturlosen Sparmodus. */
    this.texAvgR = new F32(texs.length);
    this.texAvgG = new F32(texs.length);
    this.texAvgB = new F32(texs.length);
    for (i = 0; i < texs.length; i++) {
      var t = texs[i], sr = 0, sg = 0, sb = 0, k;
      for (k = 0; k < t.length; k++) {
        sr += (t[k] >> 16) & 255; sg += (t[k] >> 8) & 255; sb += t[k] & 255;
      }
      this.texAvgR[i] = sr / t.length;
      this.texAvgG[i] = sg / t.length;
      this.texAvgB[i] = sb / t.length;
    }

    for (i = 0; i < cnt; i++) {
      var d = (i < defs.length && defs[i]) ? defs[i] : defs[0];
      this.fOpaque[i] = d.opaque ? 1 : 0;
      this.fAlpha[i] = d.alpha;
      if (d.tex) {
        this.texTop[i] = d.tex[0];
        this.texBot[i] = d.tex[1];
        this.texSide[i] = d.tex[2];
      }
      var ti = this.texSide[i];
      this.avgR[i] = this.texAvgR[ti] || 0;
      this.avgG[i] = this.texAvgG[ti] || 0;
      this.avgB[i] = this.texAvgB[ti] || 0;
    }

    /* Texturen linear ablegen: atlas[texIndex * 256 + v * 16 + u] */
    var atlas = new I32(texs.length * TS * TS);
    for (i = 0; i < texs.length; i++) {
      for (v = 0; v < TS * TS; v++) { atlas[i * TS * TS + v] = texs[i][v]; }
    }
    this.atlas = atlas;

    /* Vorschattierte Durchschnittsfarben fuer den texturlosen Modus */
    this.flatColor = new I32(texs.length);
    for (i = 0; i < texs.length; i++) {
      this.flatColor[i] = ((this.texAvgR[i] | 0) << 16) |
                          ((this.texAvgG[i] | 0) << 8) | (this.texAvgB[i] | 0);
    }
  };

  /* Abbaumuster: zufaellige Reihenfolge, in der Pixel "wegbrechen". */
  Renderer.prototype.buildCrack = function () {
    var c = new U8(TS * TS), i;
    var rng = new global.Rng(4711);
    for (i = 0; i < TS * TS; i++) { c[i] = rng.int(256); }
    this.crack = c;
  };

  Renderer.prototype.buildClouds = function () {
    var N = 64;
    var c = new U8(N * N), x, y;
    var noise = new global.Noise(20240);
    for (y = 0; y < N; y++) {
      for (x = 0; x < N; x++) {
        c[y * N + x] = (noise.fbm2(x * 0.07, y * 0.07, 3, 2, 0.5) > 0.10) ? 1 : 0;
      }
    }
    this.clouds = c;
    this.cloudN = N;
  };

  /* ---------------------------------------------------------------------
   * Groesse / Aufloesung
   * ------------------------------------------------------------------- */
  Renderer.prototype.resize = function (w, h) {
    if (w < 1) { w = 1; }
    if (h < 1) { h = 1; }
    this.canvas.width = w;
    this.canvas.height = h;
    this.dw = w; this.dh = h;
    this.rw = 0; this.rh = 0;          /* Neuaufbau erzwingen */
    this.applyScale();
  };

  Renderer.prototype.setPixelScale = function (s) {
    if (s < 1) { s = 1; }
    if (s > 16) { s = 16; }
    if (s === this.pixelScale) { return; }
    this.pixelScale = s;
    this.applyScale();
  };

  Renderer.prototype.applyScale = function () {
    var rw = Math.max(32, Math.round(this.dw / this.pixelScale));
    var rh = Math.max(24, Math.round(this.dh / this.pixelScale));
    if (rw === this.rw && rh === this.rh) { return; }
    this.rw = rw; this.rh = rh;

    if (Compat.hasImageData) {
      this.icanvas = global.document.createElement('canvas');
      this.icanvas.width = rw;
      this.icanvas.height = rh;
      this.ictx = this.icanvas.getContext('2d');
      this.img = this.ictx.createImageData(rw, rh);
      this.data8 = this.img.data;
      this.data32 = Compat.hasBufferView
        ? new global.Uint32Array(this.img.data.buffer) : null;
      this.px = null;
    } else {
      this.img = null; this.data8 = null; this.data32 = null;
      this.px = new I32(rw * rh);
    }

    this.depth = new F32(rw * rh);
    this.colScale = new F32(rw);
    this.rowScale = new F32(rh);
    this.rebuildScreenTables();
    this.setSmoothing(false);
  };

  Renderer.prototype.setSmoothing = function (on) {
    var ctx = this.ctx;
    ctx.imageSmoothingEnabled = on;
    ctx.msImageSmoothingEnabled = on;
    ctx.mozImageSmoothingEnabled = on;
    ctx.webkitImageSmoothingEnabled = on;
  };

  Renderer.prototype.rebuildScreenTables = function () {
    var tan = Math.tan(this.fov / 2);
    var aspect = this.rw / this.rh;
    var i;
    for (i = 0; i < this.rw; i++) {
      this.colScale[i] = (2 * (i + 0.5) / this.rw - 1) * tan * aspect;
    }
    for (i = 0; i < this.rh; i++) {
      this.rowScale[i] = (1 - 2 * (i + 0.5) / this.rh) * tan;
    }
  };

  Renderer.prototype.setFov = function (deg) {
    this.fov = deg * Math.PI / 180;
    this.rebuildScreenTables();
  };

  /* ---------------------------------------------------------------------
   * Himmelsfarbverlauf (pro Bild neu, nur 64 Eintraege)
   * ------------------------------------------------------------------- */
  Renderer.prototype.buildSky = function (env) {
    if (!this.skyR) {
      this.skyR = new F32(64); this.skyG = new F32(64); this.skyB = new F32(64);
    }
    var day = env.daylight;
    var i, t;
    var dusk = Math.max(0, 1 - Math.abs(day - 0.42) * 4.2);

    var zr = 8 + day * 104,  zg = 10 + day * 152, zb = 26 + day * 200;
    var hr = 20 + day * 148, hg = 24 + day * 186, hb = 44 + day * 208;
    hr += dusk * 96; hg += dusk * 20; hb -= dusk * 34;

    for (i = 0; i < 64; i++) {
      t = i / 63;
      var k = t < 0.5 ? 0 : (t - 0.5) * 2;
      k = k * k;
      this.skyR[i] = hr + (zr - hr) * k;
      this.skyG[i] = hg + (zg - hg) * k;
      this.skyB[i] = hb + (zb - hb) * k;
    }
    this.horizonR = hr; this.horizonG = hg; this.horizonB = hb;
  };

  /* ---------------------------------------------------------------------
   * Hauptschleife
   * ------------------------------------------------------------------- */
  Renderer.prototype.render = function (cam, env, sel) {
    var world = this.world;
    var sx = world.sx, sy = world.sy, sz = world.sz;
    var blocks = world.blocks, lightArr = world.light;

    var rw = this.rw, rh = this.rh;
    var data32 = this.data32, data8 = this.data8, pxbuf = this.px;
    var depth = this.depth;
    var shade = this.shade;
    var atlas = this.atlas;
    var fOpaque = this.fOpaque, fAlpha = this.fAlpha;
    var texTop = this.texTop, texBot = this.texBot, texSide = this.texSide;
    var avgR = this.avgR, avgG = this.avgG, avgB = this.avgB;
    var flatColor = this.flatColor;
    var colScale = this.colScale, rowScale = this.rowScale;
    var crack = this.crack;
    var useTex = this.useTextures;
    var maxDist = this.maxDist;

    this.buildSky(env);
    var skyR = this.skyR, skyG = this.skyG, skyB = this.skyB;
    var horizonR = this.horizonR, horizonG = this.horizonG, horizonB = this.horizonB;
    /* Nebel erst spaet einsetzen lassen: bei kurzer Sichtweite (2DS: 18
       Bloecke) begaenne er sonst schon nach 10 Bloecken und die ganze Szene
       waere milchig. */
    var fogStart = maxDist * 0.72;
    var fogRange = maxDist - fogStart;
    var daylight = env.daylight;
    var ambient = 0.05 + daylight * 0.05;

    /* Kamerabasis (rechtshaendig, yaw = 0 blickt nach +Z) */
    var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    var cyw = Math.cos(cam.yaw), syw = Math.sin(cam.yaw);
    var fwx = syw * cp, fwy = sp, fwz = cyw * cp;
    var rgx = cyw, rgz = -syw;                       /* right.y ist immer 0 */
    var upx = -syw * sp, upy = cp, upz = -cyw * sp;

    var ox = cam.x, oy = cam.y, oz = cam.z;
    var camX = Math.floor(ox), camY = Math.floor(oy), camZ = Math.floor(oz);

    var camBlock = 0;
    if (camX >= 0 && camY >= 0 && camZ >= 0 && camX < sx && camY < sy && camZ < sz) {
      camBlock = blocks[camX + sx * (camZ + sz * camY)];
    }
    var camTintA = 0, camTintR = 0, camTintG = 0, camTintB = 0;
    if (camBlock !== 0 && fOpaque[camBlock] === 0) {
      camTintA = fAlpha[camBlock];
      camTintR = avgR[camBlock]; camTintG = avgG[camBlock]; camTintB = avgB[camBlock];
    }

    var selX = -1, selY = -1, selZ = -1, breakProg = 0;
    if (sel && sel.hit) {
      selX = sel.x; selY = sel.y; selZ = sel.z;
      breakProg = sel.progress || 0;
    }

    /* Sonnen-/Mondscheibe */
    var sunAng = env.sunAngle;
    var sunX = Math.cos(sunAng), sunY = Math.sin(sunAng), sunZ = 0.35;
    var slen = Math.sqrt(sunX * sunX + sunY * sunY + sunZ * sunZ);
    sunX /= slen; sunY /= slen; sunZ /= slen;

    var cloudN = this.cloudN, cloudsArr = this.clouds;
    var cloudY = sy + 26;
    var cloudOff = env.time * 0.6;
    var showClouds = this.showClouds && oy < cloudY;

    var px, py, o = 0;

    for (py = 0; py < rh; py++) {
      var sv = rowScale[py];
      var bx = fwx + upx * sv;
      var dy = fwy + upy * sv;
      var bz = fwz + upz * sv;

      /* dy ist pro Zeile konstant -> Y-Anteil der DDA einmal vorbereiten. */
      var stepY, deltaY, sdY0;
      if (dy > 0) { stepY = 1; deltaY = 1 / dy; sdY0 = (camY + 1 - oy) * deltaY; }
      else if (dy < 0) { stepY = -1; deltaY = -1 / dy; sdY0 = (oy - camY) * deltaY; }
      else { stepY = 0; deltaY = BIG; sdY0 = BIG; }
      var dy2 = dy * dy;

      for (px = 0; px < rw; px++, o++) {
        var su = colScale[px];
        var dx = bx + rgx * su;
        var dz = bz + rgz * su;

        /* Unnormiert lassen; Strecke = t * len. */
        var len = Math.sqrt(dx * dx + dy2 + dz * dz);
        var tLimit = maxDist / len;

        var mapX = camX, mapY = camY, mapZ = camZ;
        var stepX, stepZ, deltaX, deltaZ, sdX, sdZ;
        var sdY = sdY0;

        if (dx > 0) { stepX = 1; deltaX = 1 / dx; sdX = (mapX + 1 - ox) * deltaX; }
        else if (dx < 0) { stepX = -1; deltaX = -1 / dx; sdX = (ox - mapX) * deltaX; }
        else { stepX = 0; deltaX = BIG; sdX = BIG; }

        if (dz > 0) { stepZ = 1; deltaZ = 1 / dz; sdZ = (mapZ + 1 - oz) * deltaZ; }
        else if (dz < 0) { stepZ = -1; deltaZ = -1 / dz; sdZ = (oz - mapZ) * deltaZ; }
        else { stepZ = 0; deltaZ = BIG; sdZ = BIG; }

        /* Durchsichtige Medien aufsummieren (Wasser, Glas, Eis). */
        var trans = 1, tintR = 0, tintG = 0, tintB = 0, a, b;
        if (camTintA > 0) {
          tintR = camTintA * camTintR;
          tintG = camTintA * camTintG;
          tintB = camTintA * camTintB;
          trans = 1 - camTintA;
        }

        var t = 0, side = 0, hitB = 0, guard = 0;

        while (t < tLimit) {
          if (guard++ > 512) { break; }
          if (sdX <= sdY) {
            if (sdX <= sdZ) { mapX += stepX; t = sdX; sdX += deltaX; side = 0; }
            else { mapZ += stepZ; t = sdZ; sdZ += deltaZ; side = 2; }
          } else if (sdY <= sdZ) {
            mapY += stepY; t = sdY; sdY += deltaY; side = 1;
          } else {
            mapZ += stepZ; t = sdZ; sdZ += deltaZ; side = 2;
          }

          if (mapX < 0 || mapY < 0 || mapZ < 0 || mapX >= sx || mapY >= sy || mapZ >= sz) {
            /* Ausserhalb der Welt: nur abbrechen, wenn sich der Strahl auch
               entfernt. Sonst fliegt er gerade erst hinein — etwa beim
               Kreativflug oberhalb der Weltdecke. */
            if ((mapX < 0 && stepX <= 0) || (mapX >= sx && stepX >= 0) ||
                (mapY < 0 && stepY <= 0) || (mapY >= sy && stepY >= 0) ||
                (mapZ < 0 && stepZ <= 0) || (mapZ >= sz && stepZ >= 0)) {
              hitB = 0; break;
            }
            continue;
          }
          b = blocks[mapX + sx * (mapZ + sz * mapY)];
          if (b === 0) { continue; }
          if (fOpaque[b] === 1) { hitB = b; break; }

          a = fAlpha[b];
          tintR += trans * a * avgR[b];
          tintG += trans * a * avgG[b];
          tintB += trans * a * avgB[b];
          trans *= (1 - a);
          if (trans < 0.02) { hitB = 0; break; }
        }

        var R, G, Bc;

        if (hitB !== 0 && trans >= 0.02) {
          var dist = t * len;
          var hx = ox + dx * t, hy = oy + dy * t, hz = oz + dz * t;
          var u, v, texI, faceShade;

          if (side === 0) {
            u = hz - mapZ; v = 1 - (hy - mapY);
            texI = texSide[hitB]; faceShade = FACE_X;
          } else if (side === 1) {
            u = hx - mapX; v = hz - mapZ;
            if (stepY > 0) { texI = texBot[hitB]; faceShade = FACE_BOTTOM; }
            else { texI = texTop[hitB]; faceShade = FACE_TOP; }
          } else {
            u = hx - mapX; v = 1 - (hy - mapY);
            texI = texSide[hitB]; faceShade = FACE_Z;
          }

          /* Licht aus dem Voxel, aus dem der Strahl kam */
          var lx = mapX, ly = mapY, lz = mapZ;
          if (side === 0) { lx -= stepX; } else if (side === 1) { ly -= stepY; }
          else { lz -= stepZ; }
          var lv = 0;
          if (lx >= 0 && ly >= 0 && lz >= 0 && lx < sx && ly < sy && lz < sz) {
            var packed = lightArr[lx + sx * (lz + sz * ly)];
            var skyL = (packed >> 4) * daylight;
            var blkL = packed & 15;
            lv = (skyL > blkL ? skyL : blkL) * 0.0666667;
          }

          var bright = (ambient + (1 - ambient) * lv) * faceShade;
          var lvl = (bright * 31) | 0;
          if (lvl < 0) { lvl = 0; } else if (lvl > 31) { lvl = 31; }
          var so = lvl << 8;

          var c, ti;
          if (useTex) {
            var tu = (u * TS) | 0; if (tu < 0) { tu = 0; } else if (tu >= TS) { tu = TS - 1; }
            var tv = (v * TS) | 0; if (tv < 0) { tv = 0; } else if (tv >= TS) { tv = TS - 1; }
            ti = (tv << 4) + tu;
            c = atlas[(texI << 8) + ti];
            if (breakProg > 0 && mapX === selX && mapY === selY && mapZ === selZ) {
              if (crack[ti] < breakProg * 255) { c = 0; }
            }
          } else {
            c = flatColor[texI];
          }

          R = shade[so + ((c >> 16) & 255)];
          G = shade[so + ((c >> 8) & 255)];
          Bc = shade[so + (c & 255)];

          /* Auswahlrahmen um den anvisierten Block */
          if (mapX === selX && mapY === selY && mapZ === selZ) {
            var eu = u < 0.5 ? u : 1 - u;
            var ev = v < 0.5 ? v : 1 - v;
            if (eu < 0.035 || ev < 0.035) {
              R = R * 0.3 + 30; G = G * 0.3 + 30; Bc = Bc * 0.3 + 40;
            }
          }

          if (dist > fogStart) {
            var fg = (dist - fogStart) / fogRange;
            if (fg > 1) { fg = 1; }
            fg *= fg;
            R += (horizonR - R) * fg;
            G += (horizonG - G) * fg;
            Bc += (horizonB - Bc) * fg;
          }
          depth[o] = dist;
        } else {
          /* --- Himmel ------------------------------------------------- */
          var ndy = dy / len;
          var ndx = dx / len, ndz = dz / len;
          var si = ((ndy + 1) * 31.5) | 0;
          if (si < 0) { si = 0; } else if (si > 63) { si = 63; }
          R = skyR[si]; G = skyG[si]; Bc = skyB[si];

          var sd = ndx * sunX + ndy * sunY + ndz * sunZ;
          if (sd > 0.9986) {
            if (daylight > 0.25) { R = 255; G = 250; Bc = 226; }
            else { R = 228; G = 234; Bc = 246; }
          } else if (sd > 0.995) {
            var gl = (sd - 0.995) / 0.0036;
            R += (255 - R) * gl * 0.6;
            G += (248 - G) * gl * 0.55;
            Bc += (210 - Bc) * gl * 0.4;
          }

          if (daylight < 0.35 && ndy > 0.02) {
            var hsh = ((ndx * 8191) | 0) ^ ((ndy * 6151) | 0) ^ ((ndz * 12289) | 0);
            hsh = (hsh * 1103515 + 12345) & 0x7fffffff;
            if ((hsh % 1499) < 2) {
              var stb = (1 - daylight / 0.35) * 190;
              R += stb; G += stb; Bc += stb;
            }
          }

          if (showClouds && ndy > 0.03) {
            var ct = (cloudY - oy) / ndy;
            if (ct < 700) {
              var cxp = ox + ndx * ct + cloudOff;
              var czp = oz + ndz * ct;
              var ci = ((((cxp / 7) | 0) % cloudN) + cloudN) % cloudN;
              var cj = ((((czp / 7) | 0) % cloudN) + cloudN) % cloudN;
              if (cloudsArr[cj * cloudN + ci]) {
                var cf = 0.6 * (1 - ct / 700);
                var cc = 140 + daylight * 110;
                R += (cc - R) * cf; G += (cc - G) * cf; Bc += (cc + 8 - Bc) * cf;
              }
            }
          }
          depth[o] = maxDist;
        }

        if (trans < 1) {
          R = R * trans + tintR;
          G = G * trans + tintG;
          Bc = Bc * trans + tintB;
        }

        R = R < 0 ? 0 : (R > 255 ? 255 : R | 0);
        G = G < 0 ? 0 : (G > 255 ? 255 : G | 0);
        Bc = Bc < 0 ? 0 : (Bc > 255 ? 255 : Bc | 0);

        if (data32) {
          data32[o] = 0xFF000000 | (Bc << 16) | (G << 8) | R;
        } else if (data8) {
          var q = o << 2;
          data8[q] = R; data8[q + 1] = G; data8[q + 2] = Bc; data8[q + 3] = 255;
        } else {
          pxbuf[o] = (R << 16) | (G << 8) | Bc;
        }
      }
    }

    this.present();
    this.frame++;
  };

  /* ---------------------------------------------------------------------
   * Ausgabe
   * ------------------------------------------------------------------- */
  Renderer.prototype.present = function () {
    if (this.img) {
      this.ictx.putImageData(this.img, 0, 0);
      this.setSmoothing(false);
      this.ctx.drawImage(this.icanvas, 0, 0, this.rw, this.rh, 0, 0, this.dw, this.dh);
    } else {
      this.presentFillRect();
    }
  };

  /* Fallback ohne ImageData: gleichfarbige Nachbarn einer Zeile zu einem
     Rechteck zusammenfassen — spart typisch 80-90 % der fillRect-Aufrufe. */
  Renderer.prototype.presentFillRect = function () {
    var ctx = this.ctx;
    var rw = this.rw, rh = this.rh;
    var sw = this.dw / rw, sh = this.dh / rh;
    var px = this.px;
    var x, y, base, runStart, runColor, c;

    for (y = 0; y < rh; y++) {
      base = y * rw;
      runStart = 0;
      runColor = px[base];
      for (x = 1; x <= rw; x++) {
        c = (x < rw) ? px[base + x] : -1;
        if (c !== runColor) {
          ctx.fillStyle = '#' + ('00000' + runColor.toString(16)).slice(-6);
          ctx.fillRect(Math.floor(runStart * sw), Math.floor(y * sh),
                       Math.ceil((x - runStart) * sw), Math.ceil(sh));
          runStart = x;
          runColor = c;
        }
      }
    }
  };

  /* ---------------------------------------------------------------------
   * Zielerfassung in Blickrichtung — dieselbe DDA ohne Schattierung.
   * Liefert getroffenen Block plus die Nachbarzelle zum Platzieren.
   * ------------------------------------------------------------------- */
  Renderer.prototype.pick = function (cam, reach, hitLiquids) {
    var world = this.world;
    var sx = world.sx, sy = world.sy, sz = world.sz;
    var blocks = world.blocks;

    var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    var cyw = Math.cos(cam.yaw), syw = Math.sin(cam.yaw);
    var dx = syw * cp, dy = sp, dz = cyw * cp;

    var ox = cam.x, oy = cam.y, oz = cam.z;
    var mapX = Math.floor(ox), mapY = Math.floor(oy), mapZ = Math.floor(oz);
    var stepX, stepY, stepZ, deltaX, deltaY, deltaZ, sdX, sdY, sdZ;

    if (dx > 0) { stepX = 1; deltaX = 1 / dx; sdX = (mapX + 1 - ox) * deltaX; }
    else if (dx < 0) { stepX = -1; deltaX = -1 / dx; sdX = (ox - mapX) * deltaX; }
    else { stepX = 0; deltaX = BIG; sdX = BIG; }
    if (dy > 0) { stepY = 1; deltaY = 1 / dy; sdY = (mapY + 1 - oy) * deltaY; }
    else if (dy < 0) { stepY = -1; deltaY = -1 / dy; sdY = (oy - mapY) * deltaY; }
    else { stepY = 0; deltaY = BIG; sdY = BIG; }
    if (dz > 0) { stepZ = 1; deltaZ = 1 / dz; sdZ = (mapZ + 1 - oz) * deltaZ; }
    else if (dz < 0) { stepZ = -1; deltaZ = -1 / dz; sdZ = (oz - mapZ) * deltaZ; }
    else { stepZ = 0; deltaZ = BIG; sdZ = BIG; }

    var t = 0, side = 0, guard = 0;
    var prevX = mapX, prevY = mapY, prevZ = mapZ;

    while (t < reach) {
      if (guard++ > 256) { break; }
      prevX = mapX; prevY = mapY; prevZ = mapZ;
      if (sdX <= sdY) {
        if (sdX <= sdZ) { mapX += stepX; t = sdX; sdX += deltaX; side = 0; }
        else { mapZ += stepZ; t = sdZ; sdZ += deltaZ; side = 2; }
      } else if (sdY <= sdZ) {
        mapY += stepY; t = sdY; sdY += deltaY; side = 1;
      } else {
        mapZ += stepZ; t = sdZ; sdZ += deltaZ; side = 2;
      }
      if (mapX < 0 || mapY < 0 || mapZ < 0 || mapX >= sx || mapY >= sy || mapZ >= sz) {
        if ((mapX < 0 && stepX <= 0) || (mapX >= sx && stepX >= 0) ||
            (mapY < 0 && stepY <= 0) || (mapY >= sy && stepY >= 0) ||
            (mapZ < 0 && stepZ <= 0) || (mapZ >= sz && stepZ >= 0)) {
          return { hit: false };
        }
        continue;
      }
      var b = blocks[mapX + sx * (mapZ + sz * mapY)];
      if (b === 0) { continue; }
      if (!hitLiquids && defs[b].liquid) { continue; }
      return {
        hit: true, block: b, dist: t, side: side,
        x: mapX, y: mapY, z: mapZ,
        px: prevX, py: prevY, pz: prevZ
      };
    }
    return { hit: false };
  };

  global.Renderer = Renderer;
}(this));
