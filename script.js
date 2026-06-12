/* ══════════════════════════════════════════
   ENENSYS Sales Intelligence — script.js v4
   ══════════════════════════════════════════ */

const SUPABASE_URL  = 'https://uflolyqkumtmvdhlkksx.supabase.co'
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVmbG9seXFrdW10bXZkaGxra3N4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA4OTk0MzAsImV4cCI6MjA5NjQ3NTQzMH0.pXBQa3pd5Ek5ciwazGdwYZLDUm_HWNoZpgPh_ad1yjc'
const ANTHROPIC_KEY = '' // Add: 'sk-ant-...'

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON)

let currentUser    = null
let currentProfile = null
let allReports     = []
let currentReport  = null
let allProfiles    = []

// ── HELPERS (top-level — used everywhere) ─────────────────
function initials(name)  { return (name||'').trim().split(' ').filter(Boolean).map(n=>n[0]).join('').toUpperCase().slice(0,2)||'?' }
function timeAgo(date) {
  const d = Math.floor((Date.now() - new Date(date)) / 1000)
  if (d < 60) return 'just now'
  if (d < 3600) return Math.floor(d/60) + 'm ago'
  if (d < 86400) return Math.floor(d/3600) + 'h ago'
  return Math.floor(d/86400) + 'd ago'
}
function scoreBadge(s) {
  const m = { high:['badge-high','High potential'], medium:['badge-medium','Medium'], low:['badge-low','Low'], unanalyzed:['badge-unanalyzed','Pending'] }
  const [c,l] = m[s]||m.unanalyzed
  return `<span class="badge ${c}">${l}</span>`
}
function stagePill(stage) {
  const map = { prospecting:'#94a3b8', qualification:'#f59e0b', demo:'#8b5cf6', proposal:'#3b82f6', negotiation:'#f97316', closed_won:'#22c55e', closed_lost:'#ef4444' }
  const labels = { prospecting:'Prospecting', qualification:'Qualification', demo:'Demo', proposal:'Proposal', negotiation:'Negotiation', closed_won:'Won', closed_lost:'Lost' }
  const color = map[stage]||'#94a3b8'
  return `<span style="font-size:0.68rem;font-weight:600;padding:2px 7px;border-radius:10px;background:${color}20;color:${color}">${labels[stage]||stage}</span>`
}
function copyText(id) { const el=document.getElementById(id); if(!el) return; el.select(); document.execCommand('copy') }
function formatAmount(n) { return n>=1000?(n/1000).toFixed(0)+'k':(n||0).toString() }

// ── LAST VISITED ──────────────────────────
function saveLastVisited(page, reportId=null) {
  localStorage.setItem('si-last-page', page)
  if (reportId) localStorage.setItem('si-last-report', reportId)
}
function restoreLastVisited() {
  try {
    const page = localStorage.getItem('si-last-page')
    const reportId = localStorage.getItem('si-last-report')
    if (page === 'report-detail' && reportId) {
      openReport(reportId)
    } else if (page && page !== 'new-report' && document.getElementById('page-' + page)) {
      showPage(page)
    } else {
      showPage('today')
    }
  } catch(e) { console.error('restore', e); showPage('reports') }
}

// ── BREADCRUMB ────────────────────────────
function updateBreadcrumb(parts) {
  const el = document.getElementById('breadcrumb')
  if (!el) return
  el.innerHTML = parts.map((p, i) =>
    i < parts.length - 1
      ? `<span class="bc-link" onclick="${p.action||''}">${p.label}</span><span class="bc-sep">›</span>`
      : `<span class="bc-current">${p.label}</span>`
  ).join('')
  el.style.display = 'flex'
}

// ── FOCUS MODE ────────────────────────────
let focusMode = false
function toggleSettings() {
  const panel = document.getElementById('settings-panel')
  if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none'
}
function toggleFocusMode() {
  focusMode = !focusMode
  document.querySelector('.sidebar').style.display = focusMode ? 'none' : ''
  document.getElementById('btn-focus').textContent = focusMode ? '⊠ Exit Focus' : '⊡ Focus'
  toast(focusMode ? 'Focus mode on — sidebar hidden' : 'Focus mode off', 'info')
}

// ── DENSITY ───────────────────────────────
const densities = ['compact', 'comfortable', 'spacious']
let currentDensity = localStorage.getItem('si-density') || 'comfortable'
function applyDensity(d) {
  currentDensity = d
  localStorage.setItem('si-density', d)
  document.body.setAttribute('data-density', d)
  document.querySelectorAll('.density-btn').forEach(b => b.classList.toggle('active', b.dataset.d === d))
}

// ── FONT SIZE ─────────────────────────────
let fontSize = parseInt(localStorage.getItem('si-fontsize') || '14')
function applyFontSize(size) {
  fontSize = Math.max(12, Math.min(18, size))
  localStorage.setItem('si-fontsize', fontSize)
  document.documentElement.style.setProperty('--base-font', fontSize + 'px')
  const slider = document.getElementById('font-slider')
  if (slider) slider.value = fontSize
  const label = document.getElementById('font-size-label')
  if (label) label.textContent = fontSize + 'px'
}

// ── COMPANY AUTOCOMPLETE ──────────────────
function setupCompanyAutocomplete() {
  const input = document.getElementById('nr-company')
  if (!input) return
  let dropdown = document.getElementById('company-ac-dropdown')
  if (!dropdown) {
    dropdown = document.createElement('div')
    dropdown.id = 'company-ac-dropdown'
    dropdown.className = 'ac-dropdown'
    input.parentNode.style.position = 'relative'
    input.parentNode.appendChild(dropdown)
  }
  input.addEventListener('input', () => {
    const q = input.value.toLowerCase().trim()
    if (!q || q.length < 2) { dropdown.style.display = 'none'; return }
    const matches = allCompanies?.filter(c => c.name.toLowerCase().includes(q)).slice(0,5) || []
    if (!matches.length) { dropdown.style.display = 'none'; return }
    dropdown.innerHTML = matches.map(c =>
      `<div class="ac-item" onclick="selectCompany('${c.id}','${c.name.replace(/'/g,"\\'")}')">
        <span class="ac-name">${c.name}</span>
        <span class="ac-sub">${c.country||''} ${c.sector?'· '+c.sector:''}</span>
      </div>`
    ).join('')
    dropdown.style.display = 'block'
  })
  document.addEventListener('click', e => {
    if (!input.contains(e.target) && !dropdown.contains(e.target)) dropdown.style.display = 'none'
  })
}

function selectCompany(id, name) {
  document.getElementById('nr-company').value = name
  document.getElementById('company-ac-dropdown').style.display = 'none'
  // Auto-fill country if available
  const co = allCompanies?.find(c => c.id === id)
  if (co?.country && !document.getElementById('nr-country').value) {
    document.getElementById('nr-country').value = co.country
  }
}

let allCompanies = []

const OWNER_COLORS = ['#8dc63f','#3b82f6','#8b5cf6','#f59e0b','#ec4899','#06b6d4','#f97316']
const ownerColorMap = {}
function getOwnerColor(ownerId) {
  if (!ownerId) return '#888'
  if (!ownerColorMap[ownerId]) {
    ownerColorMap[ownerId] = OWNER_COLORS[Object.keys(ownerColorMap).length % OWNER_COLORS.length]
  }
  return ownerColorMap[ownerId]
}

// ── SMART PASTE DETECTION ─────────────────
function smartDetectPaste(text) {
  const lower = text.toLowerCase()
  if (lower.includes('linkedin.com/in/') || (text.includes('•') && text.includes('|'))) {
    return 'linkedin'
  }
  if (lower.includes('begin:vcard') || lower.includes('fn:')) return 'vcard'
  if (text.includes('@') && text.split('\n').length < 6) return 'signature'
  return 'text'
}

function parseAndFill(text) {
  if (!text.trim()) return
  const type = smartDetectPaste(text)
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)

  // Show detection badge
  const hint = document.getElementById('paste-hint')
  const typeLabels = { linkedin:'LinkedIn profile', vcard:'VCard contact', signature:'Email signature', text:'Text' }
  hint.textContent = `Detected: ${typeLabels[type]} — auto-filling fields...`
  hint.style.color = 'var(--green-dark)'

  const emailMatch = text.match(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/)
  const linkedinMatch = text.match(/linkedin\.com\/in\/[\w-]+/)
  const phoneMatch = text.match(/[\+]?[\d\s\-().]{8,15}/)

  if (emailMatch) document.getElementById('nr-email').value = emailMatch[0]
  if (linkedinMatch) document.getElementById('nr-linkedin').value = 'https://www.' + linkedinMatch[0]

  // VCard parsing
  if (type === 'vcard') {
    const fn = text.match(/FN:(.*)/i)?.[1]?.trim()
    const org = text.match(/ORG:(.*)/i)?.[1]?.trim()
    const title = text.match(/TITLE:(.*)/i)?.[1]?.trim()
    if (fn) {
      const parts = fn.split(' ')
      document.getElementById('nr-firstname').value = parts[0]
      document.getElementById('nr-lastname').value = parts.slice(1).join(' ')
    }
    if (org) document.getElementById('nr-company').value = org
    if (title) document.getElementById('nr-role').value = title
    return
  }

  // Name detection
  for (const line of lines) {
    if (line.includes('@') || line.includes('http') || line.length > 50) continue
    const words = line.split(/\s+/)
    if (words.length >= 2 && words.length <= 4 && /^[A-Za-zÀ-ÿ\s'-]+$/.test(line)) {
      if (!document.getElementById('nr-firstname').value) {
        document.getElementById('nr-firstname').value = words[0]
        document.getElementById('nr-lastname').value = words.slice(1).join(' ')
        break
      }
    }
  }

  // Job title
  const titleKW = ['CTO','CEO','CFO','COO','VP','Director','Head of','Manager','Engineer','Officer','President','Founder']
  for (const line of lines) {
    if (titleKW.some(k => line.includes(k)) && !document.getElementById('nr-role').value) {
      document.getElementById('nr-role').value = line.replace(/[|•·]/g,'').trim()
      break
    }
  }

  // Company — "at Company" or "@ Company" or line after title
  const atMatch = text.match(/(?:at|@|·|•)\s+([A-Za-z0-9][A-Za-z0-9\s&.,'-]{1,40})/i)
  if (atMatch && !document.getElementById('nr-company').value) {
    document.getElementById('nr-company').value = atMatch[1].trim()
  }

  // Country hints
  const countries = ['France','Germany','UK','United Kingdom','USA','Spain','Italy','Netherlands','Belgium','UAE','Singapore','Japan','Australia']
  for (const c of countries) {
    if (text.includes(c) && !document.getElementById('nr-country').value) {
      document.getElementById('nr-country').value = c
      break
    }
  }
}

// ── URL PREFILL ───────────────────────────
function prefillFromURL() {
  const params = new URLSearchParams(window.location.search)
  const fields = { company:'nr-company', country:'nr-country', role:'nr-role', firstname:'nr-firstname', lastname:'nr-lastname', vertical:'nr-vertical' }
  let any = false
  for (const [param, id] of Object.entries(fields)) {
    if (params.has(param)) {
      const el = document.getElementById(id)
      if (el) { el.value = params.get(param); any = true }
    }
  }
  if (any) showPage('new-report')
}

// ── QUICK NOTE GLOBAL (Q shortcut) ────────
let quickNoteTargetId = null
function openQuickNote(reportId) {
  quickNoteTargetId = reportId || currentReport?.id
  if (!quickNoteTargetId) return
  const modal = document.getElementById('modal-quick-note')
  const r = allReports.find(x => x.id === quickNoteTargetId)
  document.getElementById('qn-title').textContent = r ? `Note for ${r.first_name} ${r.last_name}` : 'Quick Note'
  document.getElementById('qn-text').value = ''
  modal.style.display = ''
  modal.classList.add('open')
  setTimeout(() => document.getElementById('qn-text').focus(), 100)
}
async function saveQuickNote() {
  const text = document.getElementById('qn-text').value.trim()
  if (!text || !quickNoteTargetId) return
  const { data: p } = await sb.from('prospects').select('quick_notes').eq('id', quickNoteTargetId).single()
  const existing = p?.quick_notes || ''
  const timestamp = new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' })
  const newNotes = `[${timestamp}] ${text}\n\n${existing}`.trim()
  await sb.from('prospects').update({ quick_notes: newNotes }).eq('id', quickNoteTargetId)
  document.getElementById('modal-quick-note').classList.remove('open')
  toast('Note saved')
  if (currentReport?.id === quickNoteTargetId) {
    const el = document.getElementById('quick-notes-input')
    if (el) el.value = newNotes
  }
}

// ── HOVER PREVIEW ─────────────────────────
let previewTimeout = null
function showPreview(el, report) {
  if (!report?.report) return
  clearTimeout(previewTimeout)
  previewTimeout = setTimeout(() => {
    let preview = document.getElementById('report-preview-popup')
    if (!preview) {
      preview = document.createElement('div')
      preview.id = 'report-preview-popup'
      preview.className = 'preview-popup'
      document.body.appendChild(preview)
    }
    const r = report.report
    preview.innerHTML = `
      <div class="preview-name">${report.first_name} ${report.last_name}</div>
      <div class="preview-company">${report.companies?.name||''} ${report.country?'· '+report.country:''}</div>
      <div class="preview-divider"></div>
      <div class="preview-summary">${(r.company_summary||'').slice(0,140)}${r.company_summary?.length>140?'...':''}</div>
      <div class="preview-divider"></div>
      <div class="preview-pain"><span class="preview-label">Pain</span>${(r.meddpicc?.identify_pain||'').slice(0,100)}...</div>
      <div class="preview-score">${scoreBadge(report.report_score)} ${r.heat_score?`🔥 ${r.heat_score}/10`:''}</div>`
    const rect = el.getBoundingClientRect()
    preview.style.top = (rect.top + window.scrollY - 10) + 'px'
    preview.style.left = (rect.right + 12) + 'px'
    preview.style.display = 'block'
  }, 600)
}
function hidePreview() {
  clearTimeout(previewTimeout)
  const p = document.getElementById('report-preview-popup')
  if (p) p.style.display = 'none'
}

// ── KEYWORD HIGHLIGHT ─────────────────────
function highlightKeywords(text) {
  if (!text) return ''
  const keywords = ['pain','budget','decision','champion','competitor','timeline','urgent','blocked','risk','opportunity','next step']
  let result = text
  keywords.forEach(kw => {
    const re = new RegExp(`\\b(${kw})\\b`, 'gi')
    result = result.replace(re, '<mark class="kw-highlight">$1</mark>')
  })
  return result
}

// ── SWIPE GESTURES (mobile) ───────────────
function setupSwipeGestures() {
  let startX = 0, startY = 0
  document.addEventListener('touchstart', e => {
    startX = e.touches[0].clientX
    startY = e.touches[0].clientY
  }, { passive: true })
  document.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - startX
    const dy = e.changedTouches[0].clientY - startY
    if (Math.abs(dx) < 60 || Math.abs(dy) > 50) return
    const row = e.target.closest('.report-row')
    if (!row) return
    const id = row.querySelector('[onclick*="openReport"]')?.getAttribute('onclick')?.match(/'([^']+)'/)?.[1]
    if (!id) return
    const r = allReports.find(x => x.id === id)
    if (!r) return
    if (dx > 60) { quickPin(id, e); showSwipeFeedback(row, '⭐ Pinned', '#f59e0b') }
    if (dx < -60) { /* archive on left swipe */ archiveFromList(id, row) }
  }, { passive: true })
}

function showSwipeFeedback(row, msg, color) {
  const fb = document.createElement('div')
  fb.className = 'swipe-feedback'
  fb.style.background = color
  fb.textContent = msg
  row.appendChild(fb)
  setTimeout(() => fb.remove(), 1000)
}

async function archiveFromList(id, row) {
  showSwipeFeedback(row, '📦 Archived', '#666')
  await sb.from('prospects').update({ archived: true }).eq('id', id)
  toast('Archived')
  await loadReports()
}

// ── CUSTOM CONFIRM ────────────────────────
let _confirmResolve = null

function showConfirm({ title, desc, icon='⚠️', okLabel='Confirm', okDanger=false }) {
  return new Promise(resolve => {
    _confirmResolve = resolve
    document.getElementById('confirm-icon').textContent  = icon
    document.getElementById('confirm-title').textContent = title
    document.getElementById('confirm-desc').textContent  = desc
    const okBtn = document.getElementById('confirm-ok-btn')
    okBtn.textContent = okLabel
    okBtn.className = okDanger ? 'btn btn-danger-solid' : 'btn btn-primary'
    const m = document.getElementById('modal-confirm')
    m.style.display = ''
    m.classList.add('open')
  })
}

function resolveConfirm(val) {
  const m = document.getElementById('modal-confirm')
  m.classList.remove('open')
  m.style.display = 'none'
  if (_confirmResolve) { _confirmResolve(val); _confirmResolve = null }
}

function closeConfirm() { resolveConfirm(false) }

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('modal-confirm')?.classList.contains('open')) {
    closeConfirm()
  }
})

// ── TOAST ─────────────────────────────────
function toast(msg, type='success', duration=3000) {
  const container = document.getElementById('toast-container')
  const t = document.createElement('div')
  t.className = `toast toast-${type}`
  t.innerHTML = `<span class="toast-icon">${type==='success'?'✓':type==='error'?'✕':'ℹ'}</span><span>${msg}</span>`
  container.appendChild(t)
  setTimeout(() => t.classList.add('show'), 10)
  setTimeout(() => {
    t.classList.remove('show')
    setTimeout(() => t.remove(), 300)
  }, duration)
}

// ── INIT ──────────────────────────────────
sb.auth.onAuthStateChange(async (event, session) => {
  if (session?.user) {
    currentUser = session.user
    // Show the app IMMEDIATELY so we never get stuck on "Signing in..."
    try { showApp() } catch(e) { console.error('showApp', e) }
    try { await loadProfile() } catch(e) { console.error('profile', e) }
    try { await loadReports() } catch(e) { console.error('reports', e) }
    try { await loadCompanyAccounts() } catch(e) { console.error('companies', e) }
    try { loadAlerts() } catch(e) { console.error('alerts', e) }
    try { setTimeout(maybeAutoScan, 6000) } catch(e) {}
  } else {
    currentUser = null
    document.getElementById('auth-screen').style.display = 'flex'
    document.getElementById('app').style.display = 'none'
  }
})

async function loadProfile() {
  const { data } = await sb.from('profiles').select('*').eq('id', currentUser.id).maybeSingle()
  currentProfile = data || { full_name: '', email: currentUser.email, role: 'sales' }
  const name = data?.full_name || currentUser.email
  document.getElementById('sidebar-username').textContent = name.split(' ')[0]
}

// ── AUTH ──────────────────────────────────
function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((t,i) => t.classList.toggle('active', (i===0&&tab==='login')||(i===1&&tab==='register')))
  document.getElementById('tab-login').style.display    = tab==='login'    ? 'block' : 'none'
  document.getElementById('tab-register').style.display = tab==='register' ? 'block' : 'none'
  document.getElementById('auth-error').style.display   = 'none'
  document.getElementById('auth-success').style.display = 'none'
}

async function login() {
  const email = document.getElementById('login-email').value.trim()
  const password = document.getElementById('login-password').value
  const errEl = document.getElementById('auth-error')
  const btn = document.getElementById('btn-login')
  errEl.style.display = 'none'
  btn.disabled = true; btn.textContent = 'Signing in...'
  const { error } = await sb.auth.signInWithPassword({ email, password })
  btn.disabled = false; btn.textContent = 'Sign In'
  if (error) { errEl.textContent = 'Invalid email or password'; errEl.style.display = 'block' }
  // On success, onAuthStateChange handles showing the app — nothing else to do here
}

async function register() {
  const name = document.getElementById('reg-name').value.trim()
  const email = document.getElementById('reg-email').value.trim()
  const password = document.getElementById('reg-password').value
  const errEl = document.getElementById('auth-error')
  const sucEl = document.getElementById('auth-success')
  const btn = document.getElementById('btn-register')
  errEl.style.display = 'none'; sucEl.style.display = 'none'
  if (!name || !email || password.length < 8) {
    errEl.textContent = 'Please fill all fields (min. 8 character password)'; errEl.style.display = 'block'; return
  }
  btn.disabled = true; btn.textContent = 'Creating...'
  const { error } = await sb.auth.signUp({ email, password, options: { data: { full_name: name } } })
  btn.disabled = false; btn.textContent = 'Create Account'
  if (error) { errEl.textContent = error.message; errEl.style.display = 'block' }
  else { sucEl.textContent = 'Account created! You can now sign in.'; sucEl.style.display = 'block' }
}

async function logout() { await sb.auth.signOut(); location.reload() }
function showApp() {
  document.getElementById('auth-screen').style.display = 'none'
  document.getElementById('app').style.display = 'block'
  try { applyDensity(currentDensity) } catch(e) {}
  try { applyFontSize(fontSize) } catch(e) {}
  try { applyDarkMode() } catch(e) {}
  try { setupSwipeGestures() } catch(e) {}
  try { prefillFromURL() } catch(e) {}
  setTimeout(() => {
    try { setupCompanyAutocomplete() } catch(e) {}
    try { restoreLastVisited() } catch(e) {}
  }, 500)
}
document.getElementById('login-password').addEventListener('keydown', e => { if(e.key==='Enter') login() })

// ── LOAD REPORTS ──────────────────────────
async function loadReports() {
  let { data, error } = await sb.from('prospects')
    .select('id, first_name, last_name, role, email, country, vertical, report, report_score, created_at, updated_at, stage, owner_id, pinned, archived, deleted, next_follow_up, notes, quick_notes, deal_amount, deal_probability, deal_products, deal_competitor, deal_close_date, deal_notes, linkedin_url, source, past_deals, past_contacts, past_interactions, past_context, report_language, company_id, companies(name,country,sector), profiles(full_name,email)')
    .eq('deleted', false)
    .order('created_at', { ascending: false })
  // Fallback: if some new columns don't exist yet in DB, retry with the safe minimal set
  if (error) {
    console.warn('loadReports full select failed, falling back:', error.message)
    const res = await sb.from('prospects')
      .select('id, first_name, last_name, role, email, country, vertical, report, report_score, created_at, updated_at, stage, owner_id, pinned, archived, deleted, next_follow_up, notes, quick_notes, deal_amount, deal_probability, deal_products, deal_competitor, deal_close_date, deal_notes, linkedin_url, source, companies(name,country,sector), profiles(full_name,email)')
      .eq('deleted', false)
      .order('created_at', { ascending: false })
    data = res.data
  }
  allReports = (data || []).map(r => ({ ...r, owner_name: r.profiles?.full_name || '' }))
  const countEl = document.getElementById('reports-count')
  if (countEl) countEl.textContent = allReports.length + ' report' + (allReports.length!==1?'s':'')
  filterReports()
  try { await loadProfiles() } catch(e) {}
  try { await loadCompanyAccounts() } catch(e) {}
}

// ── NAVIGATION ────────────────────────────
function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'))
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  const el = document.getElementById('page-' + page)
  if (el) el.classList.add('active')
  const nav = document.getElementById('nav-' + page)
  if (nav) nav.classList.add('active')
  if (page === 'today')      { renderToday(); saveLastVisited('today') }
  if (page === 'reports')    { filterReports(); renderFollowUpWidget(); saveLastVisited('reports') }
  if (page === 'trash')      { loadTrash() }
  if (page === 'new-report') { resetWizard(); setTimeout(setupCompanyAutocomplete, 100) }
  if (page === 'pipeline')   { renderKanban(); saveLastVisited('pipeline') }
  if (page === 'alerts')     { loadAlerts(); saveLastVisited('alerts') }
  if (page === 'stats')      { renderStats(); saveLastVisited('stats') }
  if (page === 'company-view'){ /* opened via openCompanyView */ }
  if (page === 'companies')   { renderCompaniesList(); saveLastVisited('companies') }
  // Breadcrumb
  const crumbs = {
    'reports':     [{ label:'My Reports' }],
    'new-report':  [{ label:'My Reports', action:"showPage('reports')" }, { label:'New Report' }],
    'trash':       [{ label:'My Reports', action:"showPage('reports')" }, { label:'Trash' }],
    'pipeline':    [{ label:'Pipeline' }],
    'alerts':      [{ label:'Market Watch' }],
    'stats':       [{ label:'Stats' }],
    'profile':     [{ label:'Profile' }],
  }
  if (crumbs[page]) updateBreadcrumb(crumbs[page])
}

// ── REPORTS LIST ──────────────────────────
function renderReportsList() {
  renderOwnerTabs()
  filterReports()
}

function renderOwnerTabs() {
  const el = document.getElementById('owner-tabs')
  if (!el) return
  const owners = {}
  allReports.filter(r => !r.deleted).forEach(r => {
    const name = r.profiles?.full_name || r.profiles?.email || 'Unknown'
    const id = r.owner_id || 'none'
    if (!owners[id]) owners[id] = { name, count:0, id }
    owners[id].count++
  })
  const total = allReports.filter(r => !r.deleted).length
  const active = filterState.owner
  el.innerHTML = '<div class="owner-tab ' + (!active?'active':'') + '" onclick="filterState.owner=\'\';filterReports();renderOwnerTabs()"><span>All team</span><span class="owner-tab-count">' + total + '</span></div>'
    + Object.values(owners).map(o => {
    const color = getOwnerColor(o.id)
    const isActive = active === o.id
    return '<div class="owner-tab ' + (isActive?'active':'') + '" style="' + (isActive?'background:'+color+'15;border-color:'+color+';color:'+color:'') + '" onclick="filterState.owner=\'' + o.id + '\';filterReports();renderOwnerTabs()"><div class="owner-tab-avatar" style="background:'+color+'25;color:'+color+'">' + initials(o.name) + '</div>' + o.name.split(' ')[0] + '<span class="owner-tab-count">' + o.count + '</span></div>'
  }).join('')
}

// ── NEW REPORT FORM ───────────────────────
function showNewReport() {
  showPage('new-report')
  document.getElementById('form-error').style.display = 'none'
}

function handlePaste(e) {
  const text = (e.clipboardData || window.clipboardData).getData('text')
  parseAndFill(text)
}

// (parseAndFill: smart version defined later)

function handleCSV(e) {
  const file = e.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = (ev) => {
    const lines = ev.target.result.split('\n')
    if (lines.length < 2) return
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g,''))
    const values  = lines[1].split(',').map(v => v.trim().replace(/"/g,''))
    const row = {}
    headers.forEach((h,i) => row[h] = values[i] || '')

    const mapping = {
      'nr-firstname': ['first_name','firstname','first name','prénom','prenom'],
      'nr-lastname':  ['last_name','lastname','last name','nom'],
      'nr-role':      ['role','job title','title','poste','position'],
      'nr-company':   ['company','company name','entreprise','account'],
      'nr-email':     ['email','e-mail','mail'],
      'nr-country':   ['country','pays'],
      'nr-offer':     ['offer','product','solution','offre'],
      'nr-linkedin':  ['linkedin','linkedin url'],
    }
    Object.entries(mapping).forEach(([fieldId, keys]) => {
      const match = keys.find(k => row[k])
      if (match) document.getElementById(fieldId).value = row[match]
    })
    document.getElementById('paste-hint').textContent = '✅ CSV imported — review and adjust'
    document.getElementById('paste-hint').style.color = 'var(--green-dark)'
  }
  reader.readAsText(file)
}

async function generateNewReport() {
  const firstName = document.getElementById('nr-firstname').value.trim()
  const lastName  = document.getElementById('nr-lastname').value.trim()
  const company   = document.getElementById('nr-company').value.trim()
  const errEl     = document.getElementById('form-error')

  if (!firstName || !lastName || !company) {
    errEl.textContent = 'First name, last name and company are required'
    errEl.style.display = 'block'
    return
  }

  // Create prospect in DB
  const btn = document.getElementById('wiz-generate')
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Génération...' }
  errEl.style.display = 'none'

  const { data: prospect, error } = await sb.from('prospects').insert({
    first_name:   firstName,
    last_name:    lastName,
    role:         document.getElementById('nr-role').value,
    email:        document.getElementById('nr-email').value,
    country:      document.getElementById('nr-country').value,
    vertical:     document.getElementById('nr-vertical').value,
    linkedin_url: document.getElementById('nr-linkedin').value || null,
    notes:        document.getElementById('nr-offer').value,
    owner_id:     document.getElementById('nr-owner')?.value || currentUser.id,
    stage:        document.getElementById('nr-stage')?.value || 'prospecting',
    next_follow_up: document.getElementById('nr-followup')?.value || null,
    past_deals:        document.getElementById('nr-past-deals')?.value || '',
    past_contacts:     document.getElementById('nr-past-contacts')?.value || '',
    past_interactions: document.getElementById('nr-past-interactions')?.value || '',
    past_context:      document.getElementById('nr-past-context')?.value || '',
    report_objective:  wizObjective || '',
    report_language:   wizLang || 'fr',
    status:       'new',
  }).select().single()

  if (error) {
    errEl.textContent = 'Error: ' + error.message
    errEl.style.display = 'block'
    if (btn) { btn.disabled = false; btn.textContent = '✦ Générer le rapport' }
    return
  }

  // Go to report page and generate
  await loadReports()
  await openReport(prospect.id, true)
  if (btn) { btn.disabled = false; btn.textContent = '✦ Générer le rapport' }
}

// ── OPEN REPORT ───────────────────────────
async function openReport(id, autoGenerate = false) {
  const { data: p } = await sb.from('prospects').select('*, companies(name,sector,country)').eq('id', id).single()
  if (!p) { toast('Report not found', 'error'); showPage('reports'); return }
  currentReport = p
  renderReportDetail(p)
  loadContacts(id)
  showPage('report-detail')
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
  document.getElementById('nav-reports').classList.add('active')
  saveLastVisited('report-detail', id)
  updateBreadcrumb([
    { label:'My Reports', action:"showPage('reports')" },
    { label:`${p.first_name} ${p.last_name}` }
  ])
  if (autoGenerate) setTimeout(() => generateReport(id, wizLevel, wizLang), 300)
}

function renderReportDetail(p) {
  const r = p.report
  document.getElementById('rd-avatar').textContent = initials(p.first_name + ' ' + p.last_name)
  document.getElementById('rd-name').textContent   = p.first_name + ' ' + p.last_name
  const compName = p.companies?.name || ''
  document.getElementById('rd-sub').innerHTML = [p.role, p.country].filter(Boolean).join(' · ')
  // Company name in dedicated badge (only the real company name, never the notes)
  const compBadge = compName ? `<span class="company-badge" onclick="openCompanyView('${compName.replace(/'/g,"\\'")}')">🏢 ${compName}</span>` : ''
  document.getElementById('rd-meta').innerHTML = compBadge + (p.vertical ? `<span class="badge badge-vertical">${p.vertical}</span>` : '') + (r ? scoreBadge(p.report_score) : '') + (r?.research_depth ? `<span class="depth-badge depth-${r.research_depth}">${({basic:'🥉 Basic',medium:'🥈 Medium',high:'🥇 High',max:'💎 Max'})[r.research_depth]||r.research_depth}</span>` : '')
  document.getElementById('rd-btn-generate').textContent = (r ? '↺ Regenerate' : '✦ Generate') + ' ▾'
  document.getElementById('rd-btn-export').style.display    = r ? 'flex' : 'none'
  const dbBtn = document.getElementById('rd-btn-debrief'); if (dbBtn) dbBtn.style.display = r ? 'flex' : 'none'
  document.getElementById('rd-btn-duplicate').style.display = r ? 'flex' : 'none'
  const pinBtn = document.getElementById('rd-btn-pin')
  pinBtn.textContent = p.pinned ? '⭐' : '☆'
  pinBtn.classList.toggle('pinned', !!p.pinned)
  document.getElementById('rd-btn-archive').textContent = p.archived ? '↩' : '📦'

  renderRdxCards(p)
  // Auto-expand overview if report exists, else show empty state
  if (r) expandSection('overview')
  else {
    document.getElementById('rdx-section-content').innerHTML = `
      <div class="rdx-section"><div class="empty-state" style="padding:40px 20px">
        <div class="empty-icon">✦</div>
        <div class="empty-title">Ready to generate</div>
        <div class="empty-desc">Click "✦ Generate" to run a deep research and build the full MEDDPICC + SPIN report${ANTHROPIC_KEY?'':' (demo mode — add Anthropic key for real AI)'}.</div>
      </div></div>`
  }
}

// ── SECTION CARDS SYSTEM ──────────────────
let activeSection = 'overview'

const RDX_SECTIONS = [
  { id:'overview',   icon:'🏢', label:'Overview',     needsReport:true,  levels:['basic','medium','high','max'] },
  { id:'meddpicc',   icon:'🎯', label:'MEDDPICC',     needsReport:true,  levels:['basic','medium','high','max'] },
  { id:'spin',       icon:'💬', label:'SPIN',         needsReport:true,  levels:['basic','medium','high','max'] },
  { id:'brief',      icon:'⭐', label:'Brief',        needsReport:true,  levels:['basic','medium','high','max'] },
  { id:'talktrack',  icon:'📞', label:'Talk Track',   needsReport:true,  levels:['medium','high','max'] },
  { id:'battlecard', icon:'⚔',  label:'Battlecard',   needsReport:true,  levels:['medium','high','max'] },
  { id:'objections', icon:'🛡', label:'Objections',   needsReport:true,  levels:['medium','high','max'] },
  { id:'powermap',   icon:'🗺',  label:'Power Map',    needsReport:false, levels:['high','max'] },
  { id:'meetingprep',icon:'📋', label:'Meeting Prep', needsReport:true,  levels:['high','max'] },
  { id:'similar',    icon:'🔗', label:'Similar Deals',needsReport:true,  levels:['medium','high','max'] },
  { id:'email',      icon:'📧', label:'Email',        needsReport:true,  levels:['medium','high','max'] },
  { id:'pastinfo',   icon:'📜', label:'Past Intel',   needsReport:false, levels:['basic','medium','high','max'] },
  { id:'contacts',   icon:'👥', label:'Contacts',     needsReport:false, levels:['basic','medium','high','max'] },
  { id:'edit',       icon:'✏️', label:'Edit',         needsReport:false, levels:['basic','medium','high','max'] },
  { id:'opportunity',icon:'💰', label:'Opportunity',  needsReport:false, levels:['basic','medium','high','max'] },
  { id:'notes',      icon:'📝', label:'Notes',        needsReport:false, levels:['basic','medium','high','max'] },
  { id:'followup',   icon:'📅', label:'Follow-up',    needsReport:false, levels:['medium','high','max'] },
  { id:'timeline',   icon:'🕐', label:'Timeline',     needsReport:false, levels:['basic','medium','high','max'] },
  { id:'execprofile',icon:'🧠', label:'Exec Profile', needsReport:true,  levels:['high','max'], premium:true, tier:'high' },
  { id:'techfit',    icon:'⚙️', label:'Tech Fit',     needsReport:true,  levels:['high','max'], premium:true, tier:'high' },
  { id:'roi',        icon:'💶', label:'ROI Analysis', needsReport:true,  levels:['high','max'], premium:true, tier:'high' },
  { id:'poc',        icon:'🚀', label:'POC Scenario', needsReport:true,  levels:['high','max'], premium:true, tier:'high' },
  { id:'market',     icon:'🌍', label:'Market Intel', needsReport:true,  levels:['high','max'], premium:true, tier:'high' },
  { id:'procurement',icon:'📋', label:'Procurement',  needsReport:true,  levels:['high','max'], premium:true, tier:'high' },
  { id:'dealcoach',  icon:'🎯', label:'Deal Coach',   needsReport:true,  levels:['max'], premium:true, tier:'max' },
  { id:'stakeholders',icon:'👤',label:'Stakeholders', needsReport:true,  levels:['max'], premium:true, tier:'max' },
  { id:'deepcomp',   icon:'⚔️', label:'Deep Competitive', needsReport:true, levels:['max'], premium:true, tier:'max' },
  { id:'negociation',icon:'🤝', label:'Négociation',  needsReport:true,  levels:['max'], premium:true, tier:'max' },
  { id:'references', icon:'🏆', label:'Références',   needsReport:true,  levels:['max'], premium:true, tier:'max' },
]

function renderRdxCards(p) {
  const r = p.report
  const grid = document.getElementById('rdx-cards')
  const depth = r?.depth_level || r?.research_depth || 'high'
  const filtered = RDX_SECTIONS.filter(s => (!s.needsReport || r) && s.levels.includes(depth))

  function getStatus(s) {
    if (s.id === 'overview')    return r ? '<span class="rdx-card-status ready">✓ Ready</span>' : ''
    if (s.id === 'meddpicc')    return r?.meddpicc ? '<span class="rdx-card-status ready">8 dimensions</span>' : ''
    if (s.id === 'spin')        return r?.spin ? '<span class="rdx-card-status ready">12 questions</span>' : ''
    if (s.id === 'brief')       return r?.talking_points ? `<span class="rdx-card-status ready">${r.talking_points.length} points</span>` : ''
    if (s.id === 'talktrack')   return r?.talk_track ? '<span class="rdx-card-status ready">Prêt</span>' : '<span class="rdx-card-status">Generate →</span>'
    if (s.id === 'battlecard')  return r?.competitive_battlecard?.length ? `<span class="rdx-card-status ready">${r.competitive_battlecard.length} concurrents</span>` : '<span class="rdx-card-status">Generate →</span>'
    if (s.id === 'objections')  return r?.objections?.length ? `<span class="rdx-card-status ready">${r.objections.length} objections</span>` : '<span class="rdx-card-status">Generate →</span>'
    if (s.id === 'contacts')    return `<span class="rdx-card-status">${currentContacts.length||0} contact${currentContacts.length!==1?'s':''}</span>`
    if (s.id === 'email')       return r?.email_draft?.body ? '<span class="rdx-card-status ready">Draft prêt</span>' : '<span class="rdx-card-status">Generate →</span>'
    if (s.id === 'similar')     return '<span class="rdx-card-status">View →</span>'
    if (s.id === 'meetingprep') return '<span class="rdx-card-status">Generate →</span>'
    if (s.id === 'powermap')    return r?.detected_contacts?.length ? `<span class="rdx-card-status ready">${r.detected_contacts.length} contacts</span>` : '<span class="rdx-card-status">View map</span>'
    if (s.id === 'execprofile') return r?.exec_profile?.personality_type ? '<span class="rdx-card-status ready">'+r.exec_profile.personality_type.split(' ')[0]+'</span>' : '<span class="rdx-card-status">Deep profile</span>'
    if (s.id === 'techfit')     return r?.technical_fit?.compatibility_score ? `<span class="rdx-card-status ready" style="color:${r.technical_fit.compatibility_score.startsWith('high')?'#22c55e':r.technical_fit.compatibility_score.startsWith('low')?'#ef4444':'#f59e0b'}">${r.technical_fit.compatibility_score.split(' ')[0].toUpperCase()}</span>` : '<span class="rdx-card-status">Assess</span>'
    if (s.id === 'roi')         return r?.roi_analysis?.payback_months ? `<span class="rdx-card-status ready">${r.roi_analysis.payback_months}</span>` : '<span class="rdx-card-status">Calculate</span>'
    if (s.id === 'poc')         return r?.poc_scenario?.recommended_zone ? '<span class="rdx-card-status ready">Zone définie</span>' : '<span class="rdx-card-status">Plan pilot</span>'
    if (s.id === 'market')      return r?.market_context?.growth_rate ? `<span class="rdx-card-status ready">${r.market_context.growth_rate}</span>` : '<span class="rdx-card-status">View intel</span>'
    if (s.id === 'procurement') return r?.procurement_intel?.typical_format ? '<span class="rdx-card-status ready">'+r.procurement_intel.typical_format.split(' ')[0]+'</span>' : '<span class="rdx-card-status">Assess</span>'
    if (s.id === 'dealcoach')   return r?.deal_coaching?.deal_health ? '<span class="rdx-card-status ready">Actif</span>' : '<span class="rdx-card-status">Coach →</span>'
    if (s.id === 'stakeholders') return r?.stakeholder_profiles?.length ? `<span class="rdx-card-status ready">${r.stakeholder_profiles.length} profils</span>` : '<span class="rdx-card-status">Profiler →</span>'
    if (s.id === 'deepcomp')    return r?.deep_competitive?.competitive_grid?.length ? '<span class="rdx-card-status ready">Grid prête</span>' : '<span class="rdx-card-status">Analyser →</span>'
    if (s.id === 'negociation') return r?.negotiation_playbook?.closing_triggers ? '<span class="rdx-card-status ready">Prêt</span>' : '<span class="rdx-card-status">Préparer →</span>'
    if (s.id === 'references')  return r?.reference_accounts?.length ? `<span class="rdx-card-status ready">${r.reference_accounts.length} réf.</span>` : '<span class="rdx-card-status">Trouver →</span>'
    if (s.id === 'pastinfo') { const has=[p.past_deals,p.past_contacts,p.past_interactions,p.past_context].filter(Boolean).length; return has?`<span class="rdx-card-status ready">${has} bloc${has>1?'s':''}</span>`:'<span class="rdx-card-status">Ajouter</span>' }
    if (s.id === 'edit')        return '<span class="rdx-card-status">Edit details</span>'
    if (s.id === 'opportunity') { const amt=p.deal_amount?new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(p.deal_amount):''; return amt?'<span class="rdx-card-status ready">'+amt+'</span>':'<span class="rdx-card-status">Not set</span>' }
    if (s.id === 'notes')     { const n=(p.quick_notes||'').trim(); return n?`<span class="rdx-card-status ready">${n.split('\n').filter(Boolean).length} note${n.split('\n').filter(Boolean).length!==1?'s':''}</span>`:'<span class="rdx-card-status">Empty</span>' }
    if (s.id === 'followup')   return p.next_follow_up?`<span class="rdx-card-status ready">📅 ${new Date(p.next_follow_up).toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</span>`:'<span class="rdx-card-status">Not set</span>'
    if (s.id === 'timeline')   return r?._timeline?.length?`<span class="rdx-card-status ready">${r._timeline.length} événement${r._timeline.length>1?'s':''}</span>`:'<span class="rdx-card-status">—</span>'
    return ''
  }

  function makeCard(s) {
    return `<div class="rdx-card ${activeSection===s.id?'active':''} ${s.tier==='max'?'rdx-card-max':s.tier==='high'?'rdx-card-premium':''}" id="rdxc-${s.id}" onclick="expandSection('${s.id}')">
      <div class="rdx-card-label">${s.icon} ${s.label}</div>
      ${getStatus(s)}
    </div>`
  }

  const standard = filtered.filter(s => !s.tier)
  const highTier = filtered.filter(s => s.tier === 'high')
  const maxTier  = filtered.filter(s => s.tier === 'max')

  const heat = r?.heat_score ? `<div class="rdx-card heat-card">
    <div class="rdx-card-label">🔥 Heat Score</div>
    <span class="rdx-card-status" style="font-weight:700;color:${r.heat_score>=7?'#6fa832':r.heat_score>=4?'#d97706':'#dc2626'}">${r.heat_score}/10</span>
    <div class="rdx-heat-mini"><div class="rdx-heat-mini-fill" style="width:${r.heat_score*10}%;background:${r.heat_score>=7?'#8dc63f':r.heat_score>=4?'#f59e0b':'#ef4444'}"></div></div>
  </div>` : ''

  let html = `<div class="rdx-cards-grid">${standard.map(makeCard).join('')}${heat}</div>`

  if (highTier.length) {
    const open = localStorage.getItem('si-band-high') !== 'closed'
    html += `<div class="rdx-band" id="rdx-band-high">
      <div class="rdx-band-header rdx-band-hdr-high" onclick="toggleBand('high')">
        <span>★ HIGH INTELLIGENCE</span>
        <span class="rdx-band-count">${highTier.length} sections</span>
        <span class="rdx-band-chevron">${open?'▾':'▸'}</span>
      </div>
      <div class="rdx-cards-grid rdx-band-body" id="rdx-band-content-high" style="display:${open?'grid':'none'}">${highTier.map(makeCard).join('')}</div>
    </div>`
  }

  if (maxTier.length) {
    const open = localStorage.getItem('si-band-max') !== 'closed'
    html += `<div class="rdx-band" id="rdx-band-max">
      <div class="rdx-band-header rdx-band-hdr-max" onclick="toggleBand('max')">
        <span>💎 MAX INTELLIGENCE</span>
        <span class="rdx-band-count">${maxTier.length} sections</span>
        <span class="rdx-band-chevron">${open?'▾':'▸'}</span>
      </div>
      <div class="rdx-cards-grid rdx-band-body" id="rdx-band-content-max" style="display:${open?'grid':'none'}">${maxTier.map(makeCard).join('')}</div>
    </div>`
  }

  grid.innerHTML = html
}

function toggleBand(tier) {
  const content = document.getElementById('rdx-band-content-' + tier)
  const band = document.getElementById('rdx-band-' + tier)
  if (!content) return
  const open = content.style.display !== 'none'
  content.style.display = open ? 'none' : 'grid'
  const chev = band?.querySelector('.rdx-band-chevron')
  if (chev) chev.textContent = open ? '▸' : '▾'
  localStorage.setItem('si-band-' + tier, open ? 'closed' : 'open')
}

function expandSection(id) {
  activeSection = id
  document.querySelectorAll('.rdx-card').forEach(c => c.classList.remove('active'))
  const card = document.getElementById('rdxc-' + id)
  if (card) card.classList.add('active')
  const el = document.getElementById('rdx-section-content')
  el.innerHTML = `<div class="rdx-section">${renderSectionHTML(id)}</div>`
  if (id === 'contacts') renderContacts()
}

function annotationZone(sectionId) {
  const text = currentReport?.report?._annotations?.[sectionId] || ''
  return `<div class="annotation-zone" id="annot-wrap-${sectionId}" style="margin-top:16px;border-top:1px dashed #e0e0e0;padding-top:10px">
    <div style="font-size:0.72rem;color:#aaa;font-weight:600;margin-bottom:4px;display:flex;align-items:center;gap:6px">
      📝 Note privée <span style="font-weight:400;color:#ccc">(visible uniquement par vous, incluse dans l'export PDF)</span>
    </div>
    <textarea id="annot-${sectionId}" rows="2" placeholder="Contexte terrain, rappel, observation..." style="font-size:0.8rem;color:#555;border:1px solid #e8e8e8;border-radius:6px;padding:6px 8px;width:100%;resize:vertical">${text}</textarea>
    <div style="display:flex;justify-content:flex-end;margin-top:4px">
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="saveAnnotation('${sectionId}')">Enregistrer</button>
    </div>
  </div>`
}

function renderSectionHTML(id) {
  const p = currentReport
  const r = p?.report || {}

  if (id === 'overview') return `
    <div class="rdx-section-title" style="justify-content:space-between">🏢 Company Overview
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('overview')" title="Re-générer cette section">↺ Refresh</button>
    </div>
    <p class="rc-text">${r.company_summary||''}</p>
    <div class="metrics-grid" style="margin-top:14px">
      ${Object.entries(r.key_metrics||{}).filter(([,v])=>v&&!String(v).includes('demo')).map(([k,v])=>`
        <div class="metric-item">
          <div class="metric-label">${{employees:'Employees',revenue:'Revenue',growth:'Growth',market_position:'Market Position'}[k]||k}</div>
          <div class="metric-value">${v}</div>
        </div>`).join('')}
    </div>
    ${(r.recent_news||[]).length?`<div class="rdx-section-title" style="margin-top:20px">📰 Recent News</div>
    ${(r.recent_news||[]).map(n=>`
      <div class="news-item"><div class="news-title">${n.title}</div><div class="news-date">${n.date}</div><div class="news-impact">${n.impact}</div></div>`).join('')}`:''}
    ${r.buyer_persona?`<div class="rdx-section-title" style="margin-top:20px">🧠 Buyer Persona</div><p class="rc-text">${r.buyer_persona}</p>`:''}
    ${r.heat_score_reason?`<div class="rdx-section-title" style="margin-top:20px">🔥 Heat Score Analysis</div><p class="rc-text">${r.heat_score_reason}</p>`:''}
    ${annotationZone('overview')}`

  if (id === 'meddpicc') return `
    <div class="rdx-section-title" style="justify-content:space-between">🎯 MEDDPICC Framework
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('meddpicc')" title="Re-générer MEDDPICC">↺ Refresh</button>
    </div>
    ${[
      {key:'metrics',l:'M',label:'Metrics',desc:'Quantifiable value',bg:'#e8f5d0',c:'#4a7a10'},
      {key:'economic_buyer',l:'E',label:'Economic Buyer',desc:'Budget owner',bg:'#1a1a1a',c:'#8dc63f'},
      {key:'decision_criteria',l:'D',label:'Decision Criteria',desc:'Vendor evaluation',bg:'#eef2ff',c:'#4338ca'},
      {key:'decision_process',l:'D',label:'Decision Process',desc:'Steps & timeline',bg:'#f0f9ff',c:'#0369a1'},
      {key:'paper_process',l:'P',label:'Paper Process',desc:'Procurement & legal',bg:'#f5f3ff',c:'#6d28d9'},
      {key:'identify_pain',l:'I',label:'Identified Pain',desc:'Core problems',bg:'#fff1f2',c:'#be123c'},
      {key:'champion',l:'C',label:'Champion',desc:'Internal advocate',bg:'#fdf4ff',c:'#7e22ce'},
      {key:'competition',l:'C',label:'Competition',desc:'Who else is in',bg:'#fff7ed',c:'#c2410c'},
    ].map(it=>`
      <div class="meddic-item">
        <div class="meddic-letter" style="background:${it.bg};color:${it.c}">${it.l}</div>
        <div style="flex:1">
          <div style="font-size:0.875rem;font-weight:700">${it.label} <span style="font-size:0.7rem;color:#999;font-weight:400">— ${it.desc}</span></div>
          <div class="meddic-text">${(r.meddpicc||{})[it.key]||'<i style="color:#ccc">Not analysed</i>'}</div>
        </div>
      </div>`).join('')}
    ${annotationZone('meddpicc')}`

  if (id === 'spin') return `
    <div class="rdx-section-title" style="justify-content:space-between">💬 SPIN Questions
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('spin')" title="Re-générer SPIN">↺ Refresh</button>
    </div>
    ${[
      {key:'situation',label:'Situation',desc:'Current state',color:'#8dc63f'},
      {key:'problem',label:'Problem',desc:'Pain points',color:'#f59e0b'},
      {key:'implication',label:'Implication',desc:'Cost of inaction',color:'#ef4444'},
      {key:'need_payoff',label:'Need-Payoff',desc:'Solution value',color:'#1a1a1a'},
    ].map(s=>`
      <div class="spin-block" style="border-left-color:${s.color};margin-bottom:12px">
        <div class="spin-block-header">
          <div class="spin-block-label" style="color:${s.color}">${s.label}</div>
          <div class="spin-block-desc">${s.desc}</div>
        </div>
        ${((r.spin||{})[s.key]||[]).map((q,i)=>`
          <div class="spin-q"><span class="q-badge" style="background:${s.color}20;color:${s.color}">Q${i+1}</span><span>${q}</span></div>`).join('')}
      </div>`).join('')}
    ${annotationZone('spin')}`

  if (id === 'brief') return `
    <div class="rdx-section-title" style="justify-content:space-between">⭐ Key Talking Points
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('brief')" title="Re-générer le brief">↺ Refresh</button>
    </div>
    ${(r.talking_points||[]).map((t,i)=>`<div class="brief-point"><div class="brief-num">${i+1}</div><div class="brief-text">${t}</div></div>`).join('')}
    ${r.qualification_questions?.length?`<div class="rdx-section-title" style="margin-top:18px">🎯 First-Call Qualification</div>
    ${r.qualification_questions.map((q,i)=>`<div class="brief-point"><div class="brief-num" style="background:#3b82f6;color:white">${i+1}</div><div class="brief-text">${q}</div></div>`).join('')}`:''}
    ${r.recommended_products?.length?`<div class="rdx-section-title" style="margin-top:18px">📦 Recommended Products</div>
    ${r.recommended_products.map((pr,i)=>`<div class="brief-point"><div class="brief-num" style="background:#1a1a1a;color:#8dc63f">${i+1}</div><div class="brief-text">${pr}</div></div>`).join('')}`:''}
    <div class="rdx-section-title" style="margin-top:18px">⚠ Watch Out</div>
    ${(r.risks||[]).map(x=>`<div class="risk-row"><span class="risk-arrow">→</span>${x}</div>`).join('')}
    ${r.next_steps?`<div class="rdx-section-title" style="margin-top:18px">🚀 Next Steps</div><p class="rc-text">${r.next_steps}</p>`:''}
    ${annotationZone('brief')}`

  if (id === 'talktrack') {
    if (r.talk_track) return `
      <div class="rdx-section-title">📞 Talk Track</div>
      <div style="background:#f8f8f8;border-radius:8px;padding:16px;font-size:0.9rem;line-height:1.8;color:#333">${r.talk_track}</div>`
    return `
      <div class="rdx-section-title">📞 Talk Track — 5-min call script</div>
      <div id="talktrack-content">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Generate a ready-to-use call script tailored to this prospect.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-talktrack" onclick="generateTalkTrack()">📞 Generate Talk Track</button>
      </div>`
  }

  if (id === 'battlecard') {
    if (r.competitive_battlecard?.length) return `
      <div class="rdx-section-title">⚔ Competitive Battlecard</div>
      ${r.competitive_battlecard.map(b => `
        <div class="battlecard-item">
          <div class="bc-competitor">⚔ ${b.competitor}</div>
          <div class="bc-row"><span class="bc-label" style="color:#16a34a">Leur force</span>${b.their_strength}</div>
          <div class="bc-row"><span class="bc-label" style="color:#dc2626">Leur faiblesse</span>${b.their_weakness}</div>
          <div class="bc-row"><span class="bc-label" style="color:#8dc63f">Angle ENENSYS</span>${b.enensys_angle}</div>
        </div>`).join('')}`
    return `
      <div class="rdx-section-title">⚔ Competitive Battlecard</div>
      <div id="battlecard-content">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Competitive analysis vs Qualcomm, Ericsson, Ateme for this deal.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-battlecard" onclick="generateBattlecard()">⚔ Generate Battlecard</button>
      </div>`
  }

  if (id === 'objections') {
    if (r.objections?.length) return `
      <div class="rdx-section-title">🛡 Objection Handler</div>
      ${r.objections.map((o,i) => `
        <div class="objection-item">
          <div class="obj-q">🗣 ${o.objection}</div>
          <div class="obj-a">→ ${o.response}</div>
        </div>`).join('')}`
    return `
      <div class="rdx-section-title">🛡 Objection Handler</div>
      <div id="objections-content">
        <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Likely objections and prepared responses.</p>
        <button class="btn btn-sm btn-primary" id="btn-gen-objections" onclick="generateObjections()">🛡 Generate Objections</button>
      </div>`
  }

  if (id === 'contacts') return `
    <div id="contacts-section"></div>`

  if (id === 'email') {
    const hasStored = r.email_draft?.body
    const emailAddr = p.email || ''
    const subj = encodeURIComponent(r.email_draft?.subject || 'ENENSYS — ' + p.first_name + ' ' + p.last_name)
    const body = encodeURIComponent(r.email_draft?.body || '')
    const mailtoLink = emailAddr ? `mailto:${emailAddr}?subject=${subj}&body=${body}` : `mailto:?subject=${subj}&body=${body}`
    const gmailLink = `https://mail.google.com/mail/?view=cm&fs=1&to=${emailAddr}&su=${subj}&body=${body}`
    return `
    <div class="rdx-section-title" style="justify-content:space-between">📧 First Contact Email
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('email')" title="Re-générer l'email">↺ Refresh</button>
    </div>
    ${hasStored ? `
    <div style="background:#f8f9fe;border:1px solid #e0e7ff;border-radius:8px;padding:12px 14px;margin-bottom:12px">
      <div style="font-size:0.75rem;color:#666;margin-bottom:4px">Objet :</div>
      <div style="font-weight:600;font-size:0.875rem;color:#1a1a1a;margin-bottom:10px">${r.email_draft.subject}</div>
      <div style="font-size:0.82rem;color:#444;line-height:1.75;white-space:pre-wrap">${r.email_draft.body}</div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      <button class="btn btn-sm btn-primary" onclick="copyToClipboard(${JSON.stringify((r.email_draft?.subject||'')+'\\n\\n'+(r.email_draft?.body||''))},'Email')">📋 Copier</button>
      <a href="${mailtoLink}" class="btn btn-sm" target="_blank">✉ Ouvrir dans Mail</a>
      <a href="${gmailLink}" class="btn btn-sm" target="_blank" style="background:#EA4335;color:white;border:none">G Gmail</a>
    </div>` : ''}
    <p style="font-size:0.82rem;color:#666;margin-bottom:8px">${hasStored ? 'Ou re-générer un email adapté :' : 'Générer un email de premier contact personnalisé :'}</p>
    <button class="btn btn-sm btn-primary" id="btn-gen-email" onclick="generateEmail()">📧 ${hasStored ? '↺ Regenerate' : 'Generate Email'}</button>
    <div id="email-section" style="display:none;margin-top:14px">
      <textarea id="email-output" rows="9" style="font-family:monospace;font-size:0.82rem"></textarea>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
        <button class="btn btn-sm" id="btn-copy-email" onclick="copyEmail()">Copy</button>
      </div>
    </div>`
  }

  if (id === 'similar') {
    const similar = allReports.filter(x => x.id !== p.id && !x.deleted && (x.vertical === p.vertical || x.country === p.country || x.companies?.sector === p.companies?.sector)).slice(0,6)
    return `<div class="rdx-section-title">🔗 Similar Deals</div>
      <p style="font-size:0.82rem;color:#888;margin-bottom:14px">Reports sharing the same vertical, country or sector — learn from what worked.</p>
      ${similar.length ? similar.map(s => {
        const match = []
        if (s.vertical === p.vertical && p.vertical) match.push(s.vertical)
        if (s.country === p.country && p.country) match.push(s.country)
        if (s.companies?.sector === p.companies?.sector && p.companies?.sector) match.push(s.companies.sector)
        return `<div class="similar-row" onclick="openReport('${s.id}')">
          <div class="report-row-avatar" style="width:34px;height:34px;font-size:0.75rem">${initials(s.first_name+' '+s.last_name)}</div>
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;font-size:0.85rem">${s.first_name} ${s.last_name}</div>
            <div style="font-size:0.72rem;color:#888">${s.companies?.name||''} · matches: ${match.join(', ')||'—'}</div>
          </div>
          ${s.stage?stagePill(s.stage):''}
          ${s.report?scoreBadge(s.report_score):''}
        </div>`
      }).join('') : '<div class="empty-sm">No similar deals found yet. As you add more reports, matches will appear here.</div>'}`
  }

  if (id === 'meetingprep') return `
    <div class="rdx-section-title">📋 Meeting Prep — 1-page brief</div>
    <div id="meetingprep-content">
      <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Generate a focused pre-meeting brief: what we know, what to ask, what to prove.</p>
      <button class="btn btn-sm btn-primary" id="btn-gen-meetingprep" onclick="generateMeetingPrep()">📋 Generate Meeting Prep</button>
    </div>`

  if (id === 'timeline') return renderTimelineSection()

  if (id === 'execprofile') {
    const ep = r.exec_profile || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">🧠 Exec Profile — ${p.first_name} ${p.last_name}
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('execprofile')" title="Refresh">↺</button>
    </div>
    <div class="premium-grid">
      ${ep.background?`<div class="premium-card"><div class="premium-card-title">📚 Parcours</div><p class="rc-text">${ep.background}</p></div>`:''}
      ${ep.personality_type?`<div class="premium-card"><div class="premium-card-title">🎭 Profil décisionnel</div><p class="rc-text">${ep.personality_type}</p></div>`:''}
      ${ep.decision_triggers?`<div class="premium-card"><div class="premium-card-title">⚡ Déclencheurs</div><p class="rc-text">${ep.decision_triggers}</p></div>`:''}
      ${ep.conference_activity?`<div class="premium-card"><div class="premium-card-title">🎤 Conférences</div><p class="rc-text">${ep.conference_activity}</p></div>`:''}
      ${ep.linkedin_signals?`<div class="premium-card"><div class="premium-card-title">💼 LinkedIn Signals</div><p class="rc-text">${ep.linkedin_signals}</p></div>`:''}
    </div>
    ${ep.rapport_hooks?(()=>{ const hooks = Array.isArray(ep.rapport_hooks)?ep.rapport_hooks:[ep.rapport_hooks]; return `<div class="rdx-section-title" style="margin-top:18px">🪝 Rapport Hooks</div>${hooks.map((h,i)=>`<div class="brief-point"><div class="brief-num" style="background:#7e22ce;color:white">${i+1}</div><div class="brief-text">${h}</div></div>`).join('')}` })():''}
    ${annotationZone('execprofile')}`
  }

  if (id === 'techfit') {
    const tf = r.technical_fit || {}
    const scoreColor = tf.compatibility_score?.startsWith('high')?'#22c55e':tf.compatibility_score?.startsWith('low')?'#ef4444':'#f59e0b'
    const complexColor = tf.integration_complexity?.startsWith('low')?'#22c55e':tf.integration_complexity?.startsWith('high')?'#ef4444':'#f59e0b'
    return `
    <div class="rdx-section-title" style="justify-content:space-between">⚙️ Technical Fit
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('techfit')" title="Refresh">↺</button>
    </div>
    <div style="display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap">
      ${tf.compatibility_score?`<div style="padding:8px 14px;border-radius:8px;background:${scoreColor}15;border:1px solid ${scoreColor}40"><div style="font-size:0.68rem;color:#888;font-weight:700">COMPATIBILITÉ</div><div style="font-weight:800;color:${scoreColor};font-size:1.1rem">${tf.compatibility_score.split(' ')[0].toUpperCase()}</div></div>`:''}
      ${tf.integration_complexity?`<div style="padding:8px 14px;border-radius:8px;background:${complexColor}15;border:1px solid ${complexColor}40"><div style="font-size:0.68rem;color:#888;font-weight:700">COMPLEXITÉ</div><div style="font-weight:800;color:${complexColor};font-size:1.1rem">${tf.integration_complexity.split(' ')[0].toUpperCase()}</div></div>`:''}
    </div>
    <div class="premium-grid">
      ${tf.current_infrastructure?`<div class="premium-card" style="grid-column:span 2"><div class="premium-card-title">🏗 Infrastructure actuelle</div><p class="rc-text">${tf.current_infrastructure}</p></div>`:''}
      ${tf.dependencies?`<div class="premium-card"><div class="premium-card-title">🔗 Dépendances</div><p class="rc-text">${tf.dependencies}</p></div>`:''}
      ${tf.technical_risks?`<div class="premium-card"><div class="premium-card-title">⚠ Risques techniques</div><p class="rc-text">${tf.technical_risks}</p></div>`:''}
    </div>
    ${annotationZone('techfit')}`
  }

  if (id === 'roi') {
    const roi = r.roi_analysis || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">💶 ROI Analysis
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('roi')" title="Refresh">↺</button>
    </div>
    ${roi.scenario?`<p class="rc-text" style="margin-bottom:14px">${roi.scenario}</p>`:''}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:16px">
      ${roi.capex_estimate?`<div class="metric-item"><div class="metric-label">💰 CAPEX estimé</div><div class="metric-value" style="font-size:1rem">${roi.capex_estimate}</div></div>`:''}
      ${roi.bandwidth_savings?`<div class="metric-item"><div class="metric-label">📡 Économie BW</div><div class="metric-value" style="font-size:1rem;color:#8dc63f">${roi.bandwidth_savings}</div></div>`:''}
      ${roi.payback_months?`<div class="metric-item"><div class="metric-label">⏱ Payback</div><div class="metric-value" style="font-size:1rem">${roi.payback_months} mois</div></div>`:''}
    </div>
    ${roi.new_revenue_potential?`<div class="rdx-section-title" style="margin-top:4px">📈 Potentiel de revenus</div><p class="rc-text">${roi.new_revenue_potential}</p>`:''}
    ${(roi.key_kpis||[]).length?`<div class="rdx-section-title" style="margin-top:14px">🎯 KPIs ROI clés</div>${(roi.key_kpis||[]).map((k,i)=>`<div class="brief-point"><div class="brief-num" style="background:#8dc63f;color:#1a1a1a">${i+1}</div><div class="brief-text">${k}</div></div>`).join('')}`:''}
    ${annotationZone('roi')}`
  }

  if (id === 'poc') {
    const poc = r.poc_scenario || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">🚀 POC Scenario
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('poc')" title="Refresh">↺</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px">
      ${poc.recommended_zone?`<div class="metric-item" style="grid-column:span 2"><div class="metric-label">📍 Zone recommandée</div><div class="metric-value" style="font-size:0.95rem">${poc.recommended_zone}</div></div>`:''}
      ${poc.duration_weeks?`<div class="metric-item"><div class="metric-label">📅 Durée</div><div class="metric-value">${poc.duration_weeks} semaines</div></div>`:''}
      ${poc.bandwidth_required_mbps?`<div class="metric-item"><div class="metric-label">📡 Bandwidth</div><div class="metric-value">${poc.bandwidth_required_mbps} Mbps</div></div>`:''}
      ${poc.viewer_potential?`<div class="metric-item"><div class="metric-label">👥 Viewers potentiels</div><div class="metric-value">${poc.viewer_potential}</div></div>`:''}
    </div>
    ${(poc.success_criteria||[]).length?`<div class="rdx-section-title">✅ Critères de succès</div>${(poc.success_criteria||[]).map((c,i)=>`<div class="brief-point"><div class="brief-num" style="background:#22c55e;color:white">${i+1}</div><div class="brief-text">${c}</div></div>`).join('')}`:''}
    ${poc.milestone_plan?`<div class="rdx-section-title" style="margin-top:14px">📅 Plan 30/60/90 jours</div><p class="rc-text">${poc.milestone_plan}</p>`:''}
    ${annotationZone('poc')}`
  }

  if (id === 'market') {
    const mc = r.market_context || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">🌍 Market Intel
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('market')" title="Refresh">↺</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px">
      ${mc.market_size?`<div class="metric-item"><div class="metric-label">💰 Taille marché OTT</div><div class="metric-value" style="font-size:0.95rem">${mc.market_size}</div></div>`:''}
      ${mc.growth_rate?`<div class="metric-item"><div class="metric-label">📈 CAGR</div><div class="metric-value" style="color:#8dc63f">${mc.growth_rate}</div></div>`:''}
      ${mc.internet_penetration?`<div class="metric-item"><div class="metric-label">🌐 Pénétration Internet</div><div class="metric-value">${mc.internet_penetration}</div></div>`:''}
    </div>
    ${mc.competitive_pressure?`<div class="rdx-section-title">⚡ Pressions concurrentielles</div><p class="rc-text">${mc.competitive_pressure}</p>`:''}
    ${mc.regulatory_notes?`<div class="rdx-section-title" style="margin-top:14px">⚖ Réglementation</div><p class="rc-text">${mc.regulatory_notes}</p>`:''}
    ${annotationZone('market')}`
  }

  if (id === 'procurement') {
    const pi = r.procurement_intel || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">📋 Procurement Intel
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('procurement')" title="Refresh">↺</button>
    </div>
    <div class="premium-grid">
      ${pi.typical_format?`<div class="premium-card"><div class="premium-card-title">📄 Format d'achat</div><p class="rc-text">${pi.typical_format}</p></div>`:''}
      ${pi.decision_timeline?`<div class="premium-card"><div class="premium-card-title">⏱ Délai décision</div><p class="rc-text">${pi.decision_timeline}</p></div>`:''}
      ${pi.key_signatories?`<div class="premium-card"><div class="premium-card-title">✍ Signataires</div><p class="rc-text">${pi.key_signatories}</p></div>`:''}
      ${pi.budget_cycle?`<div class="premium-card"><div class="premium-card-title">📅 Cycle budgétaire</div><p class="rc-text">${pi.budget_cycle}</p></div>`:''}
    </div>
    ${pi.currency_risk?`<div style="background:#fff8ed;border:1px solid #f59e0b40;border-radius:8px;padding:10px 14px;margin:10px 0"><div style="font-size:0.72rem;font-weight:700;color:#b45309;margin-bottom:4px">⚠ Risque devise</div><p class="rc-text" style="margin:0">${pi.currency_risk}</p></div>`:''}
    ${(pi.procurement_tips||[]).length?`<div class="rdx-section-title" style="margin-top:10px">💡 Tips pratiques</div>${(pi.procurement_tips||[]).map((t,i)=>`<div class="brief-point"><div class="brief-num" style="background:#f59e0b;color:white">${i+1}</div><div class="brief-text">${t}</div></div>`).join('')}`:''}
    ${annotationZone('procurement')}`
  }

  if (id === 'dealcoach') {
    const dc = r.deal_coaching || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">🎯 Deal Coach — Coaching tactique
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('dealcoach')" title="Refresh">↺</button>
    </div>
    ${dc.deal_health?`<div style="background:#f0fdf4;border:1px solid #22c55e40;border-radius:8px;padding:12px 14px;margin-bottom:14px"><div style="font-size:0.72rem;font-weight:700;color:#16a34a;margin-bottom:4px">ÉTAT DU DEAL</div><p class="rc-text" style="margin:0">${dc.deal_health}</p></div>`:''}
    ${dc.velocity_signal?`<div style="background:#eff6ff;border:1px solid #3b82f640;border-radius:8px;padding:10px 14px;margin-bottom:14px"><div style="font-size:0.72rem;font-weight:700;color:#1d4ed8;margin-bottom:4px">⚡ SIGNAL DE VÉLOCITÉ</div><p class="rc-text" style="margin:0">${dc.velocity_signal}</p></div>`:''}
    ${(dc.immediate_actions||[]).length?`<div class="rdx-section-title" style="margin-top:4px">🚀 Actions immédiates (72h → 90 jours)</div>${dc.immediate_actions.map((a,i)=>`<div class="brief-point"><div class="brief-num" style="background:#7c3aed;color:white">${i+1}</div><div class="brief-text">${a}</div></div>`).join('')}`:''}
    ${dc.champion_enablement?`<div class="rdx-section-title" style="margin-top:14px">🛡 Armer le champion</div><p class="rc-text">${dc.champion_enablement}</p>`:''}
    ${(dc.risk_matrix||[]).length?`<div class="rdx-section-title" style="margin-top:14px">⚠ Risk Matrix</div>
      <div style="overflow-x:auto;margin-top:8px">
        <table style="width:100%;border-collapse:collapse;font-size:0.78rem">
          <thead><tr style="background:#f5f5f5"><th style="padding:6px 10px;text-align:left;font-weight:700;color:#666">Risque</th><th style="padding:6px;text-align:center;font-weight:700;color:#666">Proba</th><th style="padding:6px;text-align:center;font-weight:700;color:#666">Impact</th><th style="padding:6px 10px;text-align:left;font-weight:700;color:#666">Mitigation</th></tr></thead>
          <tbody>${(dc.risk_matrix||[]).map((row,i)=>{const pc=row.probability==='high'?'#ef4444':row.probability==='medium'?'#f59e0b':'#22c55e';const ic=row.impact==='high'?'#ef4444':row.impact==='medium'?'#f59e0b':'#22c55e';return`<tr style="border-top:1px solid #f0f0f0;background:${i%2?'#fafafa':'white'}"><td style="padding:7px 10px">${row.risk}</td><td style="padding:7px;text-align:center"><span style="background:${pc}20;color:${pc};font-size:0.7rem;font-weight:700;padding:2px 6px;border-radius:4px">${(row.probability||'').toUpperCase()}</span></td><td style="padding:7px;text-align:center"><span style="background:${ic}20;color:${ic};font-size:0.7rem;font-weight:700;padding:2px 6px;border-radius:4px">${(row.impact||'').toUpperCase()}</span></td><td style="padding:7px 10px">${row.mitigation}</td></tr>`}).join('')}</tbody>
        </table>
      </div>`:''}
    ${annotationZone('dealcoach')}`
  }

  if (id === 'stakeholders') {
    const profs = r.stakeholder_profiles || []
    return `
    <div class="rdx-section-title" style="justify-content:space-between">👤 Stakeholder Profiles — Profils individuels
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('stakeholders')" title="Refresh">↺</button>
    </div>
    ${profs.length?profs.map(sp=>`
      <div style="border:1px solid #e8eaf0;border-radius:10px;padding:14px 16px;margin-bottom:12px">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
          <div style="width:36px;height:36px;border-radius:50%;background:#7c3aed20;display:flex;align-items:center;justify-content:center;font-size:0.85rem;font-weight:700;color:#7c3aed">${(sp.name||'?').split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase()}</div>
          <div><div style="font-weight:700;font-size:0.9rem">${sp.name||''}</div><div style="font-size:0.72rem;color:#888">${sp.role||''} · <span style="color:#7c3aed;font-weight:600">${sp.meddic_role||''}</span></div></div>
        </div>
        <div class="premium-grid" style="gap:8px">
          ${sp.communication_style?`<div class="premium-card"><div class="premium-card-title">💬 Style comm.</div><p class="rc-text">${sp.communication_style}</p></div>`:''}
          ${sp.hot_buttons?`<div class="premium-card"><div class="premium-card-title">🔥 Hot buttons</div><p class="rc-text">${sp.hot_buttons}</p></div>`:''}
          ${sp.rapport_strategy?`<div class="premium-card"><div class="premium-card-title">🤝 Stratégie rapport</div><p class="rc-text">${sp.rapport_strategy}</p></div>`:''}
          ${sp.red_flags?`<div class="premium-card" style="border-color:#ef444440"><div class="premium-card-title" style="color:#ef4444">🚨 Red flags</div><p class="rc-text">${sp.red_flags}</p></div>`:''}
        </div>
      </div>`).join(''):'<div class="empty-sm">Aucun profil stakeholder généré.</div>'}
    ${annotationZone('stakeholders')}`
  }

  if (id === 'deepcomp') {
    const dc2 = r.deep_competitive || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">⚔️ Deep Competitive — Analyse approfondie
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('deepcomp')" title="Refresh">↺</button>
    </div>
    ${(dc2.competitive_grid||[]).length?`
      <div style="overflow-x:auto;margin-bottom:14px">
        <table style="width:100%;border-collapse:collapse;font-size:0.78rem">
          <thead><tr style="background:#1a1a1a;color:#8dc63f"><th style="padding:8px 10px;text-align:left">Concurrent</th><th style="padding:8px;text-align:left">Présence compte</th><th style="padding:8px;text-align:left">Intel prix</th><th style="padding:8px;text-align:left">Champion interne</th><th style="padding:8px 10px;text-align:left">Knock-out ENENSYS</th></tr></thead>
          <tbody>${(dc2.competitive_grid||[]).map((c,i)=>`<tr style="border-top:1px solid #f0f0f0;background:${i%2?'#fafafa':'white'}"><td style="padding:8px 10px;font-weight:700;color:#c2410c">⚔ ${c.competitor}</td><td style="padding:8px">${c.installed_base||'—'}</td><td style="padding:8px">${c.pricing_intel||'—'}</td><td style="padding:8px">${c.their_champion||'—'}</td><td style="padding:8px 10px;color:#16a34a;font-weight:600">${c.knock_out_argument||'—'}</td></tr>`).join('')}</tbody>
        </table>
      </div>`:''}
    ${dc2.win_themes?`<div class="rdx-section-title">🏆 Thèmes de victoire ENENSYS</div><p class="rc-text">${dc2.win_themes}</p>`:''}
    ${dc2.loss_risks?`<div style="background:#fff1f2;border:1px solid #ef444430;border-radius:8px;padding:10px 14px;margin-top:12px"><div style="font-size:0.72rem;font-weight:700;color:#be123c;margin-bottom:4px">🚨 SCÉNARIOS DE PERTE</div><p class="rc-text" style="margin:0">${dc2.loss_risks}</p></div>`:''}
    ${annotationZone('deepcomp')}`
  }

  if (id === 'negociation') {
    const np = r.negotiation_playbook || {}
    return `
    <div class="rdx-section-title" style="justify-content:space-between">🤝 Négociation Playbook
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('negociation')" title="Refresh">↺</button>
    </div>
    <div class="premium-grid">
      ${np.anchoring?`<div class="premium-card" style="grid-column:span 2"><div class="premium-card-title">⚓ Ancrage initial</div><p class="rc-text">${np.anchoring}</p></div>`:''}
      ${np.walk_away_point?`<div class="premium-card" style="border-color:#ef444440"><div class="premium-card-title" style="color:#ef4444">🚫 Point de rupture</div><p class="rc-text">${np.walk_away_point}</p></div>`:''}
      ${np.concession_strategy?`<div class="premium-card"><div class="premium-card-title">🎁 Concessions</div><p class="rc-text">${np.concession_strategy}</p></div>`:''}
    </div>
    ${np.pressure_points?`<div class="rdx-section-title" style="margin-top:14px">⚡ Leviers de pression légitimes</div><p class="rc-text">${np.pressure_points}</p>`:''}
    ${np.closing_triggers?`<div class="rdx-section-title" style="margin-top:14px">🔑 Déclencheurs de closing</div>${Array.isArray(np.closing_triggers)?np.closing_triggers.map((t,i)=>`<div class="brief-point"><div class="brief-num" style="background:#7c3aed;color:white">${i+1}</div><div class="brief-text">${t}</div></div>`).join(''):`<p class="rc-text">${np.closing_triggers}</p>`}`:''}
    ${annotationZone('negociation')}`
  }

  if (id === 'references') {
    const refs = r.reference_accounts || []
    return `
    <div class="rdx-section-title" style="justify-content:space-between">🏆 Références & Proof Points
      <button class="btn btn-sm" style="font-size:0.72rem;padding:3px 10px" onclick="refreshSectionAI('references')" title="Refresh">↺</button>
    </div>
    <p style="font-size:0.82rem;color:#888;margin-bottom:14px">Références clients similaires à mobiliser — succès quantifiés dans le même secteur ou région.</p>
    ${refs.length?refs.map(ref=>`
      <div style="border-left:3px solid #7c3aed;padding:10px 14px;margin-bottom:10px;background:#faf8ff;border-radius:0 8px 8px 0">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px">
          <div style="font-weight:700;font-size:0.875rem">${ref.customer||'—'}</div>
          <div style="font-size:0.7rem;background:#7c3aed20;color:#7c3aed;padding:2px 6px;border-radius:4px;font-weight:600">${ref.country||''}</div>
        </div>
        <div style="font-size:0.82rem;color:#555;margin-bottom:4px">${ref.use_case||''}</div>
        ${ref.result?`<div style="font-size:0.82rem;font-weight:600;color:#16a34a;margin-bottom:4px">✓ ${ref.result}</div>`:''}
        ${ref.relevance?`<div style="font-size:0.78rem;color:#888;font-style:italic;margin-bottom:4px">${ref.relevance}</div>`:''}
        ${ref.contact_possible?`<div style="font-size:0.75rem;color:#3b82f6;font-weight:600">🤝 ${ref.contact_possible}</div>`:''}
      </div>`).join(''):'<div class="empty-sm">Aucune référence générée pour ce niveau.</div>'}
    ${annotationZone('references')}`
  }

  if (id === 'powermap') {
    setTimeout(renderPowerMap, 50)
    return `<div class="rdx-section-title">🗺 Power Map · Décideurs & influences</div>
      <p style="font-size:0.82rem;color:#888;margin-bottom:12px">Cartographie visuelle des décideurs : qui décide, qui influence, qui bloque. Clique un cercle pour voir le détail.</p>
      <div id="powermap-wrap"></div>`
  }

  if (id === 'pastinfo') {
    return `<div class="rdx-section-title">📜 Past Intelligence · Historique interne</div>
      <p style="font-size:0.82rem;color:#888;margin-bottom:14px">Le savoir terrain qu'ENENSYS a déjà sur ce compte. Ces infos sont injectées dans le prompt à chaque génération comme <strong>faits confirmés</strong>.</p>
      <div class="edit-form">
        <div class="form-group"><label>📜 Deals passés (gagnés/perdus avec produit/montant/année/raison)</label>
          <textarea id="pi-deals" rows="3" placeholder="ex: eBox CC vendu en 2021, contrat 3 ans / Appel d'offres perdu vs Ateme en 2022 (raison: prix)">${p.past_deals||''}</textarea>
        </div>
        <div class="form-group"><label>🤝 Contacts connus chez ENENSYS</label>
          <textarea id="pi-contacts" rows="3" placeholder="ex: Jean Dupont (collègue) connaît leur VP Eng / J'ai le mail du CTO">${p.past_contacts||''}</textarea>
        </div>
        <div class="form-group"><label>📅 Interactions passées (salons, démos, appels)</label>
          <textarea id="pi-interactions" rows="3" placeholder="ex: démo ccBOX au MWC 2025, intéressés mais pas de budget / appel en janvier, relance Q2">${p.past_interactions||''}</textarea>
        </div>
        <div class="form-group"><label>🧭 Contexte qualitatif (bruits de couloir, signaux budgétaires)</label>
          <textarea id="pi-context" rows="3" placeholder="ex: budget 2026 validé, nouveau CTO arrive, projet migration 5G en cours">${p.past_context||''}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:12px;gap:8px">
          <span id="pi-saved" style="display:none;color:var(--green-dark);font-size:0.78rem;font-weight:600;align-self:center">✓ Saved</span>
          <button class="btn btn-sm btn-primary" onclick="savePastInfo()">Save Past Intelligence</button>
        </div>
      </div>`
  }

  if (id === 'edit') {
    const vertOpts = ['Critical Communications','Satellite Networks','Terrestrial Networks','Streaming','Targeted Advertising','Defence & Space','Test & Monitoring']
    const stageOpts = [{v:'prospecting',l:'Prospecting'},{v:'qualification',l:'Qualification'},{v:'demo',l:'Demo'},{v:'proposal',l:'Proposal'},{v:'negotiation',l:'Negotiation'},{v:'closed_won',l:'Won'},{v:'closed_lost',l:'Lost'}]
    return `<div class="rdx-section-title">✏️ Edit Prospect</div>
    <div class="edit-form">
      <div class="form-row">
        <div class="form-group"><label>First Name</label><input type="text" id="ed-firstname" value="${p.first_name||''}" /></div>
        <div class="form-group"><label>Last Name</label><input type="text" id="ed-lastname" value="${p.last_name||''}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Job Title</label><input type="text" id="ed-role" value="${p.role||''}" /></div>
        <div class="form-group"><label>Email</label><input type="email" id="ed-email" value="${p.email||''}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Company</label><input type="text" id="ed-company" value="${p.companies?.name||''}" disabled style="opacity:0.6" /></div>
        <div class="form-group"><label>Country</label><input type="text" id="ed-country" value="${p.country||''}" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Vertical</label>
          <select id="ed-vertical">${vertOpts.map(v=>'<option'+(p.vertical===v?' selected':'')+'>'+v+'</option>').join('')}</select>
        </div>
        <div class="form-group"><label>Stage</label>
          <select id="ed-stage">${stageOpts.map(s=>'<option value="'+s.v+'"'+(p.stage===s.v?' selected':'')+'>'+s.l+'</option>').join('')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>LinkedIn</label><input type="url" id="ed-linkedin" value="${p.linkedin_url||''}" /></div>
        <div class="form-group"><label>Source</label><input type="text" id="ed-source" value="${p.source||''}" /></div>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:14px;gap:8px">
        <span id="edit-saved" style="display:none;color:var(--green-dark);font-size:0.78rem;font-weight:600;align-self:center">✓ Saved</span>
        <button class="btn btn-sm btn-primary" onclick="saveProspectEdit()">Save Changes</button>
      </div>
    </div>`
  }

  if (id === 'opportunity') return `
    <div class="rdx-section-title">💰 Opportunity Details</div>
    <div class="edit-form">
      <div class="form-row">
        <div class="form-group"><label>Deal Amount (€)</label><input type="number" id="opp-amount" value="${p.deal_amount||''}" placeholder="50000" /></div>
        <div class="form-group"><label>Probability (%)</label><input type="number" id="opp-proba" value="${p.deal_probability||''}" min="0" max="100" placeholder="50" /></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Expected Close</label><input type="date" id="opp-close" value="${p.deal_close_date||''}" /></div>
        <div class="form-group"><label>Main Competitor</label><input type="text" id="opp-competitor" value="${p.deal_competitor||''}" placeholder="Qualcomm, Ericsson..." /></div>
      </div>
      <div class="form-group"><label>ENENSYS Products</label>
        <div class="picker-input-wrap">
          <input type="text" id="opp-products" value="${p.deal_products||''}" placeholder="Cliquer pour choisir dans le catalogue" readonly />
          <button type="button" class="btn btn-sm" onclick="openProductPicker('opp-products', true)">📦 Catalogue</button>
        </div>
      </div>
      <div class="form-group"><label>Deal Notes</label><textarea id="opp-notes" rows="3" placeholder="Budget context, timeline, political situation...">${p.deal_notes||''}</textarea></div>
      <div style="display:flex;justify-content:flex-end;margin-top:14px;gap:8px">
        <span id="opp-saved" style="display:none;color:var(--green-dark);font-size:0.78rem;font-weight:600;align-self:center">✓ Saved</span>
        <button class="btn btn-sm btn-primary" onclick="saveOpportunity()">Save Opportunity</button>
      </div>
    </div>`

  if (id === 'notes') return `
    <div class="rdx-section-title" style="justify-content:space-between">📝 Notes
      <button class="btn btn-sm btn-primary" style="font-size:0.72rem;padding:4px 10px" onclick="openQuickNote()">+ Add Note</button>
    </div>
    <textarea id="quick-notes-input" rows="8" placeholder="Your meeting notes, observations, action items..." style="font-size:0.85rem;line-height:1.7">${p.quick_notes||''}</textarea>
    <div style="display:flex;justify-content:flex-end;margin-top:8px;gap:8px">
      <span id="notes-saved" style="display:none;color:var(--green-dark);font-size:0.75rem;font-weight:600;align-self:center">✓ Saved</span>
      <button class="btn btn-sm btn-primary" onclick="saveNotes()">Save Notes</button>
    </div>`

  if (id === 'followup') return `
    <div class="rdx-section-title">📅 Next Follow-up</div>
    <div style="display:flex;gap:10px;align-items:center">
      <input type="date" id="followup-input" value="${p.next_follow_up||''}" style="max-width:200px" onchange="updateFollowUp(this.value);renderRdxCards(currentReport)" />
      ${p.next_follow_up?`<button class="btn btn-sm" onclick="document.getElementById('followup-input').value='';updateFollowUp('');renderRdxCards(currentReport)">Clear</button>`:''}
    </div>`

  return ''
}


// ── GENERATE ──────────────────────────────
async function generateReport(id, level, lang) {
  id = id || currentReport?.id
  if (!id) return
  level = level || 'high'
  if (lang) pendingGenLang = lang
  const btn = document.getElementById('rd-btn-generate')
  btn.disabled = true; btn.textContent = '⏳ Researching...'

  const progress = document.getElementById('rd-progress')
  const step     = document.getElementById('rd-step')
  progress.style.display = 'block'
  document.getElementById('rd-error').style.display = 'none'

  const levelLabels = { basic:'Basic scan', medium:'Standard analysis', high:'Deep research' }
  const steps = [
    `${levelLabels[level]}: ${currentReport?.companies?.name || currentReport?.first_name}...`,
    'Scanning recent news & signals...',
    'Mapping decision process...',
    'Building MEDDPICC framework...',
    'Crafting SPIN questions...',
    'Writing brief & recommendations...',
  ]
  let si = 0
  const tick = () => {
    step.textContent = '● ' + steps[Math.min(si, steps.length-1)]
    document.getElementById('rd-fill').style.width = Math.round((si+1)/steps.length*90)+'%'
    si++
  }
  tick()
  const iv = setInterval(tick, 1800)

  try {
    const { data: p } = await sb.from('prospects').select('*, companies(name,sector,country)').eq('id', id).single()
    const lang = pendingGenLang || p.report_language || 'fr'
    const report = ANTHROPIC_KEY ? await callAnthropic(p, level, lang) : await buildDemoReport(p)
    report.depth_level = level
    report.language = lang
    const { error } = await sb.from('prospects').update({ report, report_score: report.score||'medium' }).eq('id', id)
    if (error) throw new Error(error.message)

    // Auto-create detected contacts + power map links (HIGH only)
    if (report.detected_contacts?.length) {
      try {
        const created = {}
        for (const dc of report.detected_contacts) {
          if (!dc.name) continue
          const { data: c } = await sb.from('contacts').insert({
            prospect_id: id, name: dc.name, role: dc.role||'',
            meddic_role: dc.meddic_role||null, linkedin_url: dc.linkedin||'',
            notes: dc.reasoning||'',
          }).select().single()
          if (c) created[dc.name.toLowerCase()] = c.id
        }
        for (const link of (report.power_map_links||[])) {
          const fromId = created[link.from?.toLowerCase()]
          const toId   = created[link.to?.toLowerCase()]
          if (fromId && toId) await sb.from('power_map_links').insert({ prospect_id: id, from_contact: fromId, to_contact: toId, link_type: link.type||'influences' })
        }
      } catch(e) { console.error('autocreate contacts/links failed', e) }
    }
    clearInterval(iv)
    progress.style.display = 'none'
    document.getElementById('rd-fill').style.width = '100%'
    currentReport = { ...p, report, report_score: report.score||'medium' }
    await loadReports()
    renderReportDetail(currentReport)
    btn.disabled = false; btn.textContent = '↺ Regenerate'
  } catch(e) {
    clearInterval(iv)
    progress.style.display = 'none'
    document.getElementById('rd-error').textContent = 'Error: ' + e.message
    document.getElementById('rd-error').style.display = 'block'
    btn.disabled = false; btn.textContent = '✦ Retry'
  }
}

// ── ANTHROPIC ─────────────────────────────

async function buildDemoReport(p) {
  await new Promise(r => setTimeout(r, 3000))
  const co = p.companies?.name || p.notes?.split('\n')[0] || 'the company'
  const v  = p.vertical || 'this vertical'
  return {
    generated_at: new Date().toISOString(),
    company_summary: `${co} is a key player in the ${p.companies?.sector||v} sector. This demo report was generated without an Anthropic API key. Add your key in script.js to get real AI-powered analysis with live web research on every prospect.`,
    key_metrics: { employees:'N/A (demo)', revenue:'N/A (demo)', growth:'N/A (demo)', market_position:'N/A (demo)' },
    recent_news: [{ title:'Demo mode active', date:new Date().toLocaleDateString('en-GB'), impact:`Add ANTHROPIC_KEY to get real-time news and signals for ${co}.` }],
    meddpicc: {
      metrics:          `Key KPIs for ${v}: network uptime, bandwidth efficiency, coverage expansion, OpEx reduction. Define specific ROI metrics before the meeting.`,
      economic_buyer:   `Typically ${p.role||'C-level executive'} or VP Engineering/Operations. Confirm budget ownership early and map financial approval chain.`,
      decision_criteria:`Technical performance, standards compliance (eMBMS/DVB/ATSC3), vendor support quality, total cost of ownership, integration complexity.`,
      decision_process: `RFI → technical evaluation → POC/lab trial → RFP → commercial negotiation → approval. Typical cycle: 6-18 months for infrastructure projects.`,
      paper_process:    `Procurement typically involves legal review, IT security sign-off, and finance approval. Public sector may require tender process. Identify procurement contact early — often separate from technical decision-maker.`,
      identify_pain:    `Legacy network migration pressure, capacity constraints, regulatory compliance deadlines, competitive pressure to modernise broadcast/telecom infrastructure.`,
      champion:         `Target the Head of Networks or Senior Engineer who experiences the pain daily. They influence the technical decision and can sponsor internally.`,
      competition:      `Likely competitors: Qualcomm (5G Broadcast), Ericsson (broadcast IP), Ateme (encoding). Differentiate on ENENSYS broadcast expertise, certification, and dedicated support.`,
    },
    spin: {
      situation:   [`How is your current ${v} infrastructure architected today?`, `What solutions are you currently using for this use case?`, `What are your main network rollout or upgrade priorities for the next 12-18 months?`],
      problem:     [`What are the biggest technical limitations of your current setup?`, `Where do you experience the most pain in terms of capacity or reliability?`, `Are there compliance or regulatory requirements you're struggling to meet?`],
      implication: [`What is the business impact if these network issues remain unresolved?`, `How does this affect your SLAs and end-user experience?`, `What happens to your competitive position if you delay this infrastructure upgrade?`],
      need_payoff: [`If you could eliminate this bottleneck, how would that change your operations?`, `What would a 30% improvement in network efficiency mean for your business?`, `How important is it to have a proven, certified solution you can deploy with confidence?`],
    },
    talking_points: [
      `ENENSYS has deployed ${v} solutions in 50+ countries — reference similar accounts in ${p.companies?.country||'the region'}`,
      `Our solution is the only one certified for both eMBMS and 5G Broadcast simultaneously — key differentiator`,
      `Offer a no-risk lab trial to validate performance before any commitment`,
    ],
    risks: [
      `Long procurement cycles — keep momentum with regular technical workshops and champion enablement`,
      `Budget constraints — prepare a phased deployment option to reduce initial capex`,
    ],
    next_steps: `1) Schedule a 30-min discovery call to confirm pain points. 2) Send relevant customer case study. 3) Propose a technical workshop with their engineering team.`,
    heat_score: 5,
    heat_score_reason: 'Demo mode — add Anthropic key for a real AI-powered score based on company signals and fit.',
    score: 'medium',
  }
}

// ── EXPORT PDF ────────────────────────────
async function exportReport() {
  const p = currentReport
  if (!p?.report) return
  const r = p.report
  const company = p.companies?.name || p.notes?.split('\n')[0] || '—'

  const win = window.open('', '_blank')
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8">
  <title>ENENSYS — ${p.first_name} ${p.last_name}</title>
  <style>
    * { box-sizing:border-box; margin:0; padding:0; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; color:#1a1a1a; padding:40px; max-width:820px; margin:0 auto; font-size:13px; }
    .header { display:flex; align-items:center; justify-content:space-between; padding-bottom:20px; border-bottom:3px solid #8dc63f; margin-bottom:24px; }
    .header-left h1 { font-size:1.4rem; font-weight:700; }
    .header-left p { font-size:0.85rem; color:#666; margin-top:4px; }
    .header-badge { background:#8dc63f; color:#1a1a1a; padding:4px 12px; border-radius:20px; font-size:0.75rem; font-weight:700; }
    .score-bar { display:flex; align-items:center; gap:10px; background:#f8f8f8; border-radius:8px; padding:12px 16px; margin-bottom:20px; }
    .score-num { font-size:2rem; font-weight:800; color:#8dc63f; }
    .score-label { font-size:0.85rem; color:#666; }
    .score-explain { font-size:0.82rem; color:#444; margin-top:2px; }
    h2 { font-size:0.65rem; font-weight:700; color:#888; text-transform:uppercase; letter-spacing:0.1em; margin:20px 0 10px; padding-bottom:6px; border-bottom:1px solid #eee; }
    .summary { font-size:0.875rem; color:#444; line-height:1.75; margin-bottom:16px; }
    .meddic-row { display:flex; gap:10px; margin-bottom:12px; padding-bottom:12px; border-bottom:1px solid #f5f5f5; }
    .meddic-row:last-child { border-bottom:none; }
    .ml { width:28px; height:28px; border-radius:6px; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:0.8rem; flex-shrink:0; }
    .mk { font-size:0.82rem; font-weight:700; margin-bottom:2px; }
    .mv { font-size:0.82rem; color:#444; line-height:1.55; }
    .spin-block { border-left:3px solid #8dc63f; padding:10px 14px; margin-bottom:10px; background:#fafafa; border-radius:0 6px 6px 0; }
    .spin-title { font-weight:700; font-size:0.82rem; margin-bottom:6px; }
    .spin-q { font-size:0.82rem; color:#444; margin-bottom:4px; padding-left:8px; }
    .brief-item { display:flex; gap:8px; margin-bottom:8px; font-size:0.82rem; color:#444; }
    .brief-num { width:20px; height:20px; background:#8dc63f; color:#1a1a1a; border-radius:4px; display:flex; align-items:center; justify-content:center; font-size:0.68rem; font-weight:800; flex-shrink:0; }
    .risk { padding:8px 10px; background:#fff8f8; border-left:3px solid #fca5a5; border-radius:0 6px 6px 0; margin-bottom:6px; font-size:0.82rem; color:#444; }
    .footer { margin-top:32px; padding-top:16px; border-top:1px solid #eee; font-size:0.72rem; color:#aaa; display:flex; justify-content:space-between; }
    .notes-box { background:#fffbea; border:1px solid #fde68a; border-radius:8px; padding:12px 14px; font-size:0.82rem; color:#444; line-height:1.65; white-space:pre-wrap; }
    @media print { body { padding:20px; } }
  </style></head><body>
  <div class="header">
    <div class="header-left">
      <h1>${p.first_name} ${p.last_name}</h1>
      <p>${[p.role, company, p.country].filter(Boolean).join(' · ')}</p>
    </div>
    <div>
      ${p.vertical ? `<div class="header-badge">${p.vertical}</div>` : ''}
      <div style="font-size:0.72rem;color:#aaa;text-align:right;margin-top:4px">${new Date(r.generated_at).toLocaleDateString('en-GB')}</div>
    </div>
  </div>

  ${r.heat_score ? `
  <div class="score-bar">
    <div class="score-num">${r.heat_score}/10</div>
    <div>
      <div class="score-label">Heat Score</div>
      <div class="score-explain">${r.heat_score_reason||''}</div>
    </div>
  </div>` : ''}

  <h2>Company Overview</h2>
  <p class="summary">${r.company_summary||''}</p>

  <h2>MEDDPICC</h2>
  ${[
    {key:'metrics',l:'M',label:'Metrics',bg:'#e8f5d0',c:'#4a7a10'},
    {key:'economic_buyer',l:'E',label:'Economic Buyer',bg:'#1a1a1a',c:'#8dc63f'},
    {key:'decision_criteria',l:'D',label:'Decision Criteria',bg:'#eef2ff',c:'#4338ca'},
    {key:'decision_process',l:'D',label:'Decision Process',bg:'#f0f9ff',c:'#0369a1'},
    {key:'identify_pain',l:'I',label:'Identified Pain',bg:'#fff1f2',c:'#be123c'},
    {key:'champion',l:'C',label:'Champion',bg:'#fdf4ff',c:'#7e22ce'},
    {key:'competition',l:'C',label:'Competition',bg:'#fff7ed',c:'#c2410c'},
  ].map(item=>`
    <div class="meddic-row">
      <div class="ml" style="background:${item.bg};color:${item.c}">${item.l}</div>
      <div><div class="mk">${item.label}</div><div class="mv">${(r.meddpicc||{})[item.key]||''}</div></div>
    </div>`).join('')}

  <h2>SPIN Questions</h2>
  ${[
    {key:'situation',label:'Situation',color:'#8dc63f'},
    {key:'problem',label:'Problem',color:'#f59e0b'},
    {key:'implication',label:'Implication',color:'#ef4444'},
    {key:'need_payoff',label:'Need-Payoff',color:'#1a1a1a'},
  ].map(s=>`
    <div class="spin-block" style="border-left-color:${s.color}">
      <div class="spin-title" style="color:${s.color}">${s.label}</div>
      ${((r.spin||{})[s.key]||[]).map((q,i)=>`<div class="spin-q">${i+1}. ${q}</div>`).join('')}
    </div>`).join('')}

  <h2>Key Talking Points</h2>
  ${(r.talking_points||[]).map((t,i)=>`<div class="brief-item"><div class="brief-num">${i+1}</div><span>${t}</span></div>`).join('')}

  <h2>Watch Out</h2>
  ${(r.risks||[]).map(x=>`<div class="risk">→ ${x}</div>`).join('')}

  ${r.next_steps ? `<h2>Recommended Next Steps</h2><p class="summary">${r.next_steps}</p>` : ''}

  ${p.quick_notes ? `<h2>Meeting Notes</h2><div class="notes-box">${p.quick_notes}</div>` : ''}

  <div class="footer">
    <span>ENENSYS Sales Intelligence — Confidential</span>
    <span>Generated ${new Date(r.generated_at).toLocaleDateString('en-GB')}</span>
  </div>
  <script>window.onload=()=>{window.print()}<\/script>
  </body></html>`)
  win.document.close()
}

// ── QUICK NOTES ───────────────────────────
async function saveNotes() {
  const notes = document.getElementById('quick-notes-input').value
  const { error } = await sb.from('prospects').update({ quick_notes: notes }).eq('id', currentReport.id)
  if (!error) {
    currentReport.quick_notes = notes
    const saved = document.getElementById('notes-saved')
    if (saved) { saved.style.display = 'inline'; setTimeout(() => saved.style.display = 'none', 2000) }
    renderRdxCards(currentReport)
  }
}

// ── EMAIL GENERATOR ───────────────────────
async function generateEmail() {
  const p = currentReport
  if (!p?.report) return
  const r = p.report
  const btn = document.getElementById('btn-gen-email')
  btn.disabled = true; btn.textContent = '⏳ Writing...'

  let email = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:600,messages:[{role:'user',content:`Write a short, personalised first-contact email from an ENENSYS salesperson to ${p.first_name} ${p.last_name}, ${p.role} at ${p.companies?.name||'their company'}.
Based on this intelligence:
- Main pain: ${r.meddpicc?.identify_pain||''}
- Key metrics they care about: ${r.meddpicc?.metrics||''}
- ENENSYS vertical: ${p.vertical}
Rules: max 5 sentences, no buzzwords, reference one specific insight, end with a soft CTA (15-min call). Subject line included. Plain text only.`}]})
    })
    const d = await res.json()
    email = d.content?.[0]?.text || ''
  } else {
    email = `Subject: Quick question about your ${p.vertical||'network'} infrastructure\n\nHi ${p.first_name},\n\nI came across ${p.companies?.name||'your company'} and noticed you're likely dealing with ${r.meddpicc?.identify_pain?.split('.')[0]||'network capacity challenges'}.\n\nAt ENENSYS, we've helped similar organisations in the ${p.vertical||'broadcast & telecom'} space achieve measurable improvements in ${r.meddpicc?.metrics?.split(',')[0]||'network efficiency'}.\n\nWould you be open to a 15-minute call to see if there's a fit?\n\nBest regards`
  }

  document.getElementById('email-output').value = email
  document.getElementById('email-section').style.display = 'block'
  btn.disabled = false; btn.textContent = '📧 Generate Email'
}

function copyEmail() {
  const el = document.getElementById('email-output')
  el.select()
  document.execCommand('copy')
  const btn = document.getElementById('btn-copy-email')
  btn.textContent = '✅ Copied!'
  setTimeout(() => btn.textContent = 'Copy', 1500)
}

// ── DUPLICATE REPORT ──────────────────────
async function duplicateReport() {
  if (!currentReport) return
  const p = currentReport
  const { data, error } = await sb.from('prospects').insert({
    first_name:   p.first_name,
    last_name:    p.last_name + ' (copy)',
    role:         p.role,
    email:        p.email,
    country:      p.country,
    vertical:     p.vertical,
    linkedin_url: p.linkedin_url,
    notes:        p.notes,
    owner_id:     currentUser.id,
    status:       'new',
    report:       p.report,
    report_score: p.report_score,
  }).select().single()
  if (error) { alert('Error: ' + error.message); return }
  await loadReports()
  openReport(data.id)
}

// ── DELETE ────────────────────────────────
async function deleteReport() {
  await softDelete()
}

// ── TALK TRACK ────────────────────────────
async function generateTalkTrack() {
  const p = currentReport; if (!p?.report) return
  const r = p.report
  const btn = document.getElementById('btn-gen-talktrack')
  btn.disabled = true; btn.textContent = '⏳ Writing script...'
  let script = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:800,messages:[{role:'user',content:`Write a 5-minute sales call script for an ENENSYS rep calling ${p.first_name} ${p.last_name} (${p.role} at ${p.companies?.name||'their company'}).
Pain: ${r.meddpicc?.identify_pain||''}
Economic buyer info: ${r.meddpicc?.economic_buyer||''}
Key metrics: ${r.meddpicc?.metrics||''}
Format: Opening (30s) → Discovery questions (2min) → Value prop (1.5min) → Next step ask (30s). Use [PAUSE] for natural breaks. Be conversational, not salesy.`}]})
    })
    const d = await res.json(); script = d.content?.[0]?.text||''
  } else {
    script = `📞 TALK TRACK — ${p.first_name} ${p.last_name} at ${p.companies?.name||'their company'}\n\n━━ OPENING (30s) ━━\n"Hi ${p.first_name}, this is [Your Name] from ENENSYS. I'll be brief — I've been looking at ${p.companies?.name||'your company'} and I think there might be a fit with what we do in ${p.vertical||'broadcast & telecom'}. Do you have 5 minutes?\n[PAUSE]\n\n━━ DISCOVERY (2 min) ━━\n"Great. I'm curious — how are you currently handling [pain area]? And is that something that's becoming more of a priority for you given [recent industry trend]?\n[PAUSE — let them talk]\n\n━━ VALUE PROP (1.5 min) ━━\n"That's exactly what we see with a lot of ${p.companies?.sector||'operators'} at the moment. What we do at ENENSYS is [specific solution for their vertical]. We recently helped [similar company] achieve [concrete result]. The key difference vs what you're probably using today is [differentiator].\n[PAUSE]\n\n━━ NEXT STEP (30s) ━━\n"Would it make sense to set up a 20-minute call with our technical team to walk you through how this would work for your specific setup? I could do [day] or [day] — what works for you?"\n\n⚠ Add Anthropic key for a personalised script based on this prospect's real data.`
  }
  document.getElementById('talktrack-content').innerHTML = `
    <div style="background:#f8f8f8;border-radius:8px;padding:16px;font-size:0.85rem;line-height:1.8;white-space:pre-wrap;color:#333;font-family:inherit">${script}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-sm" onclick="copyText('talktrack-text-copy')">Copy Script</button>
    </div>
    <textarea id="talktrack-text-copy" style="position:absolute;left:-9999px">${script}</textarea>`
  btn.disabled = false; btn.textContent = '↺ Regenerate'
}

// ── BATTLECARD ────────────────────────────
async function generateBattlecard() {
  const p = currentReport; if (!p?.report) return
  const btn = document.getElementById('btn-gen-battlecard')
  btn.disabled = true; btn.textContent = '⏳ Analysing competition...'
  let card = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:900,messages:[{role:'user',content:`Create a competitive battlecard for ENENSYS vs likely competitors in a ${p.vertical||'broadcast & telecom'} deal with ${p.companies?.name||'this company'}.
Known competition in deal: ${p.report.meddpicc?.competition||'unknown'}
For each competitor: their pitch, their weaknesses, ENENSYS counter-argument, one killer question to ask the prospect.
Competitors to cover: Qualcomm (5G Broadcast), Ericsson, Ateme, and any others relevant to ${p.vertical}.
Format as clear sections. Be direct and tactical.`}]})
    })
    const d = await res.json(); card = d.content?.[0]?.text||''
  } else {
    card = `⚔ COMPETITIVE BATTLECARD — ${p.vertical||'Broadcast & Telecom'}\n\n━━ vs QUALCOMM (5G Broadcast) ━━\nTheir pitch: "We're the standard for 5G Broadcast, backed by the chipset ecosystem"\nWeaknesses: No broadcast expertise, pure technology play, limited deployment support\nENENSYS counter: "Qualcomm provides the chip — ENENSYS provides the complete certified system with 15 years of broadcast know-how and 50+ country deployments"\nKiller question: "Has Qualcomm done a live deployment at scale in your region?"\n\n━━ vs ERICSSON ━━\nTheir pitch: "Full network stack — one vendor for everything"\nWeaknesses: Broadcast is not their core, expensive, slow support cycles\nENENSYS counter: "Ericsson is a telecom vendor adapting to broadcast. ENENSYS is purpose-built for this — faster deployment, better TCO, dedicated support"\nKiller question: "What's their SLA for a broadcast-specific issue at 2am?"\n\n━━ vs ATEME ━━\nTheir pitch: "Best-in-class encoding and compression"\nWeaknesses: Encoding only — no end-to-end, no network integration\nENENSYS counter: "Ateme solves encoding. ENENSYS solves the entire signal chain from source to receiver"\nKiller question: "What happens when there's an issue at the network layer — who do you call?"\n\n⚠ Add Anthropic key for a personalised battlecard based on this prospect's specific context.`
  }
  document.getElementById('battlecard-content').innerHTML = `
    <div style="background:#f8f8f8;border-radius:8px;padding:16px;font-size:0.85rem;line-height:1.8;white-space:pre-wrap;color:#333">${card}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-sm" onclick="copyText('battlecard-copy')">Copy</button>
    </div>
    <textarea id="battlecard-copy" style="position:absolute;left:-9999px">${card}</textarea>`
  btn.disabled = false; btn.textContent = '↺ Regenerate'
}

// ── OBJECTION HANDLER ─────────────────────
async function generateObjections() {
  const p = currentReport; if (!p?.report) return
  const btn = document.getElementById('btn-gen-objections')
  btn.disabled = true; btn.textContent = '⏳ Preparing responses...'
  let obj = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:900,messages:[{role:'user',content:`Generate 6 likely sales objections and sharp responses for selling ENENSYS solutions to ${p.first_name} ${p.last_name} (${p.role} at ${p.companies?.name||'their company'}) for ${p.vertical||'broadcast & telecom'}.
Context: ${p.report.meddpicc?.identify_pain||''}.
For each: the objection as they would say it, then a 2-3 sentence response that acknowledges, reframes, and advances the deal. Be direct and confident, not defensive.`}]})
    })
    const d = await res.json(); obj = d.content?.[0]?.text||''
  } else {
    const objections = [
      {o:`"We're happy with our current solution"`, r:`"That's great to hear. Most of our customers said the same before they saw what they were leaving on the table. What would have to be true for you to consider an upgrade in the next 12 months?"`},
      {o:`"Your price is too high"`, r:`"I understand. Let's talk about TCO rather than sticker price — what's the cost of your current limitations? We've seen customers reduce OpEx by 30% within 18 months. Can I walk you through the numbers?"`},
      {o:`"We don't have budget right now"`, r:`"Timing is always a factor. When does your next budget cycle start? I'd rather set up a conversation with your finance team now than miss the window entirely."`},
      {o:`"We need to evaluate other vendors first"`, r:`"Absolutely, that's the right approach. We welcome comparison — we win most competitive evaluations on technical merit. Can I suggest a POC so you're evaluating on real performance data?"`},
      {o:`"We're not ready to make a decision yet"`, r:`"No pressure. What would need to happen for you to be ready? If I can help remove one of those blockers today, would that move things forward?"`},
      {o:`"I'll need to involve other stakeholders"`, r:`"Of course — this decision deserves the right people in the room. Who else should be part of this conversation? I can prepare a tailored brief for each stakeholder if that helps."}`},
    ]
    obj = objections.map(({o,r}) => `🛡 ${o}\n→ ${r}`).join('\n\n')
    obj += '\n\n⚠ Add Anthropic key for objections tailored to this specific prospect.'
  }
  document.getElementById('objections-content').innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px">${obj.split('\n\n').filter(Boolean).map(block => {
      const lines = block.split('\n')
      const isObj = lines[0].startsWith('🛡')
      if (!isObj) return `<p style="font-size:0.78rem;color:#aaa">${block}</p>`
      return `<div style="background:white;border:1px solid #e8e8e8;border-radius:8px;padding:14px 16px">
        <div style="font-size:0.875rem;font-weight:600;color:#1a1a1a;margin-bottom:6px">${lines[0]}</div>
        <div style="font-size:0.85rem;color:#555;line-height:1.6">${lines.slice(1).join(' ')}</div>
      </div>`
    }).join('')}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px">
      <button class="btn btn-sm" onclick="copyText('obj-copy')">Copy All</button>
    </div>
    <textarea id="obj-copy" style="position:absolute;left:-9999px">${obj}</textarea>`
  btn.disabled = false; btn.textContent = '↺ Regenerate'
}


// ── VIEW MODE ─────────────────────────────
let viewMode = localStorage.getItem('si-view') || 'list'

function setView(mode) {
  viewMode = mode
  localStorage.setItem('si-view', mode)
  document.querySelectorAll('.view-toggle-btn').forEach(b => b.classList.remove('active'))
  const btn = document.getElementById('vtb-' + mode)
  if (btn) btn.classList.add('active')
  filterReports()
}

function toggleView() {
  const modes = ['list','cards','grid']
  const next = modes[(modes.indexOf(viewMode) + 1) % modes.length]
  setView(next)
}
let filterState = { stage:'', vertical:'', owner:'', show:'active' }
let sortState   = { by:'date', dir:'desc' }

function setPill(el, group) {
  el.closest('.pills').querySelectorAll('.pill').forEach(p => p.classList.remove('active'))
  el.classList.add('active')
  filterState[group] = el.dataset.val || ''
  filterReports()
}

function setSort(el, by) {
  document.querySelectorAll('.pill-sm').forEach(p => p.classList.remove('active'))
  el.classList.add('active')
  if (sortState.by === by) sortState.dir = sortState.dir === 'desc' ? 'asc' : 'desc'
  else { sortState.by = by; sortState.dir = 'desc' }
  document.getElementById('sort-dir-btn').textContent = sortState.dir === 'desc' ? '↓' : '↑'
  filterReports()
}

function toggleSortDir() {
  sortState.dir = sortState.dir === 'desc' ? 'asc' : 'desc'
  document.getElementById('sort-dir-btn').textContent = sortState.dir === 'desc' ? '↓' : '↑'
  filterReports()
}

function filterReports() {
  const q = (document.getElementById('search-reports')?.value||'').toLowerCase()
  const { stage, vertical, owner, show } = filterState

  let list = allReports.filter(r => {
    const name = (r.first_name+' '+r.last_name+' '+(r.companies?.name||'')+' '+(r.country||'')).toLowerCase()
    const matchQ       = !q        || name.includes(q)
    const matchStage   = !stage    || r.stage === stage
    const matchVert    = !vertical || r.vertical === vertical
    const matchOwner   = !owner    || r.owner_id === owner
    const matchShow    = show==='pinned'   ? r.pinned :
                         show==='archived' ? r.archived :
                         !r.archived && !r.deleted
    return matchQ && matchStage && matchVert && matchOwner && matchShow
  })

  // Sort
  const scoreOrder = { high:3, medium:2, low:1, unanalyzed:0 }
  const stageOrder = { prospecting:1, qualification:2, demo:3, proposal:4, negotiation:5, closed_won:6, closed_lost:7 }
  list.sort((a,b) => {
    let diff = 0
    if (sortState.by==='name')  diff = (a.first_name+' '+a.last_name).localeCompare(b.first_name+' '+b.last_name)
    if (sortState.by==='score') diff = (scoreOrder[b.report_score]||0) - (scoreOrder[a.report_score]||0)
    if (sortState.by==='stage') diff = (stageOrder[a.stage]||0) - (stageOrder[b.stage]||0)
    if (sortState.by==='date')  diff = new Date(b.created_at) - new Date(a.created_at)
    return sortState.dir === 'asc' ? -diff : diff
  })

  // Pinned always first
  list.sort((a,b) => (b.pinned?1:0) - (a.pinned?1:0))

  const active = Object.values(filterState).some(v => v && v !== 'active')
  const countEl = document.getElementById('reports-count')
  if (countEl) countEl.textContent = list.length + ' report' + (list.length!==1?'s':'') + (active||q?' · filtered':'')

  renderReportsListFiltered(list)
}

function renderReportsListFiltered(reports) {
  const container = document.getElementById('reports-list')
  if (groupByCompany && reports.length) {
    const byCompany = {}
    reports.forEach(r => {
      const k = r.companies?.name || '(Sans entreprise)'
      if (!byCompany[k]) byCompany[k] = []
      byCompany[k].push(r)
    })
    const sorted = Object.entries(byCompany).sort((a,b) => b[1].length - a[1].length)
    container.innerHTML = sorted.map(([co, rs]) => `
      <div class="company-group">
        <div class="company-group-header" onclick="openCompanyView('${co.replace(/'/g,"\\'")}')">
          <span>🏢 ${co}</span>
          <span class="company-group-count">${rs.length} contact${rs.length>1?'s':''}</span>
        </div>
        <div class="company-group-body">
          ${rs.map(r => reportListRow(r)).join('')}
        </div>
      </div>`).join('')
    return
  }
  if (!reports.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-icon">🔍</div>
      <div class="empty-title">No reports found</div>
      <div class="empty-desc">Try adjusting your search or filters</div>
      <button class="btn btn-primary" onclick="showPage('new-report')">✦ New Report</button>
    </div>`
    return
  }
  if (viewMode === 'cards') {
    container.innerHTML = `<div class="reports-cards-view">${reports.map(r => reportCardMedium(r)).join('')}</div>`
  } else if (viewMode === 'grid') {
    container.innerHTML = `<div class="reports-grid-view">${reports.map(r => reportCardLarge(r)).join('')}</div>`
  } else {
    container.innerHTML = reports.map(r => reportListRow(r)).join('')
  }
}

// LIST ROW
function reportListRow(r) {
  const stale = r.report && (Date.now() - new Date(r.updated_at||r.created_at)) > 30*24*60*60*1000
  const sp = { prospecting:14, qualification:28, demo:43, proposal:57, negotiation:72, closed_won:100, closed_lost:100 }
  const sc = { closed_won:'#22c55e', closed_lost:'#ef4444' }
  const prog = sp[r.stage]||0
  const col = sc[r.stage]||'#8dc63f'
  const pd = r.report ? encodePreview(r) : null
  const ownerColor = getOwnerColor(r.owner_id)
  const ownerName  = r.profiles?.full_name || r.profiles?.email || ''
  return `<div class="report-row ${r.report?'has-report':''} ${r.pinned?'pinned':''} ${r.archived?'archived':''}" style="border-left:3px solid ${ownerColor}""
    onclick="openReport('${r.id}')"
    ${pd?`data-preview="${pd}" onmouseenter="showPreviewFromEl(this)" onmouseleave="hidePreview()"`:''}>
    <div class="report-row-avatar">${initials(r.first_name+' '+r.last_name)}</div>
    <div class="report-row-info">
      <div class="report-row-name">
        ${r.first_name} ${r.last_name}
        ${r.archived?'<span class="status-pill archived-pill">Archived</span>':''}
        ${stale?'<span class="status-pill stale-pill">Stale</span>':''}
      </div>
      <div class="report-row-sub">${r.role||''} ${r.companies?.name?'· '+r.companies.name:''} ${r.country?'· '+r.country:''}</div>
      ${r.stage?`<div class="stage-progress-bar"><div class="stage-progress-fill" style="width:${prog}%;background:${col}"></div></div>`:''}
    </div>
    <div class="report-row-right">
      ${r.stage?stagePill(r.stage):''}
      ${r.vertical?`<span class="badge badge-vertical" style="font-size:0.68rem">${r.vertical}</span>`:''}
      ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed">No report</span>'}
      ${ownerName?`<span class="owner-pill-d" style="background:${ownerColor}25;color:${ownerColor};border-color:${ownerColor}40" title="${ownerName}">${initials(ownerName)}</span>`:''}
      <button class="pin-quick-btn ${r.pinned?'pinned':''}" onclick="quickPin('${r.id}',event)">${r.pinned?'⭐':'☆'}</button>
      <span class="report-row-date">${timeAgo(r.created_at)}</span>
    </div>
  </div>`
}

// MEDIUM CARD (cards view — 3 per row)
function reportCardMedium(r) {
  const stale = r.report && (Date.now() - new Date(r.updated_at||r.created_at)) > 30*24*60*60*1000
  return `<div class="report-card-medium ${r.pinned?'pinned':''}" onclick="openReport('${r.id}')">
    <div class="rcm-top">
      <div class="report-row-avatar" style="width:40px;height:40px;font-size:0.85rem;flex-shrink:0">${initials(r.first_name+' '+r.last_name)}</div>
      <div style="flex:1;min-width:0">
        <div class="rcm-name">${r.first_name} ${r.last_name}</div>
        <div class="rcm-sub">${r.role||''}</div>
        <div class="rcm-company">${r.companies?.name||''} ${r.country?'· '+r.country:''}</div>
      </div>
      <button class="pin-quick-btn ${r.pinned?'pinned':''}" onclick="quickPin('${r.id}',event)" style="align-self:flex-start">${r.pinned?'⭐':'☆'}</button>
    </div>
    <div class="rcm-footer">
      <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${r.stage?stagePill(r.stage):''}
        ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed">—</span>'}
        ${stale?'<span class="status-pill stale-pill">Stale</span>':''}
      </div>
      <span class="report-row-date">${timeAgo(r.created_at)}</span>
    </div>
  </div>`
}

// LARGE CARD (grid view — 2 per row, tall, shows summary)
function reportCardLarge(r) {
  const stale = r.report && (Date.now() - new Date(r.updated_at||r.created_at)) > 30*24*60*60*1000
  const summary = (r.report?.company_summary||'').slice(0,130)
  return `<div class="report-card-large ${r.pinned?'pinned':''}" onclick="openReport('${r.id}')">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px">
      <div class="rcl-avatar" style="background:${getOwnerColor(r.owner_id)};color:white">${initials(r.first_name+' '+r.last_name)}</div>
      <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">
        <button class="pin-quick-btn ${r.pinned?'pinned':''}" onclick="quickPin('${r.id}',event)">${r.pinned?'⭐':'☆'}</button>
        ${r.owner_id?`<span class="owner-pill-d" style="background:${getOwnerColor(r.owner_id)}25;color:${getOwnerColor(r.owner_id)}" title="${r.profiles?.full_name||''}">${initials(r.profiles?.full_name||r.profiles?.email||'?')}</span>`:''}
      </div>
    </div>
    <div class="rcl-name">${r.first_name} ${r.last_name}</div>
    <div class="rcl-role">${r.role||''} ${r.companies?.name?'· '+r.companies.name:''}</div>
    <div class="rcl-country">${r.country||''} ${r.vertical?'· '+r.vertical:''}</div>
    ${summary?`<div class="rcl-summary">${summary}${r.report?.company_summary?.length>130?'...':''}</div>`:'<div class="rcl-no-report">No report generated yet</div>'}
    <div class="rcl-footer">
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px">
        ${r.stage?stagePill(r.stage):''}
        ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed">No report</span>'}
        ${stale?'<span class="status-pill stale-pill">Stale</span>':''}
      </div>
      <span class="report-row-date">${timeAgo(r.created_at)}</span>
    </div>
  </div>`
}

function encodePreview(r) {
  try {
    return encodeURIComponent(JSON.stringify({
      id:r.id, first_name:r.first_name, last_name:r.last_name,
      country:r.country, report_score:r.report_score,
      heat_score:r.report?.heat_score,
      company_summary:(r.report?.company_summary||'').slice(0,150),
      identify_pain:(r.report?.meddpicc?.identify_pain||'').slice(0,100),
      companies:r.companies
    }))
  } catch(e) { return null }
}

// ── PIN / ARCHIVE / TRASH ─────────────────
async function togglePin() {
  if (!currentReport) return
  const newVal = !currentReport.pinned
  await sb.from('prospects').update({ pinned: newVal }).eq('id', currentReport.id)
  currentReport.pinned = newVal
  await loadReports()
  const btn = document.getElementById('rd-btn-pin')
  if (btn) btn.textContent = newVal ? '⭐ Pinned' : '☆ Pin'
}

async function quickPin(id, e) {
  e.stopPropagation()
  const r = allReports.find(x => x.id === id)
  if (!r) return
  const newVal = !r.pinned
  await sb.from('prospects').update({ pinned: newVal }).eq('id', id)
  r.pinned = newVal
  filterReports()
}

async function toggleArchive() {
  if (!currentReport) return
  const newVal = !currentReport.archived
  if (newVal) {
    const ok = await showConfirm({
      title: 'Archive this report?',
      desc: 'It will be hidden from the main list. You can restore it anytime from the "Archived" filter.',
      icon: '📦',
      okLabel: 'Archive',
      okDanger: false
    })
    if (!ok) return
  }
  await sb.from('prospects').update({ archived: newVal }).eq('id', currentReport.id)
  toast(newVal ? 'Report archived' : 'Report restored')
  await loadReports()
  showPage('reports')
}

async function softDelete() {
  if (!currentReport) return
  const name = `${currentReport.first_name} ${currentReport.last_name}`
  const ok = await showConfirm({
    title: 'Move to Trash?',
    desc: `"${name}" will be moved to trash. You can restore it from the Trash page.`,
    icon: '🗑',
    okLabel: 'Move to Trash',
    okDanger: true
  })
  if (!ok) return
  await sb.from('prospects').update({ deleted: true }).eq('id', currentReport.id)
  toast('Moved to trash')
  currentReport = null
  await loadReports()
  showPage('reports')
}

async function loadTrash() {
  const { data } = await sb.from('prospects').select('id,first_name,last_name,role,companies(name)').eq('deleted', true).eq('owner_id', currentUser.id)
  const list = data || []
  document.getElementById('trash-list').innerHTML = list.length ? list.map(p => `
    <div class="report-row">
      <div class="report-row-avatar">${initials(p.first_name+' '+p.last_name)}</div>
      <div class="report-row-info">
        <div class="report-row-name">${p.first_name} ${p.last_name}</div>
        <div class="report-row-sub">${p.role||''} ${p.companies?.name?'· '+p.companies.name:''}</div>
      </div>
      <div class="report-row-right" style="gap:6px">
        <button class="btn btn-sm" onclick="restoreReport('${p.id}',event)">↩ Restore</button>
        <button class="btn btn-sm btn-danger-ghost" onclick="permDelete('${p.id}',event)">Delete forever</button>
      </div>
    </div>`).join('') : '<div class="empty-state"><div class="empty-icon">🗑</div><div class="empty-title">Trash is empty</div></div>'
}

async function restoreReport(id, e) {
  e.stopPropagation()
  await sb.from('prospects').update({ deleted: false }).eq('id', id)
  toast('Report restored')
  await loadTrash(); await loadReports()
}

async function permDelete(id, e) {
  e.stopPropagation()
  const ok = await showConfirm({
    title: 'Delete permanently?',
    desc: 'This report will be gone forever. There is no way to recover it.',
    icon: '⚠️',
    okLabel: 'Delete Forever',
    okDanger: true
  })
  if (!ok) return
  await sb.from('prospects').delete().eq('id', id)
  toast('Report permanently deleted', 'error')
  await loadTrash()
}

function showPreviewFromEl(el) {
  try {
    const data = JSON.parse(decodeURIComponent(el.dataset.preview || '{}'))
    showPreview(el, data)
  } catch(e) {}
}

// ── KEYBOARD SHORTCUTS ────────────────────
document.addEventListener('keydown', e => {
  const tag = document.activeElement?.tagName?.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (e.key === 'Escape') document.activeElement.blur()
    return
  }
  if (document.getElementById('modal-confirm')?.classList.contains('open')) return
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); showPage('new-report') }
  if (e.key === '/')  { e.preventDefault(); const s=document.getElementById('search-reports'); if(s){showPage('reports');s.focus()} }
  if (e.key === 'Escape') { showPage('reports') }
  if (e.key === 'f' || e.key === 'F') { if (document.getElementById('page-report-detail').classList.contains('active')) toggleFocusMode() }
  if (e.key === 'q' || e.key === 'Q') { e.preventDefault(); openQuickNote() }
  if ((e.metaKey||e.ctrlKey) && e.key === 'k') { e.preventDefault(); document.getElementById('search-reports')?.focus(); showPage('reports') }
})

// ── OWNER ─────────────────────────────────
async function loadProfiles() {
  const { data } = await sb.from('profiles').select('id, full_name, email')
  allProfiles = data || []
  populateOwnerSelect()
}

function populateOwnerSelect() {
  const sel = document.getElementById('nr-owner')
  if (!sel) return
  sel.innerHTML = `<option value="${currentUser.id}">Me (${currentProfile?.full_name||currentUser.email})</option>`
    + allProfiles.filter(p => p.id !== currentUser.id).map(p =>
        `<option value="${p.id}">${p.full_name||p.email}</option>`
      ).join('')
}

/* ═══════════════════════════════════════════
   BIG UPDATE — Pipeline, Contacts, Follow-ups,
   Market Watch, Deep Research
   ═══════════════════════════════════════════ */

// ── FOLLOW-UPS ────────────────────────────
function renderFollowUpWidget() {
  const widget = document.getElementById('followup-widget')
  if (!widget) return
  const today = new Date(); today.setHours(0,0,0,0)
  const inWeek = new Date(today); inWeek.setDate(inWeek.getDate() + 7)

  const due = allReports.filter(r => {
    if (!r.next_follow_up || r.archived || r.deleted) return false
    const d = new Date(r.next_follow_up)
    return d <= inWeek
  }).sort((a,b) => new Date(a.next_follow_up) - new Date(b.next_follow_up))

  if (!due.length) { widget.style.display = 'none'; return }

  widget.style.display = 'block'
  widget.innerHTML = `
    <div class="followup-box">
      <div class="followup-title">📅 To follow up this week (${due.length})</div>
      ${due.slice(0,5).map(r => {
        const d = new Date(r.next_follow_up)
        const overdue = d < today
        return `<div class="followup-row" onclick="openReport('${r.id}')">
          <span class="followup-date ${overdue?'overdue':''}">${overdue?'⚠ Overdue':d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</span>
          <span class="followup-name">${r.first_name} ${r.last_name}</span>
          <span class="followup-company">${r.companies?.name||''}</span>
          ${r.stage?stagePill(r.stage):''}
        </div>`
      }).join('')}
    </div>`
}

async function updateFollowUp(date) {
  if (!currentReport) return
  await sb.from('prospects').update({ next_follow_up: date || null }).eq('id', currentReport.id)
  currentReport.next_follow_up = date
  toast(date ? 'Follow-up set for ' + new Date(date).toLocaleDateString('en-GB') : 'Follow-up cleared')
  loadReports()
}

// ── MULTI-CONTACTS ────────────────────────
let currentContacts = []

const MEDDIC_ROLES = {
  economic_buyer: { label:'Economic Buyer', color:'#8dc63f', bg:'#e8f5d0' },
  champion:       { label:'Champion',       color:'#7e22ce', bg:'#fdf4ff' },
  decision_maker: { label:'Decision Maker', color:'#0369a1', bg:'#f0f9ff' },
  influencer:     { label:'Influencer',     color:'#d97706', bg:'#fff8e1' },
  blocker:        { label:'Blocker',        color:'#dc2626', bg:'#fff1f2' },
}

async function loadContacts(prospectId) {
  const { data } = await sb.from('contacts').select('*').eq('prospect_id', prospectId).order('created_at')
  currentContacts = data || []
  if (activeSection === 'contacts') renderContacts()
  if (currentReport) renderRdxCards(currentReport)
}

function renderContacts() {
  const el = document.getElementById('contacts-section')
  if (!el) return
  el.innerHTML = `
    <div class="rc" style="margin-top:14px">
      <div class="rc-title" style="justify-content:space-between">
        👥 Contacts (${currentContacts.length})
        <button class="btn btn-sm btn-primary" style="font-size:0.72rem;padding:4px 10px" onclick="showContactForm()">+ Add</button>
      </div>
      <div id="contact-form" style="display:none" class="contact-form">
        <div class="form-row">
          <div class="form-group"><label>Name *</label><input type="text" id="ct-name" placeholder="Jane Doe" /></div>
          <div class="form-group"><label>Job Title</label><input type="text" id="ct-role" placeholder="VP Engineering" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>MEDDIC Role</label>
            <select id="ct-meddic">
              <option value="">Select...</option>
              <option value="economic_buyer">💰 Economic Buyer</option>
              <option value="champion">🏆 Champion</option>
              <option value="decision_maker">⚖ Decision Maker</option>
              <option value="influencer">📣 Influencer</option>
              <option value="blocker">🚧 Blocker</option>
            </select>
          </div>
          <div class="form-group"><label>Email</label><input type="email" id="ct-email" placeholder="email@company.com" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Phone</label><input type="text" id="ct-phone" placeholder="+33..." /></div>
          <div class="form-group"><label>LinkedIn</label><input type="url" id="ct-linkedin" placeholder="https://linkedin.com/in/..." /></div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
          <button class="btn btn-sm" onclick="hideContactForm()">Cancel</button>
          <button class="btn btn-sm btn-primary" onclick="saveContact()">Save Contact</button>
        </div>
      </div>
      ${currentContacts.length ? currentContacts.map(c => {
        const mr = MEDDIC_ROLES[c.meddic_role]
        return `<div class="contact-row">
          <div class="contact-avatar">${initials(c.name)}</div>
          <div class="contact-info">
            <div class="contact-name">${c.name} ${mr?`<span class="meddic-role-pill" style="background:${mr.bg};color:${mr.color}">${mr.label}</span>`:''}</div>
            <div class="contact-sub">${[c.role, c.email, c.phone].filter(Boolean).join(' · ')}</div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0">
            ${c.linkedin_url?`<a href="${c.linkedin_url}" target="_blank" class="contact-link" onclick="event.stopPropagation()">in</a>`:''}
            ${c.email?`<a href="mailto:${c.email}" class="contact-link" onclick="event.stopPropagation()">✉</a>`:''}
            <button class="contact-del" onclick="deleteContact('${c.id}')">✕</button>
          </div>
        </div>`
      }).join('') : '<div style="font-size:0.82rem;color:#999;padding:8px 0">No contacts yet. Add the Economic Buyer, Champion and other stakeholders.</div>'}
    </div>`
}

function showContactForm() { document.getElementById('contact-form').style.display = 'block' }
function hideContactForm() { document.getElementById('contact-form').style.display = 'none' }

async function saveContact() {
  const name = document.getElementById('ct-name').value.trim()
  if (!name) { toast('Name is required', 'error'); return }
  const { error } = await sb.from('contacts').insert({
    prospect_id: currentReport.id,
    name,
    role:         document.getElementById('ct-role').value,
    meddic_role:  document.getElementById('ct-meddic').value || null,
    email:        document.getElementById('ct-email').value,
    phone:        document.getElementById('ct-phone').value,
    linkedin_url: document.getElementById('ct-linkedin').value,
  })
  if (error) { toast('Error: '+error.message, 'error'); return }
  toast('Contact added')
  await loadContacts(currentReport.id)
}

async function deleteContact(id) {
  const ok = await showConfirm({ title:'Remove contact?', desc:'This contact will be removed from the prospect.', icon:'👥', okLabel:'Remove', okDanger:true })
  if (!ok) return
  await sb.from('contacts').delete().eq('id', id)
  toast('Contact removed')
  await loadContacts(currentReport.id)
}

// ── PIPELINE KANBAN ───────────────────────
const KANBAN_STAGES = [
  { id:'prospecting',   label:'Prospecting',   color:'#94a3b8' },
  { id:'qualification', label:'Qualification', color:'#f59e0b' },
  { id:'demo',          label:'Demo',          color:'#8b5cf6' },
  { id:'proposal',      label:'Proposal',      color:'#3b82f6' },
  { id:'negotiation',   label:'Negotiation',   color:'#f97316' },
  { id:'closed_won',    label:'Won',           color:'#22c55e' },
  { id:'closed_lost',   label:'Lost',          color:'#ef4444' },
]

function renderKanban() {
  const board = document.getElementById('kanban-board')
  if (!board) return
  const active = allReports.filter(r => !r.archived && !r.deleted)
  document.getElementById('pipeline-subtitle').textContent = active.length + ' reports · drag between stages'

  board.innerHTML = KANBAN_STAGES.map(stage => {
    const items = active.filter(r => (r.stage||'prospecting') === stage.id)
    return `<div class="kanban-col" data-stage="${stage.id}"
      ondragover="event.preventDefault();this.classList.add('drag-over')"
      ondragleave="this.classList.remove('drag-over')"
      ondrop="kanbanDrop(event,'${stage.id}')">
      <div class="kanban-col-header" style="border-top:3px solid ${stage.color}">
        <span class="kanban-col-title">${stage.label}</span>
        <span class="kanban-col-count">${items.length}</span>
      </div>
      <div class="kanban-col-body">
        ${items.map(r => `
          <div class="kanban-card" draggable="true"
            ondragstart="event.dataTransfer.setData('text/plain','${r.id}');this.classList.add('dragging')"
            ondragend="this.classList.remove('dragging')"
            onclick="openReport('${r.id}')">
            <div class="kanban-card-name">${r.pinned?'⭐ ':''}${r.first_name} ${r.last_name}</div>
            <div class="kanban-card-sub">${r.companies?.name||r.role||''}</div>
            <div class="kanban-card-footer">
              ${r.report?scoreBadge(r.report_score):'<span class="badge badge-unanalyzed" style="font-size:0.62rem">—</span>'}
              ${r.next_follow_up?`<span class="kanban-followup">📅 ${new Date(r.next_follow_up).toLocaleDateString('en-GB',{day:'2-digit',month:'short'})}</span>`:''}
            </div>
          </div>`).join('')}
      </div>
    </div>`
  }).join('')
}

async function kanbanDrop(e, newStage) {
  e.preventDefault()
  document.querySelectorAll('.kanban-col').forEach(c => c.classList.remove('drag-over'))
  const id = e.dataTransfer.getData('text/plain')
  if (!id) return
  const r = allReports.find(x => x.id === id)
  if (!r || r.stage === newStage) return
  r.stage = newStage
  renderKanban()
  await sb.from('prospects').update({ stage: newStage }).eq('id', id)
  toast(`Moved to ${KANBAN_STAGES.find(s=>s.id===newStage)?.label}`)
}

// ── MARKET WATCH (detailed intelligence scan) ──
async function loadAlerts() {
  const { data } = await sb.from('market_alerts')
    .select('*, prospects(first_name, last_name, companies(name))')
    .order('created_at', { ascending: false })
    .limit(100)
  renderAlerts(data || [])
  updateAlertsBadge(data || [])
}

function updateAlertsBadge(alerts) {
  const unread = alerts.filter(a => !a.read).length
  const badge = document.getElementById('alerts-badge')
  if (!badge) return
  badge.style.display = unread ? 'inline-flex' : 'none'
  badge.textContent = unread
}

const ALERT_TYPES = {
  leadership:  { icon:'👔', label:'Leadership Change', color:'#7e22ce' },
  funding:     { icon:'💰', label:'Funding / Budget', color:'#22c55e' },
  tender:      { icon:'📄', label:'Tender / RFP', color:'#3b82f6' },
  merger:      { icon:'🤝', label:'M&A Activity', color:'#f97316' },
  tech:        { icon:'⚙', label:'Tech Project', color:'#0369a1' },
  partnership: { icon:'🔗', label:'Partnership', color:'#8b5cf6' },
  regulatory:  { icon:'⚖', label:'Regulatory', color:'#dc2626' },
  other:       { icon:'📰', label:'News', color:'#666' },
}

function renderAlerts(alerts) {
  const el = document.getElementById('alerts-list')
  if (!el) return
  if (!alerts.length) {
    el.innerHTML = `<div class="empty-state">
      <div class="empty-icon">🔔</div>
      <div class="empty-title">No alerts yet</div>
      <div class="empty-desc">Pin reports (⭐) then click "Scan Now" to run a market intelligence scan.</div>
    </div>`
    return
  }
  el.innerHTML = alerts.map(a => {
    const t = ALERT_TYPES[a.type] || ALERT_TYPES.other
    const prospectName = a.prospects ? `${a.prospects.first_name} ${a.prospects.last_name}` : ''
    const companyName = a.prospects?.companies?.name || ''
    return `<div class="alert-card ${a.read?'read':''}" onclick="markAlertRead('${a.id}')">
      <div class="alert-icon" style="background:${t.color}15;color:${t.color}">${t.icon}</div>
      <div class="alert-content">
        <div class="alert-top">
          <span class="alert-type-pill" style="background:${t.color}15;color:${t.color}">${t.label}</span>
          <span class="alert-company">${companyName} ${prospectName?'· '+prospectName:''}</span>
          <span class="alert-date">${timeAgo(a.created_at)}</span>
        </div>
        <div class="alert-title">${a.title}</div>
        ${a.detail?`<div class="alert-detail">${a.detail}</div>`:''}
        ${a.url?`<a href="${a.url}" target="_blank" class="alert-link" onclick="event.stopPropagation()">Read source ↗</a>`:''}
      </div>
      ${!a.read?'<div class="alert-unread-dot"></div>':''}
      <button class="alert-del-btn" onclick="deleteAlert('${a.id}',event)" title="Delete">✕</button>
    </div>`
  }).join('')
}

async function markAlertRead(id) {
  await sb.from('market_alerts').update({ read: true }).eq('id', id)
  loadAlerts()
}

async function deleteAlert(id, e) {
  if (e) e.stopPropagation()
  await sb.from('market_alerts').delete().eq('id', id)
  toast('Alert deleted')
  loadAlerts()
}

async function clearAllAlerts() {
  const ok = await showConfirm({ title:'Clear all alerts?', desc:'All market watch alerts will be permanently deleted.', icon:'🔔', okLabel:'Clear All', okDanger:true })
  if (!ok) return
  const ids = (await sb.from('market_alerts').select('id, prospects!inner(owner_id)').eq('prospects.owner_id', currentUser.id)).data || []
  for (const a of ids) await sb.from('market_alerts').delete().eq('id', a.id)
  toast('All alerts cleared')
  loadAlerts()
}

async function scanMarket() {
  const pinned = allReports.filter(r => r.pinned && !r.deleted)
  if (!pinned.length) {
    toast('Pin at least one report (⭐) to scan', 'info')
    return
  }
  const btn = document.getElementById('btn-scan-market')
  btn.disabled = true; btn.textContent = '⏳ Scanning...'
  document.getElementById('scan-progress').style.display = 'block'

  let done = 0
  for (const p of pinned) {
    document.getElementById('scan-step').textContent = `● Deep scanning ${p.companies?.name || p.first_name + ' ' + p.last_name}... (${done+1}/${pinned.length})`
    document.getElementById('scan-fill').style.width = Math.round((done+0.5)/pinned.length*100)+'%'
    try {
      const alerts = ANTHROPIC_KEY ? await scanCompanyAI(p) : await scanCompanyDemo(p)
      for (const a of alerts) {
        await sb.from('market_alerts').insert({
          prospect_id: p.id,
          type: a.type || 'other',
          title: a.title,
          detail: a.detail || '',
          url: a.url || '',
        })
      }
    } catch(e) { console.error('Scan failed for', p.id, e) }
    done++
    document.getElementById('scan-fill').style.width = Math.round(done/pinned.length*100)+'%'
  }

  document.getElementById('scan-progress').style.display = 'none'
  btn.disabled = false; btn.textContent = '⟳ Scan Now'
  toast(`Scan complete — ${pinned.length} compan${pinned.length===1?'y':'ies'} analysed`)
  loadAlerts()
}

async function scanCompanyAI(p) {
  const company = p.companies?.name || p.notes?.split('\n')[0] || ''
  const prompt = `You are a market intelligence analyst at ENENSYS Technologies (broadcast & telecom solutions).
Run a DEEP and DETAILED intelligence scan on "${company}" (${p.companies?.country||p.country||''}, sector: ${p.companies?.sector||p.vertical||''}).

Search the web extensively for VERY RECENT information (last 3 months priority, max 6 months) on ALL of these dimensions:
1. LEADERSHIP: new CEO/CTO/CIO/VP appointments, departures, reorganisations
2. FUNDING: fundraising, budget announcements, capex plans, financial results
3. TENDERS: public RFPs, tenders, procurement notices related to broadcast/telecom/network infrastructure
4. M&A: mergers, acquisitions, divestitures, joint ventures
5. TECH PROJECTS: network upgrades, 5G rollouts, broadcast migrations, infrastructure modernisation announcements
6. PARTNERSHIPS: new vendor partnerships, technology alliances (especially with ENENSYS competitors: Qualcomm, Ericsson, Ateme, Harmonic)
7. REGULATORY: spectrum auctions, regulatory changes affecting their operations, compliance deadlines

For EACH relevant finding, be SPECIFIC: include names, dates, amounts, sources.
Assess the SALES IMPLICATION for ENENSYS for each finding.

Reply ONLY with a valid JSON array (no markdown). Each item:
{"type":"leadership|funding|tender|merger|tech|partnership|regulatory","title":"Specific headline with names/numbers","detail":"2-3 sentences: what happened + why it matters for ENENSYS sales + recommended action","url":"source url if available"}

If genuinely nothing relevant found, return [].`

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method:'POST',
    headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01','anthropic-beta':'web-search-2025-03-05'},
    body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:2500,tools:[{type:'web_search_20250305',name:'web_search'}],messages:[{role:'user',content:prompt}]})
  })
  const d = await res.json()
  let t = ''; for (const b of d.content||[]) if (b.type==='text') t+=b.text
  const c = t.replace(/```json|```/g,'').trim()
  try { return JSON.parse(c) } catch { 
    try { return JSON.parse(c.match(/\[[\s\S]*\]/)[0]) } catch { return [] }
  }
}

async function scanCompanyDemo(p) {
  await new Promise(r => setTimeout(r, 1200))
  const company = p.companies?.name || 'this company'
  return [
    { type:'tech', title:`⚠ Demo scan — ${company}`, detail:`Add your ANTHROPIC_KEY in script.js to run real market intelligence scans with live web search. The real scan covers: leadership changes, funding, tenders/RFPs, M&A, tech projects, partnerships and regulatory changes — with sales implications for each finding.`, url:'' },
  ]
}

/* ═══════════════════════════════════════════
   STATS PAGE — funnel, win rate, leaderboard,
   heatmap, weekly digest
   ═══════════════════════════════════════════ */

function renderStats() {
  const el = document.getElementById('stats-content')
  if (!el) return
  const reports = allReports.filter(r => !r.deleted)
  if (!reports.length) {
    el.innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><div class="empty-title">No data yet</div><div class="empty-desc">Create reports to see statistics.</div></div>'
    return
  }

  document.getElementById('stats-subtitle').textContent = reports.length + ' reports analysed'

  const stageOrder = ['prospecting','qualification','demo','proposal','negotiation','closed_won','closed_lost']
  const stageLabels = { prospecting:'Prospecting', qualification:'Qualification', demo:'Demo', proposal:'Proposal', negotiation:'Negotiation', closed_won:'Won', closed_lost:'Lost' }
  const stageColors = { prospecting:'#94a3b8', qualification:'#f59e0b', demo:'#8b5cf6', proposal:'#3b82f6', negotiation:'#f97316', closed_won:'#22c55e', closed_lost:'#ef4444' }

  // ── helpers ──
  const countBy = (arr, fn) => arr.reduce((m,x) => { const k = fn(x)||'—'; m[k]=(m[k]||0)+1; return m }, {})
  const bar = (label, count, max, color='#8dc63f') => `
    <div class="stat-bar-row">
      <span class="stat-bar-label">${label}</span>
      <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${max?Math.round(count/max*100):0}%;background:${color}"></div></div>
      <span class="stat-bar-count">${count}</span>
    </div>`

  // ── 1. Conversion funnel ──
  const funnelStages = ['prospecting','qualification','demo','proposal','negotiation','closed_won']
  const stageCounts = countBy(reports, r => r.stage || 'prospecting')
  // cumulative funnel: deals at or past each stage
  const stageIdx = s => stageOrder.indexOf(s)
  const funnel = funnelStages.map(s => ({
    stage: s,
    count: reports.filter(r => {
      const i = stageIdx(r.stage||'prospecting')
      return r.stage === 'closed_won' ? true : (r.stage !== 'closed_lost' && i >= stageIdx(s))
    }).length
  }))
  const fMax = funnel[0]?.count || 1

  // ── 2. Win rate ──
  const won  = reports.filter(r => r.stage === 'closed_won').length
  const lost = reports.filter(r => r.stage === 'closed_lost').length
  const winRate = (won+lost) ? Math.round(won/(won+lost)*100) : null

  // win rate by owner
  const owners = [...new Set(reports.map(r => r.owner_name).filter(Boolean))]
  const ownerStats = owners.map(o => {
    const mine = reports.filter(r => r.owner_name === o)
    const w = mine.filter(r => r.stage==='closed_won').length
    const l = mine.filter(r => r.stage==='closed_lost').length
    const active = mine.filter(r => !['closed_won','closed_lost'].includes(r.stage)).length
    const hot = mine.filter(r => (r.report?.heat_score||0) >= 7).length
    return { name:o, total:mine.length, won:w, lost:l, active, hot, rate:(w+l)?Math.round(w/(w+l)*100):null }
  }).sort((a,b) => b.total - a.total)

  // win rate by vertical
  const verticals = [...new Set(reports.map(r => r.vertical).filter(Boolean))]
  const vertStats = verticals.map(v => {
    const mine = reports.filter(r => r.vertical === v)
    const w = mine.filter(r => r.stage==='closed_won').length
    const l = mine.filter(r => r.stage==='closed_lost').length
    return { name:v, total:mine.length, rate:(w+l)?Math.round(w/(w+l)*100):null }
  }).sort((a,b) => b.total - a.total)
  const vMax = Math.max(...vertStats.map(v=>v.total), 1)

  // ── 3. Avg deal age by stage ──
  const now = Date.now()
  const ageByStage = funnelStages.concat(['closed_lost']).map(s => {
    const mine = reports.filter(r => (r.stage||'prospecting') === s)
    if (!mine.length) return { stage:s, avg:null, n:0 }
    const avg = Math.round(mine.reduce((sum,r) => sum + (now - new Date(r.created_at))/86400000, 0) / mine.length)
    return { stage:s, avg, n:mine.length }
  }).filter(x => x.n > 0)
  const aMax = Math.max(...ageByStage.map(a=>a.avg||0), 1)

  // ── 4. Activity heatmap (12 weeks, créations + updates) ──
  const weeks = 12
  const days = []
  const today = new Date(); today.setHours(0,0,0,0)
  const dayStart = new Date(today); dayStart.setDate(dayStart.getDate() - (weeks*7 - 1))
  const activityMap = {}
  reports.forEach(r => {
    [r.created_at, r.updated_at].filter(Boolean).forEach(d => {
      const key = new Date(d).toISOString().slice(0,10)
      activityMap[key] = (activityMap[key]||0) + 1
    })
  })
  let hMax = 1
  for (let i = 0; i < weeks*7; i++) {
    const d = new Date(dayStart); d.setDate(d.getDate()+i)
    const key = d.toISOString().slice(0,10)
    const v = activityMap[key]||0
    if (v > hMax) hMax = v
    days.push({ key, v, future: d > today })
  }
  const heatColor = v => v===0 ? '#f0f0f0' : v<=hMax*0.33 ? '#d4ecae' : v<=hMax*0.66 ? '#a8d667' : '#8dc63f'

  // ── 5. Weekly digest ──
  const weekAgo = new Date(now - 7*86400000)
  const createdThisWeek = reports.filter(r => new Date(r.created_at) > weekAgo)
  const wonThisWeek  = reports.filter(r => r.stage==='closed_won' && new Date(r.updated_at) > weekAgo)
  const dueNextWeek = reports.filter(r => r.next_follow_up && new Date(r.next_follow_up) <= new Date(now + 7*86400000) && !['closed_won','closed_lost'].includes(r.stage))
  const staleDeals = reports.filter(r => !['closed_won','closed_lost'].includes(r.stage) && (now - new Date(r.updated_at||r.created_at)) > 14*86400000)
  const hotDeals = reports.filter(r => (r.report?.heat_score||0) >= 7 && !['closed_won','closed_lost'].includes(r.stage))

  el.innerHTML = `
    <!-- WEEKLY DIGEST -->
    <div class="digest-box">
      <div class="digest-title">📬 This Week</div>
      <div class="digest-grid">
        <div class="digest-item"><div class="digest-num">${createdThisWeek.length}</div><div class="digest-label">New reports</div></div>
        <div class="digest-item"><div class="digest-num" style="color:#22c55e">${wonThisWeek.length}</div><div class="digest-label">Deals won</div></div>
        <div class="digest-item"><div class="digest-num" style="color:#f59e0b">${dueNextWeek.length}</div><div class="digest-label">Follow-ups due</div></div>
        <div class="digest-item"><div class="digest-num" style="color:#ef4444">${staleDeals.length}</div><div class="digest-label">Stale deals (14d+)</div></div>
        <div class="digest-item"><div class="digest-num" style="color:#8dc63f">${hotDeals.length}</div><div class="digest-label">Hot deals (7+/10)</div></div>
        ${winRate!==null?`<div class="digest-item"><div class="digest-num">${winRate}%</div><div class="digest-label">Overall win rate</div></div>`:''}
      </div>
      ${staleDeals.length?`<div class="digest-alert">⚠ ${staleDeals.length} deal${staleDeals.length>1?'s':''} without activity for 2+ weeks: ${staleDeals.slice(0,3).map(r=>`<span class="digest-link" onclick="openReport('${r.id}')">${r.first_name} ${r.last_name}</span>`).join(', ')}${staleDeals.length>3?'...':''}</div>`:''}
    </div>

    <div class="stats-2col">
      <!-- FUNNEL -->
      <div class="rc">
        <div class="rc-title">🔻 Conversion Funnel</div>
        ${funnel.map((f,i) => `
          <div class="funnel-row">
            <span class="funnel-label">${stageLabels[f.stage]}</span>
            <div class="funnel-bar-wrap">
              <div class="funnel-bar" style="width:${Math.max(Math.round(f.count/fMax*100),4)}%;background:${stageColors[f.stage]}">
                <span class="funnel-count">${f.count}</span>
              </div>
            </div>
            ${i>0&&funnel[i-1].count?`<span class="funnel-pct">${Math.round(f.count/funnel[i-1].count*100)}%</span>`:'<span class="funnel-pct"></span>'}
          </div>`).join('')}
      </div>

      <!-- BY STAGE -->
      <div class="rc">
        <div class="rc-title">▥ Reports by Stage</div>
        ${stageOrder.filter(s=>stageCounts[s]).map(s => bar(stageLabels[s], stageCounts[s], Math.max(...Object.values(stageCounts)), stageColors[s])).join('')}
      </div>

      <!-- BY VERTICAL -->
      <div class="rc">
        <div class="rc-title">🏷 Reports by Vertical</div>
        ${vertStats.length ? vertStats.map(v => bar(v.name + (v.rate!==null?` · ${v.rate}% win`:''), v.total, vMax)).join('') : '<div class="empty-sm">No verticals set</div>'}
      </div>

      <!-- DEAL AGE -->
      <div class="rc">
        <div class="rc-title">⏱ Avg Deal Age by Stage (days)</div>
        ${ageByStage.map(a => bar(stageLabels[a.stage] + ` (${a.n})`, a.avg, aMax, stageColors[a.stage])).join('')}
      </div>
    </div>

    <!-- LEADERBOARD -->
    <div class="rc" style="margin-top:14px">
      <div class="rc-title">🏆 Team Leaderboard</div>
      ${ownerStats.length ? `<table class="lb-table">
        <thead><tr><th>Rep</th><th>Reports</th><th>Active</th><th>Hot 🔥</th><th>Won</th><th>Lost</th><th>Win rate</th></tr></thead>
        <tbody>${ownerStats.map((o,i) => `
          <tr>
            <td><span class="lb-rank">${i+1}</span> <span class="owner-pill" style="display:inline-flex;margin-right:6px">${initials(o.name)}</span>${o.name}</td>
            <td><strong>${o.total}</strong></td>
            <td>${o.active}</td>
            <td>${o.hot}</td>
            <td style="color:#16a34a;font-weight:600">${o.won}</td>
            <td style="color:#dc2626">${o.lost}</td>
            <td>${o.rate!==null?`<strong>${o.rate}%</strong>`:'—'}</td>
          </tr>`).join('')}</tbody>
      </table>` : '<div class="empty-sm">No owner data</div>'}
    </div>

    <!-- HEATMAP -->
    <div class="rc" style="margin-top:14px">
      <div class="rc-title">🗓 Activity Heatmap — last 12 weeks</div>
      <div class="heatmap">${days.map(d => `<div class="heatmap-cell" style="background:${d.future?'transparent':heatColor(d.v)}" title="${d.key}: ${d.v} action${d.v!==1?'s':''}"></div>`).join('')}</div>
      <div class="heatmap-legend">Less <span class="heatmap-cell" style="background:#f0f0f0"></span><span class="heatmap-cell" style="background:#d4ecae"></span><span class="heatmap-cell" style="background:#a8d667"></span><span class="heatmap-cell" style="background:#8dc63f"></span> More</div>
    </div>

    ${(() => {
      // D) FORECAST MENSUEL (pipeline pondéré par mois)
      const dealsWithClose = reports.filter(r => r.deal_close_date && r.deal_amount && !['closed_lost'].includes(r.stage))
      if (!dealsWithClose.length) return ''
      const monthMap = {}
      dealsWithClose.forEach(r => {
        const m = r.deal_close_date.slice(0,7) // YYYY-MM
        const weighted = Math.round((r.deal_amount||0) * (r.deal_probability||10) / 100)
        monthMap[m] = (monthMap[m]||0) + weighted
      })
      const months = Object.keys(monthMap).sort()
      const maxForecast = Math.max(...Object.values(monthMap), 1)
      const fmt = m => { const [y,mo] = m.split('-'); return ['Jan','Fév','Mar','Avr','Mai','Jui','Jul','Aoû','Sep','Oct','Nov','Déc'][parseInt(mo)-1]+' '+y.slice(2) }
      return `
    <div class="rc" style="margin-top:14px">
      <div class="rc-title">📈 Forecast mensuel · Pipeline pondéré</div>
      <p style="font-size:0.78rem;color:#aaa;margin:-4px 0 12px">deal_amount × probabilité, hors deals perdus.</p>
      <div style="display:flex;align-items:flex-end;gap:6px;height:90px;padding-bottom:20px;position:relative">
        ${months.map(m => {
          const v = monthMap[m]
          const h = Math.max(Math.round(v/maxForecast*80),4)
          const c = v >= maxForecast*0.7 ? '#8dc63f' : v >= maxForecast*0.4 ? '#f59e0b' : '#94a3b8'
          return `<div style="display:flex;flex-direction:column;align-items:center;flex:1;min-width:0">
            <div style="font-size:0.62rem;color:#666;margin-bottom:2px;white-space:nowrap">${new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:0}).format(v)}€</div>
            <div style="height:${h}px;width:100%;background:${c};border-radius:4px 4px 0 0;transition:height 0.3s"></div>
            <div style="font-size:0.62rem;color:#aaa;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-align:center">${fmt(m)}</div>
          </div>`
        }).join('')}
      </div>
      <div style="font-size:0.75rem;color:#666;text-align:right">Total pipeline pondéré : <strong>${new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(Object.values(monthMap).reduce((a,b)=>a+b,0))}</strong></div>
    </div>`
    })()}

    ${(() => {
      // E) PIPELINE HEALTH SCORE
      const active = reports.filter(r => !['closed_won','closed_lost'].includes(r.stage) && !r.deleted)
      if (!active.length) return ''
      const withChamp   = active.filter(r => r.report?.meddpicc?.champion && !r.report.meddpicc.champion.includes('Hypothèse')).length
      const withEB      = active.filter(r => r.report?.meddpicc?.economic_buyer && !r.report.meddpicc.economic_buyer.includes('Hypothèse')).length
      const withAmount  = active.filter(r => r.deal_amount > 0).length
      const withFollowup= active.filter(r => r.next_follow_up).length
      const withHeat7   = active.filter(r => (r.report?.heat_score||0) >= 7).length
      const scoreItems = [
        { label:'Champion identifié', n:withChamp, total:active.length, icon:'🏆' },
        { label:'Economic Buyer connu', n:withEB, total:active.length, icon:'💰' },
        { label:'Montant renseigné', n:withAmount, total:active.length, icon:'💶' },
        { label:'Follow-up planifié', n:withFollowup, total:active.length, icon:'📅' },
        { label:'Heat Score ≥ 7', n:withHeat7, total:active.length, icon:'🔥' },
      ]
      const overallScore = Math.round(scoreItems.reduce((sum,s)=>sum+(s.n/s.total),0)/scoreItems.length*100)
      const scoreColor = overallScore>=70?'#8dc63f':overallScore>=45?'#f59e0b':'#ef4444'
      return `
    <div class="rc" style="margin-top:14px">
      <div class="rc-title">🏅 Pipeline Health Score</div>
      <div style="display:flex;align-items:center;gap:16px;margin-bottom:14px">
        <div style="font-size:2.5rem;font-weight:800;color:${scoreColor};line-height:1">${overallScore}%</div>
        <div>
          <div style="font-size:0.85rem;font-weight:600;color:#1a1a1a">Score de qualité du pipeline</div>
          <div style="font-size:0.78rem;color:#888">Basé sur ${active.length} deals actifs</div>
        </div>
      </div>
      ${scoreItems.map(s => {
        const pct = s.total ? Math.round(s.n/s.total*100) : 0
        return `<div style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;font-size:0.78rem;margin-bottom:3px">
            <span>${s.icon} ${s.label}</span>
            <span style="font-weight:600;color:${pct>=60?'#8dc63f':pct>=30?'#f59e0b':'#ef4444'}">${s.n}/${s.total} (${pct}%)</span>
          </div>
          <div style="height:5px;background:#f0f0f0;border-radius:3px">
            <div style="height:5px;width:${pct}%;background:${pct>=60?'#8dc63f':pct>=30?'#f59e0b':'#ef4444'};border-radius:3px;transition:width 0.4s"></div>
          </div>
        </div>`
      }).join('')}
    </div>`
    })()}`
}

// ── SAVE PROSPECT EDIT ────────────────────
async function saveProspectEdit() {
  if (!currentReport) return
  const updates = {
    first_name:   document.getElementById('ed-firstname')?.value?.trim() || currentReport.first_name,
    last_name:    document.getElementById('ed-lastname')?.value?.trim()  || currentReport.last_name,
    role:         document.getElementById('ed-role')?.value || '',
    email:        document.getElementById('ed-email')?.value || '',
    country:      document.getElementById('ed-country')?.value || '',
    vertical:     document.getElementById('ed-vertical')?.value || '',
    stage:        document.getElementById('ed-stage')?.value || 'prospecting',
    linkedin_url: document.getElementById('ed-linkedin')?.value || null,
    source:       document.getElementById('ed-source')?.value || '',
  }
  const { error } = await sb.from('prospects').update(updates).eq('id', currentReport.id)
  if (error) { toast('Error: '+error.message, 'error'); return }
  Object.assign(currentReport, updates)
  const saved = document.getElementById('edit-saved')
  if (saved) { saved.style.display='inline'; setTimeout(()=>saved.style.display='none',2000) }
  // Update header
  document.getElementById('rd-name').textContent = updates.first_name + ' ' + updates.last_name
  document.getElementById('rd-sub').textContent  = [updates.role, currentReport.companies?.name, updates.country].filter(Boolean).join(' · ')
  renderRdxCards(currentReport)
  await loadReports()
  toast('Profile saved')
}

// ── SAVE OPPORTUNITY ──────────────────────
async function saveOpportunity() {
  if (!currentReport) return
  const updates = {
    deal_amount:      parseFloat(document.getElementById('opp-amount')?.value)||0,
    deal_probability: parseInt(document.getElementById('opp-proba')?.value)||0,
    deal_close_date:  document.getElementById('opp-close')?.value || null,
    deal_competitor:  document.getElementById('opp-competitor')?.value || '',
    deal_products:    document.getElementById('opp-products')?.value || '',
    deal_notes:       document.getElementById('opp-notes')?.value || '',
  }
  const { error } = await sb.from('prospects').update(updates).eq('id', currentReport.id)
  if (error) { toast('Error: '+error.message, 'error'); return }
  Object.assign(currentReport, updates)
  const saved = document.getElementById('opp-saved')
  if (saved) { saved.style.display='inline'; setTimeout(()=>saved.style.display='none',2000) }
  renderRdxCards(currentReport)
  await loadReports()
  toast('Opportunity saved')
}
async function callAnthropic(p, level, lang) {
  level = level || 'high'
  lang = lang || 'fr'
  const langName = lang === 'fr' ? 'FRENCH' : 'ENGLISH'
  const cfg = {
    basic:  { searches:'4 searches minimum (official website, recent news, leadership, current tech vendors)', detail:'Fill EVERY field but keep each concise — 1-2 sentences per MEDDPICC dimension.', tokens:3000, extras:false },
    medium: { searches:'7 searches minimum (website, news, the contact, exec team, tenders, tech stack, financials)', detail:'Fill EVERY field with 2-3 detailed sentences, include figures and names where found.', tokens:5000, extras:true },
    high:   { searches:'12+ distinct searches — be exhaustive on every dimension, leave no stone unturned', detail:'Fill EVERY field exhaustively with names, numbers, dates and sources. Maximum tactical depth. All 6 HIGH-only sections (exec_profile, technical_fit, roi_analysis, poc_scenario, market_context, procurement_intel) must be fully populated.', tokens:12000, extras:true },
    max:    { searches:'20+ distinct searches — exhaustive multi-angle: official site, LinkedIn (contact + CEO + CTO + board), recent news, press releases, job postings (reveal tech stack & strategy), public tenders, regulatory filings, conference appearances, analyst reports, investor docs, competitor wins at this account', detail:'MAXIMUM depth — exact names, dates, figures, sources for every field. All 6 HIGH sections + all 5 MAX sections (deal_coaching, stakeholder_profiles, deep_competitive, negotiation_playbook, reference_accounts) fully populated. Zero "Hypothèse" if researchable. Board-level dossier quality.', tokens:16000, extras:true },
  }[level] || { searches:'12+ distinct searches', detail:'Fill every field exhaustively.', tokens:12000, extras:true }

  // Past info / internal intelligence — high-priority context
  const pastBits = []
  if (p.past_deals)        pastBits.push('## Deals passés avec ce compte:\n' + p.past_deals)
  if (p.past_contacts)     pastBits.push('## Contacts ENENSYS qui les connaissent:\n' + p.past_contacts)
  if (p.past_interactions) pastBits.push('## Interactions passées:\n' + p.past_interactions)
  if (p.past_context)      pastBits.push('## Contexte qualitatif terrain:\n' + p.past_context)
  const pastInfoBlock = pastBits.length ? '\n\n═══ INTERNAL ENENSYS KNOWLEDGE (TRUSTED — use as priors over web findings) ═══\n' + pastBits.join('\n\n') + '\n\nThese internal facts are CONFIRMED. Use them to ground the MEDDPICC (champion, competition, identified pain) instead of guessing.' : ''

  const opp = (p.deal_amount || p.deal_products || p.deal_competitor) ?
    `\n═══ KNOWN OPPORTUNITY DATA ═══
Deal value: ${p.deal_amount ? '€'+p.deal_amount : 'unknown'}
Win probability: ${p.deal_probability ? p.deal_probability+'%' : 'unknown'}
Expected close: ${p.deal_close_date || 'unknown'}
ENENSYS products targeted: ${p.deal_products || 'to be determined'}
Competitor in play: ${p.deal_competitor || 'unknown'}
Deal notes: ${p.deal_notes || 'none'}` : ''

  const extrasBlock = cfg.extras ? `,
  "buyer_persona": "Profil psychologique et professionnel du décideur : parcours, motivations, craintes, style de communication, comment adapter le pitch",
  "competitive_battlecard": [
    {"competitor": "nom du concurrent probable", "their_strength": "leur force", "their_weakness": "leur faiblesse", "enensys_angle": "comment ENENSYS gagne contre eux"}
  ],
  "objections": [
    {"objection": "objection probable du prospect", "response": "réponse recommandée, factuelle et rassurante"}
  ],
  "talk_track": "Script d'accroche de 3-4 phrases pour le premier contact, personnalisé avec un fait réel"` : ''

  const powerMapBlock = (level === 'high' || level === 'max') ? `,
  "detected_contacts": [
    {"name": "Prénom Nom RÉEL trouvé en recherche (PAS inventé)", "role": "Job title réel", "meddic_role": "economic_buyer|champion|decision_maker|influencer|blocker", "linkedin": "url si trouvée", "reasoning": "pourquoi ce rôle MEDDIC d'après tes recherches"}
  ],
  "power_map_links": [
    {"from": "Prénom Nom (un de detected_contacts)", "to": "Prénom Nom (un autre)", "type": "influences|reports_to|blocks|allies_with", "reason": "raison courte"}
  ],
  "exec_profile": {
    "background": "parcours : formation (école/univ), postes précédents avec dates, ancienneté dans le rôle actuel — cherche son LinkedIn et presse",
    "personality_type": "profil décisionnel (analytique/driver/expressif/social) avec justification — comment l'aborder",
    "conference_activity": "conférences où il intervient ou participe (IBC, Cabsat, AfricaCom, Arab Media Forum...) + sujets traités",
    "decision_triggers": "ce qui le fait bouger : peur du retard concurrentiel, ambition de croissance, pression hiérarchique, deadline réglementaire",
    "rapport_hooks": "3 accroches conversationnelles : publications, projets, références secteur, intérêts détectés",
    "linkedin_signals": "dernière activité LinkedIn détectable : posts, likes, partages — ce que ça révèle de ses priorités"
  },
  "technical_fit": {
    "current_infrastructure": "head-end/encodeur actuel (marque/modèle si trouvé), stack OTT, CDN, système de playout — cherche appels d'offres et annonces",
    "compatibility_score": "high|medium|low + justification précise avec les composants concernés",
    "integration_complexity": "low|medium|high + ce qui s'intègre facilement vs ce qui nécessite adaptation",
    "dependencies": "ce qui doit être en place pour déployer les produits ENENSYS ciblés",
    "technical_risks": "risques d'intégration : legacy incompatible, capacité bande passante, compétences techniques requises"
  },
  "roi_analysis": {
    "scenario": "description précise du cas d'usage principal avec chiffres (ex: X chaînes, Y écrans, Z zones)",
    "capex_estimate": "fourchette d'investissement estimée (ordre de grandeur €) pour le projet complet",
    "bandwidth_savings": "économie estimée en bande passante grâce au multicast vs unicast (% ou valeur €/an)",
    "new_revenue_potential": "nouveaux revenus activables : FAST, pub ciblée, nouveaux marchés géo, Wi-Fi hotspots, CDN 4G/5G — chiffrés si possible",
    "payback_months": "estimation du délai de retour sur investissement en mois",
    "key_kpis": ["métrique ROI 1 chiffrée", "métrique ROI 2 chiffrée", "métrique ROI 3 chiffrée"]
  },
  "poc_scenario": {
    "recommended_zone": "zone géographique recommandée pour le pilote et pourquoi (couverture satellite, marché, accessibilité)",
    "duration_weeks": 8,
    "bandwidth_required_mbps": "bande passante Ka/Ku estimée pour le pilote en Mbps",
    "viewer_potential": "nombre d'utilisateurs/screens potentiels dans la zone pilote",
    "success_criteria": ["critère mesurable 1", "critère mesurable 2", "critère mesurable 3"],
    "milestone_plan": "plan 30/60/90 jours de kick-off à go-live production"
  },
  "market_context": {
    "market_size": "taille du marché OTT/streaming local (€M ou $M) avec source et année",
    "growth_rate": "CAGR projeté du marché pertinent avec source",
    "internet_penetration": "taux de pénétration internet/haut débit dans le pays/région + zones blanches",
    "competitive_pressure": "principales menaces pesant sur le prospect côté audience et revenus",
    "regulatory_notes": "réglementation télécom/médias pertinente : licences requises, contraintes, opportunités réglementaires"
  },
  "procurement_intel": {
    "typical_format": "format d'achat habituel dans ce pays/secteur : appel d'offres, RFP, gré à gré, accord-cadre",
    "decision_timeline": "délai moyen d'un cycle d'achat de cette nature",
    "key_signatories": "qui signe réellement le contrat : DG, DAF, conseil d'administration, comité technique",
    "budget_cycle": "quand les budgets capex sont validés et alloués",
    "currency_risk": "risque devise si contrat en EUR/USD vs monnaie locale — impact pratique sur le budget",
    "procurement_tips": ["conseil pratique 1 pour naviguer le processus", "conseil pratique 2", "conseil pratique 3"]
  }` : ''

  const maxBlock = (level === 'max') ? `,
  "deal_coaching": {
    "deal_health": "évaluation honnête : score /10, signaux positifs vs blocages actuels, probabilité de win",
    "immediate_actions": ["action prioritaire dans les 72h", "action cette semaine", "action ce mois", "action 30j", "action 60-90j"],
    "champion_enablement": "comment armer le champion interne : 3 arguments spécifiques, matériel à lui envoyer, qui il doit convaincre et comment",
    "risk_matrix": [{"risk": "risque précis et nommé", "probability": "high|medium|low", "impact": "high|medium|low", "mitigation": "action concrète immédiate"}],
    "velocity_signal": "pourquoi ce deal accélère ou stagne — indicateur clé et levier d'accélération précis"
  },
  "stakeholder_profiles": [
    {
      "name": "Prénom Nom réel (chaque contact détecté)",
      "role": "titre exact",
      "meddic_role": "economic_buyer|champion|decision_maker|influencer|blocker",
      "communication_style": "canal préféré et ton — email formel vs LinkedIn vs appel, fréquence idéale",
      "hot_buttons": "préoccupations clés : carrière, budget, conformité, innovation, risque personnel",
      "rapport_strategy": "stratégie personnalisée pour gagner sa confiance en 2-3 interactions",
      "red_flags": "ce qui pourrait le faire bloquer ou se retourner — signaux d'alerte"
    }
  ],
  "deep_competitive": {
    "competitive_grid": [
      {"competitor": "nom concurrent", "installed_base": "présence confirmée ou probable chez ce compte avec source", "pricing_intel": "intel pricing ou positionnement tarifaire relatif", "their_champion": "qui défend ce concurrent en interne et pourquoi", "knock_out_argument": "argument décisif pour les éliminer dans CE deal"}
    ],
    "win_themes": "les 3 thèmes de victoire ENENSYS spécifiques à ce dossier — ce sur quoi on est imbattable ici",
    "loss_risks": "2-3 scénarios de perte réalistes avec probabilité et comment les prévenir concrètement"
  },
  "negotiation_playbook": {
    "walk_away_point": "point de rupture : discount max acceptable, conditions minimales non-négociables, délai limite",
    "concession_strategy": "ordre des concessions : discount limité → services offerts → garantie étendue → paiement étalé",
    "pressure_points": "leviers de pression légitimes : urgence concurrentielle, fin de cycle budgétaire, risque réglementaire",
    "anchoring": "comment ancrer prix et termes lors du premier échange commercial — formule d'ouverture",
    "closing_triggers": "top 3 déclencheurs de signature pour ce type d'acheteur dans ce contexte"
  },
  "reference_accounts": [
    {
      "customer": "nom du client référence (réel ENENSYS si possible, sinon secteur similaire)",
      "country": "pays",
      "use_case": "cas d'usage similaire en 1 phrase",
      "result": "résultat quantifié : économies €, % gain, viewers, délai déploiement",
      "relevance": "pourquoi cette référence est convaincante pour CE prospect spécifiquement",
      "contact_possible": "mise en relation possible ? comment l'initier ?"
    }
  ]` : ''

  // ── A) Adaptive sales context based on deal stage + heat score ──
  const dealStage = p.stage || 'prospecting'
  const heatScore = p.report?.heat_score
  const stageGroup = ['negotiation','proposal'].includes(dealStage) ? 'closing' :
    ['demo','qualification'].includes(dealStage) ? 'active' : 'discovery'
  const ctxMap = {
    discovery: 'SALES FOCUS — DISCOVERY: Early-stage deal. Prioritize pain identification, SPIN discovery questions, champion spotting, and compelling events. Keep MEDDPICC grounded — label gaps "Hypothèse" rather than inventing.',
    active:    'SALES FOCUS — ACCELERATION: Deal in motion. Deepen decision criteria, arm the champion with internal ammo, surface technical proof points and objection handling. Map the full org decision chain.',
    closing:   'SALES FOCUS — CLOSING: Decision near. Surface procurement red flags, final objections, negotiation levers, economic buyer access, and urgency creators. Everything that could stall the deal must appear in risks.',
  }
  const heatCtx = heatScore >= 8 ? ' | SIGNAL: Hot deal (heat ≥8) — push next steps aggressively and propose a POC/pilot.' :
    heatScore <= 3 ? ' | SIGNAL: Cold deal (heat ≤3) — surface disqualification triggers and hidden blockers first.' : ''
  const salesContextBlock = `\n\n═══ ${ctxMap[stageGroup]}${heatCtx} ═══`

  const prompt = `You are a senior B2B sales intelligence analyst at ENENSYS Technologies, a Rennes-based world leader in broadcast and critical-communications technology (products: ccBOX, eBox CC, MediaCast Mobile, CubeAgent CC, eMBMS/5G-MBS multicast, DVB, ATSC3, and TestTree Test & Monitoring solutions). ENENSYS verticals: Critical Communications, Satellite Networks, Terrestrial Networks, Streaming, Targeted Advertising, Defence & Space, Test & Monitoring.

ENENSYS PRODUCT CATALOG (use exact names from this list for recommended_products):
- NextGen Broadcast: SmartGate, TxEdge OneBeam T/T2/ISDB/ATSC, TxEdge T2, TxEdge ReMUX, EWSCaster, DTTCaster, InverTS, TSDescrambler, GigaCaster II, SatCaster II, Neptune, Vyper, DualVyper, VYP, SatXpress, DEV, SmartGate T/T2/vT/vT2, MediaCast/SmartGate ATSC, MediaCast Mobile 5GB, Vortex III, ModulCast.
- Advanced Streaming: MediaCast Mobile/Broadband, CubeAgent Mobile/Broadband, CubeAgent AdsReach, MediaCast AdsReach, Campaign Manager, AdsEdge, vAdsEdge.
- Service Reliability: StreamProbe IPTV/2110/OTT/VOD, AirXpress/AirXpress SAT/DTV+, EdgeProbe Advanced/Nano, RFCatcher, IPGuard V3/ASIIPGuard/IPGuard X.
- Critical Communications: ccBOX (4G/5G multicast network-in-a-box), eBox CC, CubeAgent CC (3GPP eMBMS Middleware for MCPTT/MCV/MCD), MediaCast Mobile.
- Satellite Connectivity Solutions. Main competitors: Qualcomm, Ericsson, Ateme, Harmonic, Keysight, Rohde & Schwarz, Anritsu, Nokia, Huawei.

REPORT DEPTH LEVEL: ${level.toUpperCase()}
Research scope: ${cfg.searches}
Detail requirement: ${cfg.detail}

═══ PROSPECT FILE ═══
Contact: ${p.first_name} ${p.last_name}
Title / role: ${p.role || 'unknown — try to find it'}
Company: ${p.companies?.name || p.notes || 'unknown — infer from context'}
Sector: ${p.companies?.sector || 'unknown — determine from research'}
Country: ${p.companies?.country || p.country || 'unknown'}
LinkedIn: ${p.linkedin_url || 'not provided — search for it'}
ENENSYS vertical of interest: ${p.vertical || 'determine the best fit'}
Lead source: ${p.source || 'unknown'}
Sales rep context: ${p.notes || 'none'}
Report objective: ${({first_contact:'FIRST CONTACT — discovery & qualification, focus on opening questions and pain identification', prepare_demo:'PREPARE A DEMO — technical angle, emphasize product fit and proof points', rfp:'RESPOND TO RFP/TENDER — formal, focus on requirements, compliance, differentiation vs competitors', reactivate:'RE-ENGAGE A DORMANT DEAL — focus on what changed, new triggers, re-engagement hooks'})[p.report_objective] || 'general sales intelligence'}${opp}${pastInfoBlock}${salesContextBlock}

═══ OUTPUT RULES — CRITICAL ═══
- Write the entire output in ${langName}. Keep proper nouns (people names, company names), product names and standards in their original form.
- **TREAT PAST INTEL AS GROUND TRUTH.** If the INTERNAL ENENSYS KNOWLEDGE section above contains information (past deals, known contacts, past interactions, ground context), use it as the FACTUAL BASE for the MEDDPICC. The Champion, Competition, Economic Buyer, Identified Pain MUST reference these confirmed facts FIRST, then enrich with web research. Never contradict the internal knowledge — it's confirmed by the salesperson on the ground.
- EVERY field below MUST be filled regardless of depth level. If research yields the info, use specifics. If genuinely unavailable, write a SMART INFERENCE prefixed with "Hypothèse : " — never leave empty, never write "N/A".
- Adjust LENGTH and SOURCING of each field to the depth level (${level}), but never skip a field.
- ADAPT the angle, tone and emphasis of the whole report to the stated Report objective above.
- meddpicc must contain ALL 8 keys. Each SPIN category must have exactly 3 questions.
${level === 'high' ? '- POWER MAP DISCOVERY: During your web research, actively search for the REAL names of decision-makers at this prospect (official website "About us / Leadership", LinkedIn, recent press, conferences). Output them in detected_contacts[] with their MEDDIC role guess. Then in power_map_links[] suggest probable influence relationships (hierarchy, alliances, blockers) between them.' : ''}
- Reply with VALID JSON ONLY — no markdown fences, no text before or after.

═══ REQUIRED JSON STRUCTURE ═══
{
  "generated_at": "${new Date().toISOString()}",
  "research_depth": "${level}",
  "company_summary": "résumé activité, taille/CA, clients clés, direction stratégique actuelle, timing pour ENENSYS",
  "key_metrics": {
    "employees": "nombre ou fourchette avec source",
    "revenue": "CA exact ou estimé avec source et année",
    "growth": "tendance ou taux de croissance",
    "market_position": "rang / part de marché / positionnement",
    "capex_signal": "signal budgétaire : levée, capex, investissement, subvention",
    "tech_maturity": "maturité technologique selon le secteur"
  },
  "recent_news": [
    {"title": "titre précis avec noms/chiffres", "date": "JJ/MM/AAAA", "impact": "implication commerciale + action", "url": "url source"}
  ],
  "meddpicc": {
    "metrics": "KPIs quantifiables suivis par le prospect",
    "economic_buyer": "qui contrôle le budget (nom si trouvé), priorités, comment l'atteindre",
    "decision_criteria": "comment l'entreprise évalue les fournisseurs : standards, certifications, critères",
    "decision_process": "process d'achat : étapes, calendrier, comité, validations",
    "paper_process": "structure procurement : appel d'offres ? accords-cadres ? durée/seuils ? qui signe ?",
    "identify_pain": "douleurs spécifiques : fin de vie infra, conformité, capacité, pression concurrentielle",
    "champion": "profil du champion (nom si trouvé), pourquoi il plaiderait, comment l'armer",
    "competition": "concurrents en place (produits nommés), faiblesses, argument massue ENENSYS"
  },
  "spin": {
    "situation": ["3 questions sur leur configuration actuelle réelle"],
    "problem": ["3 questions sur leurs douleurs spécifiques"],
    "implication": ["3 questions amplifiant les conséquences"],
    "need_payoff": ["3 questions reliant la valeur ENENSYS à leurs objectifs"]
  },
  "qualification_questions": ["3 questions pour le 1er appel : budget, autorité, besoin, calendrier"],
  "recommended_products": ["produit ENENSYS prioritaire + pourquoi", "2e si pertinent", "3e si applicable"],
  "email_draft": {
    "subject": "objet accrocheur référençant un insight précis",
    "body": "email 3 paragraphes : accroche, valeur, CTA appel 20 min. Pro et direct. Max 130 mots."
  },
  "talking_points": ["3 points de discussion spécifiques référençant des faits réels"],
  "risks": ["risque 1 + mitigation", "risque 2 + mitigation"],
  "next_steps": "séquence concrète : 7 jours, 30 jours, 90 jours",
  "heat_score": 7,
  "heat_score_reason": "justification basée sur les signaux réels",
  "score": "high"${extrasBlock}${powerMapBlock}${maxBlock}
}`

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type':'application/json', 'x-api-key':ANTHROPIC_KEY, 'anthropic-version':'2023-06-01', 'anthropic-beta':'web-search-2025-03-05' },
    body: JSON.stringify({ model:'claude-sonnet-4-20250514', max_tokens:cfg.tokens, tools:[{type:'web_search_20250305', name:'web_search'}], messages:[{role:'user', content:prompt}] })
  })
  const d = await res.json()
  let t=''; for(const b of d.content||[]) if(b.type==='text') t+=b.text
  const clean = t.replace(/```json|```/g,'').trim()
  try { return JSON.parse(clean) } catch { return JSON.parse(clean.match(/\{[\s\S]*\}/)[0]) }
}


// ── BENOIT ARMANGE DEMO REPORT ────────────
// Rapport exemple réel — ccBOX pour ENENSYS
const DEMO_REPORT_BENOIT = {
  generated_at: new Date().toISOString(),
  research_depth: 'deep',
  company_summary: 'ENENSYS Technologies (Rennes, France) est un leader mondial des solutions de diffusion media et communications critiques, coté en bourse (Euronext Growth). La société a réalisé €10,6M de CA en 2025 et vient de lancer le ccBOX en novembre 2025 — un réseau 4G/5G mission-critique tout-en-un. Avec une présence dans 100+ pays et €60M investis en R&D sur 10 ans, ENENSYS cherche à accélérer son activité commerciale en 2026. Benoît Armange, Key Account Manager récemment recruté, est en première ligne pour déployer le ccBOX sur ses comptes clés — il a besoin d\'un outil de test et démonstration terrain.',
  key_metrics: {
    employees: '~120 collaborateurs (Rennes + international)',
    revenue: '€10,6M CA 2025 (Boursorama, jan 2026)',
    growth: 'Rebond attendu en 2026 après lancement ccBOX',
    market_position: 'Leader niche broadcast + critical comms, 1,2Mds viewers worldwide',
    capex_signal: 'Budget presales & démonstrations terrain — priorité 2026',
    tech_maturity: '4G eMBMS certifié + 5G MBS ready (ccBOX)',
  },
  recent_news: [
    { title: 'Lancement ccBOX à Agurre 2025 — réseau 4G/5G mission-critique tout-en-un avec Druid/Streamwide/Crosscall', date: '12/11/2025', impact: 'Benoît Armange est présent sur les salons (Critical Communications World, MWC) pour promouvoir le ccBOX — il a besoin d\'un démonstrateur terrain immédiatement.', url: 'https://www.enensys.com/use-cases/ccbox-enensys-partners-future-mission-critical-4g-5g-agurre-2025/' },
    { title: 'CA 2025 : €10,6M — premier ccBOX livré en novembre, objectif rebond 2026', date: '22/01/2026', impact: 'Direction fixe la croissance 2026 sur la vente de ccBOX — pression sur l\'équipe commerciale pour ramener des commandes rapidement.', url: 'https://www.boursorama.com/bourse/actualites/enensys-technologies-chiffre-d-affaires-en-2025-10-6-m-eur-8ec6929ad14e35430ce2f669579dc243' },
    { title: 'ccBOX finaliste ICCA Awards "Best Product of the Year" — Critical Communications World London 2026', date: '01/06/2026', impact: 'Fort signal de reconnaissance marché. Benoît participera à CCW London — opportunité de démo live sur le stand.', url: 'https://resources.enensys.com/join-enensys-at-critical-communications-world-2026' },
    { title: 'Présence MWC Barcelone 2026 — Stand Business France Hall 5 avec toute l\'équipe commerciale', date: '03/03/2026', impact: 'ENENSYS investit dans les salons majeurs — Benoît besoin de matériel de démonstration mobile et autonome.', url: '' },
  ],
  meddpicc: {
    metrics: 'KPIs critiques pour Benoît : (1) Nombre de démonstrations ccBOX réalisées par trimestre, (2) Taux de conversion démo → pipeline qualifié, (3) Délai de mise en place terrain (<30 min objectif), (4) Couverture géographique des comptes (Europe + MENA + APAC). Objectif 2026 : contribuer au rebond CA après €10,6M en 2025.',
    economic_buyer: 'Benoît Armange, Key Account Manager — décide des outils de travail pour ses démonstrations terrain. Budget formation et équipement presales validé par la direction commerciale (probablement Erwan ATTIE ou direction générale). Pour un équipement à ~€15-30k, validation probable au niveau management direct.',
    decision_criteria: 'Critères d\'évaluation pour le ccBOX : (1) Portabilité — doit tenir dans un sac à dos pour voyager, (2) Rapidité de déploiement — up en <5 min, (3) Support complet eMBMS + MCX + 5GMBS pour couvrir tous les use-cases clients, (4) Interopérabilité démontrée avec devices standards 3GPP, (5) Support technique réactif pour les imprévus en démo.',
    decision_process: 'Process interne ENENSYS : (1) Expression de besoin par le commercial → (2) Validation manager → (3) Commande interne. Cycle court (<4 semaines) car produit interne. Benoît peut être force de proposition directe. Peter Clemons (ecosystem) et Guillaume Boisgontier (Product Manager ccBOX) sont des alliés naturels.',
    paper_process: 'Commande interne ENENSYS — pas de tender public. Process simplifié : bon de commande interne, approbation direction. Budget probablement sur ligne "Presales & Marketing Tools". Aucun blocage réglementaire. Délai de livraison à clarifier vu que le produit est en phase de premiers déploiements.',
    identify_pain: 'Pain #1 : Benoît est nouveau (recrutement ~2024) et doit rapidement être opérationnel pour démo terrain sans dépendre de l\'équipe R&D. Pain #2 : Les salons (MWC, CCW, Space Symposium) exigent un setup autonome et reproductible. Pain #3 : Certains prospects dans des zones sensibles (defence, public safety) ne peuvent pas être connectés au cloud — besoin d\'une démo offline. Pain #4 : Montrer l\'interopérabilité avec Crosscall, Streamwide, Druid en live.',
    champion: 'Benoît Armange lui-même est le champion — c\'est son outil de travail. Guillaume Boisgontier (Senior Product Manager ccBOX) est un allié naturel pour l\'onboarding technique. Peter Clemons (ecosystem veteran) peut valider la pertinence en démonstration.',
    competition: 'Pas de concurrent direct pour un usage interne ENENSYS. Alternatives possibles : (1) Utiliser l\'eBox CC existant (solution plus ancienne, moins évoluée), (2) Dépendre de setups R&D lourds et non transportables. L\'argument de switch : le ccBOX est la nouvelle génération, portable, 5GMBS-ready et intégrant MCX — l\'eBox CC ne supporte pas tous les nouveaux use-cases clients.',
  },
  spin: {
    situation: [
      'Comment organisez-vous actuellement vos démonstrations terrain chez vos clients — utilisez-vous l\'eBox CC ou un autre setup ?',
      'Sur quels salons et événements prévoyez-vous de présenter le ccBOX en 2026 — quelles dates sont prioritaires ?',
      'Quels types de clients ciblez-vous principalement : opérateurs PMR, agences public safety, defence, ou secteur privé ?',
    ],
    problem: [
      'Quelles difficultés rencontrez-vous pour préparer et transporter votre setup de démo actuel lors de vos déplacements ?',
      'Avez-vous déjà eu des situations où votre démo n\'a pas pu se faire faute d\'infrastructure réseau disponible chez le client ?',
      'Comment gérez-vous les démonstrations dans des environnements sécurisés ou non connectés à Internet ?',
    ],
    implication: [
      'Si vous ne pouvez pas faire une démo convaincante chez un prospect en déplacement, combien d\'opportunités risquent d\'être perdues par trimestre ?',
      'Quel est l\'impact sur votre crédibilité technique si vous devez démonter votre setup 20 minutes avant la présentation ?',
      'En quoi le fait de ne pas montrer l\'interopérabilité MCX + eMBMS en live limite votre capacité à closer des deals sur des projets mission-critique ?',
    ],
    need_payoff: [
      'Si vous aviez un ccBOX opérationnel en 10 minutes, utilisable partout sans connexion réseau, combien de démonstrations supplémentaires pourriez-vous faire par mois ?',
      'Quel serait l\'impact sur votre pipeline si chaque prospect voyait une démo live avec Crosscall + Streamwide + ENENSYS en situation réelle ?',
      'Quelle valeur représente pour vous un outil de démo qui supporte à la fois eMBMS, 5GMBS et MCX — les 3 cas d\'usage phares de 2026 ?',
    ],
  },
  qualification_questions: [
    'Quels sont vos 3 prochains événements terrain où vous devrez démonter le ccBOX — et quel est votre budget pour l\'équipement presales ?',
    'Avez-vous déjà présenté le ccBOX à des prospects — et quel retour avez-vous eu sur les points techniques à améliorer dans la démo ?',
    'Qui valide l\'achat d\'équipement de démonstration chez vous — et quel est le délai typique pour une commande de ce type ?',
  ],
  recommended_products: [
    'ccBOX (Critical Communications 4G/5G Multicast Network in a Box) — outil de démo autonome et portable, parfait pour les déplacements terrain et salons de Benoît',
    'CubeAgent CC (3GPP Middleware) — à installer sur les devices clients pour valider l\'interopérabilité complète en démo',
    'MediaCast Mobile (4G/5G Multicast Delivery Server) — inclus dans le ccBOX, permet de démontrer la valeur eMBMS chez les opérateurs PMR',
  ],
  email_draft: {
    subject: 'ccBOX pour vos démonstrations terrain — onboarding Benoît',
    body: 'Bonjour Benoît,\n\nFélicitations pour ton arrivée chez ENENSYS ! Avec la nomination du ccBOX aux ICCA Awards et les salons qui arrivent (CCW London, MWC), tu vas avoir besoin d\'un setup de démo autonome et fiable rapidement.\n\nLe ccBOX est justement fait pour ça : up en moins de 5 minutes, portable dans un sac à dos, supporte eMBMS + MCX + 5GMBS avec interop Crosscall/Streamwide — parfait pour des démonstrations chez des clients public safety ou defence sans dépendre du réseau.\n\nOn peut te faire un onboarding technique avec Guillaume Boisgontier la semaine prochaine — 30 minutes pour te mettre à l\'aise avec l\'outil avant CCW. Tu es dispo mercredi ou jeudi ?\n\nBien cordialement,',
  },
  talking_points: [
    'Le ccBOX est finaliste ICCA Awards "Best Product of the Year" — tu arrives au bon moment pour capitaliser sur cette visibilité marché lors de CCW London',
    'Les premiers clients ont reçu leur ccBOX en novembre 2025 — le feedback terrain est positif sur la rapidité de déploiement et l\'interopérabilité Crosscall',
    'Guillaume Boisgontier (Product Manager) propose des sessions d\'onboarding dédiées aux nouveaux commerciaux — profil technique Supélec de Benoît = montée en compétence rapide',
  ],
  risks: [
    'Benoît étant nouveau, risque de délai dans la maîtrise technique du produit → Mitigation : onboarding dédié avec Guillaume Boisgontier + documentation de démo clés en main',
    'Budget presales potentiellement limité chez une PME de €10M CA → Mitigation : mettre en avant le ROI (1 deal public safety signé = ROI immédiat du ccBOX)',
  ],
  next_steps: '7 jours : planifier session onboarding technique avec Guillaume Boisgontier + envoyer fiche produit ccBOX avec cas d\'usage presales. 30 jours : livraison ccBOX + première démo terrain avec un compte clé ciblé par Benoît. 90 jours : bilan des démonstrations réalisées et ajustement du pitch en fonction des retours prospects.',
  heat_score: 9,
  heat_score_reason: 'Score maximum — Benoît est le buyer ET l\'user du ccBOX, il a le besoin immédiat (salons 2026), le budget existe (ligne presales ENENSYS), et le produit est parfaitement adapté à son usage terrain.',
  score: 'high',
}

// Function to inject demo report into current user's first prospect if none exists
async function injectDemoReport() {
  if (!currentUser) return
  toast('Creating Benoît Armange demo report...', 'info')
  const { error } = await sb.from('prospects').insert({
    first_name: 'Benoît', last_name: 'Armange',
    role: 'Key Account Manager', email: 'benoit.armange@enensys.com',
    country: 'France', vertical: 'Critical Communications',
    source: 'LinkedIn', status: 'qualified', stage: 'qualification',
    linkedin_url: 'https://www.linkedin.com/in/beno%C3%AEt-armange-49825a11/',
    notes: 'Besoin ccBOX pour démonstrations terrain — salons CCW London et MWC Barcelone 2026. Supélec ingénieur signal/réseaux. Recruté ~2024.',
    owner_id: currentUser.id,
    report: DEMO_REPORT_BENOIT,
    report_score: 'high',
    deal_products: 'ccBOX, CubeAgent CC, MediaCast Mobile',
    deal_amount: 25000,
    deal_probability: 85,
    deal_competitor: 'eBox CC (ancienne génération interne)',
    deal_close_date: new Date(Date.now() + 30*24*60*60*1000).toISOString().slice(0,10),
    deal_notes: 'Commande interne ENENSYS — équipement presales pour démonstrations salons 2026.',
    pinned: true,
  })
  if (!error) { await loadReports(); toast('Rapport démo créé !') }
}

// ── MEETING PREP GENERATOR ────────────────
async function generateMeetingPrep() {
  const p = currentReport; if (!p?.report) return
  const r = p.report
  const btn = document.getElementById('btn-gen-meetingprep')
  btn.disabled = true; btn.textContent = '⏳ Preparing...'
  let prep = ''
  if (ANTHROPIC_KEY) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:900,messages:[{role:'user',content:`Create a 1-page meeting prep brief for an ENENSYS salesperson meeting ${p.first_name} ${p.last_name} (${p.role} at ${p.companies?.name}).
Based on: Pain=${r.meddpicc?.identify_pain}; Champion=${r.meddpicc?.champion}; Competition=${r.meddpicc?.competition}; Products=${p.deal_products}.
Structure: WHAT WE KNOW (3 bullets), WHAT TO ASK (3 key questions), WHAT TO PROVE (3 points to demonstrate), RED FLAGS (2), DESIRED OUTCOME (1 sentence). Be concise and tactical.`}]})
    })
    const d = await res.json(); prep = d.content?.[0]?.text||''
  } else {
    prep = `📋 MEETING PREP — ${p.first_name} ${p.last_name}, ${p.companies?.name}\n\n━━ WHAT WE KNOW ━━\n• ${r.meddpicc?.identify_pain?.split('.')[0]||'Key pain identified in report'}\n• Champion potential: ${r.meddpicc?.champion?.split('.')[0]||'TBD'}\n• Products in scope: ${p.deal_products||'TBD'}\n\n━━ WHAT TO ASK ━━\n• ${r.spin?.problem?.[0]||'What are your main challenges today?'}\n• ${r.spin?.implication?.[0]||'What is the cost of inaction?'}\n• ${r.qualification_questions?.[0]||'What is your decision timeline?'}\n\n━━ WHAT TO PROVE ━━\n• ENENSYS technical fit for ${p.vertical}\n• Differentiation vs ${r.meddpicc?.competition?.split('.')[0]||'competitors'}\n• ROI / TCO advantage\n\n━━ RED FLAGS ━━\n• ${r.risks?.[0]||'Watch budget timing'}\n• ${r.risks?.[1]||'Confirm decision authority'}\n\n━━ DESIRED OUTCOME ━━\nSecure agreement for next step: ${r.next_steps?.split('.')[0]||'a follow-up technical session'}.\n\n⚠ Add Anthropic key for a fully personalised prep brief.`
  }
  document.getElementById('meetingprep-content').innerHTML = `
    <div style="background:#f8f8f8;border-radius:8px;padding:16px;font-size:0.85rem;line-height:1.8;white-space:pre-wrap;color:#333">${prep}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px;gap:8px">
      <button class="btn btn-sm" onclick="copyText('mp-copy')">Copy</button>
      <button class="btn btn-sm btn-primary" onclick="generateMeetingPrep()">↺ Regenerate</button>
    </div>
    <textarea id="mp-copy" style="position:absolute;left:-9999px">${prep}</textarea>`
  btn.disabled = false
}

// ── DARK MODE ─────────────────────────────
let darkMode = localStorage.getItem('si-dark') === '1'
function applyDarkMode() {
  document.body.classList.toggle('dark', darkMode)
  const btn = document.getElementById('btn-dark')
  if (btn) btn.textContent = darkMode ? '☀️' : '🌙'
  const ic = document.getElementById('dark-icon')
  if (ic) ic.className = darkMode ? 'ti ti-sun' : 'ti ti-moon'
}
function toggleDarkMode() {
  darkMode = !darkMode
  localStorage.setItem('si-dark', darkMode ? '1' : '0')
  applyDarkMode()
}

// ── SWISSTO12 DEMO REPORT ─────────────────
const DEMO_REPORT_SWISSTO12 = {
  generated_at: new Date().toISOString(),
  research_depth: 'deep',
  company_summary: 'SWISSto12 (Renens, Suisse) est l\'une des entreprises aérospatiales à plus forte croissance d\'Europe, spin-off de l\'EPFL en 2011. Spécialiste des charges utiles RF et systèmes satellite via une technologie d\'impression 3D brevetée, elle a développé le HummingSat — premier petit satellite géostationnaire commercial au monde, en partenariat avec l\'ESA. La société a dépassé €200M de carnet de commandes, reçu €73M d\'investissement de l\'ESA en janvier 2026, et vient d\'ouvrir le plus grand site de production GEO de Suisse (mars 2026). Plus de 1000 produits RF déjà en orbite. Clients : Intelsat, Viasat+Inmarsat, Space Compass (NTT/SKY Perfect JSAT).',
  key_metrics: {
    employees: '~300+ (équipe doublée en 2023, croissance continue)',
    revenue: '€200M+ de carnet de commandes (backorders)',
    growth: 'Parmi les aérospatiales à plus forte croissance d\'Europe',
    market_position: 'Leader mondial du smallsat GEO commercial (HummingSat)',
    capex_signal: '€73M investissement ESA (jan 2026) + nouveau site production 1000m²',
    tech_maturity: 'PDR Intelsat 45 & Inmarsat 8 réalisés, optical data relay avec Space Compass',
  },
  recent_news: [
    { title: 'SWISSto12 reçoit €73M d\'investissement de l\'ESA — confiance institutionnelle forte', date: '15/01/2026', impact: 'Budget capex disponible pour scaling production et nouveaux outils de test/validation RF. Timing idéal pour proposer des solutions T&M.', url: 'https://swissto12.com/' },
    { title: 'Ouverture du plus grand site d\'intégration satellite de Suisse — cleanroom 1000m² pour HummingSat', date: '19/03/2026', impact: 'Montée en cadence industrielle = besoin accru d\'équipements de test et monitoring RF en production. Opportunité directe ENENSYS Test & Monitoring.', url: 'https://swissto12.com/swissto12-opens-switzerlands-largest-satellite-integration-facility/' },
    { title: 'Partenariat allemand D2D GEO — positionnement sur la stratégie spatiale fédérale allemande (secure comms)', date: '05/05/2026', impact: 'Expansion vers communications sécurisées gouvernementales — exigences de test et conformité accrues.', url: 'https://www.satellitetoday.com/technology/2026/05/05/swissto12-strikes-german-partnership-deal-for-d2d-geo-satellite/' },
    { title: 'Contrat optical data relay avec Space Compass (NTT/SKY Perfect JSAT) — premier GEO optical commercial', date: '24/03/2026', impact: 'Diversification technologique vers l\'optique — nouveaux besoins de validation de payloads complexes.', url: 'https://swissto12.com/paving-the-way-for-realtime-earth-observation-space-compass-and-swissto12-sign-contract-for-first-commercial-geo-optical-data-relay-satellite/' },
  ],
  meddpicc: {
    metrics: 'KPIs critiques pour SWISSto12 en montée en cadence : (1) Throughput de production HummingSat (objectif industrialisation), (2) Taux de conformité RF des payloads en test, (3) Réduction du temps de validation (time-to-orbit), (4) Couverture de test multi-bandes (Ka, Ku, etc.). Avec €200M+ de backorders, chaque jour gagné en validation a un impact CA direct.',
    economic_buyer: 'Michael Kaliski, CTO — décideur technique sur les outils de test et validation RF. Pour des équipements T&M significatifs, validation probable avec le COO/VP Operations et la direction financière (vu l\'investissement ESA récent, budget capex disponible). Emile de Rijk (CEO/founder) reste impliqué sur les décisions stratégiques.',
    decision_criteria: 'Critères pour SWISSto12 (ingénierie de précision EPFL) : (1) Précision et fiabilité des mesures RF, (2) Conformité aux standards spatiaux (ECSS, ESA), (3) Capacité multi-bandes et multi-orbites (LEO/MEO/GEO), (4) Intégration dans leur chaîne de production additive, (5) Support technique de niveau aérospatial, (6) TCO sur la durée de vie des programmes.',
    decision_process: 'Process probable : (1) Identification besoin par équipe R&D/Production → (2) Évaluation technique pilotée par le CTO Michael Kaliski → (3) POC/démonstration sur leurs payloads → (4) Validation budget (capex ESA) → (5) Décision CTO + COO. Cycle estimé 6-12 mois pour équipement de production critique.',
    paper_process: 'Entreprise privée suisse adossée à des investisseurs européens + financements ESA/CNES/SSO. Process d\'achat structuré avec exigences de traçabilité aérospatiale. Contrats potentiellement cofinancés par programmes ESA ARTES. Vérifier les clauses de propriété intellectuelle et les exigences de souveraineté (programmes gouvernementaux allemands).',
    identify_pain: 'Pain #1 : Montée en cadence industrielle (nouveau site 1000m²) → besoin de standardiser et accélérer les tests RF de payloads. Pain #2 : Complexité croissante des payloads (optique, multi-orbites, D2D) → outils de validation plus sophistiqués requis. Pain #3 : Exigences gouvernementales (Allemagne, secure comms) → conformité et traçabilité renforcées. Pain #4 : Time-to-orbit critique avec €200M+ de backorders à livrer.',
    champion: 'Michael Kaliski (CTO) est le champion technique idéal — il pilote les choix d\'outils de validation et comprend la valeur d\'une chaîne de test optimisée. Son profil LinkedIn (CTO) indique une autorité sur l\'architecture technique. Identifier aussi un ingénieur test/production senior comme relais opérationnel.',
    competition: 'Concurrents probables sur le test & monitoring RF spatial : Keysight, Rohde & Schwarz, National Instruments (NI), Anritsu. Ces acteurs sont établis mais généralistes. Différenciation ENENSYS : expertise spécifique broadcast/multicast et solutions sur-mesure, agilité vs les géants du T&M. Attention : si Keysight/R&S sont déjà en place, argumenter sur la complémentarité ou un cas d\'usage spécifique non couvert.',
  },
  spin: {
    situation: [
      'Comment validez-vous actuellement les performances RF de vos payloads HummingSat avant intégration ?',
      'Avec votre nouveau site de production de 1000m², comment est structurée votre chaîne de test aujourd\'hui ?',
      'Quels outils de test et monitoring utilisez-vous pour vos différentes bandes de fréquences (Ka, Ku) et orbites ?',
    ],
    problem: [
      'Quels goulots d\'étranglement rencontrez-vous dans votre processus de validation RF en montée en cadence ?',
      'Comment gérez-vous la complexité croissante de vos payloads (optique, D2D, multi-orbites) côté test ?',
      'Les exigences de conformité pour vos contrats gouvernementaux (Allemagne) créent-elles des contraintes de validation supplémentaires ?',
    ],
    implication: [
      'Avec €200M+ de carnet de commandes, quel est l\'impact d\'un retard de validation sur vos livraisons Intelsat et Inmarsat ?',
      'Si votre chaîne de test ne suit pas la cadence du nouveau site de production, quel est le risque sur votre time-to-orbit ?',
      'Comment un défaut de conformité RF non détecté en amont impacterait-il vos programmes ESA et votre réputation ?',
    ],
    need_payoff: [
      'Si vous pouviez réduire de 30% le temps de validation RF de vos payloads, combien de satellites supplémentaires pourriez-vous livrer par an ?',
      'Quelle valeur représente une chaîne de test standardisée et automatisée pour votre montée en cadence industrielle ?',
      'En quoi un partenaire T&M agile et spécialisé vous aiderait-il à adresser vos nouveaux marchés (optique, secure comms gouvernementales) ?',
    ],
  },
  qualification_questions: [
    'Quel est votre calendrier de montée en cadence sur le nouveau site, et quels équipements de test sont déjà budgétés dans le cadre de l\'investissement ESA ?',
    'Qui, autour de vous, intervient dans la décision sur les outils de validation RF — et avez-vous déjà des fournisseurs T&M en place ?',
    'Quels sont vos 3 prochains jalons de programme (Intelsat 45, Inmarsat 8) et où le test RF est-il le plus critique ?',
  ],
  recommended_products: [
    'ENENSYS Test & Monitoring (TestTree) — solutions de validation et monitoring de signal adaptées à la production satellite en cadence',
    'Solutions de test RF multi-bandes — pour couvrir Ka/Ku et les besoins multi-orbites de SWISSto12',
    'Support custom engineering — exploiter l\'agilité ENENSYS vs les généralistes T&M pour des cas d\'usage payload spécifiques',
  ],
  email_draft: {
    subject: 'Test & validation RF pour votre montée en cadence HummingSat',
    body: 'Bonjour Michael,\n\nFélicitations pour l\'ouverture de votre nouveau site d\'intégration de 1000m² et l\'investissement ESA de €73M — une étape majeure pour industrialiser le HummingSat.\n\nChez ENENSYS, nous accompagnons les acteurs spatiaux sur la validation et le monitoring RF de payloads. Avec votre montée en cadence et la complexité croissante de vos charges utiles (optique, D2D, multi-orbites), une chaîne de test optimisée peut faire la différence sur votre time-to-orbit — critique avec €200M+ de backorders à livrer.\n\nSeriez-vous disponible 20 minutes pour échanger sur vos enjeux de validation RF ? Je peux vous présenter comment notre approche agile complète les outils T&M généralistes.\n\nBien cordialement,',
  },
  talking_points: [
    'SWISSto12 vient de recevoir €73M de l\'ESA et d\'ouvrir son plus grand site de production — timing parfait pour discuter d\'équipement de test en montée en cadence',
    'Leur technologie d\'impression 3D RF brevetée et leurs payloads optiques/D2D créent des besoins de validation sophistiqués que les généralistes T&M couvrent mal',
    'Avec €200M+ de backorders (Intelsat, Inmarsat), chaque optimisation du temps de validation a un ROI direct et mesurable',
  ],
  risks: [
    'Keysight ou Rohde & Schwarz potentiellement déjà en place → Mitigation : positionner ENENSYS en complémentarité sur un cas d\'usage spécifique non couvert (multicast, broadcast payload)',
    'Cycle de décision long en aérospatial (6-12 mois) → Mitigation : engager tôt avec un POC sur un payload pilote pour démontrer la valeur concrètement',
  ],
  next_steps: '7 jours : envoyer email à Michael Kaliski + fiche solution T&M spatiale ENENSYS. 30 jours : call découverte 20 min pour cartographier leur chaîne de test actuelle et identifier le goulot principal. 90 jours : proposer un POC sur un payload pilote pour démontrer le gain de temps de validation.',
  heat_score: 7,
  heat_score_reason: 'Score élevé — budget capex disponible (€73M ESA), besoin clair (montée en cadence + nouveau site), interlocuteur décideur (CTO). Risque modéré : concurrence T&M établie et cycle de décision aérospatial long.',
  score: 'high',
}

async function injectSwissTo12() {
  if (!currentUser) return
  toast('Creating SwissTo12 demo report...', 'info')
  const { error } = await sb.from('prospects').insert({
    first_name: 'Michael', last_name: 'Kaliski',
    role: 'Chief Technology Officer', email: '',
    country: 'Switzerland', vertical: 'Satellite Networks',
    source: 'LinkedIn', status: 'qualified', stage: 'demo',
    linkedin_url: 'https://www.linkedin.com/in/michael-kaliski-05043357/',
    notes: 'SWISSto12 — fabricant satellite RF/payload, EPFL spin-off. HummingSat GEO smallsat. €73M ESA investment, nouveau site production 1000m². Opportunité Test & Monitoring RF.',
    owner_id: currentUser.id,
    report: DEMO_REPORT_SWISSTO12,
    report_score: 'high',
    deal_products: 'ENENSYS Test & Monitoring (TestTree), RF multi-band test',
    deal_amount: 120000,
    deal_probability: 55,
    deal_competitor: 'Keysight, Rohde & Schwarz, Anritsu',
    deal_close_date: new Date(Date.now() + 120*24*60*60*1000).toISOString().slice(0,10),
    deal_notes: 'Cycle aérospatial 6-12 mois. Budget capex ESA disponible. POC sur payload pilote recommandé.',
    pinned: true,
  })
  if (!error) {
    await loadReports()
    // also create a market watch alert for this case
    const { data: prospect } = await sb.from('prospects').select('id').eq('owner_id', currentUser.id).eq('last_name','Kaliski').order('created_at',{ascending:false}).limit(1).single()
    if (prospect) {
      const alerts = [
        { type:'funding', title:'SWISSto12 reçoit €73M d\'investissement de l\'ESA', detail:'Confiance institutionnelle forte. Budget capex disponible pour équipement de test/validation RF — timing idéal pour approcher avec une offre T&M.', url:'https://swissto12.com/' },
        { type:'tech', title:'Ouverture du plus grand site d\'intégration satellite de Suisse (1000m²)', detail:'Montée en cadence industrielle HummingSat = besoin accru d\'équipements de test RF en production. Opportunité directe ENENSYS Test & Monitoring.', url:'https://swissto12.com/swissto12-opens-switzerlands-largest-satellite-integration-facility/' },
        { type:'partnership', title:'Partenariat allemand D2D GEO — stratégie spatiale fédérale', detail:'Expansion vers communications sécurisées gouvernementales. Exigences de test et conformité accrues — angle de conversation pertinent.', url:'https://www.satellitetoday.com/technology/2026/05/05/swissto12-strikes-german-partnership-deal-for-d2d-geo-satellite/' },
        { type:'tech', title:'Contrat optical data relay avec Space Compass (NTT/SKY Perfect JSAT)', detail:'Diversification vers l\'optique — nouveaux besoins de validation de payloads complexes que les T&M généralistes couvrent mal.', url:'https://swissto12.com/paving-the-way-for-realtime-earth-observation-space-compass-and-swissto12-sign-contract-for-first-commercial-geo-optical-data-relay-satellite/' },
      ]
      for (const a of alerts) await sb.from('market_alerts').insert({ prospect_id: prospect.id, ...a })
      loadAlerts()
    }
    toast('SwissTo12 report + market watch created!')
  } else {
    toast('Error: '+error.message, 'error')
  }
}

// ── GENERATE MENU (depth selector) ────────
function toggleGenMenu(e) {
  if (e) e.stopPropagation()
  const m = document.getElementById('gen-menu')
  if (!m) return
  m.style.display = m.style.display === 'none' ? 'block' : 'none'
}
function closeGenMenu() {
  const m = document.getElementById('gen-menu')
  if (m) m.style.display = 'none'
}
document.addEventListener('click', e => {
  if (!e.target.closest('.gen-wrap')) closeGenMenu()
})

// ═══════════════════════════════════════════
// 3 KALISKI DEMOS — ccBOX deal at 3 depth levels
// ═══════════════════════════════════════════

const KALISKI_BASE = {
  first_name:'Michael', last_name:'Kaliski', role:'Chief Technology Officer',
  country:'Switzerland', vertical:'Critical Communications', source:'LinkedIn',
  linkedin_url:'https://www.linkedin.com/in/michael-kaliski-05043357/',
  status:'qualified',
  deal_products:'ccBOX, CubeAgent CC, MediaCast Mobile',
  deal_competitor:'eBox CC (legacy), setups R&D internes',
}

// 🥉 BASIC
const KALISKI_BASIC = {
  generated_at:new Date().toISOString(), research_depth:'basic', score:'medium',
  company_summary:'SWISSto12 (Renens, Suisse) est un fabricant de charges utiles satellite RF en forte croissance, spin-off de l\'EPFL. Michael Kaliski, CTO, pilote les choix techniques. Opportunité : équiper ses équipes d\'un ccBOX pour tester/démontrer des scénarios 4G/5G multicast mission-critique.',
  key_metrics:{ employees:'~300', revenue:'€200M+ de backorders', growth:'Forte croissance', market_position:'Leader smallsat GEO', capex_signal:'€73M ESA (jan 2026)', tech_maturity:'Satellite RF / multi-orbites' },
  recent_news:[{ title:'SWISSto12 lève €73M auprès de l\'ESA', date:'15/01/2026', impact:'Budget disponible pour outils de test.', url:'https://swissto12.com/' }],
  meddpicc:{
    metrics:'Réduction du temps de validation, nombre de scénarios testés.',
    economic_buyer:'Michael Kaliski (CTO) — décideur technique sur les outils.',
    decision_criteria:'Portabilité, support eMBMS/5GMBS, fiabilité.',
    decision_process:'Évaluation technique CTO → validation budget → commande.',
    paper_process:'Achat privé suisse, budget capex ESA disponible.',
    identify_pain:'Besoin d\'un outil de test mission-critique portable et autonome.',
    champion:'Michael Kaliski lui-même.',
    competition:'eBox CC (ancienne génération), setups R&D lourds.',
  },
  spin:{
    situation:['Comment testez-vous les scénarios multicast aujourd\'hui ?','Quels outils de démo utilisez-vous ?','Sur quels projets le test 4G/5G est-il requis ?'],
    problem:['Vos setups actuels sont-ils portables ?','Manquez-vous d\'autonomie en démo terrain ?','Le test multicast est-il un goulot ?'],
    implication:['Combien d\'opportunités perdez-vous sans démo mobile ?','Quel impact sur vos délais ?','Quel coût d\'un setup non reproductible ?'],
    need_payoff:['Un ccBOX up en 5 min vous ferait gagner combien de temps ?','Quelle valeur d\'une démo autonome ?','Combien de tests en plus par mois ?'],
  },
  qualification_questions:['Quel budget pour l\'équipement de test ?','Qui valide l\'achat ?','Quel calendrier ?'],
  recommended_products:['ccBOX — réseau 4G/5G multicast portable tout-en-un','CubeAgent CC — middleware 3GPP','MediaCast Mobile — serveur multicast'],
  email_draft:{ subject:'ccBOX pour vos tests multicast', body:'Bonjour Michael,\n\nLe ccBOX est un réseau 4G/5G mission-critique tout-en-un, portable et autonome — idéal pour tester et démontrer des scénarios multicast.\n\nSeriez-vous disponible 20 min pour en discuter ?\n\nCordialement,' },
  talking_points:['ccBOX up en moins de 5 min','Supporte eMBMS + MCX + 5GMBS','Budget ESA disponible'],
  risks:['Concurrence interne eBox CC → argumenter sur la nouvelle génération','Cycle de décision → engager tôt'],
  next_steps:'7j : envoyer fiche ccBOX. 30j : démo. 90j : commande.',
  heat_score:6, heat_score_reason:'Besoin clair et budget disponible, mais rapport rapide à approfondir.',
}

// 🥈 MEDIUM
const KALISKI_MEDIUM = {
  ...KALISKI_BASIC, research_depth:'medium', score:'high', heat_score:7,
  company_summary:'SWISSto12 (Renens, Suisse), spin-off EPFL 2011, est l\'une des aérospatiales à plus forte croissance d\'Europe. Spécialiste des charges utiles RF via impression 3D brevetée et du HummingSat (1er smallsat GEO commercial). €200M+ de backorders (Intelsat, Viasat+Inmarsat), €73M investis par l\'ESA en janvier 2026, nouveau site de production 1000m² ouvert en mars 2026. Michael Kaliski (CTO) cherche des outils de test mission-critique — le ccBOX répond à ce besoin pour valider et démontrer des scénarios 4G/5G multicast.',
  heat_score_reason:'Budget capex ESA confirmé, montée en cadence industrielle, CTO décideur identifié. Score élevé.',
  meddpicc:{
    metrics:'KPIs : temps de validation des scénarios multicast, nombre de démos/tests réalisés, autonomie terrain. Avec €200M+ de backorders, chaque gain de temps a un impact direct.',
    economic_buyer:'Michael Kaliski, CTO — autorité technique sur les outils de validation. Pour un équipement à ~€25k, validation directe probable. Emile de Rijk (CEO) reste impliqué sur le stratégique.',
    decision_criteria:'Portabilité (sac à dos), déploiement rapide (<5 min), support complet eMBMS/MCX/5GMBS, interopérabilité 3GPP, fiabilité de niveau aérospatial.',
    decision_process:'Expression besoin équipe test → évaluation CTO Kaliski → POC éventuel → validation budget (capex ESA) → commande. Cycle court à moyen (1-3 mois) pour un outil de ce montant.',
    paper_process:'Entreprise privée suisse + financements ESA. Process d\'achat avec exigences de traçabilité. Budget probable sur ligne "outils de test/validation".',
    identify_pain:'Pain #1 : besoin d\'un outil de test mission-critique portable pour la montée en cadence. Pain #2 : démos terrain et salons exigeant autonomie. Pain #3 : valider l\'interopérabilité multicast sur devices.',
    champion:'Michael Kaliski (CTO), champion technique direct. Identifier un ingénieur test/validation senior comme relais opérationnel.',
    competition:'eBox CC (génération précédente ENENSYS) — moins complet sur 5GMBS et MCX. Setups R&D internes — non portables. Argument massue : ccBOX = nouvelle génération tout-en-un, portable, 5GMBS-ready.',
  },
  competitive_battlecard:[
    { competitor:'eBox CC (legacy interne)', their_strength:'Déjà connu des équipes', their_weakness:'Pas de support 5GMBS ni MCX intégré, moins portable', enensys_angle:'ccBOX = successeur tout-en-un, 5GMBS-ready, déploiement <5 min' },
    { competitor:'Setups R&D maison', their_strength:'Sur-mesure', their_weakness:'Lourds, non reproductibles, mobilisent la R&D', enensys_angle:'ccBOX libère la R&D et standardise les démos' },
  ],
  objections:[
    { objection:'On a déjà l\'eBox CC', response:'Le ccBOX est la nouvelle génération : il ajoute 5GMBS, MCX intégré et une portabilité totale que l\'eBox CC n\'offre pas.' },
    { objection:'Pas le budget cette année', response:'L\'investissement ESA de €73M ouvre justement une ligne capex — et un seul deal démontré via ccBOX rentabilise l\'outil.' },
  ],
  talk_track:'Bonjour Michael, félicitations pour le nouveau site de 1000m² et l\'investissement ESA. Avec votre montée en cadence, je voulais vous montrer comment le ccBOX peut accélérer vos tests et démos multicast — il est opérationnel en moins de 5 minutes et tient dans un sac à dos.',
}

// 🥇 HIGH (le rapport complet existant)
const KALISKI_HIGH = {
  ...KALISKI_MEDIUM, research_depth:'high', score:'high', heat_score:8,
  company_summary:'SWISSto12 (Renens, Suisse) est l\'une des entreprises aérospatiales à plus forte croissance d\'Europe, spin-off de l\'EPFL en 2011. Leader des charges utiles RF via impression 3D brevetée et du HummingSat — premier smallsat GEO commercial au monde, développé avec l\'ESA. €200M+ de carnet de commandes (Intelsat, Viasat+Inmarsat, Space Compass/NTT), €73M d\'investissement ESA en janvier 2026, et ouverture en mars 2026 du plus grand site de production GEO de Suisse (cleanroom 1000m²). 1000+ produits RF déjà en orbite. Dans ce contexte de montée en cadence industrielle, Michael Kaliski (CTO) a besoin d\'outils de test et de démonstration mission-critique — le ccBOX permet de valider et démontrer des scénarios 4G/5G multicast de façon autonome et portable.',
  heat_score_reason:'Score très élevé : budget capex confirmé (€73M ESA), montée en cadence (nouveau site 1000m²), CTO décideur identifié, besoin direct d\'outils de test mission-critique. Le ccBOX répond précisément au besoin.',
  recent_news:[
    { title:'SWISSto12 reçoit €73M d\'investissement de l\'ESA', date:'15/01/2026', impact:'Budget capex disponible pour outils de test/validation RF — timing idéal pour le ccBOX.', url:'https://swissto12.com/' },
    { title:'Ouverture du plus grand site d\'intégration satellite de Suisse (1000m²)', date:'19/03/2026', impact:'Montée en cadence = besoin accru d\'équipements de test mission-critique reproductibles.', url:'https://swissto12.com/swissto12-opens-switzerlands-largest-satellite-integration-facility/' },
    { title:'Partenariat allemand D2D GEO — stratégie spatiale fédérale', date:'05/05/2026', impact:'Expansion vers communications sécurisées — pertinence accrue des scénarios mission-critique testables via ccBOX.', url:'https://www.satellitetoday.com/technology/2026/05/05/swissto12-strikes-german-partnership-deal-for-d2d-geo-satellite/' },
    { title:'Contrat optical data relay avec Space Compass (NTT/SKY Perfect JSAT)', date:'24/03/2026', impact:'Diversification technologique — besoins de validation de scénarios complexes.', url:'https://swissto12.com/paving-the-way-for-realtime-earth-observation-space-compass-and-swissto12-sign-contract-for-first-commercial-geo-optical-data-relay-satellite/' },
  ],
  buyer_persona:'Michael Kaliski, CTO de SWISSto12 — profil ingénieur de haut niveau dans un environnement EPFL d\'excellence technique. Motivé par l\'innovation, la précision et la rapidité d\'exécution (valeurs affichées de l\'entreprise). Cherche des outils qui accélèrent sans compromettre la qualité. Craintes probables : adopter un outil qui ne tiendrait pas le niveau aérospatial, ou ralentirait la montée en cadence. Style de communication : technique, factuel, orienté ROI et performance. Pitch à adapter : démontrer concrètement le gain de temps et la fiabilité, parler chiffres et standards (3GPP, eMBMS, 5GMBS).',
  recommended_products:[
    'ccBOX — réseau 4G/5G multicast mission-critique tout-en-un, portable : parfait pour tester/démontrer des scénarios sans dépendre d\'une infra réseau',
    'CubeAgent CC — middleware 3GPP à installer sur devices pour valider l\'interopérabilité complète',
    'MediaCast Mobile — serveur de delivery multicast eMBMS, benchmark industrie, inclus dans le ccBOX',
  ],
  next_steps:'7 jours : contacter Michael Kaliski + envoyer fiche ccBOX avec cas d\'usage mission-critique et onboarding proposé. 30 jours : organiser une démo ccBOX live (idéalement sur leur site de Renens) montrant un scénario multicast complet en <5 min. 90 jours : finaliser la commande + former leurs équipes test à l\'outil.',
}

const KALISKI_MAX = {
  ...KALISKI_HIGH, research_depth:'max', depth_level:'max', heat_score:9,
  heat_score_reason:'Score MAX : CTO décideur identifié, budget ESA confirmé (€73M), montée en cadence documentée, besoin de test mission-critique direct. Seul frein : validation achat et priorité vs autres projets.',
  deal_coaching:{
    deal_health:'Score deal : 8/10. Signaux très positifs : budget capex ESA disponible, CTO Kaliski est le décideur et le champion, besoin direct (outils de test mission-critique pour la montée en cadence). Seul risque : Kaliski peut décider de rester sur l\'eBox CC legacy ou de différer.',
    immediate_actions:['72h : envoyer à Kaliski un email de qualification avec fiche ccBOX + comparatif ccBOX vs eBox CC (nouvelle génération)','Cette semaine : préparer une proposition de démo ccBOX live sur leur site de Renens','Ce mois : identifier un ingénieur test senior chez SWISSto12 comme relais opérationnel','30j : organiser une démo live Renens — montrer un scénario multicast complet en <5 min','60-90j : finaliser commande + formation équipes test'],
    champion_enablement:'Trois arguments pour Kaliski : (1) ccBOX = nouvelle génération — 5GMBS ready, MCX intégré, eBox CC est legacy ; (2) Up en <5 min, tient dans un sac à dos — libère les équipes test pour plus de scénarios ; (3) Budget ESA disponible — c\'est le moment idéal pour upgrader.',
    risk_matrix:[
      {risk:'Kaliski reste sur eBox CC legacy par inertie', probability:'medium', impact:'high', mitigation:'Comparatif technique détaillé ccBOX vs eBox CC — insister sur les nouvelles capacités 5GMBS et MCX absentes de l\'eBox CC'},
      {risk:'Priorité R&D sur d\'autres projets — achat différé', probability:'medium', impact:'medium', mitigation:'Proposer un démarrage immédiat sur le budget capex ESA déjà validé — ne pas attendre le prochain cycle budgétaire'},
      {risk:'Développement en interne d\'un setup équivalent', probability:'low', impact:'high', mitigation:'Chiffrer le coût en temps R&D interne (6-12 mois développeur) vs ccBOX opérationnel en J+1'},
    ],
    velocity_signal:'Deal très avancé : budget disponible, décideur identifié, besoin direct. Levier : proposer une démo live sur site — si Kaliski accepte, le deal se conclut dans les 60 jours.',
  },
  stakeholder_profiles:[
    {name:'Michael Kaliski', role:'Chief Technology Officer', meddic_role:'champion', communication_style:'Email technique en anglais, LinkedIn actif. Style direct et factuel. Très sensible aux specs techniques et aux preuves concrètes. Disponible via LinkedIn.', hot_buttons:'Précision technique, performance, gain de temps R&D, innovation (5GMBS), fiabilité aérospatiale, budget capex déjà validé.', rapport_strategy:'Démontrer la maîtrise des standards (eMBMS, 5GMBS, MCX). Envoyer specs ccBOX + comparatif vs eBox CC. Proposer une démo en <5 min sur leur site. Parler chiffres et standards.', red_flags:'Si Kaliski exprime un doute sur la fiabilité du ccBOX vs le niveau aérospatial de SWISSto12 — proposer un test en conditions réelles chez eux.'},
    {name:'Emile de Rijk', role:'CEO', meddic_role:'economic_buyer', communication_style:'Communication formelle, via Kaliski au stade initial. Sensible à l\'impact sur la croissance et la stratégie ESA.', hot_buttons:'Croissance (€200M+ backorders), valorisation partenariat ESA, efficacité des équipes technique.', rapport_strategy:'Ne pas contacter directement au stade qualification. Si besoin, préparer une slide exécutive de 2 pages avec ROI ccBOX pour Kaliski.', red_flags:'Pas de contact direct au stade actuel.'},
  ],
  deep_competitive:{
    competitive_grid:[{competitor:'eBox CC (legacy ENENSYS)', installed_base:'En place chez SWISSto12 — déjà connu des équipes', pricing_intel:'Ancienne génération, plus supportée activement', their_champion:'Équipes habituées à l\'outil — inertie', knock_out_argument:'ccBOX = nouvelle génération avec 5GMBS, MCX intégré, portabilité totale — l\'eBox CC ne supporte pas ces standards. Argument : rester sur l\'eBox CC = prendre du retard sur 5G mission-critique.'},{competitor:'Setup R&D maison', installed_base:'Ressources R&D SWISSto12 mobilisables', pricing_intel:'Coût apparent nul mais coût caché : 6-12 mois ingénieur senior = €100k+', their_champion:'Esprit d\'auto-suffisance caractéristique des spin-offs EPFL', knock_out_argument:'Le ccBOX est opérationnel J+1, standardisé 3GPP, et libère la R&D pour le cœur de métier (charges utiles satellite) — pas pour recoder des outils déjà disponibles clé en main.'}],
    win_themes:'1) Nouvelle génération vs legacy — seul le ccBOX supporte 5GMBS nativement. 2) Time-to-value : opérationnel J+1 vs 6-12 mois en interne. 3) Budget ESA déjà disponible — timing parfait.',
    loss_risks:'1) Inertie eBox CC si les équipes test ne voient pas l\'urgence de migrer. 2) Dépriorisation achat si un gros contrat satellite mobilise toute la bande passante R&D de Kaliski.',
  },
  negotiation_playbook:{
    walk_away_point:'Ne pas aller en dessous de €22k pour le ccBOX complet avec licences. Ne pas offrir de formation gratuite si le ticket < €23k.',
    concession_strategy:'1er niveau : inclure la formation (valeur €2k). 2e niveau : garantie étendue 24 mois. 3e niveau : démo site gratuite (on la fait de toute façon).',
    pressure_points:'Budget ESA disponible maintenant — ne pas attendre un autre cycle. Montée en cadence accélérée (nouveau site 1000m²) = besoin immédiat.',
    anchoring:'Ouvrir à €28k (ccBOX + CubeAgent CC + MediaCast Mobile + formation + support 12 mois). Atterrissage cible : €24-25k.',
    closing_triggers:'Kaliski accepte une démo live → commande dans les 30 jours. Ou : il mentionne un prochain salon (IBC, SATELLITE) → proposer une démo sur le stand.',
  },
  reference_accounts:[{customer:'Client mission-critique (confidentiel)', country:'Europe', use_case:'Tests et démos de scénarios 4G/5G multicast mission-critique avec ccBOX en conditions terrain', result:'Réduction du temps de setup de 2h à <5 min, 3x plus de scénarios testés par trimestre', relevance:'Même cas d\'usage que SWISSto12 — validation terrain vs R&D interne', contact_possible:'À valider sous NDA si Kaliski le demande.'}],
}

async function injectKaliskiDemo(level) {
  if (!currentUser) return
  const map = { basic:KALISKI_BASIC, medium:KALISKI_MEDIUM, high:KALISKI_HIGH, max:KALISKI_MAX }
  const report = map[level] || KALISKI_HIGH
  const dealMap = { basic:{a:18000,p:40}, medium:{a:25000,p:65}, high:{a:25000,p:85}, max:{a:28000,p:90} }
  toast(`Creating Kaliski ccBOX demo (${level})...`, 'info')
  const { error } = await sb.from('prospects').insert({
    ...KALISKI_BASE,
    stage: (level==='max'||level==='high')?'demo':level==='medium'?'qualification':'prospecting',
    notes:`SWISSto12 — opportunité ccBOX (démo niveau ${level.toUpperCase()}). CTO décideur, budget ESA disponible.`,
    owner_id: currentUser.id,
    report, report_score: report.score,
    deal_amount: dealMap[level].a, deal_probability: dealMap[level].p,
    deal_close_date: new Date(Date.now() + (level==='max'?60:level==='high'?90:level==='medium'?60:30)*24*60*60*1000).toISOString().slice(0,10),
    deal_notes:`ccBOX pour tests/démos mission-critique. Niveau de rapport : ${level}.`,
    pinned: level==='high'||level==='max',
  })
  if (!error) { await loadReports(); toast(`Demo Kaliski (${level}) créée !`) }
  else toast('Error: '+error.message, 'error')
}

// ═══════════════════════════════════════════
// NILESAT DEMOS — Mohamed El Hawiet · StarStream (4 niveaux)
// ═══════════════════════════════════════════

const NILESAT_BASE = {
  first_name:'Mohamed', last_name:'El Hawiet', role:'Operational Director',
  country:'Egypt', vertical:'Satellite Networks', source:'LinkedIn',
  linkedin_url:'https://www.linkedin.com/in/mohamed-el-hawiet-15538659/',
  status:'qualified',
  deal_products:'StarStream (DVB-NIP), MediaCast Broadband, SmartGate SAT, Neptune, CubeAgent Broadband',
  deal_competitor:'Broadpeak, ST Engineering iDirect / Newtec, statu quo DTH',
}

// 🥉 BASIC
const NILESAT_BASIC = {
  generated_at:new Date().toISOString(), research_depth:'basic', depth_level:'basic', language:'fr', score:'medium',
  company_summary:"Nilesat (The Egyptian Satellite Company, cotée EGX) est l'opérateur satellite leader MENA, fondé en 1998. Sa flotte à 7°W diffuse ~730 chaînes TV vers ~60 pays. Nilesat 301 (lancé 2022) ajoute la Ka-band broadband. Mohamed El Hawiet dirige les opérations. Opportunité : déployer StarStream pour lancer une offre OTT multiscreen par satellite.",
  key_metrics:{ employees:'~400', revenue:'Coté EGX (opérateur national)', growth:'Expansion MENA + Afrique', market_position:'Leader satellite MENA à 7°W', capex_signal:'Investissement Nilesat 301 Ka-band', tech_maturity:'DTH broadcast mature · OTT émergent' },
  recent_news:[
    { title:'Nilesat 301 opérationnel — Ka-band broadband + UHD 4K', date:'2024', impact:'Nouvelle capacité à valoriser via StarStream.', url:'https://nilesat.org/' },
  ],
  meddpicc:{
    metrics:'Nombre d\'abonnés multiscreen, coût par écran, revenus FAST.',
    economic_buyer:'Eng. Sameh Katta (CEO) — décision capex stratégique.',
    decision_criteria:'Compatibilité head-end existant, standards DVB, QoE broadcast.',
    decision_process:'El Hawiet → direction technique → CEO → procédure achat.',
    paper_process:'Entreprise publique cotée — probable appel d\'offres formel.',
    identify_pain:'Érosion DTH face au streaming, zones non connectées, Ka-band sous-exploitée.',
    champion:'Mohamed El Hawiet (Operational Director) — bénéficiaire direct.',
    competition:'Broadpeak (multicast ABR), iDirect/Newtec (gateways), statu quo DTH.',
  },
  spin:{
    situation:['Comment distribuez-vous aujourd\'hui vos services OTT/multiscreen ?','Quelle est votre couverture internet haut débit dans le bassin du Nil ?','Comment exploitez-vous la capacité Ka-band de Nilesat 301 ?'],
    problem:['La pression du streaming sur vos revenus DTH est-elle visible ?','Les zones non connectées sont-elles hors de portée de votre offre OTT actuelle ?','Manquez-vous de moyens pour monétiser de nouveaux écrans ?'],
    implication:['Quel impact à 3 ans si les audiences jeunes basculent vers le streaming ?','Combien de marchés africains restez-vous incapables d\'adresser ?','Quel manque à gagner si Nilesat 301 reste sous-exploité ?'],
    need_payoff:['Si StarStream vous permettait de toucher N écrans pour le coût d\'un seul flux, quel impact ?','Adresser le bassin du Nil en OTT broadcast ouvrirait quels marchés ?','Un service FAST sur votre satellite génèrerait quel niveau de revenus ?'],
  },
  qualification_questions:['Quel budget capex pour les nouveaux services OTT en 2026 ?','Qui valide un projet plateforme : El Hawiet, CEO Katta, conseil ?','Quel horizon de lancement souhaité ?'],
  recommended_products:['StarStream — OTT-over-satellite DVB-NIP clé en main','MediaCast Broadband — conversion unicast→multicast','SmartGate SAT — encapsulation DVB-S2'],
  email_draft:{ subject:'StarStream — OTT multiscreen sur le réseau Nilesat', body:'Bonjour Mohamed,\n\nEnensys aide les opérateurs satellite à lancer des services OTT multiscreen et FAST via le standard DVB-NIP, directement sur leur réseau broadcast — sans refondre le head-end.\n\nAvec Nilesat 301 et votre couverture MENA/Afrique, StarStream vous permettrait de toucher de nouveaux écrans et marchés avec un CAPEX maîtrisé.\n\nSeriez-vous disponible 20 minutes pour en discuter ?\n\nCordialement,' },
  talking_points:['StarStream compatible avec votre head-end existant — CAPEX limité','Multicast : une diffusion pour N écrans, QoE garantie','Référence Eutelsat — solution DVB-NIP mûre en production'],
  risks:['Cycle d\'achat public égyptien — qualifier ENENSYS tôt','Budget devise EGP/EUR — anticiper le forex'],
  next_steps:'7j : envoyer fiche StarStream + référence Eutelsat. 30j : call qualification El Hawiet. 90j : proposition POC.',
  heat_score:5, heat_score_reason:'Fit produit fort, besoin identifié, mais rapport peu approfondi — champion et process d\'achat à qualifier.',
}

// 🥈 MEDIUM
const NILESAT_MEDIUM = {
  ...NILESAT_BASIC, research_depth:'medium', depth_level:'medium', score:'high', heat_score:7,
  company_summary:"Nilesat (The Egyptian Satellite Company, cotée EGX sous EGSA) est l'opérateur satellite dominant du MENA, fondé en 1998 et basé à Giza. Sa flotte à 7°W (Nilesat 201 & 301) diffuse ~730 chaînes TV vers ~60 pays. Nilesat 301 (lancé 2022 par SpaceX) introduit la Ka-band broadband et l'UHD 4K, avec couverture étendue vers le bassin du Nil et l'Afrique subsaharienne. Mohamed El Hawiet pilote les opérations teleport, uplink/downlink, playout et OTT. Opportunité : déployer StarStream pour permettre à Nilesat de lancer une offre multiscreen + FAST par satellite sur son head-end existant, toucher les zones peu connectées, et monétiser de nouveaux écrans avec un CAPEX maîtrisé.",
  heat_score_reason:'Champion opérationnel identifié (El Hawiet), fit produit excellent (StarStream répond aux 4 pains), Nilesat 301 Ka-band prêt. Vigilance : CEO à sécuriser pour le budget capex, cycle d\'achat public à anticiper.',
  recent_news:[
    { title:'Nilesat 301 opérationnel — Ka-band broadband + UHD 4K à 7°W', date:'2024', impact:'Capacité à valoriser : StarStream donne un usage OTT à valeur ajoutée à cette infrastructure Ka.', url:'https://nilesat.org/' },
    { title:'Extension de couverture vers le bassin du Nil et l\'Afrique australe', date:'2024', impact:'Zones peu/non connectées = cas d\'usage direct StarStream — OTT broadcast-quality sans réseau terrestre.', url:'https://nilesat.org/' },
    { title:'Eutelsat choisit ENENSYS pour sa plateforme DVB-NIP', date:'2025', impact:'Référence opérateur majeure à mettre en avant : preuve de maturité du DVB-NIP.', url:'https://www.enensys.com/' },
  ],
  meddpicc:{
    metrics:'KPIs cibles : abonnés multiscreen additionnels, coût par écran touché (multicast vs CDN unicast), revenus FAST, taux de couverture zones non connectées. Le multicast StarStream est directement chiffrable : 1 flux = N écrans.',
    economic_buyer:'Eng. Sameh Katta (Chairman & CEO) — détient le budget capex stratégique et valide les projets plateforme. Mohamed El Hawiet (Operational Director) porte le besoin opérationnel et influence le CEO. Sur ce ticket, un sponsor exécutif est indispensable.',
    decision_criteria:'1) Compatibilité head-end existant (CAPEX limité). 2) Standards DVB-NIP/DVB-MABR/DVB-I. 3) QoE broadcast. 4) Capacité monétisation FAST. 5) Références opérateurs comparables (Eutelsat). 6) Support/SLA.',
    decision_process:'El Hawiet (identification besoin ops) → direction technique (validation architecture) → CEO Katta (budget capex) → procédure achat formelle → POC pilote → déploiement progressif.',
    paper_process:'Entreprise publique cotée EGX → probable appel d\'offres formalisé ou gré à gré justifié si ENENSYS positionné comme référence unique DVB-NIP. Stratégie : se qualifier tôt pour éviter le tender compétitif.',
    identify_pain:'1) Revenus DTH sous pression (Shahid, beIN, OSN+ capturent les jeunes). 2) Zones non connectées bassin du Nil/Afrique inaccessibles en OTT terrestre. 3) Capacité Nilesat 301 Ka à rentabiliser. 4) Besoin d\'un relais de croissance avant érosion structurelle du DTH.',
    champion:'Mohamed El Hawiet (Operational Director) — pilote ops OTT/teleport, bénéficiaire direct, point d\'entrée idéal. À armer avec un business case chiffré pour porter le projet vers le CEO Katta.',
    competition:'Broadpeak (multicast ABR — orienté broadband, pas satellite end-to-end). iDirect/Newtec (gateways, pas OTT clé en main). Statu quo DTH — argument : coût de l\'inaction > coût StarStream.',
  },
  buyer_persona:"Mohamed El Hawiet — profil ingénieur télécom/broadcast expérimenté, pragmatique, orienté continuité de service. Convaincu par les preuves concrètes (références Eutelsat, POC). Craintes : complexité d'intégration, risque QoE en prod. Pitch : compatibilité existant + zéro-risque + business case chiffré.",
  competitive_battlecard:[
    { competitor:'Broadpeak (nanoCDN/multicast ABR)', their_strength:'Référence multicast ABR côté broadband/CDN', their_weakness:'Orienté réseaux managés terrestres — n\'adresse pas nativement le satellite end-to-end ni les zones non connectées', enensys_angle:'StarStream est conçu pour le satellite (DVB-NIP de bout en bout) — atteint les zones sans réseau terrestre.' },
    { competitor:'ST Engineering iDirect / Newtec', their_strength:'Forte présence sur les gateways satellite', their_weakness:'Brique transport uniquement, pas une solution OTT/multiscreen standardisée clé en main', enensys_angle:'StarStream livre la chaîne OTT complète standardisée — time-to-market et monétisation immédiats.' },
    { competitor:'Statu quo (full DTH)', their_strength:'Aucun investissement, opérations connues', their_weakness:'Érosion audiences jeunes, Nilesat 301 sous-exploitée, aucun nouveau revenu', enensys_angle:'StarStream se déploie sur l\'existant (CAPEX limité) — coût de l\'inaction supérieur.' },
  ],
  objections:[
    { objection:'Le DVB-NIP est trop récent / risqué', response:'Eutelsat — un des plus grands opérateurs mondiaux — a déjà choisi ENENSYS pour sa plateforme DVB-NIP. La maturité est prouvée en production.' },
    { objection:'Pas le budget pour une nouvelle plateforme', response:'StarStream est conçu pour un CAPEX limité : compatible avec votre head-end existant. Un pilote se finance via les nouveaux revenus FAST dès le lancement.' },
    { objection:'Nous misons sur le broadband Ka de Nilesat 301', response:'StarStream est complémentaire : le multicast est bien plus efficient que l\'unicast pour le linéaire et le FAST — il valorise précisément la capacité Ka de Nilesat 301.' },
  ],
  talk_track:"Bonjour Mohamed, je sais que Nilesat a beaucoup investi dans Nilesat 301 et l'extension vers le bassin du Nil. StarStream permet aux opérateurs satellite de lancer une offre OTT multiscreen et FAST directement sur leur broadcast, en DVB-NIP, sans refondre le head-end. Eutelsat l'a déjà adopté. J'aimerais comprendre comment vous adressez aujourd'hui le multiscreen et vous montrer un cas d'usage chiffré.",
}

// ═══════════════════════════════════════════
// DEMO NILESAT — Mohamed El Hawiet · StarStream (HIGH)
// ═══════════════════════════════════════════
const DEMO_REPORT_NILESAT = {
  generated_at: new Date().toISOString(), research_depth:'high', depth_level:'high', language:'fr', score:'high',
  company_summary:"Nilesat (The Egyptian Satellite Company, cotée à l'EGX sous EGSA) est l'opérateur satellite leader au Moyen-Orient et en Afrique du Nord, fondé en 1998 et basé à Giza (Égypte). Sa flotte positionnée à 7°W (Nilesat 201 & 301) diffuse environ 730 chaînes TV et une centaine de radios vers ~60 pays de la région MENA. Le satellite Nilesat 301 (lancé en 2022 par SpaceX) ajoute des transpondeurs Ka-band — ouvrant l'entrée de Nilesat sur le marché du broadband — ainsi que la bande Ku WRC-15 pour l'UHD 4K, avec une extension de couverture vers le bassin du Nil et l'Afrique australe. Mohamed El Hawiet, Operational Director, pilote les opérations teleport, uplink/downlink, playout et OTT. Opportunité : déployer StarStream (solution DVB-NIP clé en main d'OTT-over-satellite) pour permettre à Nilesat de lancer une offre multiscreen + FAST + filecasting par satellite sur sa base broadcast existante, toucher les zones peu/non connectées et monétiser de nouveaux écrans — sans refondre son head-end.",
  key_metrics:{ employees:'~400+', revenue:'Coté EGX (EGSA) — opérateur national', growth:'Expansion MENA + bassin du Nil & Afrique australe', market_position:'Leader satellite MENA à 7°W', capex_signal:'Investissement Nilesat 301 + entrée marché broadband Ka-band', tech_maturity:'DTH broadcast mature · OTT/broadband émergent' },
  recent_news:[
    { title:"Nilesat 301 pleinement opérationnel à 7°W (Ka-band broadband + UHD 4K)", date:'2024', impact:"Nouvelle capacité à valoriser : un service OTT multiscreen via StarStream donne un usage à valeur ajoutée à cette capacité.", url:'https://nilesat.org/2023/10/08/nilesat-expands-its-reach-in-mena-region-with-nilesat-301/' },
    { title:"Extension de couverture vers le bassin du Nil et l'Afrique australe", date:'2024', impact:"Zones peu/non connectées = cas d'usage direct StarStream (OTT broadcast-quality sans réseau terrestre).", url:'https://nilesat.org/' },
    { title:"Nilesat propose déjà des services teleport OTT & streaming", date:'2025', impact:"Appétit confirmé pour le multiscreen — StarStream industrialise et standardise cette offre (DVB-NIP).", url:'https://nilesat.org/' },
    { title:"Eutelsat choisit ENENSYS pour sa plateforme de distribution DVB-NIP par satellite", date:'2025', impact:"Référence opérateur majeure à mettre en avant : preuve que le DVB-NIP est mûr et adopté par les grands opérateurs.", url:'https://www.enensys.com/news/eutelsat-enensys-dvb-nip-satellite/' },
  ],
  meddpicc:{
    metrics:"KPIs cibles : nombre d'abonnés/écrans multiscreen adressés, coût par écran touché (CAPEX/OPEX réduit grâce au multicast — une seule diffusion pour N viewers), nouveaux revenus FAST & publicité ciblée, taux de couverture des zones non connectées (bassin du Nil, Afrique), QoE garantie quel que soit le nombre de spectateurs. StarStream optimise la bande passante satellite par multicast — argument chiffrable directement.",
    economic_buyer:"Eng. Sameh Katta (Chairman & CEO de Nilesat) — détient le budget capex stratégique et la décision finale sur un projet plateforme. Mohamed El Hawiet (Operational Director) porte le besoin opérationnel et est le relais d'influence vers le CEO. Sur un projet de cette ampleur, un sponsor exécutif (CEO/conseil) est indispensable.",
    decision_criteria:"1) Compatibilité avec les head-ends OTT existants (CAPEX limité — critère n°1 affiché par StarStream). 2) Conformité aux standards DVB-NIP / DVB-MABR / DVB-I (interopérabilité et pérennité). 3) QoE de niveau broadcast. 4) Capacité de monétisation (FAST, publicité ciblée). 5) Références d'opérateurs satellite comparables (Eutelsat). 6) Support / SLA et accompagnement à l'intégration.",
    decision_process:"Identification du besoin (Operations / El Hawiet) → étude technique d'architecture (direction technique/ingénierie) → business case & ROI (commercial + finance) → validation CEO / conseil d'administration → procédure d'achat (appel d'offres ou contrat-cadre) → POC/pilote sur une zone test → déploiement progressif.",
    paper_process:"Entreprise publique égyptienne cotée → procédure d'achat probablement formelle (appel d'offres), validations financières multi-niveaux, gestion devise (USD/EGP), possibles exigences de contenu local et délais administratifs. À anticiper très tôt : qualifier ENENSYS comme fournisseur et cadrer le format contractuel.",
    identify_pain:"1) Revenus DTH sous pression structurelle — besoin de relais de croissance (OTT/multiscreen). 2) Audiences jeunes captées par le streaming broadband — risque d'érosion. 3) Zones non/peu connectées (bassin du Nil, Afrique) inaccessibles en OTT terrestre classique. 4) Capacité Nilesat 301 (Ka/UHD) à rentabiliser par des services à valeur ajoutée. StarStream répond aux 4 d'un coup.",
    champion:"Mohamed El Hawiet (Operational Director) — point d'entrée idéal : il pilote les opérations OTT/teleport et a un intérêt direct à lancer un service différenciant qui valorise son périmètre. À armer avec un business case clé en main (CAPEX limité + nouveaux revenus FAST) et une démo concrète pour qu'il porte le projet en interne vers le CEO.",
    competition:"Broadpeak (multicast ABR / nanoCDN), ST Engineering iDirect & Newtec (gateways satellite), solutions OTT broadband pures, intégrateurs maison — et surtout le statu quo (\"on reste full DTH\"). Différenciateur ENENSYS : solution DVB-NIP turnkey standardisée et complète (head-end → réception), déjà retenue par Eutelsat, compatible avec les head-ends OTT existants donc CAPEX maîtrisé.",
  },
  spin:{
    situation:["Comment distribuez-vous aujourd'hui vos services OTT/multiscreen au-delà du DTH ?","Quelle part de votre couverture (bassin du Nil, Afrique) reste hors de portée d'une offre OTT classique ?","Comment valorisez-vous actuellement la capacité Ka-band de Nilesat 301 ?"],
    problem:["La pression du streaming broadband sur vos revenus DTH est-elle un sujet au comité ?","Atteindre les zones non connectées en OTT vous coûte-t-il aujourd'hui trop cher en infrastructure terrestre ?","Manquez-vous d'un moyen de monétiser de nouveaux écrans (FAST, pub ciblée) ?"],
    implication:["Si les audiences jeunes basculent vers le streaming, quel impact à 3 ans sur votre base d'abonnés ?","Combien de marchés africains restez-vous incapables d'adresser en multiscreen faute de réseau ?","Quel manque à gagner si Nilesat 301 reste sous-exploité côté services à valeur ajoutée ?"],
    need_payoff:["Si vous pouviez lancer une offre OTT multiscreen par satellite sur votre head-end existant, quel serait l'impact sur vos revenus ?","Une diffusion multicast couvrant N écrans pour le coût d'un seul flux — quelle économie pour vous ?","Toucher les zones non connectées en qualité broadcast ouvrirait quels nouveaux marchés ?"],
  },
  qualification_questions:["Quel budget capex est fléché sur les nouveaux services OTT/broadband en 2026 ?","Qui valide un projet plateforme : direction opérationnelle, CEO Sameh Katta, conseil ?","Quel est l'horizon de lancement souhaité d'une offre multiscreen ?","Quelles zones géographiques sont prioritaires (Égypte, bassin du Nil, Afrique) ?","Quel head-end OTT / encodage est déjà en place côté Nilesat ?"],
  recommended_products:[
    "StarStream — solution DVB-NIP clé en main d'OTT-over-satellite : cœur de l'offre, transforme le réseau broadcast en plateforme multiscreen",
    "MediaCast Broadband — conversion unicast→multicast, ordonnancement des flux live (DASH/HLS) et fichiers, standards DVB-MABR/NIP + FLUTE, File Repair & FEC",
    "SmartGate SAT — encapsulation DVB-MPE/GSE ultra-faible latence, transmission DVB-S2/S2X jusqu'à 300 Mb/s, gestion de la signalisation DVB",
    "Neptune — récepteur satellite professionnel DVB-S2X, décapsulation IP MPE/GSE, sortie streaming IP",
    "CubeAgent Broadband — réception multicast (HLS/DASH) et FileCasting côté device/CDN, File Repair & FEC",
    "IPGuard — failover IP et redondance sans couture des flux TV",
    "TestTree StreamProbe — monitoring QoS/QoE OTT (freeze, écran noir, silence audio) en temps réel, scalable",
  ],
  email_draft:{ subject:"StarStream — lancer une offre OTT multiscreen sur le réseau Nilesat", body:"Bonjour Mohamed,\n\nFélicitations pour la montée en puissance de Nilesat 301 et l'extension de votre couverture vers le bassin du Nil et l'Afrique.\n\nChez ENENSYS, nous aidons les opérateurs satellite (dont Eutelsat) à lancer des services OTT multiscreen et FAST directement sur leur réseau broadcast, via le standard DVB-NIP — sans refondre leur head-end. Concrètement, StarStream vous permettrait de toucher les zones non connectées en qualité broadcast, d'adresser smartphones/tablettes/PC en plus du téléviseur, et d'ouvrir de nouveaux revenus (publicité ciblée, FAST), le tout avec un CAPEX maîtrisé grâce au multicast.\n\nSeriez-vous disponible 30 minutes pour que je vous montre une démo et un cas d'usage chiffré sur une de vos zones cibles ?\n\nBien cordialement," },
  talking_points:[
    "StarStream = OTT multiscreen + FAST par satellite, compatible avec votre head-end existant (CAPEX limité)",
    "Multicast : une seule diffusion pour N écrans → QoE garantie quel que soit le nombre de viewers",
    "Touche les zones non connectées (bassin du Nil, Afrique) en qualité broadcast",
    "Standard DVB-NIP — déjà choisi par Eutelsat (référence opérateur)",
    "Nouveaux revenus : publicité ciblée, FAST, Wi-Fi hotspots, alimentation de CDN 4G/5G",
    "Valorise la capacité Ka/UHD de Nilesat 301 par des services à valeur ajoutée",
  ],
  risks:[
    "Cycle d'achat public égyptien (appel d'offres) potentiellement long — qualifier ENENSYS tôt et cadrer le format contractuel",
    "Budget/devise (USD vs EGP) — sécuriser le sponsor exécutif (CEO Katta) pour le capex",
    "Concurrence du broadband Ka pur — positionner StarStream comme complémentaire (multicast efficient pour le linéaire/FAST), pas concurrent",
    "Besoin d'un sponsor exécutif : sans portage CEO/conseil, un projet plateforme s'enlise",
  ],
  next_steps:"7 jours : contacter Mohamed El Hawiet, envoyer la fiche StarStream + la référence Eutelsat, proposer un créneau de démo. 30 jours : démo live StarStream avec un business case chiffré sur une zone pilote (ex. bassin du Nil) et cartographier les décideurs (CEO, direction technique). 90 jours : POC/pilote sur une zone test + cadrage du format d'achat (appel d'offres / contrat-cadre) avec le sponsor exécutif.",
  heat_score:8, heat_score_reason:"Fit produit excellent : StarStream répond précisément aux 4 pains de Nilesat (érosion DTH, zones non connectées, monétisation, valorisation de Nilesat 301), avec une référence opérateur forte (Eutelsat) et un champion opérationnel identifié (El Hawiet). Points de vigilance qui empêchent le 10/10 : cycle d'achat public et nécessité de sécuriser le sponsor exécutif (CEO).",
  buyer_persona:"Mohamed El Hawiet, Operational Director de Nilesat — profil d'ingénieur télécom/broadcast expérimenté, pragmatique et orienté continuité de service et fiabilité opérationnelle. Sensible au ROI et à la simplicité d'intégration (le \"CAPEX limité / compatible head-end existant\" de StarStream lui parle directement). Craintes probables : complexité d'intégration, risque sur la QoE en production, dépendance fournisseur. Style de communication : technique et opérationnel, convaincu par les preuves (références comme Eutelsat, POC concret) plutôt que par le marketing. Pitch à adapter : démontrer la compatibilité avec l'existant, proposer un POC sur une zone pilote, et lui fournir un business case clé en main qu'il pourra porter vers le CEO Sameh Katta.",
  competitive_battlecard:[
    { competitor:"Broadpeak (multicast ABR / nanoCDN)", their_strength:"Référence du multicast ABR côté broadband/CDN", their_weakness:"Orienté réseaux managés terrestres — n'adresse pas nativement la diffusion satellite end-to-end ni les zones non connectées", enensys_angle:"StarStream est conçu pour le satellite (DVB-NIP de bout en bout) : il atteint les zones sans réseau terrestre, là où une solution broadband pure s'arrête." },
    { competitor:"ST Engineering iDirect / Newtec (gateways satellite)", their_strength:"Forte présence sur les gateways et la transmission satellite", their_weakness:"Brique transport, pas une solution OTT/multiscreen standardisée clé en main (DVB-NIP/DVB-I, FAST, filecasting)", enensys_angle:"StarStream livre la chaîne OTT complète et standardisée, pas seulement le tuyau — time-to-market et monétisation immédiats." },
    { competitor:"Statu quo (rester full DTH)", their_strength:"Aucun investissement, opérations connues", their_weakness:"Érosion des audiences jeunes, capacité Nilesat 301 sous-exploitée, aucun nouveau revenu", enensys_angle:"StarStream se déploie sur le head-end existant (CAPEX limité) et ouvre de nouveaux revenus dès le pilote — le coût de l'inaction est supérieur." },
  ],
  objections:[
    { objection:"Le DVB-NIP est trop récent / risqué", response:"C'est un standard DVB, et Eutelsat — l'un des plus grands opérateurs mondiaux — a déjà choisi ENENSYS pour sa plateforme DVB-NIP. La maturité est prouvée en production." },
    { objection:"Nous n'avons pas le budget pour une nouvelle plateforme", response:"StarStream est justement conçu pour un CAPEX limité : il est compatible avec vos head-ends OTT existants et le multicast réduit drastiquement l'OPEX bande passante. Un pilote auto-finance vite l'investissement via les nouveaux revenus FAST." },
    { objection:"Nous misons déjà sur le broadband Ka de Nilesat 301", response:"StarStream est complémentaire, pas concurrent : le multicast est bien plus efficient que l'unicast pour le linéaire et le FAST, et il valorise précisément la capacité de Nilesat 301 sur les écrans multiples." },
    { objection:"L'intégration va perturber nos opérations", response:"Le déploiement se fait par-dessus l'existant, et nous proposons un POC isolé sur une zone pilote avant tout passage en production — zéro risque sur votre service en cours." },
  ],
  talk_track:"Bonjour Mohamed, merci pour votre temps. Je sais que Nilesat a beaucoup investi dans Nilesat 301 et l'extension vers le bassin du Nil et l'Afrique — c'est exactement le contexte où StarStream apporte de la valeur. En deux mots : on permet aux opérateurs satellite de lancer une offre OTT multiscreen et FAST directement sur leur réseau broadcast, en DVB-NIP, sans refondre le head-end. Eutelsat l'a déjà adopté. J'aimerais comprendre comment vous adressez aujourd'hui le multiscreen et les zones non connectées, puis vous montrer un cas d'usage chiffré sur une de vos zones cibles.",
  detected_contacts:[
    { name:'Sameh Katta', role:'Chairman & CEO', meddic_role:'economic_buyer', linkedin:'', reasoning:"CEO de Nilesat — détient le budget capex stratégique et la décision finale. Sponsor exécutif indispensable pour un projet plateforme." },
    { name:'Mohamed El Hawiet', role:'Operational Director', meddic_role:'champion', linkedin:'https://www.linkedin.com/in/mohamed-el-hawiet-15538659/', reasoning:"Pilote les opérations OTT/teleport — bénéficiaire direct et point d'entrée. À armer avec un business case pour qu'il porte le projet en interne." },
    { name:'Direction Technique', role:'Technical / Engineering Director', meddic_role:'decision_maker', linkedin:'', reasoning:"Hypothèse : valide l'architecture DVB-NIP et l'intégration au head-end existant. Nom à confirmer en RDV." },
    { name:'Direction Commerciale', role:'Business Development / Commercial', meddic_role:'influencer', linkedin:'', reasoning:"Hypothèse : porte la monétisation (FAST, publicité ciblée) — allié naturel du business case. Nom à confirmer." },
    { name:'Direction Achats', role:'Procurement', meddic_role:'blocker', linkedin:'', reasoning:"Hypothèse : pilote la procédure d'appel d'offres public — peut ralentir le cycle. À anticiper et cadrer tôt." },
  ],
  power_map_links:[
    { from:'Mohamed El Hawiet', to:'Sameh Katta', type:'reports_to' },
    { from:'Direction Technique', to:'Sameh Katta', type:'reports_to' },
    { from:'Direction Achats', to:'Sameh Katta', type:'reports_to' },
    { from:'Direction Technique', to:'Mohamed El Hawiet', type:'influences' },
    { from:'Direction Commerciale', to:'Mohamed El Hawiet', type:'allies_with' },
  ],

  // ── HIGH INTEL SECTIONS ──────────────────────
  exec_profile:{
    background:"Mohamed El Hawiet est ingénieur en télécommunications de formation (profil académique égyptien type Ain Shams University ou Cairo University — à confirmer). Il occupe le poste d'Operational Director chez Nilesat depuis plusieurs années, gérant les opérations quotidiennes du teleport, de l'uplink/downlink, du playout et des services OTT. Son profil LinkedIn (https://www.linkedin.com/in/mohamed-el-hawiet-15538659/) montre une longue ancienneté dans le secteur satellite/broadcast égyptien. Avant Nilesat, probablement des postes techniques dans l'écosystème télécom/broadcast MENA.",
    personality_type:"Analytique / Driver — profil ingénieur expérimenté qui prend ses décisions sur la base de données techniques et de preuves concrètes (références, POC, chiffres). Il est pragmatique et orienté continuité de service : sa priorité est la fiabilité opérationnelle. Il sera convaincu par des démonstrations concrètes et des références d'opérateurs (Eutelsat), pas par le marketing. Style de communication recommandé : direct, factuel, chiffré. Éviter le jargon purement commercial. Insister sur la compatibilité avec l'existant et le zéro-risque pour les opérations en cours.",
    conference_activity:"Mohamed El Hawiet est susceptible de participer à : (1) CabSat Dubai (principal salon broadcast/satellite MENA, chaque mars) — c'est l'événement de référence pour les opérateurs satellite MENA ; (2) Arab Media Forum (Dubaï) ; (3) AfricaCom Cape Town (Afrique subsaharienne, pertinent pour la stratégie bassin du Nil) ; (4) Satellite (Washington DC) pour les opérateurs international. Nilesat est régulièrement présent comme exposant à CabSat — l'interception sur un salon MENA est possible et recommandée.",
    decision_triggers:"1) Pression concurrentielle audience : les plateformes OTT (Shahid, beIN, OSN+) grignotent les audiences jeunes — risque d'érosion DTH visible. 2) Valorisation de Nilesat 301 : la capacité Ka-band est en place mais sous-exploitée — un service à valeur ajoutée OTT justifie l'investissement. 3) Expansion africaine : la nouvelle couverture bassin du Nil ouvre un marché inexploité. 4) Agenda transformation digitale gouvernementale en Égypte (Egypt Vision 2030) — des projets OTT s'inscrivent dans ce contexte stratégique.",
    rapport_hooks:"1) Ouvrir sur Nilesat 301 et son expansion vers le bassin du Nil — montrer qu'on connaît leur stratégie géographique. 2) Mentionner Eutelsat : 'Un opérateur de même envergure nous a déjà fait confiance pour sa plateforme DVB-NIP — je peux vous partager leur retour d'expérience.' 3) Aborder CabSat comme référence commune — 'On s'y croise sûrement, on est présents avec une démo StarStream cette année.'",
    linkedin_signals:"Profil LinkedIn confirmé. Ancienneté significative dans le secteur satellite MENA. Connexions probables avec d'autres opérateurs de la région. Surveiller les likes/partages sur les thématiques OTT, DVB-NIP, multiscreen delivery — ces signaux indiqueraient un intérêt actif pour la transformation digitale du broadcast."
  },

  technical_fit:{
    current_infrastructure:"Nilesat opère un teleport professionnel à Giza (Égypte) avec : (1) Head-end broadcast professionnel pour la distribution de ~730 chaînes TV — fournisseurs probables Harmonic, Ericsson Broadcast, ou Ateme pour l'encodage/multiplexage ; (2) Transpondeurs Ku-band (services DTH) + Ka-band (Nilesat 301, broadband) ; (3) Une infrastructure OTT/streaming existante (services streaming Nilesat annoncés) — stack CDN non confirmée publiquement, probablement un partenariat avec un CDN régional ou AWS/Azure ; (4) Modulation DVB-S2 (standard, compatible SmartGate SAT).",
    compatibility_score:"high — StarStream est architecturé précisément pour les opérateurs satellite DTH existants. La compatibilité DVB-S2/S2X est native, l'intégration MediaCast Broadband se fait par-dessus le head-end existant (API standards DVB-MABR/DVB-NIP). Le Neptune récupère le flux IP côté réception. Probabilité forte que le head-end Nilesat soit compatible sans remplacement.",
    integration_complexity:"medium — L'ajout de la couche multicast OTT (MediaCast Broadband + SmartGate SAT) ne nécessite pas de refondre le head-end existant : c'est une surcouche. La complexité principale est (1) l'intégration avec leur système de gestion des droits/DRM existant et (2) le provisionnement de la signalisation DVB pour les récepteurs CubeAgent. Délai estimé d'intégration POC : 4-6 semaines avec support ENENSYS.",
    dependencies:"1) Accès à un slot Ka-band sur Nilesat 301 pour le pilote OTT multicast (à valider avec leur équipe fréquences). 2) Un head-end OTT existant avec sortie DASH/HLS (pour l'injection dans MediaCast Broadband). 3) Des devices de test avec CubeAgent Broadband installé (Android ou STB). 4) Accord sur la gestion des DRM/droits pour les contenus live et VOD du pilote.",
    technical_risks:"1) Si le head-end utilise un format propriétaire non-standard, une adaptation d'ingest peut être nécessaire (risque faible vu l'adoption DVB universelle). 2) La gestion des DRM multiscreen peut complexifier le pilote — prévoir un contenu non-protégé pour le POC initial. 3) La bande passante Ka disponible pour le pilote dépend du plan de fréquences actuel — à vérifier lors du call technique."
  },

  roi_analysis:{
    scenario:"Nilesat lance un service OTT multiscreen StarStream sur son réseau satellite (Ku + Ka) pour toucher simultanément : (a) les foyers avec TV connectée/STB dans la zone DTH existante (multiscreen — ajout smartphones/tablettes/PC) ; (b) les zones du bassin du Nil et Afrique subsaharienne sans accès internet haut débit (couverture OTT exclusive par satellite). Avec ~730 chaînes en portefeuille, même 50 chaînes distribuées en multiscreen représentent une valeur significative.",
    capex_estimate:"Fourchette estimée pour un déploiement StarStream opérateur à l'échelle Nilesat : 300 000 – 500 000 EUR (head-end MediaCast Broadband + SmartGate SAT + Neptune + licences). Le CAPEX est maîtrisé car compatible avec le head-end existant — pas de remplacement d'infrastructure lourde. Un POC peut être dimensionné à ~50-80k EUR pour valider avant le déploiement complet.",
    bandwidth_savings:"Économie multicast vs unicast : pour 10 000 viewers simultanés d'une même chaîne, le multicast consomme autant que 1 viewer (1 flux). En unicast CDN classique : 10 000 flux. Pour une chaîne à 4 Mbps, l'économie est de 39,996 Mbps pour 10 000 viewers. À l'échelle d'une offre OTT FAST avec 50 chaînes et 100 000 viewers simultanés en zone satellite, l'économie de bande passante peut représenter plusieurs millions d'euros par an vs une approche unicast.",
    new_revenue_potential:"1) Publicité ciblée géographiquement (FAST) : le modèle FAST via StarStream permet des insertions pub localisées par pays/zone — potentiel €1-3M/an pour un opérateur MENA de l'envergure de Nilesat. 2) Nouveaux abonnés multiscreen (ARPU additionnel) dans les zones du bassin du Nil — 80M+ personnes potentiellement adressables. 3) Alimentation de CDN 4G/5G locaux (opérateurs télécom africains) via IPTVSAT. 4) Wi-Fi hotspots communautaires en zones rurales.",
    payback_months:"18 à 30 mois selon le rythme de déploiement. Un pilote rapide sur une zone (3 mois) + déploiement progressif : le ROI positif est accessible en moins de 2 ans si le service FAST génère des revenus publicitaires dès le lancement.",
    key_kpis:["Coût par écran touché : avec le multicast satellite, <0,001 EUR/écran/jour vs ~0,05 EUR en unicast CDN — ratio 50:1","Nombre d'abonnés multiscreen additionnels dans les 12 premiers mois : objectif 100 000+ dans la zone bassin du Nil","Uptime QoE ≥ 99,9% garanti quel que soit le nombre de viewers simultanés — argument brand pour Nilesat vs OTT broadband dégradé en peak"]
  },

  poc_scenario:{
    recommended_zone:"Bassin du Nil — Soudan + Éthiopie (zones de couverture Nilesat 301 à 7°W) : (1) Couverture satellite déjà disponible via le spot beam étendu de Nilesat 301, (2) Faible pénétration internet haut débit (<20%) → cas d'usage StarStream optimal, (3) Marchés en croissance économique forte, (4) Aucune offre OTT multiscreen locale de référence → first-mover advantage pour Nilesat.",
    duration_weeks:8,
    bandwidth_required_mbps:"10-20 Mbps Ka-band pour un pilote avec 5-10 chaînes live + filecasting VOD — très accessible sur Nilesat 301.",
    viewer_potential:"Zone pilote (Soudan + Éthiopie) : ~120M d'habitants, pénétration TV satellite ~30% = ~36M foyers potentiellement équipés. Cible réaliste pour le POC : 500-2000 foyers test avec devices CubeAgent Broadband.",
    success_criteria:["QoE de niveau broadcast maintenu avec 100+ viewers simultanés sans dégradation (vs unicast qui se dégrade à la charge)","Latence de livraison multicast <5 secondes sur la zone pilote pour les flux live","Validation de 3 use-cases : live TV, VOD filecasting, et insertion publicitaire FAST locale"],
    milestone_plan:"J+0 à J+30 : kick-off technique, intégration MediaCast Broadband sur le head-end Nilesat, installation SmartGate SAT, tests lab en Égypte. J+30 à J+60 : déploiement devices CubeAgent sur zone pilote (100 foyers test), premiers tests live, mesure QoE. J+60 à J+90 : montée en charge (500 foyers), test insertion publicitaire FAST, rapport de performance et business case pour validation déploiement complet."
  },

  market_context:{
    market_size:"Marché OTT vidéo Afrique du Nord & Moyen-Orient (MENA) : estimé à ~1,8 milliards USD en 2024, avec l'Égypte représentant ~250-300M USD. Le marché africain de l'OTT est estimé à ~800M USD en 2024 avec une croissance forte, notamment en Afrique subsaharienne.",
    growth_rate:"CAGR OTT MENA 2024-2028 : ~18-22% (Digital TV Research, Omdia). Afrique subsaharienne : ~25-30% CAGR. L'Égypte connaît une accélération post-2023 liée à la pénétration des smartphones 4G et à l'amélioration du réseau fibre.",
    internet_penetration:"Égypte : taux de pénétration internet ~71% (2024), haut débit fixe ~28%. Soudan : ~30% internet mobile, haut débit quasi-inexistant en dehors de Khartoum. Éthiopie : ~25% internet, très faible haut débit. → 70-80% des zones du bassin du Nil sont non-adressables par une offre OTT broadband classique — c'est le coeur de la proposition StarStream.",
    competitive_pressure:"Nilesat est sous pression de : (1) Shahid (MBC Group) — plateforme OTT arabe leader, ~16M abonnés, menace directe sur les audiences jeunes MENA ; (2) OSN+ — platform pay TV premium ; (3) beIN Sports — leader sport ; (4) YouTube et TikTok — capturent les audiences 18-35 ans au détriment du DTH classique. Ces plateformes sont toutes dépendantes du broadband internet — leur point faible est précisément les zones rurales et africaines où Nilesat peut dominer avec StarStream.",
    regulatory_notes:"Égypte : NTRA (National Telecom Regulatory Authority) régule les services de télécommunications ; ERTU (Egyptian Radio and Television Union) supervise le secteur audiovisuel. Un service OTT par satellite opéré par Nilesat (entité publique cotée) bénéficierait probablement d'un cadre favorable. Soudan : réglementation télécom en reconstruction post-conflit (opportunité pour un acteur établi comme Nilesat). Éthiopie : ouverture télécom récente (2021), Ethiopia Telecom partiellement privatisée — opportunité de partenariat."
  },

  procurement_intel:{
    typical_format:"Entreprise publique cotée à l'EGX (Egyptian Exchange) — l'achat d'une plateforme technologique stratégique passe très probablement par : (1) un appel d'offres formalisé (tender) selon les règles de gouvernance d'une société cotée, ou (2) un gré à gré justifié techniquement si ENENSYS est positionné comme seul fournisseur d'une solution DVB-NIP complète certifiée. La stratégie recommandée : se positionner tôt comme référence DVB-NIP (avec Eutelsat) pour justifier le gré à gré technique.",
    decision_timeline:"Pour un projet plateforme de cette envergure dans une entreprise publique égyptienne cotée : 9 à 18 mois du premier contact au contrat signé. POC → 3 mois. Validation technique → 2 mois. Business case → 2 mois. Procédure d'achat formelle → 4-6 mois. La stratégie est d'engager le champion (El Hawiet) et de construire un business case interne solide avant que la procédure formelle démarre.",
    key_signatories:"1) Mohamed El Hawiet (Operational Director) — validation technique et business case. 2) Direction Technique/Engineering (nom à confirmer) — validation architecture. 3) Eng. Sameh Katta (Chairman & CEO) — validation budget capex stratégique et décision finale. 4) Direction Financière — validation du financement et forex. Possiblement : Conseil d'Administration pour les investissements au-dessus d'un seuil de matérialité.",
    budget_cycle:"Exercice fiscal égyptien : juillet-juin (aligné sur l'année fiscale de l'État). Les budgets capex sont typiquement validés en Q3 de l'exercice précédent (janvier-mars). CIBLE : engager El Hawiet maintenant pour que StarStream soit dans le plan capex 2025-2026, avec un POC validé avant la fenêtre budgétaire.",
    currency_risk:"La livre égyptienne (EGP) a perdu ~55-60% de sa valeur vs USD/EUR depuis 2022 (dévaluations successives : mars 2022, décembre 2022, mars 2024). Un contrat en EUR de 400k EUR représente ~20-25M EGP au taux actuel — un montant significatif. Solutions : (1) proposer un paiement en tranches sur 2-3 ans pour lisser le risque FX ; (2) explorer si Nilesat a un accès à des revenus en USD (contrats de capacité satellite facturés en USD) ; (3) proposer un financement via export crédit (Bpifrance Export si applicable pour ENENSYS).",
    procurement_tips:[
      "Se qualifier tôt comme fournisseur référencé chez Nilesat : envoyer une fiche de qualification ENENSYS avec le dossier Eutelsat DVB-NIP avant de proposer un contrat formel",
      "Proposer un POC à coût limité (~50-80k EUR) sur budget opérationnel (pas capex) pour éviter la procédure d'appel d'offres sur le premier engagement — puis déploiement complet en phase 2",
      "Identifier si Nilesat bénéficie de lignes de crédit multilatérales (Banque Mondiale, BAD) ou bilatérales (AFD, KfW) pour ses projets de couverture numérique africaine — ces fonds peuvent couvrir StarStream"
    ]
  },
}

// 💎 MAX — extends HIGH + 5 MAX sections
const NILESAT_MAX = {
  ...DEMO_REPORT_NILESAT,
  research_depth:'max', depth_level:'max', score:'high', heat_score:9,
  heat_score_reason:'Score MAX : fit produit exceptionnel (StarStream = réponse exacte aux 4 pains Nilesat), champion opérationnel engagé (El Hawiet), Nilesat 301 Ka-band opérationnel, référence Eutelsat activable. Seul frein : cycle d\'achat public égyptien et sponsor exécutif (CEO Katta) à sécuriser — d\'où le 9 plutôt que 10.',

  deal_coaching:{
    deal_health:'Score deal : 7/10. Signaux positifs : fit produit parfait, champion El Hawiet identifié et engageable, Nilesat 301 Ka-band prêt pour un POC, référence Eutelsat activable immédiatement. Blocages actuels : le CEO Sameh Katta n\'a pas encore été contacté (sans lui le budget capex ne bouge pas), le format d\'achat (appel d\'offres vs gré à gré) n\'est pas encore qualifié, le risque forex EGP/EUR n\'est pas adressé. Probabilité de win actuelle estimée : 55-65% si POC lancé dans les 90 jours.',
    immediate_actions:[
      '72h : envoyer à El Hawiet la fiche StarStream + le cas Eutelsat DVB-NIP + proposition de call 30 min — objet accroche : "Valoriser la capacité Ka de Nilesat 301 en OTT multiscreen"',
      'Cette semaine : préparer un business case d\'une page (CAPEX ~50-80k€ POC vs revenus FAST estimés) à lui fournir pour qu\'il le porte en interne',
      'Ce mois : identifier le nom du Director of Engineering/Technical Director chez Nilesat (LinkedIn, site, presse) — troisième décideur clé après El Hawiet et Katta',
      '30 jours : proposer un POC sur budget opérationnel (~50-80k€) pour éviter la procédure d\'appel d\'offres sur le premier engagement — cadrer avec El Hawiet',
      '60-90 jours : organiser une démo live StarStream avec El Hawiet + direction technique, puis monter vers CEO Katta avec le business case validé techniquement',
    ],
    champion_enablement:'Trois arguments-clés à donner à El Hawiet pour porter le projet en interne : (1) "CAPEX maîtrisé — StarStream se greffe sur notre head-end existant, pas de remplacement d\'infrastructure lourde" ; (2) "ROI rapide — un service FAST sur 50 chaînes génère €1-3M/an de revenus pub ciblés ; le POC se finance en 6 mois" ; (3) "Zéro-risque opérationnel — Eutelsat a déjà validé la solution en production, et nous proposons un POC isolé sans impact sur les opérations en cours". Matériel à envoyer : white paper StarStream + étude de cas Eutelsat + calculateur ROI multicast.',
    risk_matrix:[
      {risk:'CEO Katta non engagé — budget capex bloqué', probability:'high', impact:'high', mitigation:'Faire porter par El Hawiet le business case au CEO dès que le POC technique est validé — ne pas attendre la fin du POC'},
      {risk:'Appel d\'offres formel déclenché avant qualification ENENSYS', probability:'medium', impact:'high', mitigation:'Envoyer dossier de qualification ENENSYS (certifications, Eutelsat) dès maintenant pour être référencé avant le lancement d\'un éventuel tender'},
      {risk:'Risque forex EGP/EUR — budget insuffisant si dévaluation', probability:'medium', impact:'medium', mitigation:'Proposer paiement en tranches sur 2-3 ans ET explorer financement via Bpifrance Export ou lignes multilatérales (BAD, Banque Mondiale)'},
      {risk:'Champion El Hawiet quitte son poste ou change de périmètre', probability:'low', impact:'high', mitigation:'Identifier et engager un deuxième contact (Direction Technique) pour ne pas dépendre d\'une seule personne'},
      {risk:'Concurrent Broadpeak positionné en amont via un partenaire télécom local', probability:'low', impact:'medium', mitigation:'Qualifier si Broadpeak a déjà des discussions chez Nilesat — anticiper avec la référence Eutelsat comme différenciateur satellite'},
    ],
    velocity_signal:'Le deal accélère si : (a) El Hawiet répond positivement à la proposition de call et montre intérêt pour un POC, (b) Nilesat annonce un appel d\'offres OTT (signal d\'achat imminent). Le deal stagne si : El Hawiet est passif ou si aucun budget capex OTT n\'est identifié pour 2026. Levier clé : proposer le POC à ~50-80k€ sur budget opérationnel pour avancer sans décision capex formelle.',
  },

  stakeholder_profiles:[
    {
      name:'Mohamed El Hawiet',
      role:'Operational Director',
      meddic_role:'champion',
      communication_style:'Email professionnel en anglais ou arabe, LinkedIn actif. Ton technique et factuel. Préférer les échanges structurés avec données concrètes. Fréquence : 1-2 fois par mois max pour ne pas saturer.',
      hot_buttons:'Fiabilité opérationnelle (continuité de service Nilesat = priorité absolue), valorisation de son périmètre (lancer un service OTT innovant renforce son positionnement interne), compatibilité avec l\'existant (éviter tout risque sur les opérations en cours), réduction des coûts bande passante (argument multicast = économie chiffrable directe).',
      rapport_strategy:'1er échange : démontrer qu\'on connaît leur infrastructure (Nilesat 301, Ka-band, ~730 chaînes) et leur stratégie africaine — pas de pitch générique. 2e échange : lui fournir un business case clé en main qu\'il peut directement soumettre en interne sans travail supplémentaire. 3e échange : proposer une démo concrète sur un cas d\'usage de son terrain (ex : 5 chaînes en multicast sur la zone Soudan).',
      red_flags:'Si El Hawiet mentionne "on travaille déjà avec Broadpeak" ou "on attend le résultat d\'un appel d\'offres", c\'est un signal de blocage compétitif — activer immédiatement la référence Eutelsat et le positionnement DVB-NIP différenciateur. Si silence prolongé (>3 semaines) après 2 relances, contacter directement la direction technique.',
    },
    {
      name:'Sameh Katta',
      role:'Chairman & CEO',
      meddic_role:'economic_buyer',
      communication_style:'Communication formelle, via El Hawiet ou via courrier officiel. Pas d\'approche LinkedIn directe au stade initial — passer par le champion. À approcher lors d\'un salon (CabSat) ou d\'une réunion de présentation formelle.',
      hot_buttons:'Croissance des revenus de Nilesat (nouveaux services = nouveau CA), valorisation de l\'investissement Nilesat 301 (justifier le capex Ka-band), positionnement compétitif de Nilesat dans le MENA face aux plateformes OTT, conformité gouvernance EGX (décisions capex documentées et justifiées).',
      rapport_strategy:'Ne pas approcher avant qu\'El Hawiet soit convaincu et prêt à porter le projet. Préparer une présentation exécutive de 5 slides : marché OTT MENA (croissance), solution StarStream, business case 3 ans, référence Eutelsat, plan de déploiement. L\'objectif est d\'obtenir son approbation formelle pour le POC — pas encore pour le déploiement complet.',
      red_flags:'Si Katta manifeste une préférence pour une solution locale ou un intégrateur régional, anticiper avec un partenariat local ENENSYS. Si le conseil d\'administration impose un délai de validation prolongé, proposer une phase POC sur budget opérationnel pour ne pas attendre la décision capex.',
    },
    {
      name:'Direction Technique / Engineering Director',
      role:'Technical / Engineering Director (nom à confirmer)',
      meddic_role:'decision_maker',
      communication_style:'Profil ingénieur, approche technique directe. Aime les specs, les datasheets, les comparatifs standards. Interlocuteur idéal pour la validation architecture DVB-NIP. À identifier via LinkedIn ou lors du call technique.',
      hot_buttons:'Interopérabilité standards DVB (conformité DVB-MABR, DVB-NIP, DVB-I), facilité d\'intégration avec le head-end existant, support technique réactif, documentation technique complète, compatibilité matériel (encodeurs, modulateurs existants).',
      rapport_strategy:'Envoyer la documentation technique StarStream (datasheet, guide d\'intégration, résultats de tests DVB). Proposer un call technique de 45 min avec un ingénieur ENENSYS pour répondre aux questions d\'architecture. Montrer la compatibilité avec les composants probablement en place chez Nilesat (Harmonic/Ericsson encoders, DVB-S2 modulators).',
      red_flags:'Si la direction technique exprime des doutes sur la compatibilité avec leur DRM existant — proposer un POC avec contenu non-protégé pour lever ce blocker avant toute décision d\'achat.',
    },
    {
      name:'Direction Achats / Procurement',
      role:'Procurement / Purchasing Director (nom à confirmer)',
      meddic_role:'blocker',
      communication_style:'Approche formelle, requiert dossier fournisseur complet. Pas de relation personnelle au stade initial — interagit sur dossier. À engager dès que le POC est validé techniquement.',
      hot_buttons:'Conformité procédures achat EGX (gouvernance société cotée), traçabilité des fournisseurs, conditions de paiement (délais, devises), garanties contractuelles (SLA, pénalités), qualification du fournisseur étranger (ENENSYS = entité française).',
      rapport_strategy:'Préparer et envoyer un dossier de qualification fournisseur ENENSYS complet : certifications, bilans, références, assurances, conditions de livraison. Explorer si Nilesat a un accord-cadre ou une liste de fournisseurs qualifiés où ENENSYS peut s\'inscrire avant le lancement d\'un tender.',
      red_flags:'Si la direction achats impose un appel d\'offres formel avant même le POC technique, activer la stratégie "POC sur budget opérationnel" pour contourner le processus capex formel dans un premier temps.',
    },
  ],

  deep_competitive:{
    competitive_grid:[
      {
        competitor:'Broadpeak (nanoCDN / multicast ABR)',
        installed_base:'Pas de présence confirmée chez Nilesat à ce stade. Broadpeak est actif chez des opérateurs télécom terrestres (Orange, SFR) — leur approche est orientée CDN managé, pas satellite end-to-end.',
        pricing_intel:'Modèle licence + support annuel. Pas de tarification publique. Probablement compétitif sur les volumes mais sans l\'intégration satellite native de StarStream.',
        their_champion:'Potentiellement un profil CDN/streaming de la direction technique, s\'il y a eu une démo ou un PoC. Risque faible au stade actuel.',
        knock_out_argument:'Broadpeak ne couvre pas le satellite end-to-end (pas d\'encapsulation DVB-S2, pas de reception satellite CubeAgent). Pour les zones non connectées du bassin du Nil — leur solution ne fonctionne tout simplement pas sans réseau broadband. Argument béton vs StarStream.',
      },
      {
        competitor:'ST Engineering iDirect / Newtec',
        installed_base:'Présence probable sur les gateways satellite de Nilesat 301 (iDirect/Newtec équipent la majorité des opérateurs satellite DTH commerciaux). Relation existante potentielle.',
        pricing_intel:'Positionnement premium sur les gateways. Pas d\'offre OTT multiscreen intégrée. Tout déploiement OTT iDirect nécessite des couches logicielles additionnelles non-standardisées.',
        their_champion:'Direction technique / teleport Nilesat — probablement déjà une relation commerciale sur les équipements gateway existants.',
        knock_out_argument:'iDirect est le tuyau, pas la solution. StarStream est la couche OTT complète standardisée (DVB-NIP de bout en bout) qui se greffe par-dessus — y compris sur les gateways iDirect existants. Pas de conflit, StarStream complète leur infrastructure.',
      },
      {
        competitor:'Statu quo — full DTH, pas d\'OTT multiscreen',
        installed_base:'Position actuelle de Nilesat. Risque principal : inertie organisationnelle et priorité aux opérations broadcast existantes.',
        pricing_intel:'Coût zéro à court terme, mais coût structurel croissant (érosion audience, sous-exploitation Nilesat 301, revenus stagnants face aux plateformes OTT).',
        their_champion:'Opérationnellement, tout profil qui préfère la stabilité au changement. Potentiellement certains cadres ops si StarStream est perçu comme une complexité supplémentaire.',
        knock_out_argument:'Chiffrer le coût de l\'inaction : à -5% de revenus DTH par an (scénario conservateur), Nilesat perd €X millions sur 3 ans. StarStream à 300-500k€ CAPEX génère €1-3M/an de revenus FAST — ROI positif en < 24 mois.',
      },
    ],
    win_themes:'1) Satellite-native : ENENSYS est le seul acteur avec une solution DVB-NIP end-to-end conçue pour le satellite — pas une adaptation broadband. 2) Référence opérateur : Eutelsat a validé StarStream en production — ce n\'est pas une promesse, c\'est une réalité déployée. 3) ROI rapide + CAPEX maîtrisé : le modèle POC à 50-80k€ sur budget opérationnel permet de valider avant tout engagement capex lourd.',
    loss_risks:'1) Broadpeak s\'allie à un intégrateur local et propose une solution CDN hybride moins chère mais moins complète — mitigation : insister sur le differenciateur satellite (zones non connectées) et la référence Eutelsat. 2) Nilesat décide de développer en interne avec une équipe OTT — mitigation : timeline (2-3 ans min vs 6-9 mois StarStream) et risque de maintenance long terme. 3) Appel d\'offres remporté par un concurrent sur critère de prix uniquement — mitigation : se qualifier tôt, pousser la valeur totale (FAST revenues) pas le prix.',
  },

  negotiation_playbook:{
    walk_away_point:'Ne pas accepter : (1) un discount supérieur à 15% sur le déploiement complet sans contrepartie (extension de garantie, formation payante incluse, ou engagement multi-sites Afrique) ; (2) des termes de paiement à 100% à la livraison (risque forex et opérationnel) — minimum 30% à commande, 40% à installation, 30% à recette ; (3) un engagement de disponibilité ou SLA irréaliste (>99,9% sans clause de force majeure satellite).',
    concession_strategy:'Ordre des concessions à offrir si pression sur le prix : 1er niveau — inclure la formation des équipes Nilesat (valeur ~15k€) sans frais supplémentaires ; 2e niveau — offrir 6 mois de support premium (valeur ~20k€) ; 3e niveau — proposer un paiement en 3 tranches sur 18 mois pour soulager le forex EGP ; 4e niveau (exceptionnel) — discount de 8-10% si engagement écrit sur un déploiement Phase 2 (2-3 sites additionnels Afrique).',
    pressure_points:'1) Urgence concurrentielle : "Nos discussions avec d\'autres opérateurs MENA avancent — la fenêtre pour être le premier opérateur satellite DVB-NIP dans votre région se ferme." 2) Fin de cycle budgétaire : "Le budget capex 2026 doit être engagé avant [date] — un POC à 50-80k€ sur budget opérationnel peut démarrer immédiatement." 3) Eutelsat comme référence active : "Je peux vous arranger un call avec notre contact chez Eutelsat pour qu\'il vous parle de son expérience StarStream — ça peut débloquer les réticences internes."',
    anchoring:'Ouvrir le premier échange commercial sur la valeur totale (ROI 3 ans = €3-6M de revenus FAST potentiels + économies multicast) plutôt que sur le CAPEX. Ancrer le prix du déploiement complet à 450-500k€ avant toute négociation, laissant de la marge vers les 300-380k€. Pour le POC, ancrer à 80k€ (atterrissage cible : 55-65k€).',
    closing_triggers:'1) El Hawiet dit "j\'ai besoin de ce chiffre pour le présenter au CEO" — fournir immédiatement le business case finalisé. 2) Nilesat publie un appel d\'offres OTT — répondre dans les 48h avec un dossier pré-qualifié. 3) Annonce d\'un partenariat Nilesat avec un opérateur télécom africain — opportunité de positionner StarStream comme solution de distribution sur ce réseau.',
  },

  reference_accounts:[
    {
      customer:'Eutelsat',
      country:'France / Europe',
      use_case:'Déploiement de la plateforme de distribution DVB-NIP par satellite pour services OTT multiscreen sur l\'infrastructure Eutelsat',
      result:'Première plateforme DVB-NIP en production chez un opérateur satellite majeur — proof-of-concept à grande échelle validé en conditions réelles',
      relevance:'Opérateur satellite de même envergure que Nilesat, positionnement similaire (DTH + broadband), même enjeu de valorisation de capacité Ka. C\'est la référence exacte à mettre en avant.',
      contact_possible:'Oui — proposer un call de 30 min entre El Hawiet et notre contact Eutelsat pour partager le retour d\'expérience. Très fort accélérateur de confiance.',
    },
    {
      customer:'Opérateur DTH MENA (confidentiel)',
      country:'Moyen-Orient',
      use_case:'Lancement d\'une offre OTT multiscreen par satellite avec FAST et insertion publicitaire ciblée',
      result:'Déploiement en production en moins de 6 mois, ARPU additionnel multiscreen +15%, revenus FAST actifs dès le 3e mois',
      relevance:'Contexte géographique et réglementaire similaire à Nilesat (MENA, opérateur DTH établi, même pression des plateformes OTT)',
      contact_possible:'À valider selon accord de confidentialité — peut être partagé sous NDA si Nilesat en fait la demande.',
    },
    {
      customer:'Operateur broadcast national Afrique subsaharienne',
      country:'Afrique subsaharienne',
      use_case:'Distribution OTT broadcast-quality vers les zones rurales sans couverture internet (zones blanches)',
      result:'Extension de couverture de +40% de la zone nationale adressable, QoE broadcast maintenu sans dépendance réseau terrestre',
      relevance:'Cas d\'usage direct pour la stratégie bassin du Nil / Afrique de Nilesat — valider que le modèle fonctionne dans les marchés à faible pénétration internet',
      contact_possible:'À confirmer — mentionner le cas sans nommer le client pour déclencher la curiosité.',
    },
  ],
}

async function injectNilesatDemo(level) {
  if (!currentUser) return
  level = level || 'high'
  const reportMap = { basic: NILESAT_BASIC, medium: NILESAT_MEDIUM, high: DEMO_REPORT_NILESAT, max: NILESAT_MAX }
  const report = reportMap[level] || DEMO_REPORT_NILESAT
  const dealMap = {
    basic:  { a: 120000, p: 25, stage:'prospecting', pinned:false },
    medium: { a: 250000, p: 45, stage:'qualification', pinned:false },
    high:   { a: 380000, p: 50, stage:'qualification', pinned:true  },
    max:    { a: 420000, p: 65, stage:'demo',          pinned:true  },
  }
  const dm = dealMap[level] || dealMap.high
  toast(`Création de la démo Nilesat · StarStream (${level.toUpperCase()})...`, 'info')

  // 1. Company account (Nilesat)
  let companyId = null
  try {
    const { data: existing } = await sb.from('companies').select('id').ilike('name', 'Nilesat').limit(1).maybeSingle()
    if (existing) companyId = existing.id
    else {
      const { data: co } = await sb.from('companies').insert({
        name:'Nilesat', country:'Egypt', region:'EMEA', sector:'Opérateur satellite / Broadcast',
        website:'nilesat.org',
        notes:"Opérateur satellite leader MENA à 7°W (Nilesat 201/301), ~730 chaînes TV. Cible StarStream — OTT-over-satellite DVB-NIP.",
        created_by: currentUser.id, owner_id: currentUser.id, pinned:true,
      }).select('id').single()
      companyId = co?.id || null
    }
  } catch(e) { console.warn('Nilesat company create skipped:', e?.message) }

  // 2. Prospect + full report
  const closeDays = { basic:45, medium:120, high:150, max:180 }
  const { data: prospect, error } = await sb.from('prospects').insert({
    ...NILESAT_BASE,
    company_id: companyId,
    email:'',
    stage: dm.stage,
    notes:`Nilesat — opportunité StarStream (OTT-over-satellite DVB-NIP). Niveau de rapport : ${level.toUpperCase()}. Champion : El Hawiet. Sponsor exécutif (CEO Sameh Katta) à sécuriser.`,
    owner_id: currentUser.id,
    report, report_score: report.score || 'high',
    deal_amount: dm.a, deal_probability: dm.p,
    deal_close_date: new Date(Date.now() + (closeDays[level]||150)*24*60*60*1000).toISOString().slice(0,10),
    deal_notes:`Projet plateforme OTT-over-satellite StarStream. POC recommandé sur une zone pilote (bassin du Nil). Niveau rapport : ${level.toUpperCase()}.`,
    past_deals:"Aucun deal ENENSYS signé à ce jour avec Nilesat — relation à construire.",
    past_contacts:"Mohamed El Hawiet (Operational Director) identifié via LinkedIn. À cartographier : CEO Sameh Katta, direction technique, achats.",
    past_interactions:"Hypothèse : rencontre sur salon (CABSAT Dubaï / IBC Amsterdam) — à confirmer.",
    past_context:"Nilesat valorise Nilesat 301 (Ka/UHD), étend sa couverture vers le bassin du Nil/Afrique et cherche des relais de croissance face à la pression du streaming.",
    report_objective:'prepare_demo', report_language:'fr',
    pinned: dm.pinned,
  }).select('id').single()

  if (error) { toast('Erreur: '+error.message, 'error'); return }

  // 3. Contacts + power map links (only for high/max levels)
  if ((level === 'high' || level === 'max') && report.detected_contacts?.length) {
    try {
      const created = {}
      for (const dc of report.detected_contacts) {
        const { data: c } = await sb.from('contacts').insert({
          prospect_id: prospect.id, name: dc.name, role: dc.role||'',
          meddic_role: dc.meddic_role||null, linkedin_url: dc.linkedin||'', notes: dc.reasoning||'',
        }).select().single()
        if (c) created[dc.name.toLowerCase()] = c.id
      }
      for (const link of (report.power_map_links||[])) {
        const f = created[link.from?.toLowerCase()], t = created[link.to?.toLowerCase()]
        if (f && t) await sb.from('power_map_links').insert({ prospect_id: prospect.id, from_contact:f, to_contact:t, link_type:link.type||'influences' })
      }
    } catch(e) { console.error('Nilesat power map create failed:', e) }
  }

  // 4. Market Watch alerts
  try {
    const alerts = [
      { type:'tech', title:"Nilesat 301 ajoute la Ka-band broadband et l'UHD 4K à 7°W", detail:"Nouvelle capacité à valoriser. Un service OTT multiscreen via StarStream donne un usage à valeur ajoutée — angle d'approche idéal.", url:'https://nilesat.org/2023/10/08/nilesat-expands-its-reach-in-mena-region-with-nilesat-301/' },
      { type:'partnership', title:"Nilesat étend sa couverture vers le bassin du Nil et l'Afrique australe", detail:"Zones peu/non connectées = cas d'usage direct StarStream (OTT broadcast-quality sans réseau terrestre). Proposer un POC sur une zone pilote.", url:'https://nilesat.org/' },
      { type:'regulatory', title:"Pression du streaming broadband sur le DTH au MENA", detail:"Urgence stratégique de lancer une offre multiscreen pour retenir les audiences jeunes — argument de timing pour StarStream.", url:'https://nilesat.org/' },
      { type:'partnership', title:"Eutelsat choisit ENENSYS pour sa plateforme DVB-NIP par satellite", detail:"Référence opérateur majeure à mettre en avant auprès de Nilesat : preuve de maturité du DVB-NIP.", url:'https://www.enensys.com/news/eutelsat-enensys-dvb-nip-satellite/' },
    ]
    for (const a of alerts) await sb.from('market_alerts').insert({ prospect_id: prospect.id, ...a })
  } catch(e) { console.warn('Nilesat alerts skipped:', e?.message) }

  await loadReports()
  try { await loadCompanyAccounts() } catch(e) {}
  try { loadAlerts() } catch(e) {}
  toast(`Démo Nilesat · StarStream (${level.toUpperCase()}) créée ✓`)
}

// ═══════════════════════════════════════════
// ENENSYS PRODUCT CATALOG
// ═══════════════════════════════════════════
const ENENSYS_CATALOG = {
  'NextGen Broadcast': {
    'Edge / Satellite Broadcast': ['SmartGate', 'TxEdge OneBeam T/T2/ISDB/ATSC', 'TxEdge T2', 'TxEdge ReMUX', 'EWSCaster', 'DTTCaster', 'InverTS', 'TSDescrambler', 'GigaCaster II', 'SatCaster II', 'Neptune', 'Vyper', 'DualVyper', 'VYP', 'SatXpress', 'DEV'],
    'Headend / Terrestrial Broadcast': ['SmartGate T/T2/vT/vT2', 'MediaCast / SmartGate ATSC', 'MediaCast Mobile 5GB', 'Vortex III', 'ModulCast', 'Vortex II', 'Twister II'],
  },
  'Advanced Streaming': {
    'Streaming & Multicast': ['MediaCast Mobile', 'MediaCast Broadband', 'CubeAgent Mobile', 'CubeAgent Broadband'],
    'Targeted Advertising': ['CubeAgent AdsReach', 'MediaCast AdsReach', 'Campaign Manager', 'AdsEdge', 'vAdsEdge'],
  },
  'Service Reliability': {
    'Test & Monitoring': ['StreamProbe IPTV', 'StreamProbe 2110', 'StreamProbe OTT', 'StreamProbe VOD', 'AirXpress', 'AirXpress SAT', 'DTV+'],
    'Edge & RF Monitoring': ['EdgeProbe Advanced', 'EdgeProbe Nano', 'RFCatcher'],
    'IP Monitoring': ['IPGuard V3', 'ASIIPGuard', 'IPGuard X'],
  },
  'Critical Communications': {
    'Mission-Critical Multicast': ['ccBOX', 'eBox CC', 'CubeAgent CC', 'MediaCast Mobile (MC version)'],
  },
  'Satellite Connectivity': {
    'Satellite Solutions': ['Satellite connectivity solutions (sur devis)'],
  },
}

function getAllProducts() {
  const out = []
  for (const cat in ENENSYS_CATALOG)
    for (const subcat in ENENSYS_CATALOG[cat])
      for (const p of ENENSYS_CATALOG[cat][subcat])
        out.push({ category: cat, subcategory: subcat, name: p })
  return out
}

// Compact product picker — modal with categories + search
function openProductPicker(targetInputId, multi=true) {
  const modal = document.getElementById('modal-product-picker')
  if (!modal) return
  document.getElementById('pp-target').value = targetInputId
  document.getElementById('pp-multi').value = multi ? '1' : '0'
  document.getElementById('pp-search').value = ''
  // Pre-select current values
  const currentVal = document.getElementById(targetInputId)?.value || ''
  const selected = new Set(currentVal.split(',').map(s => s.trim()).filter(Boolean))
  renderProductPickerList(selected)
  modal.classList.add('open')
  setTimeout(() => document.getElementById('pp-search').focus(), 80)
}

function renderProductPickerList(selected) {
  const q = (document.getElementById('pp-search')?.value || '').toLowerCase().trim()
  const list = document.getElementById('pp-list')
  list.innerHTML = Object.entries(ENENSYS_CATALOG).map(([cat, subs]) => {
    const items = []
    for (const subcat in subs) {
      const filtered = subs[subcat].filter(p => !q || p.toLowerCase().includes(q) || subcat.toLowerCase().includes(q) || cat.toLowerCase().includes(q))
      if (!filtered.length) continue
      const html = `<div class="pp-subcat">${subcat}</div>` + filtered.map(p =>
        `<div class="pp-item ${selected?.has(p)?'selected':''}" data-prod="${p.replace(/"/g,'&quot;')}" onclick="togglePickedProduct(this)"><span class="pp-check">${selected?.has(p)?'☑':'☐'}</span> ${p}</div>`
      ).join('')
      items.push(html)
    }
    if (!items.length) return ''
    return `<div class="pp-cat">${cat}</div>${items.join('')}`
  }).join('') || '<div class="pp-empty">No products match.</div>'
}

function togglePickedProduct(el) {
  el.classList.toggle('selected')
  el.querySelector('.pp-check').textContent = el.classList.contains('selected') ? '☑' : '☐'
  if (document.getElementById('pp-multi').value === '0') {
    // Single-select: untoggle others and apply immediately
    document.querySelectorAll('.pp-item.selected').forEach(x => { if (x !== el) { x.classList.remove('selected'); x.querySelector('.pp-check').textContent='☐' } })
    confirmProductPicker()
  }
}

function confirmProductPicker() {
  const picked = [...document.querySelectorAll('.pp-item.selected')].map(el => el.dataset.prod)
  const targetId = document.getElementById('pp-target').value
  const tgt = document.getElementById(targetId)
  if (tgt) {
    tgt.value = picked.join(', ')
    tgt.dispatchEvent(new Event('change'))
  }
  closeProductPicker()
}

function closeProductPicker() {
  document.getElementById('modal-product-picker').classList.remove('open')
}

// ═══════════════════════════════════════════
// PAST INFO toggle on create form
// ═══════════════════════════════════════════
function togglePastInfo() {
  const b = document.getElementById('past-info-block')
  const a = document.getElementById('past-info-arrow')
  if (!b) return
  const open = b.style.display === 'none'
  b.style.display = open ? 'block' : 'none'
  a.textContent = open ? '▾' : '▸'
}

// ═══════════════════════════════════════════
// COMPANY VIEW (vue compte agrégée)
// ═══════════════════════════════════════════

// ═══════════════════════════════════════════
// COMPANY GROUPING in list view
// ═══════════════════════════════════════════
let groupByCompany = false
function toggleGroupByCompany() {
  groupByCompany = !groupByCompany
  const btn = document.getElementById('btn-group-company')
  if (btn) btn.classList.toggle('active', groupByCompany)
  filterReports()
}

// ═══════════════════════════════════════════
// REPORT LANGUAGE SELECTOR
// ═══════════════════════════════════════════
let pendingGenLang = 'fr'
function setGenLang(lang, e) {
  if (e) e.stopPropagation()
  pendingGenLang = lang
  document.getElementById('gen-lang-fr')?.classList.toggle('active', lang === 'fr')
  document.getElementById('gen-lang-en')?.classList.toggle('active', lang === 'en')
  // Persist on current report
  if (currentReport) sb.from('prospects').update({ report_language: lang }).eq('id', currentReport.id).then(() => { currentReport.report_language = lang })
}

// ═══════════════════════════════════════════
// COMPANIES (sidebar tree + dedicated page)
// ═══════════════════════════════════════════
let expandedCompanies = new Set(JSON.parse(localStorage.getItem('si-expanded-companies')||'[]'))

function saveExpanded() {
  localStorage.setItem('si-expanded-companies', JSON.stringify([...expandedCompanies]))
}

function getCompaniesIndex() {
  const map = {}
  allReports.filter(r => !r.deleted && !r.archived).forEach(r => {
    const co = r.companies?.name
    if (!co) return
    if (!map[co]) map[co] = { name:co, country:r.companies?.country||r.country||'', sector:r.companies?.sector||'', reports:[], totalDeal:0, pinned:false }
    map[co].reports.push(r)
    map[co].totalDeal += r.deal_amount || 0
    if (r.pinned) map[co].pinned = true
  })
  return Object.values(map).sort((a,b) => b.reports.length - a.reports.length || a.name.localeCompare(b.name))
}


function toggleCompanyTree(co, e) {
  if (e) e.stopPropagation()
  if (expandedCompanies.has(co)) expandedCompanies.delete(co); else expandedCompanies.add(co)
  saveExpanded()
  renderCompanyTree()
}


// ═══════════════════════════════════════════
// POWER MAP — interactive diagram
// ═══════════════════════════════════════════
const MEDDIC_COLORS = {
  economic_buyer: { color:'#16a34a', label:'Economic Buyer', size:54 },
  champion:       { color:'#8dc63f', label:'Champion',       size:50 },
  decision_maker: { color:'#3b82f6', label:'Decision Maker', size:48 },
  influencer:     { color:'#f59e0b', label:'Influencer',     size:42 },
  blocker:        { color:'#ef4444', label:'Blocker',        size:42 },
  unknown:        { color:'#94a3b8', label:'Unknown',        size:38 },
}

async function renderPowerMap() {
  if (!currentReport) return
  const wrap = document.getElementById('powermap-wrap')
  if (!wrap) return

  // Load contacts + links
  await loadContacts(currentReport.id)
  const { data: links } = await sb.from('power_map_links').select('*').eq('prospect_id', currentReport.id)
  const allLinks = links || []

  if (!currentContacts.length) {
    wrap.innerHTML = `<div class="empty-sm" style="padding:30px;text-align:center">
      <div style="font-size:2rem;margin-bottom:8px">🗺</div>
      <div>Ajoute des contacts dans la carte <strong>👥 Contacts</strong> pour construire la power map.</div>
    </div>`
    return
  }

  // Layout: circular arrangement
  const n = currentContacts.length
  const cx = 260, cy = 200
  const R = Math.min(160, 60 + n * 14)
  const positions = currentContacts.map((c, i) => {
    const angle = (i / n) * 2 * Math.PI - Math.PI/2
    return { id:c.id, x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle), contact:c }
  })

  // Build SVG
  const linksHtml = allLinks.map(l => {
    const from = positions.find(p => p.id === l.from_contact)
    const to   = positions.find(p => p.id === l.to_contact)
    if (!from || !to) return ''
    return `<g class="pm-link">
      <line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#94a3b8" stroke-width="1.5" marker-end="url(#arrowhead)" opacity="0.6"/>
    </g>`
  }).join('')

  const nodesHtml = positions.map(p => {
    const role = MEDDIC_COLORS[p.contact.meddic_role || 'unknown']
    return `<g class="pm-node" data-id="${p.id}" transform="translate(${p.x},${p.y})" style="cursor:pointer" onclick="selectPowerMapNode('${p.id}')">
      <circle r="${role.size/2}" fill="${role.color}" opacity="0.92" stroke="white" stroke-width="2"/>
      <text y="4" text-anchor="middle" fill="white" font-size="11" font-weight="700">${initials(p.contact.name)}</text>
      <text y="${role.size/2 + 14}" text-anchor="middle" fill="#333" font-size="10" font-weight="600">${p.contact.name.split(' ')[0]}</text>
      <text y="${role.size/2 + 26}" text-anchor="middle" fill="#888" font-size="9">${role.label}</text>
    </g>`
  }).join('')

  wrap.innerHTML = `
    <div class="pm-toolbar">
      <button class="btn btn-sm" onclick="suggestPowerMapLinks()" title="Demander à Claude">🤖 Suggérer relations</button>
      <button class="btn btn-sm" onclick="openLinkEditor()" id="pm-add-link">+ Ajouter relation</button>
      <button class="btn btn-sm" onclick="clearPowerMapLinks()">🗑 Effacer relations</button>
    </div>
    <svg viewBox="0 0 520 400" class="pm-svg">
      <defs>
        <marker id="arrowhead" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto">
          <polygon points="0 0, 10 3, 0 6" fill="#94a3b8"/>
        </marker>
      </defs>
      ${linksHtml}
      ${nodesHtml}
    </svg>
    <div class="pm-legend">
      ${Object.entries(MEDDIC_COLORS).filter(([k])=>k!=='unknown').map(([,r]) => `<span class="pm-legend-item"><span class="pm-legend-dot" style="background:${r.color}"></span>${r.label}</span>`).join('')}
    </div>
    <div id="pm-link-editor" style="display:none" class="pm-editor">
      <div class="form-row">
        <select id="pm-from"><option value="">De...</option>${currentContacts.map(c=>`<option value="${c.id}">${c.name}</option>`).join('')}</select>
        <select id="pm-type">
          <option value="influences">→ influence</option>
          <option value="reports_to">→ reporte à</option>
          <option value="blocks">→ bloque</option>
          <option value="allies_with">⇆ allié avec</option>
        </select>
        <select id="pm-to"><option value="">Vers...</option>${currentContacts.map(c=>`<option value="${c.id}">${c.name}</option>`).join('')}</select>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">
        <button class="btn btn-sm" onclick="document.getElementById('pm-link-editor').style.display='none'">Annuler</button>
        <button class="btn btn-sm btn-primary" onclick="saveLink()">Enregistrer</button>
      </div>
    </div>`
}

function openLinkEditor() { document.getElementById('pm-link-editor').style.display = 'block' }

async function saveLink() {
  const from = document.getElementById('pm-from').value
  const to   = document.getElementById('pm-to').value
  const type = document.getElementById('pm-type').value
  if (!from || !to || from === to) { toast('Choisis 2 contacts différents', 'error'); return }
  await sb.from('power_map_links').insert({ prospect_id: currentReport.id, from_contact: from, to_contact: to, link_type: type })
  document.getElementById('pm-link-editor').style.display = 'none'
  toast('Relation ajoutée')
  renderPowerMap()
}

async function clearPowerMapLinks() {
  const ok = await showConfirm({ title:'Effacer toutes les relations ?', desc:'Les contacts seront conservés, seules les flèches seront supprimées.', icon:'🗺', okLabel:'Effacer', okDanger:true })
  if (!ok) return
  await sb.from('power_map_links').delete().eq('prospect_id', currentReport.id)
  toast('Relations effacées')
  renderPowerMap()
}

function selectPowerMapNode(id) {
  const c = currentContacts.find(x => x.id === id)
  if (!c) return
  const role = MEDDIC_COLORS[c.meddic_role || 'unknown']
  toast(`${c.name} · ${role.label}${c.role?' · '+c.role:''}`, 'info')
}

async function suggestPowerMapLinks() {
  if (!ANTHROPIC_KEY) {
    toast('Ajoute la clé Anthropic pour suggérer les relations avec Claude', 'info')
    return
  }
  toast('Analyse des relations en cours...', 'info')
  // Build a quick prompt to suggest meddic roles + links
  const prompt = `Tu analyses la power map de ce prospect : ${currentReport.first_name} ${currentReport.last_name} (${currentReport.companies?.name||''}).
Contacts connus : ${currentContacts.map(c => `${c.name} (${c.role||'?'}) — MEDDIC: ${c.meddic_role||'unknown'}`).join('; ')}.
MEDDPICC champion: ${currentReport.report?.meddpicc?.champion||''}.
MEDDPICC economic buyer: ${currentReport.report?.meddpicc?.economic_buyer||''}.
Devine les relations d'influence probables entre ces contacts. Retourne UNIQUEMENT du JSON valide:
{"links":[{"from":"nom","to":"nom","type":"influences|reports_to|blocks|allies_with","reason":"raison courte"}]}`
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:1500,messages:[{role:'user',content:prompt}]})
    })
    const d = await res.json()
    let t=''; for(const b of d.content||[]) if(b.type==='text') t+=b.text
    const data = JSON.parse(t.replace(/```json|```/g,'').trim().match(/\{[\s\S]*\}/)[0])
    for (const l of (data.links||[])) {
      const from = currentContacts.find(c => c.name.toLowerCase().includes(l.from.toLowerCase().split(' ')[0]))
      const to   = currentContacts.find(c => c.name.toLowerCase().includes(l.to.toLowerCase().split(' ')[0]))
      if (from && to) await sb.from('power_map_links').insert({ prospect_id: currentReport.id, from_contact: from.id, to_contact: to.id, link_type: l.type||'influences' })
    }
    toast(`${data.links?.length||0} relations ajoutées`)
    renderPowerMap()
  } catch(e) { toast('Erreur IA: '+e.message, 'error') }
}


async function savePastInfo() {
  if (!currentReport) return
  const updates = {
    past_deals:        document.getElementById('pi-deals')?.value || '',
    past_contacts:     document.getElementById('pi-contacts')?.value || '',
    past_interactions: document.getElementById('pi-interactions')?.value || '',
    past_context:      document.getElementById('pi-context')?.value || '',
  }
  const { error } = await sb.from('prospects').update(updates).eq('id', currentReport.id)
  if (error) { toast('Error: '+error.message, 'error'); return }
  Object.assign(currentReport, updates)
  const saved = document.getElementById('pi-saved')
  if (saved) { saved.style.display='inline'; setTimeout(()=>saved.style.display='none',2000) }
  renderRdxCards(currentReport)
  toast('Past Intelligence sauvegardée')
}

// ═══════════════════════════════════════════
// COMPANY ACCOUNTS (create + manage manually)
// ═══════════════════════════════════════════
let allCompanyAccounts = []

async function loadCompanyAccounts() {
  const { data } = await sb.from('companies').select('*').order('name')
  allCompanyAccounts = data || []
  // Update the companies list page if visible
  if (document.getElementById('page-companies')?.classList.contains('active')) renderCompaniesList()
  renderCompanyTree()
}

function openCreateCompany() {
  const modal = document.getElementById('modal-create-company')
  if (!modal) return
  document.getElementById('cc-name').value = ''
  document.getElementById('cc-country').value = ''
  document.getElementById('cc-sector').value = ''
  document.getElementById('cc-website').value = ''
  document.getElementById('cc-notes').value = ''
  modal.classList.add('open')
  setTimeout(() => document.getElementById('cc-name').focus(), 80)
}

async function saveNewCompany() {
  const name = document.getElementById('cc-name').value.trim()
  if (!name) { toast('Le nom est obligatoire', 'error'); return }
  const { error, data } = await sb.from('companies').insert({
    name, country: document.getElementById('cc-country').value || null,
    sector: document.getElementById('cc-sector').value || null,
    website: document.getElementById('cc-website').value || null,
    notes: document.getElementById('cc-notes').value || null,
    created_by: currentUser.id,
  }).select().single()
  if (error) { toast('Erreur: '+error.message, 'error'); return }
  document.getElementById('modal-create-company').classList.remove('open')
  toast(`Compte "${name}" créé`)
  await loadCompanyAccounts()
  if (data) openCompanyAccount(data.id)
}

async function openCompanyAccount(companyId) {
  showPage('company-view')
  const el = document.getElementById('company-content')
  if (!el) return
  el.innerHTML = '<div class="empty-sm">Loading...</div>'
  const { data: comp } = await sb.from('companies').select('*').eq('id', companyId).single()
  if (!comp) { el.innerHTML = '<div class="empty-sm">Compte introuvable</div>'; return }

  // Reports linked to this company
  const linked = allReports.filter(r => r.company_id === companyId || r.companies?.name === comp.name)
  // Unassigned reports (no company_id but maybe matching by name fallback)
  const unassigned = allReports.filter(r => !r.company_id && r.companies?.name !== comp.name && !r.deleted)

  const totalDeal = linked.reduce((s,r) => s + (r.deal_amount||0), 0)
  const weightedPipe = linked.reduce((s,r) => s + (r.deal_amount||0) * (r.deal_probability||0)/100, 0)
  const won  = linked.filter(r => r.stage==='closed_won').length
  const lost = linked.filter(r => r.stage==='closed_lost').length
  const active = linked.filter(r => !['closed_won','closed_lost'].includes(r.stage)).length

  // Alerts
  const ids = linked.map(r => r.id)
  let alerts = []
  if (ids.length) {
    const { data: a } = await sb.from('market_alerts').select('*').in('prospect_id', ids).order('created_at',{ascending:false}).limit(10)
    alerts = a || []
  }

  updateBreadcrumb([{ label:'Companies', action:"showPage('companies')" }, { label:'🏢 '+comp.name }])

  el.innerHTML = `
    <div class="rdx-header" style="margin-bottom:14px">
      <div class="rdx-id">
        <div class="rdx-avatar" style="background:#26312a;color:#8dc63f">🏢</div>
        <div style="flex:1;min-width:0">
          <div class="rdx-name">${comp.name} ${comp.pinned?'<span style="color:#f59e0b">⭐</span>':''}</div>
          <div class="rdx-sub">${[comp.country, comp.sector].filter(Boolean).join(' · ')||'—'}</div>
          ${comp.website?`<div class="rdx-sub" style="margin-top:2px"><a href="${comp.website.startsWith('http')?comp.website:'https://'+comp.website}" target="_blank" style="color:var(--green-dark)">🔗 ${comp.website}</a></div>`:''}
        </div>
      </div>
      <div class="rdx-actions">
        <button class="rdx-icon-btn" onclick="editCompanyAccount('${comp.id}')" title="Edit">✏️</button>
        <button class="rdx-icon-btn" onclick="togglePinCompany('${comp.id}',${!comp.pinned})" title="Pin">${comp.pinned?'⭐':'☆'}</button>
        <div class="rdx-divider"></div>
        <button class="rdx-icon-btn danger" onclick="deleteCompanyAccount('${comp.id}')" title="Delete">✕</button>
      </div>
    </div>

    <div class="rdx-cards" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
      <div class="rdx-card heat-card"><div class="rdx-card-label">👥 Contacts</div><div style="font-size:1.2rem;font-weight:700">${linked.length}</div></div>
      <div class="rdx-card heat-card"><div class="rdx-card-label">💰 Pipeline</div><div style="font-size:1rem;font-weight:700;color:var(--green-dark)">${new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0,notation:'compact'}).format(totalDeal)}</div></div>
      <div class="rdx-card heat-card"><div class="rdx-card-label">⚖ Pondéré</div><div style="font-size:1rem;font-weight:700">${new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0,notation:'compact'}).format(weightedPipe)}</div></div>
      <div class="rdx-card heat-card"><div class="rdx-card-label">🔄 Actifs</div><div style="font-size:1.2rem;font-weight:700">${active}</div></div>
      <div class="rdx-card heat-card"><div class="rdx-card-label">✓ Won</div><div style="font-size:1.2rem;font-weight:700;color:#22c55e">${won}</div></div>
      <div class="rdx-card heat-card"><div class="rdx-card-label">✕ Lost</div><div style="font-size:1.2rem;font-weight:700;color:#ef4444">${lost}</div></div>
    </div>

    ${comp.notes?`<div class="rc"><div class="rc-title">📝 Notes</div><div class="rc-text" style="white-space:pre-wrap">${comp.notes}</div></div>`:''}

    <div class="rc">
      <div class="rc-title" style="justify-content:space-between">👥 Rapports liés (${linked.length})
        <button class="btn btn-sm btn-primary" onclick="openAssignReportsToCompany('${comp.id}','${comp.name.replace(/'/g,"\\'")}')" style="font-size:0.72rem;padding:4px 10px">+ Lier des rapports</button>
      </div>
      ${linked.length ? linked.map(r => {
        const ownerColor = getOwnerColor(r.owner_id)
        return `<div class="report-row" style="border-left:3px solid ${ownerColor}" onclick="openReport('${r.id}')">
          <div class="report-row-avatar">${initials(r.first_name+' '+r.last_name)}</div>
          <div class="report-row-info">
            <div class="report-row-name">${r.first_name} ${r.last_name} ${r.pinned?'⭐':''}</div>
            <div class="report-row-sub">${r.role||''}</div>
          </div>
          <div class="report-row-right">
            ${r.stage?stagePill(r.stage):''}
            ${r.report?scoreBadge(r.report_score):''}
            ${r.deal_amount?`<span class="badge" style="background:#f0f0f0">${new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0,notation:'compact'}).format(r.deal_amount)}</span>`:''}
            <button class="contact-del" onclick="event.stopPropagation();unlinkReportFromCompany('${r.id}','${comp.id}')" title="Détacher">✕</button>
          </div>
        </div>`
      }).join('') : '<div class="empty-sm">Aucun rapport lié. Clique <strong>+ Lier des rapports</strong> pour en ajouter.</div>'}
    </div>

    ${alerts.length?`<div class="rc">
      <div class="rc-title">🔔 Market Watch · ${alerts.length}</div>
      ${alerts.map(a => {
        const t = ALERT_TYPES[a.type] || ALERT_TYPES.other
        return `<div class="alert-card" style="margin-bottom:6px">
          <div class="alert-icon" style="background:${t.color}15;color:${t.color}">${t.icon}</div>
          <div class="alert-content">
            <div class="alert-top"><span class="alert-type-pill" style="background:${t.color}15;color:${t.color}">${t.label}</span><span class="alert-date">${timeAgo(a.created_at)}</span></div>
            <div class="alert-title">${a.title}</div>
            ${a.detail?`<div class="alert-detail">${a.detail}</div>`:''}
          </div>
        </div>`
      }).join('')}
    </div>`:''}`
}

async function togglePinCompany(id, pin) {
  await sb.from('companies').update({ pinned: pin }).eq('id', id)
  toast(pin?'⭐ Compte épinglé':'Désépinglé')
  openCompanyAccount(id)
  loadCompanyAccounts()
}

async function deleteCompanyAccount(id) {
  const ok = await showConfirm({ title:'Supprimer ce compte ?', desc:'Les rapports liés ne seront PAS supprimés, juste détachés.', icon:'🏢', okLabel:'Supprimer', okDanger:true })
  if (!ok) return
  await sb.from('prospects').update({ company_id: null }).eq('company_id', id)
  await sb.from('companies').delete().eq('id', id)
  toast('Compte supprimé')
  await loadReports()
  await loadCompanyAccounts()
  showPage('companies')
}

async function unlinkReportFromCompany(reportId, companyId) {
  const ok = await showConfirm({ title:'Détacher ce rapport ?', desc:'Le rapport sera détaché du compte (pas supprimé).', icon:'🔗', okLabel:'Détacher' })
  if (!ok) return
  await sb.from('prospects').update({ company_id: null }).eq('id', reportId)
  toast('Rapport détaché')
  await loadReports()
  openCompanyAccount(companyId)
}

function openAssignReportsToCompany(companyId, companyName) {
  const modal = document.getElementById('modal-assign-reports')
  document.getElementById('ar-company-id').value = companyId
  const list = document.getElementById('ar-list')
  // Show reports NOT already on this company
  const candidates = allReports.filter(r => r.company_id !== companyId && !r.deleted)
  document.getElementById('ar-title').textContent = `Lier des rapports à ${companyName}`
  if (!candidates.length) { list.innerHTML = '<div class="empty-sm">Tous les rapports sont déjà liés ailleurs.</div>' }
  else {
    list.innerHTML = candidates.map(r => `<label class="ar-item">
      <input type="checkbox" data-id="${r.id}" />
      <span class="ar-info">
        <strong>${r.first_name} ${r.last_name}</strong>
        <span class="ar-sub">${[r.role, r.companies?.name||'sans compte', r.country].filter(Boolean).join(' · ')}</span>
      </span>
    </label>`).join('')
  }
  modal.classList.add('open')
}

async function confirmAssignReports() {
  const companyId = document.getElementById('ar-company-id').value
  const ids = [...document.querySelectorAll('#ar-list input[type=checkbox]:checked')].map(x => x.dataset.id)
  if (!ids.length) { toast('Sélectionne au moins un rapport', 'error'); return }
  for (const id of ids) await sb.from('prospects').update({ company_id: companyId }).eq('id', id)
  document.getElementById('modal-assign-reports').classList.remove('open')
  toast(`${ids.length} rapport${ids.length>1?'s':''} lié${ids.length>1?'s':''}`)
  await loadReports()
  openCompanyAccount(companyId)
}

// Override openCompanyView to find the company account if it exists, else fall back to legacy grouping
async function openCompanyView(companyName) {
  if (!companyName) return
  // Find a company account with this name
  if (!allCompanyAccounts.length) await loadCompanyAccounts()
  const acc = allCompanyAccounts.find(c => c.name.toLowerCase() === companyName.toLowerCase())
  if (acc) { openCompanyAccount(acc.id); return }
  // Else legacy grouping view
  showPage('company-view')
  const el = document.getElementById('company-content')
  if (!el) return
  const reports = allReports.filter(r => r.companies?.name === companyName && !r.deleted)
  if (!reports.length) { el.innerHTML = '<div class="empty-sm">Aucun rapport pour cette entreprise.</div>'; return }
  updateBreadcrumb([{ label:'Companies', action:"showPage('companies')" }, { label:'🏢 '+companyName }])
  el.innerHTML = `
    <div class="alert alert-info" style="margin-bottom:14px">
      ⚠ Cette entreprise n'est pas encore un compte. <button class="btn btn-sm btn-primary" style="margin-left:8px;font-size:0.72rem" onclick="quickCreateCompanyFrom('${companyName.replace(/'/g,"\\'")}')">Créer le compte</button>
    </div>
    <div class="rc">
      <div class="rc-title">👥 Rapports avec "${companyName}" dans le nom</div>
      ${reports.map(r => `<div class="report-row" onclick="openReport('${r.id}')">
        <div class="report-row-avatar">${initials(r.first_name+' '+r.last_name)}</div>
        <div class="report-row-info"><div class="report-row-name">${r.first_name} ${r.last_name}</div><div class="report-row-sub">${r.role||''}</div></div>
        <div class="report-row-right">${r.stage?stagePill(r.stage):''}${r.report?scoreBadge(r.report_score):''}</div>
      </div>`).join('')}
    </div>`
}

async function quickCreateCompanyFrom(name) {
  const r0 = allReports.find(r => r.companies?.name === name)
  const { data, error } = await sb.from('companies').insert({
    name, country: r0?.country||'', sector: r0?.companies?.sector||'', created_by: currentUser.id,
  }).select().single()
  if (error) { toast('Erreur: '+error.message, 'error'); return }
  // Link all matching reports
  const ids = allReports.filter(r => r.companies?.name === name).map(r => r.id)
  for (const id of ids) await sb.from('prospects').update({ company_id: data.id }).eq('id', id)
  toast(`Compte créé + ${ids.length} rapport${ids.length>1?'s':''} liés`)
  await loadCompanyAccounts()
  await loadReports()
  openCompanyAccount(data.id)
}

// Override renderCompaniesList to use real company accounts + a "+ Create" button
function renderCompaniesList() {
  const el = document.getElementById('companies-list')
  if (!el) return
  const q = (document.getElementById('companies-search')?.value || '').toLowerCase().trim()
  let companies = [...allCompanyAccounts].map(c => {
    const reports = allReports.filter(r => r.company_id === c.id || (!r.company_id && r.companies?.name === c.name))
    return { ...c, reports, totalDeal: reports.reduce((s,r)=>s+(r.deal_amount||0),0) }
  })
  if (q) companies = companies.filter(c => c.name.toLowerCase().includes(q) || (c.country||'').toLowerCase().includes(q) || (c.sector||'').toLowerCase().includes(q))
  companies.sort((a,b) => (b.pinned?1:0)-(a.pinned?1:0) || b.reports.length-a.reports.length)

  document.getElementById('companies-subtitle').textContent = `${companies.length} compte${companies.length>1?'s':''} entreprise`

  // Always show the "+ Create company" tile first
  const createTile = `<div class="company-card company-create-tile" onclick="openCreateCompany()">
    <div style="font-size:2rem;color:var(--green-dark);text-align:center;margin-bottom:8px">+</div>
    <div style="text-align:center;font-weight:600;color:var(--green-dark)">Créer un compte entreprise</div>
    <div style="text-align:center;font-size:0.72rem;color:var(--muted);margin-top:4px">Crée un dossier et lie des rapports dedans</div>
  </div>`

  el.innerHTML = `<div class="companies-grid">${createTile}${companies.map(c => {
    return `<div class="company-card ${c.pinned?'pinned':''}" onclick="openCompanyAccount('${c.id}')">
      <div class="company-card-header">
        <div class="company-card-icon">🏢</div>
        ${c.pinned?'<span style="color:#f59e0b">⭐</span>':''}
      </div>
      <div class="company-card-name">${c.name}</div>
      <div class="company-card-sub">${[c.country, c.sector].filter(Boolean).join(' · ')||'—'}</div>
      <div class="company-card-stats">
        <div class="ccs-item"><div class="ccs-num">${c.reports.length}</div><div class="ccs-label">Contacts</div></div>
        ${c.totalDeal?`<div class="ccs-item"><div class="ccs-num" style="color:var(--green-dark)">${new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0,notation:'compact'}).format(c.totalDeal)}</div><div class="ccs-label">Pipeline</div></div>`:''}
      </div>
    </div>`
  }).join('')}</div>`
}

// Override company tree to use real accounts
function renderCompanyTree() {
  const el = document.getElementById('company-tree')
  if (!el) return
  const items = allCompanyAccounts.map(c => ({
    name: c.name, id: c.id, isAccount: true,
    reports: allReports.filter(r => r.company_id === c.id && !r.deleted)
  })).sort((a,b) => b.reports.length - a.reports.length)
  const countBadge = document.getElementById('companies-count')
  if (countBadge) countBadge.textContent = items.length || ''

  const top = items.slice(0, 8)
  el.innerHTML = top.map(c => {
    const isOpen = expandedCompanies.has(c.name)
    return `<div class="tree-company">
      <div class="tree-co-row" onclick="toggleCompanyTree('${c.name.replace(/'/g,"\\'")}',event)">
        <span class="tree-arrow">${isOpen?'▾':'▸'}</span>
        <span class="tree-co-name" onclick="event.stopPropagation();openCompanyAccount('${c.id}')">${c.name}</span>
        <span class="tree-co-count">${c.reports.length}</span>
      </div>
      ${isOpen?`<div class="tree-co-children">
        ${c.reports.length ? c.reports.map(r => `<div class="tree-child" onclick="openReport('${r.id}')">${initials(r.first_name+' '+r.last_name)} · ${r.first_name} ${r.last_name}</div>`).join('') : '<div class="tree-child" style="font-style:italic;opacity:0.5">Aucun rapport lié</div>'}
      </div>`:''}
    </div>`
  }).join('') + (items.length > 8 ? `<div class="tree-see-all" onclick="showPage('companies')">Voir les ${items.length} comptes →</div>` : '') + `<div class="tree-see-all" style="color:var(--green-dark)" onclick="openCreateCompany()">+ Nouveau compte</div>`
}

// ═══════════════════════════════════════════
// TODAY VIEW
// ═══════════════════════════════════════════
function renderToday() {
  const el = document.getElementById('today-content')
  if (!el) return
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir'
  const fname = (currentProfile?.full_name || currentUser?.email || '').split(' ')[0].split('@')[0]
  const g = document.getElementById('today-greeting')
  if (g) g.textContent = `${greet} ${fname} 👋`
  const d = document.getElementById('today-date')
  if (d) d.textContent = new Date().toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long', year:'numeric' })

  const now = new Date(); now.setHours(0,0,0,0)
  const in7 = new Date(now); in7.setDate(in7.getDate()+7)
  const active = allReports.filter(r => !r.deleted && !r.archived)

  // Relances dues
  const due = active.filter(r => r.next_follow_up && new Date(r.next_follow_up) <= in7 && !['closed_won','closed_lost'].includes(r.stage))
    .sort((a,b) => new Date(a.next_follow_up) - new Date(b.next_follow_up))
  // Hot deals
  const hot = active.filter(r => (r.report?.heat_score||0) >= 7 && !['closed_won','closed_lost'].includes(r.stage))
    .sort((a,b) => (b.report?.heat_score||0) - (a.report?.heat_score||0))
  // Stale (>14j sans update)
  const stale = active.filter(r => !['closed_won','closed_lost'].includes(r.stage) && (Date.now() - new Date(r.updated_at||r.created_at)) > 14*86400000)
  // Récents (créés cette semaine)
  const weekAgo = new Date(Date.now() - 7*86400000)
  const recent = active.filter(r => new Date(r.created_at) > weekAgo)
  // Pipeline pondéré
  const weighted = active.reduce((s,r) => s + (r.deal_amount||0)*(r.deal_probability||0)/100, 0)

  const card = (title, icon, items, emptyMsg, color) => `
    <div class="rc today-col">
      <div class="rc-title">${icon} ${title} <span class="today-badge" style="background:${color}15;color:${color}">${items.length}</span></div>
      ${items.length ? items.slice(0,6).map(r => `
        <div class="today-row" onclick="openReport('${r.id}')">
          <div class="report-row-avatar" style="width:30px;height:30px;font-size:0.7rem">${initials(r.first_name+' '+r.last_name)}</div>
          <div style="flex:1;min-width:0">
            <div class="today-row-name">${r.first_name} ${r.last_name}</div>
            <div class="today-row-sub">${r.companies?.name||r.role||''}</div>
          </div>
          ${r.next_follow_up && title.includes('Relance') ? `<span class="today-date ${new Date(r.next_follow_up)<now?'overdue':''}">${new Date(r.next_follow_up)<now?'⚠ retard':new Date(r.next_follow_up).toLocaleDateString('fr-FR',{day:'2-digit',month:'short'})}</span>` : ''}
          ${title.includes('chaud') && r.report?.heat_score ? `<span class="today-heat">🔥${r.report.heat_score}</span>` : ''}
          ${r.stage && title.includes('dormant') ? stagePill(r.stage) : ''}
        </div>`).join('') : `<div class="today-empty">${emptyMsg}</div>`}
    </div>`

  el.innerHTML = `
    <div class="today-kpis">
      <div class="today-kpi"><div class="today-kpi-num">${active.length}</div><div class="today-kpi-label">Deals actifs</div></div>
      <div class="today-kpi"><div class="today-kpi-num" style="color:#f59e0b">${due.length}</div><div class="today-kpi-label">À relancer</div></div>
      <div class="today-kpi"><div class="today-kpi-num" style="color:#8dc63f">${hot.length}</div><div class="today-kpi-label">Deals chauds</div></div>
      <div class="today-kpi"><div class="today-kpi-num" style="color:#ef4444">${stale.length}</div><div class="today-kpi-label">Dormants 14j+</div></div>
      <div class="today-kpi"><div class="today-kpi-num" style="font-size:1.1rem">${new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0,notation:'compact'}).format(weighted)}</div><div class="today-kpi-label">Pipeline pondéré</div></div>
    </div>
    <div class="today-grid">
      ${card('À relancer cette semaine', '📅', due, 'Aucune relance prévue. 🎉', '#f59e0b')}
      ${card('Deals chauds', '🔥', hot, 'Aucun deal chaud pour le moment.', '#8dc63f')}
      ${card('Deals dormants', '😴', stale, 'Aucun deal dormant. Bien joué !', '#ef4444')}
      ${card('Ajoutés cette semaine', '✨', recent, 'Aucun nouveau rapport cette semaine.', '#3b82f6')}
    </div>`
}

// ═══════════════════════════════════════════
// F) ANNOTATIONS PRIVÉES PAR SECTION
// ═══════════════════════════════════════════
async function saveAnnotation(sectionId) {
  const el = document.getElementById('annot-' + sectionId)
  if (!el || !currentReport) return
  const text = el.value.trim()
  const existing = currentReport.report || {}
  const updated = { ...existing, _annotations: { ...(existing._annotations || {}), [sectionId]: text } }
  await sb.from('prospects').update({ report: updated }).eq('id', currentReport.id)
  currentReport.report = updated
  toast('Note enregistrée ✓')
}

// ═══════════════════════════════════════════
// B) REFRESH PARTIEL D'UNE SECTION
// ═══════════════════════════════════════════
const SECTION_REFRESH_PROMPTS = {
  overview:  (p,lang) => `Tu es analyste B2B ENENSYS. Re-génère UNIQUEMENT le "company_summary", "key_metrics" et "recent_news" pour ${p.companies?.name||p.first_name+' '+p.last_name} (${p.companies?.country||p.country||''}). Recherche les actualités des 6 derniers mois. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec du JSON valide UNIQUEMENT : {"company_summary":"...","key_metrics":{...},"recent_news":[...]}`,
  meddpicc:  (p,lang) => `Tu es analyste B2B ENENSYS. Re-génère UNIQUEMENT le MEDDPICC (8 clés : metrics, economic_buyer, decision_criteria, decision_process, paper_process, identify_pain, champion, competition) pour ${p.first_name} ${p.last_name} chez ${p.companies?.name||''}. Stage actuel : ${p.stage}. Context produit : ${p.deal_products||p.vertical||'ENENSYS solutions'}. Recherche web pour enrichir. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide UNIQUEMENT : {"meddpicc":{...}}`,
  spin:      (p,lang) => `Tu es analyste B2B ENENSYS. Re-génère UNIQUEMENT les questions SPIN (3 par catégorie) pour ${p.first_name} ${p.last_name} (${p.role||''}) chez ${p.companies?.name||''}. Produits : ${p.deal_products||p.vertical}. Sois très spécifique à leur contexte. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"spin":{"situation":[...],"problem":[...],"implication":[...],"need_payoff":[...]}}`,
  brief:     (p,lang) => `Tu es analyste B2B ENENSYS. Re-génère UNIQUEMENT les talking_points (5), qualification_questions (3), recommended_products (3), risks (2) et next_steps pour ${p.first_name} ${p.last_name} chez ${p.companies?.name||''}. Produits ENENSYS ciblés : ${p.deal_products||p.vertical}. Stage : ${p.stage}. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"talking_points":[...],"qualification_questions":[...],"recommended_products":[...],"risks":[...],"next_steps":"..."}`,
  email:     (p,lang) => `Tu es commercial ENENSYS. Écris un email de premier contact percutant pour ${p.first_name} ${p.last_name} (${p.role||''}) chez ${p.companies?.name||''}. Produit : ${p.deal_products||p.report?.recommended_products?.[0]||p.vertical}. Pain principal : ${p.report?.meddpicc?.identify_pain?.slice(0,200)||''}. Max 130 mots, objet accrocheur. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"email_draft":{"subject":"...","body":"..."}}`,
  dealcoach:   (p,lang) => `Tu es coach commercial expert B2B. Analyse l'état du deal ENENSYS avec ${p.first_name} ${p.last_name} (${p.role||''}) chez ${p.companies?.name||''} — stage: ${p.stage}, heat: ${p.report?.heat_score||'?'}/10. Produits visés: ${p.deal_products||p.vertical}. MEDDPICC connu: ${JSON.stringify(p.report?.meddpicc||{}).slice(0,400)}. Génère un coaching tactique complet. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"deal_coaching":{"deal_health":"...","immediate_actions":[...],"champion_enablement":"...","risk_matrix":[{"risk":"...","probability":"high|medium|low","impact":"high|medium|low","mitigation":"..."}],"velocity_signal":"..."}}`,
  stakeholders:(p,lang) => `Tu es analyste B2B ENENSYS. Génère des profils détaillés pour chaque contact/décideur chez ${p.companies?.name||''} détecté dans les contacts: ${JSON.stringify((p.report?.detected_contacts||[]).slice(0,5))}. Pour chacun, analyse son style de communication, hot buttons, et stratégie rapport. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"stakeholder_profiles":[{"name":"...","role":"...","meddic_role":"...","communication_style":"...","hot_buttons":"...","rapport_strategy":"...","red_flags":"..."}]}`,
  deepcomp:    (p,lang) => `Tu es analyste compétitif ENENSYS. Analyse en profondeur la concurrence pour ${p.companies?.name||''} (${p.companies?.country||p.country||''}). Concurrents connus: ${p.report?.meddpicc?.competition||'à identifier'}. Produits ENENSYS: ${p.deal_products||p.vertical}. Recherche les présences concurrentes, intel pricing, champions internes. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"deep_competitive":{"competitive_grid":[{"competitor":"...","installed_base":"...","pricing_intel":"...","their_champion":"...","knock_out_argument":"..."}],"win_themes":"...","loss_risks":"..."}}`,
  negociation: (p,lang) => `Tu es expert en négociation B2B complexe. Crée un playbook de négociation pour le deal ENENSYS avec ${p.companies?.name||''} — montant: ${p.deal_amount?'€'+p.deal_amount:'inconnu'}, stage: ${p.stage}. Contexte procurement: ${p.report?.procurement_intel?.typical_format||''}. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"negotiation_playbook":{"walk_away_point":"...","concession_strategy":"...","pressure_points":"...","anchoring":"...","closing_triggers":"..."}}`,
  references:  (p,lang) => `Tu es commercial ENENSYS. Identifie 3-5 références clients pertinentes (réels ou secteur similaire) pour convaincre ${p.companies?.name||''} (${p.companies?.sector||''}, ${p.companies?.country||p.country||''}). Produits: ${p.deal_products||p.vertical}. Cherche des succès clients ENENSYS dans ce secteur/région. Réponds en ${lang==='fr'?'FRANÇAIS':'ANGLAIS'} avec JSON valide : {"reference_accounts":[{"customer":"...","country":"...","use_case":"...","result":"...","relevance":"...","contact_possible":"..."}]}`,
}

async function refreshSectionAI(sectionId) {
  if (!currentReport) return
  if (!ANTHROPIC_KEY) { toast('Clé Anthropic requise pour le refresh', 'error'); return }
  const p = currentReport
  const lang = p.report?.language || p.report_language || 'fr'
  const promptFn = SECTION_REFRESH_PROMPTS[sectionId]
  if (!promptFn) { toast('Section non rafraîchissable en mode partiel', 'info'); return }

  const btn = document.querySelector(`[onclick*="refreshSectionAI('${sectionId}')"]`)
  if (btn) { btn.disabled = true; btn.textContent = '⏳' }
  toast('Refresh en cours...', 'info')

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type':'application/json', 'x-api-key':ANTHROPIC_KEY, 'anthropic-version':'2023-06-01', 'anthropic-beta':'web-search-2025-03-05' },
      body: JSON.stringify({ model:'claude-sonnet-4-20250514', max_tokens:3000, tools:[{type:'web_search_20250305',name:'web_search'}], messages:[{role:'user',content:promptFn(p,lang)}] })
    })
    const d = await res.json()
    let t = ''; for (const b of d.content||[]) if (b.type==='text') t+=b.text
    const patch = JSON.parse(t.replace(/```json|```/g,'').trim().match(/\{[\s\S]*\}/)[0])
    const updated = { ...currentReport.report, ...patch }
    await sb.from('prospects').update({ report: updated }).eq('id', currentReport.id)
    currentReport.report = updated
    toast('Section mise à jour ✓')
    expandSection(sectionId)
  } catch(e) {
    toast('Erreur refresh: ' + e.message, 'error')
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↺ Refresh' }
  }
}

// ═══════════════════════════════════════════
// G) TIMELINE DEAL INTERACTIVE
// ═══════════════════════════════════════════
const TIMELINE_TYPES = {
  call:      { icon:'📞', label:'Call', color:'#3b82f6' },
  demo:      { icon:'💻', label:'Démo', color:'#8b5cf6' },
  email:     { icon:'📧', label:'Email', color:'#0369a1' },
  meeting:   { icon:'🤝', label:'Meeting', color:'#f59e0b' },
  proposal:  { icon:'📄', label:'Offre envoyée', color:'#22c55e' },
  linkedin:  { icon:'💼', label:'LinkedIn', color:'#0077b5' },
  other:     { icon:'📌', label:'Autre', color:'#94a3b8' },
}

function renderTimelineSection() {
  const p = currentReport
  const events = (p?.report?._timeline || []).slice().sort((a,b) => new Date(b.date) - new Date(a.date))
  return `
  <div class="rdx-section-title">🕐 Timeline du deal</div>
  <p style="font-size:0.82rem;color:#888;margin-bottom:14px">Historique chronologique des interactions clés.</p>
  <div style="background:#f8f8f8;border-radius:8px;padding:12px;margin-bottom:14px">
    <div style="font-size:0.78rem;font-weight:600;color:#555;margin-bottom:10px">+ Ajouter un événement</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <input type="date" id="tl-date" style="font-size:0.82rem;padding:4px 8px;border:1px solid #ddd;border-radius:6px" value="${new Date().toISOString().slice(0,10)}" />
      <select id="tl-type" style="font-size:0.82rem;padding:4px 8px;border:1px solid #ddd;border-radius:6px">
        ${Object.entries(TIMELINE_TYPES).map(([k,v])=>`<option value="${k}">${v.icon} ${v.label}</option>`).join('')}
      </select>
    </div>
    <div style="display:flex;gap:8px">
      <input type="text" id="tl-summary" placeholder="Résumé de l'interaction..." style="flex:1;font-size:0.82rem;padding:6px 10px;border:1px solid #ddd;border-radius:6px" />
      <button class="btn btn-sm btn-primary" onclick="addTimelineEvent()">Ajouter</button>
    </div>
  </div>
  ${events.length ? `<div style="position:relative;padding-left:20px">
    <div style="position:absolute;left:6px;top:0;bottom:0;width:2px;background:#e8e8e8;border-radius:2px"></div>
    ${events.map(ev => {
      const t = TIMELINE_TYPES[ev.type] || TIMELINE_TYPES.other
      return `<div style="position:relative;margin-bottom:14px">
        <div style="position:absolute;left:-16px;top:4px;width:12px;height:12px;border-radius:50%;background:${t.color};border:2px solid white;box-shadow:0 0 0 2px ${t.color}40"></div>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
          <div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px">
              <span style="font-size:0.72rem;font-weight:700;color:${t.color};background:${t.color}15;padding:1px 7px;border-radius:10px">${t.icon} ${t.label}</span>
              <span style="font-size:0.72rem;color:#aaa">${new Date(ev.date).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'})}</span>
            </div>
            <div style="font-size:0.85rem;color:#333;line-height:1.5">${ev.summary}</div>
          </div>
          <button onclick="deleteTimelineEvent(${ev.id})" style="font-size:0.7rem;color:#ccc;background:none;border:none;cursor:pointer;padding:2px 4px;flex-shrink:0" title="Supprimer">✕</button>
        </div>
      </div>`
    }).join('')}
  </div>` : '<div style="font-size:0.82rem;color:#aaa;text-align:center;padding:20px 0">Aucun événement. Commencez à documenter vos interactions !</div>'}
  `
}

async function addTimelineEvent() {
  const date = document.getElementById('tl-date').value
  const type = document.getElementById('tl-type').value
  const summary = document.getElementById('tl-summary').value.trim()
  if (!summary) { toast('Résumé requis', 'error'); return }
  const event = { id: Date.now(), date, type, summary, created_at: new Date().toISOString() }
  const existing = currentReport.report || {}
  const timeline = [...(existing._timeline || []), event]
  const updated = { ...existing, _timeline: timeline }
  await sb.from('prospects').update({ report: updated }).eq('id', currentReport.id)
  currentReport.report = updated
  document.getElementById('tl-summary').value = ''
  toast('Événement ajouté')
  expandSection('timeline')
}

async function deleteTimelineEvent(eventId) {
  const existing = currentReport.report || {}
  const timeline = (existing._timeline || []).filter(e => e.id !== eventId)
  const updated = { ...existing, _timeline: timeline }
  await sb.from('prospects').update({ report: updated }).eq('id', currentReport.id)
  currentReport.report = updated
  expandSection('timeline')
}

// ═══════════════════════════════════════════
// I) ENRICHISSEMENT LINKEDIN
// ═══════════════════════════════════════════
async function enrichFromLinkedIn() {
  const url = document.getElementById('nr-linkedin')?.value?.trim()
  if (!url || !url.includes('linkedin.com')) { toast('Colle d\'abord une URL LinkedIn', 'error'); return }
  if (!ANTHROPIC_KEY) { toast('Clé Anthropic requise pour l\'enrichissement', 'error'); return }
  const btn = document.getElementById('btn-enrich-linkedin')
  btn.disabled = true; btn.textContent = '⏳ Recherche...'
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01','anthropic-beta':'web-search-2025-03-05'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:1000,tools:[{type:'web_search_20250305',name:'web_search'}],messages:[{role:'user',content:`Recherche le profil LinkedIn suivant et extrait les informations : ${url}
Retourne UNIQUEMENT du JSON valide (pas de markdown) : {"first_name":"","last_name":"","role":"","company":"","country":""}
Si une info n'est pas trouvée, laisse le champ vide.`}]})
    })
    const d = await res.json()
    let t=''; for(const b of d.content||[]) if(b.type==='text') t+=b.text
    const data = JSON.parse(t.replace(/```json|```/g,'').trim().match(/\{[\s\S]*\}/)[0])
    if (data.first_name) document.getElementById('nr-firstname').value = data.first_name
    if (data.last_name)  document.getElementById('nr-lastname').value  = data.last_name
    if (data.role)       document.getElementById('nr-role').value      = data.role
    if (data.company)    document.getElementById('nr-company').value   = data.company
    if (data.country)    document.getElementById('nr-country').value   = data.country
    if (data.company)    checkKnownCompany()
    toast('Profil enrichi depuis LinkedIn ✓')
  } catch(e) {
    toast('Erreur enrichissement: ' + e.message, 'error')
  } finally {
    btn.disabled = false; btn.textContent = '🔍 Enrichir'
  }
}

// ═══════════════════════════════════════════
// C) AUTO-SCAN MARKET WATCH (background, 1x/session)
// ═══════════════════════════════════════════
async function maybeAutoScan() {
  if (!ANTHROPIC_KEY) return
  const lastScan = localStorage.getItem('si-last-scan')
  if (lastScan && Date.now() - parseInt(lastScan) < 8 * 60 * 60 * 1000) return
  const pinned = allReports.filter(r => r.pinned && !r.deleted)
  if (!pinned.length) return
  localStorage.setItem('si-last-scan', Date.now().toString())
  setTimeout(async () => {
    const newAlerts = []
    for (const p of pinned.slice(0,3)) {
      try {
        const alerts = await scanCompanyAI(p)
        for (const a of alerts) {
          await sb.from('market_alerts').insert({ prospect_id: p.id, type: a.type||'other', title: a.title, detail: a.detail||'', url: a.url||'' })
          newAlerts.push(a)
        }
      } catch(e) { console.warn('auto-scan failed:', e) }
    }
    if (newAlerts.length) {
      loadAlerts()
      toast(`🔔 ${newAlerts.length} nouveau${newAlerts.length>1?'x':''} signal${newAlerts.length>1?'s':''} Market Watch`, 'info')
    }
  }, 4000)
}

// ═══════════════════════════════════════════
// DEMO MENU
// ═══════════════════════════════════════════
function toggleDemoMenu(e) {
  if (e) e.stopPropagation()
  const m = document.getElementById('demo-menu')
  if (m) m.style.display = m.style.display === 'none' ? 'block' : 'none'
}
document.addEventListener('click', e => {
  if (!e.target.closest('.sidebar-tools') && !e.target.closest('#demo-menu')) {
    const m = document.getElementById('demo-menu'); if (m) m.style.display = 'none'
  }
})

// ═══════════════════════════════════════════
// DEBRIEF POST-RDV
// ═══════════════════════════════════════════
function openDebrief() {
  if (!currentReport) return
  const modal = document.getElementById('modal-debrief')
  document.getElementById('db-notes').value = ''
  modal.classList.add('open')
  setTimeout(() => document.getElementById('db-notes').focus(), 80)
}

async function runDebrief() {
  const notes = document.getElementById('db-notes').value.trim()
  if (!notes) { toast('Colle tes notes de RDV', 'error'); return }
  const btn = document.getElementById('db-run-btn')
  btn.disabled = true; btn.textContent = '⏳ Analyse...'

  // Save the debrief
  await sb.from('debriefs').insert({ prospect_id: currentReport.id, author_id: currentUser.id, notes })

  if (!ANTHROPIC_KEY) {
    // Demo mode: just append to notes
    const ts = new Date().toLocaleString('fr-FR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})
    const existing = currentReport.quick_notes || ''
    const newNotes = `[DEBRIEF ${ts}] ${notes}\n\n${existing}`.trim()
    await sb.from('prospects').update({ quick_notes: newNotes }).eq('id', currentReport.id)
    currentReport.quick_notes = newNotes
    document.getElementById('modal-debrief').classList.remove('open')
    btn.disabled = false; btn.textContent = '🤖 Analyser & mettre à jour'
    toast('Debrief enregistré (ajoute la clé Anthropic pour la mise à jour auto du MEDDPICC)')
    renderRdxCards(currentReport)
    return
  }

  try {
    const r = currentReport.report || {}
    const prompt = `Tu es analyste sales chez ENENSYS. Voici le rapport MEDDPICC actuel sur ${currentReport.first_name} ${currentReport.last_name} (${currentReport.companies?.name||''}):
MEDDPICC actuel: ${JSON.stringify(r.meddpicc||{})}

Le commercial vient d'avoir un RDV. Voici son debrief:
"${notes}"

Mets à jour le MEDDPICC en intégrant les NOUVELLES infos du debrief (elles sont CONFIRMÉES sur le terrain, donc prioritaires). Garde ce qui n'est pas contredit. Retourne UNIQUEMENT le JSON du meddpicc mis à jour (8 clés: metrics, economic_buyer, decision_criteria, decision_process, paper_process, identify_pain, champion, competition) + un champ "debrief_summary" résumant ce qui a changé. Format: {"meddpicc":{...}, "debrief_summary":"..."}`
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method:'POST',
      headers:{'Content-Type':'application/json','x-api-key':ANTHROPIC_KEY,'anthropic-version':'2023-06-01'},
      body:JSON.stringify({model:'claude-sonnet-4-20250514',max_tokens:2000,messages:[{role:'user',content:prompt}]})
    })
    const d = await res.json()
    let t=''; for(const b of d.content||[]) if(b.type==='text') t+=b.text
    const data = JSON.parse(t.replace(/```json|```/g,'').trim().match(/\{[\s\S]*\}/)[0])
    const updatedReport = { ...r, meddpicc: data.meddpicc || r.meddpicc }
    const ts = new Date().toLocaleString('fr-FR',{day:'2-digit',month:'short'})
    const existing = currentReport.quick_notes || ''
    const newNotes = `[DEBRIEF ${ts}] ${notes}\n→ ${data.debrief_summary||''}\n\n${existing}`.trim()
    await sb.from('prospects').update({ report: updatedReport, quick_notes: newNotes }).eq('id', currentReport.id)
    currentReport.report = updatedReport
    currentReport.quick_notes = newNotes
    document.getElementById('modal-debrief').classList.remove('open')
    btn.disabled = false; btn.textContent = '🤖 Analyser & mettre à jour'
    toast('MEDDPICC mis à jour : ' + (data.debrief_summary||'').slice(0,60))
    renderReportDetail(currentReport)
  } catch(e) {
    btn.disabled = false; btn.textContent = '🤖 Analyser & mettre à jour'
    toast('Erreur: '+e.message, 'error')
  }
}

// ═══════════════════════════════════════════
// EXPORT / COPY
// ═══════════════════════════════════════════
function copyToClipboard(text, label) {
  navigator.clipboard.writeText(text).then(() => toast((label||'Copié')+' ✓')).catch(() => {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
    toast((label||'Copié')+' ✓')
  })
}

function exportReportPDF() {
  if (!currentReport?.report) { toast('Génère d\'abord le rapport', 'error'); return }
  const p = currentReport, r = p.report
  const win = window.open('', '_blank')
  const meddicLabels = { metrics:'Metrics', economic_buyer:'Economic Buyer', decision_criteria:'Decision Criteria', decision_process:'Decision Process', paper_process:'Paper Process', identify_pain:'Identified Pain', champion:'Champion', competition:'Competition' }
  const spinLabels = { situation:'Situation', problem:'Problem', implication:'Implication', need_payoff:'Need-Payoff' }
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${p.first_name} ${p.last_name} — ENENSYS</title>
  <style>
    body{font-family:Arial,sans-serif;max-width:800px;margin:30px auto;padding:0 20px;color:#1a1a1a;line-height:1.6}
    h1{color:#1a1a1a;border-bottom:3px solid #8dc63f;padding-bottom:8px;margin-bottom:4px}
    .sub{color:#666;margin-bottom:20px}
    h2{color:#4a7a10;font-size:1.1rem;margin-top:24px;border-bottom:1px solid #ddd;padding-bottom:4px}
    .meta{display:inline-block;background:#e8f5d0;color:#4a7a10;padding:3px 10px;border-radius:12px;font-size:0.8rem;margin-right:6px}
    .item{margin-bottom:10px}
    .item b{color:#1a1a1a}
    .q{margin:4px 0;padding-left:12px;border-left:2px solid #8dc63f}
    ul{margin:6px 0}
    .foot{margin-top:30px;padding-top:12px;border-top:1px solid #ddd;color:#999;font-size:0.75rem}
    @media print{body{margin:0}}
  </style></head><body>
  <h1>${p.first_name} ${p.last_name}</h1>
  <div class="sub">${[p.role, p.companies?.name, p.country].filter(Boolean).join(' · ')}</div>
  <div><span class="meta">${p.vertical||''}</span><span class="meta">Heat ${r.heat_score||'?'}/10</span><span class="meta">${(r.research_depth||'').toUpperCase()}</span></div>

  <h2>Résumé entreprise</h2><p>${r.company_summary||''}</p>

  <h2>MEDDPICC</h2>
  ${Object.entries(meddicLabels).map(([k,l]) => `<div class="item"><b>${l} :</b> ${(r.meddpicc||{})[k]||'—'}</div>`).join('')}

  <h2>SPIN</h2>
  ${Object.entries(spinLabels).map(([k,l]) => `<div class="item"><b>${l}</b>${((r.spin||{})[k]||[]).map(q=>`<div class="q">${q}</div>`).join('')}</div>`).join('')}

  ${r.talking_points?.length?`<h2>Points clés</h2><ul>${r.talking_points.map(t=>`<li>${t}</li>`).join('')}</ul>`:''}
  ${r.recommended_products?.length?`<h2>Produits ENENSYS recommandés</h2><ul>${r.recommended_products.map(t=>`<li>${t}</li>`).join('')}</ul>`:''}
  ${r.risks?.length?`<h2>Risques</h2><ul>${r.risks.map(t=>`<li>${t}</li>`).join('')}</ul>`:''}
  ${r.next_steps?`<h2>Prochaines étapes</h2><p>${r.next_steps}</p>`:''}
  ${r.email_draft?`<h2>Email de contact</h2><p><b>Objet :</b> ${r.email_draft.subject}</p><p style="white-space:pre-wrap">${r.email_draft.body}</p>`:''}

  <div class="foot">Généré par ENENSYS Sales Intelligence — ${new Date().toLocaleDateString('fr-FR')}</div>
  </body></html>`)
  win.document.close()
  setTimeout(() => win.print(), 400)
}

// ═══════════════════════════════════════════
// NEW REPORT WIZARD
// ═══════════════════════════════════════════
let wizStep = 1
let wizObjective = ''
let wizLevel = 'medium'
let wizLang = 'fr'

const WIZ_OBJECTIVES = {
  first_contact: { label:'Premier contact', recoLevel:'medium', tone:'discovery' },
  prepare_demo:  { label:'Préparer une démo', recoLevel:'high', tone:'technical' },
  rfp:           { label:'Appel d\'offres', recoLevel:'high', tone:'formal' },
  reactivate:    { label:'Relancer', recoLevel:'medium', tone:'reengagement' },
}

function resetWizard() {
  wizStep = 1; wizObjective = ''; wizLevel = 'medium'; wizLang = 'fr'
  document.querySelectorAll('.wiz-obj').forEach(o => o.classList.remove('selected'))
  document.querySelectorAll('.wiz-level').forEach(l => l.classList.toggle('selected', l.dataset.level==='medium'))
  document.getElementById('wiz-lang-fr')?.classList.add('active')
  document.getElementById('wiz-lang-en')?.classList.remove('active')
  // Clear fields
  ;['nr-firstname','nr-lastname','nr-role','nr-email','nr-company','nr-country','nr-linkedin','nr-offer','nr-past-deals','nr-past-contacts','nr-past-interactions','nr-past-context','paste-area'].forEach(id => { const e = document.getElementById(id); if (e) e.value = '' })
  const dup = document.getElementById('dup-warning'); if (dup) dup.style.display = 'none'
  const ck = document.getElementById('company-known-hint'); if (ck) ck.style.display = 'none'
  wizGoto(1)
}

function wizGoto(step) {
  wizStep = step
  document.querySelectorAll('.wiz-pane').forEach(p => p.classList.toggle('active', +p.dataset.pane === step))
  document.querySelectorAll('.wiz-step').forEach(s => {
    const n = +s.dataset.step
    s.classList.toggle('active', n === step)
    s.classList.toggle('done', n < step)
  })
  document.getElementById('wiz-back').style.display = step > 1 ? 'inline-flex' : 'none'
  document.getElementById('wiz-next').style.display = step < 5 ? 'inline-flex' : 'none'
  document.getElementById('wiz-generate').style.display = step === 5 ? 'inline-flex' : 'none'
  if (step === 5) updateCompleteness()
}

function wizNext() {
  // Validation per step
  if (wizStep === 1 && !wizObjective) { toast('Choisis un objectif', 'error'); return }
  if (wizStep === 2) {
    const fn = document.getElementById('nr-firstname').value.trim()
    const ln = document.getElementById('nr-lastname').value.trim()
    const co = document.getElementById('nr-company').value.trim()
    if (!fn || !ln || !co) { toast('Prénom, nom et entreprise sont requis', 'error'); return }
    checkDuplicate()
  }
  wizGoto(Math.min(wizStep + 1, 5))
}

function wizBack() { wizGoto(Math.max(wizStep - 1, 1)) }

function selectObjective(el, obj) {
  document.querySelectorAll('.wiz-obj').forEach(o => o.classList.remove('selected'))
  el.classList.add('selected')
  wizObjective = obj
  // Pre-configure recommended level
  const reco = WIZ_OBJECTIVES[obj]?.recoLevel || 'medium'
  wizLevel = reco
  document.querySelectorAll('.wiz-level').forEach(l => l.classList.toggle('selected', l.dataset.level === reco))
  // Auto-advance after a beat
  setTimeout(() => wizGoto(2), 250)
}

function selectWizLevel(el, level) {
  document.querySelectorAll('.wiz-level').forEach(l => l.classList.remove('selected'))
  el.classList.add('selected')
  wizLevel = level
}

function selectWizLang(lang) {
  wizLang = lang
  document.getElementById('wiz-lang-fr').classList.toggle('active', lang === 'fr')
  document.getElementById('wiz-lang-en').classList.toggle('active', lang === 'en')
}

// Known company detection — prefill from existing account
function checkKnownCompany() {
  const name = document.getElementById('nr-company').value.trim().toLowerCase()
  const hint = document.getElementById('company-known-hint')
  if (!name || name.length < 2) { hint.style.display = 'none'; return }
  const acc = allCompanyAccounts.find(c => c.name.toLowerCase() === name)
  if (acc) {
    hint.style.display = 'block'
    hint.innerHTML = `✓ Compte connu — <span class="ckh-link" onclick="prefillFromCompany('${acc.id}')">reprendre pays / secteur / past intel</span>`
  } else {
    hint.style.display = 'none'
  }
}

function prefillFromCompany(companyId) {
  const acc = allCompanyAccounts.find(c => c.id === companyId)
  if (!acc) return
  if (acc.country && !document.getElementById('nr-country').value) document.getElementById('nr-country').value = acc.country
  // Pull past intel from an existing report of this company
  const sibling = allReports.find(r => r.company_id === companyId && (r.past_deals||r.past_contacts||r.past_interactions||r.past_context))
  if (sibling) {
    if (sibling.past_deals) document.getElementById('nr-past-deals').value = sibling.past_deals
    if (sibling.past_contacts) document.getElementById('nr-past-contacts').value = sibling.past_contacts
    if (sibling.past_interactions) document.getElementById('nr-past-interactions').value = sibling.past_interactions
    if (sibling.past_context) document.getElementById('nr-past-context').value = sibling.past_context
  }
  // Vertical from sibling
  const sv = allReports.find(r => r.company_id === companyId && r.vertical)
  if (sv?.vertical) document.getElementById('nr-vertical').value = sv.vertical
  toast('Infos du compte reprises ✓')
  document.getElementById('company-known-hint').style.display = 'none'
}

// Duplicate detection
function checkDuplicate() {
  const fn = document.getElementById('nr-firstname').value.trim().toLowerCase()
  const ln = document.getElementById('nr-lastname').value.trim().toLowerCase()
  const dup = allReports.find(r => !r.deleted && r.first_name?.toLowerCase()===fn && r.last_name?.toLowerCase()===ln)
  const warn = document.getElementById('dup-warning')
  if (dup) {
    warn.style.display = 'block'
    warn.innerHTML = `⚠ Un rapport existe déjà pour <strong>${dup.first_name} ${dup.last_name}</strong> (${dup.companies?.name||''}). <span class="dup-link" onclick="openReport('${dup.id}')">Ouvrir</span> ou continuer pour en créer un 2e.`
  } else {
    warn.style.display = 'none'
  }
}

// Completeness score
function updateCompleteness() {
  const fields = [
    document.getElementById('nr-firstname')?.value,
    document.getElementById('nr-lastname')?.value,
    document.getElementById('nr-role')?.value,
    document.getElementById('nr-email')?.value,
    document.getElementById('nr-company')?.value,
    document.getElementById('nr-country')?.value,
    document.getElementById('nr-vertical')?.value,
    document.getElementById('nr-linkedin')?.value,
    document.getElementById('nr-offer')?.value,
    document.getElementById('nr-past-deals')?.value,
    document.getElementById('nr-past-contacts')?.value,
    document.getElementById('nr-past-interactions')?.value,
    document.getElementById('nr-past-context')?.value,
  ]
  const filled = fields.filter(f => f && f.trim()).length
  const pct = Math.round(filled / fields.length * 100)
  const fill = document.getElementById('wiz-comp-fill')
  const lbl = document.getElementById('wiz-comp-pct')
  const hint = document.getElementById('wiz-comp-hint')
  if (fill) fill.style.width = pct + '%'
  if (fill) fill.style.background = pct < 40 ? '#ef4444' : pct < 70 ? '#f59e0b' : '#8dc63f'
  if (lbl) lbl.textContent = pct + '%'
  if (hint) {
    if (pct < 40) hint.textContent = 'Minimal — le rapport s\'appuiera surtout sur la recherche web.'
    else if (pct < 70) hint.textContent = 'Bon — ajoute du Past Intel pour un rapport plus précis.'
    else hint.textContent = 'Excellent — le rapport sera riche et personnalisé. 🎯'
  }
}


// Live completeness update
document.addEventListener('input', e => {
  if (e.target.id && e.target.id.startsWith('nr-') && document.getElementById('page-new-report')?.classList.contains('active') && wizStep === 5) {
    updateCompleteness()
  }
})
var wizCompletenessListener = true
