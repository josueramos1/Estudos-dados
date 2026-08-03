'use strict';

/* ------------------------------------------------------------------ *
 * Storage helpers
 * ------------------------------------------------------------------ */
const STORAGE_KEY = 'investplan.profile';
const GOALS_KEY = 'investplan.goals';

function loadProfile() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || null;
  } catch {
    return null;
  }
}

function saveProfile(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function loadGoals() {
  try {
    return JSON.parse(localStorage.getItem(GOALS_KEY)) || [];
  } catch {
    return [];
  }
}

function saveGoals(goals) {
  localStorage.setItem(GOALS_KEY, JSON.stringify(goals));
}

/* ------------------------------------------------------------------ *
 * Finance math
 *
 * All formulas use monthly compounding with a monthly rate derived
 * from an annual nominal rate: i = (1 + annual)^(1/12) - 1
 * FV = P*(1+i)^n + PMT * (((1+i)^n - 1) / i)
 * ------------------------------------------------------------------ */
function annualToMonthlyRate(annualPct) {
  const annual = annualPct / 100;
  return Math.pow(1 + annual, 1 / 12) - 1;
}

function futureValue(principal, monthlyContribution, monthlyRate, months) {
  if (monthlyRate === 0) {
    return principal + monthlyContribution * months;
  }
  const growth = Math.pow(1 + monthlyRate, months);
  return principal * growth + monthlyContribution * ((growth - 1) / monthlyRate);
}

// Solve for number of months needed to reach `goal`.
function monthsToReachGoal(principal, monthlyContribution, monthlyRate, goal) {
  if (goal <= principal) return 0;
  if (monthlyRate === 0) {
    if (monthlyContribution <= 0) return Infinity;
    return (goal - principal) / monthlyContribution;
  }
  const k = monthlyContribution / monthlyRate;
  const numerator = goal + k;
  const denominator = principal + k;
  if (denominator <= 0 || numerator <= 0) return Infinity;
  const months = Math.log(numerator / denominator) / Math.log(1 + monthlyRate);
  return months > 0 ? months : 0;
}

// Solve for the monthly contribution needed to reach `goal` in `months`.
function contributionForGoal(principal, monthlyRate, months, goal) {
  if (months <= 0) return Math.max(goal - principal, 0);
  if (monthlyRate === 0) {
    return Math.max((goal - principal) / months, 0);
  }
  const growth = Math.pow(1 + monthlyRate, months);
  const remaining = goal - principal * growth;
  if (remaining <= 0) return 0;
  return remaining * monthlyRate / (growth - 1);
}

function formatBRL(value) {
  if (!isFinite(value)) return '—';
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 });
}

function formatMonthsAsYears(months) {
  if (!isFinite(months)) return 'tempo indeterminado com esses valores';
  const years = Math.floor(months / 12);
  const remMonths = Math.round(months % 12);
  const parts = [];
  if (years > 0) parts.push(`${years} ano${years !== 1 ? 's' : ''}`);
  if (remMonths > 0 || years === 0) parts.push(`${remMonths} mes${remMonths !== 1 ? 'es' : ''}`);
  return parts.join(' e ');
}

/* ------------------------------------------------------------------ *
 * Profile-based rules (educational defaults)
 * ------------------------------------------------------------------ */
