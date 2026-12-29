/**
 * The shop being opened, drawn. Used by sign-up (onboarding.js).
 *
 * Every answer adds something to it: the name goes up on the sign, the printer
 * lands on the counter, the prices go on the board. State lives in data-*
 * attributes on the root, and onboarding.css does all the moving.
 */
(function () {
  'use strict';

  function shutter() {
    var d = '';
    for (var y = 214; y < 440; y += 13) d += 'M76 ' + y + 'h328';
    return d;
  }
  function scallops(x, y, w, n) {
    var s = w / n, d = 'M' + x + ' ' + y + 'h' + w + 'v26';
    for (var i = 0; i < n; i++) d += 'q' + (-s / 2) + ' 17 ' + (-s) + ' 0';
    return d + 'z';
  }
  function bulbs() {
    var out = '<path class="sf-wire" d="M44 58Q142 88 240 62Q338 88 436 58"/>';
    [[70, 65], [106, 72], [142, 74], [178, 71], [212, 66], [268, 66], [302, 71], [338, 74], [374, 72], [410, 65]].forEach(function (p, i) {
      out += '<circle class="sf-bulb" style="--n:' + i + '" cx="' + p[0] + '" cy="' + (p[1] + 5) + '" r="5"/>';
    });
    return out;
  }

  window.PrintOkShopfront = {
    mount: function (root) {
      root.innerHTML =
        '<svg viewBox="0 0 480 480" preserveAspectRatio="xMidYMax meet" aria-hidden="true">' +
        '<path class="sf-wall" d="M36 46h408v434H36z"/><path class="sf-trim" d="M24 34h432v14H24z"/>' +
        // sign
        '<g class="sf-sign"><rect class="sf-board" x="60" y="92" width="360" height="62" rx="6"/>' +
        '<text class="sf-name" x="240" y="124" text-anchor="middle" dominant-baseline="central" font-size="30">Your shop</text></g>' +
        // inside
        '<clipPath id="sfDoor"><path d="M76 206h328v236H76z"/></clipPath>' +
        '<g clip-path="url(#sfDoor)"><path class="sf-room" d="M76 206h328v236H76z"/>' +
        '<g class="sf-rates"><rect x="92" y="258" width="118" height="58" rx="4"/><text class="sf-rate" x="103" y="282" font-size="17"></text><text class="sf-rate" x="103" y="304" font-size="17"></text></g>' +
        '<g class="sf-samples" transform="translate(6 30)"><path class="sf-pin" d="M232 226h156"/>' +
        '<g class="sf-sheet" data-s="bw"><path d="M238 230h30v40h-30z"/><path class="sf-ink" d="M243 238h20M243 245h20M243 252h14"/></g>' +
        '<g class="sf-sheet" data-s="colour"><path d="M276 230h30v40h-30z"/><path class="sf-accent" d="M280 235h22v16h-22z"/><path class="sf-ink" d="M281 258h20M281 264h12"/></g>' +
        '<g class="sf-sheet" data-s="a3"><path d="M314 230h52v40h-52z"/><path class="sf-ink" d="M320 238h40M320 245h40M320 252h40M320 259h26"/></g></g>' +
        '<path class="sf-counter" d="M76 384h328v58H76z"/><path class="sf-top" d="M76 378h328v8H76z"/>' +
        '<g transform="translate(120 0)"><g class="sf-printer"><path class="sf-body" d="M128 336a8 8 0 0 1 8-8h104a8 8 0 0 1 8 8v42H128z"/><path class="sf-paper" d="M150 312h76v18h-76z"/>' +
        '<path class="sf-slot" d="M146 352h84v5h-84z"/><path class="sf-out" d="M154 354h68v26h-68z"/><rect class="sf-lamp" x="138" y="338" width="12" height="5" rx="2"/></g></g>' +
        '<g transform="translate(-180 0)"><g class="sf-stand"><path d="M300 326h58v52h-58z"/><path class="sf-qr" fill-rule="evenodd" d="M308 334h16v16h-16zM311 337v10h10v-10zM314 340h4v4h-4zM334 334h16v16h-16zM337 337v10h10v-10zM340 340h4v4h-4zM308 358h16v12h-16zM311 361v6h10v-6zM330 356h6v6h-6zM340 354h5v5h-5zM346 362h5v8h-5zM332 366h8v4h-8z"/></g></g>' +
        '<g class="sf-shutter"><path class="sf-steel" d="M76 206h328v236H76z"/><path class="sf-slats" d="' + shutter() + '"/><path class="sf-pull" d="M224 426h32v6h-32z"/></g></g>' +
        // outside
        '<path class="sf-awning" d="' + scallops(56, 166, 368, 8) + '"/>' +
        '<g class="sf-upi"><rect x="410" y="262" width="28" height="36" rx="4"/><text x="424" y="281" text-anchor="middle" dominant-baseline="central" font-size="19">₹</text></g>' +
        '<g class="sf-plate"><rect x="41" y="262" width="30" height="24" rx="3"/><path class="sf-ink" d="M47 270h18M47 278h11"/></g>' +
        '<g class="sf-lights">' + bulbs() + '</g>' +
        '<path class="sf-ground" d="M-600 442h1700v60H-600z"/></svg>';

      var name = root.querySelector('.sf-name'), rates = root.querySelectorAll('.sf-rate');
      return {
        name: function (text) {
          var shown = text || 'Your shop';
          if (shown.length > 34) shown = shown.slice(0, 33) + '…';
          name.textContent = shown;
          // Long names are set smaller, the way a signwriter would.
          var width = name.getComputedTextLength ? name.getComputedTextLength() : 0;
          var size = Number(name.getAttribute('font-size'));
          if (width) name.setAttribute('font-size', Math.max(12, Math.min(34, size * 330 / width)).toFixed(1));
        },
        rates: function (lines) { rates.forEach(function (el, i) { el.textContent = lines[i] || ''; }); },
        has: function (part, on) { root.toggleAttribute('data-' + part, Boolean(on)); },
        shutter: function (open) { root.style.setProperty('--up', open); },
      };
    },
  };
})();
