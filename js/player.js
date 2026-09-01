/* ---------------------------------------------------------------------------
 * player.js — Spielerphysik: AABB-Kollision, Schwerkraft, Schwimmen, Fliegen,
 * Fallschaden, Ertrinken und Lebens-/Nahrungsanzeige.
 * ------------------------------------------------------------------------- */
(function (global) {
  'use strict';

  var Blocks = global.Blocks;
  var B = Blocks.B;
  var defs = Blocks.defs;

  var HW = 0.30;          /* halbe Breite  */
  var HEIGHT = 1.80;      /* Gesamthoehe   */
  var EYE = 1.62;         /* Augenhoehe    */
  var EYE_SNEAK = 1.40;

  var GRAVITY = 30.0;
  var JUMP_V = 8.4;
  var WALK = 4.3;
  var SPRINT = 5.9;
  var SNEAK = 1.35;
  var FLY = 10.5;
  var FLY_FAST = 22.0;
  var TERMINAL = 55;
  var WATER_DRAG = 0.80;
  var SWIM_UP = 3.2;

  function Player(world, spawn) {
    this.world = world;
    this.x = spawn.x; this.y = spawn.y; this.z = spawn.z;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.yaw = 0; this.pitch = 0;

    this.onGround = false;
    this.inWater = false;
    this.headInWater = false;
    this.inLava = false;
    this.sneaking = false;
    this.sprinting = false;
    this.flying = false;
    this.creative = false;

    this.health = 20;
    this.maxHealth = 20;
    this.food = 20;
    this.maxFood = 20;
    this.air = 300;         /* Ticks unter Wasser */
    this.maxAir = 300;
    this.dead = false;

    this.fallStart = this.y;
    this.wasOnGround = true;
    this.bob = 0;
    this.damageFlash = 0;
    this.regenTimer = 0;
    this.foodTimer = 0;
    this.hurtCooldown = 0;
    this.spawn = { x: spawn.x, y: spawn.y, z: spawn.z };
  }

  /* --- Kollisionsabfrage ------------------------------------------------ */
  Player.prototype.collidesAt = function (x, y, z) {
    var w = this.world;
    var x0 = Math.floor(x - HW), x1 = Math.floor(x + HW);
    var y0 = Math.floor(y), y1 = Math.floor(y + HEIGHT - 0.001);
    var z0 = Math.floor(z - HW), z1 = Math.floor(z + HW);
    var bx, by, bz, id;

    for (by = y0; by <= y1; by++) {
      for (bz = z0; bz <= z1; bz++) {
        for (bx = x0; bx <= x1; bx++) {
          if (bx < 0 || bz < 0 || bx >= w.sx || bz >= w.sz) { return true; }  /* Weltrand */
          if (by < 0) { return true; }
          if (by >= w.sy) { continue; }
          id = w.blocks[bx + w.sx * (bz + w.sz * by)];
          if (id !== 0 && defs[id].col) { return true; }
        }
      }
    }
    return false;
  };

  /* Welcher Block umgibt den angegebenen Punkt? */
  Player.prototype.blockAt = function (x, y, z) {
    return this.world.get(Math.floor(x), Math.floor(y), Math.floor(z));
  };

  Player.prototype.updateMedium = function () {
    var feet = this.blockAt(this.x, this.y + 0.1, this.z);
    var head = this.blockAt(this.x, this.y + EYE, this.z);
    this.inWater = (feet === B.WATER) || (head === B.WATER);
    this.headInWater = (head === B.WATER);
    this.inLava = (feet === B.LAVA) || (head === B.LAVA);
  };

  /* --- Hauptaktualisierung ---------------------------------------------- */
  Player.prototype.update = function (dt, input) {
    if (dt > 0.1) { dt = 0.1; }               /* nach Rucklern nicht durchtunneln */
    if (this.dead) { return; }

    this.updateMedium();
    this.sneaking = !!input.sneak && !this.flying;
    this.sprinting = !!input.sprint && !this.sneaking && input.forward > 0;

    /* --- gewuenschte horizontale Geschwindigkeit --------------------- */
    var speed;
    if (this.flying) { speed = input.sprint ? FLY_FAST : FLY; }
    else if (this.sneaking) { speed = SNEAK; }
    else if (this.sprinting) { speed = SPRINT; }
    else { speed = WALK; }
    if (this.inWater && !this.flying) { speed *= 0.62; }
    if (this.food <= 0) { speed *= 0.7; }

    var fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    var rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);

    var mx = fx * input.forward + rx * input.strafe;
    var mz = fz * input.forward + rz * input.strafe;
    var ml = Math.sqrt(mx * mx + mz * mz);
    if (ml > 1e-6) { mx = mx / ml * speed; mz = mz / ml * speed; }
    else { mx = 0; mz = 0; }

    /* Beschleunigung: in der Luft und im Wasser traeger als am Boden. */
    var accel = this.flying ? 12 : (this.onGround ? 18 : (this.inWater ? 6 : 5));
    var k = 1 - Math.exp(-accel * dt);
    this.vx += (mx - this.vx) * k;
    this.vz += (mz - this.vz) * k;

    /* --- Vertikal ----------------------------------------------------- */
    if (this.flying) {
      var vy = 0;
      if (input.jump) { vy += speed; }
      if (input.sneak) { vy -= speed; }
      this.vy += (vy - this.vy) * (1 - Math.exp(-12 * dt));
    } else if (this.inWater) {
      this.vy -= GRAVITY * 0.28 * dt;
      if (input.jump) { this.vy = SWIM_UP; }
      this.vy *= Math.pow(WATER_DRAG, dt * 20);
      if (this.vy < -6) { this.vy = -6; }
    } else if (this.inLava) {
      this.vy -= GRAVITY * 0.22 * dt;
      if (input.jump) { this.vy = 1.8; }
      this.vy *= Math.pow(0.66, dt * 20);
    } else {
      this.vy -= GRAVITY * dt;
      if (this.vy < -TERMINAL) { this.vy = -TERMINAL; }
      if (input.jump && this.onGround) {
        this.vy = JUMP_V;
        this.onGround = false;
        if (this.sprinting) { this.vx += fx * 1.6; this.vz += fz * 1.6; }
      }
    }

    /* --- Bewegung achsenweise aufloesen -------------------------------- */
    var wasGround = this.onGround;
    this.onGround = false;

    /* Y */
    var ny = this.y + this.vy * dt;
    if (!this.collidesAt(this.x, ny, this.z)) {
      this.y = ny;
    } else {
      if (this.vy < 0) {
        this.y = Math.floor(ny) + 1;
        this.onGround = true;
        this.landed(wasGround);
      } else if (this.vy > 0) {
        this.y = Math.floor(ny + HEIGHT) - HEIGHT - 0.001;
      }
      this.vy = 0;
    }

    /* X */
    var nx = this.x + this.vx * dt;
    if (!this.collidesAt(nx, this.y, this.z)) {
      /* Schleichen: nicht ueber die Kante laufen */
      if (this.sneaking && this.onGround && !this.groundUnder(nx, this.z)) { this.vx = 0; }
      else { this.x = nx; }
    } else { this.vx = 0; }

    /* Z */
    var nz = this.z + this.vz * dt;
    if (!this.collidesAt(this.x, this.y, nz)) {
      if (this.sneaking && this.onGround && !this.groundUnder(this.x, nz)) { this.vz = 0; }
      else { this.z = nz; }
    } else { this.vz = 0; }

    /* --- Fallhoehe merken --------------------------------------------- */
    if (this.onGround || this.inWater || this.flying) { this.fallStart = this.y; }
    else if (this.y > this.fallStart) { this.fallStart = this.y; }

    /* --- Kopfwackeln --------------------------------------------------- */
    var hs = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
    if (this.onGround && hs > 0.5) { this.bob += dt * hs * 1.9; }
    else { this.bob += dt * 0.6; }

    this.updateVitals(dt);
    if (this.damageFlash > 0) { this.damageFlash -= dt * 2.2; }
    if (this.hurtCooldown > 0) { this.hurtCooldown -= dt; }
  };

  /* Steht unter der Zielposition noch Boden? (Schleich-Kantenschutz) */
  Player.prototype.groundUnder = function (x, z) {
    var w = this.world;
    var y = Math.floor(this.y - 0.06);
    var x0 = Math.floor(x - HW), x1 = Math.floor(x + HW);
    var z0 = Math.floor(z - HW), z1 = Math.floor(z + HW);
    var bx, bz, id;
    for (bz = z0; bz <= z1; bz++) {
      for (bx = x0; bx <= x1; bx++) {
        id = w.get(bx, y, bz);
        if (id !== 0 && defs[id].col) { return true; }
      }
    }
    return false;
  };

  Player.prototype.landed = function (wasGround) {
    if (wasGround || this.creative || this.flying) { return; }
    var fall = this.fallStart - this.y;
    if (fall > 3.2) {
      var dmg = Math.floor(fall - 3.0);
      if (dmg > 0) { this.hurt(dmg, 'Sturz'); }
    }
    this.fallStart = this.y;
  };

  /* --- Leben, Nahrung, Luft --------------------------------------------- */
  Player.prototype.updateVitals = function (dt) {
    if (this.creative) {
      this.health = this.maxHealth;
      this.air = this.maxAir;
      return;
    }

    /* Luft */
    if (this.headInWater) {
      this.air -= dt * 60;
      if (this.air <= 0) {
        this.air = 0;
        this.drownTimer = (this.drownTimer || 0) + dt;
        if (this.drownTimer > 1) { this.drownTimer = 0; this.hurt(2, 'Ertrinken'); }
      }
    } else {
      this.air += dt * 180;
      if (this.air > this.maxAir) { this.air = this.maxAir; }
      this.drownTimer = 0;
    }

    /* Lava und Kaktus */
    if (this.inLava) {
      this.lavaTimer = (this.lavaTimer || 0) + dt;
      if (this.lavaTimer > 0.5) { this.lavaTimer = 0; this.hurt(4, 'Lava'); }
    } else { this.lavaTimer = 0; }

    if (this.touching(B.CACTUS)) {
      this.cactusTimer = (this.cactusTimer || 0) + dt;
      if (this.cactusTimer > 0.6) { this.cactusTimer = 0; this.hurt(1, 'Kaktus'); }
    } else { this.cactusTimer = 0; }

    /* Nahrung sinkt langsam, schneller beim Sprinten */
    this.foodTimer += dt * (this.sprinting ? 2.2 : 1);
    if (this.foodTimer > 22) {
      this.foodTimer = 0;
      if (this.food > 0) { this.food -= 1; }
    }

    /* Regeneration bei voller Nahrung, Schaden bei leerer */
    if (this.food >= 18 && this.health < this.maxHealth) {
      this.regenTimer += dt;
      if (this.regenTimer > 3.5) { this.regenTimer = 0; this.health += 1; this.foodTimer += 6; }
    } else if (this.food <= 0) {
      this.regenTimer += dt;
      if (this.regenTimer > 4) { this.regenTimer = 0; this.hurt(1, 'Hunger'); }
    } else {
      this.regenTimer = 0;
    }
  };

  Player.prototype.touching = function (id) {
    var w = this.world;
    var x0 = Math.floor(this.x - HW), x1 = Math.floor(this.x + HW);
    var y0 = Math.floor(this.y), y1 = Math.floor(this.y + HEIGHT - 0.01);
    var z0 = Math.floor(this.z - HW), z1 = Math.floor(this.z + HW);
    var bx, by, bz;
    for (by = y0; by <= y1; by++) {
      for (bz = z0; bz <= z1; bz++) {
        for (bx = x0; bx <= x1; bx++) {
          if (w.get(bx, by, bz) === id) { return true; }
        }
      }
    }
    return false;
  };

  Player.prototype.hurt = function (amount, cause) {
    if (this.creative || this.dead) { return; }
    this.health -= amount;
    this.damageFlash = 1;
    this.lastCause = cause;
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
    }
  };

  Player.prototype.eat = function (amount) {
    if (this.food >= this.maxFood) { return false; }
    this.food += amount;
    if (this.food > this.maxFood) { this.food = this.maxFood; }
    return true;
  };

  Player.prototype.respawn = function () {
    var s = this.world.findSpawn();
    this.x = s.x; this.y = s.y; this.z = s.z;
    this.vx = this.vy = this.vz = 0;
    this.health = this.maxHealth;
    this.food = this.maxFood;
    this.air = this.maxAir;
    this.dead = false;
    this.fallStart = this.y;
    this.damageFlash = 0;
  };

  Player.prototype.getCamera = function () {
    var eye = this.sneaking ? EYE_SNEAK : EYE;
    var hs = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
    var amp = this.onGround ? Math.min(hs / SPRINT, 1) * 0.055 : 0;
    return {
      x: this.x,
      y: this.y + eye + Math.sin(this.bob * 2) * amp,
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
      roll: Math.cos(this.bob) * amp * 0.4
    };
  };

  Player.prototype.look = function (dyaw, dpitch) {
    this.yaw -= dyaw;
    this.pitch -= dpitch;
    var lim = Math.PI / 2 - 0.001;
    if (this.pitch > lim) { this.pitch = lim; }
    if (this.pitch < -lim) { this.pitch = -lim; }
    while (this.yaw > Math.PI) { this.yaw -= Math.PI * 2; }
    while (this.yaw < -Math.PI) { this.yaw += Math.PI * 2; }
  };

  /* Verhindert, dass ein Block in den Spieler hinein gesetzt wird. */
  Player.prototype.intersectsBlock = function (bx, by, bz) {
    return (this.x + HW > bx) && (this.x - HW < bx + 1) &&
           (this.y + HEIGHT > by) && (this.y < by + 1) &&
           (this.z + HW > bz) && (this.z - HW < bz + 1);
  };

  Player.HW = HW;
  Player.HEIGHT = HEIGHT;
  Player.EYE = EYE;

  global.Player = Player;
}(this));
