/* ONICHAN.SITE — restrained sakura drift.
   Ivory, blush and champagne petals on a fixed canvas. Low opacity, slow fall,
   pauses when the tab is hidden. No glitch, no flicker, no pointer capture. */
(function () {
  "use strict";

  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;

  var canvas = document.createElement("canvas");
  canvas.id = "oni-petals";
  canvas.setAttribute("aria-hidden", "true");
  // mount on <html>, not <body>: React hydration can replace body children
  // but never touches a node attached to the document element.
  function mount() {
    if (!canvas.isConnected) document.documentElement.appendChild(canvas);
  }
  mount();
  var ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  var W = 0, H = 0, DPR = 1;
  var petals = [];
  var running = true;
  var last = 0;
  var visible = !document.hidden;

  var PALETTE = [
    ["#f6ead9", "#e3c391"],
    ["#f2dfe3", "#e6a9b9"],
    ["#fbf3e8", "#e9d3b4"],
    ["#efd9de", "#cfa9b4"]
  ];

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function makePetal(initial) {
    var pair = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    return {
      x: rand(-40, W + 40),
      y: initial ? rand(-H * 0.2, H) : rand(-80, -20),
      size: rand(7, 13),
      speed: rand(14, 30),
      drift: rand(-11, 11),
      sway: rand(0.3, 0.9),
      phase: rand(0, Math.PI * 2),
      spin: rand(-0.35, 0.35),
      angle: rand(0, Math.PI * 2),
      alpha: rand(0.14, 0.34),
      color: pair[0],
      edge: pair[1]
    };
  }

  function seed() {
    var count = Math.max(8, Math.min(16, Math.round((W * H) / 120000)));
    petals = [];
    for (var i = 0; i < count; i++) petals.push(makePetal(true));
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth || document.documentElement.clientWidth || 1280;
    H = window.innerHeight || document.documentElement.clientHeight || 720;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (!petals.length) seed();
  }

  function drawPetal(p) {
    var s = p.size;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.globalAlpha = p.alpha;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.55);
    ctx.bezierCurveTo(s * 0.55, -s * 0.5, s * 0.62, s * 0.25, 0, s * 0.62);
    ctx.bezierCurveTo(-s * 0.62, s * 0.25, -s * 0.55, -s * 0.5, 0, -s * 0.55);
    ctx.closePath();
    var g = ctx.createLinearGradient(0, -s * 0.55, 0, s * 0.62);
    g.addColorStop(0, p.color);
    g.addColorStop(1, p.edge);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  function step(now) {
    if (!running) return;
    if (!last) last = now;
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    if (visible) {
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < petals.length; i++) {
        var p = petals[i];
        p.phase += dt * p.sway;
        p.y += p.speed * dt;
        p.x += (p.drift + Math.sin(p.phase) * 14) * dt;
        p.angle += p.spin * dt;
        if (p.y > H + 40 || p.x < -70 || p.x > W + 70) {
          petals[i] = makePetal(false);
          continue;
        }
        drawPetal(p);
      }
    }
    window.requestAnimationFrame(step);
  }

  resize();
  window.addEventListener("resize", function () {
    resize();
    seed();
  });

  document.addEventListener("visibilitychange", function () {
    visible = !document.hidden;
    last = 0;
    if (visible) mount();
  });

  window.addEventListener("pagehide", function () {
    running = false;
  });

  window.requestAnimationFrame(step);
})();
