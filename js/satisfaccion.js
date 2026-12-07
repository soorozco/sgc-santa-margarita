// ─── Satisfacción de Pacientes — Cláusula 9.1.2 ──────────────

let _user    = null
let _profile = null
let _role    = null
let _surveys = []      // all loaded
let _filtered= []      // after filters
let _page    = 1
const PAGE_SIZE = 20
let _chartTrend = null
let _chartComments = null
let _comments = []     // comment blocks in new survey form [{type,category,text}]

// ── Rating map ────────────────────────────────────────────────
const RATING = { 'Excelente':5, 'Bueno':4, 'Regular':3, 'Malo':2, 'Pésimo':1 }
const RATING_LABEL = { 5:'Excelente', 4:'Bueno', 3:'Regular', 2:'Malo', 1:'Pésimo' }

// ── Questions config ──────────────────────────────────────────
const QUESTIONS = [
  { key:'q_tramites_ingreso',   label:'Trámites de ingreso' },
  { key:'q_info_normas',        label:'Información sobre normas del hospital' },
  { key:'q_tiempo_espera',      label:'Tiempo de espera para atención' },
  { key:'q_atencion_enfermeria',label:'Atención y cuidados de enfermería' },
  { key:'q_atencion_medico',    label:'Atención del personal médico' },
  { key:'q_privacidad',         label:'Confidencialidad y privacidad' },
  { key:'q_higiene',            label:'Higiene y limpieza del hospital' },
  { key:'q_vigilancia',         label:'Vigilancia interna del hospital' },
  { key:'q_alimentos',          label:'Calidad de los alimentos' },
  { key:'q_servicio_general',   label:'Servicio general durante la estadía' },
  { key:'q_tramites_egreso',    label:'Trámites de egreso (alta)' },
]

const METRIC_KEY = {
  general:    'q_servicio_general',
  enfermeria: 'q_atencion_enfermeria',
  medico:     'q_atencion_medico',
  alimentos:  'q_alimentos',
  higiene:    'q_higiene',
}

// ── Rooms by area ─────────────────────────────────────────────
const ROOMS_BY_AREA = {
  'Ambulatorio':                 ['AMB'],
  'Central Juan Pablo II':       ['JP01','JP02','JP03','JP04','JP05','JP06','JP07','JP08',
                                   'JP09','JP10','JP11','JP12','JP13','JP14','JP15','JP16','JP17'],
  'Central Planta Baja (PB)':    ['PB104','PB105','PB107','PB109','PB111','PB112',
                                   'PB113','PB114','PB115','PB116','PB117'],
  'Central Planta Baja (PA)':    ['PA204','PA206','PA207','PA212','PA213',
                                   'PA214','PA215','PA216','PA218'],
  'Central Planta Alta':         ['PA202'],
  'Central Ginecología':         ['GIN01','GIN02','GIN03','GIN05','GIN06','GIN07',
                                   'GIN08','GIN10','GIN11','GIN13','GIN15','GIN16','GIN17'],
  'Central Pediatría':           ['PED01','PED02','PED03','PED04','PED05'],
  'Master Suite':                ['SU01','SU02','SU03'],
  'Quirófano':                   ['QX01','QX02'],
  'Unidad de Terapia Intensiva': ['UTI01','UTI02','UTI03','UTI04'],
  'Urgencias':                   ['ACV01'],
}

// Comment categories shared across all blocks
const CAT_OPTIONS_HTML = `
  <option value="">— Sin categoría —</option>
  <option value="ENFERMERIA">Enfermería</option>
  <option value="MEDICO">Médico</option>
  <option value="ALIMENTOS">Alimentos</option>
  <option value="LIMPIEZA">Limpieza</option>
  <option value="INSTALACIONES">Instalaciones</option>
  <option value="SEGURIDAD">Seguridad</option>
  <option value="ADMINISTRATIVO">Administrativo</option>
  <option value="OTROS">Otros</option>`

// ── Init ──────────────────────────────────────────────────────
async function initSat() {
  try {
    const auth = await requireAuth()
    if (!auth) return
    _user    = auth.user
    _profile = auth.profile
    _role    = auth.profile?.roles?.name || 'lector'
  // Mostrar nav de solicitudes solo para admin/responsable
  if (['administrador','responsable_calidad'].includes(_role)) {
    const navSol = document.getElementById('nav-solicitudes')
    if (navSol) navSol.style.display = 'flex'
    db.from('document_deactivation_requests').select('id').eq('status','pending').then(({data}) => {
      const count = data?.length || 0
      const badge = document.getElementById('badge-sol')
      if (badge && count > 0) { badge.textContent = count; badge.style.display = 'inline-flex' }
    })
  }
    setText('sb-user-name', _profile?.full_name || _user.email.split('@')[0])
    setText('sb-user-role', _profile?.roles?.display_name || 'Usuario')
    const el = document.getElementById('current-date')
    if (el) el.textContent = new Date().toLocaleDateString('es-MX',
      { weekday:'long', day:'numeric', month:'long', year:'numeric' })

    // Show "Nueva Encuesta" only to writers
    const canWrite = ['administrador','responsable_calidad','editor'].includes(_role)
    const btn = document.getElementById('btn-new-enc')
    if (btn) btn.style.display = canWrite ? 'inline-flex' : 'none'

    buildRatingQuestions()
    setTodayDate()
    await loadSurveys()
  } catch (err) {
    console.error('[SAT] initSat error:', err)
  }
}

