(function () {
  'use strict';

  const API_BASE = window.PRINTOK_API_BASE
    || (location.hostname === 'localhost' ? 'http://localhost:4000' : 'https://api.printok.store');

  // ===========================================================================
  // CONTACT EMAIL
  //
  // From site-config.js, the one place the public support address is set — the
  // same address the Terms and Privacy Policy publish. When it is missing the
  // contact card links to /contact rather than showing an address nobody reads.
  // ===========================================================================
  const CONTACT_EMAIL = (window.PRINTOK_SUPPORT && window.PRINTOK_SUPPORT.email) || '';

  // ===========================================================================
  // PRICING
  //
  // Mirrors PLAN_CATALOGUE in @printok/shared-types, which is what the API
  // actually charges. The page fetches /api/plans and renders that; this copy
  // is the fallback for when the API is asleep or unreachable, so the pricing
  // section is never blank.
  //
  // A test asserts these figures match the catalogue, so the two cannot drift.
  // ===========================================================================
  const FALLBACK_PLANS = [
    {
      tier: 'free', name: 'Free', monthlyPriceCents: 0, platformFeeBps: 200,
      maxOrdersPerMonth: 100, maxPrinters: 1, maxStaff: 1,
      tagline: 'Put your counter online and see if it works for you.',
      features: [
        'QR poster for your counter',
        'Customer pays by UPI or card',
        'Live job queue and tokens',
        'Your own per-page rates',
        'Email support',
      ],
    },
    {
      tier: 'starter', name: 'Starter', monthlyPriceCents: 14900, platformFeeBps: 100,
      maxOrdersPerMonth: 1000, maxPrinters: 2, maxStaff: 3,
      tagline: 'For a shop printing every day.',
      features: ['Everything in Free', 'Bulk and duplex pricing', 'Revenue analytics', 'A second printer and three sign-ins'],
    },
    {
      tier: 'business', name: 'Business', monthlyPriceCents: 34900, platformFeeBps: 50,
      maxOrdersPerMonth: 4000, maxPrinters: 5, maxStaff: 8,
      tagline: 'For a busy counter running several printers.',
      features: ['Everything in Starter', 'Multiple connected PCs', 'Priority support', 'Onboarding help'],
      popular: true,
    },
    {
      tier: 'pro', name: 'Pro', monthlyPriceCents: 69900, platformFeeBps: 0,
      maxOrdersPerMonth: 10000, maxPrinters: 10, maxStaff: 15,
      tagline: 'For print shops and multi-counter operations.',
      features: ['Everything in Business', 'No PrintOk platform fee at all', 'Highest order volume', 'Dedicated support contact'],
    },
  ];

  const FALLBACK_GATEWAY = {
    label: 'Razorpay 2% + 18% GST',
    note: 'Charged by Razorpay and deducted before settlement. Separate from the PrintOk platform fee.',
  };

  // PAYMENT_GATEWAY_FEE_BPS in @printok/shared-types: 2% plus GST, in basis points,
  // which on ₹100 is the same number in paise.
  const GATEWAY_BPS = 236;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  const rupees = (cents) => '\u20B9' + (cents / 100).toLocaleString('en-IN');
  const percent = (bps) => {
    const value = bps / 100;
    return (Number.isInteger(value) ? value : value.toFixed(1)) + '%';
  };

  function planCardHtml(plan) {
    const facts = [
      `${percent(plan.platformFeeBps ?? plan.commissionBps)} PrintOk platform fee per order`,
      `${plan.maxOrdersPerMonth.toLocaleString('en-IN')} orders a month`,
      plan.maxPrinters === 1 ? '1 printer' : `${plan.maxPrinters} printers`,
      (plan.maxStaff ?? 1) === 1 ? '1 staff sign-in' : `${plan.maxStaff} staff sign-ins`,
      ...plan.features,
    ];
    return `
      <article class="plan c-3 sm-6${plan.popular ? ' plan--popular' : ''}">
        <h3>${escapeHtml(plan.name)}${plan.popular ? ' <span class="muted">(most popular)</span>' : ''}</h3>
        <p class="plan-tagline">${escapeHtml(plan.tagline)}</p>
        <p class="plan-price">
          <span class="plan-figure">${escapeHtml(plan.monthlyPriceCents === 0 ? 'Free' : rupees(plan.monthlyPriceCents))}</span>
          <span class="plan-cadence">${plan.monthlyPriceCents === 0 ? 'forever' : 'per month'}</span>
        </p>
        <ul>${facts.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
        <a href="/register?plan=${encodeURIComponent(plan.tier)}">${escapeHtml(
          plan.monthlyPriceCents === 0 ? 'Start free' : `Choose ${plan.name}`
        )}</a>
      </article>`;
  }

  function renderPricing(plans, gateway) {
    const grid = document.getElementById('pricingGrid');
    if (!grid) return;

    grid.innerHTML = plans.map(planCardHtml).join('');

    const footnote = document.getElementById('pricingFootnote');
    if (footnote) {
      // Stated plainly: the gateway fee is not ours, and on Pro — where our own
      // fee is zero — it is the only per-order charge there is. A shop finding
      // that out from its payout instead of this page would rightly feel misled,
      // and "0% platform fee" must never be read as "nothing is deducted".
      footnote.textContent =
        `Razorpay payment processing charges (${gateway.label}) are separate from the PrintOk ` +
        'platform fee. They are billed by Razorpay and deducted before settlement — PrintOk ' +
        'does not absorb them. The platform fee applies only to orders placed through PrintOk.';
    }
  }

  /** Prefers the live catalogue so the page can never show a stale price. */
  async function loadPricing() {
    try {
      const res = await fetch(`${API_BASE}/api/plans`);
      if (!res.ok) throw new Error('unavailable');
      const body = await res.json();
      renderPricing(body.plans, body.paymentGateway || FALLBACK_GATEWAY);
    } catch {
      renderPricing(FALLBACK_PLANS, FALLBACK_GATEWAY);
    }
  }

  /** The receipt: what a shop keeps of a ₹100 online order, on each plan. */
  function wireReceipt() {
    const money = (cents) => '\u20B9' + (cents / 100).toFixed(2);
    document.querySelectorAll('[name="receiptPlan"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const fee = Math.round((10000 * Number(radio.value)) / 10000);
        document.getElementById('receiptRate').textContent = percent(Number(radio.value));
        document.getElementById('receiptFee').textContent = fee ? '\u2212' + money(fee) : money(0);
        document.getElementById('receiptYours').textContent = money(10000 - fee - GATEWAY_BPS);
      });
    });
  }

  /**
   * "Is it working right now?", answered by the server and not by us. If it does
   * not answer, the page says so: a status that can only say yes is decoration.
   */
  function watchStatus() {
    const line = document.getElementById('liveStatus');
    if (!line || !('IntersectionObserver' in window)) return;
    const watcher = new IntersectionObserver(async (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watcher.disconnect();
      line.textContent = 'Asking our server.';
      const at = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
      try {
        const res = await fetch(`${API_BASE}/health`, { cache: 'no-store' });
        const body = await res.json();
        line.textContent = body.status === 'ok'
          ? `Yes. Our server and its database answered your browser at ${at()}.`
          : `Partly. Our server answered at ${at()}, but reports a problem on our side.`;
      } catch {
        line.textContent = `Our server did not answer your browser at ${at()}. Check your connection, or try again in a minute.`;
      }
    });
    watcher.observe(line);
  }

  /** The app's download link, once there is a file behind it. */
  async function offerAndroid() {
    const line = document.getElementById('getAndroid');
    if (!line) return;
    try {
      const { available } = await (await fetch(`${API_BASE}/api/android-app/status`)).json();
      line.hidden = !available;
    } catch { /* leave it hidden */ }
  }

  /** Renders the contact address from the shared site config. */
  function renderContactEmail() {
    if (!CONTACT_EMAIL) return; // the markup already links to /contact
    document.querySelectorAll('[data-contact-email]').forEach((el) => {
      el.textContent = CONTACT_EMAIL;
      if (el.tagName === 'A') el.setAttribute('href', `mailto:${CONTACT_EMAIL}`);
    });
  }

  /**
   * Contact form.
   *
   * Posts to the API, which stores the enquiry. Storing rather than emailing
   * means a message cannot be lost to an unconfigured mail provider.
   */
  function wireContactForm() {
    const form = document.getElementById('contactForm');
    if (!form) return;

    const status = document.getElementById('contactStatus');
    const button = document.getElementById('btnContactSubmit');

    const show = (kind, text) => {
      status.className = `alert alert-${kind}`;
      status.textContent = text;
      status.hidden = false;
    };

    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      const payload = {
        name: document.getElementById('contactName').value.trim(),
        email: document.getElementById('contactEmail').value.trim(),
        phone: document.getElementById('contactPhone').value.trim(),
        shopName: document.getElementById('contactShop').value.trim(),
        message: document.getElementById('contactMessage').value.trim(),
        // Honeypot: hidden from people, tempting to bots.
        website: document.getElementById('contactWebsite').value,
      };

      if (!payload.name || !payload.email || !payload.message) {
        show('danger', 'Please fill in your name, email and message.');
        return;
      }

      button.disabled = true;
      const originalLabel = button.textContent;
      button.textContent = 'Sending...';

      try {
        const res = await fetch(`${API_BASE}/api/contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));

        if (!res.ok) throw new Error(body.error || 'Could not send your message.');

        form.reset();
        show('success', 'Thanks — your message reached us. We will reply by email.');
      } catch (err) {
        // Never leave someone with a message they think was sent.
        show('danger', `${err.message} You can also write to ${CONTACT_EMAIL}.`);
      } finally {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    });
  }

  // Smooth in-page navigation, without breaking the back button.
  function wireAnchors() {
    document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
      anchor.addEventListener('click', (event) => {
        const id = anchor.getAttribute('href').slice(1);
        const target = document.getElementById(id);
        if (!target) return;
        event.preventDefault();
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
        history.replaceState(null, '', `#${id}`);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadPricing();
    wireAnchors();
    renderContactEmail();
    wireContactForm();
    wireReceipt();
    watchStatus();
    offerAndroid();
  });
})();
