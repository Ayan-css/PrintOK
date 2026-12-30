/**
 * The first day: five steps from a new shop to a first print, as a path.
 *
 * Shown on the last screen of sign-up and at the top of the dashboard until it
 * is finished or put away. A step is done when the server says the thing has
 * happened (a PC has connected, an order exists, a job has printed), not when
 * someone pressed a button about it. The poster is the exception: only the shop
 * knows whether it is on the counter, so downloading it counts.
 */
(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var onDashboard = Boolean(document.getElementById('dashboardView'));

  var STEPS = [
    { id: 'open', icon: 'store', name: 'Open', title: 'Your shop is open', text: 'It has a page, a QR code and your prices.' },
    { id: 'poster', icon: 'qr', name: 'Poster', title: 'Put up your QR poster', text: 'Print this A4 sheet and stick it where people queue. It is how customers find you.', action: 'Download the poster' },
    { id: 'pc', icon: 'printer', name: 'Printer', title: 'Connect your printer', text: 'A Wi-Fi printer needs only our Android app, on any phone in the shop. Any other printer works through the Windows PC it is plugged into. After that, jobs print by themselves.', action: 'Show me how' },
    { id: 'order', icon: 'smartphone', name: 'Test order', title: 'Order something from yourself', text: 'Scan your own poster with your phone, or open the page here. Upload any PDF and choose to pay cash.', action: 'Open my order page' },
    { id: 'print', icon: 'circle-check', name: 'First print', title: 'Take the cash, print the job', text: 'Your test order is waiting in the queue. Press Cash Received and it goes to the printer.', action: 'Go to the queue' },
  ];
  var QR = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 20v-1"/></svg>';
  function icon(name) { return name === 'qr' ? QR : '<svg class="icon" aria-hidden="true"><use href="/icons.svg#' + name + '"/></svg>'; }

  // --- What this shop has done --------------------------------------------------

  function key(shopId) { return 'printok.guide.' + shopId; }
  function read(shopId) { try { return JSON.parse(localStorage.getItem(key(shopId)) || '{}'); } catch (e) { return {}; } }
  function write(shopId, change) {
    var all = read(shopId);
    Object.keys(change).forEach(function (k) { all[k] = change[k]; });
    try { localStorage.setItem(key(shopId), JSON.stringify(all)); } catch (e) { /* private browsing */ }
    return all;
  }

  function progress(facts) {
    var c = facts.counts || {}, printed = (c.done || 0) + (c.printing || 0) > 0;
    return {
      open: true,
      // A shop that has printed for a customer plainly has its code up.
      poster: Boolean(read(facts.shopId).poster) || printed,
      pc: Boolean(facts.connected) || printed,
      order: (c.all || 0) > 0,
      print: printed,
    };
  }

  // --- The path -----------------------------------------------------------------

  var facts = null, host = null, picked = null;

  function mount(el, start) {
    host = el;
    facts = { shopId: start.shopId, printerId: start.printerId, counts: null, connected: false };
    if (!onDashboard) draw();
  }

  function update(now) {
    if (!host) return;
    Object.keys(now).forEach(function (k) { if (now[k] !== undefined && now[k] !== null) facts[k] = now[k]; });
    draw();
  }

  function draw() {
    var kept = read(facts.shopId), done = progress(facts);
    var left = STEPS.filter(function (s) { return !done[s.id]; });
    var finished = left.length === 0;
    // Finished before this path existed, or already congratulated: nothing to show.
    if (onDashboard && (kept.away || (finished && !kept.seen))) { host.hidden = true; return; }

    var current = finished ? null : left[0].id;
    var fresh = STEPS.filter(function (s) { return done[s.id] && (kept.seen || ['open']).indexOf(s.id) < 0; });
    if (picked && done[picked]) picked = null;
    var step = STEPS.find(function (s) { return s.id === (picked || current); });

    // Redrawn on every refresh of the dashboard: leave it alone if nothing moved.
    var state = JSON.stringify([done, picked, finished]);
    if (host.dataset.state === state) return;
    host.dataset.state = state;
    host.hidden = false;

    host.innerHTML = '<div class="guide-head"><h2 class="card-title"></h2><p class="guide-count"></p></div>' +
      '<ol class="path" style="--part:' + (finished ? 1 : STEPS.findIndex(function (s) { return s.id === current; }) / (STEPS.length - 1)) + '">' +
      STEPS.map(function (s, i) {
        var how = done[s.id] ? 'done' : s.id === current ? 'now' : 'later';
        return '<li class="node is-' + how + (fresh.indexOf(s) >= 0 ? ' is-fresh' : '') + (step === s ? ' is-picked' : '') + '">' +
          '<button type="button" data-step="' + s.id + '"' + (step === s ? ' aria-current="step"' : '') + '>' +
          icon(done[s.id] ? 'check' : s.icon) + '<span class="sr-only">Step ' + (i + 1) + ', ' + { done: 'done', now: 'next', later: 'later' }[how] + ': </span></button>' +
          '<span class="node-name">' + s.name + '</span></li>';
      }).join('') + '</ol><div class="guide-now" aria-live="polite"></div>';

    host.querySelector('.guide-head h2').textContent = finished ? 'First job printed' : 'Get to your first print';
    host.querySelector('.guide-count').textContent = (STEPS.length - left.length) + ' of ' + STEPS.length + ' done';

    var now = host.querySelector('.guide-now');
    if (finished) {
      now.innerHTML = '<h3>You are ready for customers</h3><p>The poster is up, the printer is connected, and a job has gone all the way through.</p>' +
        '<div class="guide-actions"><button type="button" class="btn btn-primary" data-away>Finish</button></div>';
    } else {
      now.innerHTML = '<h3></h3><p></p><div class="guide-actions"></div>';
      now.querySelector('h3').textContent = step.title;
      now.querySelector('p').textContent = step.text;
      var actions = now.querySelector('.guide-actions');
      if (step.action) {
        actions.innerHTML = '<button type="button" class="btn btn-primary" data-do="' + step.id + '"></button>';
        actions.firstChild.textContent = step.action;
      }
      if (onDashboard) actions.insertAdjacentHTML('beforeend', '<button type="button" class="btn btn-ghost" data-tour>Show me around</button><button type="button" class="btn btn-ghost" data-away>Hide this</button>');
    }

    host.querySelectorAll('[data-step]').forEach(function (b) {
      b.addEventListener('click', function () { picked = b.dataset.step; draw(); });
    });
    host.querySelectorAll('[data-do]').forEach(function (b) { b.addEventListener('click', function () { act(b.dataset.do); }); });
    host.querySelectorAll('[data-away]').forEach(function (b) {
      b.addEventListener('click', function () { write(facts.shopId, { away: true }); host.hidden = true; });
    });
    var tour = host.querySelector('[data-tour]');
    if (tour) tour.addEventListener('click', function () { spotlight(TOURS.around); });

    if (fresh.length && (onDashboard || kept.seen)) confetti();
    write(facts.shopId, { seen: STEPS.filter(function (s) { return done[s.id]; }).map(function (s) { return s.id; }) });
  }

  // --- Doing a step -------------------------------------------------------------

  function act(id) {
    if (id === 'poster') {
      var button = document.getElementById(onDashboard ? 'btnDownloadQr' : 'btnDownloadPosterPng');
      if (button) button.click();
      write(facts.shopId, { poster: true });
      draw();
      return;
    }
    if (id === 'order') {
      window.open('/?printer=' + encodeURIComponent(facts.printerId), '_blank', 'noopener');
      return;
    }
    if (!onDashboard) { window.location.href = '/dashboard?guide=' + id; return; }
    spotlight(TOURS[id]);
  }

  var TOURS = {
    pc: [
      { hash: '#agent', at: '#androidApp', title: 'Wi-Fi printer? Start here', text: 'Install the app on an Android phone, sign in, and it finds the printer by itself. No PC needed, and you can skip the rest of this.' },
      { hash: '#agent', at: '#btnDownloadAgentExe', title: 'Printer on a cable? Use its PC', text: 'Open this dashboard on the PC your printer is plugged into, and download it there. Windows may warn that it is not signed: choose More info, then Run anyway.' },
      { hash: '#agent', at: '#btnPairAgent', title: 'Then pair it', text: 'Press this for a code and type it into the agent. The code works once and lasts 15 minutes.' },
      { at: '#dashTelemetryPill', title: 'Watch this lamp', text: 'It lights up when the phone or PC is connected, and this step ticks itself off.' },
    ],
    print: [
      { hash: '#queue', at: '[data-approve]', or: '#liveQueueList', title: 'Here is your order', text: 'When the customer has paid you, press Cash Received. The job goes straight to the printer.' },
    ],
    around: [
      { hash: '#queue', at: '#queueTabs', title: 'Your queue', text: 'Orders land here by themselves. Online ones are already paid; cash ones wait for you.' },
      { at: '#dashTelemetryPill', title: 'Your printer', text: 'Lit means something is there to print. If it goes out, orders wait safely until it is back.' },
      { at: '#tabBtnMoney', title: 'Your money', text: 'What customers paid, what the fees were, and what you keep.' },
      { at: '#tabBtnRates', title: 'Your prices', text: 'Change them any time. Customers see the new price at once.' },
      { at: '#btnBusinessSetup', title: 'Everything else', text: 'Services, opening details and staff accounts live in Business Setup.' },
    ],
  };

  // --- Spotlight ----------------------------------------------------------------

  function spotlight(stops) {
    var n = 0, target = null, frame = 0;
    var from = document.activeElement;
    var veil = document.createElement('div');
    veil.className = 'spot';
    veil.innerHTML = '<div class="spot-hole"></div><div class="spot-card" role="dialog" aria-modal="true" aria-labelledby="spotTitle"><h2 id="spotTitle"></h2><p></p>' +
      '<div class="spot-foot"><span></span><button type="button" class="btn btn-ghost btn-sm">Close</button><button type="button" class="btn btn-primary btn-sm">Next</button></div></div>';
    document.body.appendChild(veil);
    var hole = veil.querySelector('.spot-hole'), card = veil.querySelector('.spot-card');
    var buttons = card.querySelectorAll('button');

    function place() {
      frame = 0;
      if (!target) return;
      var r = target.getBoundingClientRect(), pad = 8;
      hole.style.cssText = 'left:' + (r.left - pad) + 'px;top:' + (r.top - pad) + 'px;width:' + (r.width + pad * 2) + 'px;height:' + (r.height + pad * 2) + 'px';
      var w = card.offsetWidth, h = card.offsetHeight, below = r.bottom + pad + 16;
      var top = below + h < window.innerHeight ? below : Math.max(12, r.top - pad - 16 - h);
      card.style.top = top + 'px';
      card.style.left = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), window.innerWidth - w - 12) + 'px';
    }
    function queue() { if (!frame) frame = requestAnimationFrame(place); }
    function show() {
      var stop = stops[n];
      if (stop.hash && window.location.hash !== stop.hash) window.location.hash = stop.hash;
      // A tab opened by that hash needs a moment before its contents have a place.
      setTimeout(function () {
        target = document.querySelector(stop.at);
        if ((!target || !target.offsetParent) && stop.or) target = document.querySelector(stop.or);
        if (!target) { step(1); return; }
        target.scrollIntoView({ block: 'center', inline: 'center', behavior: reduced ? 'auto' : 'smooth' });
        card.querySelector('h2').textContent = stop.title;
        card.querySelector('p').textContent = stop.text;
        card.querySelector('span').textContent = stops.length > 1 ? (n + 1) + ' of ' + stops.length : '';
        buttons[1].textContent = n === stops.length - 1 ? 'Got it' : 'Next';
        buttons[0].hidden = n === stops.length - 1;
        place();
        veil.classList.add('is-on');
        buttons[1].focus({ preventScroll: true });
      }, 60);
    }
    function step(by) { n += by; if (n >= stops.length) close(); else show(); }
    function close() {
      veil.remove();
      window.removeEventListener('scroll', queue, true);
      window.removeEventListener('resize', queue);
      document.removeEventListener('keydown', keys, true);
      if (from && from.isConnected) from.focus({ preventScroll: true });
    }
    function keys(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === buttons[1] && !buttons[0].hidden ? buttons[0] : buttons[1]).focus(); }
    }
    buttons[0].addEventListener('click', close);
    buttons[1].addEventListener('click', function () { step(1); });
    window.addEventListener('scroll', queue, true);
    window.addEventListener('resize', queue);
    document.addEventListener('keydown', keys, true);
    show();
  }

  // --- Offcuts ------------------------------------------------------------------

  /** Slips of paper, once, for something worth marking. */
  function confetti() {
    if (reduced) return;
    var box = document.createElement('div');
    box.className = 'offcuts';
    box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 46; i++) {
      var slip = document.createElement('i');
      slip.style.cssText = '--x:' + (Math.random() * 100).toFixed(1) + ';--r:' + Math.round(Math.random() * 900 - 450) + 'deg;--s:' +
        (Math.random() * 90 - 45).toFixed(0) + 'px;--t:' + (1.7 + Math.random() * 1.5).toFixed(2) + 's;--d:' + (Math.random() * 0.5).toFixed(2) + 's;--w:' + (7 + Math.random() * 9).toFixed(0) + 'px';
      box.appendChild(slip);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 4200);
  }

  window.PrintOkGuide = { mount: mount, spotlight: spotlight, confetti: confetti };

  // --- On the dashboard ---------------------------------------------------------

  var asked = new URLSearchParams(window.location.search).get('guide');
  document.addEventListener('printok:dashboard', function (e) {
    var el = document.getElementById('shopGuide');
    if (!el) return;
    if (!host) mount(el, e.detail);
    update(e.detail);
    // Sent here by a step on the sign-up page: go straight to it, once.
    if (asked && TOURS[asked]) {
      var id = asked;
      asked = null;
      history.replaceState(null, '', window.location.pathname);
      spotlight(TOURS[id]);
    }
  });
})();