// ── Load all surveys from Supabase ────────────────────────────
async function loadSurveys() {
  showTableLoading()
  const { data, error } = await db
    .from('satisfaction_surveys')
    .select('*')
    .order('survey_date', { ascending: false })
    .limit(2000)

  if (error) { showTableError(error.message); return }
  _surveys = data || []
  buildAreaFilter()
  buildMonthFilter()
  buildExportMonthFilter()
  applyFilters()
  renderKPIs()
  renderScoresPanel()
  updateChart()
  updateCommentsChart()
}

// ── Tipo helpers (normaliza legacy QUEJA/SUGERENCIA/FELICITACION) ──
function ctypeNorm(ct) {
  const t = (ct || '').toUpperCase()
  if (t === 'QUEJA')       return 'NEGATIVO'
  if (t === 'FELICITACION') return 'POSITIVO'
  if (t === 'SUGERENCIA')  return 'POSITIVO'
  return t  // POSITIVO / NEGATIVO ya normalizados
}
function ctypeClass(ct) {
  const t = ctypeNorm(ct)
  return t === 'NEGATIVO' ? 'negativo' : t === 'POSITIVO' ? 'positivo' : ''
}
function ctypeBadge(ct) {
  const t = ctypeNorm(ct)
  return t === 'NEGATIVO' ? 'badge-negativo' : t === 'POSITIVO' ? 'badge-positivo' : 'badge-categoria'
}
function ctypeIcon(ct) {
  const t = ctypeNorm(ct)
  return t === 'NEGATIVO' ? '🔴' : t === 'POSITIVO' ? '🟢' : '💬'
}
function ctypeLabel(ct) {
  const t = ctypeNorm(ct)
  return t === 'NEGATIVO' ? 'Negativo' : t === 'POSITIVO' ? 'Positivo' : (t || '')
}

// ── Comment helpers ───────────────────────────────────────────
// Returns array of {type, category, text} for a survey
function getCommentsList(s) {
  if (s.comments_detail && Array.isArray(s.comments_detail) && s.comments_detail.length) {
    return s.comments_detail
  }
  if (s.comments && s.comments.trim()) {
    return [{ type: s.comment_type || null, category: s.comment_category || null, text: s.comments }]
  }
  return []
}

// Returns array of uppercase type strings for a survey
function getSurveyCommentTypes(s) {
  return getCommentsList(s)
    .map(c => (c.type || '').toUpperCase())
    .filter(Boolean)
}

// ── Filters ───────────────────────────────────────────────────
function applyFilters() {
  const q     = (document.getElementById('search-input')?.value || '').toLowerCase().trim()
  const area  = document.getElementById('f-area')?.value  || ''
  const month = document.getElementById('f-month')?.value || ''
  const rec   = document.getElementById('f-rec')?.value   || ''
  const ctype = document.getElementById('f-ctype')?.value || ''

  _filtered = _surveys.filter(s => {
    if (area && s.area !== area) return false
    if (rec  && s.would_recommend !== (rec === 'SI')) return false
    if (ctype) {
      const types = getSurveyCommentTypes(s)
      if (!types.includes(ctype)) return false
    }
    if (month) {
      const ym = (s.survey_date || '').substring(0,7)
      if (ym !== month) return false
    }
    if (q) {
      const comments = getCommentsList(s).map(c => c.text || '').join(' ')
      const txt = [s.patient_name, s.doctor_name, s.room_number, s.area, comments]
        .filter(Boolean).join(' ').toLowerCase()
      if (!txt.includes(q)) return false
    }
    return true
  })

  _page = 1
  renderTable()
  document.getElementById('enc-count').textContent =
    _filtered.length + ' encuesta' + (_filtered.length !== 1 ? 's' : '') + ' encontrada' + (_filtered.length !== 1 ? 's' : '')
}

// ── KPIs ──────────────────────────────────────────────────────
function renderKPIs() {
  const n = _surveys.length
  document.getElementById('kpi-total').textContent = n
  document.getElementById('kpi-total-sub').textContent = 'encuestas registradas'

  // Overall satisfaction = avg of q_servicio_general
  const vals = _surveys.map(s => s.q_servicio_general).filter(v => v != null && v > 0)
  const avg  = vals.length ? (vals.reduce((a,b)=>a+b,0)/vals.length) : 0
  document.getElementById('kpi-sat').innerHTML =
    avg.toFixed(2) + '<span class="kpi-unit"> / 5</span>'

  // Recommend %
  const recYes = _surveys.filter(s => s.would_recommend === true).length
  const recPct = n ? Math.round((recYes/n)*100) : 0
  document.getElementById('kpi-rec').innerHTML =
    recPct + '<span class="kpi-unit">%</span>'
  document.getElementById('kpi-rec-sub').textContent = recYes + ' de ' + n + ' pacientes'

  // Contar comentarios negativos y positivos (incluyendo valores legacy)
  const negativos = _surveys.filter(s =>
    getSurveyCommentTypes(s).some(t => ctypeNorm(t) === 'NEGATIVO')).length
  const positivos = _surveys.filter(s =>
    getSurveyCommentTypes(s).some(t => ctypeNorm(t) === 'POSITIVO')).length
  document.getElementById('kpi-quejas').textContent = negativos
  document.getElementById('kpi-sug').textContent    = positivos
}