const PROFILE_RULES = {
  conservador: {
    label: 'Conservador',
    investRatio: 0.20,
    expectedAnnualRate: 8,
    allocation: [
      { name: 'Renda fixa (Tesouro, CDB, LCI/LCA)', pct: 70 },
      { name: 'Fundos imobiliários (FIIs)', pct: 15 },
      { name: 'Ações e ETFs Brasil', pct: 10 },
      { name: 'Internacional / dólar', pct: 5 },
    ],
    examples: {
      'Renda fixa (Tesouro, CDB, LCI/LCA)': ['Tesouro Selic', 'CDB de liquidez diária', 'LCI/LCA isentas de IR'],
      'Fundos imobiliários (FIIs)': ['FIIs de papel (recebíveis)', 'FIIs de tijolo consolidados'],
      'Ações e ETFs Brasil': ['ETF de índice amplo (ex: composto pelo Ibovespa)', 'Ações de empresas consolidadas ("blue chips")'],
      'Internacional / dólar': ['ETF internacional diversificado', 'Fundo cambial'],
    },
  },
  moderado: {
    label: 'Moderado',
    investRatio: 0.30,
    expectedAnnualRate: 11,
    allocation: [
      { name: 'Renda fixa (Tesouro, CDB, LCI/LCA)', pct: 45 },
      { name: 'Fundos imobiliários (FIIs)', pct: 20 },
      { name: 'Ações e ETFs Brasil', pct: 20 },
      { name: 'Internacional / dólar', pct: 15 },
    ],
    examples: {
      'Renda fixa (Tesouro, CDB, LCI/LCA)': ['Tesouro IPCA+', 'CDB prefixado', 'Debêntures incentivadas'],
      'Fundos imobiliários (FIIs)': ['FIIs de tijolo (shoppings, galpões logísticos)', 'FIIs de papel'],
      'Ações e ETFs Brasil': ['ETF de índice amplo', 'Ações de setores diversos (bancos, energia, consumo)'],
      'Internacional / dólar': ['ETF de ações internacionais (ex: mercado americano)', 'BDRs diversificados'],
    },
  },
  agressivo: {
    label: 'Agressivo',
    investRatio: 0.40,
    expectedAnnualRate: 14,
    allocation: [
      { name: 'Renda fixa (Tesouro, CDB, LCI/LCA)', pct: 20 },
      { name: 'Fundos imobiliários (FIIs)', pct: 15 },
      { name: 'Ações e ETFs Brasil', pct: 35 },
      { name: 'Internacional / dólar', pct: 30 },
    ],
    examples: {
      'Renda fixa (Tesouro, CDB, LCI/LCA)': ['Tesouro IPCA+ (reserva de segurança)', 'CDB de banco médio (maior taxa)'],
      'Fundos imobiliários (FIIs)': ['FIIs de tijolo e de desenvolvimento', 'FIIs de papel de maior risco/retorno'],
      'Ações e ETFs Brasil': ['Ações de crescimento', 'Small caps', 'ETF setorial'],
      'Internacional / dólar': ['ETF de tecnologia/crescimento americano', 'ETF de mercados emergentes', 'Criptoativos (posição pequena, alta volatilidade)'],
    },
  },
};

const SAFE_WITHDRAWAL_RATE = 0.04; // annual, "regra dos 4%" educational heuristic

/* ------------------------------------------------------------------ *
 * Tab navigation
 * ------------------------------------------------------------------ */
function initTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  const gotoButtons = document.querySelectorAll('[data-goto]');

  function activateTab(tabName) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    const panel = document.getElementById(`tab-${tabName}`);
    const btn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (panel) panel.classList.add('active');
    if (btn) btn.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tabName === 'dashboard') renderDashboard();
    if (tabName === 'portfolio') renderPortfolio();
    if (tabName === 'goals') renderGoalsList();
  }

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
  gotoButtons.forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.dataset.goto));
  });
  document.getElementById('startQuizBtn').addEventListener('click', () => activateTab('quiz'));

  return activateTab;
}

/* ------------------------------------------------------------------ *
 * Quiz wizard
 * ------------------------------------------------------------------ */
function initQuiz(activateTab) {
  const steps = Array.from(document.querySelectorAll('.quiz-step'));
  const totalSteps = steps.length;
  let currentStep = 1;

  const backBtn = document.getElementById('quizBackBtn');
  const nextBtn = document.getElementById('quizNextBtn');
  const submitBtn = document.getElementById('quizSubmitBtn');
  const progressFill = document.getElementById('quizProgress');
  const form = document.getElementById('quizForm');

  function showStep(n) {
    steps.forEach(s => s.classList.toggle('active', Number(s.dataset.step) === n));
    backBtn.style.visibility = n === 1 ? 'hidden' : 'visible';
    nextBtn.hidden = n === totalSteps;
    submitBtn.hidden = n !== totalSteps;
    progressFill.style.width = `${(n / totalSteps) * 100}%`;
  }

  function currentStepValid() {
    const stepEl = steps[currentStep - 1];
    const inputs = stepEl.querySelectorAll('input[required]');
    for (const input of inputs) {
      if (input.type === 'radio') {
        const group = stepEl.querySelectorAll(`input[name="${input.name}"]`);
        if (![...group].some(r => r.checked)) return false;
      } else if (!input.value || (input.type === 'number' && Number(input.value) < 0)) {
        return false;
      }
    }
    return true;
  }

  nextBtn.addEventListener('click', () => {
    if (!currentStepValid()) {
      steps[currentStep - 1].reportValidity ? null : null;
      form.reportValidity();
      return;
    }
    if (currentStep < totalSteps) {
      currentStep += 1;
      showStep(currentStep);
    }
  });

  backBtn.addEventListener('click', () => {
    if (currentStep > 1) {
      currentStep -= 1;
      showStep(currentStep);
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!currentStepValid()) {
      form.reportValidity();
      return;
    }
    const formData = new FormData(form);
    const profile = {
      profile: formData.get('profile'),
      age: Number(formData.get('age')),
      income: Number(formData.get('income')),
      fixedCosts: Number(formData.get('fixedCosts')),
      variableCosts: Number(formData.get('variableCosts')),
      retirementAge: Number(formData.get('retirementAge')),
      desiredIncome: Number(formData.get('desiredIncome')),
      savedAt: new Date().toISOString(),
    };
    saveProfile(profile);
    currentStep = 1;
    showStep(currentStep);
    form.reset();
    activateTab('dashboard');
  });

  showStep(currentStep);
}

