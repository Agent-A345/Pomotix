/* ===================================================
   ZENO — Focus Timer | script.js
   Precise RAF-based timer, Web Audio, localStorage,
   tasks, focus sounds, confetti, stats chart
=================================================== */

/* ── Constants ────────────────────────────────── */
const RING_RADIUS   = 120;
const RING_CIRC     = 2 * Math.PI * RING_RADIUS; // ≈ 753.98
const LS_KEY        = 'zeno_state';
const LS_STATS_KEY  = 'zeno_stats';
const LS_TASKS_KEY  = 'zeno_tasks';

/* ── DOM Refs ─────────────────────────────────── */
const $ = id => document.getElementById(id);

const el = {
  timerDisplay:  $('timerDisplay'),
  timerLabel:    $('timerLabel'),
  ringProgress:  $('ringProgress'),
  progressBar:   $('progressBar'),
  pulseRing:     $('pulseRing'),
  pomDots:       $('pomDots').querySelectorAll('.pom-dot'),
  startPauseBtn: $('startPauseBtn'),
  resetBtn:      $('resetBtn'),
  skipBtn:       $('skipBtn'),
  taskInput:     $('taskInput'),
  addTaskBtn:    $('addTaskBtn'),
  taskList:      $('taskList'),
  taskCount:     $('taskCount'),
  statToday:     $('statToday'),
  statFocus:     $('statFocus'),
  statStreak:    $('statStreak'),
  themeToggle:   $('themeToggle'),
  settingsToggle:$('settingsToggle'),
  statsToggle:   $('statsToggle'),
  settingsOverlay:$('settingsOverlay'),
  statsOverlay:  $('statsOverlay'),
  settingsClose: $('settingsClose'),
  statsClose:    $('statsClose'),
  setWork:       $('setWork'),
  setShort:      $('setShort'),
  setLong:       $('setLong'),
  toggleSound:   $('toggleSound'),
  toggleAutoBreak:$('toggleAutoBreak'),
  toggleAutoWork: $('toggleAutoWork'),
  toggleNotify:  $('toggleNotify'),
  saveSettings:  $('saveSettings'),
  volumeSlider:  $('volumeSlider'),
  bigStatToday:  $('bigStatToday'),
  bigStatTotal:  $('bigStatTotal'),
  bigStatFocus:  $('bigStatFocus'),
  statsChart:    $('statsChart'),
  suggestionText:$('suggestionText'),
  confettiCanvas:$('confettiCanvas'),
  modePills:     document.querySelectorAll('.mode-pill'),
  soundBtns:     document.querySelectorAll('.sound-btn'),
};

/* ── App State ────────────────────────────────── */
let state = {
  mode:         'work',     // 'work' | 'shortBreak' | 'longBreak'
  running:      false,
  elapsed:      0,          // ms elapsed in current session
  totalSecs:    25 * 60,    // total seconds for current mode
  pomCount:     0,          // 0–3 (done this cycle)
  settings: {
    work:        25,
    shortBreak:  5,
    longBreak:   20,
    sound:       true,
    autoBreak:   true,
    autoWork:    false,
    notify:      false,
  },
  theme:  'dark',
  lastTs: null,             // RAF timestamp
};

/* ── Web Audio Context ────────────────────────── */
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

/* ── Beep Alert ───────────────────────────────── */
function playBeep(freq = 440, dur = 0.4, vol = 0.4, type = 'sine') {
  try {
    const ctx  = getAudioCtx();
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + dur);
  } catch(e) { /* silent */ }
}

function playSessionEnd() {
  [600, 750, 900].forEach((f, i) => {
    setTimeout(() => playBeep(f, 0.5, 0.35, 'sine'), i * 200);
  });
}

/* ── Focus Sounds (Procedural) ─────────────────── */
let activeSoundNode = null;
let activeSoundType = null;
let soundVolume     = 0.3;