// ── Scores panel (dimension bars) ────────────────────────────
function renderScoresPanel() {
  const panel = document.getElementById('scores-panel')
  if (!panel) return

  const rows = QUESTIONS.map(q => {
    const vals = _surveys.map(s => s[q.key]).filter(v => v != null && v > 0)
    const avg  = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0
    const pct  = (avg/5)*100
    const cls  = pct >= 80 ? 'green' : pct >= 60 ? 'orange' : 'blue'
    return `
    <div class="score-row">
      <div class="score-lbl" title="${esc(q.label)}">${esc(q.label)}</div>
      <div class="score-bar-wrap">
        <div class="score-bar-fill ${cls}" style="width:${pct.toFixed(1)}%"></div>
      </div>
      <div class="score-pct">${avg > 0 ? avg.toFixed(1) : '—'}</div>
    </div>`
  }).join('')

  panel.innerHTML = rows
}

// ── Trend chart ───────────────────────────────────────────────
// Servicios comparables en la gráfica de tendencia — un color por área
const TREND_METRICS = [
  { k:'general',    l:'Servicio General', col:'q_servicio_general',    c:'#2563eb' },
  { k:'enfermeria', l:'Enfermería',       col:'q_atencion_enfermeria', c:'#db2777' },
  { k:'medico',     l:'Atención Médica',  col:'q_atencion_medico',     c:'#06b6d4' },
  { k:'alimentos',  l:'Alimentos',        col:'q_alimentos',           c:'#9333ea' },
  { k:'higiene',    l:'Higiene',          col:'q_higiene',             c:'#334155' },
]

// Franjas de fondo (semáforo por nivel de satisfacción, escala 1-5):
// ≥4.5 alto (~90%), 4.0-4.5 medio (~80%, mejorable), <4.0 bajo (foco de atención).
const TREND_ZONES = [
  { from:5,   to:4.5, color:'rgba(27,175,122,.12)' },  // verde
  { from:4.5, to:4.0, color:'rgba(245,158,11,.12)' },  // amarillo
  { from:4.0, to:1,   color:'rgba(220,38,38,.10)' },   // rojo
]
const trendZonesPlugin = {
  id: 'trendZones',
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea, scales } = chart
    const y = scales?.y
    if (!chartArea || !y) return
    ctx.save()
    TREND_ZONES.forEach(z => {
      const y1 = y.getPixelForValue(z.from), y2 = y.getPixelForValue(z.to)
      ctx.fillStyle = z.color
      ctx.fillRect(chartArea.left, Math.min(y1, y2), chartArea.right - chartArea.left, Math.abs(y2 - y1))
    })
    ctx.restore()
  }
}

function updateChart() {
  const checked = [...document.querySelectorAll('#metric-checks input:checked')].map(i => i.value)
  const chosen  = TREND_METRICS.filter(m => checked.includes(m.k))

  // Eje de meses común a todas las líneas
  const monthsSet = new Set()
  _surveys.forEach(s => { const ym = (s.survey_date||'').substring(0,7); if (ym) monthsSet.add(ym) })
  const labels = [...monthsSet].sort()

  const fmtLabel = ym => {
    const [y,m] = ym.split('-')
    const months = ['','Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
    return months[parseInt(m)] + ' ' + y.slice(2)
  }

  const datasets = chosen.map(m => {
    const byMonth = {}
    _surveys.forEach(s => {
      const ym = (s.survey_date||'').substring(0,7)
      const v  = s[m.col]
      if (ym && v != null && v > 0) (byMonth[ym] = byMonth[ym] || []).push(v)
    })
    const data = labels.map(ym => {
      const a = byMonth[ym]
      return a && a.length ? parseFloat((a.reduce((x,y)=>x+y,0)/a.length).toFixed(2)) : null
    })
    // Marcar los puntos por debajo de 4 (zona baja) con rombo y más grandes
    const pStyle = data.map(v => (v != null && v < 4) ? 'rectRot' : 'circle')
    const pRad   = data.map(v => v == null ? 0 : (v < 4 ? 6 : 3.5))
    const pBorder= data.map(v => (v != null && v < 4) ? '#991b1b' : m.c)
    return {
      label: m.l, data,
      borderColor: m.c, backgroundColor: m.c, pointBackgroundColor: m.c, pointBorderColor: pBorder,
      pointStyle: pStyle, pointRadius: pRad, pointBorderWidth: 1.5,
      borderWidth: 2.5, tension: .3, fill: false, spanGaps: true
    }
  })

  if (_chartTrend) _chartTrend.destroy()
  const ctx = document.getElementById('chart-trend')
  if (!ctx) return

  if (!datasets.length) {
    _chartTrend = new Chart(ctx, {
      type:'line', data:{ labels:[], datasets:[] },
      options:{ responsive:true, maintainAspectRatio:false,
        plugins:{ legend:{ display:false },
          title:{ display:true, text:'Selecciona al menos un servicio para comparar',
            color:'#94a3b8', font:{ size:13 } } } }
    })
    return
  }

  _chartTrend = new Chart(ctx, {
    type:'line',
    plugins:[trendZonesPlugin],
    data:{ labels: labels.map(fmtLabel), datasets },
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{ display:true, position:'top', labels:{ usePointStyle:false, font:{size:11}, boxWidth:22 } },
        tooltip:{ callbacks:{ label: c => ` ${c.dataset.label}: ${c.parsed.y ?? '—'}` } }
      },
      scales:{
        y:{ min:1, max:5, ticks:{ stepSize:.5, font:{size:11} }, grid:{ color:'rgba(0,0,0,.05)' } },
        x:{ ticks:{ font:{size:11} }, grid:{ color:'rgba(0,0,0,.04)' } }
      }
    }
  })
}

