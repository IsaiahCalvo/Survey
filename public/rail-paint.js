/* The rails on the very first frame (KAL-999, owner 2026-12-24: "almost like no
   loading should be required. They should just naturally be that instant, built
   into the app").

   The app's code takes a moment to load, and the rails, the tab strip and the
   tool bar came with it. This file draws them before that code runs: each time
   they stand on screen it keeps a drawing of them on this device (icons, words,
   places and colours, never a page), and at the next start, or while a document
   opens, it paints that drawing in the same spots. The frame the real ones come
   up in, the drawing goes. It takes no clicks and no focus: a press goes to the
   real thing under it, and the drawing goes with that press.

   One file for all three apps. Survey holds the source; Walkthru and Plot carry
   it byte for byte (docs/suite/SUITE-RULES.md, "Show the frame at once"). What
   differs is in the tag: data-app, and data-regions, a JSON list of
     { page, name, at, only?, foot?, skip?, mute?, live?, bars?, busy? }
   page  the screen it belongs to ("home", "doc")
   at    a CSS selector for the real thing
   only  true on the one that tells which screen is up
   foot  a CSS selector for the parts that hang from its bottom edge
   skip  a CSS selector for parts drawn empty (an open panel's list)
   mute  true to leave out its words (a page number, a zoom)
   live  a CSS selector for what tells how things stand now (the save state):
         its words are drawn as a grey bar, its dot is left out. "Synced" from
         last time is not known to be true at this start
   bars  true for a list: every word is drawn as a grey bar of its size, and no
         word of it is kept on the device
   busy  a CSS selector that is on the page while the app still fills this
         part: the drawing stays over it until then
   A page is drawn at start when <html data-boot-page> names it: set that in a
   script before this one. While the app runs, window.railPaint.show("doc")
   draws it (show("doc", true) hides what stands behind until then), hide() takes it away and forget() empties the store (sign-out). */