function stopFocusSound() {
  if (activeSoundNode) {
    try {
      activeSoundNode.masterGain.gain.setTargetAtTime(0, getAudioCtx().currentTime, 0.5);
      setTimeout(() => { try { activeSoundNode.stop?.(); } catch(e){} }, 800);
    } catch(e){}
    activeSoundNode = null;
  }
  activeSoundType = null;
  el.soundBtns.forEach(b => b.setAttribute('aria-pressed', 'false'));
}

function startFocusSound(type) {
  const ctx = getAudioCtx();
  const masterGain = ctx.createGain();
  masterGain.connect(ctx.destination);
  masterGain.gain.setValueAtTime(0, ctx.currentTime);
  masterGain.gain.setTargetAtTime(soundVolume, ctx.currentTime, 0.5);

  let stopFn;

  if (type === 'rain') {
    // Pink-ish noise with rain-drop clicks
    const bufSize = ctx.sampleRate * 2;
    const buf  = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
    for (let i = 0; i < bufSize; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886*b0 + w*0.0555179; b1 = 0.99332*b1 + w*0.0750759;
      b2 = 0.96900*b2 + w*0.1538520; b3 = 0.86650*b3 + w*0.3104856;
      b4 = 0.55000*b4 + w*0.5329522; b5 = -0.7616*b5 - w*0.0168980;
      data[i] = (b0+b1+b2+b3+b4+b5+b6+w*0.5362) / 7;
      b6 = w * 0.115926;
    }
    const src  = ctx.createBufferSource();
    src.buffer = buf;
    src.loop   = true;
    const lp   = ctx.createBiquadFilter();
    lp.type    = 'lowpass';
    lp.frequency.value = 2800;
    src.connect(lp);
    lp.connect(masterGain);
    src.start();
    stopFn = () => src.stop();

  } else if (type === 'white') {
    // Ocean-wave style filtered white noise
    const bufSize = ctx.sampleRate * 3;
    const buf  = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const src  = ctx.createBufferSource();
    src.buffer = buf;
    src.loop   = true;
    const lp   = ctx.createBiquadFilter();
    lp.type    = 'lowpass';
    lp.frequency.value = 800;
    const wave = ctx.createOscillator();
    const wg   = ctx.createGain();
    wave.frequency.value = 0.12;
    wg.gain.value = 0.3;
    wave.connect(wg);
    wg.connect(lp.frequency);
    src.connect(lp);
    lp.connect(masterGain);
    src.start();
    wave.start();
    stopFn = () => { src.stop(); wave.stop(); };

  } else if (type === 'cafe') {
    // Cafe: gentle noise + occasional voice-like formant
    const bufSize = ctx.sampleRate * 2;
    const buf  = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = (Math.random()*2-1) * 0.3;
    const src  = ctx.createBufferSource();
    src.buffer = buf;
    src.loop   = true;
    const bp   = ctx.createBiquadFilter();
    bp.type    = 'bandpass';
    bp.frequency.value = 1200;
    bp.Q.value = 0.8;
    src.connect(bp);
    bp.connect(masterGain);
    src.start();
    stopFn = () => src.stop();

  } else if (type === 'fire') {
    // Fire: very low-pass pink noise
    const bufSize = ctx.sampleRate * 2;
    const buf  = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0=0,b1=0,b2=0;
    for (let i = 0; i < bufSize; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886*b0 + w*0.0555179;
      b1 = 0.99332*b1 + w*0.0750759;
      b2 = 0.96900*b2 + w*0.1538520;
      data[i] = (b0+b1+b2) / 3 * 0.6;
    }
    const src  = ctx.createBufferSource();
    src.buffer = buf;
    src.loop   = true;
    const lp   = ctx.createBiquadFilter();
    lp.type    = 'lowpass';
    lp.frequency.value = 400;
    src.connect(lp);
    lp.connect(masterGain);
    src.start();
    stopFn = () => src.stop();
  }

  activeSoundNode = { masterGain, stop: stopFn };
}

