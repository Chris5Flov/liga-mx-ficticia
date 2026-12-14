// ============================================================================
// APP.JS — Liga MX Ficticia (v3 - Cronología Local + Sorteador UCL Adaptable)
// ============================================================================

const STORAGE_KEY = 'liga_mx_ficticia_db_v1';

const TORNEOS_LOCALES_DEFAULT = [
  { id: 't_liga_1', nombre: 'Liga MX - 1ª División', categoria: 'LIGA_MX', confederacion: 'LIGA_MX', nivel: 1, trofeoUrl: '' },
  { id: 't_liga_2', nombre: 'Liga MX - 2ª División', categoria: 'LIGA_MX', confederacion: 'LIGA_MX', nivel: 2, trofeoUrl: '' },
  { id: 't_liga_3', nombre: 'Liga MX - 3ª División', categoria: 'LIGA_MX', confederacion: 'LIGA_MX', nivel: 3, trofeoUrl: '' },
  { id: 't_copa_mx', nombre: 'Copa MX', categoria: 'LIGA_MX', confederacion: 'LIGA_MX', nivel: 2, trofeoUrl: '' },
  { id: 't_campeon_campeones', nombre: 'Campeón de Campeones', categoria: 'LIGA_MX', confederacion: 'LIGA_MX', nivel: 1, trofeoUrl: '' }
];

const ESTADO_INICIAL = {
  clubes: [],
  torneos: TORNEOS_LOCALES_DEFAULT,
  ediciones: [],
  movimientos: [],
  partidosSimulados: []
};

let db = cargarDB();
let modoMuroActual = 'CRONOLOGICO';
let rondasBuilderTemp = [];
let ultimoResultadoSimulado = null;
let bombosActuales = [[], [], [], [], [], [], [], []];
let ultimoSorteoGrupos = [];
let ultimasJornadasUCL = [];

// ----------------------------------------------------------------------------
// PERSISTENCIA Y UTILIDADES
// ----------------------------------------------------------------------------
function cargarDB() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ESTADO_INICIAL));
      return JSON.parse(JSON.stringify(ESTADO_INICIAL));
    }
    return JSON.parse(raw);
  } catch (e) {
    return JSON.parse(JSON.stringify(ESTADO_INICIAL));
  }
}

