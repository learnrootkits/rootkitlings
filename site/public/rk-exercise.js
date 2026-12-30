// Wires the exercise workspace (file tree -> code pane) and the solution gate (hold to reveal,
// with a lasting per-exercise mark). Loaded on every page; a no-op where these elements are absent.
(function () {
  function wireWorkspace(ws) {
    var files = ws.querySelectorAll('.rk-file');
    var panes = ws.querySelectorAll('.rk-pane');
    function show(name) {
      files.forEach(function (b) { b.classList.toggle('is-active', b.dataset.file === name); });
      panes.forEach(function (p) { p.hidden = p.dataset.file !== name; });
    }
    files.forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.file); }); });
    function fromHash() {
      var el = location.hash && document.getElementById(location.hash.slice(1));
      if (el && el.classList.contains('rk-file')) show(el.dataset.file);
    }
    window.addEventListener('hashchange', fromHash);
    fromHash();
  }

  function wireGate(gate) {
    var hold = gate.querySelector('.rk-hold');
    if (!hold) return;
    var fill = gate.querySelector('.rk-fill');
    var txt = gate.querySelector('.rk-txt');
    var seal = gate.querySelector('.rk-seal');
    var revealed = gate.querySelector('.rk-revealed');
    var KEY = 'rk-solution-' + (gate.dataset.ex || '');
    var DURATION = 950, raf = null, start = 0, done = false, holding = false, keyHeld = false;

    function flip() { seal.hidden = true; revealed.hidden = false; gate.classList.remove('tensing', 'breaking'); }
    function reveal(animate) {
      done = true;
      if (animate) {
        gate.classList.add('breaking');
        if (navigator.vibrate) navigator.vibrate([20, 40, 30]);
        setTimeout(flip, 320);
      } else { flip(); }
      try { localStorage.setItem(KEY, '1'); } catch (e) {}
    }
    function tick(now) {
      var p = Math.min((now - start) / DURATION, 1);
      fill.style.width = (p * 100) + '%';
      if (p >= 1) { holding = false; reveal(true); return; }
      raf = requestAnimationFrame(tick);
    }
    function begin() {
      if (done || holding) return;
      holding = true;
      hold.classList.remove('spring');
      gate.classList.add('tensing');
      txt.textContent = 'Keep holding';
      start = performance.now();
      raf = requestAnimationFrame(tick);
    }
    function cancel() {
      if (!holding) return;
      holding = false;
      cancelAnimationFrame(raf);
      gate.classList.remove('tensing');
      hold.classList.add('spring');
      fill.style.width = '0%';
      txt.textContent = 'Hold to reveal';
    }
    hold.addEventListener('pointerdown', function (e) { e.preventDefault(); begin(); });
    hold.addEventListener('pointerup', cancel);
    hold.addEventListener('pointerleave', cancel);
    hold.addEventListener('pointercancel', cancel);
    hold.addEventListener('keydown', function (e) {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      if (e.repeat || keyHeld) return;
      keyHeld = true; begin();
    });
    hold.addEventListener('keyup', function (e) {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      keyHeld = false; cancel();
    });
    try { if (localStorage.getItem(KEY) === '1') reveal(false); } catch (e) {}
  }

  function init() {
    document.querySelectorAll('.rk-ws').forEach(wireWorkspace);
    document.querySelectorAll('.rk-gate').forEach(wireGate);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
