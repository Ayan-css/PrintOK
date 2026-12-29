/**
 * The fanned glass cards in the hero, in plain WebGL.
 *
 * No 3D library: a minimal Three.js build is several times the weight of the
 * whole page, for visitors mostly on mid-range Android. Four rounded slabs and
 * one shader do not need one.
 *
 * Why it reads as glass: the cards are drawn back to front, and after each one
 * the picture so far is copied into a texture. The next card looks *through*
 * itself at that texture, bent at its bevelled edges and slightly frosted. Then
 * it adds what glass adds: a brighter rim at glancing angles and the
 * reflections of two soft lights.
 *
 * Purely decorative. Without WebGL the canvas stays empty and the hero is
 * complete. It draws nothing while it is off screen or the tab is hidden, and
 * one still frame for anyone who has asked for less motion.
 */
(function () {
  'use strict';

  var canvas = document.getElementById('heroCards');
  if (!canvas) return;
  var gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) return;

  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var CARDS = 4;
  var W = 1.0, H = 1.42; // half extents of a card

  var VERTEX = [
    'attribute vec2 corner;',
    'uniform mat4 model, viewProjection;',
    'varying vec2 at; varying vec3 world; varying vec4 clip;',
    'void main() {',
    '  at = corner * vec2(' + W.toFixed(2) + ',' + H.toFixed(2) + ');',
    '  vec4 w = model * vec4(at, 0.0, 1.0);',
    '  world = w.xyz; clip = viewProjection * w; gl_Position = clip;',
    '}',
  ].join('\n');

  var FRAGMENT = [
    'precision highp float;',
    'uniform sampler2D behind, art;',
    'uniform mat4 model; uniform vec3 eye; uniform vec2 texel; uniform float slot, back;',
    'varying vec2 at; varying vec3 world; varying vec4 clip;',
    'const vec2 HALF = vec2(' + W.toFixed(2) + ',' + H.toFixed(2) + ');',
    'float card(vec2 p) { vec2 q = abs(p) - HALF + 0.17; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.16; }',
    // Two soft boxes and a faint horizon: a photographer's set, in greys.
    'float room(vec3 d) {',
    '  float key = smoothstep(0.30, 0.0, abs(d.x + 0.42 + d.y * 0.35)) * smoothstep(-0.2, 0.7, d.y + 0.35);',
    '  float fill = smoothstep(0.16, 0.0, abs(d.x - 0.62)) * 0.6;',
    '  return key * 1.15 + fill + 0.10 * smoothstep(-0.6, 1.0, d.y);',
    '}',
    'void main() {',
    '  float d = card(at);',
    '  float cover = smoothstep(0.006, -0.006, d);',
    '  if (cover <= 0.0) discard;',
    // The bevel: the surface turns away over the last few millimetres.
    '  vec2 e = vec2(0.004, 0.0);',
    '  vec2 out2 = normalize(vec2(card(at + e.xy) - card(at - e.xy), card(at + e.yx) - card(at - e.yx)) + 1e-5);',
    '  float bevel = smoothstep(-0.085, 0.0, d);',
    '  vec3 n = normalize(mat3(model) * normalize(vec3(out2 * bevel * bevel * 1.5, 1.0)));',
    '  vec3 v = normalize(eye - world);',
    '  if (dot(n, v) < 0.0) n = -n;',
    '  float facing = clamp(dot(n, v), 0.0, 1.0);',
    '  float fresnel = 0.05 + 0.95 * pow(1.0 - facing, 4.0);',
    '  float light = room(reflect(-v, n));',
    '  if (back > 0.5) {', // the far face of the slab, seen as an edge
    '    float rim = smoothstep(-0.03, -0.004, d);',
    '    float a = rim * 0.30 * cover; gl_FragColor = vec4(vec3(a), a); return;',
    '  }',
    '  vec2 uv = clip.xy / clip.w * 0.5 + 0.5;',
    '  vec2 bend = -n.xy * (0.018 + 0.075 * bevel);',
    '  vec4 seen = vec4(0.0);',
    '  for (int i = 0; i < 12; i++) {',
    '    float k = float(i); float r = sqrt((k + 0.5) / 12.0) * 6.5; float t = k * 2.39996;',
    '    seen += texture2D(behind, uv + bend + vec2(cos(t), sin(t)) * r * texel);',
    '  }',
    '  seen /= 12.0;',
    '  vec2 a2 = vec2((at.x / HALF.x * 0.5 + 0.5 + slot) / ' + CARDS.toFixed(1) + ', 0.5 - at.y / HALF.y * 0.5);',
    '  float ink = texture2D(art, a2).a;',
    '  float body = 0.075 + 0.05 * smoothstep(-1.4, 1.4, at.y);',
    '  float shine = light * (0.16 + fresnel) + bevel * 0.16 + smoothstep(-0.016, -0.003, d) * 0.42;',
    '  float glow = body + shine;',
    '  vec3 colour = seen.rgb * 0.80 + vec3(glow);',
    '  float alpha = max(seen.a * 0.80, 0.0) + glow * 0.9 + 0.10;',
    '  colour = mix(colour, vec3(1.0), ink * 0.92); alpha = max(alpha, ink * 0.92);',
    '  alpha = clamp(alpha, 0.0, 1.0);',
    '  gl_FragColor = vec4(min(colour, vec3(alpha)), alpha) * cover;',
    '}',
  ].join('\n');

  function compile(type, source) {
    var s = gl.createShader(type);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  var program = gl.createProgram();
  try {
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (err) {
    console.warn('[hero] Glass cards are off:', err.message);
    return;
  }
  gl.useProgram(program);

  var at = {};
  ['model', 'viewProjection', 'behind', 'art', 'eye', 'texel', 'slot', 'back'].forEach(function (name) {
    at[name] = gl.getUniformLocation(program, name);
  });
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'corner');
  var corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  function texture(unit) {
    var t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(function (p) {
      gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]);
    });
    return t;
  }

  // --- What is etched on each card: one print job, in order -----------------

  var QR = 'jvfy7.a6jb5.el1zx.el5y5.ekacd.a5rnl.jvfy7.ge8.ixx25.9dl0i.aatg0.dgbjg.ejqwn.9q2gh.8lyza.b93ox.345j3.1es5.jup1z.a5tlc.ejny2.ejye7.ekbti.a6yms.jvi2n';

  function drawArt() {
    var w = 360, h = Math.round(w * H / W);
    var sheet = document.createElement('canvas');
    sheet.width = w * CARDS; sheet.height = h;
    var c = sheet.getContext('2d');
    c.fillStyle = c.strokeStyle = '#fff'; c.lineWidth = 7; c.lineCap = c.lineJoin = 'round';
    // Held like playing cards: each one keeps its mark in the top left corner,
    // which is the part still showing once the next card is laid over it.
    function on(slot, draw) { c.save(); c.translate(slot * w + 34, 38); draw(); c.restore(); }
    function label(big, small) {
      c.textBaseline = 'top';
      c.font = '600 64px "Space Grotesk", sans-serif'; c.fillText(big, 0, 0);
      c.font = '500 25px Inter, sans-serif'; c.fillText(small, 2, 74);
    }
    on(0, function () { // the QR on the counter: a real one, for printok.store
      QR.split('.').forEach(function (row, y) {
        var bits = parseInt(row, 36).toString(2);
        while (bits.length < 25) bits = '0' + bits;
        for (var x = 0; x < 25; x++) if (bits[x] === '1') c.fillRect(x * 5, y * 5, 5.3, 5.3);
      });
    });
    on(1, function () { // the document
      c.lineWidth = 5; c.translate(3, 3);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(62, 0); c.lineTo(90, 28); c.lineTo(90, 122); c.lineTo(0, 122); c.closePath(); c.stroke();
      c.beginPath(); c.moveTo(62, 0); c.lineTo(62, 28); c.lineTo(90, 28); c.stroke();
      [[52, 50], [72, 50], [92, 30]].forEach(function (l) {
        c.beginPath(); c.moveTo(20, l[0]); c.lineTo(20 + l[1], l[0]); c.stroke();
      });
    });
    on(2, function () { label('\u20B924', 'Paid'); });
    on(3, function () { label('#014', 'Printed'); });
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, artTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  }

  var behindTexture = texture(0);
  var artTexture = texture(1);
  gl.uniform1i(at.behind, 0); gl.uniform1i(at.art, 1);

  // --- Just enough matrix arithmetic (column-major) --------------------------

  function multiply(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function move(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; }
  function turnX(a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; }
  function turnY(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; }
  function turnZ(a) { var c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  function chain() { return Array.prototype.reduce.call(arguments, multiply); }

  var EYE = 7.6;
  var width = 0, height = 0;

  function resize() {
    var ratio = Math.min(window.devicePixelRatio || 1, 1.75);
    var w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h || (w === width && h === height)) return;
    width = canvas.width = w; height = canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, behindTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.uniform2f(at.texel, ratio / w, ratio / h);
  }

  var pointer = { x: 0, y: 0 }, lean = { x: 0, y: 0 };

  function draw(seconds) {
    resize();
    if (!width) return;

    // Whatever the canvas's shape, the whole fan (about 6 by 4.6) stays in frame.
    var aspect = width / height;
    var f = Math.min(aspect * EYE / 2.95, EYE / 2.3);
    var near = 1, far = 20;
    var projection = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    gl.uniformMatrix4fv(at.viewProjection, false, multiply(projection, move(0, 0, -EYE)));
    gl.uniform3f(at.eye, 0, 0, EYE);

    lean.x += (pointer.x - lean.x) * 0.05;
    lean.y += (pointer.y - lean.y) * 0.05;

    // Dealt from one stack into a fan as the headline finishes.
    var t = Math.min(Math.max((seconds - 0.35) / 1.25, 0), 1);
    var open = 1 - Math.pow(1 - t, 4);
    var stage = chain(turnX(-0.10 - lean.y * 0.10), turnY(-0.34 + lean.x * 0.16));

    gl.clear(gl.COLOR_BUFFER_BIT);
    for (var i = 0; i < CARDS; i++) {
      var k = i - (CARDS - 1) / 2;
      var sway = still ? 0 : Math.sin(seconds * 0.55 + i * 0.9) * 0.012;
      var model = chain(stage, move(-0.12, -2.55, (k * 0.46) * (0.3 + 0.7 * open)), turnZ(-k * 0.33 * open + sway), move(0, 2.62, 0), turnY(0.10 * k * open));

      gl.activeTexture(gl.TEXTURE0);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
      gl.uniform1f(at.slot, i);
      gl.uniform1f(at.back, 1);
      gl.uniformMatrix4fv(at.model, false, multiply(model, move(0, 0, -0.07)));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.uniform1f(at.back, 0);
      gl.uniformMatrix4fv(at.model, false, model);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // --- Running only when someone can see it ----------------------------------

  var visible = true, frame = 0, elapsed = 0, last = 0;

  function loop(now) {
    frame = 0;
    elapsed += Math.min((now - (last || now)) / 1000, 0.05);
    last = now;
    draw(elapsed);
    schedule();
  }
  function schedule() {
    if (still || frame || !visible || document.hidden) return;
    frame = requestAnimationFrame(loop);
  }
  function wake() { last = 0; schedule(); }

  drawArt();
  if (still) draw(60); else schedule();
  // Redrawn once the page's own fonts are in, or the etching keeps the fallback.
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('600 78px "Space Grotesk"', '#014'), document.fonts.load('500 27px Inter', 'Paid')])
      .then(function () { if (!gl.isContextLost()) { drawArt(); if (still) draw(60); } }, function () {});
  }

  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) wake();
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', function () { if (still) draw(60); });
  if (!still && window.matchMedia('(hover: hover)').matches) {
    window.addEventListener('pointermove', function (e) {
      pointer.x = e.clientX / window.innerWidth * 2 - 1;
      pointer.y = e.clientY / window.innerHeight * 2 - 1;
    }, { passive: true });
  }
  canvas.addEventListener('webglcontextlost', function () {
    visible = false;
    canvas.style.visibility = 'hidden';
  });
})();