/* ── Timer Core (RAF) ─────────────────────────── */
let rafId = null;

function tick(ts) {
  if (!state.running) return;
  if (state.lastTs !== null) {
    state.elapsed += (ts - state.lastTs);
  }
  state.lastTs = ts;

  const totalMs   = state.totalSecs * 1000;
  const remaining = Math.max(totalMs - state.elapsed, 0);

  renderTimer(remaining, totalMs);

  if (remaining <= 0) {
    onSessionEnd();
    return;
  }

  rafId = requestAnimationFrame(tick);
}

function startTimer() {
  if (state.running) return;
  state.running = true;
  state.lastTs  = null;
  document.body.classList.add('running');
  rafId = requestAnimationFrame(tick);
  saveState();
}

function pauseTimer() {
  state.running = false;
  state.lastTs  = null;
  document.body.classList.remove('running');
  if (rafId) cancelAnimationFrame(rafId);
  saveState();
}

function resetTimer() {
  pauseTimer();
  state.elapsed = 0;
  renderTimer(state.totalSecs * 1000, state.totalSecs * 1000);
  el.pulseRing.classList.remove('pulsing');
  saveState();
}

function toggleTimer() {
  state.running ? pauseTimer() : startTimer();
}

/* ── Session End ──────────────────────────────── */
function onSessionEnd() {
  cancelAnimationFrame(rafId);
  state.running = false;
  state.lastTs  = null;
  document.body.classList.remove('running');

  if (state.settings.sound) playSessionEnd();

  const wasWork = state.mode === 'work';

  if (wasWork) {
    state.pomCount = (state.pomCount + 1) % 4;
    recordSession();
    updateDots();

    if (state.pomCount === 0) {
      // completed 4 — long break
      launchConfetti();
      showToast('🎉 4 pomodoros done! Long break earned.');
      sendNotification('Zeno', 'Long break time! You earned it 🎉');
      switchMode('longBreak');
      if (state.settings.autoBreak) setTimeout(startTimer, 800);
    } else {
      showToast('✓ Work session done! Short break.');
      sendNotification('Zeno', 'Short break time! 5 minutes.');
      switchMode('shortBreak');
      if (state.settings.autoBreak) setTimeout(startTimer, 800);
    }
  } else {
    showToast('Break over — back to work!');
    sendNotification('Zeno', 'Time to focus again!');
    switchMode('work');
    if (state.settings.autoWork) setTimeout(startTimer, 800);
  }

  saveState();
}

/* ── Mode Switching ───────────────────────────── */
function switchMode(mode, fromUI = false) {
  state.mode    = mode;
  state.elapsed = 0;
  state.totalSecs = {
    work:       state.settings.work,
    shortBreak: state.settings.shortBreak,
    longBreak:  state.settings.longBreak,
  }[mode] * 60;

  document.body.setAttribute('data-mode', mode);

  el.modePills.forEach(p => {
    const active = p.dataset.mode === mode;
    p.classList.toggle('active', active);
    p.setAttribute('aria-selected', active);
  });

  const labels = { work: 'Focus', shortBreak: 'Rest', longBreak: 'Recharge' };
  el.timerLabel.textContent = labels[mode];

  el.pulseRing.classList.remove('pulsing');
  renderTimer(state.totalSecs * 1000, state.totalSecs * 1000);

  // Mode transition animation
  document.body.classList.add('mode-transition');
  setTimeout(() => document.body.classList.remove('mode-transition'), 400);

  if (fromUI) { pauseTimer(); }
  saveState();
}

