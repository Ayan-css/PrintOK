/**
 * What every PrintOk page shares: the shop street behind it, the change from
 * night to day as you scroll, headlines that arrive letter by letter, and the
 * feel of the main button. Styles are in scene.css.
 *
 * Loaded as the first thing in <body>, not deferred, so the street and the
 * split headline are there at first paint instead of popping in after it. No
 * library, and no page needs any of it to be read or used.
 *
 * <body data-scene="..."> says how the page uses it:
 *   scroll  the street fills the window and the scroll brings the day
 *   story   sign-up: the page moves the hour itself, one answer at a time
 *   band    working screens: the street stays in a strip behind the page
 *           title, and the scroll turns only the header bar from night to day
 */
(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  var use = document.body.getAttribute('data-scene');
  var band = use === 'band';

  // A page inside another page (rates, inside the dashboard) has no street of its own.
  if (window.self !== window.top) document.body.classList.add('is-framed');

  document.body.insertAdjacentHTML('afterbegin',
    '<div class="scene" aria-hidden="true"><svg class="scene-stars" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" fill="#fff"><circle cx="926" cy="476" r="0.8" opacity="0.55"/><circle cx="1202" cy="194" r="0.6" opacity="0.55"/><circle cx="974" cy="190" r="0.6" opacity="0.4"/><circle cx="621" cy="145" r="0.6" opacity="0.55"/><circle cx="1420" cy="42" r="1" opacity="0.4"/><circle cx="927" cy="161" r="1" opacity="0.25"/><circle cx="1082" cy="64" r="0.6" opacity="0.25"/><circle cx="389" cy="247" r="1" opacity="0.25"/><circle cx="950" cy="334" r="0.8" opacity="0.55"/><circle cx="400" cy="531" r="0.6" opacity="0.55"/><circle cx="602" cy="511" r="0.6" opacity="0.55"/><circle cx="174" cy="468" r="1" opacity="0.4"/><circle cx="833" cy="85" r="1" opacity="0.4"/><circle cx="645" cy="235" r="1" opacity="0.4"/><circle cx="60" cy="71" r="1" opacity="0.25"/><circle cx="820" cy="110" r="0.8" opacity="0.4"/><circle cx="136" cy="17" r="1" opacity="0.25"/><circle cx="437" cy="214" r="0.6" opacity="0.4"/><circle cx="768" cy="406" r="0.8" opacity="0.25"/><circle cx="1159" cy="203" r="1" opacity="0.4"/><circle cx="689" cy="89" r="0.8" opacity="0.4"/><circle cx="31" cy="419" r="0.6" opacity="0.25"/><circle cx="504" cy="103" r="0.6" opacity="0.25"/><circle cx="952" cy="498" r="0.6" opacity="0.55"/><circle cx="1145" cy="192" r="0.8" opacity="0.55"/><circle cx="390" cy="134" r="0.8" opacity="0.55"/><circle cx="785" cy="119" r="0.8" opacity="0.4"/><circle cx="435" cy="0" r="0.8" opacity="0.55"/><circle cx="622" cy="20" r="0.6" opacity="0.25"/><circle cx="807" cy="102" r="0.6" opacity="0.25"/><circle cx="436" cy="452" r="0.8" opacity="0.25"/><circle cx="1249" cy="336" r="0.8" opacity="0.4"/><circle cx="150" cy="76" r="0.6" opacity="0.25"/><circle cx="1193" cy="248" r="0.6" opacity="0.55"/><circle cx="755" cy="380" r="1" opacity="0.4"/><circle cx="260" cy="495" r="1" opacity="0.25"/><circle cx="790" cy="187" r="1" opacity="0.25"/><circle cx="636" cy="233" r="1" opacity="0.25"/><circle cx="388" cy="162" r="1" opacity="0.55"/><circle cx="1134" cy="201" r="1" opacity="0.4"/><circle cx="988" cy="80" r="0.8" opacity="0.25"/><circle cx="212" cy="111" r="0.6" opacity="0.55"/><circle cx="522" cy="244" r="1" opacity="0.55"/><circle cx="802" cy="263" r="0.8" opacity="0.55"/><circle cx="1005" cy="300" r="1" opacity="0.25"/><circle cx="140" cy="129" r="0.6" opacity="0.4"/></svg>' +
    '<div class="scene-day"></div><div class="scene-dawn"></div>' +
    '<div class="scene-sun"></div>' +
    '<svg class="scene-street" viewBox="0 0 1440 560" preserveAspectRatio="xMidYMax slice"><g class="st-far"><path d="M-20 105h94V560H-20z"/><path d="M2 71h34v24H2zM5 93h4v14h-4zM29 93h4v14h-4z"/><path d="M73 116h96V560H73z"/><path d="M95 82h34v24H95zM98 104h4v14h-4zM122 104h4v14h-4z"/><path d="M168 74h124V560H168z"/><path d="M190 40h34v24H190zM193 62h4v14h-4zM217 62h4v14h-4z"/><path d="M291 149h86V560H291z"/><path d="M376 102h99V560H376z"/><path d="M474 131h96V560H474z"/><path d="M496 97h34v24H496zM499 119h4v14h-4zM523 119h4v14h-4z"/><path d="M569 108h132V560H569z"/><path d="M591 74h34v24H591zM594 96h4v14h-4zM618 96h4v14h-4z"/><path d="M700 97h110V560H700z"/><path d="M722 63h34v24H722zM725 85h4v14h-4zM749 85h4v14h-4z"/><path d="M809 122h112V560H809z"/><path d="M831 88h34v24H831zM834 110h4v14h-4zM858 110h4v14h-4z"/><path d="M920 143h120V560H920z"/><path d="M942 109h34v24H942zM945 131h4v14h-4zM969 131h4v14h-4z"/><path d="M1039 150h91V560H1039z"/><path d="M1061 116h34v24H1061zM1064 138h4v14h-4zM1088 138h4v14h-4z"/><path d="M1129 102h145V560H1129z"/><path d="M1151 68h34v24H1151zM1154 90h4v14h-4zM1178 90h4v14h-4z"/><path d="M1273 86h134V560H1273z"/><path d="M1376 40h3v48h-3zM1364 46h27v3h-27zM1368 56h19v3h-19z"/><path d="M1406 81h134V560H1406z"/></g>' +
    '<path class="st-lit" d="M716 169h9v12h-9zM1055 170h9v12h-9zM1107 170h9v12h-9zM1145 122h9v12h-9zM1249 148h9v12h-9zM1289 158h9v12h-9zM1341 158h9v12h-9zM1367 158h9v12h-9zM1448 153h9v12h-9zM1474 179h9v12h-9zM1500 127h9v12h-9z"/><path class="st-mid" d="M-150 190h250V480H-150z"/><path class="st-near" d="M-136 212h222v42H-136z"/><path class="st-near" d="M-128 300h206v180H-128z"/><path class="st-line" d="M-128 326h206M-128 340h206M-128 354h206M-128 368h206M-128 382h206M-128 396h206M-128 410h206M-128 424h206M-128 438h206M-128 452h206M-128 466h206"/><path class="st-far" d="M-142 282h234l12 26q-16.125 12 -32.25 0q-16.125 12 -32.25 0q-16.125 12 -32.25 0q-16.125 12 -32.25 0q-16.125 12 -32.25 0q-16.125 12 -32.25 0q-16.125 12 -32.25 0q-16.125 12 -32.25 0z"/><path class="st-mid" d="M100 214h220V480H100z"/><path class="st-near" d="M114 236h192v42H114z"/><path class="st-near" d="M122 300h176v180H122z"/><path class="st-line" d="M122 326h176M122 340h176M122 354h176M122 368h176M122 382h176M122 396h176M122 410h176M122 424h176M122 438h176M122 452h176M122 466h176"/><path class="st-far" d="M108 282h204l12 26q-14.25 12 -28.5 0q-14.25 12 -28.5 0q-14.25 12 -28.5 0q-14.25 12 -28.5 0q-14.25 12 -28.5 0q-14.25 12 -28.5 0q-14.25 12 -28.5 0q-14.25 12 -28.5 0z"/><path class="st-mid" d="M320 176h235V480H320z"/><path class="st-near" d="M334 198h207v42H334z"/><path class="st-near" d="M342 300h191v180H342z"/><path class="st-line" d="M342 326h191M342 340h191M342 354h191M342 368h191M342 382h191M342 396h191M342 410h191M342 424h191M342 438h191M342 452h191M342 466h191"/><path class="st-far" d="M328 282h219l12 26q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0q-15.1875 12 -30.375 0z"/><path class="st-mid" d="M885 206h225V480H885z"/><path class="st-near" d="M899 228h197v42H899z"/><path class="st-near" d="M907 300h181v180H907z"/><path class="st-line" d="M907 326h181M907 340h181M907 354h181M907 368h181M907 382h181M907 396h181M907 410h181M907 424h181M907 438h181M907 452h181M907 466h181"/><path class="st-far" d="M893 282h209l12 26q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0q-14.5625 12 -29.125 0z"/><path class="st-mid" d="M1110 184h245V480H1110z"/><path class="st-near" d="M1124 206h217v42H1124z"/><path class="st-near" d="M1132 300h201v180H1132z"/><path class="st-line" d="M1132 326h201M1132 340h201M1132 354h201M1132 368h201M1132 382h201M1132 396h201M1132 410h201M1132 424h201M1132 438h201M1132 452h201M1132 466h201"/><path class="st-far" d="M1118 282h229l12 26q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0q-15.8125 12 -31.625 0z"/><path class="st-mid" d="M1355 210h240V480H1355z"/><path class="st-near" d="M1369 232h212v42H1369z"/><path class="st-near" d="M1377 300h196v180H1377z"/><path class="st-line" d="M1377 326h196M1377 340h196M1377 354h196M1377 368h196M1377 382h196M1377 396h196M1377 410h196M1377 424h196M1377 438h196M1377 452h196M1377 466h196"/><path class="st-far" d="M1363 282h224l12 26q-15.5 12 -31 0q-15.5 12 -31 0q-15.5 12 -31 0q-15.5 12 -31 0q-15.5 12 -31 0q-15.5 12 -31 0q-15.5 12 -31 0q-15.5 12 -31 0z"/>' +
    '<path class="st-mid" d="M555 168h330v312H555z"/><path class="st-near" d="M573 190h294v54H573z"/><clipPath id="door"><path d="M587 284h266v196H587z"/></clipPath><g clip-path="url(#door)"><path fill="#fff" d="M587 284h266v196H587z"/><path fill="#cfcfcf" d="M587 420h266v60H587z"/><path fill="#1c1c1c" d="M705 366h92a8 8 0 0 1 8 8v46h-108v-46a8 8 0 0 1 8-8z"/><path fill="#fff" stroke="#1c1c1c" stroke-width="4" d="M719 336h64v32h-64zM719 396h64v34h-64z"/><path fill="#1c1c1c" d="M621 362h46v58h-46z"/><path fill="#fff" d="M629 370h12v12h-12zM647 370h12v12h-12zM629 388h12v12h-12zM649 390h8v8h-8z"/><g class="st-shutter"><path class="st-near" d="M587 284h266v196H587z"/><path class="st-line" d="M587 312h266M587 326h266M587 340h266M587 354h266M587 368h266M587 382h266M587 396h266M587 410h266M587 424h266M587 438h266M587 452h266M587 466h266"/></g></g><path class="st-awning" d="M565 262h310l14 32q-21.1 14 -42.2 0q-21.1 14 -42.2 0q-21.1 14 -42.2 0q-21.1 14 -42.2 0q-21.1 14 -42.2 0q-21.1 14 -42.2 0q-21.1 14 -42.2 0q-21.1 14 -42.2 0z"/><rect class="st-road" x="-10" y="480" width="1460" height="90"/></svg></div>');

  // --- Headlines --------------------------------------------------------------

  /**
   * Splits a heading into letters for the reveal in scene.css. The heading keeps
   * its exact text, so scripts that read it still can, and aria-label gives
   * screen readers the sentence instead of the letters.
   */
  function split(heading) {
    var text = heading.textContent.replace(/\s+/g, ' ').trim(), i = 0;
    var last = Math.max(text.replace(/\s/g, '').length - 1, 1);
    var line = document.createDocumentFragment();
    text.split(' ').forEach(function (word, n) {
      if (n) line.appendChild(document.createTextNode(' '));
      var w = document.createElement('span');
      w.className = 'word';
      w.setAttribute('aria-hidden', 'true');
      // Whole characters, joined marks included: a shop name can be in any script.
      letters(word).forEach(function (letter) {
        var c = document.createElement('span');
        c.className = 'char';
        c.style.setProperty('--i', (i++ / last).toFixed(3));
        c.textContent = letter;
        w.appendChild(c);
      });
      line.appendChild(w);
    });
    heading.setAttribute('aria-label', text);
    heading.textContent = '';
    heading.appendChild(line);
    return text;
  }

  function letters(word) {
    if (window.Intl && Intl.Segmenter) {
      return Array.from(new Intl.Segmenter().segment(word), function (s) { return s.segment; });
    }
    return Array.from(word);
  }

  /** Reveals a heading now and, where a script fills it in later, once more then. */
  function reveal(heading) {
    if (!heading || reduced) return;
    var shown = split(heading);
    if (!window.MutationObserver) return;
    var watcher = new MutationObserver(function () {
      var text = heading.textContent.replace(/\s+/g, ' ').trim();
      if (text === shown) return; // refreshed with the same words: leave it still
      shown = split(heading);
      watcher.takeRecords();
    });
    watcher.observe(heading, { childList: true, characterData: true, subtree: true });
  }

  // --- Night to day -----------------------------------------------------------

  /**
   * One number, --day, drives the whole scene.
   *
   * Night holds until the headline has mostly gone and day is complete before
   * the first white section arrives, so text is never read on a half-lit sky.
   */
  function daylightRange() {
    var view = window.innerHeight;
    if (band) return [8, 96];

    var hero = document.querySelector('.hero'), daySide = document.querySelector('.day-side');
    if (hero && daySide) {
      var gap = daySide.offsetTop - hero.offsetTop - hero.offsetHeight;
      if (gap > view) return [hero.offsetHeight * 0.55, daySide.offsetTop - view * 1.05];
      var copy = hero.querySelector('.hero-copy').getBoundingClientRect();
      return [(copy.bottom + window.scrollY) * 0.7, daySide.offsetTop - view * 0.12];
    }

    // Order and sign-up pages: once whatever is written on the night sky is gone.
    var intro = Array.prototype.find.call(document.querySelectorAll('[data-night]'), function (el) {
      return el.offsetParent !== null;
    });
    var from = intro ? intro.getBoundingClientRect().bottom + window.scrollY : view * 0.4;
    return [from, from + view * 0.6];
  }

  function wireDaylight() {
    var queued = false, shown = -1;
    function update() {
      queued = false;
      var range = daylightRange();
      var p = Math.min(Math.max((window.scrollY - range[0]) / (range[1] - range[0]), 0), 1);
      if (reduced) p = p > 0.5 ? 1 : 0; // a change of scene, without the travel
      p = Math.round(p * 1000) / 1000;
      if (p === shown) return;
      shown = p;
      root.style.setProperty(band ? '--bar' : '--day', (p * p * (3 - 2 * p)).toFixed(4));
      root.classList.toggle('is-scrolled', p > 0.5);
      // The shop opens once there is light to open it by.
      if (!band) root.style.setProperty('--open', Math.min(Math.max((p - 0.45) / 0.45, 0), 1).toFixed(3));
    }
    function queue() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    // Steps and screens swap in place, which moves the point where day begins.
    if (window.ResizeObserver) new ResizeObserver(queue).observe(document.body);
    update();
  }

  /** The strip of street ends partway down the first row of cards, wherever that is. */
  function wireBand() {
    var scene = document.querySelector('.scene');
    var marks = document.querySelectorAll('[data-band-end]');
    function fit() {
      var end = Array.prototype.find.call(marks, function (el) { return el.offsetParent !== null; });
      var full = !end;
      scene.style.height = full ? '' : Math.round(end.getBoundingClientRect().top + window.scrollY + 56) + 'px';
      root.classList.toggle('is-night', full); // sign-in: the whole window is the street
    }
    fit();
    if (window.ResizeObserver) new ResizeObserver(fit).observe(document.querySelector('.page-container'));
    window.addEventListener('resize', fit);
  }

  // --- The main button --------------------------------------------------------

  /** Light follows the pointer; a press leaves a ring where it landed. */
  function wireButtons() {
    var pressed = null;
    function main(e) {
      var button = e.target.closest && e.target.closest('.cta, .btn-primary');
      return button && !button.disabled ? button : null;
    }
    function place(button, e) {
      var box = button.getBoundingClientRect();
      button.style.setProperty('--x', (e.clientX - box.left) + 'px');
      button.style.setProperty('--y', (e.clientY - box.top) + 'px');
    }
    function release() {
      if (pressed) pressed.classList.remove('is-pressed');
      pressed = null;
    }
    document.addEventListener('pointermove', function (e) {
      var button = main(e);
      if (button) place(button, e);
    }, { passive: true });
    document.addEventListener('pointerdown', function (e) {
      var button = main(e);
      if (!button) return;
      place(button, e);
      button.classList.add('is-pressed');
      pressed = button;
      if (reduced) return;
      // Made per press: these buttons change their own label while they work.
      var clip = document.createElement('span'), ring = document.createElement('span');
      clip.className = 'cta-clip';
      ring.className = 'cta-ring';
      clip.appendChild(ring);
      ring.addEventListener('animationend', function () { clip.remove(); });
      button.appendChild(clip);
      // Felt as well as seen, where the phone supports it.
      if (e.pointerType === 'touch' && navigator.vibrate) navigator.vibrate(8);
    }, { passive: true });
    ['pointerup', 'pointercancel', 'blur'].forEach(function (type) {
      window.addEventListener(type, release);
    });
  }

  window.PrintOkScene = { reveal: reveal };

  function start() {
    if (band) wireBand();
    if (use !== 'story') wireDaylight();
    wireButtons();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