/* ------------------------------------------------------------------ *
 * Dashboard
 * ------------------------------------------------------------------ */
function renderAllocationList(container, allocation, totalAmount) {
  container.innerHTML = '';
  allocation.forEach(item => {
    const row = document.createElement('div');
    row.className = 'alloc-row';
    const amount = totalAmount != null ? (totalAmount * item.pct) / 100 : null;
    row.innerHTML = `
      <span class="alloc-name">${item.name}</span>
      <span class="alloc-bar-track"><span class="alloc-bar-fill" style="width:${item.pct}%"></span></span>
      <span class="alloc-value">${item.pct}%${amount != null ? ' · ' + formatBRL(amount) : ''}</span>
    `;
    container.appendChild(row);
  });
}

function renderDashboard() {
  const profile = loadProfile();
  const empty = document.getElementById('dashboardEmpty');
  const content = document.getElementById('dashboardContent');

  if (!profile) {
    empty.hidden = false;
    content.hidden = true;
    return;
  }
  empty.hidden = true;
  content.hidden = false;

  const rules = PROFILE_RULES[profile.profile];
  const totalCosts = profile.fixedCosts + profile.variableCosts;
  const disposable = Math.max(profile.income - totalCosts, 0);
  const investAmount = Math.min(disposable * ratioForProfile(rules), disposable);
  const freeAmount = Math.max(disposable - investAmount, 0);

  document.getElementById('dInc').textContent = formatBRL(profile.income);
  document.getElementById('dCosts').textContent = formatBRL(totalCosts);
  document.getElementById('dInvest').textContent = formatBRL(investAmount);
  document.getElementById('dFree').textContent = formatBRL(freeAmount);

  // Retirement projection
  const monthsToRetire = Math.max((profile.retirementAge - profile.age) * 12, 0);
  const monthlyRate = annualToMonthlyRate(rules.expectedAnnualRate);
  const nestEgg = (profile.desiredIncome * 12) / SAFE_WITHDRAWAL_RATE;
  const projectedAtRetirement = futureValue(0, investAmount, monthlyRate, monthsToRetire);
  const requiredMonthly = contributionForGoal(0, monthlyRate, monthsToRetire, nestEgg);

  const retirementEl = document.getElementById('retirementSummary');
  if (monthsToRetire <= 0) {
    retirementEl.innerHTML = `<p class="result-warning">A idade de aposentadoria informada já foi atingida ou é igual à sua idade atual. Ajuste o questionário para simular um prazo futuro.</p>`;
  } else {
    const gap = requiredMonthly - investAmount;
    retirementEl.innerHTML = `
      <p>Para viver com <strong>${formatBRL(profile.desiredIncome)}/mês</strong> aos <strong>${profile.retirementAge} anos</strong>
      (regra dos 4% ao ano), você precisaria acumular aproximadamente <strong>${formatBRL(nestEgg)}</strong>.</p>
      <p>Investindo <strong>${formatBRL(investAmount)}/mês</strong> a uma rentabilidade estimada de
      <strong>${rules.expectedAnnualRate}% ao ano</strong>, em ${formatMonthsAsYears(monthsToRetire)} você chegaria a
      <strong>${formatBRL(projectedAtRetirement)}</strong>.</p>
      ${gap > 0
        ? `<p class="result-warning">Para atingir a meta de ${formatBRL(nestEgg)} nesse prazo, seria necessário investir
           cerca de ${formatBRL(requiredMonthly)}/mês — ${formatBRL(gap)} a mais do que o sugerido hoje.</p>`
        : `<p>Nesse ritmo, você deve superar a meta necessária de ${formatBRL(requiredMonthly)}/mês. 🎉</p>`}
    `;
  }

  renderAllocationList(document.getElementById('dashAllocation'), rules.allocation, investAmount);
}