/* ── Render Timer ─────────────────────────────── */
function renderTimer(remainingMs, totalMs) {
  const totalSecs = Math.ceil(remainingMs / 1000);
  const mins      = Math.floor(totalSecs / 60);
  const secs      = totalSecs % 60;
  const display   = `${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;

  if (el.timerDisplay.textContent !== display) {
    el.timerDisplay.textContent = display;
    document.title = `${display} — Zeno`;
  }

  const frac    = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 1;
  const offset  = RING_CIRC * frac;
  el.ringProgress.style.strokeDashoffset = RING_CIRC - offset;

  el.progressBar.style.width = `${(1 - frac) * 100}%`;

  // Pulse on last 60s
  if (remainingMs <= 60000 && remainingMs > 0 && state.running) {
    el.pulseRing.classList.add('pulsing');
  } else {
    el.pulseRing.classList.remove('pulsing');
  }
}

/* ── Pomodoro Dots ────────────────────────────── */
function updateDots() {
  el.pomDots.forEach((dot, i) => {
    dot.classList.remove('done', 'current');
    if (i < state.pomCount) dot.classList.add('done');
    else if (i === state.pomCount && state.mode === 'work') dot.classList.add('current');
  });
}

/* ── Stats ────────────────────────────────────── */
function getStats() {
  return JSON.parse(localStorage.getItem(LS_STATS_KEY) || '{}');
}

function saveStats(stats) {
  localStorage.setItem(LS_STATS_KEY, JSON.stringify(stats));
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function recordSession() {
  const stats = getStats();
  const key   = todayKey();
  if (!stats[key]) stats[key] = { sessions: 0, focusMins: 0 };
  stats[key].sessions++;
  stats[key].focusMins += state.settings.work;
  saveStats(stats);
  updateStatsDisplay();
}

function updateStatsDisplay() {
  const stats = getStats();
  const key   = todayKey();
  const today = stats[key] || { sessions: 0, focusMins: 0 };
  const total = Object.values(stats).reduce((s,d) => s + d.sessions, 0);

  el.statToday.textContent     = today.sessions;
  el.bigStatToday.textContent  = today.sessions;
  el.bigStatTotal.textContent  = total;

  const focusMins = Object.values(stats).reduce((s,d) => s + d.focusMins, 0);
  const h = Math.floor(focusMins / 60);
  const m = focusMins % 60;
  const focusStr = h > 0 ? `${h}h ${m}m` : `${m}m`;
  el.statFocus.textContent    = focusStr;
  el.bigStatFocus.textContent = focusStr;

  // Streak
  let streak = 0;
  const d = new Date();
  for (let i = 0; i < 365; i++) {
    const k = d.toISOString().slice(0,10);
    if (stats[k] && stats[k].sessions > 0) { streak++; d.setDate(d.getDate()-1); }
    else break;
  }
  el.statStreak.textContent = streak;

  // Smart suggestion
  if (today.sessions >= 4) {
    el.suggestionText.textContent =
      `Great focus today! You've done ${today.sessions} sessions. Consider a longer break.`;
  } else if (today.sessions >= 2) {
    el.suggestionText.textContent = `Halfway there! ${4 - today.sessions} more sessions to go.`;
  } else {
    el.suggestionText.textContent = '';
  }
}

