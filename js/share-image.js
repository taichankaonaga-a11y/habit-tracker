(function (global) {
  'use strict';

  var CANVAS_SIZE = 1080;
  var FONT_STACK = "'Hiragino Sans', 'Yu Gothic', 'Noto Sans JP', sans-serif";

  // ── Helpers ──────────────────────────────────────────────────────────────

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * Measure text width with a given font string on an offscreen canvas.
   * Reuse the generating canvas ctx when available to avoid extra allocation.
   */
  function measureWidth(ctx, text, font) {
    var prev = ctx.font;
    ctx.font = font;
    var w = ctx.measureText(text).width;
    ctx.font = prev;
    return w;
  }

  // ── ShareImage.generate(opts) ─────────────────────────────────────────────

  function generate(opts) {
    opts = opts || {};

    var dayCount  = (opts.dayCount  != null) ? opts.dayCount  : 0;
    var habitName = (opts.habitName != null) ? String(opts.habitName) : '';
    var dateLabel = (opts.dateLabel != null) ? String(opts.dateLabel) : '';
    var items     = Array.isArray(opts.items) ? opts.items : [];
    var ownerName = (opts.ownerName != null) ? String(opts.ownerName) : '';

    var canvas = document.createElement('canvas');
    canvas.width  = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    var ctx = canvas.getContext('2d');

    // ── Background gradient ──────────────────────────────────────────────
    var bgGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_SIZE);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // ── Accent bar (top, ~16px) ──────────────────────────────────────────
    var accentGrad = ctx.createLinearGradient(0, 0, CANVAS_SIZE, 0);
    accentGrad.addColorStop(0, '#f97316');
    accentGrad.addColorStop(1, '#ec4899');
    ctx.fillStyle = accentGrad;
    ctx.fillRect(0, 0, CANVAS_SIZE, 16);

    // ── dateLabel (y ≈ 150) ──────────────────────────────────────────────
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle    = '#94a3b8';
    ctx.font         = '36px ' + FONT_STACK;
    ctx.fillText(dateLabel, CANVAS_SIZE / 2, 150);

    // ── habitName (y ≈ 240, auto-shrink if > 900px wide) ────────────────
    var habitFontSize = 64;
    var habitFont = 'bold ' + habitFontSize + 'px ' + FONT_STACK;
    var habitWidth = measureWidth(ctx, habitName, habitFont);

    if (habitWidth > 900) {
      // Scale down proportionally
      habitFontSize = Math.floor(habitFontSize * (900 / habitWidth));
      habitFontSize = clamp(habitFontSize, 20, 64);
      habitFont = 'bold ' + habitFontSize + 'px ' + FONT_STACK;
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font      = habitFont;
    ctx.fillText(habitName, CANVAS_SIZE / 2, 240);

    // ── dayCount + 「日目」 centered block (y ≈ 500) ──────────────────────
    var bigNumFont  = 'bold 280px ' + FONT_STACK;
    var suffixFont  = 'bold 72px ' + FONT_STACK;
    var dayStr      = String(dayCount);
    var suffixStr   = '日目';

    var numWidth    = measureWidth(ctx, dayStr, bigNumFont);
    var suffixWidth = measureWidth(ctx, suffixStr, suffixFont);
    var totalWidth  = numWidth + suffixWidth;

    var blockLeft   = (CANVAS_SIZE - totalWidth) / 2;
    var centerY     = 470;

    // Draw dayCount number with gradient fill
    var numGrad = ctx.createLinearGradient(blockLeft, 0, blockLeft + numWidth, 0);
    numGrad.addColorStop(0, '#f97316');
    numGrad.addColorStop(1, '#ec4899');

    ctx.textAlign    = 'left';
    ctx.textBaseline = 'alphabetic';

    // Calculate a shared baseline so suffix aligns with number
    ctx.font = bigNumFont;
    var bigMetrics    = ctx.measureText(dayStr);
    // Use actualBoundingBoxAscent when available; fallback to approximate
    var bigAscent = bigMetrics.actualBoundingBoxAscent != null
      ? bigMetrics.actualBoundingBoxAscent
      : 280 * 0.75;

    var baseline = centerY - bigAscent / 2 + bigAscent;

    ctx.fillStyle = numGrad;
    ctx.font      = bigNumFont;
    ctx.fillText(dayStr, blockLeft, baseline);

    // suffix 「日目」at same baseline
    ctx.fillStyle = '#f8fafc';
    ctx.font      = suffixFont;
    ctx.fillText(suffixStr, blockLeft + numWidth, baseline);

    // ── Checklist items (y ≈ 660 downward) ──────────────────────────────
    // 最大6行（5件+「他N件」）に収め、フッター(y≈1020)と重ならないようにする
    var maxItems      = 5;
    var displayItems  = items;
    var extraCount    = 0;
    if (items.length > 6) {
      displayItems = items.slice(0, maxItems);
      extraCount   = items.length - maxItems;
    }

    var itemFontSize = 44;
    var lineHeight   = 60;
    var itemFont     = itemFontSize + 'px ' + FONT_STACK;

    // Determine block width from longest line
    var maxLineWidth = 0;
    var allLines = displayItems.map(function (item) {
      var prefix = item.done ? '✓ ' : '○ ';
      var name   = (item.name != null) ? String(item.name) : '';
      var text   = prefix + name;
      var w      = measureWidth(ctx, text, itemFont);
      if (w > maxLineWidth) maxLineWidth = w;
      return { text: text, done: !!item.done };
    });

    if (extraCount > 0) {
      var extraText = '他' + extraCount + '件';
      var w = measureWidth(ctx, extraText, itemFont);
      if (w > maxLineWidth) maxLineWidth = w;
    }

    var blockX   = (CANVAS_SIZE - maxLineWidth) / 2;
    var startY   = 660;

    ctx.textAlign    = 'left';
    ctx.textBaseline = 'middle';
    ctx.font         = itemFont;

    allLines.forEach(function (line, i) {
      var y = startY + i * lineHeight;

      if (line.done) {
        // Prefix in orange
        ctx.fillStyle = '#f97316';
        var prefix    = '✓ ';
        ctx.fillText(prefix, blockX, y);

        // Name in white
        ctx.fillStyle = '#f8fafc';
        var prefixW   = measureWidth(ctx, prefix, itemFont);
        var name      = line.text.slice(prefix.length);
        ctx.fillText(name, blockX + prefixW, y);
      } else {
        // Prefix and name both in muted color
        ctx.fillStyle = '#64748b';
        ctx.fillText(line.text, blockX, y);
      }
    });

    if (extraCount > 0) {
      var extraY    = startY + allLines.length * lineHeight;
      ctx.fillStyle = '#64748b';
      ctx.fillText('他' + extraCount + '件', blockX, extraY);
    }

    // ── Footer: owner (y ≈ 1020) ─────────────────────────────────────────
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle    = '#64748b';
    ctx.font         = '32px ' + FONT_STACK;
    ctx.fillText(ownerName + "'s Habit Tracker", CANVAS_SIZE / 2, 1020);

    return canvas;
  }

  // ── ShareImage.download(canvas, filename) ─────────────────────────────────

  function download(canvas, filename) {
    if (!canvas || typeof canvas.toBlob !== 'function') return;

    var name = filename || 'habit-tracker.png';

    canvas.toBlob(function (blob) {
      if (!blob) return;
      var url = URL.createObjectURL(blob);
      var a   = document.createElement('a');
      a.href     = url;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }, 'image/png');
  }

  // ── Public API ─────────────────────────────────────────────────────────────
  global.ShareImage = {
    generate: generate,
    download: download
  };

}(typeof window !== 'undefined' ? window : this));
