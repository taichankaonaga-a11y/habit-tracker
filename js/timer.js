(function (global) {
  'use strict';

  // ── Utility: safe localStorage wrappers ──────────────────────────────────
  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* no-op */ }
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* no-op */ }
  }

  // ── HabitTimer.format(sec) ────────────────────────────────────────────────
  function format(sec) {
    var s = Math.max(0, Math.floor(sec));
    var hours   = Math.floor(s / 3600);
    var minutes = Math.floor((s % 3600) / 60);
    var seconds = s % 60;

    var mm = String(minutes).padStart(2, '0');
    var ss = String(seconds).padStart(2, '0');

    if (hours > 0) {
      return hours + ':' + mm + ':' + ss;
    }
    return mm + ':' + ss;
  }

  // ── HabitTimer.create(storageKey) ─────────────────────────────────────────
  function create(storageKey) {
    var key = storageKey || 'habit_timer_start';
    var intervalId = null;
    var tickCallback = null;

    function getElapsedSec() {
      var stored = lsGet(key);
      if (!stored) return 0;
      var start = parseInt(stored, 10);
      if (isNaN(start)) return 0;
      return Math.max(0, Math.floor((Date.now() - start) / 1000));
    }

    function isRunning() {
      return lsGet(key) !== null;
    }

    function onTick(cb) {
      tickCallback = (typeof cb === 'function') ? cb : null;
    }

    function _startInterval() {
      if (intervalId !== null) return; // already ticking
      intervalId = setInterval(function () {
        if (typeof tickCallback === 'function') {
          tickCallback(getElapsedSec());
        }
      }, 1000);
    }

    function _stopInterval() {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }

    function start() {
      lsSet(key, String(Date.now()));
      _startInterval();
    }

    function stop() {
      var elapsed = getElapsedSec();
      lsRemove(key);
      _stopInterval();
      return elapsed;
    }

    function cancel() {
      lsRemove(key);
      _stopInterval();
    }

    function resume() {
      var stored = lsGet(key);
      if (!stored) return;
      var start = parseInt(stored, 10);
      if (isNaN(start)) return;
      // Start timestamp is already in localStorage; just restart the interval
      _startInterval();
    }

    return {
      start: start,
      stop: stop,
      cancel: cancel,
      isRunning: isRunning,
      getElapsedSec: getElapsedSec,
      onTick: onTick,
      resume: resume
    };
  }

  // ── Public API ─────────────────────────────────────────────────────────────
  global.HabitTimer = {
    create: create,
    format: format
  };

}(typeof window !== 'undefined' ? window : this));
