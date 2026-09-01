/* ---------------------------------------------------------------------------
 * world.js — endliche Voxelwelt (wie Minecraft Classic) mit Terraingenerierung,
 * Sonnen-/Blocklicht per Flood-Fill und RLE-Speicherstand.
 *
 * Speicherlayout: i = x + sx * (z + sz * y)
 *   +1        -> Nachbar in +X
 *   +sx       -> Nachbar in +Z
 *   +sx*sz    -> Nachbar in +Y
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Compat = global.Compat;
  var U8 = Compat.U8;
  var I32 = Compat.I32;
  var Blocks = global.Blocks;
  var B = Blocks.B;
  var defs = Blocks.defs;

  function World(opts) {
    opts = opts || {};
    this.sx = opts.sx || 128;
    this.sy = opts.sy || 64;
    this.sz = opts.sz || 128;
    this.seed = opts.seed || ((Math.random() * 0x7fffffff) | 0);
    this.seaLevel = opts.seaLevel || Math.floor(this.sy * 0.47);

    this.area = this.sx * this.sz;
    this.volume = this.area * this.sy;

    this.blocks = new U8(this.volume);
    this.light = new U8(this.volume);       /* hohes Nibble = Sonne, tiefes = Block */
    this.height = new U8(this.area);        /* hoechster nicht-Luft-Block je Spalte */

    this.noise = new global.Noise(this.seed);
    this.rng = new global.Rng(this.seed ^ 0x5f3759df);

    this.buckets = [];
    for (var i = 0; i < 16; i++) { this.buckets[i] = []; }
  }

  World.prototype.idx = function (x, y, z) {
    return x + this.sx * (z + this.sz * y);
  };

  World.prototype.inBounds = function (x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  };

  /* Ungepruefter Zugriff — nur benutzen, wenn die Grenzen schon feststehen. */
  World.prototype.getFast = function (x, y, z) {
    return this.blocks[x + this.sx * (z + this.sz * y)];
  };

  World.prototype.get = function (x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) {
      return (y < 0) ? B.BEDROCK : B.AIR;
    }
    return this.blocks[x + this.sx * (z + this.sz * y)];
  };

  World.prototype.setRaw = function (x, y, z, id) {
    if (!this.inBounds(x, y, z)) { return; }
    this.blocks[x + this.sx * (z + this.sz * y)] = id;
  };

  World.prototype.skyAt = function (i) { return this.light[i] >> 4; };
  World.prototype.blockAt = function (i) { return this.light[i] & 15; };

  /* =======================================================================
   * Terraingenerierung
   * ===================================================================== */

  /* Hoehenprofil + Biom fuer eine Spalte.
   *
   * Die Frequenzen sind als Wellenlaenge in Bloecken angegeben, damit die
   * Landschaft unabhaengig von der Weltgroesse gleich aussieht — bei einer
   * 64er-Welt (2DS) genauso wie bei 160 Bloecken Kantenlaenge.
   * Die Hoehenamplituden skalieren mit der Welthoehe.
   */
  /* Wellenlaengen in Bloecken. Die Werte sind an der tatsaechlich erreichten
     Spreizung des Rauschens gemessen, nicht am theoretischen Wertebereich:
     ueber eine endliche Welt erreicht fBm seine Extreme nie. Bei WL 56 liegt
     die Spanne von e bei etwa +-0.50, die Gebirgsmaske bei WL 70 bei 0..0.38
     (bei WL 124 waeren es nur 0.07 — praktisch flach). */
  var WL_BASE = 56;     /* Grundrelief: Huegel und Senken   */
  var WL_DETAIL = 19;   /* Feinstruktur                     */
  var WL_RIDGE = 70;    /* Gebirgsmaske                     */
  var WL_BIOME = 62;    /* Biomflecken                      */

  /* Hoehenamplituden, so gewaehlt, dass etwa 60 % der Flaeche Land ist:
     sd(26*e) betraegt rund 4.6 Bloecke, der Versatz von 1.5 verschiebt den
     Mittelwert entsprechend ueber den Meeresspiegel. */
  var AMP_BASE = 26, AMP_DETAIL = 3, AMP_RIDGE = 32, AMP_BIAS = 1.5;

  World.prototype.columnInfo = function (x, z) {
    var n = this.noise;
    var sea = this.seaLevel;
    var vs = this.sy / 64;                       /* vertikaler Massstab */

    var fb = 1 / WL_BASE, fd = 1 / WL_DETAIL, fr = 1 / WL_RIDGE, fbi = 1 / WL_BIOME;

    var e = n.fbm2(x * fb, z * fb, 4, 2, 0.5);
    var d = n.fbm2(x * fd + 100, z * fd + 100, 3, 2, 0.5);
    var m = n.fbm2(x * fr + 512, z * fr + 512, 2, 2, 0.5);
    var ridge = m > 0 ? m * m : 0;               /* nur positive Kuppen */

    var h = sea + (AMP_BIAS + e * AMP_BASE + d * AMP_DETAIL + ridge * AMP_RIDGE) * vs;
    h = Math.round(h);
    if (h < 2) { h = 2; }
    if (h > this.sy - 6) { h = this.sy - 6; }

    var temp = n.fbm2(x * fbi + 900, z * fbi + 900, 2, 2, 0.5);
    var hum = n.fbm2(x * fbi * 0.83 + 305, z * fbi * 0.83 + 305, 2, 2, 0.5);

    var biome;
    if (temp > 0.22 && hum < 0.05) { biome = 'desert'; }
    else if (temp < -0.32) { biome = 'snow'; }
    else if (hum > 0.12) { biome = 'forest'; }
    else { biome = 'plains'; }

    return { h: h, biome: biome, temp: temp, hum: hum };
  };

  World.prototype.generateColumn = function (x, z) {
    var info = this.columnInfo(x, z);
    var h = info.h, biome = info.biome;
    var sea = this.seaLevel, sy = this.sy;
    var rng = this.rng, n = this.noise;
    var y, id, i, depth;

    var beach = (h <= sea + 1 && h >= sea - 2);
    var sandy = (biome === 'desert') || beach;

    for (y = 0; y < sy; y++) {
      i = this.idx(x, y, z);
      id = B.AIR;

      if (y === 0) {
        id = B.BEDROCK;
      } else if (y <= 2 && rng.next() < (0.75 - y * 0.22)) {
        id = B.BEDROCK;
      } else if (y <= h) {
        depth = h - y;
        if (depth === 0) {
          if (sandy) { id = B.SAND; }
          else if (biome === 'snow') { id = B.SNOW; }
          else { id = B.GRASS; }
        } else if (depth < 4) {
          id = sandy ? B.SAND : B.DIRT;
        } else if (sandy && depth < 7) {
          id = B.SANDSTONE;
        } else {
          id = B.STONE;
        }
      } else if (y <= sea) {
        id = B.WATER;
      }

      /* Hoehlen: dort, wo zwei versetzte Rauschfelder gleichzeitig nahe null
         sind, entsteht eine Kurve im Raum — daraus werden roehrenartige
         Gaenge statt kugeliger Blasen. Zusaetzlich seltene grosse Hallen. */
      if (id === B.STONE || id === B.DIRT || id === B.SAND || id === B.SANDSTONE) {
        if (y > 1 && y < h - 1) {
          var c1 = n.n3(x * 0.045, y * 0.070, z * 0.045);
          var c2 = n.n3(x * 0.045 + 77, y * 0.070 + 77, z * 0.045 + 77);
          if (c1 * c1 + c2 * c2 < 0.0055) { id = B.AIR; }
          else if (y < h - 6 && n.fbm3(x * 0.018, y * 0.032, z * 0.018, 2, 2, 0.5) > 0.52) {
            id = B.AIR;
          }
        }
      }

      /* Erze — Haeufigkeit und Tiefe grob an das Original angelehnt. */
      if (id === B.STONE) {
        var r = rng.next();
        if (r < 0.0090) { id = B.COAL_ORE; }
        else if (y < sea * 0.85 && r < 0.0140) { id = B.IRON_ORE; }
        else if (y < sea * 0.45 && r < 0.0160) { id = B.GOLD_ORE; }
        else if (y < sea * 0.35 && r < 0.0172) { id = B.REDSTONE_ORE; }
        else if (y < sea * 0.40 && r < 0.0180) { id = B.LAPIS_ORE; }
        else if (y < sea * 0.28 && r < 0.0186) { id = B.DIAMOND_ORE; }
        else if (y < sea * 0.25 && r < 0.0189) { id = B.EMERALD_ORE; }
        else if (r < 0.0230) { id = B.GRAVEL; }
      }

      /* Lava in den tiefsten Schichten */
      if (id === B.AIR && y < 6 && y > 0) {
        if (n.n3(x * 0.05, y * 0.2, z * 0.05) > 0.25) { id = B.LAVA; }
      }

      this.blocks[i] = id;
    }

    return info;
  };

  World.prototype.decorateColumn = function (x, z, info) {
    var rng = this.rng;
    var h = info.h, biome = info.biome;
    var sea = this.seaLevel;
    if (h <= sea) { return; }                       /* nichts unter Wasser */
    if (this.get(x, h, z) === B.AIR) { return; }

    var top = this.get(x, h, z);

    if (biome === 'desert') {
      if (top === B.SAND && rng.next() < 0.010) { this.placeCactus(x, h + 1, z); }
      return;
    }
    if (top !== B.GRASS && top !== B.SNOW) { return; }

    var chance = (biome === 'forest') ? 0.055 : (biome === 'snow' ? 0.020 : 0.012);
    if (rng.next() < chance) {
      var birch = (biome !== 'snow') && rng.next() < 0.3;
      this.placeTree(x, h + 1, z, birch);
    }
  };

  World.prototype.placeCactus = function (x, y, z) {
    var n = 1 + this.rng.int(3), i;
    for (i = 0; i < n; i++) {
      if (y + i >= this.sy) { break; }
      this.setRaw(x, y + i, z, B.CACTUS);
    }
  };

  World.prototype.placeTree = function (x, y, z, birch) {
    var rng = this.rng;
    var trunk = birch ? B.BIRCH_LOG : B.LOG;
    var leaf = birch ? B.BIRCH_LEAVES : B.LEAVES;
    var hgt = (birch ? 5 : 4) + rng.int(3);
    var dx, dy, dz, r, d;

    if (x < 3 || z < 3 || x >= this.sx - 3 || z >= this.sz - 3) { return; }
    if (y + hgt + 2 >= this.sy) { return; }

    /* Krone zuerst, damit der Stamm die Blaetter ueberschreibt. */
    for (dy = hgt - 3; dy <= hgt + 1; dy++) {
      r = (dy >= hgt) ? 1 : 2;
      for (dx = -r; dx <= r; dx++) {
        for (dz = -r; dz <= r; dz++) {
          d = dx * dx + dz * dz;
          if (d > r * r + 1) { continue; }
          if (d === r * r + 1 && rng.next() < 0.5) { continue; }
          if (this.get(x + dx, y + dy, z + dz) === B.AIR) {
            this.setRaw(x + dx, y + dy, z + dz, leaf);
          }
        }
      }
    }
    for (dy = 0; dy < hgt; dy++) { this.setRaw(x, y + dy, z, trunk); }
  };

  /* Hoechster nicht-Luft-Block je Spalte — fuer Spawn und Schnellabfragen. */
  World.prototype.rebuildHeight = function (x0, x1, z0, z1) {
    var x, y, z, id;
    x0 = x0 || 0; x1 = (x1 === undefined) ? this.sx : x1;
    z0 = z0 || 0; z1 = (z1 === undefined) ? this.sz : z1;
    for (z = z0; z < z1; z++) {
      for (x = x0; x < x1; x++) {
        for (y = this.sy - 1; y > 0; y--) {
          id = this.blocks[this.idx(x, y, z)];
          if (id !== B.AIR) { break; }
        }
        this.height[x + this.sx * z] = y;
      }
    }
  };

  /* =======================================================================
   * Licht
   * ===================================================================== */

  /* Senkrechter Sonnenlichtdurchgang fuer eine Spalte; setzt gleichzeitig die
     BFS-Saatpunkte.
     wipe = true loescht dabei auch das Blocklicht-Nibble. Das spart beim
     Nachbeleuchten einen kompletten zweiten Durchlauf ueber die Box: die
     Emitter werden anschliessend ohnehin neu eingesammelt. */
  World.prototype.sunColumn = function (x, z, seed, wipe) {
    var sy = this.sy, y, i, l = 15, id, att;
    for (y = sy - 1; y >= 0; y--) {
      i = x + this.sx * (z + this.sz * y);
      id = this.blocks[i];
      att = defs[id].att;
      if (att >= 15) { l = 0; }
      else if (att > 0) { l -= att; if (l < 0) { l = 0; } }
      this.light[i] = wipe ? (l << 4) : ((l << 4) | (this.light[i] & 15));
      if (l > 0 && seed) { this.buckets[l].push(i); }
      if (l === 0 && att >= 15) {
        /* Rest der Spalte bleibt dunkel — trotzdem sauber nullen. */
        for (y--; y >= 0; y--) {
          i = x + this.sx * (z + this.sz * y);
          this.light[i] = wipe ? 0 : (this.light[i] & 15);
        }
        break;
      }
    }
  };

  /* Bucket-BFS: verarbeitet Helligkeiten von 15 abwaerts, jede Zelle landet
     pro Verbesserung genau einmal im Eimer. */
  World.prototype.spread = function (isSky, box) {
    var buckets = this.buckets;
    var sx = this.sx, sz = this.sz, sy = this.sy, area = this.area;
    var l, q, qi, i, k, ni, nl, att, cur, x, y, z;
    var shift = isSky ? 4 : 0;
    var mask = isSky ? 15 : 0xF0;

    for (l = 15; l >= 1; l--) {
      q = buckets[l];
      for (qi = 0; qi < q.length; qi++) {
        i = q[qi];
        cur = isSky ? (this.light[i] >> 4) : (this.light[i] & 15);
        if (cur !== l) { continue; }                   /* veralteter Eintrag */

        y = (i / area) | 0;
        var rem = i - y * area;
        z = (rem / sx) | 0;
        x = rem - z * sx;

        for (k = 0; k < 6; k++) {
          var nx = x, ny = y, nz = z;
          if (k === 0) { nx++; } else if (k === 1) { nx--; }
          else if (k === 2) { nz++; } else if (k === 3) { nz--; }
          else if (k === 4) { ny++; } else { ny--; }
          if (nx < 0 || ny < 0 || nz < 0 || nx >= sx || ny >= sy || nz >= sz) { continue; }
          if (box && (nx < box.x0 || nx > box.x1 || nz < box.z0 || nz > box.z1)) { continue; }

          ni = nx + sx * (nz + sz * ny);
          att = defs[this.blocks[ni]].att;
          if (att >= 15) { continue; }
          nl = l - (att > 1 ? att : 1);
          if (nl <= 0) { continue; }

          var nc = isSky ? (this.light[ni] >> 4) : (this.light[ni] & 15);
          if (nl > nc) {
            this.light[ni] = (this.light[ni] & mask) | (nl << shift);
            buckets[nl].push(ni);
          }
        }
      }
      q.length = 0;
    }
    for (l = 0; l < 16; l++) { buckets[l].length = 0; }
  };

  World.prototype.computeLightFull = function () {
    var x, z, i;
    for (i = 0; i < this.volume; i++) { this.light[i] = 0; }

    for (z = 0; z < this.sz; z++) {
      for (x = 0; x < this.sx; x++) { this.sunColumn(x, z, true); }
    }
    this.spread(true, null);

    /* Blocklicht (Glowstone, Lava, ...) */
    for (i = 0; i < this.volume; i++) {
      var em = defs[this.blocks[i]].light;
      if (em > 0) {
        this.light[i] = (this.light[i] & 0xF0) | em;
        this.buckets[em].push(i);
      }
    }
    this.spread(false, null);
  };

  /* Nach einer Blockaenderung nur die Umgebung neu berechnen.
   *
   * Der Radius bestimmt die Kosten quadratisch. Licht reicht hoechstens 15
   * Bloecke weit, also waere r = 16 exakt; das kostet aber ueber 60 000
   * Zellen pro gesetztem Block und ruckelt auf schwacher Hardware sichtbar.
   * relightRadius laesst sich deshalb pro Geraet senken — der Fehler bleibt
   * auf den Rand der Box beschraenkt und verschwindet bei der naechsten
   * Aenderung in der Naehe wieder.
   */
  World.prototype.relightRadius = 16;

  World.prototype.relightAround = function (cx, cz, r) {
    r = r || this.relightRadius;
    var x0 = Math.max(0, cx - r), x1 = Math.min(this.sx - 1, cx + r);
    var z0 = Math.max(0, cz - r), z1 = Math.min(this.sz - 1, cz + r);
    var box = { x0: x0, x1: x1, z0: z0, z1: z1 };
    var x, y, z, i;

    /* sunColumn mit wipe=true schreibt beide Nibbles neu — ein separater
       Loeschdurchlauf ueber die Box ist damit ueberfluessig. */
    for (z = z0; z <= z1; z++) {
      for (x = x0; x <= x1; x++) { this.sunColumn(x, z, true, true); }
    }
    /* Randzellen ausserhalb der Box strahlen in die Box hinein. */
    this.seedBorder(box, true);
    this.spread(true, box);

    for (z = z0; z <= z1; z++) {
      for (x = x0; x <= x1; x++) {
        for (y = 0; y < this.sy; y++) {
          i = x + this.sx * (z + this.sz * y);
          var em = defs[this.blocks[i]].light;
          if (em > 0) {
            this.light[i] = (this.light[i] & 0xF0) | em;
            this.buckets[em].push(i);
          }
        }
      }
    }
    this.seedBorder(box, false);
    this.spread(false, box);

    this.rebuildHeight(x0, x1 + 1, z0, z1 + 1);
  };

  World.prototype.seedBorder = function (box, isSky) {
    var sx = this.sx, sz = this.sz, sy = this.sy;
    var x, y, z, i, l;
    var edges = [
      { x0: box.x0 - 1, x1: box.x0 - 1, z0: box.z0, z1: box.z1 },
      { x0: box.x1 + 1, x1: box.x1 + 1, z0: box.z0, z1: box.z1 },
      { x0: box.x0, x1: box.x1, z0: box.z0 - 1, z1: box.z0 - 1 },
      { x0: box.x0, x1: box.x1, z0: box.z1 + 1, z1: box.z1 + 1 }
    ];
    for (var e = 0; e < edges.length; e++) {
      var ed = edges[e];
      if (ed.x0 < 0 || ed.x1 >= sx || ed.z0 < 0 || ed.z1 >= sz) { continue; }
      for (z = ed.z0; z <= ed.z1; z++) {
        for (x = ed.x0; x <= ed.x1; x++) {
          for (y = 0; y < sy; y++) {
            i = x + sx * (z + sz * y);
            l = isSky ? (this.light[i] >> 4) : (this.light[i] & 15);
            if (l > 1) { this.buckets[l].push(i); }
          }
        }
      }
    }
  };

  /* =======================================================================
   * Bloecke setzen (mit Lichtnachfuehrung)
   * ===================================================================== */
  World.prototype.setBlock = function (x, y, z, id) {
    if (!this.inBounds(x, y, z)) { return false; }
    var i = this.idx(x, y, z);
    if (this.blocks[i] === id) { return false; }
    this.blocks[i] = id;
    this.relightAround(x, z);          /* Radius kommt aus relightRadius */
    return true;
  };

  /* =======================================================================
   * Erzeugung in Scheiben, damit der Browser nicht blockiert
   * (auf dem 2DS sonst "Skript reagiert nicht")
   * ===================================================================== */
  World.prototype.generateAsync = function (onProgress, onDone) {
    var self = this;
    var x = 0;
    var infos = [];
    var sliceW = Compat.isHandheld ? 4 : 16;
    var phase = 0;

    function step() {
      var i, z, t0 = Compat.now();

      if (phase === 0) {                                  /* Grundgelaende */
        while (x < self.sx && (Compat.now() - t0) < 40) {
          for (i = 0; i < sliceW && x < self.sx; i++, x++) {
            for (z = 0; z < self.sz; z++) {
              infos.push(self.generateColumn(x, z));
            }
          }
        }
        onProgress(0.05 + 0.55 * (x / self.sx), 'Gelaende');
        if (x >= self.sx) { phase = 1; x = 0; }
      } else if (phase === 1) {                           /* Baeume & Kakteen */
        while (x < self.sx && (Compat.now() - t0) < 40) {
          for (z = 0; z < self.sz; z++) {
            self.decorateColumn(x, z, infos[x * self.sz + z]);
          }
          x++;
        }
        onProgress(0.60 + 0.15 * (x / self.sx), 'Vegetation');
        if (x >= self.sx) { phase = 2; x = 0; }
      } else if (phase === 2) {                           /* Hoehenkarte */
        self.rebuildHeight();
        onProgress(0.80, 'Hoehenkarte');
        phase = 3;
      } else if (phase === 3) {                           /* Licht */
        onProgress(0.85, 'Beleuchtung');
        self.computeLightFull();
        onProgress(1, 'Fertig');
        infos = null;
        onDone();
        return;
      }
      global.setTimeout(step, 0);
    }
    global.setTimeout(step, 0);
  };

  /* =======================================================================
   * Spawnpunkt
   * ===================================================================== */
  World.prototype.findSpawn = function () {
    var cx = (this.sx / 2) | 0, cz = (this.sz / 2) | 0;
    var best = null, r, a, x, z, y, id;

    for (r = 0; r < Math.min(this.sx, this.sz) / 2; r += 2) {
      for (a = 0; a < 16; a++) {
        x = cx + Math.round(Math.cos(a * Math.PI / 8) * r);
        z = cz + Math.round(Math.sin(a * Math.PI / 8) * r);
        if (x < 2 || z < 2 || x >= this.sx - 2 || z >= this.sz - 2) { continue; }
        y = this.height[x + this.sx * z];
        id = this.get(x, y, z);
        if (id !== B.WATER && id !== B.LAVA && id !== B.AIR && y > this.seaLevel) {
          best = { x: x + 0.5, y: y + 1.8, z: z + 0.5 };
          break;
        }
      }
      if (best) { break; }
    }
    if (!best) { best = { x: cx + 0.5, y: this.sy - 10, z: cz + 0.5 }; }
    return best;
  };

  /* =======================================================================
   * Speichern / Laden  (Lauflaengenkodierung, Base36)
   * ===================================================================== */
  World.prototype.serialize = function () {
    var out = [];
    var i, cur = this.blocks[0], run = 1;
    for (i = 1; i < this.volume; i++) {
      if (this.blocks[i] === cur && run < 1000000) { run++; }
      else {
        out.push(cur.toString(36) + '.' + run.toString(36));
        cur = this.blocks[i]; run = 1;
      }
    }
    out.push(cur.toString(36) + '.' + run.toString(36));
    return [this.sx, this.sy, this.sz, this.seed, this.seaLevel].join(',') + '|' + out.join(',');
  };

  World.deserialize = function (str) {
    var parts = str.split('|');
    var head = parts[0].split(',');
    var w = new World({
      sx: parseInt(head[0], 10), sy: parseInt(head[1], 10), sz: parseInt(head[2], 10),
      seed: parseInt(head[3], 10), seaLevel: parseInt(head[4], 10)
    });
    var runs = parts[1].split(',');
    var p = 0, i, j, seg, dot, id, n;
    for (i = 0; i < runs.length; i++) {
      seg = runs[i];
      dot = seg.indexOf('.');
      id = parseInt(seg.substring(0, dot), 36);
      n = parseInt(seg.substring(dot + 1), 36);
      for (j = 0; j < n && p < w.volume; j++) { w.blocks[p++] = id; }
    }
    w.rebuildHeight();
    w.computeLightFull();
    return w;
  };

  global.World = World;
}(this));