(function () {
  'use strict';
  var tag = document.currentScript;
  if (!tag) return;
  var root = document.documentElement;
  var app = tag.getAttribute('data-app') || 'app';
  var regions = [];
  try { regions = JSON.parse(tag.getAttribute('data-regions') || '[]'); } catch (e) { return; }
  var PREFIX = 'kalvoe.railPaint.v1:' + app + ':';
  var SVG = 'http://www.w3.org/2000/svg';
  var SHAPES = { svg: 1, g: 1, path: 1, line: 1, polyline: 1, polygon: 1, rect: 1, circle: 1, ellipse: 1, text: 1 };
  var GEOMETRY = ['d', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'transform', 'viewBox', 'pathLength', 'font-size', 'text-anchor'];
  var INK = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'opacity'];
  var MOST_ITEMS = 400;
  var MOST_CHARS = 250000;
  // A slow line can take most of a minute to bring the app's code. An error, a
  // sign-in or a press takes the drawing away long before this.
  var LONGEST_SHOW = 60000;
  // A sign-in took the screen's place: the rails are not what comes next.
  var SIGN_IN = 'input[type="password"], input[type="email"]';
  // An error took the screen's place, or a part of it: nothing drawn stands over it.
  var TROUBLE = '[role="alert"]';
  // Another screen may flash by before the one this start leads to.
  var PASSING = 1500;
  // A real region that is there but still filling: the drawing covers it this long at most.
  var FILLING = 600;

  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function theme() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }
  function keyOf(page) { return PREFIX + page + ':' + theme(); }
  // A phone has its own layouts, and its app its own launch screen.
  function phone() {
    var w = window.screen.width, h = window.screen.height, short = Math.min(w, h);
    if (short >= 600) return false;
    if (window.matchMedia('(pointer: coarse), (hover: none)').matches) return true;
    // A mouse on a phone is its main pointer: a long touch screen is still a phone.
    return Math.max(w, h) / short >= 1.8 && window.matchMedia('(any-pointer: coarse)').matches;
  }
  function desk() { return !phone() && window.innerWidth >= 768; }
  // rgba(0, 0, 0, 0) is clear; rgb(139, 101, 0) is Survey's gold.
  function clear(color) { return !color || color === 'transparent' || /^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(color); }
  function round(n) { return Math.round(n * 100) / 100; }

  /* ---------- keep: from the real thing to a drawing ---------- */

  function shapeOf(el, plain) {
    var name = el.tagName.toLowerCase();
    if (!SHAPES[name]) return null;
    var out = { t: name, a: {} };
    GEOMETRY.forEach(function (each) { if (el.hasAttribute(each)) out.a[each] = el.getAttribute(each); });
    // A symbol's own colours are written on it; anything else reads as drawn.
    var look = plain ? null : window.getComputedStyle(el);
    INK.forEach(function (each) {
      var value = look ? look.getPropertyValue(each) : el.getAttribute(each);
      if (value) out.a[each] = value;
    });
    if (name === 'text') out.w = el.textContent.slice(0, 40);
    var kids = [];
    for (var i = 0; i < el.children.length; i += 1) {
      var kid = shapeOf(el.children[i], plain);
      if (kid) kids.push(kid);
    }
    if (kids.length) out.k = kids;
    return out;
  }

  function iconOf(svg) {
    var use = svg.querySelector('use');
    var made = shapeOf(svg, false);
    if (use) {
      var id = (use.getAttribute('href') || '').replace(/^.*#/, '');
      var symbol = id && document.getElementById(id);
      if (!symbol) return null;
      made.k = [];
      if (symbol.hasAttribute('viewBox')) made.a.viewBox = symbol.getAttribute('viewBox');
      for (var i = 0; i < symbol.children.length; i += 1) {
        var kid = shapeOf(symbol.children[i], true);
        if (kid) made.k.push(kid);
      }
      INK.forEach(function (each) { if (symbol.hasAttribute(each)) made.a[each] = symbol.getAttribute(each); });
    }
    return made;
  }

  /* Where a thing hangs: a rail's foot from the bottom, the right part of a bar
     from the right, its middle from the middle. So a window of another size
     still gets every thing in its spot. */
  function placeOf(box, frame, low) {
    var x = box.left - frame.left;
    var wide = frame.width > 400;
    var mid = x + box.width / 2;
    var side = !wide || mid < frame.width / 3 ? 'l' : mid > (frame.width * 2) / 3 ? 'r' : 'c';
    return {
      x: round(side === 'l' ? x : side === 'r' ? frame.right - box.right : x - frame.width / 2),
      y: round(low ? frame.bottom - box.bottom : box.top - frame.top),
      w: round(box.width),
      h: round(box.height),
      s: side,
      b: low ? 1 : 0
    };
  }

  function busy(region) { return Boolean(region.busy && document.querySelector(region.busy)); }

  function fillBehind(el) {
    for (var at = el; at; at = at.parentElement) {
      var color = window.getComputedStyle(at).backgroundColor;
      if (!clear(color)) return color;
    }
    return '';
  }

  // A document in a tab behind stays in the page, its parts empty or far off
  // screen: the part that counts is the one a person can see.
  function elOf(region) {
    var all = document.querySelectorAll(region.at);
    for (var i = 0; i < all.length; i += 1) {
      var box = all[i].getBoundingClientRect();
      if (box.width >= 8 && box.height >= 8 && box.right > 0 && box.bottom > 0) return all[i];
    }
    return all[0] || null;
  }

  function drawingOf(region) {
    var el = elOf(region);
    if (!el) return null;
    var frame = el.getBoundingClientRect();
    if (frame.width < 8 || frame.height < 8) return null;
    var items = [];
    var feet = region.foot ? Array.prototype.slice.call(el.querySelectorAll(region.foot)) : [];
    function live(node) { return Boolean(region.live && (node.nodeType === 1 ? node : node.parentElement).closest(region.live)); }
    function low(node) { return feet.some(function (foot) { return foot.contains(node); }); }
    function inside(box) {
      return box.width > 0 && box.height > 0 && box.left >= frame.left - 1 && box.right <= frame.right + 1 && box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
    }
    // A list's words go in as grey bars: its look, never what it says.
    function bar(line, color, dim, node) {
      var high = Math.min(10, line.height);
      var top = line.top + (line.height - high) / 2;
      var made = placeOf({ left: line.left, right: line.right, top: top, bottom: top + high, width: line.width, height: high }, frame, low(node));
      made.k = 'b';
      made.c = color;
      made.r = '3px';
      made.o = round(dim * 0.18);
      items.push(made);
    }
    function write(words, line, ink, color, dim, node, cut) {
      if (region.bars || live(node)) { bar(line, color, dim, node); return; }
      var word = placeOf(line, frame, low(node));
      word.k = 'w';
      word.v = words.slice(0, 120);
      word.f = [ink.fontStyle, ink.fontWeight, ink.fontSize + '/' + round(line.height) + 'px', ink.fontFamily].join(' ');
      word.c = color;
      if (cut) word.cut = 1;
      if (ink.letterSpacing !== 'normal') word.l = ink.letterSpacing;
      if (ink.textTransform !== 'none') word.u = ink.textTransform;
      if (dim < 1) word.o = dim;
      items.push(word);
    }
    function clipOf(at) {
      for (; at && at !== el; at = at.parentElement) if (/hidden|clip|auto|scroll/.test(window.getComputedStyle(at).overflowX)) return at.getBoundingClientRect();
      return null;
    }
    // An empty box's hint ("Search documents"). What someone typed is never kept.
    function hint(box, look, node, dim) {
      var left = box.left + parseFloat(look.borderLeftWidth) + parseFloat(look.paddingLeft);
      var right = box.right - parseFloat(look.borderRightWidth) - parseFloat(look.paddingRight);
      var size = Math.round(parseFloat(look.fontSize) * 1.4);
      var top = box.top + (box.height - size) / 2;
      var line = { left: left, right: right, top: top, bottom: top + size, width: right - left, height: size };
      if (line.width > 8 && inside(line)) write(node.placeholder, line, look, window.getComputedStyle(node, '::placeholder').color, dim, node, true);
    }
    function walk(node, dim) {
      if (items.length >= MOST_ITEMS) return;
      if (node.nodeType === 3) {
        if (region.mute) return;
        var words = node.data.replace(/\s+/g, ' ').trim();
        if (!words) return;
        var range = document.createRange();
        range.setStart(node, node.data.search(/\S/));
        range.setEnd(node, node.data.replace(/\s+$/, '').length);
        var line = range.getBoundingClientRect();
        var own = node.parentElement.getBoundingClientRect();
        var cut = line.width > own.width + 1 && own.width > 0;
        if (cut) line = { left: own.left, right: own.right, top: line.top, bottom: line.bottom, width: own.width, height: line.height };
        // A long name in a tab: the box that cuts it stands further out.
        var clip = clipOf(node.parentElement);
        if (clip && line.right > clip.right + 1) {
          cut = true;
          line = { left: line.left, right: clip.right, top: line.top, bottom: line.bottom, width: clip.right - line.left, height: line.height };
        }
        if (!inside(line)) return;
        var ink = window.getComputedStyle(node.parentElement);
        write(words, line, ink, ink.color, dim, node, cut);
        return;
      }
      if (node.nodeType !== 1) return;
      if (live(node) && !node.textContent.trim()) return;
      var look = window.getComputedStyle(node);
      if (look.display === 'none' || look.visibility === 'hidden') return;
      dim = round(dim * Number(look.opacity));
      if (dim <= 0) return;
      var box = node.getBoundingClientRect();
      // Rows scrolled out of sight draw nothing. Asking after each thing in
      // them makes the browser lay every one out: seconds, on a long list.
      if (box.width > 0 && box.height > 0 && (box.bottom <= frame.top || box.top >= frame.bottom || box.right <= frame.left || box.left >= frame.right)) return;
      if (node.tagName.toLowerCase() === 'svg') {
        if (!inside(box)) return;
        var icon = iconOf(node);
        if (!icon) return;
        var glyph = placeOf(box, frame, low(node));
        glyph.k = 'i';
        glyph.v = icon;
        glyph.c = look.color;
        if (look.transform !== 'none') glyph.t = look.transform;
        if (dim < 1) glyph.o = dim;
        items.push(glyph);
        return;
      }
      // The fill under a resting mouse is not how the control looks at a start.
      var passing = node !== el && node.matches(':hover, :active') && !node.matches('[aria-pressed="true"], [aria-selected="true"], [aria-current]:not([aria-current="false"])');
      var fill = node === el || passing || clear(look.backgroundColor) ? '' : look.backgroundColor;
      var edges = ['Top', 'Right', 'Bottom', 'Left'].map(function (each) {
        var size = parseFloat(look['border' + each + 'Width']) || 0;
        var color = look['border' + each + 'Color'];
        return size > 0 && look['border' + each + 'Style'] !== 'none' && !clear(color) ? size + 'px solid ' + color : '';
      });
      if ((fill || edges.join('') || look.boxShadow !== 'none') && (node === el || inside(box))) {
        var plate = placeOf(box, frame, low(node));
        plate.k = 'b';
        if (fill) plate.c = fill;
        // An icon cut from a filled box by a picture.
        var mask = look.maskImage || look.webkitMaskImage;
        if (mask && mask !== 'none') plate.m = [mask, look.maskSize || look.webkitMaskSize, look.maskPosition || look.webkitMaskPosition];
        if (edges.join('')) plate.e = edges;
        if (look.boxShadow !== 'none' && !passing) plate.d = look.boxShadow;
        if (look.borderTopLeftRadius !== '0px') plate.r = look.borderTopLeftRadius;
        if (dim < 1) plate.o = dim;
        if (node === el) plate.all = 1;
        items.push(plate);
      }
      if (region.skip && node !== el && node.matches(region.skip)) return;
      if (!region.mute && node.placeholder && node.tagName === 'INPUT') hint(box, look, node, dim);
      // What is set over its neighbours (an icon in a search box) is painted after them.
      var over = [];
      for (var i = 0; i < node.childNodes.length; i += 1) {
        var kid = node.childNodes[i];
        if (kid.nodeType === 1 && window.getComputedStyle(kid).position !== 'static') over.push(kid);
        else walk(kid, dim);
      }
      over.forEach(function (kid) { walk(kid, dim); });
    }
    walk(el, 1);
    return {
      name: region.name,
      fill: fillBehind(el),
      // Which edges of the window it stands against, and how far from them.
      l: round(frame.left),
      t: round(frame.top),
      w: round(frame.width),
      h: round(frame.height),
      r: round(window.innerWidth - frame.right),
      b: round(window.innerHeight - frame.bottom),
      n: region.bars ? 0 : countOf(el, region),
      bars: region.bars ? 1 : 0,
      items: items
    };
  }

  function countOf(el, region) {
    var icons = Array.prototype.slice.call(el.querySelectorAll('svg, img'));
    return region.skip ? icons.filter(function (icon) { return !icon.closest(region.skip); }).length : icons.length;
  }

  function moving(el) {
    try {
      return el.getAnimations({ subtree: true }).some(function (each) { return each.playState === 'running' && each.effect.getComputedTiming().endTime !== Infinity; });
    } catch (e) { return false; }
  }

  function regionsOf(page) { return regions.filter(function (each) { return each.page === page; }); }

  function liveOf(region) {
    var el = elOf(region);
    if (!el) return null;
    var box = el.getBoundingClientRect();
    // A list may be empty and still be there, and a part with a busy mark says itself when it is filled.
    return box.width >= 8 && box.height >= 8 && (region.bars || (region.busy && !region.only) || countOf(el, region) > 0) ? el : null;
  }

  function keep(page) {
    var box = store();
    if (!box || shown || !desk() || inTrouble() || document.querySelector('[aria-modal="true"]')) return false;
    var made = [];
    try {
      // Half filled is not how it looks.
      if (regionsOf(page).some(busy)) return false;
      // Its own rail is not up, as on a screen that says a document can't open: the good drawing stays.
      if (!regionsOf(page).some(function (each) { return each.only && liveOf(each); })) return false;
      regionsOf(page).forEach(function (region) {
        if (!liveOf(region)) return;
        var drawing = drawingOf(region);
        if (drawing && drawing.items.length) made.push(drawing);
      });
      if (!made.length) return false;
      var text = JSON.stringify({ regions: made });
      // A very long list goes without its bars: the rails come first.
      if (text.length > MOST_CHARS) text = JSON.stringify({ regions: made.filter(function (each) { return !each.bars; }) });
      if (text.length > MOST_CHARS) return false;
      box.setItem(keyOf(page), text);
      return true;
    } catch (e) { return false; }
  }

  /* ---------- show: from a drawing to the screen ---------- */

  function buildShape(shape, depth) {
    if (!shape || !SHAPES[shape.t] || depth > 8) return null;
    var el = document.createElementNS(SVG, shape.t);
    var attrs = shape.a || {};
    GEOMETRY.concat(INK).forEach(function (each) { if (typeof attrs[each] === 'string') el.setAttribute(each, attrs[each]); });
    if (shape.t === 'text' && typeof shape.w === 'string') el.textContent = shape.w;
    (shape.k || []).forEach(function (kid) {
      var made = buildShape(kid, depth + 1);
      if (made) el.appendChild(made);
    });
    return el;
  }

  function buildItem(item, frame) {
    var el = document.createElement('span');
    var look = el.style;
    look.position = 'absolute';
    look.boxSizing = 'border-box';
    look.display = 'block';
    look.width = item.all ? '100%' : item.w + 'px';
    look.height = item.all ? '100%' : item.h + 'px';
    if (item.s === 'r') look.right = item.x + 'px';
    else look.left = item.s === 'c' ? 'calc(50% + ' + item.x + 'px)' : item.x + 'px';
    if (item.b) look.bottom = item.y + 'px';
    else look.top = item.y + 'px';
    if (item.o) look.opacity = String(item.o);
    if (item.k === 'w') {
      look.font = item.f;
      look.color = item.c;
      if (item.l) look.letterSpacing = item.l;
      if (item.u) look.textTransform = item.u;
      look.whiteSpace = 'nowrap';
      if (item.cut) { look.overflow = 'hidden'; look.textOverflow = 'ellipsis'; }
      el.textContent = item.v;
    } else if (item.k === 'i') {
      look.color = item.c;
      var icon = buildShape(item.v, 0);
      if (!icon) return null;
      icon.setAttribute('width', '100%');
      icon.setAttribute('height', '100%');
      icon.style.display = 'block';
      if (item.t) icon.style.transform = item.t;
      el.appendChild(icon);
    } else {
      if (item.c) look.backgroundColor = item.c;
      if (item.m) {
        look.webkitMaskImage = look.maskImage = item.m[0];
        look.webkitMaskSize = look.maskSize = item.m[1];
        look.webkitMaskPosition = look.maskPosition = item.m[2];
        look.webkitMaskRepeat = look.maskRepeat = 'no-repeat';
      }
      if (item.d) look.boxShadow = item.d;
      if (item.r) look.borderRadius = item.r;
      (item.e || []).forEach(function (edge, i) { if (edge) look['border' + ['Top', 'Right', 'Bottom', 'Left'][i]] = edge; });
    }
    // A shorter window: what no longer fits above the foot stays off, as in a rail that scrolls.
    if (!item.b && !item.all && frame.room && item.y + item.h > frame.room) return null;
    return el;
  }

  function buildRegion(drawing) {
    var el = document.createElement('div');
    var look = el.style;
    var tall = drawing.h > 200;
    var wide = drawing.w > 400;
    look.position = 'absolute';
    look.overflow = 'hidden';
    look.backgroundColor = drawing.fill;
    if (tall) { look.top = drawing.t + 'px'; look.bottom = drawing.b + 'px'; } else { look.top = drawing.t + 'px'; look.height = drawing.h + 'px'; }
    if (wide) { look.left = drawing.l + 'px'; look.right = drawing.r + 'px'; } else if (drawing.l > drawing.r) { look.right = drawing.r + 'px'; look.width = drawing.w + 'px'; } else { look.left = drawing.l + 'px'; look.width = drawing.w + 'px'; }
    el.setAttribute('data-rail-paint-region', drawing.name);
    var now = window.innerHeight - drawing.t - drawing.b;
    var foot = 0;
    drawing.items.forEach(function (item) { if (item.b) foot = Math.max(foot, item.y + item.h); });
    var frame = { room: tall && now < drawing.h ? now - foot : 0 };
    drawing.items.forEach(function (item) {
      var made = buildItem(item, frame);
      if (made) el.appendChild(made);
    });
    return el;
  }

  var shown = null;

  function arrived() {
    shown.boot = false;
    if (shown.ground && shown.ground.parentNode) shown.ground.parentNode.removeChild(shown.ground);
    shown.ground = null;
  }

  function hide() {
    if (!shown) return;
    var was = shown;
    shown = null;
    was.watch.disconnect();
    USED.forEach(function (each) { document.removeEventListener(each, used, true); });
    window.clearInterval(was.beat);
    if (was.el.parentNode) was.el.parentNode.removeChild(was.el);
    // The real ones stand now: keep how they look for next time.
    window.setTimeout(function () { idle(function () { keep(was.page); }); }, 1500);
  }

  // On a slow connection the drawing stands for seconds, and a press on Projects under it opened Projects with
  // Documents still drawn on top. Once a person uses the screen they see the real one, filled or not (KAL-1016).
  var USED = ['pointerdown', 'wheel', 'keydown'];
  function used() {
    if (shown && regionsOf(shown.page).some(function (each) { return each.only && liveOf(each); })) hide();
  }

  function idle(run) { if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 2000 }); else window.setTimeout(run, 0); }

  function inTrouble() {
    return Array.prototype.some.call(document.querySelectorAll(TROUBLE), function (el) {
      var box = el.getBoundingClientRect();
      return box.width >= 8 && box.height >= 8 && el.textContent.trim() !== '' && window.getComputedStyle(el).visibility !== 'hidden';
    });
  }

  /* Runs in the same task as the change that brings a real region in, so there
     is no frame with neither and none with both. */
  function check() {
    if (!shown) return;
    if (inTrouble()) { hide(); return; }
    // A start stays whole until its own screen is up.
    if (shown.whole && regionsOf(shown.page).some(function (each) { return each.only && liveOf(each); })) { shown.whole = false; arrived(); }
    var filling = regionsOf(shown.page).some(busy);
    if (!shown.whole) shown.parts = shown.parts.filter(function (part) {
      var live = liveOf(part.region);
      var now = Date.now();
      if (!live && part.region.busy && !filling) {
        // The page is filled and this part is not on it any more, such as an empty list that has a file now.
        if (!part.gone) part.gone = now;
        if (now - part.gone < FILLING) return true;
        if (part.el.parentNode) part.el.parentNode.removeChild(part.el);
        return false;
      }
      part.gone = 0;
      if (!live || busy(part.region)) return true;
      // The tabs come back after the page has its list: the wait starts then.
      if (!part.since || filling) { part.since = now; part.full = 0; }
      if (countOf(live, part.region) < part.count && now - part.since < FILLING) return true;
      // A tab that is still gliding open is not in its place yet.
      if (!part.full) part.full = now;
      if (moving(live) && now - part.full < FILLING) return true;
      if (part.el.parentNode) part.el.parentNode.removeChild(part.el);
      return false;
    });
    if (!shown.parts.length || Date.now() - shown.at > LONGEST_SHOW) { hide(); return; }
    // At a start the app may land on another screen.
    if (shown.boot && (window.location.pathname !== shown.path || document.querySelector(SIGN_IN))) { hide(); return; }
    if (!shown.boot) return;
    if (!regions.some(function (each) { return each.page !== shown.page && each.only && upNow(each); })) shown.other = 0;
    else if (!shown.other) shown.other = Date.now();
    else if (Date.now() - shown.other > PASSING) hide();
  }

  function read(page) {
    try {
      var box = store();
      var saved = JSON.parse((box && box.getItem(keyOf(page))) || 'null');
      if (saved && Array.isArray(saved.regions)) return saved;
    } catch (e) { /* drawn again next time */ }
    return null;
  }

  /* `cover`: the screen before still stands in the middle, so plain ground hides
     it until the new one is up. */
  function show(page, cover, boot) {
    // The app has got to the screen this start led to.
    if (shown && shown.page === page) { if (cover) shown.boot = false; else arrived(); check(); return true; }
    if (shown) hide();
    if (!desk()) return false;
    var saved = read(page);
    if (!saved) return false;
    var el = document.createElement('div');
    el.setAttribute('data-rail-paint', page);
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;overflow:hidden;contain:strict';
    var parts = [];
    // The tab strip may be up already: the ground starts under it.
    var under = 0;
    try {
      regionsOf(page).forEach(function (region) {
        var live = liveOf(region);
        if (live) {
          var box = live.getBoundingClientRect();
          if (box.top < 2 && box.width > 400) under = Math.max(under, box.bottom);
          return;
        }
        var drawing = saved.regions.filter(function (each) { return each.name === region.name; })[0];
        if (!drawing) return;
        var made = buildRegion(drawing);
        el.appendChild(made);
        parts.push({ region: region, el: made, count: drawing.n || 0, since: 0 });
      });
    } catch (e) { return false; }
    if (!parts.length) return false;
    // A document reopens after Home: the middle stays plain until it is there.
    var ground = null;
    if (cover) {
      ground = document.createElement('div');
      // The suite's ground (SUITE-RULES, "The colours"): what stands round a page in all three apps.
      ground.style.cssText = 'position:absolute;inset:' + under + 'px 0 0;background:' + (theme() === 'light' ? '#f4f4f6' : '#131315');
      el.insertBefore(ground, el.firstChild);
    }
    document.body.appendChild(el);
    shown = { page: page, el: el, ground: ground, parts: parts, at: Date.now(), boot: Boolean(boot), whole: Boolean(cover || boot), path: window.location.pathname, other: 0, watch: new MutationObserver(check), beat: window.setInterval(check, 250) };
    USED.forEach(function (each) { document.addEventListener(each, used, { capture: true, passive: true }); });
    shown.watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'data-boot-page'] });
    return true;
  }

  function forget() {
    var box = store();
    if (!box) return;
    try {
      Object.keys(box).forEach(function (key) { if (key.indexOf(PREFIX) === 0) box.removeItem(key); });
    } catch (e) { /* nothing kept */ }
  }

  // There and on top: an app may keep Home standing behind an open document.
  function upNow(region) {
    var el = liveOf(region);
    if (!el) return false;
    var box = el.getBoundingClientRect();
    var top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(top && el.contains(top));
  }

  function pageNow() {
    var found = null;
    regions.forEach(function (each) { if (each.only && !found && upNow(each)) found = each.page; });
    return found;
  }

  window.railPaint = { show: function (page, cover) { return show(page, Boolean(cover)); }, hide: hide, forget: forget, keep: keep };

  function keepNow() { if (document.visibilityState === 'hidden') { var page = pageNow(); if (page) keep(page); } }
  document.addEventListener('visibilitychange', keepNow);
  window.addEventListener('pagehide', function () { var page = pageNow(); if (page) keep(page); });

  /* This runs in the page's head, so the drawing goes in the moment there is a
     body to hold it: in the first frame, never after it. */
  function start() {
    var page = root.getAttribute('data-boot-page');
    if (page) show(page, page !== 'home', true);
  }
  if (document.body) start();
  else {
    var body = new MutationObserver(function () { if (document.body) { body.disconnect(); start(); } });
    body.observe(root, { childList: true });
  }

  // First time on this device: keep each screen once it stands.
  var left = regions.filter(function (each) { return each.only; }).map(function (each) { return each.page; });
  var settle = window.setInterval(function () {
    if (shown || document.visibilityState === 'hidden') return;
    var now = pageNow();
    if (now && left.indexOf(now) >= 0 && keep(now)) left.splice(left.indexOf(now), 1);
    if (!left.length) window.clearInterval(settle);
  }, 2000);
})();