function ratioForProfile(rules) {
  return rules.investRatio;
}

/* ------------------------------------------------------------------ *
 * Calculator tool
 * ------------------------------------------------------------------ */
function initCalculator() {
  const modeButtons = document.querySelectorAll('#calcModeSwitch .mode-btn');
  const contribField = document.getElementById('calcContribField');
  const timeField = document.getElementById('calcTimeField');
  const form = document.getElementById('calcForm');
  const resultBox = document.getElementById('calcResult');
  let mode = 'time';

  modeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      modeButtons.forEach(b => b.classList.toggle('active', b === btn));
      contribField.hidden = mode === 'contribution';
      timeField.hidden = mode === 'time';
      resultBox.hidden = true;
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const initial = Number(document.getElementById('calcInitial').value) || 0;
    const rateAnnual = Number(document.getElementById('calcRate').value) || 0;
    const goal = Number(document.getElementById('calcGoal').value) || 0;
    const monthlyRate = annualToMonthlyRate(rateAnnual);

    if (mode === 'time') {
      const contribution = Number(document.getElementById('calcContribution').value) || 0;
      const months = monthsToReachGoal(initial, contribution, monthlyRate, goal);
      resultBox.hidden = false;
      if (!isFinite(months)) {
        resultBox.innerHTML = `<p class="result-warning">Com esses valores você nunca atinge a meta — aumente o
          investimento mensal ou a rentabilidade esperada.</p>`;
      } else {
        resultBox.innerHTML = `
          <h3>Resultado</h3>
          <p class="result-main">${formatMonthsAsYears(months)}</p>
          <p>Investindo ${formatBRL(contribution)}/mês (+ ${formatBRL(initial)} inicial) a ${rateAnnual}% ao ano,
          você atinge ${formatBRL(goal)} nesse prazo.</p>
        `;
      }
    } else {
      const years = Number(document.getElementById('calcTime').value) || 0;
      const months = years * 12;
      const contribution = contributionForGoal(initial, monthlyRate, months, goal);
      resultBox.hidden = false;
      resultBox.innerHTML = `
        <h3>Resultado</h3>
        <p class="result-main">${formatBRL(contribution)}/mês</p>
        <p>Para atingir ${formatBRL(goal)} em ${formatMonthsAsYears(months)} partindo de ${formatBRL(initial)},
        a uma rentabilidade de ${rateAnnual}% ao ano, você precisa investir esse valor todo mês.</p>
      `;
    }
  });
}

/* ------------------------------------------------------------------ *
 * Goal planner
 * ------------------------------------------------------------------ */
