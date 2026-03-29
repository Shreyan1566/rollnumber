const el = (id) => document.getElementById(id);

// Gate
const gateConsent = el('gateConsent');
const gateAccept  = el('gateAccept');

// App elements
const scanForm        = el('scanForm');
const startBtn        = el('startBtn');
const cancelBtn       = el('cancelBtn');
const progressSection = el('progressSection');
const resultSection   = el('resultSection');
const terminalBody    = el('terminalBody');
const progressBar     = el('progressBar');
const delaySlider     = el('delay');
const delayDisplay    = el('delayValue');
const logCountEl      = el('logCount');
const sysStatusEl     = el('sysStatus');
const sysStatusText   = el('sysStatusText');

let eventSource     = null;
let scanRunning     = false;
let cancelRequested = false;
let foundData       = null;
let logEntryCount   = 0;
let scanStartTime   = null;
let elapsedInterval = null;

const IS_VERCEL = !['localhost', '127.0.0.1'].includes(location.hostname);

// ─── Gate ───────────────────────────────────────────

gateConsent.addEventListener('change', function () {
  gateAccept.disabled = !this.checked;
});

gateAccept.addEventListener('click', () => {
  if (!gateConsent.checked) return;
  sessionStorage.setItem('tsbie-audit-accepted', 'true');
  el('gate').style.animation = 'fadeOut 0.25s ease forwards';
  setTimeout(() => {
    el('gate').style.display = 'none';
    el('app').style.display = '';
    el('app').style.animation = 'fadeIn 0.4s ease';
  }, 240);
});

if (sessionStorage.getItem('tsbie-audit-accepted') === 'true') {
  el('gate').style.display = 'none';
  el('app').style.display = '';
}

// ─── Delay slider ───────────────────────────────────

delaySlider.addEventListener('input', () => {
  delayDisplay.textContent = `${delaySlider.value}ms`;
});

// ─── Form submit ────────────────────────────────────

scanForm.addEventListener('submit', (e) => {
  e.preventDefault();
  startScan();
});

// ─── Cancel ─────────────────────────────────────────

cancelBtn.addEventListener('click', () => {
  cancelRequested = true;
  if (eventSource) { eventSource.close(); eventSource = null; }
  stopTimer();
  resetControls();
  log('Audit cancelled by user.', 'warning');
  setChip('Cancelled', 'warn');
  setNavStatus('CANCELLED', 'amber');
});

// ─── Download ────────────────────────────────────────

