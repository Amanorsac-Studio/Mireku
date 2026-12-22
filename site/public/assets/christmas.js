/* =====================================================================
   Christmas 2026. One file dresses every page: snow over the whole page,
   a string of lights under the header, James in his Santa hat as the
   logo and a "Merry Christmas" under it. It also tells the other scripts that it is Christmas
   (window.MIREKU_XMAS), so they play the December overture.

   Everything here stops by itself when the year ends (midnight GMT on
   1 January 2027): after that this file does nothing at all. To end it
   sooner, remove this file's <script> tag from the pages.
   ===================================================================== */
(function () {
  var ENDS = Date.UTC(2027, 0, 1);
  if (Date.now() >= ENDS) return;
  window.MIREKU_XMAS = { song: '/audio/december-overture.mp3', title: 'Hallelujah: A December Overture', starts: Date.UTC(2026, 11, 25), ends: ENDS };
  var body = document.body;
  body.classList.add('xmas-on');

  var logo = document.querySelector('.brand img');
  if (logo) logo.src = '/images/mireku-christmas.webp';      // James in his Santa hat
  var tag = document.querySelector('.brand small');
  if (tag) tag.textContent = 'Merry Christmas';

  var top = document.querySelector('header.top');
  if (top) {
    var lights = document.createElement('div');
    lights.className = 'xmas-lights';
    lights.setAttribute('aria-hidden', 'true');
    top.appendChild(lights);
  }

  // Snow. Skipped for anyone who has asked their device for less motion.
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm) return;
  var sky = document.createElement('div');
  sky.className = 'xmas-sky';
  sky.setAttribute('aria-hidden', 'true');
  var n = window.innerWidth < 700 ? 28 : 60;
  for (var i = 0; i < n; i++) {
    var f = document.createElement('i');
    var size = 3 + Math.random() * 7;
    f.style.left = (Math.random() * 100) + '%';
    f.style.width = f.style.height = size.toFixed(1) + 'px';
    f.style.opacity = (0.35 + Math.random() * 0.6).toFixed(2);
    f.style.animationDuration = (7 + Math.random() * 11).toFixed(1) + 's, ' + (3 + Math.random() * 4).toFixed(1) + 's';
    f.style.animationDelay = (-Math.random() * 18).toFixed(1) + 's, ' + (-Math.random() * 4).toFixed(1) + 's';
    if (size > 8) f.className = 'soft';
    sky.appendChild(f);
  }
  body.appendChild(sky);
})();