// ── Gráfica de comentarios positivos vs negativos por mes ─────────
function updateCommentsChart() {
  const byMonth = {}
  _surveys.forEach(s => {
    const ym = (s.survey_date||'').substring(0,7)
    if (!ym) return
    if (!byMonth[ym]) byMonth[ym] = { pos:0, neg:0 }
    getSurveyCommentTypes(s).forEach(t => {
      const n = ctypeNorm(t)
      if (n === 'POSITIVO')      byMonth[ym].pos++
      else if (n === 'NEGATIVO') byMonth[ym].neg++
    })
  })

  const labels = Object.keys(byMonth).sort()
  const fmtLabel = ym => {
    const [y,m] = ym.split('-')
    const months = ['','Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
    return months[parseInt(m)] + ' ' + y.slice(2)
  }
  const pos = labels.map(ym => byMonth[ym].pos)
  const neg = labels.map(ym => byMonth[ym].neg)

  if (_chartComments) _chartComments.destroy()
  const ctx = document.getElementById('chart-comments')
  if (!ctx) return

  _chartComments = new Chart(ctx, {
    type:'line',
    data:{ labels: labels.map(fmtLabel), datasets:[
      { label:'Positivos', data:pos, borderColor:'#1baf7a', backgroundColor:'rgba(27,175,122,.12)',
        pointBackgroundColor:'#1baf7a', borderWidth:2.5, pointRadius:4, tension:.3, fill:true },
      { label:'Negativos', data:neg, borderColor:'#dc2626', backgroundColor:'rgba(220,38,38,.10)',
        pointBackgroundColor:'#dc2626', borderWidth:2.5, pointRadius:4, tension:.3, fill:true },
    ]},
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{ display:true, position:'top', labels:{ usePointStyle:true, font:{size:11}, boxWidth:14 } },
        tooltip:{ callbacks:{ label: c => ` ${c.dataset.label}: ${c.parsed.y}` } }
      },
      scales:{
        y:{ beginAtZero:true, ticks:{ precision:0, font:{size:11} }, grid:{ color:'rgba(0,0,0,.05)' } },
        x:{ ticks:{ font:{size:11} }, grid:{ color:'rgba(0,0,0,.04)' } }
      }
    }
  })
}