function drawChart() {
  const canvas = el.statsChart;
  const ctx    = canvas.getContext('2d');
  const stats  = getStats();
  const dpr    = window.devicePixelRatio || 1;

  // Build last 7 days
  const days  = [];
  const d     = new Date();
  for (let i = 6; i >= 0; i--) {
    const dd = new Date(d);
    dd.setDate(d.getDate() - i);
    const k = dd.toISOString().slice(0,10);
    days.push({
      label: ['Su','Mo','Tu','We','Th','Fr','Sa'][dd.getDay()],
      value: stats[k]?.sessions || 0,
    });
  }
  const maxVal = Math.max(...days.map(d=>d.value), 1);

  const W = canvas.offsetWidth * dpr;
  const H = 160 * dpr;
  canvas.width  = W;
  canvas.height = H;
  ctx.scale(dpr, dpr);

  const w = canvas.offsetWidth;
  const h = 160;
  ctx.clearRect(0, 0, w, h);

  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const textColor  = isDark ? 'rgba(232,228,220,0.4)'  : 'rgba(26,23,20,0.4)';
  const barColor   = `hsl(${getComputedStyle(document.documentElement).getPropertyValue('--work-hue') || 30}, 80%, 62%)`;
  const barColorDim = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

  const padL = 10, padR = 10, padT = 10, padB = 30;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const barW   = (chartW / days.length) * 0.5;
  const gap    = chartW / days.length;

  ctx.font = `500 11px 'DM Mono', monospace`;
  ctx.textAlign = 'center';

  days.forEach((day, i) => {
    const x    = padL + gap * i + gap / 2;
    const barH = (day.value / maxVal) * chartH;
    const y    = padT + chartH - barH;

    // Empty bar track
    ctx.fillStyle = barColorDim;
    ctx.beginPath();
    ctx.roundRect(x - barW/2, padT, barW, chartH, 4);
    ctx.fill();

    // Value bar
    if (day.value > 0) {
      ctx.fillStyle = barColor;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(x - barW/2, y, barW, barH, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Label
    ctx.fillStyle = textColor;
    ctx.fillText(day.label, x, h - 8);

    // Value (if > 0)
    if (day.value > 0) {
      ctx.fillStyle = barColor;
      ctx.fillText(day.value, x, y - 4);
    }
  });
}

/* ── Browser Notifications ────────────────────── */
function sendNotification(title, body) {
  if (!state.settings.notify) return;
  if (Notification.permission === 'granted') {
    new Notification(title, { body, icon: '' });
  }
}

async function requestNotifyPermission(checked) {
  if (!checked) { state.settings.notify = false; return; }
  try {
    const perm = await Notification.requestPermission();
    state.settings.notify = perm === 'granted';
    el.toggleNotify.checked = perm === 'granted';
    if (perm !== 'granted') showToast('Notifications blocked by browser.');
  } catch(e) {
    state.settings.notify = false;
    el.toggleNotify.checked = false;
  }
}

/* ── Tasks ────────────────────────────────────── */
let tasks = [];

function loadTasks() {
  tasks = JSON.parse(localStorage.getItem(LS_TASKS_KEY) || '[]');
  renderTasks();
}

function saveTasks() {
  localStorage.setItem(LS_TASKS_KEY, JSON.stringify(tasks));
}

function addTask(text) {
  text = text.trim();
  if (!text) return;
  tasks.push({ id: Date.now(), text, done: false });
  saveTasks();
  renderTasks();
}

function toggleTask(id) {
  const t = tasks.find(t => t.id === id);
  if (t) { t.done = !t.done; saveTasks(); renderTasks(); }
}

function deleteTask(id) {
  tasks = tasks.filter(t => t.id !== id);
  saveTasks();
  renderTasks();
}

function renderTasks() {
  el.taskList.innerHTML = '';
  const undone = tasks.filter(t => !t.done);
  const done   = tasks.filter(t =>  t.done);
  const sorted = [...undone, ...done];

  sorted.forEach(task => {
    const li   = document.createElement('li');
    li.className = 'task-item' + (task.done ? ' completed' : '');
    li.innerHTML = `
      <input type="checkbox" class="task-check" aria-label="Mark done" ${task.done ? 'checked' : ''} />
      <span class="task-text">${escHtml(task.text)}</span>
      <button class="task-delete" aria-label="Delete task">✕</button>
    `;
    li.querySelector('.task-check').addEventListener('change', () => toggleTask(task.id));
    li.querySelector('.task-delete').addEventListener('click', () => deleteTask(task.id));
    el.taskList.appendChild(li);
  });

  el.taskCount.textContent = undone.length || tasks.length;
}

function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ── Settings ─────────────────────────────────── */
function loadSettingsUI() {
  const s = state.settings;
  el.setWork.value         = s.work;
  el.setShort.value        = s.shortBreak;
  el.setLong.value         = s.longBreak;
  el.toggleSound.checked   = s.sound;
  el.toggleAutoBreak.checked = s.autoBreak;
  el.toggleAutoWork.checked  = s.autoWork;
  el.toggleNotify.checked  = s.notify;
}

function applySettings() {
  const work  = clamp(parseInt(el.setWork.value)  || 25, 1, 120);
  const short = clamp(parseInt(el.setShort.value) || 5,  1, 60);
  const lng   = clamp(parseInt(el.setLong.value)  || 20, 1, 120);

  state.settings.work        = work;
  state.settings.shortBreak  = short;
  state.settings.longBreak   = lng;
  state.settings.sound       = el.toggleSound.checked;
  state.settings.autoBreak   = el.toggleAutoBreak.checked;
  state.settings.autoWork    = el.toggleAutoWork.checked;

  // Reload current mode duration
  state.totalSecs = {
    work, shortBreak: short, longBreak: lng
  }[state.mode] * 60;
  state.elapsed = 0;
  renderTimer(state.totalSecs * 1000, state.totalSecs * 1000);

  saveState();
  showToast('Settings saved!');
  closeOverlay('settingsOverlay');
}

/* ── Persist State ────────────────────────────── */
function saveState() {
  const saved = {
    mode:      state.mode,
    running:   false, // never save as running
    elapsed:   state.elapsed,
    totalSecs: state.totalSecs,
    pomCount:  state.pomCount,
    settings:  state.settings,
    theme:     state.theme,
  };
  localStorage.setItem(LS_KEY, JSON.stringify(saved));
}

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    Object.assign(state, saved);
    state.running = false;
    state.lastTs  = null;
  } catch(e) {}
}

