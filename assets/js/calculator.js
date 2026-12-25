/**
 * Pirate Chain Equihash (200,9) Mining Profitability & Halving Calculator
 * Pure vanilla ES6+, zero external API calls, zero tracking.
 */
(() => {
  'use strict';

  const form = document.getElementById('mining-calculator-form');
  if (!form) return;

  const BLOCKS_PER_DAY = 1440; // 60-second block target

  const inputs = {
    miner: document.getElementById('calc-miner-hash'),
    network: document.getElementById('calc-network-hash'),
    reward: document.getElementById('calc-block-reward'),
    fee: document.getElementById('calc-pool-fee'),
    watts: document.getElementById('calc-power-watts'),
    kwhCost: document.getElementById('calc-kwh-cost'),
    price: document.getElementById('calc-arrr-price'),
  };

  const outputs = {
    dailyArrr: document.getElementById('out-daily-arrr'),
    monthlyArrr: document.getElementById('out-monthly-arrr'),
    yearlyArrr: document.getElementById('out-yearly-arrr'),
    dailyPower: document.getElementById('out-daily-power'),
    dailyNetUsd: document.getElementById('out-daily-net-usd'),
    sharePct: document.getElementById('out-network-share'),
    status: document.getElementById('calc-status'),
  };

  const fmtArrr = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });

  const fmtUsd = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  function num(el, fallback = 0) {
    if (!el) return fallback;
    const v = parseFloat(el.value);
    return Number.isFinite(v) ? v : fallback;
  }

  function calculate() {
    const miner = Math.max(0, num(inputs.miner, 0));
    const network = Math.max(0.001, num(inputs.network, 1));
    const reward = Math.max(0, num(inputs.reward, 0.25));
    const feePct = Math.min(99, Math.max(0, num(inputs.fee, 1)));
    const watts = Math.max(0, num(inputs.watts, 0));
    const kwhCost = Math.max(0, num(inputs.kwhCost, 0));
    const price = Math.max(0, num(inputs.price, 0));

    if (miner > network) {
      if (outputs.status) {
        outputs.status.textContent = 'Your hashrate cannot exceed total network hashrate.';
      }
      return;
    }

    const share = miner / network;
    const grossDailyArrr = share * BLOCKS_PER_DAY * reward;
    const netDailyArrr = grossDailyArrr * (1 - feePct / 100);
    const monthlyArrr = netDailyArrr * 30.4375;
    const yearlyArrr = netDailyArrr * 365.25;

    const dailyKwh = (watts / 1000) * 24;
    const dailyPowerUsd = dailyKwh * kwhCost;
    const dailyRevenueUsd = netDailyArrr * price;
    const dailyNetUsd = dailyRevenueUsd - dailyPowerUsd;

    if (outputs.dailyArrr) outputs.dailyArrr.textContent = `${fmtArrr.format(netDailyArrr)} ARRR`;
    if (outputs.monthlyArrr) outputs.monthlyArrr.textContent = `${fmtArrr.format(monthlyArrr)} ARRR`;
    if (outputs.yearlyArrr) outputs.yearlyArrr.textContent = `${fmtArrr.format(yearlyArrr)} ARRR`;
    if (outputs.sharePct) outputs.sharePct.textContent = `${(share * 100).toFixed(4)}%`;
    if (outputs.dailyPower) {
      outputs.dailyPower.textContent = `${fmtUsd.format(dailyPowerUsd)} (${dailyKwh.toFixed(1)} kWh)`;
    }
    if (outputs.dailyNetUsd) {
      outputs.dailyNetUsd.textContent =
        price > 0 ? `${fmtUsd.format(dailyNetUsd)} / day` : 'Enter ARRR price';
    }
    if (outputs.status) {
      outputs.status.textContent = `Estimate updated for ${miner} kSol/s at ${reward} ARRR per block after ${feePct}% pool fee.`;
    }
  }

  /* Quick Era presets (Era 11 current 0.25 ARRR vs Era 12 next 0.125 ARRR) */
  document.querySelectorAll('[data-reward-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-reward-preset');
      if (val && inputs.reward) {
        inputs.reward.value = val;
        calculate();
      }
    });
  });

  form.addEventListener('input', calculate);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    calculate();
  });

  calculate();
})();