function guardarDB() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function generarId(prefijo) {
  return `${prefijo}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
}

function leerArchivoComoBase64(inputElement) {
  return new Promise((resolve) => {
    if (!inputElement || !inputElement.files || !inputElement.files[0]) {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.readAsDataURL(inputElement.files[0]);
  });
}

function obtenerClubesLigaMX() {
  return db.clubes.filter(c => !c.ambito || c.ambito === 'LIGA_MX');
}

function obtenerTorneosLigaMX() {
  return db.torneos.filter(t => !t.categoria || t.categoria === 'LIGA_MX');
}

function obtenerClub(id) {
  return db.clubes.find(c => c.id === id) || null;
}

function obtenerTorneo(id) {
  return db.torneos.find(t => t.id === id) || null;
}

function renderEscudoImg(url, alt, size = 48) {
  if (url && url.trim() !== '') {
    return `<img src="${url}" alt="${alt}" width="${size}" height="${size}" style="object-fit:contain;vertical-align:middle;">`;
  }
  const iniciales = (alt || 'CL').substring(0, 3).toUpperCase();
  return `<span style="display:inline-block;width:${size}px;height:${size}px;line-height:${size}px;border:1px solid #000;text-align:center;font-weight:bold;vertical-align:middle;font-size:${Math.max(10, Math.floor(size * 0.35))}px;">${iniciales}</span>`;
}

function renderEstrellasTexto(rating) {
  const r = Math.max(0, Math.min(5, Number(rating) || 0));
  const llenas = Math.floor(r);
  const media = (r - llenas) >= 0.5 ? 1 : 0;
  const vacias = 5 - llenas - media;
  return `${'★'.repeat(llenas)}${media ? '½' : ''}${'☆'.repeat(vacias)} (${r.toFixed(1)} ★)`;
}

// ----------------------------------------------------------------------------
// MOTOR DE RATING DINÁMICO (0.0 a 5.0 ★) Y ESTATUS NARRATIVO
// ----------------------------------------------------------------------------
function calcularPerfilDinamicoClub(club) {
  if (!club) return { rating: 0, estatus: 'Sin datos', desglose: {} };

  if (club.estrellasManual !== null && club.estrellasManual !== '' && !isNaN(Number(club.estrellasManual))) {
    const manual = Math.max(0, Math.min(5, Number(club.estrellasManual)));
    return {
      rating: Math.round(manual * 2) / 2,
      estatus: 'Ajuste Manual',
      desglose: { manual }
    };
  }

  const gen = Number(club.generacion) || 1;
  const ptsLongevidad = gen === 1 ? 0.5 : gen === 2 ? 0.35 : gen === 3 ? 0.2 : 0.0;

  let ptsPalmares = 0;
  db.ediciones.forEach(ed => {
    const torneo = obtenerTorneo(ed.torneoId);
    if (!torneo || torneo.categoria !== 'LIGA_MX') return;
    const esPrimera = torneo.id === 't_liga_1';
    if (ed.campeonId === club.id) {
      ptsPalmares += esPrimera ? 0.35 : 0.15;
    } else if (ed.subcampeonId === club.id) {
      ptsPalmares += esPrimera ? 0.15 : 0.05;
    }
  });
  ptsPalmares = Math.min(1.0, ptsPalmares);
  const sueloHistorico = ptsLongevidad + ptsPalmares;

  let ptsDivision = 1.0;
  if (club.divisionActual === '1ª División') ptsDivision = 1.5;
  else if (club.divisionActual === '2ª División') ptsDivision = 0.9;
  else if (club.divisionActual === '3ª División') ptsDivision = 0.4;
  else ptsDivision = 0.1;

  const idsLocales = new Set(obtenerTorneosLigaMX().map(t => t.id));
  const edicionesOrdenadas = db.ediciones
    .filter(e => idsLocales.has(e.torneoId))
    .sort((a, b) => b.numeroEdicion - a.numeroEdicion);
  const recientes = edicionesOrdenadas.slice(0, 12);
  let ptsRecientes = 0;
  recientes.forEach(ed => {
    if (ed.campeonId === club.id) ptsRecientes += 0.5;
    else if (ed.subcampeonId === club.id) ptsRecientes += 0.3;
    else if (ed.tercerLugarId === club.id) ptsRecientes += 0.15;
  });
  ptsRecientes = Math.min(1.5, ptsRecientes);

  const racha = Math.max(-0.5, Math.min(0.5, Number(club.rachaVivo) || 0));

  const sinHistorial = edicionesOrdenadas.length === 0;
  let total = sinHistorial
    ? (Number(club.estrellasBase) || 2.5) + racha
    : (sueloHistorico + ptsDivision + ptsRecientes + racha);

  total = Math.max(0.5, Math.min(5.0, total));
  const ratingRedondeado = Math.round(total * 2) / 2;

  let estatus = 'Estable';
  if (sueloHistorico >= 0.8 && (club.divisionActual === '2ª División' || club.divisionActual === '3ª División')) {
    estatus = 'Gigante en Crisis (Mística Alta)';
  } else if (racha >= 0.3) {
    estatus = 'Enrachado (Repunte)';
  } else if (racha <= -0.3) {
    estatus = 'En Bajón de Forma';
  } else if (ratingRedondeado >= 4.5) {
    estatus = 'Potencia / Candidato';
  } else if (sueloHistorico >= 0.8 && ptsRecientes === 0 && !sinHistorial) {
    estatus = 'Histórico en Sequía';
  }

  return {
    rating: ratingRedondeado,
    estatus,
    desglose: { sueloHistorico, ptsDivision, ptsRecientes, racha }
  };
}

// ----------------------------------------------------------------------------
// NAVEGACIÓN ENTRE VISTAS
// ----------------------------------------------------------------------------
function mostrarVista(idVista) {
  document.querySelectorAll('.vista-principal').forEach(sec => {
    sec.style.display = 'none';
  });
  const target = document.getElementById(idVista);
  if (target) target.style.display = 'block';

  if (idVista === 'vista-muro') {
    llenarSelectoresTorneos();
    renderMuro();
  } else if (idVista === 'vista-simulador') {
    llenarSelectoresTorneos();
    llenarSelectoresSimulador();
    renderHistorialSimulador();
  } else if (idVista === 'vista-torneos') {
    llenarSelectoresTorneos();
    renderListaTorneosCRUD();
    renderListaEdiciones();
  } else if (idVista === 'vista-clubes') {
    renderGridClubes();
  } else if (idVista === 'vista-sorteos') {
    llenarSelectorClubesBombos();
    renderConstructorBombos();
  }
}

function llenarSelectoresTorneos() {
  const selectMuro = document.getElementById('muro-select-torneo');
  const selectSim = document.getElementById('sim-torneo');
  const selectEd = document.getElementById('ediciones-select-torneo');

  const valMuro = selectMuro.value;
  const valSim = selectSim.value;
  const valEd = selectEd.value;

  const locales = obtenerTorneosLigaMX();

  selectMuro.innerHTML = `
    <optgroup label="Resumen Acumulado">
      <option value="ALL_LIGA_MX">★ PALMARÉS GENERAL LIGA MX (Todos los Torneos)</option>
    </optgroup>
    <optgroup label="Competencias Liga MX">
      ${locales.map(t => `<option value="${t.id}">${t.nombre}</option>`).join('')}
    </optgroup>
  `;
  if (valMuro && [...selectMuro.options].some(o => o.value === valMuro)) {
    selectMuro.value = valMuro;
  } else {
    selectMuro.value = 't_liga_1';
  }

  const opcionesSimples = locales.map(t => `<option value="${t.id}">${t.nombre}</option>`).join('');
  selectSim.innerHTML = opcionesSimples;
  if (valSim && locales.some(t => t.id === valSim)) selectSim.value = valSim;

  selectEd.innerHTML = opcionesSimples;
  if (valEd && locales.some(t => t.id === valEd)) selectEd.value = valEd;
}

// ----------------------------------------------------------------------------
// VISTA 1: MURO DE CAMPEONES (10 POR FILA, AGRUPADO Y PALMARÉS GENERAL)
// ----------------------------------------------------------------------------
function cambiarModoMuro(modo) {
  modoMuroActual = modo;
  renderMuro();
}

function renderMuro() {
  const torneoId = document.getElementById('muro-select-torneo').value || 't_liga_1';
  const ordenCrono = document.getElementById('muro-orden-crono').value;
  const filtroClubId = document.getElementById('muro-filtro-club').value;
  const contenedor = document.getElementById('muro-contenedor');
  const infoTrofeo = document.getElementById('muro-info-trofeo');

  const clubesLocales = obtenerClubesLigaMX();
  const selectFiltroClub = document.getElementById('muro-filtro-club');
  const prevClub = selectFiltroClub.value;
  selectFiltroClub.innerHTML = `<option value="">-- Todos los clubes --</option>` +
    clubesLocales.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
  selectFiltroClub.value = prevClub;

  if (torneoId === 'ALL_LIGA_MX') {
    infoTrofeo.innerHTML = `<strong>Vitrina General Acumulada Liga MX</strong>`;
    renderPalmaresGeneralLigaMX(contenedor);
    return;
  }

  const torneo = obtenerTorneo(torneoId);
  if (torneo) {
    infoTrofeo.innerHTML = `
      ${torneo.trofeoUrl ? `<img src="${torneo.trofeoUrl}" alt="Trofeo" width="56" height="56" style="object-fit:contain;"><br>` : ''}
      <strong>${torneo.nombre}</strong>
    `;
  }

  let edicionesTorneo = db.ediciones.filter(e => e.torneoId === torneoId);
  edicionesTorneo.sort((a, b) => ordenCrono === 'ASC'
    ? a.numeroEdicion - b.numeroEdicion
    : b.numeroEdicion - a.numeroEdicion
  );

  if (edicionesTorneo.length === 0) {
    contenedor.innerHTML = `<p>Aún no hay ediciones registradas para <strong>${torneo ? torneo.nombre : ''}</strong>. Ve a <em>3. Torneos y Ediciones</em> para agregar la Edición 1.</p>`;
    return;
  }

  if (modoMuroActual === 'TABLA') {
    renderTablaPalmaresTorneo(torneo, edicionesTorneo, contenedor);
    return;
  }

  let listaParaMuro = [];
  if (modoMuroActual === 'CRONOLOGICO') {
    listaParaMuro = edicionesTorneo;
  } else if (modoMuroActual === 'MAS_GANADOR') {
    const ranking = calcularRankingTorneo(edicionesTorneo);
    ranking.forEach(item => {
      const edsClub = edicionesTorneo.filter(e => e.campeonId === item.club.id);
      listaParaMuro.push(...edsClub);
    });
  }

  let html = `<table width="100%" border="1" cellpadding="6" cellspacing="0">`;
  for (let i = 0; i < listaParaMuro.length; i += 10) {
    const fila = listaParaMuro.slice(i, i + 10);
    html += `<tr>`;
    for (let col = 0; col < 10; col++) {
      const ed = fila[col];
      if (!ed) {
        html += `<td width="10%" align="center">&nbsp;</td>`;
        continue;
      }
      const campeon = obtenerClub(ed.campeonId);
      const sub = obtenerClub(ed.subcampeonId);
      const atenuado = filtroClubId && filtroClubId !== ed.campeonId ? 'opacity:0.25;' : '';
      html += `
        <td width="10%" align="center" valign="top" style="${atenuado} cursor:pointer;"
            title="Ed. ${ed.numeroEdicion} | Campeón: ${campeon ? campeon.nombre : '?'} | Subcampeón: ${sub ? sub.nombre : '-'}"
            onclick="abrirDetalleEdicion('${ed.id}')">
          ${renderEscudoImg(campeon ? campeon.escudoUrl : '', campeon ? campeon.nombre : '?', 52)}<br>
          <strong>Ed. ${ed.numeroEdicion}</strong><br>
          <small>${campeon ? (campeon.siglas || campeon.nombre) : '?'}</small>
        </td>
      `;
    }
    html += `</tr>`;
  }
  html += `</table>`;
  contenedor.innerHTML = html;
}

function calcularRankingTorneo(edicionesTorneo) {
  const mapa = {};
  edicionesTorneo.forEach(ed => {
    [ed.campeonId, ed.subcampeonId, ed.tercerLugarId].forEach(cid => {
      if (cid && !mapa[cid]) {
        const club = obtenerClub(cid);
        if (club) {
          mapa[cid] = { club, titulos: 0, subcampeonatos: 0, terceros: 0, ultimoTitulo: 0, edicionesGanadas: [] };
        }
      }
    });
    if (ed.campeonId && mapa[ed.campeonId]) {
      mapa[ed.campeonId].titulos++;
      mapa[ed.campeonId].edicionesGanadas.push(`Ed. ${ed.numeroEdicion}`);
      if (ed.numeroEdicion > mapa[ed.campeonId].ultimoTitulo) {
        mapa[ed.campeonId].ultimoTitulo = ed.numeroEdicion;
      }
    }
    if (ed.subcampeonId && mapa[ed.subcampeonId]) {
      mapa[ed.subcampeonId].subcampeonatos++;
    }
    if (ed.tercerLugarId && mapa[ed.tercerLugarId]) {
      mapa[ed.tercerLugarId].terceros++;
    }
  });

  return Object.values(mapa).sort((a, b) => {
    if (b.titulos !== a.titulos) return b.titulos - a.titulos;
    if (b.subcampeonatos !== a.subcampeonatos) return b.subcampeonatos - a.subcampeonatos;
    if (b.terceros !== a.terceros) return b.terceros - a.terceros;
    return b.ultimoTitulo - a.ultimoTitulo;
  });
}

function renderTablaPalmaresTorneo(torneo, edicionesTorneo, contenedor) {
  const ranking = calcularRankingTorneo(edicionesTorneo);
  let html = `
    <table width="100%" border="1" cellpadding="6" cellspacing="0">
      <tr>
        <th>Pos</th>
        <th>Club</th>
        <th>Estrellas del Torneo</th>
        <th>1° Títulos</th>
        <th>2° Subcampeonatos</th>
        <th>3° Tercer Lugar</th>
        <th>Último Título</th>
        <th>Ediciones Ganadas</th>
      </tr>
  `;
  ranking.forEach((r, idx) => {
    html += `
      <tr>
        <td align="center"><strong>${idx + 1}°</strong></td>
        <td>
          ${renderEscudoImg(r.club.escudoUrl, r.club.nombre, 28)}
          <strong>${r.club.nombre}</strong>
        </td>
        <td align="center">${'★'.repeat(r.titulos)}</td>
        <td align="center"><strong>${r.titulos}</strong></td>
        <td align="center">${r.subcampeonatos}</td>
        <td align="center">${r.terceros}</td>
        <td align="center">${r.ultimoTitulo ? `Ed. ${r.ultimoTitulo}` : '-'}</td>
        <td><small>${r.edicionesGanadas.join(', ') || '-'}</small></td>
      </tr>
    `;
  });
  html += `</table>`;
  contenedor.innerHTML = html;
}

function renderPalmaresGeneralLigaMX(contenedor) {
  const torneosFiltrados = obtenerTorneosLigaMX();
  const idsTorneos = new Set(torneosFiltrados.map(t => t.id));
  const eds = db.ediciones.filter(e => idsTorneos.has(e.torneoId));

  if (eds.length === 0) {
    contenedor.innerHTML = `<p>Aún no hay títulos registrados en Liga MX.</p>`;
    return;
  }

  const mapa = {};
  eds.forEach(ed => {
    if (!ed.campeonId) return;
    if (!mapa[ed.campeonId]) {
      const club = obtenerClub(ed.campeonId);
      if (!club) return;
      mapa[ed.campeonId] = { club, total: 0, porTorneo: {} };
    }
    mapa[ed.campeonId].total++;
    mapa[ed.campeonId].porTorneo[ed.torneoId] = (mapa[ed.campeonId].porTorneo[ed.torneoId] || 0) + 1;
  });

  const lista = Object.values(mapa).sort((a, b) => b.total - a.total);

  let html = `
    <table width="100%" border="1" cellpadding="6" cellspacing="0">
      <tr>
        <th>Pos</th>
        <th>Club</th>
        <th>Total Trofeos</th>
        ${torneosFiltrados.map(t => `
          <th align="center">
            ${t.trofeoUrl ? `<img src="${t.trofeoUrl}" width="24" height="24"><br>` : ''}
            <small>${t.nombre}</small>
          </th>
        `).join('')}
      </tr>
  `;
  lista.forEach((item, idx) => {
    html += `
      <tr>
        <td align="center"><strong>${idx + 1}°</strong></td>
        <td>${renderEscudoImg(item.club.escudoUrl, item.club.nombre, 28)} <strong>${item.club.nombre}</strong></td>
        <td align="center"><strong>${item.total}</strong></td>
        ${torneosFiltrados.map(t => `<td align="center">${item.porTorneo[t.id] || 0}</td>`).join('')}
      </tr>
    `;
  });
  html += `</table>`;
  contenedor.innerHTML = html;
}

function abrirDetalleEdicion(edicionId) {
  const ed = db.ediciones.find(e => e.id === edicionId);
  if (!ed) return;
  const torneo = obtenerTorneo(ed.torneoId);
  const c1 = obtenerClub(ed.campeonId);
  const c2 = obtenerClub(ed.subcampeonId);
  const c3 = obtenerClub(ed.tercerLugarId);

  let html = `
    <h3>${torneo ? torneo.nombre : ''} — Edición ${ed.numeroEdicion} ${ed.etiquetaTemporada ? `(${ed.etiquetaTemporada})` : ''}</h3>
    <p><strong>Formato:</strong> ${ed.formatoDefinicion} | <strong>Participantes:</strong> ${ed.numParticipantes || '-'}</p>
    <table width="100%" border="1" cellpadding="8" cellspacing="0">
      <tr>
        <th width="25%">Trofeo Oficial</th>
        <th width="25%">🥇 1° Campeón</th>
        <th width="25%">🥈 2° Subcampeón</th>
        <th width="25%">🥉 3° Tercer Lugar</th>
      </tr>
      <tr>
        <td align="center">
          ${torneo && torneo.trofeoUrl ? `<img src="${torneo.trofeoUrl}" width="72" height="72" style="object-fit:contain;">` : '🏆'}
        </td>
        <td align="center">
          ${c1 ? `${renderEscudoImg(c1.escudoUrl, c1.nombre, 54)}<br><strong>${c1.nombre}</strong>` : '-'}
        </td>
        <td align="center">
          ${c2 ? `${renderEscudoImg(c2.escudoUrl, c2.nombre, 48)}<br>${c2.nombre}` : '-'}
        </td>
        <td align="center">
          ${c3 ? `${renderEscudoImg(c3.escudoUrl, c3.nombre, 44)}<br>${c3.nombre}` : '-'}
        </td>
      </tr>
    </table>
  `;

  if (ed.rondas && ed.rondas.length > 0) {
    html += `<h4>Fase Final / Liguilla</h4>`;
    ed.rondas.forEach(r => {
      html += `<table width="100%" border="1" cellpadding="4" cellspacing="0" style="margin-bottom:8px;">
        <tr><th colspan="3" align="left">${r.nombreRonda}</th></tr>
        ${r.cruces.map(cr => {
          const cl = obtenerClub(cr.localId);
          const cv = obtenerClub(cr.visitanteId);
          const cg = obtenerClub(cr.ganadorId);
          return `<tr>
            <td width="40%">${cl ? cl.nombre : '?'}</td>
            <td width="20%" align="center"><strong>${cr.marcadorLocal} - ${cr.marcadorVisitante}</strong> ${cr.penalesInfo ? `(${cr.penalesInfo})` : ''}</td>
            <td width="40%">${cv ? cv.nombre : '?'} <em>(Avanza: ${cg ? cg.nombre : '?'})</em></td>
          </tr>`;
        }).join('')}
      </table>`;
    });
  }

  if (ed.notas) {
    html += `<p><strong>Notas:</strong> ${ed.notas}</p>`;
  }

  document.getElementById('detalle-edicion-contenido').innerHTML = html;
  document.getElementById('dialog-detalle-edicion').showModal();
}

// ----------------------------------------------------------------------------
// VISTA 2: SIMULADOR DE PARTIDO (MODO FIFA -> CHALLENGE PLACE)
// ----------------------------------------------------------------------------
function alCambiarTorneoSimulador() {
  const tid = document.getElementById('sim-torneo').value;
  const formatoEl = document.getElementById('sim-formato');
  const localiaEl = document.getElementById('sim-localia');
  const sorpresaEl = document.getElementById('sim-sorpresa');

  if (tid === 't_campeon_campeones') {
    formatoEl.value = 'ELIMINACION';
    localiaEl.checked = false;
    sorpresaEl.checked = true;
  } else if (tid === 't_copa_mx') {
    sorpresaEl.checked = true;
    localiaEl.checked = true;
  } else {
    localiaEl.checked = true;
  }
  toggleIdaVuelta();
}

function toggleIdaVuelta() {
  const formato = document.getElementById('sim-formato').value;
  document.getElementById('sim-box-ida').style.display = formato === 'IDA_VUELTA' ? 'table-cell' : 'none';
}

function llenarSelectoresSimulador() {
  const divL = document.getElementById('sim-filtro-local').value;
  const divV = document.getElementById('sim-filtro-visitante').value;
  const selL = document.getElementById('sim-club-local');
  const selV = document.getElementById('sim-club-visitante');

  const prevL = selL.value;
  const prevV = selV.value;

  const baseClubes = obtenerClubesLigaMX();
  const clubesL = baseClubes.filter(c => divL === 'TODOS' || c.divisionActual === divL);
  const clubesV = baseClubes.filter(c => divV === 'TODOS' || c.divisionActual === divV);

  selL.innerHTML = clubesL.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
  selV.innerHTML = clubesV.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');

  if (prevL && clubesL.some(c => c.id === prevL)) selL.value = prevL;
  if (prevV && clubesV.some(c => c.id === prevV)) selV.value = prevV;
  else if (clubesV.length > 1) selV.selectedIndex = 1;

  actualizarTarjetaSimulador('local');
  actualizarTarjetaSimulador('visitante');
}

function actualizarTarjetaSimulador(lado) {
  const id = document.getElementById(`sim-club-${lado}`).value;
  const box = document.getElementById(`sim-preview-${lado}`);
  const club = obtenerClub(id);
  if (!club) {
    box.innerHTML = `<p><em>Sin clubes registrados en esta división</em></p>`;
    return;
  }
  const perfil = calcularPerfilDinamicoClub(club);
  box.innerHTML = `
    <br>
    ${renderEscudoImg(club.escudoUrl, club.nombre, 84)}
    <h4>${club.nombre}</h4>
    <p><strong>${renderEstrellasTexto(perfil.rating)}</strong></p>
    <p><small>División: ${club.divisionActual}<br>
    Estado: <em>${perfil.estatus}</em></small></p>
  `;
}

function simularPartido() {
  const localId = document.getElementById('sim-club-local').value;
  const visitanteId = document.getElementById('sim-club-visitante').value;
  const torneoId = document.getElementById('sim-torneo').value;
  const formato = document.getElementById('sim-formato').value;
  const hayLocalia = document.getElementById('sim-localia').checked;
  const hayMistica = document.getElementById('sim-mistica').checked;
  const haySorpresa = document.getElementById('sim-sorpresa').checked;

  const local = obtenerClub(localId);
  const visitante = obtenerClub(visitanteId);
  if (!local || !visitante) {
    alert('Registra y selecciona al menos dos clubes primero.');
    return;
  }

  const pL = calcularPerfilDinamicoClub(local);
  const pV = calcularPerfilDinamicoClub(visitante);

  let fuerzaL = pL.rating + (hayLocalia ? 0.35 : 0);
  let fuerzaV = pV.rating;

  if (hayMistica && pL.estatus.includes('Gigante')) fuerzaL += 0.45;
  if (hayMistica && pV.estatus.includes('Gigante')) fuerzaV += 0.45;

  if (haySorpresa && Math.random() < 0.22) {
    if (fuerzaL < fuerzaV) fuerzaL += 1.3;
    else fuerzaV += 1.3;
  }

  const generarGoles = (fPropia, fRival) => {
    const diff = fPropia - fRival;
    const lambda = Math.max(0.35, 1.35 + diff * 0.42);
    let L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= Math.random();
    } while (p > L && k < 9);
    return k - 1;
  };

  let golesL = generarGoles(fuerzaL, fuerzaV);
  let golesV = generarGoles(fuerzaV, fuerzaL);
  let detalle = 'Tiempo Regular';
  let ganadorId = golesL > golesV ? local.id : (golesV > golesL ? visitante.id : null);

  if (formato === 'ELIMINACION' && golesL === golesV) {
    if (Math.random() < 0.35) {
      if (Math.random() < (fuerzaL / (fuerzaL + fuerzaV))) golesL++;
      else golesV++;
      detalle = 'Tiempos Extra';
      ganadorId = golesL > golesV ? local.id : visitante.id;
    } else {
      const penL = 4 + Math.floor(Math.random() * 2);
      const penV = penL - 1;
      const ganaLocalPen = Math.random() < 0.52;
      detalle = ganaLocalPen ? `Penales (${penL}-${penV})` : `Penales (${penV}-${penL})`;
      ganadorId = ganaLocalPen ? local.id : visitante.id;
    }
  } else if (formato === 'IDA_VUELTA') {
    const idaL = Number(document.getElementById('sim-ida-local').value) || 0;
    const idaV = Number(document.getElementById('sim-ida-visitante').value) || 0;
    const globalL = idaL + golesL;
    const globalV = idaV + golesV;
    if (globalL !== globalV) {
      detalle = `Global (${globalL}-${globalV})`;
      ganadorId = globalL > globalV ? local.id : visitante.id;
    } else {
      const ganaLocalPen = Math.random() < 0.52;
      detalle = ganaLocalPen ? `Global (${globalL}-${globalV}) | Penales (5-4)` : `Global (${globalL}-${globalV}) | Penales (4-5)`;
      ganadorId = ganaLocalPen ? local.id : visitante.id;
    }
  }

  const ganador = ganadorId ? obtenerClub(ganadorId) : null;
  const textoCopia = `${local.nombre} ${golesL} - ${golesV} ${visitante.nombre}` +
    (detalle !== 'Tiempo Regular' ? ` [${detalle}${ganador ? ' - Avanza: ' + ganador.nombre : ''}]` : '');

  ultimoResultadoSimulado = {
    id: generarId('sim'),
    torneoId,
    localId: local.id,
    visitanteId: visitante.id,
    golesLocal: golesL,
    golesVisitante: golesV,
    detalle,
    ganadorId,
    textoCopia,
    fecha: new Date().toLocaleTimeString()
  };

  db.partidosSimulados.unshift(ultimoResultadoSimulado);
  if (db.partidosSimulados.length > 30) db.partidosSimulados.pop();
  guardarDB();

  document.getElementById('sim-resultado-box').innerHTML = `
    <h1>${golesL} - ${golesV}</h1>
    <p><strong>${detalle}</strong></p>
    ${ganador ? `<p>Ganador / Avanza: <strong>${ganador.nombre}</strong></p>` : '<p>Empate</p>'}
  `;
  document.getElementById('sim-acciones-post').style.display = 'block';
  document.getElementById('sim-feedback-copiado').innerText = '';
  renderHistorialSimulador();
}

function copiarResultadoChallengePlace() {
  if (!ultimoResultadoSimulado) return;
  navigator.clipboard.writeText(ultimoResultadoSimulado.textoCopia).then(() => {
    document.getElementById('sim-feedback-copiado').innerText = `Copiado: "${ultimoResultadoSimulado.textoCopia}"`;
  });
}

function copiarTextoHistorial(idx) {
  const item = db.partidosSimulados[idx];
  if (!item) return;
  navigator.clipboard.writeText(item.textoCopia).then(() => {
    alert(`Copiado: ${item.textoCopia}`);
  });
}

function registrarResultadoEnRacha() {
  if (!ultimoResultadoSimulado) return;
  const local = obtenerClub(ultimoResultadoSimulado.localId);
  const visitante = obtenerClub(ultimoResultadoSimulado.visitanteId);
  if (!local || !visitante) return;

  local.rachaVivo = Number(local.rachaVivo) || 0;
  visitante.rachaVivo = Number(visitante.rachaVivo) || 0;

  if (ultimoResultadoSimulado.ganadorId === local.id) {
    local.rachaVivo = Math.min(0.5, local.rachaVivo + 0.15);
    visitante.rachaVivo = Math.max(-0.5, visitante.rachaVivo - 0.15);
  } else if (ultimoResultadoSimulado.ganadorId === visitante.id) {
    visitante.rachaVivo = Math.min(0.5, visitante.rachaVivo + 0.15);
    local.rachaVivo = Math.max(-0.5, local.rachaVivo - 0.15);
  }
  guardarDB();
  actualizarTarjetaSimulador('local');
  actualizarTarjetaSimulador('visitante');
  document.getElementById('sim-feedback-copiado').innerText = 'Racha actualizada en ambos clubes.';
}

function renderHistorialSimulador() {
  const box = document.getElementById('sim-historial-reciente');
  if (db.partidosSimulados.length === 0) {
    box.innerHTML = `<p>Aún no has simulado partidos en esta sesión.</p>`;
    return;
  }
  box.innerHTML = `<table width="100%" border="1" cellpadding="4" cellspacing="0">
    <tr><th>Hora</th><th>Torneo</th><th>Resultado</th><th>Copiar</th></tr>
    ${db.partidosSimulados.slice(0, 10).map((p, idx) => {
      const t = obtenerTorneo(p.torneoId);
      return `<tr>
        <td>${p.fecha}</td>
        <td>${t ? t.nombre : '-'}</td>
        <td>${p.textoCopia}</td>
        <td align="center"><button type="button" onclick="copiarTextoHistorial(${idx})">Copiar</button></td>
      </tr>`;
    }).join('')}
  </table>`;
}

// ----------------------------------------------------------------------------
// VISTA 3: TORNEOS Y EDICIONES (CRUD + BUILDER FASE FINAL)
// ----------------------------------------------------------------------------
async function guardarTorneo(event) {
  event.preventDefault();
  const idExistente = document.getElementById('torneo-id').value;
  const nombre = document.getElementById('torneo-nombre').value.trim();
  const nivel = Number(document.getElementById('torneo-nivel').value) || 1;
  const urlInput = document.getElementById('torneo-trofeo-url').value.trim();
  const fileBase64 = await leerArchivoComoBase64(document.getElementById('torneo-trofeo-file'));
  const trofeoUrl = fileBase64 || urlInput;

  if (idExistente) {
    const t = obtenerTorneo(idExistente);
    if (t) {
      t.nombre = nombre;
      t.nivel = nivel;
      if (trofeoUrl) t.trofeoUrl = trofeoUrl;
    }
  } else {
    db.torneos.push({
      id: generarId('torneo'),
      nombre,
      categoria: 'LIGA_MX',
      confederacion: 'LIGA_MX',
      nivel,
      trofeoUrl
    });
  }

  guardarDB();
  limpiarFormTorneo();
  llenarSelectoresTorneos();
  renderListaTorneosCRUD();
  renderListaEdiciones();
}

function editarTorneo(id) {
  const t = obtenerTorneo(id);
  if (!t) return;
  document.getElementById('torneo-id').value = t.id;
  document.getElementById('torneo-nombre').value = t.nombre;
  document.getElementById('torneo-nivel').value = t.nivel;
  document.getElementById('torneo-trofeo-url').value = t.trofeoUrl || '';
}

function eliminarTorneo(id) {
  if (!confirm('¿Eliminar esta competición y todas sus ediciones registradas?')) return;
  db.torneos = db.torneos.filter(t => t.id !== id);
  db.ediciones = db.ediciones.filter(e => e.torneoId !== id);
  guardarDB();
  llenarSelectoresTorneos();
  renderListaTorneosCRUD();
  renderListaEdiciones();
}

function limpiarFormTorneo() {
  document.getElementById('torneo-id').value = '';
  document.getElementById('torneo-nombre').value = '';
  document.getElementById('torneo-trofeo-url').value = '';
  document.getElementById('torneo-trofeo-file').value = '';
}

function renderListaTorneosCRUD() {
  const box = document.getElementById('lista-torneos-crud');
  const torneos = obtenerTorneosLigaMX();
  box.innerHTML = `<table width="100%" border="1" cellpadding="4" cellspacing="0">
    <tr><th>Trofeo</th><th>Competición</th><th>Acciones</th></tr>
    ${torneos.map(t => `
      <tr>
        <td align="center">${t.trofeoUrl ? `<img src="${t.trofeoUrl}" width="26" height="26">` : '🏆'}</td>
        <td><strong>${t.nombre}</strong><br><small>Nivel ${t.nivel}</small></td>
        <td align="center">
          <button type="button" onclick="editarTorneo('${t.id}')">Editar</button>
          <button type="button" onclick="eliminarTorneo('${t.id}')">X</button>
        </td>
      </tr>
    `).join('')}
  </table>`;
}

function renderListaEdiciones() {
  const torneoId = document.getElementById('ediciones-select-torneo').value;
  const torneo = obtenerTorneo(torneoId);
  document.getElementById('ediciones-titulo-torneo').innerText = torneo ? torneo.nombre : '---';

  const box = document.getElementById('lista-ediciones-contenedor');
  const eds = db.ediciones
    .filter(e => e.torneoId === torneoId)
    .sort((a, b) => b.numeroEdicion - a.numeroEdicion);

  if (eds.length === 0) {
    box.innerHTML = `<p>No hay ediciones registradas en este torneo. Haz clic en <strong>+ Nueva Edición</strong>.</p>`;
    return;
  }

  box.innerHTML = `<table width="100%" border="1" cellpadding="6" cellspacing="0">
    <tr>
      <th>Edición</th>
      <th>Formato</th>
      <th>🥇 1° Campeón</th>
      <th>🥈 2° Subcampeón</th>
      <th>🥉 3° Lugar</th>
      <th>Acciones</th>
    </tr>
    ${eds.map(ed => {
      const c1 = obtenerClub(ed.campeonId);
      const c2 = obtenerClub(ed.subcampeonId);
      const c3 = obtenerClub(ed.tercerLugarId);
      return `<tr>
        <td align="center"><strong>Ed. ${ed.numeroEdicion}</strong><br><small>${ed.etiquetaTemporada || ''}</small></td>
        <td align="center">${ed.formatoDefinicion}</td>
        <td>${c1 ? `${renderEscudoImg(c1.escudoUrl, c1.nombre, 24)} <strong>${c1.nombre}</strong>` : '-'}</td>
        <td>${c2 ? c2.nombre : '-'}</td>
        <td>${c3 ? c3.nombre : '-'}</td>
        <td align="center">
          <button type="button" onclick="abrirDetalleEdicion('${ed.id}')">Ver</button>
          <button type="button" onclick="abrirModalEdicion('${ed.id}')">Editar</button>
          <button type="button" onclick="eliminarEdicion('${ed.id}')">X</button>
        </td>
      </tr>`;
    }).join('')}
  </table>`;
}

function abrirModalEdicion(edicionId = null) {
  const clubesLocales = obtenerClubesLigaMX();
  if (clubesLocales.length === 0) {
    alert('Primero registra al menos un club en la pestaña "4. Clubes Liga MX".');
    return;
  }

  const torneoId = document.getElementById('ediciones-select-torneo').value;
  const edsTorneo = db.ediciones.filter(e => e.torneoId === torneoId);
  const siguienteNum = edsTorneo.length > 0 ? Math.max(...edsTorneo.map(e => e.numeroEdicion)) + 1 : 1;

  const opcionesClubes = `<option value="">-- Ninguno --</option>` +
    clubesLocales.map(c => `<option value="${c.id}">${c.nombre} (${c.divisionActual})</option>`).join('');

  document.getElementById('edicion-campeon').innerHTML = clubesLocales.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
  document.getElementById('edicion-subcampeon').innerHTML = opcionesClubes;
  document.getElementById('edicion-tercero').innerHTML = opcionesClubes;

  if (edicionId) {
    const ed = db.ediciones.find(e => e.id === edicionId);
    document.getElementById('modal-edicion-titulo').innerText = `Editar Edición ${ed.numeroEdicion}`;
    document.getElementById('edicion-id').value = ed.id;
    document.getElementById('edicion-numero').value = ed.numeroEdicion;
    document.getElementById('edicion-etiqueta').value = ed.etiquetaTemporada || '';
    document.getElementById('edicion-participantes').value = ed.numParticipantes || 20;
    document.getElementById('edicion-formato').value = ed.formatoDefinicion;
    document.getElementById('edicion-campeon').value = ed.campeonId;
    document.getElementById('edicion-subcampeon').value = ed.subcampeonId || '';
    document.getElementById('edicion-tercero').value = ed.tercerLugarId || '';
    document.getElementById('edicion-notas').value = ed.notas || '';
    rondasBuilderTemp = JSON.parse(JSON.stringify(ed.rondas || []));
  } else {
    document.getElementById('modal-edicion-titulo').innerText = 'Nueva Edición';
    document.getElementById('edicion-id').value = '';
    document.getElementById('edicion-numero').value = siguienteNum;
    document.getElementById('edicion-etiqueta').value = '';
    document.getElementById('edicion-participantes').value = torneoId === 't_liga_3' ? 14 : 20;
    document.getElementById('edicion-formato').value = 'PODIO';
    document.getElementById('edicion-notas').value = '';
    rondasBuilderTemp = [];
  }

  actualizarCamposFormatoEdicion();
  renderRondasBuilder();
  document.getElementById('dialog-form-edicion').showModal();
}

function actualizarCamposFormatoEdicion() {
  const formato = document.getElementById('edicion-formato').value;
  document.getElementById('fieldset-fase-final').style.display = (formato === 'LIGUILLA' || formato === 'MIXTO') ? 'block' : 'none';
}

function agregarRondaBuilder() {
  const clubesLocales = obtenerClubesLigaMX();
  const nombresSugeridos = ['Reclasificación / Previa', 'Cuartos de Final', 'Semifinal', 'Final'];
  const nombre = prompt('Nombre de la ronda (ej. Cuartos de Final, Semifinal, Final):',
    nombresSugeridos[Math.min(rondasBuilderTemp.length, nombresSugeridos.length - 1)]);
  if (!nombre) return;
  rondasBuilderTemp.push({
    nombreRonda: nombre,
    cruces: [
      { localId: clubesLocales[0].id, visitanteId: clubesLocales[0].id, marcadorLocal: 0, marcadorVisitante: 0, penalesInfo: '', ganadorId: clubesLocales[0].id }
    ]
  });
  renderRondasBuilder();
}

function agregarCruceARonda(idxRonda) {
  const clubesLocales = obtenerClubesLigaMX();
  rondasBuilderTemp[idxRonda].cruces.push({
    localId: clubesLocales[0].id,
    visitanteId: clubesLocales[0].id,
    marcadorLocal: 0,
    marcadorVisitante: 0,
    penalesInfo: '',
    ganadorId: clubesLocales[0].id
  });
  renderRondasBuilder();
}

function eliminarRondaBuilder(idxRonda) {
  rondasBuilderTemp.splice(idxRonda, 1);
  renderRondasBuilder();
}

function renderRondasBuilder() {
  const box = document.getElementById('builder-rondas-contenedor');
  if (rondasBuilderTemp.length === 0) {
    box.innerHTML = `<p><em>Sin rondas agregadas aún.</em></p>`;
    return;
  }
  const clubesLocales = obtenerClubesLigaMX();
  const opts = clubesLocales.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
  box.innerHTML = rondasBuilderTemp.map((r, rIdx) => `
    <table width="100%" border="1" cellpadding="4" cellspacing="0" style="margin-top:6px;">
      <tr>
        <th colspan="5" align="left">
          Ronda ${rIdx + 1}: ${r.nombreRonda}
          <button type="button" onclick="agregarCruceARonda(${rIdx})">+ Cruce</button>
          <button type="button" onclick="eliminarRondaBuilder(${rIdx})">Quitar Ronda</button>
        </th>
      </tr>
      <tr><th>Local</th><th>Marcador</th><th>Visitante</th><th>Penales/Nota</th><th>Avanza</th></tr>
      ${r.cruces.map((cr, cIdx) => `
        <tr>
          <td><select onchange="rondasBuilderTemp[${rIdx}].cruces[${cIdx}].localId=this.value">${opts.replace(`value="${cr.localId}"`, `value="${cr.localId}" selected`)}</select></td>
          <td align="center">
            <input type="number" value="${cr.marcadorLocal}" style="width:40px" onchange="rondasBuilderTemp[${rIdx}].cruces[${cIdx}].marcadorLocal=Number(this.value)"> -
            <input type="number" value="${cr.marcadorVisitante}" style="width:40px" onchange="rondasBuilderTemp[${rIdx}].cruces[${cIdx}].marcadorVisitante=Number(this.value)">
          </td>
          <td><select onchange="rondasBuilderTemp[${rIdx}].cruces[${cIdx}].visitanteId=this.value">${opts.replace(`value="${cr.visitanteId}"`, `value="${cr.visitanteId}" selected`)}</select></td>
          <td><input type="text" value="${cr.penalesInfo || ''}" placeholder="Ej. 4-3 pen" style="width:80px" onchange="rondasBuilderTemp[${rIdx}].cruces[${cIdx}].penalesInfo=this.value"></td>
          <td><select onchange="rondasBuilderTemp[${rIdx}].cruces[${cIdx}].ganadorId=this.value">${opts.replace(`value="${cr.ganadorId}"`, `value="${cr.ganadorId}" selected`)}</select></td>
        </tr>
      `).join('')}
    </table>
  `).join('');
}

function guardarEdicion(event) {
  event.preventDefault();
  const idExistente = document.getElementById('edicion-id').value;
  const torneoId = document.getElementById('ediciones-select-torneo').value;
  const numeroEdicion = Number(document.getElementById('edicion-numero').value);
  const etiquetaTemporada = document.getElementById('edicion-etiqueta').value.trim();
  const numParticipantes = Number(document.getElementById('edicion-participantes').value) || 20;
  const formatoDefinicion = document.getElementById('edicion-formato').value;
  let campeonId = document.getElementById('edicion-campeon').value;
  let subcampeonId = document.getElementById('edicion-subcampeon').value;
  const tercerLugarId = document.getElementById('edicion-tercero').value;
  const notas = document.getElementById('edicion-notas').value.trim();

  if ((formatoDefinicion === 'LIGUILLA' || formatoDefinicion === 'MIXTO') && rondasBuilderTemp.length > 0) {
    const ultimaRonda = rondasBuilderTemp[rondasBuilderTemp.length - 1];
    if (ultimaRonda.cruces.length === 1) {
      const finalCruce = ultimaRonda.cruces[0];
      campeonId = finalCruce.ganadorId;
      subcampeonId = finalCruce.ganadorId === finalCruce.localId ? finalCruce.visitanteId : finalCruce.localId;
    }
  }

  const payload = {
    id: idExistente || generarId('ed'),
    torneoId,
    numeroEdicion,
    etiquetaTemporada,
    numParticipantes,
    formatoDefinicion,
    campeonId,
    subcampeonId,
    tercerLugarId,
    notas,
    rondas: rondasBuilderTemp
  };

  if (idExistente) {
    const idx = db.ediciones.findIndex(e => e.id === idExistente);
    if (idx !== -1) db.ediciones[idx] = payload;
  } else {
    db.ediciones.push(payload);
  }

  guardarDB();
  document.getElementById('dialog-form-edicion').close();
  renderListaEdiciones();
}

function eliminarEdicion(id) {
  if (!confirm('¿Eliminar esta edición?')) return;
  db.ediciones = db.ediciones.filter(e => e.id !== id);
  guardarDB();
  renderListaEdiciones();
}

// ----------------------------------------------------------------------------
// VISTA 4: CLUBES LIGA MX (CUADRÍCULA MINIMALISTA + EXPEDIENTE COMPLETO)
// ----------------------------------------------------------------------------
function abrirModalNuevoClub(clubId = null) {
  if (clubId) {
    const c = obtenerClub(clubId);
    document.getElementById('modal-club-titulo').innerText = `Editar Club: ${c.nombre}`;
    document.getElementById('club-form-id').value = c.id;
    document.getElementById('club-nombre').value = c.nombre;
    document.getElementById('club-siglas').value = c.siglas || '';
    document.getElementById('club-division').value = c.divisionActual || '1ª División';
    document.getElementById('club-generacion').value = c.generacion || 1;
    document.getElementById('club-estrellas-base').value = c.estrellasBase ?? 2.5;
    document.getElementById('club-estrellas-manual').value = c.estrellasManual ?? '';
    document.getElementById('club-escudo-url').value = c.escudoUrl || '';
  } else {
    document.getElementById('modal-club-titulo').innerText = 'Registrar Nuevo Club';
    document.getElementById('club-form-id').value = '';
    document.getElementById('club-nombre').value = '';
    document.getElementById('club-siglas').value = '';
    const filtroDiv = document.getElementById('clubes-filtro-division').value;
    document.getElementById('club-division').value = filtroDiv !== 'TODAS' ? filtroDiv : '1ª División';
    document.getElementById('club-generacion').value = 1;
    document.getElementById('club-estrellas-base').value = 2.5;
    document.getElementById('club-estrellas-manual').value = '';
    document.getElementById('club-escudo-url').value = '';
  }
  document.getElementById('club-escudo-file').value = '';
  document.getElementById('dialog-form-club').showModal();
}

async function guardarClub(event) {
  event.preventDefault();
  const idExistente = document.getElementById('club-form-id').value;
  const nombre = document.getElementById('club-nombre').value.trim();
  const siglas = document.getElementById('club-siglas').value.trim().toUpperCase();
  const divisionActual = document.getElementById('club-division').value;
  const generacion = Number(document.getElementById('club-generacion').value) || 1;
  const estrellasBase = Number(document.getElementById('club-estrellas-base').value) || 2.5;
  const manualRaw = document.getElementById('club-estrellas-manual').value;
  const estrellasManual = manualRaw !== '' ? Number(manualRaw) : null;
  const urlInput = document.getElementById('club-escudo-url').value.trim();
  const fileBase64 = await leerArchivoComoBase64(document.getElementById('club-escudo-file'));
  const escudoUrl = fileBase64 || urlInput;

  if (idExistente) {
    const c = obtenerClub(idExistente);
    if (c) {
      if (c.divisionActual !== divisionActual) {
        db.movimientos.push({
          id: generarId('mov'),
          clubId: c.id,
          numeroEdicion: db.ediciones.length || 1,
          evento: 'CAMBIO_DIVISION',
          detalle: `Pasó de ${c.divisionActual} a ${divisionActual}`
        });
      }
      c.nombre = nombre;
      c.siglas = siglas;
      c.ambito = 'LIGA_MX';
      c.pais = 'México';
      c.divisionActual = divisionActual;
      c.generacion = generacion;
      c.estrellasBase = estrellasBase;
      c.estrellasManual = estrellasManual;
      if (escudoUrl) c.escudoUrl = escudoUrl;
    }
  } else {
    const nuevoId = generarId('club');
    db.clubes.push({
      id: nuevoId,
      nombre,
      siglas,
      ambito: 'LIGA_MX',
      pais: 'México',
      divisionActual,
      generacion,
      estrellasBase,
      estrellasManual,
      rachaVivo: 0,
      escudoUrl
    });
    db.movimientos.push({
      id: generarId('mov'),
      clubId: nuevoId,
      numeroEdicion: 1,
      evento: 'FUNDACION',
      detalle: `Registro inicial (${divisionActual} - Gen. ${generacion})`
    });
  }

  guardarDB();
  document.getElementById('dialog-form-club').close();
  renderGridClubes();
}

function renderGridClubes() {
  const filtroDiv = document.getElementById('clubes-filtro-division').value;
  const orden = document.getElementById('clubes-orden').value;
  const busqueda = document.getElementById('clubes-buscador').value.trim().toLowerCase();
  const contenedor = document.getElementById('clubes-grid-contenedor');

  let lista = obtenerClubesLigaMX().filter(c => {
    const coincideDiv = filtroDiv === 'TODAS' || c.divisionActual === filtroDiv;
    const coincideNombre = !busqueda || c.nombre.toLowerCase().includes(busqueda);
    return coincideDiv && coincideNombre;
  });

  lista.sort((a, b) => {
    if (orden === 'ALFABETO_ASC') return a.nombre.localeCompare(b.nombre);
    if (orden === 'ALFABETO_DESC') return b.nombre.localeCompare(a.nombre);
    if (orden === 'TITULOS') {
      const tA = db.ediciones.filter(e => e.campeonId === a.id).length;
      const tB = db.ediciones.filter(e => e.campeonId === b.id).length;
      return tB - tA || a.nombre.localeCompare(b.nombre);
    }
    if (orden === 'ESTRELLAS') {
      return calcularPerfilDinamicoClub(b).rating - calcularPerfilDinamicoClub(a).rating;
    }
    if (orden === 'DIVISION') {
      return (a.divisionActual || '').localeCompare(b.divisionActual || '');
    }
    return 0;
  });

  if (lista.length === 0) {
    contenedor.innerHTML = `<p>No hay clubes registrados en esta vista. Usa <strong>+ Registrar Club</strong> para añadir el primero.</p>`;
    return;
  }

  let html = `<table width="100%" border="1" cellpadding="10" cellspacing="0">`;
  for (let i = 0; i < lista.length; i += 6) {
    const fila = lista.slice(i, i + 6);
    html += `<tr>`;
    for (let col = 0; col < 6; col++) {
      const c = fila[col];
      if (!c) {
        html += `<td width="16.6%">&nbsp;</td>`;
        continue;
      }
      html += `
        <td width="16.6%" align="center" valign="middle" style="cursor:pointer;" onclick="abrirExpedienteClub('${c.id}')">
          ${renderEscudoImg(c.escudoUrl, c.nombre, 68)}<br><br>
          <strong>${c.nombre}</strong>
        </td>
      `;
    }
    html += `</tr>`;
  }
  html += `</table>`;
  contenedor.innerHTML = html;
}

function abrirExpedienteClub(clubId) {
  const club = obtenerClub(clubId);
  if (!club) return;
  const perfil = calcularPerfilDinamicoClub(club);

  const idsLocales = new Set(obtenerTorneosLigaMX().map(t => t.id));
  const titulosPorTorneo = {};
  db.ediciones.filter(e => e.campeonId === club.id && idsLocales.has(e.torneoId)).forEach(ed => {
    titulosPorTorneo[ed.torneoId] = (titulosPorTorneo[ed.torneoId] || 0) + 1;
  });
  const totalTitulos = Object.values(titulosPorTorneo).reduce((a, b) => a + b, 0);

  const participaciones = db.ediciones.filter(ed => {
    if (!idsLocales.has(ed.torneoId)) return false;
    const enPodio = ed.campeonId === club.id || ed.subcampeonId === club.id || ed.tercerLugarId === club.id;
    const enRondas = (ed.rondas || []).some(r => r.cruces.some(cr => cr.localId === club.id || cr.visitanteId === club.id));
    return enPodio || enRondas;
  }).sort((a, b) => b.numeroEdicion - a.numeroEdicion);

  const movs = db.movimientos.filter(m => m.clubId === club.id);

  let html = `
    <table width="100%" border="1" cellpadding="8" cellspacing="0">
      <tr>
        <td width="20%" align="center">
          ${renderEscudoImg(club.escudoUrl, club.nombre, 90)}
        </td>
        <td width="55%">
          <h2>${club.nombre} ${club.siglas ? `(${club.siglas})` : ''}</h2>
          <p><strong>Calificación Actual (EA/PES):</strong> ${renderEstrellasTexto(perfil.rating)}</p>
          <p><strong>Estado Deportivo:</strong> ${perfil.estatus}</p>
          <p><strong>División:</strong> ${club.divisionActual} (Generación ${club.generacion})</p>
        </td>
        <td width="25%" align="right" valign="top">
          <button type="button" onclick="document.getElementById('dialog-expediente-club').close(); abrirModalNuevoClub('${club.id}')">✏️ Editar Club</button><br><br>
          <button type="button" onclick="registrarEventoTrayectoria('${club.id}')">+ Ascenso / Descenso</button><br><br>
          <button type="button" onclick="eliminarClub('${club.id}')">🗑️ Eliminar</button>
        </td>
      </tr>
    </table>

    <h3>🏆 Vitrina Global de Trofeos (Total: ${totalTitulos})</h3>
    ${totalTitulos === 0 ? '<p>Aún sin títulos oficiales.</p>' : `
      <table border="1" cellpadding="6" cellspacing="0">
        <tr>
          ${Object.entries(titulosPorTorneo).map(([tid, cant]) => {
            const t = obtenerTorneo(tid);
            return `<td align="center">
              ${t && t.trofeoUrl ? `<img src="${t.trofeoUrl}" width="40" height="40"><br>` : '🏆<br>'}
              <strong>${cant}x</strong> ${t ? t.nombre : tid}
            </td>`;
          }).join('')}
        </tr>
      </table>
    `}

    <h3>🏅 Historial de Finales, Podios y Fases Finales</h3>
    ${participaciones.length === 0 ? '<p>Sin podios ni fases finales registradas aún.</p>' : `
      <table width="100%" border="1" cellpadding="4" cellspacing="0">
        <tr><th>Edición</th><th>Competición</th><th>Resultado / Instancia</th></tr>
        ${participaciones.map(ed => {
          const t = obtenerTorneo(ed.torneoId);
          let logro = 'Participó en Fase Final';
          if (ed.campeonId === club.id) logro = '🥇 CAMPEÓN';
          else if (ed.subcampeonId === club.id) logro = '🥈 Subcampeón';
          else if (ed.tercerLugarId === club.id) logro = '🥉 Tercer Lugar';
          return `<tr>
            <td>Ed. ${ed.numeroEdicion}</td>
            <td>${t ? t.nombre : '-'}</td>
            <td><strong>${logro}</strong></td>
          </tr>`;
        }).join('')}
      </table>
    `}

    <h3>📈 Trayectoria y Evolución</h3>
    <ul>
      ${movs.map(m => `<li><strong>[Ed. ${m.numeroEdicion}] ${m.evento}:</strong> ${m.detalle}</li>`).join('')}
    </ul>
  `;

  document.getElementById('expediente-club-contenido').innerHTML = html;
  document.getElementById('dialog-expediente-club').showModal();
}

function registrarEventoTrayectoria(clubId) {
  const club = obtenerClub(clubId);
  if (!club) return;
  const edNum = Number(prompt('¿En qué número de edición ocurrió?', db.ediciones.length || 1)) || 1;
  const tipo = prompt('Tipo de evento (ASCENSO, DESCENSO, OTRO):', 'ASCENSO') || 'CAMBIO';
  const detalle = prompt('Detalle (ej. Ascendió a 1ª División tras ganar 2ª):', '');
  if (!detalle) return;

  db.movimientos.push({
    id: generarId('mov'),
    clubId,
    numeroEdicion: edNum,
    evento: tipo.toUpperCase(),
    detalle
  });
  guardarDB();
  abrirExpedienteClub(clubId);
}

function eliminarClub(clubId) {
  if (!confirm('¿Eliminar este club del catálogo?')) return;
  db.clubes = db.clubes.filter(c => c.id !== clubId);
  guardarDB();
  document.getElementById('dialog-expediente-club').close();
  renderGridClubes();
}

// ----------------------------------------------------------------------------
// VISTA 5: SORTEADOR DE BOMBOS (CON LOGOS) Y FASE LIGA ESTILO UCL (14 O 20)
// ----------------------------------------------------------------------------
function cambiarModoSorteo() {
  const modo = document.getElementById('sorteo-modo-formato').value;
  document.getElementById('panel-fase-liga-ucl').style.display = modo === 'FASE_LIGA_UCL' ? 'block' : 'none';
  document.getElementById('panel-grupos-copa').style.display = modo === 'GRUPOS_COPA' ? 'block' : 'none';
}

function llenarSelectorClubesBombos() {
  const sel = document.getElementById('bombos-select-club');
  const clubes = obtenerClubesLigaMX().sort((a, b) => a.nombre.localeCompare(b.nombre));
  sel.innerHTML = clubes.map(c =>
    `<option value="${c.id}">${c.nombre} (${c.divisionActual}) — ${calcularPerfilDinamicoClub(c).rating.toFixed(1)}★</option>`
  ).join('');
  actualizarPreviewSelectorBombo();
}

function actualizarPreviewSelectorBombo() {
  const clubId = document.getElementById('bombos-select-club').value;
  const box = document.getElementById('bombo-preview-select-logo');
  const c = obtenerClub(clubId);
  if (!c) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = renderEscudoImg(c.escudoUrl, c.nombre, 34);
}

function cargarDivisionEnBombos() {
  const div = document.getElementById('sorteo-division-auto').value;
  let candidatos = obtenerClubesLigaMX().filter(c => c.divisionActual !== 'Desaparecido');
  if (div !== 'TODAS') {
    candidatos = candidatos.filter(c => c.divisionActual === div);
  }
  if (candidatos.length === 0) {
    alert(`No hay clubes registrados en ${div}.`);
    return;
  }

  candidatos.sort((a, b) => calcularPerfilDinamicoClub(b).rating - calcularPerfilDinamicoClub(a).rating);

  let cantBombos = Number(document.getElementById('bombos-cantidad').value) || 7;
  if (candidatos.length === 14) {
    cantBombos = 7;
    document.getElementById('bombos-cantidad').value = '7';
    document.getElementById('ucl-rivales-por-bombo').value = '1';
  } else if (candidatos.length === 20) {
    cantBombos = 5;
    document.getElementById('bombos-cantidad').value = '5';
    document.getElementById('ucl-rivales-por-bombo').value = '2';
  }

  bombosActuales = [[], [], [], [], [], [], [], []];
  const porBombo = Math.ceil(candidatos.length / cantBombos);
  candidatos.forEach((c, idx) => {
    const bIdx = Math.min(cantBombos - 1, Math.floor(idx / Math.max(1, porBombo)));
    bombosActuales[bIdx].push(c.id);
  });

  renderConstructorBombos();
}

function agregarClubABombo() {
  const clubId = document.getElementById('bombos-select-club').value;
  const bomboIdx = Number(document.getElementById('bombos-select-destino').value) || 0;
  if (!clubId) return;
  for (let i = 0; i < bombosActuales.length; i++) {
    bombosActuales[i] = bombosActuales[i].filter(id => id !== clubId);
  }
  bombosActuales[bomboIdx].push(clubId);
  renderConstructorBombos();
}

function autoOrdenarBombosPorEstrellas() {
  const cantBombos = Number(document.getElementById('bombos-cantidad').value) || 7;
  const todosIds = bombosActuales.slice(0, cantBombos).flat();
  const clubesOrdenados = todosIds
    .map(id => obtenerClub(id))
    .filter(Boolean)
    .sort((a, b) => calcularPerfilDinamicoClub(b).rating - calcularPerfilDinamicoClub(a).rating);

  bombosActuales = [[], [], [], [], [], [], [], []];
  const porBombo = Math.ceil(clubesOrdenados.length / cantBombos);
  clubesOrdenados.forEach((c, idx) => {
    const bIdx = Math.min(cantBombos - 1, Math.floor(idx / Math.max(1, porBombo)));
    bombosActuales[bIdx].push(c.id);
  });
  renderConstructorBombos();
}

function limpiarBombos() {
  bombosActuales = [[], [], [], [], [], [], [], []];
  renderConstructorBombos();
  document.getElementById('bombos-resultado-grupos').innerHTML = '';
  document.getElementById('ucl-resultado-calendario').innerHTML = '';
}

function quitarDeBombo(bIdx, clubId) {
  bombosActuales[bIdx] = bombosActuales[bIdx].filter(id => id !== clubId);
  renderConstructorBombos();
}

function renderConstructorBombos() {
  const cantBombos = Number(document.getElementById('bombos-cantidad').value) || 7;

  const selDest = document.getElementById('bombos-select-destino');
  const prevDest = selDest.value;
  selDest.innerHTML = Array.from({ length: cantBombos }, (_, i) => `<option value="${i}">Bombo ${i + 1}</option>`).join('');
  if (Number(prevDest) < cantBombos) selDest.value = prevDest;

  const box = document.getElementById('bombos-tablas-contenedor');
  let html = `<table width="100%" border="1" cellpadding="5" cellspacing="0" style="margin-top:8px;">
    <tr><th>Bombo</th><th>Clubes Asignados (Escudo + Nombre)</th></tr>`;

  for (let i = 0; i < cantBombos; i++) {
    html += `<tr>
      <td width="22%" align="center"><strong>Bombo ${i + 1}</strong><br><small>(${bombosActuales[i].length} clubes)</small></td>
      <td>
        ${bombosActuales[i].length === 0 ? '<em>Vacío</em>' : bombosActuales[i].map(cid => {
          const c = obtenerClub(cid);
          if (!c) return '';
          return `
            <span style="display:inline-block;border:1px solid #000;padding:3px 6px;margin:2px;">
              ${renderEscudoImg(c.escudoUrl, c.nombre, 24)}
              <strong>${c.nombre}</strong>
              <button type="button" onclick="quitarDeBombo(${i}, '${cid}')">x</button>
            </span>
          `;
        }).join('')}
      </td>
    </tr>`;
  }
  html += `</table>`;
  box.innerHTML = html;
}

function generarCalendarioFaseLigaUCL() {
  const cantBombos = Number(document.getElementById('bombos-cantidad').value) || 7;
  const kPorBombo = Number(document.getElementById('ucl-rivales-por-bombo').value) || 1;
  const bombos = bombosActuales.slice(0, cantBombos).map(b => [...b]);

  const todosClubs = bombos.flat();
  if (todosClubs.length < 4 || todosClubs.length % 2 !== 0) {
    alert(`Se necesita un número par de clubes (actualmente hay ${todosClubs.length}).`);
    return;
  }

  const tamBombo = bombos[0].length;
  if (bombos.some(b => b.length !== tamBombo || tamBombo === 0)) {
    alert('Todos los bombos activos deben tener exactamente la misma cantidad de clubes (ej. 7 bombos de 2 clubes, o 5 bombos de 4 clubes).');
    return;
  }

  if (kPorBombo >= tamBombo && kPorBombo > 1) {
    alert(`Con ${tamBombo} clubes por bombo no puedes enfrentar a ${kPorBombo} rivales distintos de tu mismo bombo.`);
    return;
  }

  let partidosTotales = null;
  for (let intento = 0; intento < 250; intento++) {
    const resultado = intentarConstruirEmparejamientosUCL(bombos, kPorBombo);
    if (resultado) {
      partidosTotales = resultado;
      break;
    }
  }

  if (!partidosTotales) {
    alert('No se pudo cuadrar el sorteo en este intento. Vuelve a presionar "SORTEAR JORNADAS UCL".');
    return;
  }

  const totalJornadas = cantBombos * kPorBombo;
  const jornadas = agruparPartidosEnJornadas(partidosTotales, todosClubs, totalJornadas);

  ultimasJornadasUCL = jornadas;
  renderCalendarioUCL(jornadas);
}

function intentarConstruirEmparejamientosUCL(bombos, k) {
  const B = bombos.length;
  const M = bombos[0].length;
  const paresUnicos = new Set();
  const listaPartidos = [];

  for (let b = 0; b < B; b++) {
    const eqs = [...bombos[b]].sort(() => Math.random() - 0.5);
    if (k === 1) {
      if (M % 2 !== 0) return null;
      for (let i = 0; i < M; i += 2) {
        const a = eqs[i];
        const c = eqs[i + 1];
        paresUnicos.add([a, c].sort().join('|'));
        listaPartidos.push({ a, b: c, bomboA: b + 1, bomboB: b + 1 });
      }
    } else if (k === 2) {
      if (M < 3) return null;
      for (let i = 0; i < M; i++) {
        const a = eqs[i];
        const c = eqs[(i + 1) % M];
        const key = [a, c].sort().join('|');
        if (paresUnicos.has(key)) return null;
        paresUnicos.add(key);
        listaPartidos.push({ a, b: c, bomboA: b + 1, bomboB: b + 1 });
      }
    }
  }

  for (let b1 = 0; b1 < B; b1++) {
    for (let b2 = b1 + 1; b2 < B; b2++) {
      const left = [...bombos[b1]].sort(() => Math.random() - 0.5);
      const right = [...bombos[b2]].sort(() => Math.random() - 0.5);
      for (let step = 0; step < k; step++) {
        for (let i = 0; i < M; i++) {
          const a = left[i];
          const c = right[(i + step) % M];
          const key = [a, c].sort().join('|');
          if (paresUnicos.has(key)) return null;
          paresUnicos.add(key);
          listaPartidos.push({ a, b: c, bomboA: b1 + 1, bomboB: b2 + 1 });
        }
      }
    }
  }

  const conteoLocal = {};
  const conteoVisita = {};
  bombos.flat().forEach(id => { conteoLocal[id] = 0; conteoVisita[id] = 0; });

  const partidosConLocalia = listaPartidos
    .sort(() => Math.random() - 0.5)
    .map(p => {
      if (conteoLocal[p.a] < conteoLocal[p.b]) {
        conteoLocal[p.a]++;
        conteoVisita[p.b]++;
        return { localId: p.a, visitanteId: p.b, infoBombo: `B${p.bomboA} vs B${p.bomboB}` };
      } else if (conteoLocal[p.b] < conteoLocal[p.a]) {
        conteoLocal[p.b]++;
        conteoVisita[p.a]++;
        return { localId: p.b, visitanteId: p.a, infoBombo: `B${p.bomboB} vs B${p.bomboA}` };
      } else {
        const inv = Math.random() < 0.5;
        const loc = inv ? p.b : p.a;
        const vis = inv ? p.a : p.b;
        conteoLocal[loc]++;
        conteoVisita[vis]++;
        return {
          localId: loc,
          visitanteId: vis,
          infoBombo: inv ? `B${p.bomboB} vs B${p.bomboA}` : `B${p.bomboA} vs B${p.bomboB}`
        };
      }
    });

  return partidosConLocalia;
}

function agruparPartidosEnJornadas(partidos, todosClubs, totalJornadas) {
  const partidosPorJornada = todosClubs.length / 2;

  for (let intento = 0; intento < 300; intento++) {
    let pendientes = [...partidos].sort(() => Math.random() - 0.5);
    let jornadas = [];
    let fallo = false;

    for (let j = 0; j < totalJornadas; j++) {
      let usadosEnJornada = new Set();
      let partidosJ = [];

      for (let i = 0; i < pendientes.length; i++) {
        const p = pendientes[i];
        if (!usadosEnJornada.has(p.localId) && !usadosEnJornada.has(p.visitanteId)) {
          partidosJ.push(p);
          usadosEnJornada.add(p.localId);
          usadosEnJornada.add(p.visitanteId);
          pendientes.splice(i, 1);
          i--;
          if (partidosJ.length === partidosPorJornada) break;
        }
      }

      if (partidosJ.length < partidosPorJornada) {
        fallo = true;
        break;
      }
      jornadas.push(partidosJ);
    }

    if (!fallo && pendientes.length === 0) {
      return jornadas;
    }
  }

  let jornadasFallback = [];
  let copia = [...partidos];
  while (copia.length > 0) {
    let usados = new Set();
    let jActual = [];
    for (let i = 0; i < copia.length; i++) {
      const p = copia[i];
      if (!usados.has(p.localId) && !usados.has(p.visitanteId)) {
        jActual.push(p);
        usados.add(p.localId);
        usados.add(p.visitanteId);
        copia.splice(i, 1);
        i--;
      }
    }
    jornadasFallback.push(jActual);
  }
  return jornadasFallback;
}

function renderCalendarioUCL(jornadas) {
  const box = document.getElementById('ucl-resultado-calendario');
  let html = `
    <div style="margin-bottom:8px;">
      <strong>Total: ${jornadas.length} Jornadas generadas</strong> |
      <button type="button" onclick="copiarTodasLasJornadasUCL()">📋 Copiar Calendario Completo</button>
    </div>
  `;

  jornadas.forEach((partidosJ, jIdx) => {
    html += `
      <table width="100%" border="1" cellpadding="4" cellspacing="0" style="margin-bottom:10px;">
        <tr>
          <th colspan="4" align="left">
            JORNADA ${jIdx + 1}
            <button type="button" style="float:right;" onclick="copiarJornadaIndividualUCL(${jIdx})">Copiar Jornada ${jIdx + 1}</button>
          </th>
        </tr>
        ${partidosJ.map(p => {
          const loc = obtenerClub(p.localId);
          const vis = obtenerClub(p.visitanteId);
          if (!loc || !vis) return '';
          return `
            <tr>
              <td width="38%" align="right">
                <strong>${loc.nombre}</strong> ${renderEscudoImg(loc.escudoUrl, loc.nombre, 24)}
              </td>
              <td width="10%" align="center"><strong>vs</strong><br><small>${p.infoBombo}</small></td>
              <td width="38%" align="left">
                ${renderEscudoImg(vis.escudoUrl, vis.nombre, 24)} <strong>${vis.nombre}</strong>
              </td>
              <td width="14%" align="center">
                <button type="button" onclick="enviarPartidoASimulador('${loc.id}', '${vis.id}')">⚽ Simular</button>
              </td>
            </tr>
          `;
        }).join('')}
      </table>
    `;
  });

  box.innerHTML = html;
}

function enviarPartidoASimulador(localId, visitanteId) {
  mostrarVista('vista-simulador');
  document.getElementById('sim-filtro-local').value = 'TODOS';
  document.getElementById('sim-filtro-visitante').value = 'TODOS';
  llenarSelectoresSimulador();
  document.getElementById('sim-club-local').value = localId;
  document.getElementById('sim-club-visitante').value = visitanteId;
  actualizarTarjetaSimulador('local');
  actualizarTarjetaSimulador('visitante');
}

function copiarJornadaIndividualUCL(jIdx) {
  const partidos = ultimasJornadasUCL[jIdx];
  if (!partidos) return;
  const lineas = [`=== JORNADA ${jIdx + 1} ===`];
  partidos.forEach(p => {
    const l = obtenerClub(p.localId);
    const v = obtenerClub(p.visitanteId);
    if (l && v) lineas.push(`${l.nombre} vs ${v.nombre}`);
  });
  navigator.clipboard.writeText(lineas.join('\n')).then(() => {
    alert(`Jornada ${jIdx + 1} copiada al portapapeles.`);
  });
}

function copiarTodasLasJornadasUCL() {
  if (!ultimasJornadasUCL || ultimasJornadasUCL.length === 0) return;
  const bloques = ultimasJornadasUCL.map((partidos, jIdx) => {
    const lines = [`=== JORNADA ${jIdx + 1} ===`];
    partidos.forEach(p => {
      const l = obtenerClub(p.localId);
      const v = obtenerClub(p.visitanteId);
      if (l && v) lines.push(`${l.nombre} vs ${v.nombre}`);
    });
    return lines.join('\n');
  });
  navigator.clipboard.writeText(bloques.join('\n\n')).then(() => {
    alert('Calendario completo copiado al portapapeles.');
  });
}

function ejecutarSorteoGrupos() {
  const cantBombos = Number(document.getElementById('bombos-cantidad').value) || 4;
  const restriccion = document.getElementById('bombos-restriccion').value;
  const numGrupos = Math.max(...bombosActuales.slice(0, cantBombos).map(b => b.length));

  if (numGrupos === 0) {
    alert('Agrega clubes a los bombos antes de sortear.');
    return;
  }

  let grupos = Array.from({ length: numGrupos }, (_, idx) => ({
    nombre: `Grupo ${String.fromCharCode(65 + idx)}`,
    equipos: []
  }));

  for (let b = 0; b < cantBombos; b++) {
    let pool = [...bombosActuales[b]].sort(() => Math.random() - 0.5);
    pool.forEach(cid => {
      const club = obtenerClub(cid);
      if (!club) return;
      let candidatoGrupo = grupos.find(g => {
        if (g.equipos.length > b) return false;
        if (restriccion === 'DIVISION') {
          return !g.equipos.some(eq => eq.divisionActual === club.divisionActual);
        }
        return true;
      });
      if (!candidatoGrupo) {
        candidatoGrupo = grupos.find(g => g.equipos.length <= b) || grupos[0];
      }
      candidatoGrupo.equipos.push(club);
    });
  }

  ultimoSorteoGrupos = grupos;
  const box = document.getElementById('bombos-resultado-grupos');
  box.innerHTML = `
    <h4>Resultado del Sorteo de Grupos:</h4>
    <table width="100%" border="1" cellpadding="5" cellspacing="0">
      <tr>
        ${grupos.map(g => `<th>${g.nombre}</th>`).join('')}
      </tr>
      <tr>
        ${grupos.map(g => `<td valign="top">${g.equipos.map(eq => `
          <div style="margin-bottom:4px;">
            ${renderEscudoImg(eq.escudoUrl, eq.nombre, 24)}
            <strong>${eq.nombre}</strong>
          </div>
        `).join('')}</td>`).join('')}
      </tr>
    </table>
  `;
}

function copiarGruposChallengePlace() {
  if (!ultimoSorteoGrupos || ultimoSorteoGrupos.length === 0) return;
  const texto = ultimoSorteoGrupos
    .map(g => `${g.nombre}: ${g.equipos.map(e => e.nombre).join(', ')}`)
    .join('\n');
  navigator.clipboard.writeText(texto).then(() => {
    alert('Grupos copiados al portapapeles listos para Challenge Place.');
  });
}

// ----------------------------------------------------------------------------
// EXPORTACIÓN DE SCHEMA.SQL, SEED.SQL Y JSON
// ----------------------------------------------------------------------------
function escaparSQL(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function descargarArchivo(nombreArchivo, contenido, tipoMime) {
  const blob = new Blob([contenido], { type: tipoMime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo;
  a.click();
  URL.revokeObjectURL(url);
}

function descargarSchemaSQL() {
  const schema = [
    '-- SCHEMA.SQL generado desde Liga MX Ficticia (v3)',
    'CREATE TABLE IF NOT EXISTS clubes (id VARCHAR(64) PRIMARY KEY, nombre VARCHAR(120) NOT NULL, siglas VARCHAR(10), ambito VARCHAR(30), pais VARCHAR(60), division_actual VARCHAR(60), generacion INT, estrellas_base DECIMAL(2,1), estrellas_manual DECIMAL(2,1), escudo_url TEXT);',
    'CREATE TABLE IF NOT EXISTS torneos (id VARCHAR(64) PRIMARY KEY, nombre VARCHAR(120) NOT NULL, categoria VARCHAR(30), confederacion VARCHAR(40), nivel INT, trofeo_url TEXT);',
    'CREATE TABLE IF NOT EXISTS ediciones (id VARCHAR(64) PRIMARY KEY, torneo_id VARCHAR(64), numero_edicion INT, etiqueta_temporada VARCHAR(60), num_participantes INT, formato_definicion VARCHAR(30), campeon_id VARCHAR(64), subcampeon_id VARCHAR(64), tercer_lugar_id VARCHAR(64), notas TEXT);',
    'CREATE TABLE IF NOT EXISTS fase_final_rondas (id VARCHAR(64) PRIMARY KEY, edicion_id VARCHAR(64), orden_ronda INT, nombre_ronda VARCHAR(80));',
    'CREATE TABLE IF NOT EXISTS fase_final_cruces (id VARCHAR(64) PRIMARY KEY, ronda_id VARCHAR(64), local_id VARCHAR(64), visitante_id VARCHAR(64), marcador_local INT, marcador_visitante INT, penales_info VARCHAR(40), ganador_id VARCHAR(64));'
  ].join('\n');
  descargarArchivo('schema.sql', schema, 'application/sql');
}

function descargarSeedSQL() {
  const lineas = [
    `-- SEED.SQL generado automáticamente el ${new Date().toLocaleString()}`,
    '',
    'DELETE FROM fase_final_cruces;',
    'DELETE FROM fase_final_rondas;',
    'DELETE FROM ediciones;',
    'DELETE FROM torneos;',
    'DELETE FROM clubes;',
    ''
  ];

  obtenerClubesLigaMX().forEach(c => {
    lineas.push(`INSERT INTO clubes (id, nombre, siglas, ambito, pais, division_actual, generacion, estrellas_base, estrellas_manual, escudo_url) VALUES (${escaparSQL(c.id)}, ${escaparSQL(c.nombre)}, ${escaparSQL(c.siglas)}, 'LIGA_MX', 'México', ${escaparSQL(c.divisionActual)}, ${c.generacion || 1}, ${c.estrellasBase || 2.5}, ${c.estrellasManual !== null ? c.estrellasManual : 'NULL'}, ${escaparSQL(c.escudoUrl || '')});`);
  });
  lineas.push('');

  obtenerTorneosLigaMX().forEach(t => {
    lineas.push(`INSERT INTO torneos (id, nombre, categoria, confederacion, nivel, trofeo_url) VALUES (${escaparSQL(t.id)}, ${escaparSQL(t.nombre)}, 'LIGA_MX', 'LIGA_MX', ${t.nivel || 1}, ${escaparSQL(t.trofeoUrl || '')});`);
  });
  lineas.push('');

  const idsLocales = new Set(obtenerTorneosLigaMX().map(t => t.id));
  db.ediciones.filter(ed => idsLocales.has(ed.torneoId)).forEach(ed => {
    lineas.push(`INSERT INTO ediciones (id, torneo_id, numero_edicion, etiqueta_temporada, num_participantes, formato_definicion, campeon_id, subcampeon_id, tercer_lugar_id, notas) VALUES (${escaparSQL(ed.id)}, ${escaparSQL(ed.torneoId)}, ${ed.numeroEdicion}, ${escaparSQL(ed.etiquetaTemporada || '')}, ${ed.numParticipantes || 20}, ${escaparSQL(ed.formatoDefinicion)}, ${escaparSQL(ed.campeonId)}, ${escaparSQL(ed.subcampeonId || '')}, ${escaparSQL(ed.tercerLugarId || '')}, ${escaparSQL(ed.notas || '')});`);
    (ed.rondas || []).forEach((r, rIdx) => {
      const rId = `${ed.id}_r${rIdx + 1}`;
      lineas.push(`INSERT INTO fase_final_rondas (id, edicion_id, orden_ronda, nombre_ronda) VALUES (${escaparSQL(rId)}, ${escaparSQL(ed.id)}, ${rIdx + 1}, ${escaparSQL(r.nombreRonda)});`);
      (r.cruces || []).forEach((cr, cIdx) => {
        const crId = `${rId}_c${cIdx + 1}`;
        lineas.push(`INSERT INTO fase_final_cruces (id, ronda_id, local_id, visitante_id, marcador_local, marcador_visitante, penales_info, ganador_id) VALUES (${escaparSQL(crId)}, ${escaparSQL(rId)}, ${escaparSQL(cr.localId)}, ${escaparSQL(cr.visitanteId)}, ${cr.marcadorLocal}, ${cr.marcadorVisitante}, ${escaparSQL(cr.penalesInfo || '')}, ${escaparSQL(cr.ganadorId)});`);
      });
    });
  });

  descargarArchivo('seed.sql', lineas.join('\n'), 'application/sql');
}

function exportarJSON() {
  descargarArchivo('respaldo_liga_mx_ficticia.json', JSON.stringify(db, null, 2), 'application/json');
}

function importarJSON(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (data.clubes && data.torneos && data.ediciones) {
        db = data;
        guardarDB();
        mostrarVista('vista-muro');
        alert('Respaldo cargado correctamente.');
      }
    } catch (err) {
      alert('El archivo JSON no tiene el formato válido.');
    }
  };
  reader.readAsText(file);
}

window.addEventListener('DOMContentLoaded', () => {
  mostrarVista('vista-muro');
});