/* ── Theme ────────────────────────────────────── */
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  saveState();
}

/* ── Confetti ─────────────────────────────────── */
let confettiParticles = [];
let confettiRaf = null;

function launchConfetti() {
  const canvas = el.confettiCanvas;
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');
  const colors = ['#f4a342','#4ecb8d','#60adf5','#f06090','#a78bfa','#fff'];
  confettiParticles = Array.from({ length: 120 }, () => ({
    x:   Math.random() * canvas.width,
    y:   -10,
    r:   Math.random() * 6 + 3,
    d:   Math.random() * Math.PI * 2,
    c:   colors[Math.floor(Math.random() * colors.length)],
    vx:  (Math.random() - 0.5) * 3,
    vy:  Math.random() * 3 + 2,
    vr:  (Math.random() - 0.5) * 0.2,
    life:1,
  }));

  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    confettiParticles.forEach((p, i) => {
      p.x  += p.vx;
      p.y  += p.vy;
      p.d  += p.vr;
      p.vy += 0.05;
      p.life -= 0.005;
      if (p.life <= 0 || p.y > canvas.height + 20) return;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.d);
      ctx.fillStyle = p.c;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillRect(-p.r/2, -p.r/2, p.r, p.r * 0.5);
      ctx.restore();
    });
    confettiParticles = confettiParticles.filter(p => p.life > 0 && p.y < canvas.height + 20);
    if (confettiParticles.length > 0) confettiRaf = requestAnimationFrame(animate);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  if (confettiRaf) cancelAnimationFrame(confettiRaf);
  confettiRaf = requestAnimationFrame(animate);
}

/* ── Toast ────────────────────────────────────── */
function showToast(msg) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

/* ── Overlay Helpers ──────────────────────────── */
function openOverlay(id) {
  document.getElementById(id).classList.add('open');
}

function closeOverlay(id) {
  document.getElementById(id).classList.remove('open');
}

