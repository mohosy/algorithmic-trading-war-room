const candlesInput = document.getElementById("candles");
const trendInput = document.getElementById("trend");
const volInput = document.getElementById("vol");
const feeInput = document.getElementById("fee");
const runBtn = document.getElementById("run");
const randomizeBtn = document.getElementById("randomize");
const metricsEl = document.getElementById("metrics");
const resultTable = document.getElementById("resultTable");

const priceCanvas = document.getElementById("priceChart");
const priceCtx = priceCanvas.getContext("2d");
const equityCanvas = document.getElementById("equityChart");
const equityCtx = equityCanvas.getContext("2d");

let seed = 90210;
let prices = [];
let returns = [];
let results = [];

function updateLabels() {
  document.getElementById("candlesValue").textContent = candlesInput.value;
  document.getElementById("trendValue").textContent = Number(trendInput.value).toFixed(2);
  document.getElementById("volValue").textContent = Number(volInput.value).toFixed(1);
  document.getElementById("feeValue").textContent = `${feeInput.value} bps`;
}

function resize(canvas, ctx) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function rng() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}

function randomNormal() {
  const u = Math.max(1e-8, rng());
  const v = Math.max(1e-8, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function generateSeries() {
  const n = Number(candlesInput.value);
  const drift = Number(trendInput.value) / 100;
  const vol = Number(volInput.value) / 100;

  prices = [100];
  returns = [0];

  let regime = 0;
  for (let i = 1; i < n; i += 1) {
    if (i % 90 === 0) {
      regime = (rng() - 0.5) * 0.05;
    }

    const shock = randomNormal() * vol;
    const cyc = Math.sin(i * 0.045 + regime * 40) * 0.0028;
    const r = drift + regime + shock + cyc;

    const next = Math.max(5, prices[i - 1] * (1 + r));
    prices.push(next);
    returns.push(r);
  }
}

function sma(arr, i, len) {
  if (i < len) return null;
  let sum = 0;
  for (let k = i - len + 1; k <= i; k += 1) sum += arr[k];
  return sum / len;
}

function backtest(name, signalFn) {
  const fee = Number(feeInput.value) / 10000;

  let cash = 100000;
  let pos = 0;
  let equity = 100000;
  let trades = 0;
  let peak = 100000;
  let maxDd = 0;
  const curve = [];

  for (let i = 1; i < prices.length; i += 1) {
    const px = prices[i];
    const sig = signalFn(i, prices);
    const targetPos = sig;

    if (targetPos !== pos) {
      const turnover = Math.abs(targetPos - pos) * equity;
      cash -= turnover * fee;
      trades += 1;
      pos = targetPos;
    }

    const pnl = pos * equity * returns[i];
    equity += pnl;

    if (equity > peak) peak = equity;
    const dd = (peak - equity) / peak;
    if (dd > maxDd) maxDd = dd;

    curve.push(equity);
  }

  const totalReturn = (equity / 100000 - 1) * 100;
  const dailyRet = curve.map((v, i) => (i === 0 ? 0 : v / curve[i - 1] - 1));
  const mean = dailyRet.reduce((a, b) => a + b, 0) / Math.max(1, dailyRet.length);
  const varian = dailyRet.reduce((acc, x) => acc + (x - mean) ** 2, 0) / Math.max(1, dailyRet.length);
  const sharpe = (mean / (Math.sqrt(varian) + 1e-9)) * Math.sqrt(252);

  return {
    name,
    equity,
    totalReturn,
    sharpe,
    maxDd: maxDd * 100,
    trades,
    curve
  };
}

function runBacktests() {
  const strategies = [
    {
      name: "Trend MA Crossover",
      fn: (i, arr) => {
        const fast = sma(arr, i, 14);
        const slow = sma(arr, i, 52);
        if (fast == null || slow == null) return 0;
        return fast > slow ? 1 : -1;
      }
    },
    {
      name: "Mean Reversion Z",
      fn: (i, arr) => {
        const ma = sma(arr, i, 28);
        if (ma == null) return 0;
        const dev = (arr[i] - ma) / ma;
        if (dev > 0.03) return -1;
        if (dev < -0.03) return 1;
        return 0;
      }
    },
    {
      name: "Breakout Momentum",
      fn: (i, arr) => {
        if (i < 22) return 0;
        let high = -Infinity;
        let low = Infinity;
        for (let k = i - 20; k < i; k += 1) {
          if (arr[k] > high) high = arr[k];
          if (arr[k] < low) low = arr[k];
        }
        if (arr[i] > high) return 1;
        if (arr[i] < low) return -1;
        return 0;
      }
    },
    {
      name: "Volatility Adaptive",
      fn: (i, arr) => {
        if (i < 40) return 0;
        const fast = sma(arr, i, 8);
        const slow = sma(arr, i, 34);
        let vol = 0;
        for (let k = i - 20; k < i; k += 1) {
          const r = (arr[k] - arr[k - 1]) / arr[k - 1];
          vol += r * r;
        }
        vol = Math.sqrt(vol / 20);
        const threshold = 0.012;
        if (fast == null || slow == null) return 0;
        if (vol > threshold) return fast > slow ? 0.5 : -0.5;
        return fast > slow ? 1 : -1;
      }
    }
  ];

  results = strategies.map((s) => backtest(s.name, s.fn));
}

function drawPriceChart() {
  resize(priceCanvas, priceCtx);
  const w = priceCanvas.clientWidth;
  const h = priceCanvas.clientHeight;
  const pad = { t: 20, r: 18, b: 24, l: 56 };

  priceCtx.fillStyle = "#08111a";
  priceCtx.fillRect(0, 0, w, h);

  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = Math.max(1, max - min);

  function x(i) { return pad.l + (i / Math.max(1, prices.length - 1)) * (w - pad.l - pad.r); }
  function y(v) { return h - pad.b - ((v - min) / range) * (h - pad.t - pad.b); }

  priceCtx.strokeStyle = "#1f3651";
  for (let i = 0; i <= 5; i += 1) {
    const yy = pad.t + (i / 5) * (h - pad.t - pad.b);
    priceCtx.beginPath();
    priceCtx.moveTo(pad.l, yy);
    priceCtx.lineTo(w - pad.r, yy);
    priceCtx.stroke();
  }

  priceCtx.beginPath();
  prices.forEach((p, i) => {
    if (i === 0) priceCtx.moveTo(x(i), y(p));
    else priceCtx.lineTo(x(i), y(p));
  });
  priceCtx.strokeStyle = "#7cccff";
  priceCtx.lineWidth = 1.9;
  priceCtx.stroke();

  priceCtx.fillStyle = "#d6e5f8";
  priceCtx.font = "12px Sora, sans-serif";
  priceCtx.fillText("Synthetic Price", 12, 16);
  priceCtx.fillText(`min ${min.toFixed(1)} / max ${max.toFixed(1)}`, w - 170, 16);
}

function drawEquityChart() {
  resize(equityCanvas, equityCtx);
  const w = equityCanvas.clientWidth;
  const h = equityCanvas.clientHeight;
  const pad = { t: 18, r: 18, b: 26, l: 56 };

  equityCtx.fillStyle = "#09121c";
  equityCtx.fillRect(0, 0, w, h);

  const all = results.flatMap((r) => r.curve);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const range = Math.max(1, max - min);

  function x(i, n) { return pad.l + (i / Math.max(1, n - 1)) * (w - pad.l - pad.r); }
  function y(v) { return h - pad.b - ((v - min) / range) * (h - pad.t - pad.b); }

  const colors = ["#80f0c6", "#ffb273", "#c9a0ff", "#7bc6ff"];
  results.forEach((res, idx) => {
    equityCtx.beginPath();
    res.curve.forEach((v, i) => {
      if (i === 0) equityCtx.moveTo(x(i, res.curve.length), y(v));
      else equityCtx.lineTo(x(i, res.curve.length), y(v));
    });
    equityCtx.strokeStyle = colors[idx % colors.length];
    equityCtx.lineWidth = 1.8;
    equityCtx.stroke();
  });

  equityCtx.fillStyle = "#d6e5f8";
  equityCtx.font = "12px Sora, sans-serif";
  equityCtx.fillText("Strategy Equity Curves", 12, 14);
}

function renderTable() {
  const sorted = [...results].sort((a, b) => b.totalReturn - a.totalReturn);
  let html = "<thead><tr><th>Strategy</th><th>Total Return</th><th>Sharpe</th><th>Max Drawdown</th><th>Trades</th></tr></thead><tbody>";

  sorted.forEach((r) => {
    html += `<tr><td>${r.name}</td><td>${r.totalReturn.toFixed(2)}%</td><td>${r.sharpe.toFixed(2)}</td><td>${r.maxDd.toFixed(2)}%</td><td>${r.trades}</td></tr>`;
  });

  html += "</tbody>";
  resultTable.innerHTML = html;

  const best = sorted[0];
  metricsEl.innerHTML = [
    `<strong>Best Strategy:</strong> ${best.name}`,
    `<strong>Return:</strong> ${best.totalReturn.toFixed(2)}% | <strong>Sharpe:</strong> ${best.sharpe.toFixed(2)}`,
    `<strong>Max Drawdown:</strong> ${best.maxDd.toFixed(2)}%`,
    `<strong>Seed:</strong> ${seed}`
  ].join("<br>");
}

function run() {
  generateSeries();
  runBacktests();
  drawPriceChart();
  drawEquityChart();
  renderTable();
}

[candlesInput, trendInput, volInput, feeInput].forEach((el) => {
  el.addEventListener("input", updateLabels);
});

runBtn.addEventListener("click", run);
randomizeBtn.addEventListener("click", () => {
  seed = Math.floor(Math.random() * 1000000) + 1;
  run();
});

window.addEventListener("resize", () => {
  drawPriceChart();
  drawEquityChart();
});

updateLabels();
run();
