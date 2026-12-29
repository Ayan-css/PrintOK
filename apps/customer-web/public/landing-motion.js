/**
 * Landing page motion: night to day with the scroll, and the main button.
 *
 * No library, and nothing here is needed to read or use the page. The headline
 * animation is CSS (landing.css), the glass printer is landing-glass.js.
 */
(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;

  /**
   * One number, --day, drives the whole scene.
   *
   * Night holds until the headline has mostly gone and day is complete before
   * the first white section arrives, so text is never read on a half-lit sky.
   */
  function wireDaylight() {
    var hero = document.querySelector('.hero');
    var daySide = document.querySelector('.day-side');
    if (!hero || !daySide) return;

    var queued = false, shown = -1;
    function update() {
      queued = false;
      var from = hero.offsetHeight * 0.55;
      var to = daySide.offsetTop - window.innerHeight * 1.05;
      var p = Math.min(Math.max((window.scrollY - from) / (to - from), 0), 1);
      if (reduced) p = p > 0.5 ? 1 : 0; // a change of scene, without the travel
      p = Math.round(p * 1000) / 1000;
      if (p === shown) return;
      shown = p;
      root.style.setProperty('--day', (p * p * (3 - 2 * p)).toFixed(4));
      // The shop opens once there is light to open it by.
      root.style.setProperty('--open', Math.min(Math.max((p - 0.45) / 0.45, 0), 1).toFixed(3));
    }
    function queue() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    update();
  }

  /** Light follows the pointer; a press leaves a ring where it landed. */
  function wireButton(button) {
    var clip = document.createElement('span');
    clip.className = 'cta-clip';
    button.appendChild(clip);

    function place(e) {
      var box = button.getBoundingClientRect();
      button.style.setProperty('--x', (e.clientX - box.left) + 'px');
      button.style.setProperty('--y', (e.clientY - box.top) + 'px');
    }
    button.addEventListener('pointermove', place);
    button.addEventListener('pointerdown', function (e) {
      place(e);
      button.classList.add('is-pressed');
      if (reduced) return;
      var ring = document.createElement('span');
      ring.className = 'cta-ring';
      ring.addEventListener('animationend', function () { ring.remove(); });
      clip.appendChild(ring);
      // Felt as well as seen, where the phone supports it.
      if (e.pointerType === 'touch' && navigator.vibrate) navigator.vibrate(8);
    });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(function (type) {
      button.addEventListener(type, function () { button.classList.remove('is-pressed'); });
    });
  }

  wireDaylight();
  document.querySelectorAll('.cta').forEach(wireButton);
})();