/* ── Utils ────────────────────────────────────── */
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* ── Init ─────────────────────────────────────── */
function init() {
  loadState();
  loadTasks();

  // Apply saved theme
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-mode', state.mode);

  // Sync mode pills
  el.modePills.forEach(p => {
    const active = p.dataset.mode === state.mode;
    p.classList.toggle('active', active);
    p.setAttribute('aria-selected', active);
  });

  // Set label
  const labels = { work: 'Focus', shortBreak: 'Rest', longBreak: 'Recharge' };
  el.timerLabel.textContent = labels[state.mode];

  // Render timer from saved elapsed
  renderTimer(
    Math.max((state.totalSecs * 1000) - state.elapsed, 0),
    state.totalSecs * 1000
  );
  updateDots();
  updateStatsDisplay();
  loadSettingsUI();

  // Volume slider init
  soundVolume = parseFloat(el.volumeSlider.value);

  /* ── Event Listeners ── */

  // Timer controls
  el.startPauseBtn.addEventListener('click', toggleTimer);
  el.resetBtn.addEventListener('click', resetTimer);
  el.skipBtn.addEventListener('click', () => onSessionEnd());

  // Mode pills
  el.modePills.forEach(p => {
    p.addEventListener('click', () => {
      if (state.running) pauseTimer();
      switchMode(p.dataset.mode, true);
    });
  });

  // Task controls
  el.addTaskBtn.addEventListener('click', () => {
    addTask(el.taskInput.value);
    el.taskInput.value = '';
  });
  el.taskInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      addTask(el.taskInput.value);
      el.taskInput.value = '';
    }
  });

  // Sound buttons
  el.soundBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.sound;
      if (activeSoundType === type) {
        stopFocusSound();
      } else {
        stopFocusSound();
        activeSoundType = type;
        btn.setAttribute('aria-pressed', 'true');
        startFocusSound(type);
      }
    });
  });

  // Volume
  el.volumeSlider.addEventListener('input', () => {
    soundVolume = parseFloat(el.volumeSlider.value);
    if (activeSoundNode) {
      activeSoundNode.masterGain.gain.setTargetAtTime(soundVolume, getAudioCtx().currentTime, 0.1);
    }
  });

  // Theme
  el.themeToggle.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    // Redraw chart if open
    if (el.statsOverlay.classList.contains('open')) drawChart();
  });

  // Overlays
  el.settingsToggle.addEventListener('click', () => {
    loadSettingsUI();
    openOverlay('settingsOverlay');
  });
  el.settingsClose.addEventListener('click', () => closeOverlay('settingsOverlay'));
  el.settingsOverlay.addEventListener('click', e => {
    if (e.target === el.settingsOverlay) closeOverlay('settingsOverlay');
  });

  el.statsToggle.addEventListener('click', () => {
    updateStatsDisplay();
    openOverlay('statsOverlay');
    setTimeout(drawChart, 50);
  });
  el.statsClose.addEventListener('click', () => closeOverlay('statsOverlay'));
  el.statsOverlay.addEventListener('click', e => {
    if (e.target === el.statsOverlay) closeOverlay('statsOverlay');
  });

  // Settings save
  el.saveSettings.addEventListener('click', applySettings);

  // Notify toggle
  el.toggleNotify.addEventListener('change', e => {
    requestNotifyPermission(e.target.checked);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      toggleTimer();
    } else if (e.key === 'r' || e.key === 'R') {
      resetTimer();
    } else if (e.key === 'Escape') {
      closeOverlay('settingsOverlay');
      closeOverlay('statsOverlay');
    }
  });

  // Resize → redraw chart if open
  window.addEventListener('resize', () => {
    if (el.statsOverlay.classList.contains('open')) drawChart();
    el.confettiCanvas.width  = window.innerWidth;
    el.confettiCanvas.height = window.innerHeight;
  });

  // Visibility change — pause if hidden (optional UX)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.running) {
      // Just let it run — state is saved periodically
      saveState();
    }
  });

  // Save state periodically while running (every 5s)
  setInterval(() => { if (state.running) saveState(); }, 5000);
}

/* ── Boot ─────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', init);
