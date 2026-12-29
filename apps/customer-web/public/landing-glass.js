/**
 * The glass printer in the hero, in plain WebGL.
 *
 * It prints, slowly and for as long as it is on screen: a blank sheet leaves the
 * stack, bends through the clear body, takes its ink under the moving head, and
 * comes to rest in the tray on top of the last one.
 *
 * No 3D library: a minimal Three.js build is several times the weight of the
 * whole page, for visitors mostly on mid-range Android. A dozen rounded boxes,
 * one bending strip and one shader do not need one.
 *
 * Why it reads as glass: everything solid is drawn first and copied to a
 * texture. The glass then looks *through* itself at that texture, bent where its
 * surface curves and a little frosted, and adds what glass adds: a bright rim at
 * glancing angles and the reflections of two soft lights.
 *
 * Purely decorative. Without WebGL the canvas stays empty and the hero is
 * complete. It draws nothing while off screen or in a hidden tab, and one still
 * frame for anyone who has asked for less motion.
 */
(function () {
  'use strict';

  var canvas = document.getElementById('heroPrinter');
  if (!canvas) return;
  var gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl || !gl.getExtension('OES_standard_derivatives')) return;

  var hex = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  var accent = [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16) / 255; });
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- Shaders ---------------------------------------------------------------

  var VERTEX = [
    'attribute vec3 position, normal; attribute vec3 page;', // page: u, v, distance along the paper path
    'uniform mat4 model, viewProjection;',
    'varying vec3 n, world, sheet; varying vec4 clip;',
    'void main() {',
    '  vec4 w = model * vec4(position, 1.0);',
    '  world = w.xyz; n = mat3(model) * normal; sheet = page;',
    '  clip = viewProjection * w; gl_Position = clip;',
    '}',
  ].join('\n');

  var COMMON = [
    'precision highp float;',
    'uniform vec3 eye; varying vec3 n, world, sheet; varying vec4 clip;',
    // Two soft boxes and a faint horizon: a photographer's set, in greys.
    'float room(vec3 d) {',
    '  float key = smoothstep(0.34, 0.0, abs(d.x + 0.45 + d.y * 0.35)) * smoothstep(-0.2, 0.7, d.y + 0.35);',
    '  float fill = smoothstep(0.18, 0.0, abs(d.x - 0.66)) * 0.55;',
    '  return key * 1.1 + fill + 0.12 * smoothstep(-0.4, 1.0, d.y);',
    '}',
  ].join('\n');

  var SOLID = COMMON + [
    '',
    'uniform vec3 colour; uniform float paper, slot, head; uniform sampler2D art;',
    'void main() {',
    '  vec3 m = normalize(n); if (dot(m, eye - world) < 0.0) m = -m;',
    '  float lit = 0.34 + 0.52 * max(dot(m, normalize(vec3(-0.35, 0.80, 0.50))), 0.0) + 0.14 * max(m.z, 0.0);',
    '  vec3 c = colour;',
    '  if (paper > 0.5) {',
    // Blank until it has passed under the head. This is the printing.
    '    float ink = texture2D(art, vec2((slot + sheet.x) / 4.0, sheet.y * 0.667)).a * step(head, sheet.z);',
    '    c = mix(colour, vec3(0.07), ink);',
    '  }',
    '  gl_FragColor = vec4(c * lit, 1.0);',
    '}',
  ].join('\n');

  var GLASS = '#extension GL_OES_standard_derivatives : enable\n' + COMMON + [
    '',
    'uniform sampler2D behind; uniform vec2 texel; uniform float inner, tint;',
    'void main() {',
    '  vec3 m = normalize(n); vec3 v = normalize(eye - world);',
    '  if (dot(m, v) < 0.0) m = -m;',
    '  float facing = clamp(dot(m, v), 0.0, 1.0);',
    // Leaning on position as well as angle is what lets a flat pane carry a streak.
    '  float light = room(normalize(reflect(-v, m) + vec3(world.x * 0.30 + world.y * 0.10, world.y * 0.16, 0.0)));',
    '  float edge = pow(1.0 - facing, 3.0);',
    '  if (inner > 0.5) {', // the far walls, seen from inside
    '    float a = 0.05 + edge * 0.22 + light * 0.05; gl_FragColor = vec4(vec3(a), a); return;',
    '  }',
    '  vec2 uv = clip.xy / clip.w * 0.5 + 0.5;',
    '  vec2 bend = -m.xy * (0.006 + 0.05 * edge);',
    '  vec4 seen = vec4(0.0);',
    '  for (int i = 0; i < 9; i++) {',
    '    float k = float(i); float r = sqrt((k + 0.5) / 9.0) * 2.6; float t = k * 2.39996;',
    '    seen += texture2D(behind, uv + bend + vec2(cos(t), sin(t)) * r * texel);',
    '  }',
    '  seen /= 9.0;',
    '  float curve = clamp(length(fwidth(m)) * 9.0, 0.0, 1.0);', // the rounded edges catch the light
    '  float glow = tint + light * (0.20 + edge * 0.9) + edge * 0.45 + curve * (0.10 + 0.55 * light);',
    '  float alpha = clamp(seen.a * 0.84 + glow * 0.9 + 0.08, 0.0, 1.0);',
    '  gl_FragColor = vec4(min(seen.rgb * 0.84 + vec3(glow), vec3(alpha)), alpha);',
    '}',
  ].join('\n');

  function build(fragment) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]].forEach(function (part) {
      var s = gl.createShader(part[0]);
      gl.shaderSource(s, part[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    ['position', 'normal', 'page'].forEach(function (name, i) { gl.bindAttribLocation(p, i, name); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var at = {};
    for (var i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      var name = gl.getActiveUniform(p, i).name;
      at[name] = gl.getUniformLocation(p, name);
    }
    return { program: p, at: at };
  }

  var solid, glass;
  try { solid = build(SOLID); glass = build(GLASS); } catch (err) {
    console.warn('[hero] The glass printer is off:', err.message);
    return;
  }

  // --- Shapes ----------------------------------------------------------------

  /** A box with every edge rounded: a grid over a cube, pulled in to a radius. */
  function roundedBox(w, h, d, r) {
    var half = [w / 2, h / 2, d / 2], vertices = [], indices = [];
    function steps(size) {
      var s = [], i;
      for (i = 0; i <= 5; i++) s.push(-size + r * i / 5);
      for (i = 0; i <= 5; i++) s.push(size - r + r * i / 5);
      return s;
    }
    for (var axis = 0; axis < 3; axis++) for (var side = -1; side <= 1; side += 2) {
      var u = (axis + 1) % 3, v = (axis + 2) % 3, us = steps(half[u]), vs = steps(half[v]);
      var first = vertices.length / 9;
      us.forEach(function (a) {
        vs.forEach(function (b) {
          var p = [], core = [], away = [], length = 0, i;
          p[axis] = side * half[axis]; p[u] = a; p[v] = b;
          for (i = 0; i < 3; i++) {
            core[i] = Math.min(Math.max(p[i], r - half[i]), half[i] - r);
            away[i] = p[i] - core[i]; length += away[i] * away[i];
          }
          length = Math.sqrt(length);
          for (i = 0; i < 3; i++) vertices.push(core[i] + away[i] / length * r);
          for (i = 0; i < 3; i++) vertices.push(away[i] / length);
          vertices.push(0, 0, 0);
        });
      });
      for (var x = 0; x < us.length - 1; x++) for (var y = 0; y < vs.length - 1; y++) {
        var q = first + x * vs.length + y, n = q + vs.length;
        if (side > 0) indices.push(q, n, n + 1, q, n + 1, q + 1);
        else indices.push(q, n + 1, n, q, q + 1, n + 1);
      }
    }
    var mesh = { vertices: gl.createBuffer(), indices: gl.createBuffer(), count: indices.length };
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    return mesh;
  }

  // The way a sheet goes, side on: down from the stack, round, and out the front.
  var route = (function () {
    var points = [], i, t;
    function bezier(a, b, c, n) {
      for (i = 0; i < n; i++) {
        t = i / n;
        points.push([
          (1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * b[0] + t * t * c[0],
          (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * b[1] + t * t * c[1],
        ]);
      }
    }
    // [z, y], z towards the viewer
    bezier([-1.72, 2.12], [-1.27, 1.32], [-0.82, 0.52], 30);
    bezier([-0.82, 0.52], [-0.42, -0.20], [0.20, -0.20], 40);
    bezier([0.20, -0.20], [0.55, -0.20], [0.95, -0.24], 14);
    bezier([0.95, -0.24], [1.60, -0.32], [3.20, -0.66], 40);
    points.push([3.20, -0.66]);
    var lengths = [0];
    for (i = 1; i < points.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    return function (s) {
      var k = 1;
      while (k < lengths.length - 1 && lengths[k] < s) k++;
      var a = points[k - 1], b = points[k], span = lengths[k] - lengths[k - 1];
      var f = (s - lengths[k - 1]) / span;
      return { z: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, dz: (b[0] - a[0]) / span, dy: (b[1] - a[1]) / span };
    };
  })();

  var SHEET_WIDTH = 1.62, SHEET_LENGTH = 2.12, SEGMENTS = 44;
  var STACKED = 0.02, RESTING = 3.66, HEAD = 2.72;
  var strip = { vertices: gl.createBuffer(), data: new Float32Array((SEGMENTS + 1) * 2 * 9) };

  /** Lays a sheet along the route with its trailing edge at `s`. */
  function placeSheet(s, lift) {
    var d = strip.data, o = 0;
    for (var i = 0; i <= SEGMENTS; i++) {
      var along = i / SEGMENTS * SHEET_LENGTH, p = route(s + along);
      for (var side = 0; side < 2; side++) {
        d[o++] = (side - 0.5) * SHEET_WIDTH; d[o++] = p.y + p.dz * lift; d[o++] = p.z - p.dy * lift;
        d[o++] = 0; d[o++] = p.dz; d[o++] = -p.dy;
        d[o++] = side; d[o++] = i / SEGMENTS; d[o++] = s + along;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, strip.vertices);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
  }

  function pointers() {
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
  }
  [0, 1, 2].forEach(function (i) { gl.enableVertexAttribArray(i); });

  var meshes = {
    body: roundedBox(2.7, 1.16, 1.84, 0.20),
    input: roundedBox(2.0, 1.62, 0.09, 0.044),
    output: roundedBox(2.0, 0.09, 1.96, 0.044),
    roller: roundedBox(2.1, 0.17, 0.17, 0.084),
    rail: roundedBox(2.36, 0.05, 0.05, 0.024),
    head: roundedBox(0.46, 0.27, 0.34, 0.05),
    lip: roundedBox(1.86, 0.07, 0.05, 0.024),
    lamp: roundedBox(0.24, 0.075, 0.04, 0.019),
  };

  // --- What comes out: the sort of thing a shop prints all day ----------------

  function drawArt() {
    var sheet = document.createElement('canvas');
    sheet.width = 2048; sheet.height = 1024;
    var c = sheet.getContext('2d'), W = 512, H = 683;
    c.fillStyle = c.strokeStyle = '#000';
    function page(slot, draw) { c.save(); c.translate(slot * W, 0); draw(); c.restore(); }
    function lines(x, y, width, count, last) {
      for (var i = 0; i < count; i++) c.fillRect(x, y + i * 27, i === count - 1 ? width * last : width, 9);
    }
    function photo(x, y, w, h) { // a passport-style blank: frame and horizon, no face
      c.lineWidth = 7; c.strokeRect(x, y, w, h);
      c.beginPath(); c.moveTo(x, y + h * 0.8); c.lineTo(x + w * 0.35, y + h * 0.45); c.lineTo(x + w * 0.6, y + h * 0.7);
      c.lineTo(x + w * 0.78, y + h * 0.55); c.lineTo(x + w, y + h * 0.78); c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.fill();
      c.beginPath(); c.arc(x + w * 0.74, y + h * 0.26, h * 0.09, 0, 7); c.fill();
    }
    page(0, function () { // an assignment
      c.font = '700 62px "Space Grotesk", sans-serif'; c.fillText('Project report', 48, 104);
      lines(48, 146, 416, 4, 0.7); photo(48, 282, 200, 150); lines(276, 286, 188, 6, 0.6); lines(48, 468, 416, 6, 0.45);
    });
    page(1, function () { // a results sheet
      c.font = '700 62px "Space Grotesk", sans-serif'; c.fillText('Hall ticket', 48, 104);
      photo(330, 146, 134, 160); lines(48, 150, 250, 6, 0.6);
      c.lineWidth = 6; c.strokeRect(48, 346, 416, 280);
      for (var i = 1; i < 5; i++) c.fillRect(48, 346 + i * 56, 416, 5);
      c.fillRect(200, 346, 5, 280); c.fillRect(350, 346, 5, 280);
    });
    page(2, function () { // a notice
      c.font = '700 118px "Space Grotesk", sans-serif'; c.fillText('To let', 48, 180);
      c.fillRect(48, 216, 416, 14); lines(48, 268, 416, 5, 0.5); photo(48, 424, 416, 200);
    });
    page(3, function () { // a bill
      c.font = '700 62px "Space Grotesk", sans-serif'; c.fillText('Invoice', 48, 104); lines(48, 146, 190, 3, 0.7);
      for (var i = 0; i < 7; i++) { c.fillRect(48, 268 + i * 44, 230 - (i % 3) * 44, 9); c.fillRect(384, 268 + i * 44, 80, 9); }
      c.fillRect(48, 574, 416, 7); c.fillRect(330, 604, 134, 22);
    });
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, artTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  function texture(unit, filter) {
    var t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }
  var behindTexture = texture(0, gl.LINEAR);
  var artTexture = texture(1, gl.LINEAR_MIPMAP_LINEAR);
  gl.useProgram(solid.program); gl.uniform1i(solid.at.art, 1);
  gl.useProgram(glass.program); gl.uniform1i(glass.at.behind, 0);

  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  // --- Just enough matrix arithmetic (column-major) ----------------------------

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

  // --- One frame ---------------------------------------------------------------

  var EYE = 11, width = 0, height = 0, ratio = 1;
  var pointer = { x: 0, y: 0 }, lean = { x: 0, y: 0 };
  var stage, active;

  function resize() {
    ratio = Math.min(window.devicePixelRatio || 1, 1.75);
    var w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h || (w === width && h === height)) return;
    width = canvas.width = w; height = canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, behindTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  function use(kind, viewProjection) {
    active = kind;
    gl.useProgram(kind.program);
    gl.uniformMatrix4fv(kind.at.viewProjection, false, viewProjection);
    gl.uniform3f(kind.at.eye, 0, 0, EYE);
  }

  function put(mesh, place) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vertices); pointers();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
    gl.uniformMatrix4fv(active.at.model, false, multiply(stage, place));
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  function paint(grey) { gl.uniform3f(solid.at.colour, grey, grey, grey); }

  function sheet(s, lift, slot) {
    placeSheet(s, lift); pointers();
    gl.uniform1f(solid.at.paper, slot < 0 ? 0 : 1);
    gl.uniform1f(solid.at.slot, Math.max(slot, 0));
    gl.uniformMatrix4fv(solid.at.model, false, stage);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2);
  }

  /** Looks through whatever is on the canvas so far. */
  function glaze(mesh, place, tint) {
    gl.uniform1f(glass.at.tint, tint);
    gl.uniform1f(glass.at.inner, 1); gl.cullFace(gl.FRONT); put(mesh, place);
    gl.activeTexture(gl.TEXTURE0);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    gl.uniform1f(glass.at.inner, 0); gl.cullFace(gl.BACK); put(mesh, place);
  }

  var CYCLE = 8.5, FEED = 5.6;

  function draw(seconds) {
    resize();
    if (!width) return;

    lean.x += (pointer.x - lean.x) * 0.05;
    lean.y += (pointer.y - lean.y) * 0.05;
    stage = multiply(multiply(turnX(0.50 + lean.y * 0.05), turnY(-0.56 + lean.x * 0.12)), move(0, -0.32, -0.66));

    // Whatever the canvas's shape, the whole printer (about 5 by 5.4) stays in frame.
    var aspect = width / height, f = Math.min(aspect * EYE / 2.6, EYE / 2.7), near = 4, far = 20;
    var viewProjection = multiply(
      [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0],
      move(0, 0, -EYE)
    );

    var job = Math.floor(seconds / CYCLE), t = Math.min((seconds % CYCLE) / FEED, 1);
    var travel = t * t * (3 - 2 * t), printing = t > 0.04 && t < 0.97;
    var at = STACKED + (RESTING - STACKED) * travel;

    gl.depthMask(true); // before the clear: a masked depth buffer is not cleared
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Solid things first: they are what the glass has to look through.
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    use(solid, viewProjection);
    gl.uniform1f(solid.at.head, HEAD);
    paint(0.70); sheet(STACKED - 0.02, -0.050, -1); sheet(STACKED, -0.025, -1); // the stack never runs out
    paint(0.90);
    if (job > 0) sheet(RESTING, -0.02, (job - 1) % 4);
    sheet(at, 0, job % 4);
    gl.uniform1f(solid.at.paper, 0);
    paint(0.34); put(meshes.roller, move(0, 0.30, -0.34)); put(meshes.roller, move(0, -0.33, 0.46));
    paint(0.60); put(meshes.rail, move(0, 0.17, 0.28));
    var sweep = printing ? Math.sin(seconds * 3.1) * 0.72 : 0.92;
    paint(0.74); put(meshes.head, move(sweep, 0.09, 0.28));
    paint(0.16); put(meshes.lip, move(0, -0.13, 0.925));
    // The one spot of the page's accent, lit while there is work to do.
    var glow = printing ? 1.35 + 0.35 * Math.sin(seconds * 4) : 0.55;
    gl.uniform3f(solid.at.colour, accent[0] * glow, accent[1] * glow, accent[2] * glow);
    put(meshes.lamp, move(-0.98, 0.26, 0.93));

    gl.enable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.depthMask(false);
    use(glass, viewProjection);
    gl.uniform2f(glass.at.texel, ratio / width, ratio / height);
    glaze(meshes.input, multiply(move(0, 1.18, -1.30), turnX(-0.51)), 0.05);
    glaze(meshes.body, move(0, 0, 0), 0.055);
    glaze(meshes.output, multiply(move(0, -0.53, 1.84), turnX(0.20)), 0.05);
  }

  // --- Running only when someone can see it --------------------------------------

  var visible = true, frame = 0, elapsed = 0, last = 0;
  var STILL_AT = CYCLE + FEED * 0.80; // one sheet in the tray, the next on its way out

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
  if (still) draw(STILL_AT); else schedule();
  // Redrawn once the page's own font is in, or the pages keep the fallback.
  if (document.fonts && document.fonts.load) {
    document.fonts.load('700 62px "Space Grotesk"', 'Invoice').then(function () {
      if (!gl.isContextLost()) { drawArt(); if (still) draw(STILL_AT); }
    }, function () {});
  }

  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) wake();
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', function () { if (still) draw(STILL_AT); });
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
