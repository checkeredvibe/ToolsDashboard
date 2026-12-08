// SRS Envelope Solver: double half-sine shock pulse vs tripartite SRS boundary.
// All SI units. Offline, no network.

(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var els = {
    d0s: $('in-d0-slider'), d0n: $('in-d0'), d0o: $('in-d0-out'),
    v0s: $('in-v0-slider'), v0n: $('in-v0'), v0o: $('in-v0-out'),
    a0s: $('in-a0-slider'), a0n: $('in-a0'), a0o: $('in-a0-out'),
    fMin: $('in-fmin'), fMax: $('in-fmax'), q: $('in-q'),
    gD: $('in-gd'), gV: $('in-gv'), gA: $('in-ga'),
    outT1: $('out-t1'), outA1: $('out-a1'), outT2: $('out-t2'), outA2: $('out-a2'),
    outMargin: $('out-margin'), outStatus: $('out-status'),
    tableBody: $('out-table').querySelector('tbody'),
    plotSrs: $('out-plot-srs'), plotPulse: $('out-plot-pulse')
  };

  function logspace(a, b, n) {
    var o = [], la = Math.log10(a), lb = Math.log10(b);
    for (var i = 0; i < n; i++) o.push(Math.pow(10, la + (lb - la) * i / (n - 1)));
    return o;
  }

  // Max |z| and end state of one half-sine segment of the damped SDOF.
  // Drive: base acceleration A*sin(p*tau) on the segment, IC (z0, v0).
  function segMax(w, zeta, wd, p, T, A, z0, v0, N) {
    var d = (w * w - p * p) * (w * w - p * p) + (2 * zeta * w * p) * (2 * zeta * w * p);
    var alpha = -A * (w * w - p * p) / d;
    var beta = 2 * zeta * w * p * A / d;
    var B = (v0 + zeta * w * z0) / wd;
    var m = Math.abs(z0);
    for (var i = 1; i <= N; i++) {
      var tau = T * i / N;
      var e = Math.exp(-zeta * w * tau);
      var c = Math.cos(wd * tau), s = Math.sin(wd * tau);
      var z = e * (z0 * c + B * s) + alpha * Math.sin(p * tau) + beta * Math.cos(p * tau);
      var az = Math.abs(z);
      if (az > m) m = az;
    }
    var te = T, e2 = Math.exp(-zeta * w * te), c2 = Math.cos(wd * te), s2 = Math.sin(wd * te);
    var zT = e2 * (z0 * c2 + B * s2) + alpha * Math.sin(p * te) + beta * Math.cos(p * te);
    var vh = e2 * (-zeta * w * (z0 * c2 + B * s2) + (-z0 * wd * s2 + B * wd * c2));
    var vp = alpha * p * Math.cos(p * te) - beta * p * Math.sin(p * te);
    return { m: m, zT: zT, vT: vh + vp };
  }

  // Maximax relative-displacement spectrum D(f) of the double half-sine pulse.
  function srsD(freqs, t1, t2, a1, a2, Q, N) {
    var zeta = 1 / (2 * Q), wdf = Math.sqrt(Math.max(1e-12, 1 - zeta * zeta));
    var p1 = Math.PI / t1, p2 = Math.PI / t2;
    return freqs.map(function (f) {
      var w = 2 * Math.PI * f, wd = w * wdf;
      var s1 = segMax(w, zeta, wd, p1, t1, a1, 0, 0, N);
      var s2 = segMax(w, zeta, wd, p2, t2, a2, s1.zT, s1.vT, N);
      var R = Math.sqrt(s2.zT * s2.zT + Math.pow((s2.vT + zeta * w * s2.zT) / wd, 2));
      return Math.max(s1.m, s2.m, R);
    });
  }

  function envelope(f, D0, V0, A0) { return Math.max(2 * Math.PI * f * D0, V0, A0 / (2 * Math.PI * f)); }

  // Grid-search solver. P: {D0,V0,A0,fMin,fMax,Q,gD,gV,gA} (SI).
  function solve(P, nf, nT1, nS, N, refine) {
    var freqs = logspace(P.fMin, P.fMax, nf);
    var E = freqs.map(function (f) { return envelope(f, P.D0, P.V0, P.A0); });
    var t1g = logspace(1 / (300 * P.fMax), 4 / P.fMin, nT1);
    var sg = logspace(0.1, 25, nS);
    var best = null;
    function scan(t1s, ss) {
      for (var i = 0; i < t1s.length; i++) {
        var t1 = t1s[i];
        for (var j = 0; j < ss.length; j++) {
          var s = ss[j], t2 = s * t1;
          var D = srsD(freqs, t1, t2, 1, -1 / s, P.Q, N); // unit amplitude, zero-mean shape
          var exact = 0;
          for (var k = 0; k < freqs.length; k++) {
            var r = E[k] / (2 * Math.PI * freqs[k] * D[k]);
            if (r > exact) exact = r;
          }
          var a1min = Math.max(P.gA * P.A0, Math.PI * P.gV * P.V0 / (2 * t1), Math.PI * P.gD * P.D0 / (t1 * (1 + s)), exact);
          var obj = a1min * Math.max(1, 1 / s); // least peak acceleration max(a1, |a2|)
          if (!best || obj < best.obj) best = { t1: t1, s: s, a1min: a1min, obj: obj };
        }
      }
    }
    scan(t1g, sg);
    if (refine) {
      scan(logspace(best.t1 / 1.6, best.t1 * 1.6, 13), logspace(Math.max(0.05, best.s / 1.8), best.s * 1.8, 13));
    }
    var a1 = best.a1min, t1 = best.t1, t2 = best.s * t1, a2 = -a1 / best.s;
    // Certification on a dense grid; rescale amplitudes (SRS is homogeneous of degree 1) until min PV/E >= 1
    var fF = logspace(P.fMin, P.fMax, 240);
    var mm = Infinity, iter = 0;
    while (iter < 12) {
      var DF = srsD(fF, t1, t2, a1, a2, P.Q, 140);
      mm = Infinity;
      for (var k = 0; k < fF.length; k++) {
        var m = 2 * Math.PI * fF[k] * DF[k] / envelope(fF[k], P.D0, P.V0, P.A0);
        if (m < mm) mm = m;
      }
      if (mm >= 1) break;
      var fac = 1.002 / mm;
      a1 *= fac; a2 *= fac; iter++;
    }
    var pvF = srsD(fF, t1, t2, a1, a2, P.Q, 140).map(function (d, k) { return 2 * Math.PI * fF[k] * d; });
    return {
      t1: t1, a1: a1, t2: t2, a2: a2, s: best.s,
      DV: 2 * a1 * t1 / Math.PI, xMax: a1 * t1 * (t1 + t2) / Math.PI,
      fD: P.V0 / (2 * Math.PI * P.D0), fA: P.A0 / (2 * Math.PI * P.V0),
      mm: mm, pass: mm >= 1, fF: fF, pvF: pvF
    };
  }

  function readInputs() {
    function num(el, lo, hi, dflt) {
      var v = SI.parse(el.value);
      if (!Number.isFinite(v)) v = dflt;
      return Math.min(Math.max(v, lo), hi);
    }
    return {
      D0: num(els.d0n, 1e-6, 10, 0.01),
      V0: num(els.v0n, 1e-6, 1e5, 5),
      A0: num(els.a0n, 1e-6, 1e8, 1000),
      fMin: num(els.fMin, 0.01, 1e6, 20),
      fMax: num(els.fMax, 0.02, 1e7, 500),
      Q: num(els.q, 0.6, 1000, 10),
      gD: num(els.gD, 1, 10, 1.2),
      gV: num(els.gV, 1, 10, 1.2),
      gA: num(els.gA, 1, 10, 1.2)
    };
  }

  function valid(P) { return P.fMax > P.fMin && P.D0 > 0 && P.V0 > 0 && P.A0 > 0; }

  function themeColors() {
    var dark = document.documentElement.dataset.bsTheme === 'dark';
    return {
      grid: dark ? '#35347a' : '#d5d7ea',
      font: dark ? '#f1f2fa' : '#1f2340',
      paper: dark ? '#1e1f4d' : '#ffffff'
    };
  }

  var lastRes = null, lastP = null;

  function renderReadouts(P, res) {
    els.outT1.textContent = SI.format(res.t1, 's');
    els.outA1.textContent = SI.format(res.a1, 'm/s²');
    els.outT2.textContent = SI.format(res.t2, 's');
    els.outA2.textContent = SI.format(res.a2, 'm/s²');
    els.outMargin.textContent = Number(res.mm.toPrecision(4));
    els.outStatus.textContent = res.pass ? 'PASS (PV ≥ E everywhere in band)' : 'FAIL';
    els.outStatus.className = 'result-value ' + (res.pass ? 'text-success' : 'text-danger');
    var rows = [
      ['Boundary displacement D0', SI.format(P.D0, 'm'), 'm'],
      ['Boundary pseudo-velocity V0', SI.format(P.V0, 'm/s'), 'm/s'],
      ['Boundary acceleration A0', SI.format(P.A0, 'm/s²'), 'm/s²'],
      ['Band f_min … f_max', SI.format(P.fMin, 'Hz') + ' … ' + SI.format(P.fMax, 'Hz'), 'Hz'],
      ['Damping Q', String(Number(P.Q.toPrecision(4))), '—'],
      ['Margins γ_D / γ_V / γ_A', Number(P.gD.toPrecision(3)) + ' / ' + Number(P.gV.toPrecision(3)) + ' / ' + Number(P.gA.toPrecision(3)), '—'],
      ['Corner f_D = V0/(2πD0)', SI.format(res.fD, 'Hz'), 'Hz'],
      ['Corner f_A = A0/(2πV0)', SI.format(res.fA, 'Hz'), 'Hz'],
      ['Solved t1', SI.format(res.t1, 's'), 's'],
      ['Solved a1', SI.format(res.a1, 'm/s²'), 'm/s²'],
      ['Solved t2', SI.format(res.t2, 's'), 's'],
      ['Solved a2', SI.format(res.a2, 'm/s²'), 'm/s²'],
      ['Velocity change ΔV = 2a1t1/π', SI.format(res.DV, 'm/s'), 'm/s'],
      ['Input peak displacement x_max', SI.format(res.xMax, 'm'), 'm'],
      ['Min margin min PV/E in band', String(Number(res.mm.toPrecision(4))), '—'],
      ['Status', res.pass ? 'PASS' : 'FAIL', '—']
    ];
    els.tableBody.innerHTML = rows.map(function (r) {
      return '<tr><td>' + r[0] + '</td><td class="result-value">' + r[1] + '</td><td>' + r[2] + '</td></tr>';
    }).join('');
  }

  function renderPlots(P, res) {
    var c = themeColors();
    var f = res.fF, pv = res.pvF;
    var cfg = { responsive: true, displaylogo: false };
    var dLine = f.map(function (x) { return 2 * Math.PI * x * P.D0; });
    var vLine = f.map(function () { return P.V0; });
    var aLine = f.map(function (x) { return P.A0 / (2 * Math.PI * x); });
    var env = f.map(function (x) { return envelope(x, P.D0, P.V0, P.A0); });
    Plotly.react(els.plotSrs, [
      { x: f, y: dLine, mode: 'lines', line: { color: '#708090', width: 1.5, dash: 'dot' }, name: 'D0 line (2πf·D0)' },
      { x: f, y: vLine, mode: 'lines', line: { color: '#708090', width: 1.5, dash: 'dot' }, name: 'V0 line' },
      { x: f, y: aLine, mode: 'lines', line: { color: '#708090', width: 1.5, dash: 'dot' }, name: 'A0 line (A0/2πf)' },
      { x: f, y: env, mode: 'lines', line: { color: c.font, width: 2, dash: 'dash' }, name: 'Required envelope E(f)' },
      { x: f, y: pv, mode: 'lines', line: { color: '#272974', width: 3 }, name: 'SRS of solved pulse (Q = ' + Number(P.Q.toPrecision(3)) + ')' }
    ], {
      margin: { t: 40, r: 20, b: 45, l: 70 },
      paper_bgcolor: c.paper, plot_bgcolor: c.paper, font: { color: c.font },
      xaxis: { title: 'f (Hz)', type: 'log', gridcolor: c.grid, zeroline: false },
      yaxis: { title: 'Pseudo-velocity PV (m/s)', type: 'log', gridcolor: c.grid, zeroline: false }
    }, cfg);

    var T = res.t1 + res.t2, n = 600, ts = [], us = [];
    for (var i = 0; i <= n; i++) {
      var t = T * i / n;
      var u = t <= res.t1 ? res.a1 * Math.sin(Math.PI * t / res.t1) : res.a2 * Math.sin(Math.PI * (t - res.t1) / res.t2);
      ts.push(t); us.push(u);
    }
    Plotly.react(els.plotPulse, [
      { x: ts, y: us, mode: 'lines', line: { color: '#272974', width: 2 }, name: 'ü(t)' }
    ], {
      margin: { t: 40, r: 20, b: 45, l: 70 },
      paper_bgcolor: c.paper, plot_bgcolor: c.paper, font: { color: c.font },
      xaxis: { title: 't (s)', gridcolor: c.grid, zeroline: true, zerolinecolor: c.grid },
      yaxis: { title: 'ü (m/s²)', gridcolor: c.grid, zeroline: true, zerolinecolor: c.grid },
      shapes: [
        { type: 'line', x0: res.t1, x1: res.t1, y0: 0, y1: 1, yref: 'paper', line: { color: c.font, width: 1, dash: 'dash' } },
        { type: 'line', x0: T, x1: T, y0: 0, y1: 1, yref: 'paper', line: { color: c.font, width: 1, dash: 'dash' } }
      ],
      annotations: [
        { x: res.t1, y: 1, yref: 'paper', text: 't1', showarrow: false, font: { color: c.font } },
        { x: T, y: 1, yref: 'paper', text: 't1+t2', showarrow: false, font: { color: c.font } }
      ]
    }, cfg);
  }

  function clearOutputs() {
    ['out-t1', 'out-a1', 'out-t2', 'out-a2'].forEach(function (id) { $(id).textContent = '—'; });
    els.outMargin.textContent = '—';
    els.outStatus.textContent = '—';
    els.outStatus.className = 'result-value';
    els.tableBody.innerHTML = '';
    Plotly.purge(els.plotSrs);
    Plotly.purge(els.plotPulse);
  }

  // Light update while typing/dragging: numbers + table only, no plot redraw
  function updateLight() {
    var P = readInputs();
    if (!valid(P)) { lastRes = null; clearOutputs(); return; }
    lastP = P;
    lastRes = solve(P, 40, 22, 16, 48, false);
    renderReadouts(P, lastRes);
  }

  // Full update on release: fine solver grid + plots
  function update() {
    var P = readInputs();
    if (!valid(P)) { lastRes = null; clearOutputs(); return; }
    lastP = P;
    lastRes = solve(P, 64, 36, 26, 64, true);
    renderReadouts(P, lastRes);
    renderPlots(P, lastRes);
  }

  function bindPair(slider, numEl, out) {
    slider.addEventListener('input', function () {
      numEl.value = slider.value;
      if (out) out.textContent = slider.value;
      updateLight();
    });
    slider.addEventListener('change', update);
    numEl.addEventListener('input', function () {
      var v = SI.parse(numEl.value);
      if (Number.isFinite(v)) {
        slider.value = Math.min(Math.max(v, parseFloat(slider.min)), parseFloat(slider.max));
        if (out) out.textContent = numEl.value;
      }
      updateLight();
    });
    numEl.addEventListener('change', update);
  }
  bindPair(els.d0s, els.d0n, els.d0o);
  bindPair(els.v0s, els.v0n, els.v0o);
  bindPair(els.a0s, els.a0n, els.a0o);
  ['in-fmin', 'in-fmax', 'in-q', 'in-gd', 'in-gv', 'in-ga'].forEach(function (id) {
    $(id).addEventListener('input', updateLight);
    $(id).addEventListener('change', update);
  });

  new MutationObserver(function () {
    if (lastRes && els.plotSrs.data) renderPlots(lastP, lastRes);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });

  update();
})();