el('downloadBtn').addEventListener('click', () => {
  if (!foundData) return;
  const ext  = foundData.contentType?.includes('pdf') ? 'pdf' : 'html';
  const blob = new Blob([foundData.html], { type: foundData.contentType || 'text/html' });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement('a'), {
    href: url,
    download: `HALLTICKET_${foundData.roll}_${foundData.dob.replace(/\//g, '-')}.${ext}`,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

// ─── Preview ─────────────────────────────────────────

el('viewBtn').addEventListener('click', () => {
  if (!foundData) return;
  const container = el('hallTicketPreview');
  if (container.querySelector('iframe')) {
    container.innerHTML = '';
    el('viewBtn').innerHTML = eyeIcon() + ' Preview';
    return;
  }
  const blob = new Blob([foundData.html], { type: 'text/html' });
  const iframe = Object.assign(document.createElement('iframe'), {
    src: URL.createObjectURL(blob),
    sandbox: 'allow-same-origin',
  });
  container.innerHTML = '';
  container.appendChild(iframe);
  el('viewBtn').innerHTML = eyeIcon() + ' Hide';
});

// ─── New Scan ─────────────────────────────────────────

el('newScanBtn').addEventListener('click', () => {
  resultSection.classList.add('hidden');
  progressSection.classList.add('hidden');
  el('hallTicketPreview').innerHTML = '';
  el('roll').value = '';
  el('roll').focus();
  foundData = null;
  setNavStatus('IDLE', 'green');
});

// ─── Timer ───────────────────────────────────────────

function startTimer() {
  scanStartTime = Date.now();
  elapsedInterval = setInterval(() => {
    const secs = Math.floor((Date.now() - scanStartTime) / 1000);
    const m = Math.floor(secs / 60), s = secs % 60;
    el('elapsedTime').textContent = m > 0 ? `${m}m ${s}s` : `${s}s`;
  }, 1000);
}

function stopTimer() {
  if (elapsedInterval) { clearInterval(elapsedInterval); elapsedInterval = null; }
}

function getElapsedStr() {
  if (!scanStartTime) return '0s';
  const secs = Math.floor((Date.now() - scanStartTime) / 1000);
  const m = Math.floor(secs / 60), s = secs % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

// ─── Status indicators ───────────────────────────────

function setNavStatus(text, color) {
  if (!sysStatusEl) return;
  sysStatusText.textContent = text;
  const dot = sysStatusEl.querySelector('.sys-status-dot');
  if (dot) {
    const colors = { green: 'var(--green)', amber: 'var(--yellow)', red: 'var(--red)', blue: 'var(--cyan)' };
    dot.style.background = colors[color] || colors.green;
  }
}

function setChip(text, type) {
  const chip = el('scanStatus');
  chip.textContent = text;
  chip.className = 'status-chip' + (type ? ` ${type}` : '');
}

// ─── Main scan entry ─────────────────────────────────

function startScan() {
  const roll      = el('roll').value.trim();
  const startDate = el('startDate').value;
  const endDate   = el('endDate').value;
  const delay     = parseInt(delaySlider.value);

  if (!roll) { shake(el('roll')); return; }

  foundData       = null;
  cancelRequested = false;
  logEntryCount   = 0;

  resultSection.classList.add('hidden');
  el('hallTicketPreview').innerHTML = '';
  progressSection.classList.remove('hidden');
  terminalBody.innerHTML = '';
  progressBar.style.width      = '0%';
  progressBar.style.background = '';
  el('attemptCount').textContent    = '0';
  el('progressPercent').textContent = '0%';
  el('currentDob').textContent      = '—';
  el('elapsedTime').textContent     = '0s';
  updateLogCount();
  setChip('Connecting');
  setNavStatus('SCANNING', 'blue');

  startBtn.disabled = true;
  startBtn.innerHTML = playIcon() + ' Scanning...';
  cancelBtn.disabled = false;

  startTimer();
  setTimeout(() => progressSection.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);

  if (IS_VERCEL) {
    startPolling(roll, startDate, endDate, delay);
  } else {
    startSSE(roll, startDate, endDate, delay);
  }
}

// ─── SSE Mode ─────────────────────────────────────────

function startSSE(roll, startDate, endDate, delay) {
  const params = new URLSearchParams({ roll, startDate, endDate, delay });
  eventSource  = new EventSource(`/api/scan?${params}`);

  eventSource.addEventListener('init', () => {
    setChip('Running');
    log('Connected — starting security audit...', 'success');
  });

  eventSource.addEventListener('status', (e) => {
    const d = JSON.parse(e.data);
    log(d.message, d.type);
  });

  eventSource.addEventListener('attempt', (e) => {
    const d = JSON.parse(e.data);
    el('attemptCount').textContent    = d.count;
    el('progressPercent').textContent = `${d.progress}%`;
    el('currentDob').textContent      = d.dob;
    progressBar.style.width = `${d.progress}%`;
    setChip('Scanning');
    log(`Testing ${d.dob} → [HTTP 404]`, 'attempt');
  });

  eventSource.addEventListener('fail', (e) => {
    const d = JSON.parse(e.data);
    log(`Testing ${d.dob} → [HTTP 404]`, 'fail');
  });

  eventSource.addEventListener('found', (e) => {
    const d = JSON.parse(e.data);
    foundData = d;
    log('', 'spacer');
    log(`>> MATCH — DOB: ${d.dob} [HTTP 200 OK]`, 'found');
    log('Record retrieved successfully.', 'success');
    showResult(d.roll, d.dob);
  });

  eventSource.addEventListener('scan_error', (e) => {
    const d = JSON.parse(e.data);
    log(`Error: ${d.message}`, 'error');
  });

  eventSource.addEventListener('done', (e) => {
    const d = JSON.parse(e.data);
    if (eventSource) { eventSource.close(); eventSource = null; }
    stopTimer();

    if (d.success) {
      setChip('Found', 'ok');
      setNavStatus('FOUND', 'green');
      progressBar.style.width      = '100%';
      progressBar.style.background = 'linear-gradient(90deg, var(--green), var(--cyan))';
    } else {
      const labels = { cancelled: 'Cancelled', rate_limited: 'Rate Limited', not_found: 'Not Found', error: 'Error' };
      setChip(labels[d.reason] || 'Done', 'warn');
      setNavStatus(labels[d.reason]?.toUpperCase() || 'DONE', 'amber');
    }
    resetControls();
  });

  eventSource.onerror = () => {
    log('Connection lost. Please retry.', 'warning');
    if (eventSource) { eventSource.close(); eventSource = null; }
    stopTimer();
    resetControls();
    setChip('Disconnected', 'warn');
    setNavStatus('DISCONNECTED', 'red');
  };
}

// ─── Polling Mode (Vercel) ────────────────────────────

async function startPolling(roll, startDateStr, endDateStr, delayMs) {
  scanRunning = true;

  const start     = parseDate(startDateStr);
  const end       = parseDate(endDateStr);
  const totalDays = Math.round((end - start) / 86400000) + 1;

  log(`Target: ${roll}`, 'info');
  log(`Range: ${fmtDate(start)} → ${fmtDate(end)} (${totalDays} dates)`, 'info');
  log(`Interval: ${delayMs}ms`, 'info');
  log('Initiating automated audit...', 'success');
  setChip('Running');

  let current = new Date(start);
  let count   = 0;

  while (current <= end && !cancelRequested) {
    count++;
    const dob      = fmtDate(current);
    const progress = Math.round((count / totalDays) * 100);

    el('attemptCount').textContent    = count;
    el('progressPercent').textContent = `${progress}%`;
    el('currentDob').textContent      = dob;
    progressBar.style.width           = `${progress}%`;
    setChip('Scanning');

    try {
      const res = await fetch('/api/scan', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ roll, dob }),
      });

      if (!res.ok) {
        log(`Testing ${dob} → [HTTP ${res.status}]`, 'error');
        current.setDate(current.getDate() + 1);
        continue;
      }

      const data = await res.json();

      if (data.rateLimited) {
        log('Rate limiting detected. Halting.', 'error');
        setChip('Rate Limited', 'warn');
        setNavStatus('RATE_LIMITED', 'red');
        break;
      }

      if (data.success) {
        foundData = { roll, dob, html: data.html, contentType: data.contentType };
        log('', 'spacer');
        log(`>> MATCH — DOB: ${dob} [HTTP 200 OK]`, 'found');
        log('Record retrieved successfully.', 'success');
        setChip('Found', 'ok');
        setNavStatus('FOUND', 'green');
        progressBar.style.width      = '100%';
        progressBar.style.background = 'linear-gradient(90deg, var(--green), var(--cyan))';
        showResult(roll, dob);
        stopTimer();
        resetControls();
        scanRunning = false;
        return;
      } else {
        log(`Testing ${dob} → [HTTP 404]`, 'attempt');
      }
    } catch (err) {
      log(`Testing ${dob} → [Error: ${err.message}]`, 'error');
    }

    current.setDate(current.getDate() + 1);
    if (current <= end && !cancelRequested && delayMs > 0) await sleep(delayMs);
  }

  stopTimer();

  if (cancelRequested) {
    log('Audit cancelled.', 'warning');
    setChip('Cancelled', 'warn');
    setNavStatus('CANCELLED', 'amber');
  } else if (current > end) {
    log('Audit complete — no match found in range.', 'warning');
    setChip('Not Found', 'warn');
    setNavStatus('NOT_FOUND', 'amber');
  }

  resetControls();
  scanRunning = false;
}

// ─── Helpers ─────────────────────────────────────────

function showResult(roll, dob) {
  el('resultRoll').textContent     = roll;
  el('resultDob').textContent      = dob;
  el('resultAttempts').textContent = el('attemptCount').textContent;
  el('resultTime').textContent     = getElapsedStr();
  resultSection.classList.remove('hidden');
  setTimeout(() => resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
}

function resetControls() {
  startBtn.disabled = false;
  startBtn.innerHTML = playIcon() + ' Launch Scan';
  cancelBtn.disabled = true;
}

function log(text, cls = 'dim') {
  if (text === '' || cls === 'spacer') {
    const sp = document.createElement('div');
    sp.style.height = '5px';
    terminalBody.appendChild(sp);
    return;
  }
  logEntryCount++;
  updateLogCount();
  const line = document.createElement('div');
  line.className = `tl tl-${cls}`;
  line.textContent = text;
  terminalBody.appendChild(line);
  terminalBody.scrollTop = terminalBody.scrollHeight;
  while (terminalBody.children.length > 600) terminalBody.removeChild(terminalBody.firstChild);
}

function updateLogCount() {
  if (logCountEl) logCountEl.textContent = `${logEntryCount} entr${logEntryCount === 1 ? 'y' : 'ies'}`;
}

function playIcon() {
  return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
}

function eyeIcon() {
  return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
}

function shake(el) {
  el.style.animation = 'none';
  void el.offsetHeight;
  el.style.animation = 'shake 0.35s ease';
  el.style.borderColor = 'var(--red)';
  setTimeout(() => { el.style.borderColor = ''; el.style.animation = ''; }, 800);
}

function fmtDate(d) {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function parseDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
