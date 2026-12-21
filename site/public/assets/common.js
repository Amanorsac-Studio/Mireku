/* =====================================================================
   Shared by both pages: one Supabase client, what the studio's catalog
   says about MIREKU, and the road to Paystack.

   Nothing here decides a price. The page asks amanorsac.studio what
   MIREKU costs only so a button can carry a figure; the create-app-
   paystack function reads catalog.json again on the server before it
   charges, and ignores anything a page says about money.
   ===================================================================== */
(function () {
  var C = window.MIREKU;
  var client = null;

  function sb() {
    if (client) return client;
    if (!window.supabase || !window.supabase.createClient) return null;
    client = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY);
    return client;
  }

  /* What the studio says about MIREKU right now: whether it is on sale,
     its platforms, and the local price for Paystack. Both endpoints are
     public and answer any origin. A failure of either reads as "not on
     sale", never as an error a visitor has to understand. */
  /* jamesmireku.com/?preview=sale shows the page as it will look on sale,
     with the planned price, so the team can check it before launch. Nothing
     can be bought through it: the buy button only says it is a preview. */
  var PREVIEW = /[?&]preview=sale\b/.test(location.search);
  var PREVIEW_PRICE = { display: '$119', list: '$199', note: 'Mobile money, bank transfer or a local card.' };

  function dollars(cents) { var d = cents / 100; return '$' + (d % 1 ? d.toFixed(2) : String(d)); }

  var offerPromise = null;
  function offer() {
    if (offerPromise) return offerPromise;
    if (PREVIEW) {
      offerPromise = Promise.resolve({ app: null, onSale: true, platforms: [], version: null, price: PREVIEW_PRICE, preview: true });
      var flag = document.createElement('p');
      flag.textContent = 'Preview of the on-sale page. Nothing can be bought here.';
      flag.style.cssText = 'margin:0;padding:8px 16px;text-align:center;font:600 13px Inter,sans-serif;background:#d9a441;color:#1a1206';
      document.body.insertBefore(flag, document.body.firstChild);
      return offerPromise;
    }
    var cat = fetch(C.STUDIO + '/api/catalog', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (c) { return (c && c.apps && c.apps[C.APP]) || null; })
      .catch(function () { return null; });
    var pay = fetch(C.STUDIO + '/api/pay-options?app=' + encodeURIComponent(C.APP), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
    offerPromise = Promise.all([cat, pay]).then(function (x) {
      var app = x[0], p = x[1] && x[1].paystack;
      var onSale = !!(C.SELLING && app && app.status === 'available' && !app.free && app.price_cents > 0 && p && p.amount > 0);
      return {
        app: app,
        onSale: onSale,
        platforms: (app && app.platforms) || [],
        version: (app && app.version) || null,
        // The site speaks in dollars; Paystack shows the cedi amount at checkout.
        price: onSale ? { display: dollars(app.price_cents),
                          list: app.list_price_cents > app.price_cents ? dollars(app.list_price_cents) : '',
                          note: p.note } : null
      };
    });
    return offerPromise;
  }

  /* Send a signed-in buyer to Paystack. Paystack returns them to
     <this site>/mireku?purchased=1, which forwards to the account page,
     where the key appears once Paystack's webhook has recorded the sale. */
  /* A discount code typed beside the buy button. Tidied the way the server
     tidies it; kept for this tab so it survives the trip through sign-in.
     The page only carries it: create-app-paystack looks the code up and
     works out the price itself, and says so if the code is no good. */
  function cleanCode(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40); }
  function rememberCode(v) { try { v ? sessionStorage.setItem('mireku.code', v) : sessionStorage.removeItem('mireku.code'); } catch (e) {} }
  function rememberedCode() { try { return cleanCode(sessionStorage.getItem('mireku.code')); } catch (e) { return ''; } }
  /* A link from an email can carry the code (?code=MIREKU30), so nobody has
     to type it: it lands in the code box, where they can see and change it. */
  try { var linked = cleanCode(new URLSearchParams(location.search).get('code')); if (linked) rememberCode(linked); } catch (e) {}

  function checkout(code) {
    code = cleanCode(code);
    if (PREVIEW) return Promise.reject(new Error('This is a preview, so nothing was charged.' + (code ? ' The code ' + code + ' would be checked at this point.' : '')));
    rememberCode(code);
    // The Christmas code is switched on in the database at midnight GMT on
    // 25 December. Before then, say when it starts rather than "no such code".
    if (code === 'MIREKU30' && Date.now() < Date.UTC(2026, 11, 25)) {
      return Promise.reject(new Error('MIREKU30 starts on Christmas Day, 25 December. Come back then and it takes $30 off, or clear the code box to buy today at the full price.'));
    }
    var s = sb();
    if (!s) return Promise.reject(new Error('The page did not finish loading. Refresh and try again.'));
    return s.auth.getSession().then(function (r) {
      var session = r.data && r.data.session;
      if (!session) { location.href = '/account?buy=1'; return { redirected: true }; }
      return fetch(C.SUPABASE_URL + '/functions/v1/create-app-paystack', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: C.SUPABASE_KEY,
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify(code ? { app: C.APP, code: code } : { app: C.APP })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (out) {
          if (out.already_owned) { location.href = '/account'; return { redirected: true }; }
          if (!res.ok || !out.url) throw new Error(out.error || 'The checkout could not be opened. Try again shortly.');
          location.href = out.url;
          return { redirected: true };
        });
      });
    });
  }

  window.Mireku = { sb: sb, offer: offer, checkout: checkout, cleanCode: cleanCode, rememberedCode: rememberedCode };
})();
