(function () {
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tabbed showcase: click or arrow keys pick a tab; while the block is on
  // screen and nobody has touched it, the active tab's bar fills and the next
  // tab follows. Reduced motion keeps it still.
  var shows = document.querySelectorAll('[data-show]');
  Array.prototype.forEach.call(shows, function (show) {
    var items = show.querySelectorAll('.show-item');
    var tabs = show.querySelectorAll('.show-tab');
    var panes = show.querySelectorAll('.show-pane');
    var cur = 0;
    function pick(n, focus) {
      cur = (n + tabs.length) % tabs.length;
      for (var i = 0; i < tabs.length; i++) {
        var on = i === cur;
        items[i].classList.toggle('on', on);
        tabs[i].setAttribute('aria-selected', String(on));
        tabs[i].tabIndex = on ? 0 : -1;
        panes[i].classList.toggle('on', on);
      }
      if (focus) tabs[cur].focus();
    }
    function stop() { show.classList.remove('auto'); }
    Array.prototype.forEach.call(tabs, function (t, i) {
      t.addEventListener('click', function () { stop(); pick(i); });
      t.addEventListener('keydown', function (e) {
        var k = e.key, n = null;
        if (k === 'ArrowDown' || k === 'ArrowRight') n = cur + 1;
        else if (k === 'ArrowUp' || k === 'ArrowLeft') n = cur - 1;
        else if (k === 'Home') n = 0;
        else if (k === 'End') n = tabs.length - 1;
        if (n === null) return;
        e.preventDefault(); stop(); pick(n, true);
      });
    });
    if (reduce || !('IntersectionObserver' in window)) return;
    show.classList.add('auto', 'paused');
    show.addEventListener('animationend', function (e) {
      if (e.animationName === 'show-fill' && show.classList.contains('auto')) pick(cur + 1);
    });
    // A mouse resting on the block holds the current tab.
    var seen = false;
    function sync() { show.classList.toggle('paused', !seen || show.classList.contains('hold')); }
    show.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { show.classList.add('hold'); sync(); } });
    show.addEventListener('pointerleave', function () { show.classList.remove('hold'); sync(); });
    new IntersectionObserver(function (es) { seen = es[0].isIntersecting; sync(); }, { threshold: 0.35 }).observe(show);
  });

  // Blocks below the first screen rise in once as they scroll into view.
  // Anything already on screen when the page opens is left alone, so nothing
  // blinks on load.
  if (!reduce && 'IntersectionObserver' in window) {
    var sel = '.sec .head, .show, .tools-copy, .toolgrid > div, .picks > a, .trust > *, .plans > .plan, .feat-grid > *, .grid6 > div, .dev-rows article, .steps li, .vs article, .tbl, .faq details, .cta-band, .devs > figure';
    var els = document.querySelectorAll(sel);
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        var t = e.target;
        t.classList.add('in');
        io.unobserve(t);
        // Drop the stagger once it has played, so hovers are not delayed.
        setTimeout(function () { t.style.transitionDelay = ''; }, 1100);
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    var vh = window.innerHeight;
    Array.prototype.forEach.call(els, function (el) {
      if (el.getBoundingClientRect().top < vh) return;
      var sibs = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.style.transitionDelay = Math.min(sibs, 5) * 60 + 'ms';
      el.classList.add('rv');
      io.observe(el);
    });
  }


  // Monthly / yearly switch: the white pill slides to the picked side and
  // every price with a yearly form blurs out and back in with the new words.
  var bills = document.querySelectorAll('.bill');
  Array.prototype.forEach.call(bills, function (bill) {
    var pill = bill.querySelector('.bill-pill');
    var btns = bill.querySelectorAll('button[data-bill]');
    var scope = bill.parentElement;
    function place() {
      var on = bill.querySelector('button[aria-pressed="true"]');
      if (!on || !pill) return;
      pill.style.width = on.offsetWidth + 'px';
      pill.style.transform = 'translateX(' + (on.offsetLeft - 4) + 'px)';
    }
    function set(mode) {
      Array.prototype.forEach.call(btns, function (b) { b.setAttribute('aria-pressed', String(b.dataset.bill === mode)); });
      place();
      var els = scope.querySelectorAll('.swap[data-' + mode + ']');
      Array.prototype.forEach.call(els, function (el) {
        var next = el.getAttribute('data-' + mode);
        if (el.textContent === next) return;
        if (reduce) { el.textContent = next; return; }
        el.classList.add('out');
        setTimeout(function () { el.textContent = next; el.classList.remove('out'); }, 150);
      });
    }
    Array.prototype.forEach.call(btns, function (b) { b.addEventListener('click', function () { set(b.dataset.bill); }); });
    place();
    window.addEventListener('resize', place);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  });

  // The hero demo only plays while it is on screen.
  var stage = document.querySelector('.stage');
  if (stage && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { stage.classList.toggle('paused', !es[0].isIntersecting); }).observe(stage);
  }

})();