// ── Table ─────────────────────────────────────────────────────
function renderTable() {
  const tbody = document.getElementById('enc-tbody')
  const start = (_page - 1) * PAGE_SIZE
  const page  = _filtered.slice(start, start + PAGE_SIZE)

  if (_filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="table-empty">
      <i class="fa-solid fa-face-sad-tear"></i>
      <strong>Sin encuestas</strong>Sin resultados para los filtros seleccionados.</td></tr>`
    renderPagination()
    return
  }

  tbody.innerHTML = page.map(s => {
    const enf = s.q_atencion_enfermeria
    const med = s.q_atencion_medico
    const gen = s.q_servicio_general
    const rec = s.would_recommend
    const types = getSurveyCommentTypes(s)
    const typeBadges = types.length
      ? types.map(ct => {
          const norm = ctypeNorm(ct)
          return `<span class="comment-badge ${ctypeBadge(norm)}">${ctypeIcon(norm)} ${ctypeLabel(norm)}</span>`
        }).join(' ')
      : '—'
    return `
    <tr style="cursor:pointer" onclick="openDetail('${s.id}')">
      <td style="white-space:nowrap">${fmtDate(s.survey_date)}</td>
      <td>
        <div class="patient-name">${esc(s.patient_name||'Anónimo')}</div>
        <div class="patient-meta">${esc(s.doctor_name||'—')} · ${esc(s.room_number||'—')}</div>
      </td>
      <td><span class="area-badge">${esc(areaShort(s.area))}</span></td>
      <td class="center">${ratingBadge(enf)}</td>
      <td class="center">${ratingBadge(med)}</td>
      <td class="center">${ratingBadge(gen)}</td>
      <td class="center">${rec===true?'<span class="recommend-yes">✅ Sí</span>':rec===false?'<span class="recommend-no">❌ No</span>':'—'}</td>
      <td>${typeBadges}</td>
      <td class="center">
        <button class="btn-action" onclick="event.stopPropagation();openDetail('${s.id}')" title="Ver detalle">
          <i class="fa-solid fa-eye"></i>
        </button>
      </td>
    </tr>`
  }).join('')

  renderPagination()
}

function ratingBadge(v) {
  if (!v) return '<span style="color:var(--txt3)">—</span>'
  const cls = v>=5?'rating-5':v>=4?'rating-4':v>=3?'rating-3':v>=2?'rating-2':'rating-1'
  return `<span class="rating-badge ${cls}">${v}</span>`
}

function areaShort(area) {
  if (!area) return '—'
  return area.replace('Central ','').replace('Unidad de Terapia Intensiva','UTI')
}

function renderPagination() {
  const pag  = document.getElementById('pagination')
  const pages = Math.ceil(_filtered.length / PAGE_SIZE)
  if (pages <= 1) { pag.innerHTML=''; return }
  let html = ''
  if (_page > 1) html += `<button class="page-btn" onclick="goPage(${_page-1})"><i class="fa-solid fa-chevron-left"></i></button>`
  const start = Math.max(1, _page-2)
  const end   = Math.min(pages, _page+2)
  if (start > 1) html += `<button class="page-btn" onclick="goPage(1)">1</button>${start>2?'<span style="padding:0 4px;color:var(--txt3)">…</span>':''}`
  for (let i=start;i<=end;i++)
    html += `<button class="page-btn${i===_page?' active':''}" onclick="goPage(${i})">${i}</button>`
  if (end < pages) html += `${end<pages-1?'<span style="padding:0 4px;color:var(--txt3)">…</span>':''}<button class="page-btn" onclick="goPage(${pages})">${pages}</button>`
  if (_page < pages) html += `<button class="page-btn" onclick="goPage(${_page+1})"><i class="fa-solid fa-chevron-right"></i></button>`
  pag.innerHTML = html
}

function goPage(p) { _page = p; renderTable(); window.scrollTo(0,0) }

// ── Detail modal ──────────────────────────────────────────────
function openDetail(id) {
  const s = _surveys.find(x => x.id === id)
  if (!s) return

  setText('d-patient-name', s.patient_name || 'Paciente anónimo')
  document.getElementById('d-survey-meta').textContent =
    fmtDate(s.survey_date) + (s.area ? ' · ' + s.area : '') + (s.room_number ? ' · Hab. ' + s.room_number : '')

  // Scores grid
  const grid = document.getElementById('d-scores-grid')
  grid.innerHTML = QUESTIONS.map(q => {
    const val = s[q.key]
    const lbl = val ? RATING_LABEL[val] || val : '—'
    const cls = val>=5?'rating-5':val>=4?'rating-4':val>=3?'rating-3':val>=2?'rating-2':val>=1?'rating-1':''
    return `
    <div class="ds-item">
      <div class="ds-lbl">${esc(q.label)}</div>
      <div class="ds-val"><span class="rating-badge ${cls}" style="font-size:.786rem">${val?val+' — '+lbl:'—'}</span></div>
    </div>`
  }).join('')

  // Recommend
  const recEl = document.getElementById('d-recommend')
  recEl.innerHTML = s.would_recommend===true
    ? '<span class="recommend-yes"><i class="fa-solid fa-check-circle"></i> Sí regresaría o recomendaría el hospital</span>'
    : s.would_recommend===false
      ? '<span class="recommend-no"><i class="fa-solid fa-circle-xmark"></i> No regresaría ni recomendaría</span>'
      : '—'

  // Comments — support multiple
  const comments = getCommentsList(s)
  const cb = document.getElementById('d-comment-block')
  if (comments.length > 0) {
    const plural = comments.length > 1
    cb.style.display = 'block'
    cb.innerHTML =
      `<div class="section-sep"><i class="fa-solid fa-comments"></i> Comentario${plural?'s':''}</div>` +
      comments.map(c => {
        const ct   = ctypeNorm(c.type)
        const cls  = ctypeClass(ct)
        const bcls = ctypeBadge(ct)
        const icon = ctypeIcon(ct)
        return `
        <div class="comment-card ${cls}" style="margin-bottom:8px">
          <div class="comment-head">
            ${ct ? `<span class="comment-badge ${bcls}">${icon} ${ctypeLabel(ct)}</span>` : ''}
            ${c.category ? `<span class="badge-categoria">${esc(c.category)}</span>` : ''}
          </div>
          <div class="comment-txt">${esc(c.text)}</div>
        </div>`
      }).join('')
  } else {
    cb.style.display = 'none'
  }

  // Info tab
  setText('d-patient', s.patient_name||'—')
  setText('d-room',    s.room_number||'—')
  setText('d-doctor',  s.doctor_name||'—')
  setText('d-area',    s.area||'—')
  setText('d-date',    fmtDate(s.survey_date))
  setText('d-id',      s.external_id || s.id)

  // Reset to first tab
  document.querySelectorAll('#modal-detail .tab-btn').forEach((b,i) => b.classList.toggle('active',i===0))
  document.querySelectorAll('#modal-detail .tab-panel').forEach((p,i) => p.classList.toggle('active',i===0))

  openModal('modal-detail')
}

// ── New survey form — area → rooms ────────────────────────────
function onAreaChange() {
  const area = document.getElementById('n-area')?.value
  const dl   = document.getElementById('n-room-list')
  const roomInput = document.getElementById('n-room')
  if (!dl) return

  const rooms = ROOMS_BY_AREA[area] || []
  dl.innerHTML = rooms.map(r => `<option value="${r}">`).join('')

  if (roomInput) {
    roomInput.placeholder = rooms.length ? 'Seleccionar habitación…' : 'Sin habitaciones registradas'
    // Clear room if it no longer belongs to the chosen area
    if (rooms.length > 0 && roomInput.value && !rooms.includes(roomInput.value)) {
      roomInput.value = ''
    }
  }
}

// ── New survey form — multi-comment blocks ────────────────────
function _saveCommentTexts() {
  _comments.forEach((c, i) => {
    const textEl = document.getElementById(`cb-text-${i}`)
    if (textEl) c.text = textEl.value
    const catEl = document.getElementById(`cb-cat-${i}`)
    if (catEl) c.category = catEl.value
  })
}

function addCommentBlock() {
  _saveCommentTexts()
  _comments.push({ type: 'NEGATIVO', category: '', text: '' })
  renderCommentBlocks()
}

function removeCommentBlock(idx) {
  _saveCommentTexts()
  _comments.splice(idx, 1)
  renderCommentBlocks()
}

function setBlockType(idx, type) {
  _saveCommentTexts()
  _comments[idx].type = type
  renderCommentBlocks()
}

function renderCommentBlocks() {
  const container = document.getElementById('comments-container')
  const noMsg     = document.getElementById('no-comments-msg')
  if (!container) return

  if (_comments.length === 0) {
    container.innerHTML = ''
    if (noMsg) noMsg.style.display = 'block'
    return
  }
  if (noMsg) noMsg.style.display = 'none'

  container.innerHTML = _comments.map((c, idx) => {
    const types  = ['POSITIVO','NEGATIVO']
    const icons  = { POSITIVO:'🟢', NEGATIVO:'🔴' }
    const labels = { POSITIVO:'Positivo', NEGATIVO:'Negativo' }
    const typeBtns = types.map(t => {
      const active = c.type === t ? 'active-' + t.toLowerCase() : ''
      return `<button type="button" class="ctype-btn ${active}"
                onclick="setBlockType(${idx},'${t}')">${icons[t]} ${labels[t]}</button>`
    }).join('')

    return `<div class="comment-block" id="cb-${idx}">
      <div class="cb-head">
        <span class="cb-num"><i class="fa-solid fa-comment"></i> Comentario ${idx + 1}</span>
        <button type="button" class="cb-remove" onclick="removeCommentBlock(${idx})" title="Quitar comentario">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div class="ctype-row" style="margin-bottom:10px">${typeBtns}</div>
      <div class="form-row">
        <div class="field">
          <label>Categoría</label>
          <select id="cb-cat-${idx}" onchange="_comments[${idx}].category=this.value">
            ${CAT_OPTIONS_HTML}
          </select>
        </div>
      </div>
      <div class="form-row one">
        <div class="field">
          <label>Texto del comentario</label>
          <textarea id="cb-text-${idx}" rows="2"
            placeholder="Escriba aquí el comentario del paciente…"
            oninput="_comments[${idx}].text=this.value">${esc(c.text || '')}</textarea>
        </div>
      </div>
    </div>`
  }).join('')

  // Restore select values (innerHTML resets them)
  _comments.forEach((c, idx) => {
    const catSel = document.getElementById(`cb-cat-${idx}`)
    if (catSel && c.category) catSel.value = c.category
  })
}

// ── New survey form — build & reset ──────────────────────────
function buildRatingQuestions() {
  const OPTS = ['Excelente','Bueno','Regular','Malo','Pésimo']
  const container = document.getElementById('rating-questions')
  if (!container) return
  container.innerHTML = QUESTIONS.map(q => `
    <div class="rating-q-row">
      <div class="rating-q-lbl">${esc(q.label)}</div>
      <div class="rating-options">
        ${OPTS.map((o,i) => {
          const val = 5 - i
          return `<div class="rating-opt opt-${val}">
            <input type="radio" name="${q.key}" id="${q.key}_${val}" value="${val}">
            <label for="${q.key}_${val}" title="${o}">${o.charAt(0)}</label>
          </div>`
        }).join('')}
      </div>
    </div>`).join('')
}

function setTodayDate() {
  const el = document.getElementById('n-date')
  if (el) el.value = new Date().toISOString().split('T')[0]
}

function openNewSurvey() {
  // Reset all fields
  QUESTIONS.forEach(q => { document.querySelectorAll(`[name="${q.key}"]`).forEach(r => r.checked=false) })
  document.getElementById('n-patient').value = ''
  document.getElementById('n-room').value    = ''
  document.getElementById('n-doctor').value  = ''
  document.getElementById('n-area').value    = ''
  document.getElementById('n-room-list').innerHTML = ''
  document.getElementById('n-room').placeholder = 'Selecciona área primero…'
  const rec = document.querySelector('[name="n-rec"][value="SI"]')
  if (rec) rec.checked = true
  _comments = []
  renderCommentBlocks()
  setTodayDate()
  openModal('modal-new')
}

async function submitNewSurvey() {
  const area = document.getElementById('n-area')?.value
  const date = document.getElementById('n-date')?.value
  if (!area) { showToast('El área/servicio es obligatoria.','red'); return }
  if (!date) { showToast('La fecha es obligatoria.','red'); return }

  // Save any unsaved textarea values
  _saveCommentTexts()

  // Filter out comment blocks with no text
  const validComments = _comments.filter(c => c.text && c.text.trim())

  // Primary comment fields (first valid comment, for backward compatibility)
  const primary = validComments[0] || null

  const payload = {
    patient_name:     document.getElementById('n-patient')?.value.trim() || null,
    room_number:      document.getElementById('n-room')?.value.trim()    || null,
    doctor_name:      document.getElementById('n-doctor')?.value.trim()  || null,
    area,
    survey_date:      date,
    would_recommend:  document.querySelector('[name="n-rec"]:checked')?.value === 'SI',
    comment_type:     primary ? primary.type    || null : null,
    comment_category: primary ? primary.category|| null : null,
    comments:         primary ? primary.text.trim()     : null,
    comments_detail:  validComments.length > 0 ? validComments : null,
    created_by:       _user.id
  }

  QUESTIONS.forEach(q => {
    const checked = document.querySelector(`[name="${q.key}"]:checked`)
    payload[q.key] = checked ? parseInt(checked.value) : null
  })

  const btn = document.getElementById('btn-save-new')
  btn.disabled = true
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando…'

  const { error } = await db.from('satisfaction_surveys').insert(payload)
  if (error) {
    showToast('Error: ' + error.message, 'red')
    btn.disabled = false
    btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Guardar Encuesta'
    return
  }

  showToast('Encuesta guardada correctamente.', 'green')
  closeModal('modal-new')
  btn.disabled = false
  btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Guardar Encuesta'
  await loadSurveys()
}

// ── Export CSV ────────────────────────────────────────────────
function exportCSV() {
  const cols = ['survey_date','patient_name','room_number','doctor_name','area',
    ...QUESTIONS.map(q=>q.key),'would_recommend','comment_type','comment_category','comments']
  const header = ['Fecha','Paciente','Habitación','Médico','Área',
    ...QUESTIONS.map(q=>q.label),'Recomendaría','Tipo Comentario','Categoría','Comentarios']
  const rows = [header, ..._filtered.map(s =>
    cols.map(c => {
      const v = s[c]
      if (v === true) return 'SI'
      if (v === false) return 'NO'
      if (typeof v === 'string' && v.includes(',')) return '"' + v.replace(/"/g,'""') + '"'
      return v ?? ''
    })
  )]
  const csv  = rows.map(r => r.join(',')).join('\n')
  const blob = new Blob(['\uFEFF'+csv], {type:'text/csv;charset=utf-8'})
  const url  = URL.createObjectURL(blob)
  const a    = Object.assign(document.createElement('a'), {href:url, download:'encuestas_satisfaccion.csv'})
  a.click(); URL.revokeObjectURL(url)
}

// ── Filters init ──────────────────────────────────────────────
function buildAreaFilter() {
  const areas = [...new Set(_surveys.map(s=>s.area).filter(Boolean))].sort()
  const sel = document.getElementById('f-area')
  if (!sel) return
  const cur = sel.value
  sel.innerHTML = '<option value="">Todas las áreas</option>' +
    areas.map(a=>`<option value="${esc(a)}"${a===cur?' selected':''}>${esc(a)}</option>`).join('')
}

function buildMonthFilter() {
  const months = [...new Set(_surveys.map(s=>(s.survey_date||'').substring(0,7)).filter(Boolean))].sort().reverse()
  const sel = document.getElementById('f-month')
  if (!sel) return
  const fmtM = ym => { const [y,m]=ym.split('-'); const ms=['','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']; return ms[parseInt(m)]+' '+y }
  sel.innerHTML = '<option value="">Todos los meses</option>' +
    months.map(ym=>`<option value="${ym}">${fmtM(ym)}</option>`).join('')
}

function buildExportMonthFilter() {
  const months = [...new Set(_surveys.map(s=>(s.survey_date||'').substring(0,7)).filter(Boolean))].sort().reverse()
  const sel = document.getElementById('exp-pos-month')
  if (!sel) return
  const fmtM = ym => { const [y,m]=ym.split('-'); const ms=['','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']; return ms[parseInt(m)]+' '+y }
  const cur = sel.value
  sel.innerHTML = '<option value="">Todos los meses</option>' +
    months.map(ym=>`<option value="${ym}"${ym===cur?' selected':''}>${fmtM(ym)}</option>`).join('')
}

// ── Exportar comentarios positivos de un mes ──────────────────
function exportPositivos() {
  const monthVal = document.getElementById('exp-pos-month')?.value || ''

  // Recopilar comentarios POSITIVO (o legacy FELICITACION / SUGERENCIA)
  const rows = [['Fecha','Paciente','Habitación','Médico','Área','Categoría','Comentario']]

  _surveys.forEach(s => {
    // Filtrar por mes si se seleccionó uno
    if (monthVal && (s.survey_date||'').substring(0,7) !== monthVal) return

    getCommentsList(s).forEach(c => {
      if (ctypeNorm(c.type) !== 'POSITIVO') return
      if (!c.text || !c.text.trim()) return
      rows.push([
        s.survey_date || '',
        s.patient_name || 'Anónimo',
        s.room_number  || '',
        s.doctor_name  || '',
        s.area         || '',
        c.category     || '',
        c.text.trim()
      ])
    })
  })

  if (rows.length <= 1) {
    showToast('No hay comentarios positivos para exportar' +
      (monthVal ? ' en el mes seleccionado.' : '.'), 'red')
    return
  }

  // Nombre de archivo con mes
  const fmtSlug = ym => {
    if (!ym) return ''
    const [y,m] = ym.split('-')
    const ms = ['','enero','febrero','marzo','abril','mayo','junio',
                'julio','agosto','septiembre','octubre','noviembre','diciembre']
    return `_${ms[parseInt(m)]}_${y}`
  }

  const csv = rows.map(r => r.map(v => {
    const s = String(v ?? '')
    return (s.includes(',') || s.includes('"') || s.includes('\n'))
      ? '"' + s.replace(/"/g,'""') + '"'
      : s
  }).join(',')).join('\n')

  const blob = new Blob(['﻿'+csv], {type:'text/csv;charset=utf-8'})
  const url  = URL.createObjectURL(blob)
  const a    = Object.assign(document.createElement('a'), {
    href: url,
    download: `comentarios_positivos${fmtSlug(monthVal)}.csv`
  })
  a.click()
  URL.revokeObjectURL(url)

  const n = rows.length - 1
  showToast(`${n} comentario${n!==1?'s':''} positivo${n!==1?'s':''} exportado${n!==1?'s':''}.`, 'green')
}

// ── Helpers ───────────────────────────────────────────────────
function showTableLoading() {
  document.getElementById('enc-tbody').innerHTML =
    `<tr><td colspan="9" class="table-empty"><i class="fa-solid fa-spinner fa-spin"></i><strong>Cargando…</strong></td></tr>`
}
function showTableError(msg) {
  document.getElementById('enc-tbody').innerHTML =
    `<tr><td colspan="9" class="table-empty"><i class="fa-solid fa-triangle-exclamation"></i><strong>Error al cargar</strong>${esc(msg)}</td></tr>`
}
function openModal(id)  { document.getElementById(id)?.classList.add('open') }
function closeModal(id) { document.getElementById(id)?.classList.remove('open') }
function switchTab(panelId, btn) {
  const modal = btn.closest('.modal, .layout')
  modal.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'))
  modal.querySelectorAll('.tab-panel').forEach(p=>p.classList.remove('active'))
  btn.classList.add('active')
  document.getElementById(panelId)?.classList.add('active')
}
function fmtDate(d) {
  if (!d) return '—'
  return new Date(d+'T12:00:00').toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'})
}
function setText(id, val) { const el=document.getElementById(id); if(el) el.textContent=val??'—' }
function esc(s) {
  if (!s) return ''
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}
function showToast(msg, color='green') {
  const old=document.getElementById('sgc-toast'); if(old) old.remove()
  const bg=color==='green'?'#16a34a':color==='red'?'#dc2626':'#2563eb'
  const t=document.createElement('div')
  t.id='sgc-toast'
  t.style.cssText=`position:fixed;bottom:28px;right:28px;z-index:9999;background:${bg};color:#fff;
    padding:13px 22px;border-radius:12px;font-size:.857rem;font-weight:600;font-family:var(--font);
    box-shadow:0 8px 28px rgba(0,0,0,.22);max-width:380px;line-height:1.4;`
  t.textContent=msg; document.body.appendChild(t)
  setTimeout(()=>t.remove(),3800)
}

// Close modal on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => { if (e.target===overlay) overlay.classList.remove('open') })
})

initSat()
