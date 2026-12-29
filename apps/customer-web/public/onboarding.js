/**
 * Sign-up, one question at a time.
 *
 * This file walks the screens, checks each answer and dresses the shop
 * (shopfront.js) as they come in. Creating the shop is still app.js: it reads
 * the same fields it always did and says how it went with two events,
 * printok:shop-created and printok:signup-error.
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var $ = function (id) { return document.getElementById(id); };
  var screens = Array.prototype.slice.call(document.querySelectorAll('.story-screen'));
  var questions = screens.length - 1; // the first is a welcome
  var bar = $('storyBar'), back = $('storyBack'), next = $('storyNext'), create = $('btnSubmitRegister');
  var caption = $('storyCaption');
  var shop = window.PrintOkShopfront.mount($('shopfront'));
  var at = 0;

  // --- The shop, as it stands after each answer ---------------------------------

  var SHUTTER = { name: 0, printer: 0.3, prints: 0.62, prices: 0.88, money: 0.88, place: 0.88, plan: 0.88, account: 0.88, review: 0.88 };
  var SAID = {
    name: 'Sign’s up.', printer: 'Printer’s on the counter.', prints: 'Samples are on the wall.',
    prices: 'Prices are on the board.', money: 'You can be paid.', place: 'Customers can find you.',
    plan: 'Awning’s out.', account: 'The keys are yours.',
  };

  function rows() { return Array.prototype.slice.call(document.querySelectorAll('#regRateGrid tbody tr')); }
  function offered(row) { return row.querySelector('.rate-on').checked; }
  function price(row) { return parseFloat(row.querySelector('.rate-price').value) || 0; }

  function dress() {
    var done = function (key) { return at > index(key); };
    shop.name($('regShopName').value.trim());
    shop.has('sign', done('name') || $('regShopName').value.trim());
    shop.has('printer', done('printer'));
    shop.has('samples', done('prints'));
    var any = function (test) { return rows().some(function (r) { return offered(r) && test(r); }); };
    shop.has('bw', any(function (r) { return !r.dataset.color; }));
    shop.has('colour', any(function (r) { return r.dataset.color; }));
    shop.has('a3', any(function (r) { return r.dataset.paper === 'A3'; }));
    shop.has('rates', done('prices'));
    var board = function (colour) {
      var row = rows().find(function (r) { return offered(r) && Boolean(r.dataset.color) === colour; });
      return row ? '₹' + price(row) : null;
    };
    var bw = board(false), colour = board(true);
    shop.rates([bw && 'B&W ' + bw, colour && 'Colour ' + colour].filter(Boolean));
    shop.has('upi', done('money'));
    shop.has('plate', done('place'));
    shop.has('awning', done('plan'));
    shop.has('lights', done('account'));
    var key = at ? screens[at - 1].dataset.key : null;
    shop.shutter(key && SHUTTER[key] !== undefined ? SHUTTER[key] : 0);
    // Night thins a little with every answer; morning is for the opening.
    root.style.setProperty('--day', (0.2 * at / questions).toFixed(3));
  }

  function index(key) { return screens.findIndex(function (s) { return s.dataset.key === key; }); }

  // --- Moving between screens ---------------------------------------------------

  function show(i, forward) {
    screens[at].hidden = true;
    at = i;
    var screen = screens[at];
    screen.hidden = false;
    screen.classList.remove('from-next', 'from-back');
    void screen.offsetWidth; // restart the slide
    screen.classList.add(forward ? 'from-next' : 'from-back');
    var key = screen.dataset.key;
    document.body.dataset.step = key;

    var part = at / questions;
    bar.style.setProperty('--done', part.toFixed(3));
    bar.setAttribute('aria-valuenow', at);
    bar.setAttribute('aria-valuetext', at ? 'Step ' + at + ' of ' + questions : 'Not started');
    bar.hidden = at === 0;
    back.hidden = at === 0;
    $('storyLogin').hidden = at !== 0;

    next.hidden = key === 'review';
    create.hidden = key !== 'review';
    next.textContent = at === 0 ? 'Start' : 'Continue';
    complain('');
    if (key === 'prices') drawSteppers();
    if (key === 'review') drawReview();
    dress();
    caption.textContent = forward && at > 1 ? SAID[screens[at - 1].dataset.key] || '' : '';
    ready();
    window.scrollTo(0, 0);

    // Straight to typing on a computer. On a phone that throws the keyboard over
    // the question before it has been read, so the heading gets the focus there.
    var field = screen.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])');
    var heading = screen.querySelector('h1, h2');
    if (field && window.matchMedia('(hover: hover)').matches && screen.hasAttribute('data-type')) field.focus({ preventScroll: true });
    else { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }

  /** What is wrong with this screen, or null. */
  function problem(screen) {
    var fields = screen.querySelectorAll('input[required], input[pattern], input[type="email"]');
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (f.type !== 'password' && f.type !== 'checkbox') {
        var trimmed = f.value.trim();
        if (trimmed !== f.value && document.activeElement !== f) f.value = trimmed;
        if (f.required && !trimmed) return { field: f, text: f.dataset.missing || 'This one is needed.' };
      }
      if (!f.checkValidity()) {
        return { field: f, text: f.validity.valueMissing ? (f.dataset.missing || 'This one is needed.') : (f.title || f.validationMessage) };
      }
    }
    var key = screen.dataset.key;
    if (key === 'prints') {
      var missing = ['ink', 'sides', 'paper'].find(function (g) { return !screen.querySelector('[data-group="' + g + '"] .tile[aria-pressed="true"]'); });
      if (missing) return { field: null, text: { ink: 'Pick black & white, colour, or both.', sides: 'Pick at least one kind of side.', paper: 'Pick at least one paper size.' }[missing] };
    }
    if (key === 'prices' && !rows().some(offered)) return { field: null, text: 'Tick at least one kind of print you offer.' };
    if (key === 'money') {
      var account = $('regBankAccount'), ifsc = $('regBankIfsc');
      if (Boolean(account.value.trim()) !== Boolean(ifsc.value.trim())) {
        return { field: account.value.trim() ? ifsc : account, text: 'A bank account needs both the number and the IFSC. Fill in both, or neither.' };
      }
    }
    return null;
  }

  function complain(text) {
    var box = $('storyError');
    box.textContent = text;
    box.hidden = !text;
  }
  function ready() { next.classList.toggle('is-waiting', at > 0 && Boolean(problem(screens[at]))); }

  function advance() {
    var wrong = problem(screens[at]);
    if (wrong) {
      complain(wrong.text);
      if (wrong.field) {
        var fold = wrong.field.closest('details');
        if (fold) fold.open = true;
        wrong.field.focus();
      }
      screens[at].classList.remove('is-refused');
      void screens[at].offsetWidth;
      screens[at].classList.add('is-refused');
      return;
    }
    if (navigator.vibrate) navigator.vibrate(10);
    if (at < screens.length - 1) show(at + 1, true);
  }

  next.addEventListener('click', advance);
  back.addEventListener('click', function () { if (at) show(at - 1, false); });
  screens.forEach(function (screen) {
    screen.addEventListener('submit', function (e) {
      e.preventDefault(); // Enter in a field means Continue, not a page load
      if (screen.dataset.key === 'review') create.click(); else advance();
    });
    screen.addEventListener('input', function () { complain(''); ready(); if (at) { shop.name($('regShopName').value.trim()); shop.has('sign', $('regShopName').value.trim()); } keep(); });
  });

  // --- Printer: a make, then the model ------------------------------------------

  document.querySelectorAll('[data-make]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var field = $('regPrinterName');
      document.querySelectorAll('[data-make]').forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
      field.value = chip.dataset.make ? chip.dataset.make + ' ' : '';
      field.placeholder = chip.dataset.eg;
      field.focus();
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  // --- What you print: tiles that tick the rate table ---------------------------

  function on(tile) { return document.querySelector('[data-tile="' + tile + '"]').getAttribute('aria-pressed') === 'true'; }
  function tilesToTable() {
    rows().forEach(function (r) {
      r.querySelector('.rate-on').checked = on(r.dataset.color ? 'colour' : 'bw') && on(r.dataset.duplex ? 'double' : 'single') && on(r.dataset.paper);
    });
  }
  document.querySelectorAll('[data-tile]').forEach(function (tile) {
    tile.addEventListener('click', function () {
      tile.setAttribute('aria-pressed', String(tile.getAttribute('aria-pressed') !== 'true'));
      tilesToTable(); complain(''); ready(); dress();
    });
  });

  // --- Prices: big steppers for the everyday ones, the full table behind --------

  function drawSteppers() {
    var host = $('priceSteppers');
    var size = ['A4', 'Letter', 'A3'].find(function (p) { return rows().some(function (r) { return offered(r) && r.dataset.paper === p; }); });
    var main = rows().filter(function (r) { return offered(r) && r.dataset.paper === size; });
    host.textContent = '';
    main.forEach(function (row) {
      var label = (row.dataset.color ? 'Colour' : 'Black & white') + ', ' + (row.dataset.duplex ? 'both sides' : 'one side');
      var step = row.dataset.color ? 1 : 0.5;
      var line = document.createElement('div');
      line.className = 'price-line';
      line.innerHTML = '<span></span><div class="price-step"><button type="button" aria-label="Less">−</button><output></output><button type="button" aria-label="More">+</button></div>';
      line.querySelector('span').textContent = size + ' ' + label;
      var out = line.querySelector('output');
      var buttons = line.querySelectorAll('button');
      buttons[0].setAttribute('aria-label', 'Lower the price of ' + label);
      buttons[1].setAttribute('aria-label', 'Raise the price of ' + label);
      var draw = function () { out.textContent = '₹' + price(row).toFixed(2).replace(/\.00$/, ''); };
      var move = function (by) {
        var value = Math.max(step, Math.round((price(row) + by) * 100) / 100);
        set(row, value); draw(); dress(); keep();
      };
      buttons[0].addEventListener('click', function () { move(-step); });
      buttons[1].addEventListener('click', function () { move(step); });
      draw();
      host.appendChild(line);
    });
  }
  /** A3 is two A4s and Letter is one, until someone sets them by hand below. */
  function set(row, value) {
    row.querySelector('.rate-price').value = value.toFixed(2);
    rows().forEach(function (r) {
      if (r === row || r.dataset.own || r.dataset.color !== row.dataset.color || r.dataset.duplex !== row.dataset.duplex) return;
      var ratio = { A4: 1, Letter: 1, A3: 2 };
      r.querySelector('.rate-price').value = (value * ratio[r.dataset.paper] / ratio[row.dataset.paper]).toFixed(2);
    });
  }
  $('regRateGrid').addEventListener('input', function (e) {
    if (e.target.classList.contains('rate-price')) e.target.closest('tr').dataset.own = '1';
    drawSteppers(); dress();
  });

  // --- Password: the rules tick themselves off ----------------------------------

  $('regPassword').addEventListener('input', function () {
    var v = this.value;
    var met = { long: v.length >= 12, upper: /[A-Z]/.test(v), lower: /[a-z]/.test(v), digit: /[0-9]/.test(v) };
    Object.keys(met).forEach(function (k) { document.querySelector('[data-rule="' + k + '"]').classList.toggle('is-met', met[k]); });
  });
  $('btnRegReveal').addEventListener('click', function () {
    var f = $('regPassword'), hide = f.type === 'text';
    f.type = hide ? 'password' : 'text';
    this.textContent = hide ? 'Show' : 'Hide';
    this.setAttribute('aria-pressed', String(!hide));
  });

  // --- Review -------------------------------------------------------------------

  function drawReview() {
    var v = function (id) { return $(id).value.trim(); };
    var kinds = [on('bw') && 'Black & white', on('colour') && 'Colour'].filter(Boolean).join(' and ');
    var plan = document.querySelector('.plan-pick.active strong');
    var facts = [
      ['name', 'Shop', v('regShopName')], ['printer', 'Printer', v('regPrinterName')],
      ['prints', 'You print', kinds + ', ' + ['A4', 'A3', 'Letter'].filter(on).join(', ')],
      ['money', 'Paid to', v('regUpiId')],
      ['place', 'Address', [v('regAddressStreet1'), v('regAddressCity'), v('regAddressPostalCode')].join(', ')],
      ['plan', 'Plan', plan ? plan.textContent : ''], ['account', 'Sign-in email', v('regOwnerEmail')],
    ];
    var list = $('reviewList');
    list.textContent = '';
    facts.forEach(function (f) {
      var row = document.createElement('div'), label = document.createElement('dt'), value = document.createElement('dd'), edit = document.createElement('button');
      label.textContent = f[1]; value.textContent = f[2];
      edit.type = 'button'; edit.textContent = 'Change'; edit.setAttribute('aria-label', 'Change ' + f[1].toLowerCase());
      edit.addEventListener('click', function () { show(index(f[0]), false); });
      row.append(label, value, edit);
      list.appendChild(row);
    });
  }

  // --- Leaving and coming back --------------------------------------------------

  // This tab only, and never the password, the UPI ID or the bank details.
  var KEEP = ['regShopName', 'regPrinterName', 'regContactPhone', 'regAddressStreet1', 'regAddressStreet2',
    'regAddressCity', 'regAddressState', 'regAddressPostalCode', 'regOwnerEmail'];
  function keep() {
    try {
      var saved = {};
      KEEP.forEach(function (id) { saved[id] = $(id).value; });
      sessionStorage.setItem('printok.signup', JSON.stringify(saved));
    } catch (e) { /* private browsing */ }
  }
  try {
    var saved = JSON.parse(sessionStorage.getItem('printok.signup') || '{}');
    KEEP.forEach(function (id) { if (saved[id] && !$(id).value) $(id).value = saved[id]; });
  } catch (e) { /* nothing worth keeping */ }

  // --- How it went --------------------------------------------------------------

  document.addEventListener('printok:signup-error', function (e) {
    var text = e.detail || 'The shop could not be created. Try again.';
    if (/email|account|password/i.test(text)) show(index('account'), false);
    complain(text);
  });

  document.addEventListener('printok:shop-created', function (e) {
    try { sessionStorage.removeItem('printok.signup'); } catch (err) { /* private browsing */ }
    document.body.dataset.step = 'open';
    $('story').hidden = true;
    $('storyOpen').hidden = false;
    $('openName').textContent = e.detail.shop.name + ' is open';
    window.PrintOkScene.reveal($('openName'));
    shop.has('open', true);
    shop.shutter(1);
    root.classList.add('is-dawn'); // onboarding.css lets the sun take its time
    root.style.setProperty('--day', '1');
    root.style.setProperty('--open', '1');
    window.scrollTo(0, 0);
    $('openName').tabIndex = -1;
    $('openName').focus({ preventScroll: true });
    if (window.PrintOkGuide) {
      window.PrintOkGuide.confetti();
      window.PrintOkGuide.mount($('openGuide'), { shopId: e.detail.shop.id, printerId: e.detail.printer.id });
    }
    if (navigator.vibrate) navigator.vibrate([20, 60, 40]);
  });

  // app.js fills the rate table when it runs; it is a deferred script before this one.
  tilesToTable();
  document.body.dataset.step = screens[0].dataset.key;
  dress();
})();