function buildFlightSearchUrl(origin, destination) {
  const query = destination ? `voos para ${destination}${origin ? ' de ' + origin : ''}` : '';
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`;
}

function initGoals() {
  const form = document.getElementById('goalForm');
  const modeSelect = document.getElementById('goalMode');
  const timeField = document.getElementById('goalTimeField');
  const contribField = document.getElementById('goalContribField');
  const resultBox = document.getElementById('goalResult');
  const flightLink = document.getElementById('goalFlightLink');

  modeSelect.addEventListener('change', () => {
    const byTime = modeSelect.value === 'byTime';
    timeField.hidden = !byTime;
    contribField.hidden = byTime;
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('goalName').value.trim();
    const cost = Number(document.getElementById('goalCost').value) || 0;
    const origin = document.getElementById('goalOrigin').value.trim();
    const destination = document.getElementById('goalDestination').value.trim();
    const rateAnnual = Number(document.getElementById('goalRate').value) || 0;
    const monthlyRate = annualToMonthlyRate(rateAnnual);
    const mode = modeSelect.value;

    let months, monthlyAmount;
    if (mode === 'byTime') {
      months = Number(document.getElementById('goalTime').value) || 1;
      monthlyAmount = contributionForGoal(0, monthlyRate, months, cost);
    } else {
      monthlyAmount = Number(document.getElementById('goalContribution').value) || 0;
      months = monthsToReachGoal(0, monthlyAmount, monthlyRate, cost);
    }

    resultBox.hidden = false;
    if (!isFinite(months)) {
      resultBox.innerHTML = `<p class="result-warning">Com esse valor mensal a meta nunca é atingida. Aumente o
        valor guardado por mês.</p>`;
    } else {
      resultBox.innerHTML = `
        <h3>Plano para "${name || 'seu objetivo'}"</h3>
        <p class="result-main">${formatBRL(monthlyAmount)}/mês por ${formatMonthsAsYears(months)}</p>
        <p>Para juntar ${formatBRL(cost)}, guardando esse valor todo mês a uma rentabilidade estimada de
        ${rateAnnual}% ao ano (ex: reserva em Tesouro Selic ou CDB de liquidez diária).</p>
      `;

      if (destination) {
        flightLink.href = buildFlightSearchUrl(origin, destination);
        flightLink.hidden = false;
      } else {
        flightLink.hidden = true;
      }

      if (name && cost > 0 && isFinite(months)) {
        const goals = loadGoals();
        goals.push({
          id: Date.now(),
          name,
          cost,
          months: Math.ceil(months),
          monthlyAmount,
          origin,
          destination,
        });
        saveGoals(goals);
        renderGoalsList();
      }
    }
  });
}

function renderGoalsList() {
  const goals = loadGoals();
  const listEl = document.getElementById('goalsList');
  const titleEl = document.getElementById('goalsListTitle');
  listEl.innerHTML = '';

  if (goals.length === 0) {
    titleEl.hidden = true;
    return;
  }
  titleEl.hidden = false;

  goals.forEach(goal => {
    const item = document.createElement('div');
    item.className = 'goal-item';
    item.innerHTML = `
      <div class="goal-item-info">
        <span class="goal-item-title">${goal.name}</span>
        <span class="goal-item-meta">${formatBRL(goal.cost)} · ${formatBRL(goal.monthlyAmount)}/mês ·
          ${formatMonthsAsYears(goal.months)}</span>
      </div>
      <button class="goal-remove" data-id="${goal.id}">Remover</button>
    `;
    listEl.appendChild(item);
  });

  listEl.querySelectorAll('.goal-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      const remaining = loadGoals().filter(g => g.id !== id);
      saveGoals(remaining);
      renderGoalsList();
    });
  });
}

/* ------------------------------------------------------------------ *
 * Portfolio builder
 * ------------------------------------------------------------------ */
function renderPortfolio() {
  const profile = loadProfile();
  const empty = document.getElementById('portfolioEmpty');
  const content = document.getElementById('portfolioContent');

  if (!profile) {
    empty.hidden = false;
    content.hidden = true;
    return;
  }
  empty.hidden = true;
  content.hidden = false;

  const rules = PROFILE_RULES[profile.profile];
  document.getElementById('pProfileName').textContent = rules.label;

  const amountInput = document.getElementById('portfolioAmount');
  const disposable = Math.max(profile.income - profile.fixedCosts - profile.variableCosts, 0);
  const defaultAmount = Math.min(disposable * ratioForProfile(rules), disposable);
  if (!amountInput.value) amountInput.value = defaultAmount.toFixed(2);

  function update() {
    const amount = Number(amountInput.value) || 0;
    renderAllocationList(document.getElementById('portfolioBreakdown'), rules.allocation, amount);
  }
  amountInput.addEventListener('input', update);
  update();

  const examplesEl = document.getElementById('portfolioExamples');
  examplesEl.innerHTML = '';
  rules.allocation.forEach(item => {
    const examples = rules.examples[item.name] || [];
    const card = document.createElement('div');
    card.className = 'example-card';
    card.innerHTML = `
      <h4>${item.name}</h4>
      <ul>${examples.map(ex => `<li>${ex}</li>`).join('')}</ul>
    `;
    examplesEl.appendChild(card);
  });
}

/* ------------------------------------------------------------------ *
 * Init
 * ------------------------------------------------------------------ */
document.addEventListener('DOMContentLoaded', () => {
  const activateTab = initTabs();
  initQuiz(activateTab);
  initCalculator();
  initGoals();
  renderGoalsList();

  if (loadProfile()) {
    renderDashboard();
  }
});
