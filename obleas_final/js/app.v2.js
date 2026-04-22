// En Netlify (prod y netlify dev) la API vive en /api gracias a netlify.toml, en XAMPP es relativo
const API_URL = 'api';

function getNoCacheAssetUrl(path, seed = '') {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${seed}`;
  return `${path}?v=${encodeURIComponent(stamp)}`;
}

// Estado global
let productos = [];
let trabajadores = [];
let productosVenta = [];
let totalVenta = 0;
let usuarioActual = null;

// Estado UI de ventas (POS)
let ventaBusqueda = '';
let ventaCategoria = 'Todas';

function getAutoPrintEnabled() {
  const checkbox = qs('auto-print');
  if (checkbox) {
    return checkbox.checked;
  }
  const raw = localStorage.getItem('autoPrint');
  return raw === null ? true : raw === 'true';
}

function wireAutoPrintSetting() {
  const checkbox = qs('auto-print');
  if (!checkbox) return;
  const raw = localStorage.getItem('autoPrint');
  if (raw !== null) checkbox.checked = raw === 'true';
  checkbox.addEventListener('change', () => {
    localStorage.setItem('autoPrint', checkbox.checked ? 'true' : 'false');
  });
}

// -------------------- Helpers --------------------

async function fetchJson(url, options = {}) {
  const token = localStorage.getItem('token');

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });

  // Si la sesión expiró, manda al login
  if (response.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = 'login.html';
    return null;
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    const message = (data && data.error) ? data.error : `Error HTTP ${response.status}`;
    const err = new Error(message);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

function formatMoney(value) {
  const num = Number(value || 0);
  return `$${num.toFixed(2)}`;
}

function qs(id) {
  return document.getElementById(id);
}

function normalizeText(value) {
  const s = String(value || '').toLowerCase();
  // Quitar acentos sin usar unicode property escapes
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// -------------------- Auth --------------------

document.addEventListener('DOMContentLoaded', () => {
  boot();
});

async function boot() {
  try {
    usuarioActual = await fetchJson(`${API_URL}/auth/me`, { method: 'GET' });
    if (!usuarioActual) return;

    configurarMenuMovil();
    configurarNavegacion();
    configurarUI();

    await inicializarDatos();

    // Mostrar dashboard por defecto
    mostrarSeccion('dashboard');
  } catch (e) {
    console.error('Error boot:', e);
    window.location.href = 'login.html';
  }
}

function configurarUI() {
  // Header user info
  const fechaEl = qs('fecha-actual');
  if (fechaEl) {
    const rol = usuarioActual.rol === 'admin' ? 'Administrador' : 'Trabajador';
    const fecha = new Date();
    const opciones = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    fechaEl.innerHTML = `
      <div style="text-align:right;">
        <div><strong>${usuarioActual.nombre}</strong> (${rol})</div>
        <div style="font-size:0.85rem;margin-top:0.25rem;color:#64748b;">${fecha.toLocaleDateString('es-ES', opciones)}</div>
      </div>
    `;
  }

  // Menú por rol
  if (usuarioActual.rol !== 'admin') {
    document.querySelectorAll('.menu-item').forEach((item) => {
      const section = item.dataset.section;
      if (section === 'productos' || section === 'trabajadores' || section === 'reportes' || section === 'asignar-stock') {
        item.style.display = 'none';
      }
    });

    // También ocultar filtros por trabajador en historial
    const filtroTrabajador = qs('filtro-trabajador');
    if (filtroTrabajador) {
      filtroTrabajador.parentElement && (filtroTrabajador.parentElement.style.display = 'none');
    }
  }

  // Estado inicial de lista de venta
  actualizarListaVenta();
  wireAutoPrintSetting();
}

async function cerrarSesion() {
  try {
    await fetchJson(`${API_URL}/auth/logout`, { method: 'POST' });
  } catch (e) {
    // igual redirigimos
  }
  localStorage.removeItem('user');
  localStorage.removeItem('token');
  window.location.href = 'login.html';
}

// Exponer para onclick en HTML
window.cerrarSesion = cerrarSesion;

// -------------------- Navegación --------------------

function configurarNavegacion() {
  const menuItems = document.querySelectorAll('.menu-item');

  menuItems.forEach((item) => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const sectionId = item.dataset.section;

      // Evitar que un trabajador llegue a pantallas admin
      if (usuarioActual.rol !== 'admin' && (sectionId === 'productos' || sectionId === 'trabajadores' || sectionId === 'reportes')) {
        mostrarSeccion('dashboard');
        return;
      }

      menuItems.forEach((mi) => mi.classList.remove('active'));
      item.classList.add('active');

      mostrarSeccion(sectionId);
      cerrarMenuMovil();
    });
  });
}

function configurarMenuMovil() {
  const toggleBtn = qs('menu-toggle');
  const backdrop = qs('mobile-menu-backdrop');

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('mobile-menu-open');
    });
  }

  if (backdrop) {
    backdrop.addEventListener('click', cerrarMenuMovil);
  }

  window.addEventListener('resize', () => {
    if (window.innerWidth > 768) {
      cerrarMenuMovil();
    }
  });
}

function cerrarMenuMovil() {
  document.body.classList.remove('mobile-menu-open');
}

function mostrarSeccion(sectionId) {
  document.querySelectorAll('.content-section').forEach((section) => {
    section.classList.remove('active');
  });

  const section = document.getElementById(sectionId);
  if (section) section.classList.add('active');

  const titulos = {
    dashboard: 'Dashboard',
    ventas: 'Nueva Venta',
    productos: 'Inventario de Productos',
    historial: 'Historial de Ventas',
    trabajadores: 'Gestión de Trabajadores',
    reportes: 'Reportes',
    'asignar-stock': 'Asignar Inventario a Trabajadores'
  };

  const title = qs('page-title');
  if (title) title.textContent = titulos[sectionId] || '';

  // Cargar datos según sección
  switch (sectionId) {
    case 'dashboard':
      cargarDashboard();
      break;
    case 'ventas':
      cargarSelectTrabajadores();
      renderVentaPOS();

      // Si el usuario es trabajador, cargar su inventario automáticamente
      if (usuarioActual.rol === 'trabajador') {
        const workerSelect = qs('trabajador-select');
        if (workerSelect) {
          workerSelect.value = usuarioActual.id;
          // Disparar el evento change para cargar los productos
          workerSelect.dispatchEvent(new Event('change'));
        }
      }

      actualizarListaVenta();
      break;
    case 'productos':
      cargarTablaProductos();
      break;
    case 'historial':
      if (usuarioActual.rol !== 'admin') {
        // Fuerza que el filtro sea el propio (aunque backend ya lo limita)
        const ft = qs('filtro-trabajador');
        if (ft) {
          ft.value = String(usuarioActual.id);
          ft.disabled = true;
        }
      }
      cargarTablaVentas();
      cargarFiltroTrabajadores();
      break;
    case 'trabajadores':
      cargarTablaTrabajadores();
      break;
    case 'asignar-stock':
      cargarSelectTrabajadoresAsignar();
      if (qs('asignar-stock-buscar')) qs('asignar-stock-buscar').value = '';
      actualizarInterfazAsignacion();
      break;
  }
}

// -------------------- Helpers Fecha --------------------

function formatDateTime(dbDate) {
  if (!dbDate) return '';
  // SQLite CURRENT_TIMESTAMP devuelve YYYY-MM-DD HH:MM:SS en UTC.
  // Agregamos 'Z' para que el constructor de Date sepa que es UTC y lo pase a local.
  const dateStr = dbDate.includes(' ') ? dbDate.replace(' ', 'T') + 'Z' : dbDate;
  const d = new Date(dateStr);
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

function getFechaHoy() {
  return new Date().toISOString().split('T')[0];
}

function getFechaInicioSemana() {
  const hoy = new Date();
  const dia = hoy.getDay(); // 0 = domingo, 1 = lunes, ...
  const diff = dia === 0 ? -6 : 1 - dia; // Si es domingo, retroceder 6 días; si no, retroceder hasta el lunes
  const inicioSemana = new Date(hoy);
  inicioSemana.setDate(hoy.getDate() + diff);
  return inicioSemana.toISOString().split('T')[0];
}

function getFechaInicioMes() {
  const hoy = new Date();
  return new Date(hoy.getFullYear(), hoy.getMonth(), 1).toISOString().split('T')[0];
}

// -------------------- Datos iniciales --------------------

async function inicializarDatos() {
  await cargarProductos();
  await cargarTrabajadores();
}

// -------------------- Dashboard --------------------

async function cargarDashboard() {
  try {
    const data = await fetchJson(`${API_URL}/reportes/resumen`, { method: 'GET' });
    if (!data) return;

    qs('stat-productos').textContent = data.total_productos || 0;
    qs('stat-trabajadores').textContent = data.trabajadores_activos || 0;
    qs('stat-ventas-hoy').textContent = data.ventas_hoy || 0;
    qs('stat-total-hoy').textContent = formatMoney(data.total_hoy || 0);

    // Gráficos simples con divs
    if (usuarioActual.rol === 'admin') {
      configurarFiltrosVentasTrabajador();
      await cargarGraficoVentasTrabajador();
    } else {
      const cont = qs('ventas-trabajador-chart');
      if (cont) cont.innerHTML = '<p class="text-center text-light">Disponible solo para admin</p>';
    }

    await cargarGraficoProductosVendidos();
  } catch (e) {
    console.error('Dashboard:', e);
  }
}

function configurarFiltrosVentasTrabajador() {
  const filtroPeriodo = qs('filtro-periodo-ventas');
  const fechaInicio = qs('fecha-inicio-ventas');
  const fechaFin = qs('fecha-fin-ventas');
  const btnAplicar = qs('btn-aplicar-filtro-ventas');

  if (!filtroPeriodo) return;

  // Configurar fechas iniciales para personalizado
  const hoy = getFechaHoy();
  if (fechaInicio) fechaInicio.value = hoy;
  if (fechaFin) fechaFin.value = hoy;

  // Cambio de período
  filtroPeriodo.addEventListener('change', () => {
    const esPersonalizado = filtroPeriodo.value === 'personalizado';
    if (fechaInicio) fechaInicio.style.display = esPersonalizado ? 'block' : 'none';
    if (fechaFin) fechaFin.style.display = esPersonalizado ? 'block' : 'none';
    if (btnAplicar) btnAplicar.style.display = esPersonalizado ? 'block' : 'none';

    if (!esPersonalizado) {
      cargarGraficoVentasTrabajador();
    }
  });

  // Aplicar filtro personalizado
  if (btnAplicar) {
    btnAplicar.addEventListener('click', () => {
      cargarGraficoVentasTrabajador();
    });
  }
}

async function cargarGraficoVentasTrabajador() {
  try {
    // Obtener fechas según el filtro seleccionado
    const filtroPeriodo = qs('filtro-periodo-ventas');
    const fechaInicioInput = qs('fecha-inicio-ventas');
    const fechaFinInput = qs('fecha-fin-ventas');

    let fechaInicio, fechaFin;

    const periodo = filtroPeriodo ? filtroPeriodo.value : 'semana';

    switch (periodo) {
      case 'hoy':
        fechaInicio = fechaFin = getFechaHoy();
        break;
      case 'semana':
        fechaInicio = getFechaInicioSemana();
        fechaFin = getFechaHoy();
        break;
      case 'mes':
        fechaInicio = getFechaInicioMes();
        fechaFin = getFechaHoy();
        break;
      case 'personalizado':
        fechaInicio = fechaInicioInput ? fechaInicioInput.value : getFechaHoy();
        fechaFin = fechaFinInput ? fechaFinInput.value : getFechaHoy();
        break;
      default:
        fechaInicio = getFechaInicioSemana();
        fechaFin = getFechaHoy();
    }

    const data = await fetchJson(`${API_URL}/reportes/ventas-por-trabajador?fecha_inicio=${fechaInicio}&fecha_fin=${fechaFin}`, { method: 'GET' });
    if (!data) return;

    const container = qs('ventas-trabajador-chart');
    if (!container) return;

    if (data.length === 0 || data.every(i => i.total_vendido === 0)) {
      const periodoTexto = periodo === 'hoy' ? 'hoy' :
        periodo === 'semana' ? 'esta semana' :
          periodo === 'mes' ? 'este mes' : 'en el período seleccionado';
      container.innerHTML = `<p class="text-center text-light">No hay ventas registradas ${periodoTexto}</p>`;
      return;
    }

    // Calcular el máximo para la escala de las barras
    const maxVendido = Math.max(...data.map(i => i.total_vendido), 1);

    container.innerHTML = '<div class="chart-container"></div>';
    const chartBody = container.querySelector('.chart-container');

    data.forEach((item) => {
      const porcentaje = (item.total_vendido / maxVendido) * 100;
      const isAdmin = trabajadores.find(t => t.id === item.id)?.rol === 'admin';

      const row = document.createElement('div');
      row.className = 'chart-row';
      row.innerHTML = `
        <div class="chart-info">
          <span>${item.nombre} ${isAdmin ? '<small>(Admin)</small>' : ''}</span>
          <span>${formatMoney(item.total_vendido)} (${item.total_ventas})</span>
        </div>
        <div class="chart-bar-bg">
          <div class="chart-bar-fill ${isAdmin ? 'admin' : ''}" style="width: 0%"></div>
        </div>
      `;
      chartBody.appendChild(row);

      // Trigger animation
      setTimeout(() => {
        const fill = row.querySelector('.chart-bar-fill');
        if (fill) fill.style.width = `${porcentaje}%`;
      }, 100);
    });
  } catch (e) {
    console.error('Grafico ventas trabajador:', e);
  }
}

async function cargarGraficoProductosVendidos() {
  try {
    const data = await fetchJson(`${API_URL}/reportes/productos-mas-vendidos`, { method: 'GET' });
    if (!data) return;

    const container = qs('productos-vendidos-chart');
    if (!container) return;

    container.innerHTML = '';
    data.forEach((item) => {
      const div = document.createElement('div');
      div.className = 'reporte-item';
      div.innerHTML = `
        <h4>${item.nombre}</h4>
        <p>Cantidad: ${item.cantidad_vendida} | Total: ${formatMoney(item.total_vendido)}</p>
      `;
      container.appendChild(div);
    });
  } catch (e) {
    console.error('Grafico productos vendidos:', e);
  }
}

// -------------------- Productos --------------------

async function cargarProductos() {
  try {
    const data = await fetchJson(`${API_URL}/productos`, { method: 'GET' });
    if (!data) return [];
    productos = data.map(i => ({
      id: Number(i.id),
      nombre: String(i.nombre),
      categoria: String(i.categoria || ''),
      precio: Number(i.precio || 0),
      stock: Number(i.stock || 0)
    }));
    // Si estamos en la pantalla de ventas, refrescar catálogo (stock puede cambiar)
    renderVentaPOS(true);
    return productos;
  } catch (e) {
    console.error('Productos:', e);
    productos = [];
    return [];
  }
}

async function cargarTablaProductos() {
  await cargarProductos();

  const tbody = qs('productos-tabla');
  if (!tbody) return;

  if (!productos.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center">No hay productos registrados</td></tr>';
    return;
  }

  tbody.innerHTML = productos
    .map((p) => `
      <tr>
        <td data-label="ID">${p.id}</td>
        <td data-label="Nombre">${p.nombre}</td>
        <td data-label="Categoria">${p.categoria}</td>
        <td data-label="Precio">${formatMoney(p.precio)}</td>
        <td data-label="Stock">${p.stock}</td>
        <td data-label="Acciones">
          <button class="btn btn-sm btn-primary" onclick="editarProducto(${p.id})"><i class="fas fa-edit"></i></button>
          <button class="btn btn-sm btn-secondary" onclick="ajustarStockProducto(${p.id}, 'add')" title="Agregar stock"><i class="fas fa-plus"></i></button>
          <button class="btn btn-sm btn-secondary" onclick="ajustarStockProducto(${p.id}, 'sub')" title="Quitar stock"><i class="fas fa-minus"></i></button>
          <button class="btn btn-sm btn-danger" onclick="eliminarProducto(${p.id})"><i class="fas fa-trash"></i></button>
        </td>
      </tr>
    `)
    .join('');
}

async function ajustarStockProducto(productoId, mode) {
  const producto = productos.find((p) => p.id === productoId);
  if (!producto) {
    alert('Producto no encontrado');
    return;
  }

  const label = mode === 'sub' ? 'quitar' : 'agregar';
  const raw = prompt(`¿Cuántas unidades deseas ${label} al stock de "${producto.nombre}"?`, '1');
  if (raw === null) return;

  const qty = Number(raw);
  if (!qty || Number.isNaN(qty) || qty <= 0) {
    alert('Cantidad inválida');
    return;
  }

  const delta = mode === 'sub' ? -Math.abs(qty) : Math.abs(qty);

  try {
    await fetchJson(`${API_URL}/productos/${productoId}/ajustar-stock`, {
      method: 'POST',
      body: JSON.stringify({ delta })
    });

    await cargarProductos();
    await cargarTablaProductos();
    cargarSelectProductos();
  } catch (e) {
    alert(e.message || 'Error al ajustar stock');
  }
}

function mostrarModalProducto(id = null) {
  const modal = qs('modal-producto');
  const titulo = qs('modal-titulo');
  const selectCategoria = qs('producto-categoria');

  if (!modal || !titulo) return;

  // Cargar categorías dinámicamente
  if (selectCategoria) {
    // Categorías base (siempre disponibles)
    const categoriasBase = ['Obleas', 'Botanas', 'Dulces', 'Bebidas', 'Otros'];

    // Obtener categorías existentes de los productos
    const categoriasExistentes = getCategoriasProductos();

    // Combinar y eliminar duplicados, ordenar alfabéticamente
    const todasCategorias = [...new Set([...categoriasBase, ...categoriasExistentes])]
      .sort((a, b) => a.localeCompare(b, 'es'));

    // Generar opciones del select
    selectCategoria.innerHTML = todasCategorias
      .map(cat => `<option value="${cat}">${cat}</option>`)
      .join('');
  }

  if (id) {
    titulo.textContent = 'Editar Producto';
    const producto = productos.find((p) => p.id === id);
    if (producto) {
      qs('producto-id').value = producto.id;
      qs('producto-nombre').value = producto.nombre;
      qs('producto-categoria').value = producto.categoria;
      qs('producto-precio').value = producto.precio;
      qs('producto-stock').value = producto.stock;
    }
  } else {
    titulo.textContent = 'Nuevo Producto';
    qs('producto-id').value = '';
    qs('producto-nombre').value = '';
    qs('producto-categoria').value = 'Obleas';
    qs('producto-precio').value = '';
    qs('producto-stock').value = '';
  }

  modal.classList.add('active');
}

function cerrarModalProducto() {
  const modal = qs('modal-producto');
  if (modal) modal.classList.remove('active');
}

async function guardarProducto() {
  const id = qs('producto-id').value;
  const nombre = qs('producto-nombre').value.trim();
  const categoria = qs('producto-categoria').value;
  const precio = Number(qs('producto-precio').value);
  const stock = Number(qs('producto-stock').value);

  if (!nombre || Number.isNaN(precio) || Number.isNaN(stock)) {
    alert('Por favor complete todos los campos correctamente');
    return;
  }

  try {
    const url = id ? `${API_URL}/productos/${id}` : `${API_URL}/productos`;
    const method = id ? 'PUT' : 'POST';

    await fetchJson(url, {
      method,
      body: JSON.stringify({ nombre, categoria, precio, stock })
    });

    alert(`Producto ${id ? 'actualizado' : 'creado'} exitosamente`);
    cerrarModalProducto();
    await cargarTablaProductos();
  } catch (e) {
    alert(e.message || 'Error al guardar el producto');
  }
}

function editarProducto(id) {
  mostrarModalProducto(id);
}

async function eliminarProducto(id) {
  if (!confirm('¿Está seguro de eliminar este producto?')) return;
  try {
    await fetchJson(`${API_URL}/productos/${id}`, { method: 'DELETE' });
    alert('Producto eliminado exitosamente');
    await cargarTablaProductos();
  } catch (e) {
    alert(e.message || 'Error al eliminar el producto');
  }
}

// Exponer
window.mostrarModalProducto = mostrarModalProducto;
window.cerrarModalProducto = cerrarModalProducto;
window.guardarProducto = guardarProducto;
window.editarProducto = editarProducto;
window.eliminarProducto = eliminarProducto;
window.ajustarStockProducto = ajustarStockProducto;

// -------------------- Trabajadores --------------------

async function cargarTrabajadores() {
  // Admin: puede traer todos. Trabajador: el backend devuelve 403 si intenta listar.
  try {
    const data = await fetchJson(`${API_URL}/trabajadores`, { method: 'GET' });
    if (!data) return [];
    trabajadores = data;
    return trabajadores;
  } catch (e) {
    if (e && e.status === 403) {
      trabajadores = [usuarioActual];
      return trabajadores;
    }
    console.error('Trabajadores:', e);
    trabajadores = [usuarioActual];
    return trabajadores;
  }
}

async function cargarTablaTrabajadores() {
  await cargarTrabajadores();

  const tbody = qs('trabajadores-tabla');
  if (!tbody) return;

  tbody.innerHTML = trabajadores
    .map((t) => `
      <tr>
        <td data-label="ID">${t.id}</td>
        <td data-label="Nombre">${t.nombre}</td>
        <td data-label="Usuario">${t.usuario || '-'}</td>
        <td data-label="Rol">${t.rol || 'trabajador'}</td>
        <td data-label="Telefono">${t.telefono || '-'}</td>
        <td data-label="Estado">
          <span class="badge ${t.activo ? 'badge-success' : 'badge-danger'}">${t.activo ? 'Activo' : 'Inactivo'}</span>
        </td>
        <td data-label="Acciones">
          <button class="btn btn-sm btn-primary" onclick="mostrarModalTrabajador(${t.id})" title="Editar"><i class="fas fa-edit"></i></button>
          <button class="btn btn-sm btn-danger" onclick="eliminarTrabajador(${t.id})" title="Desactivar"><i class="fas fa-user-slash"></i></button>
        </td>
      </tr>
    `)
    .join('');
}

function mostrarModalTrabajador(id = null) {
  const modal = qs('modal-trabajador');
  const titulo = qs('modal-trabajador-titulo');
  if (!modal || !titulo) return;

  const isEdit = id !== null && id !== undefined;
  const trabajador = isEdit ? trabajadores.find((t) => t.id === id) : null;

  if (isEdit && !trabajador) {
    alert('Trabajador no encontrado');
    return;
  }

  titulo.textContent = isEdit ? 'Editar Trabajador' : 'Nuevo Trabajador';

  qs('trabajador-id').value = isEdit ? trabajador.id : '';
  qs('trabajador-nombre').value = isEdit ? (trabajador.nombre || '') : '';
  qs('trabajador-usuario').value = isEdit ? (trabajador.usuario || '') : '';
  qs('trabajador-password').value = '';
  qs('trabajador-rol').value = isEdit ? (trabajador.rol || 'trabajador') : 'trabajador';
  qs('trabajador-telefono').value = isEdit ? (trabajador.telefono || '') : '';
  qs('trabajador-activo').value = isEdit ? (trabajador.activo ? 1 : 0) : 1;

  modal.classList.add('active');
}

function cerrarModalTrabajador() {
  const modal = qs('modal-trabajador');
  if (modal) modal.classList.remove('active');
}

async function guardarTrabajador() {
  const id = qs('trabajador-id').value;
  const nombre = qs('trabajador-nombre').value.trim();
  const usuario = qs('trabajador-usuario').value.trim();
  const password = qs('trabajador-password').value;
  const rol = qs('trabajador-rol').value;
  const telefono = qs('trabajador-telefono').value.trim();
  const activo = Number(qs('trabajador-activo').value);

  if (!nombre) {
    alert('Por favor ingrese el nombre del trabajador');
    return;
  }

  if (!usuario) {
    alert('Por favor ingrese el usuario (login)');
    return;
  }

  try {
    if (!id) {
      if (!password) {
        alert('Para crear un trabajador se requiere contraseña');
        return;
      }

      await fetchJson(`${API_URL}/trabajadores`, {
        method: 'POST',
        body: JSON.stringify({ nombre, usuario, password, rol, telefono, activo })
      });
      alert('Trabajador creado exitosamente');
    } else {
      const payload = { nombre, usuario, rol, telefono, activo };
      if (password) payload.password = password;

      await fetchJson(`${API_URL}/trabajadores/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      alert('Trabajador actualizado exitosamente');
    }

    cerrarModalTrabajador();
    await cargarTablaTrabajadores();
  } catch (e) {
    alert(e.message || 'Error al guardar el trabajador');
  }
}

async function eliminarTrabajador(id) {
  if (!confirm('¿Seguro que deseas desactivar este trabajador? (Ya no podrá iniciar sesión)')) return;

  try {
    await fetchJson(`${API_URL}/trabajadores/${id}`, { method: 'DELETE' });
    alert('Trabajador desactivado');
    await cargarTablaTrabajadores();
  } catch (e) {
    alert(e.message || 'Error al desactivar el trabajador');
  }
}

window.mostrarModalTrabajador = mostrarModalTrabajador;
window.cerrarModalTrabajador = cerrarModalTrabajador;
window.guardarTrabajador = guardarTrabajador;
window.eliminarTrabajador = eliminarTrabajador;

// -------------------- Ventas --------------------

let ventaPOSWired = false;

function setupVentaPOSHandlers() {
  if (ventaPOSWired) return;
  ventaPOSWired = true;

  const buscar = qs('venta-buscar');
  if (buscar) {
    buscar.addEventListener('input', () => {
      ventaBusqueda = buscar.value || '';
      renderVentaCatalogo();
    });
  }

  const workerSelect = qs('trabajador-select');
  if (workerSelect) {
    workerSelect.addEventListener('change', async () => {
      const tid = workerSelect.value;
      if (tid) {
        const worker = trabajadores.find(t => String(t.id) === String(tid));
        const isAdmin = worker && worker.rol === 'admin';

        try {
          let data;
          if (isAdmin) {
            // Cargar productos del stock GLOBAL
            data = await fetchJson(`${API_URL}/productos`);
          } else {
            // Cargar productos asignados a ESTE trabajador
            data = await fetchJson(`${API_URL}/inventario/${tid}`);
          }

          // Transformamos para que renderVentaCatalogo lo use igual que 'productos'
          productos = data.map(i => ({
            id: Number(i.producto_id || i.id), // Asegurar que sea número para comparaciones estrictas
            nombre: String(i.nombre),
            categoria: String(i.categoria || ''),
            precio: Number(i.precio || 0),
            stock: Number(i.stock || 0)
          }));
          renderVentaPOS(true);
        } catch (e) {
          console.error('Error cargando inventario:', e);
          productos = [];
          renderVentaPOS(true);
        }
      } else {
        productos = [];
        renderVentaPOS(true);
      }
    });
  }
}

function getCartQty(productId) {
  const item = productosVenta.find((p) => p.id === Number(productId));
  return item ? Number(item.cantidad || 0) : 0;
}

function getCategoriasProductos() {
  const set = new Set();
  (productos || []).forEach((p) => {
    const c = (p.categoria || '').trim();
    if (c) set.add(c);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
}

function renderVentaCategorias() {
  const cont = qs('venta-categorias');
  if (!cont) return;

  const cats = ['Todas', ...getCategoriasProductos()];
  cont.innerHTML = cats
    .map((c) => {
      const active = c === ventaCategoria ? 'active' : '';
      return `<button type="button" class="venta-cat-btn ${active}" data-cat="${encodeURIComponent(c)}">${c}</button>`;
    })
    .join('');

  cont.querySelectorAll('button[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = decodeURIComponent(btn.getAttribute('data-cat') || 'Todas');
      ventaCategoria = cat;
      renderVentaCategorias();
      renderVentaCatalogo();
    });
  });
}

function renderVentaCatalogo() {
  const grid = qs('venta-productos-grid');
  if (!grid) return;

  const q = normalizeText(ventaBusqueda);
  const words = q.split(' ').filter(w => w.length > 0);

  const filtered = (productos || [])
    .filter((p) => {
      if (ventaCategoria !== 'Todas' && String(p.categoria || '') !== ventaCategoria) return false;
      if (words.length === 0) return true;

      const hay = normalizeText(`${p.nombre || ''} ${p.categoria || ''}`);
      // Debe contener TODAS las palabras buscadas (búsqueda fragmentada)
      return words.every(word => hay.includes(word));
    })
    .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));

  if (!filtered.length) {
    grid.innerHTML = '<div class="text-center text-light">Sin resultados</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const stock = Number(p.stock || 0);
      const disabled = stock <= 0 ? 'disabled' : '';
      const stockTxt = stock > 0 ? `Stock: ${stock}` : 'Sin stock';
      const inCart = getCartQty(p.id);
      const canSub = inCart > 0;
      const canAdd = stock > 0 && inCart < stock;
      return `
        <div class="venta-producto-card">
          <div class="venta-producto-top">
            <div class="venta-producto-nombre">${p.nombre}</div>
            ${inCart > 0 ? `<div class="venta-badge" title="En carrito">${inCart}</div>` : ''}
          </div>
          <div class="venta-producto-meta">
            <div>${formatMoney(p.precio)}</div>
            <div class="venta-stock">${stockTxt}</div>
          </div>
          <div class="venta-producto-actions">
            <button class="venta-step-btn" ${canSub ? '' : 'disabled'} onclick="quitarProductoVentaRapido(${p.id})">-</button>
            <button class="venta-add-btn" ${canAdd ? '' : 'disabled'} onclick="agregarProductoVentaRapido(${p.id})">+ Agregar</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderVentaPOS(_force = false) {
  // Solo si existe el nuevo UI
  if (!qs('venta-productos-grid')) return;
  setupVentaPOSHandlers();
  renderVentaCategorias();
  renderVentaCatalogo();

  // UX: enfocar búsqueda para trabajador
  if (usuarioActual && usuarioActual.rol === 'trabajador') {
    const buscar = qs('venta-buscar');
    if (buscar) setTimeout(() => buscar.focus(), 50);
  }
}

function agregarProductoVentaPorId(productoId, cantidad) {
  const qty = Number(cantidad || 1);
  if (!productoId || !Number.isFinite(qty) || qty <= 0) return;

  const producto = productos.find((p) => p.id === Number(productoId));
  if (!producto) {
    alert('Producto no encontrado');
    return;
  }

  const stock = Number(producto.stock || 0);
  const existente = productosVenta.find((p) => p.id === Number(productoId));
  const enCarrito = existente ? existente.cantidad : 0;
  const nuevaCantidad = enCarrito + qty;
  if (nuevaCantidad > stock) {
    alert(`Stock insuficiente. Disponible: ${stock}`);
    return;
  }

  if (existente) {
    existente.cantidad = nuevaCantidad;
  } else {
    productosVenta.push({
      id: producto.id,
      nombre: producto.nombre,
      precio: Number(producto.precio),
      cantidad: qty
    });
  }

  actualizarListaVenta();
}

function agregarProductoVentaRapido(productoId) {
  agregarProductoVentaPorId(productoId, 1);
}

function quitarProductoVentaRapido(productoId) {
  const idx = productosVenta.findIndex((p) => p.id === Number(productoId));
  if (idx === -1) return;
  cambiarCantidadVenta(idx, -1);
}

function cambiarCantidadVenta(index, delta) {
  const item = productosVenta[index];
  if (!item) return;
  const producto = productos.find((p) => p.id === item.id);
  const stock = producto ? Number(producto.stock || 0) : Infinity;

  const nueva = Number(item.cantidad || 0) + Number(delta || 0);
  if (nueva <= 0) {
    eliminarProductoVenta(index);
    return;
  }
  if (nueva > stock) {
    alert(`Stock insuficiente. Disponible: ${stock}`);
    return;
  }
  item.cantidad = nueva;
  actualizarListaVenta();
}

function setCantidadVenta(index, value) {
  const item = productosVenta[index];
  if (!item) return;
  const nueva = Number(value);
  if (!Number.isFinite(nueva) || nueva <= 0) {
    actualizarListaVenta();
    return;
  }
  const producto = productos.find((p) => p.id === item.id);
  const stock = producto ? Number(producto.stock || 0) : Infinity;
  if (nueva > stock) {
    alert(`Stock insuficiente. Disponible: ${stock}`);
    actualizarListaVenta();
    return;
  }
  item.cantidad = Math.trunc(nueva);
  actualizarListaVenta();
}

function cargarSelectTrabajadores() {
  const select = qs('trabajador-select');
  if (!select) return;

  if (usuarioActual.rol === 'trabajador') {
    select.innerHTML = `<option value="${usuarioActual.id}" selected>${usuarioActual.nombre}</option>`;
    select.disabled = true;
  } else {
    // Admin: necesita lista
    select.disabled = false;
    const activos = trabajadores.filter((t) => t.activo);
    select.innerHTML = '<option value="">Seleccionar trabajador...</option>' + activos.map((t) => `<option value="${t.id}">${t.nombre}</option>`).join('');
  }
}

function cargarSelectProductos() {
  const select = qs('producto-select');
  if (!select) return;

  const disponibles = productos.filter((p) => Number(p.stock) > 0);
  select.innerHTML = '<option value="">Seleccionar producto...</option>' + disponibles.map((p) => `<option value="${p.id}">${p.nombre} - ${formatMoney(p.precio)} (Stock: ${p.stock})</option>`).join('');
}

function agregarProductoVenta() {
  // Soporte legado (si aún existe el select)
  const ps = qs('producto-select');
  const ci = qs('cantidad-input');
  if (!ps || !ci) return;

  const productoId = Number(ps.value);
  const cantidad = Number(ci.value);

  if (!productoId || !cantidad || cantidad <= 0) {
    alert('Por favor seleccione un producto y cantidad válida');
    return;
  }

  const producto = productos.find((p) => p.id === productoId);
  if (!producto) {
    alert('Producto no encontrado');
    return;
  }

  if (cantidad > producto.stock) {
    alert(`Stock insuficiente. Disponible: ${producto.stock}`);
    return;
  }

  const existente = productosVenta.find((p) => p.id === productoId);
  if (existente) {
    const nuevaCantidad = existente.cantidad + cantidad;
    if (nuevaCantidad > producto.stock) {
      alert(`Stock insuficiente. Ya tiene ${existente.cantidad} en el carrito. Disponible: ${producto.stock}`);
      return;
    }
    existente.cantidad = nuevaCantidad;
  } else {
    productosVenta.push({
      id: producto.id,
      nombre: producto.nombre,
      precio: Number(producto.precio),
      cantidad
    });
  }

  actualizarListaVenta();
  ps.value = '';
  ci.value = '1';
}

function eliminarProductoVenta(index) {
  productosVenta.splice(index, 1);
  actualizarListaVenta();
}

function actualizarListaVenta() {
  const lista = qs('productos-venta-lista');
  if (!lista) return;

  if (!productosVenta.length) {
    lista.innerHTML = '<p class="text-center text-light">No hay productos agregados</p>';
    totalVenta = 0;
  } else {
    lista.innerHTML = productosVenta.map((p, index) => {
      const subtotal = p.precio * p.cantidad;
      return `
        <div class="producto-venta-item">
          <div class="producto-venta-info">
            <h4>${p.nombre}</h4>
            <p>${formatMoney(p.precio)} c/u</p>
          </div>
          <div class="venta-qty">
            <button type="button" onclick="cambiarCantidadVenta(${index}, -1)">-</button>
            <input type="number" min="1" value="${p.cantidad}" onchange="setCantidadVenta(${index}, this.value)">
            <button type="button" onclick="cambiarCantidadVenta(${index}, 1)">+</button>
          </div>
          <div class="venta-subtotal">${formatMoney(subtotal)}</div>
          <button class="btn btn-sm btn-danger" onclick="eliminarProductoVenta(${index})" title="Quitar"><i class="fas fa-trash"></i></button>
        </div>
      `;
    }).join('');

    totalVenta = productosVenta.reduce((sum, p) => sum + (p.precio * p.cantidad), 0);
  }

  const totalEl = qs('total-venta');
  if (totalEl) totalEl.textContent = totalVenta.toFixed(2);
}

async function completarVenta() {
  const trabajadorId = Number(qs('trabajador-select').value);

  if (!trabajadorId) {
    alert('Por favor seleccione un trabajador');
    return;
  }

  if (!productosVenta.length) {
    alert('Por favor agregue al menos un producto');
    return;
  }

  try {
    const payload = {
      trabajador_id: trabajadorId,
      productos: productosVenta.map((p) => ({ id: p.id, precio: p.precio, cantidad: p.cantidad }))
    };

    const result = await fetchJson(`${API_URL}/ventas`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    // Modificación para impresión directa:
    // 1. No mostrar alert
    // 2. Renderizar ticket y mandar imprimir
    await mostrarTicket(result.id, true);

    // 3. Limpiar venta inmediatamente
    cancelarVenta();

    await cargarProductos();
    cargarSelectProductos();
  } catch (e) {
    alert(e.message || 'Error al completar la venta');
  }
}

function cancelarVenta() {
  productosVenta = [];
  totalVenta = 0;
  const ts = qs('trabajador-select');
  if (ts && usuarioActual.rol !== 'trabajador') ts.value = '';
  const ps = qs('producto-select');
  if (ps) ps.value = '';
  const ci = qs('cantidad-input');
  if (ci) ci.value = '1';

  const buscar = qs('venta-buscar');
  if (buscar) buscar.value = '';
  ventaBusqueda = '';
  // No tocamos la categoría, se queda como estaba

  actualizarListaVenta();
}

window.agregarProductoVenta = agregarProductoVenta;
window.agregarProductoVentaRapido = agregarProductoVentaRapido;
window.quitarProductoVentaRapido = quitarProductoVentaRapido;
window.cambiarCantidadVenta = cambiarCantidadVenta;
window.setCantidadVenta = setCantidadVenta;
window.eliminarProductoVenta = eliminarProductoVenta;
window.completarVenta = completarVenta;
window.cancelarVenta = cancelarVenta;

// -------------------- Historial --------------------

async function cargarTablaVentas(filtros = {}) {
  try {
    let url = `${API_URL}/ventas?`;
    if (filtros.trabajador_id) url += `trabajador_id=${encodeURIComponent(filtros.trabajador_id)}&`;
    if (filtros.fecha_inicio) url += `fecha_inicio=${encodeURIComponent(filtros.fecha_inicio)}&`;
    if (filtros.fecha_fin) url += `fecha_fin=${encodeURIComponent(filtros.fecha_fin)}&`;

    const ventas = await fetchJson(url, { method: 'GET' });
    if (!ventas) return;

    const tbody = qs('ventas-tabla');
    if (!tbody) return;

    if (!ventas.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center">No hay ventas registradas</td></tr>';
      return;
    }

    const esAdmin = usuarioActual && usuarioActual.rol === 'admin';

    tbody.innerHTML = ventas.map((v) => {
      const fecha = formatDateTime(v.fecha);
      const botonesAdmin = esAdmin ? `
            <button class="btn btn-sm btn-warning" onclick="editarVenta(${v.id})" title="Modificar venta"><i class="fas fa-edit"></i></button>
            <button class="btn btn-sm btn-danger" onclick="eliminarVenta(${v.id})" title="Eliminar venta"><i class="fas fa-trash"></i></button>
      ` : '';
      return `
        <tr>
          <td data-label="ID">${v.id}</td>
          <td data-label="Trabajador">${v.trabajador_nombre}</td>
          <td data-label="Total">${formatMoney(v.total)}</td>
          <td data-label="Fecha">${fecha}</td>
          <td data-label="Acciones">
            <button class="btn btn-sm btn-primary" onclick="verDetalleVenta(${v.id})"><i class="fas fa-eye"></i></button>
            ${botonesAdmin}
          </td>
        </tr>
      `;
    }).join('');
  } catch (e) {
    console.error('Historial:', e);
  }
}

function cargarFiltroTrabajadores() {
  const select = qs('filtro-trabajador');
  if (!select) return;

  if (usuarioActual.rol !== 'admin') {
    select.innerHTML = `<option value="${usuarioActual.id}">${usuarioActual.nombre}</option>`;
    select.disabled = true;
    return;
  }

  select.disabled = false;
  select.innerHTML = '<option value="">Todos los trabajadores</option>' + trabajadores.map((t) => `<option value="${t.id}">${t.nombre}</option>`).join('');
}

function filtrarVentas() {
  const filtros = {
    trabajador_id: qs('filtro-trabajador') ? qs('filtro-trabajador').value : '',
    fecha_inicio: qs('filtro-fecha-inicio') ? qs('filtro-fecha-inicio').value : '',
    fecha_fin: qs('filtro-fecha-fin') ? qs('filtro-fecha-fin').value : ''
  };
  cargarTablaVentas(filtros);
}

async function verDetalleVenta(id) {
  await mostrarTicket(id);
}

// -------------------- Eliminar Venta (solo admin) --------------------

async function eliminarVenta(id) {
  if (!confirm(`¿Estás seguro de que deseas ELIMINAR la venta #${id}? Se restaurará el stock correspondiente. Esta acción no se puede deshacer.`)) return;

  try {
    await fetchJson(`${API_URL}/ventas/${id}`, { method: 'DELETE' });
    alert('Venta eliminada exitosamente. El stock ha sido restaurado.');
    await cargarTablaVentas();
    await cargarProductos();
  } catch (e) {
    alert(e.message || 'Error al eliminar la venta');
  }
}

// -------------------- Editar Venta (solo admin) --------------------

let productosEditVenta = [];
let editVentaId = null;

async function editarVenta(id) {
  try {
    const venta = await fetchJson(`${API_URL}/ventas/${id}`, { method: 'GET' });
    if (!venta) return;

    editVentaId = id;
    productosEditVenta = (venta.detalles || []).map(d => ({
      id: d.producto_id,
      nombre: d.producto_nombre,
      precio: Number(d.precio_unitario),
      cantidad: Number(d.cantidad)
    }));

    const modal = qs('modal-editar-venta');
    if (!modal) return;

    qs('editar-venta-id').textContent = id;
    qs('editar-venta-trabajador').textContent = venta.trabajador_nombre;
    renderListaEditVenta();
    modal.classList.add('active');
  } catch (e) {
    alert(e.message || 'Error al cargar la venta para editar');
  }
}

function renderListaEditVenta() {
  const lista = qs('editar-venta-productos');
  if (!lista) return;

  if (!productosEditVenta.length) {
    lista.innerHTML = '<p class="text-center text-light">No hay productos en esta venta</p>';
    qs('editar-venta-total').textContent = '0.00';
    return;
  }

  lista.innerHTML = productosEditVenta.map((p, idx) => {
    const subtotal = p.precio * p.cantidad;
    return `
      <div class="producto-venta-item">
        <div class="producto-venta-info">
          <h4>${p.nombre}</h4>
          <p>${formatMoney(p.precio)} c/u</p>
        </div>
        <div class="venta-qty">
          <button type="button" onclick="editVentaCambiarCantidad(${idx}, -1)">-</button>
          <input type="number" min="1" value="${p.cantidad}" onchange="editVentaSetCantidad(${idx}, this.value)">
          <button type="button" onclick="editVentaCambiarCantidad(${idx}, 1)">+</button>
        </div>
        <div class="venta-subtotal">${formatMoney(subtotal)}</div>
        <button class="btn btn-sm btn-danger" onclick="editVentaEliminarProducto(${idx})" title="Quitar producto"><i class="fas fa-trash"></i></button>
      </div>
    `;
  }).join('');

  const total = productosEditVenta.reduce((sum, p) => sum + (p.precio * p.cantidad), 0);
  qs('editar-venta-total').textContent = total.toFixed(2);
}

function editVentaCambiarCantidad(idx, delta) {
  const item = productosEditVenta[idx];
  if (!item) return;
  const nueva = item.cantidad + delta;
  if (nueva <= 0) {
    editVentaEliminarProducto(idx);
    return;
  }
  item.cantidad = nueva;
  renderListaEditVenta();
}

function editVentaSetCantidad(idx, value) {
  const item = productosEditVenta[idx];
  if (!item) return;
  const nueva = Number(value);
  if (!Number.isFinite(nueva) || nueva <= 0) {
    renderListaEditVenta();
    return;
  }
  item.cantidad = Math.trunc(nueva);
  renderListaEditVenta();
}

function editVentaEliminarProducto(idx) {
  productosEditVenta.splice(idx, 1);
  renderListaEditVenta();
}

function cerrarModalEditarVenta() {
  const modal = qs('modal-editar-venta');
  if (modal) modal.classList.remove('active');
  editVentaId = null;
  productosEditVenta = [];
}

async function guardarEdicionVenta() {
  if (!editVentaId) return;

  if (!productosEditVenta.length) {
    alert('La venta debe tener al menos un producto. Si deseas eliminarla, usa el botón de eliminar.');
    return;
  }

  if (!confirm(`¿Confirmas los cambios en la venta #${editVentaId}? Se ajustará el stock automáticamente.`)) return;

  try {
    await fetchJson(`${API_URL}/ventas/${editVentaId}`, {
      method: 'PUT',
      body: JSON.stringify({
        productos: productosEditVenta.map(p => ({ id: p.id, precio: p.precio, cantidad: p.cantidad }))
      })
    });

    alert('Venta modificada exitosamente.');
    cerrarModalEditarVenta();
    await cargarTablaVentas();
    await cargarProductos();
  } catch (e) {
    alert(e.message || 'Error al modificar la venta');
  }
}

window.filtrarVentas = filtrarVentas;
window.verDetalleVenta = verDetalleVenta;
window.eliminarVenta = eliminarVenta;
window.editarVenta = editarVenta;
window.editVentaCambiarCantidad = editVentaCambiarCantidad;
window.editVentaSetCantidad = editVentaSetCantidad;
window.editVentaEliminarProducto = editVentaEliminarProducto;
window.cerrarModalEditarVenta = cerrarModalEditarVenta;
window.guardarEdicionVenta = guardarEdicionVenta;

// -------------------- Ticket --------------------

async function mostrarTicket(ventaId, autoPrint = false) {
  try {
    const venta = await fetchJson(`${API_URL}/ventas/${ventaId}`, { method: 'GET' });
    if (!venta) return;

    const fecha = formatDateTime(venta.fecha);

    let ticketHTML = `
      <div class="ticket-paper">
        <div class="ticket-header">
          <img src="assets/logo.png" alt="Logo" class="ticket-logo">
          <h2>Obleas & Botanas</h2>
          <p>Sistema de Ventas</p>
        </div>
        <div class="ticket-info">
          <p><strong>Ticket #:</strong> ${venta.id}</p>
          <p><strong>Trabajador:</strong> ${venta.trabajador_nombre}</p>
          <p><strong>Fecha:</strong> ${fecha}</p>
        </div>
        <div class="ticket-productos">
    `;

    (venta.detalles || []).forEach((d) => {
      ticketHTML += `
        <div class="ticket-producto">
          <div>
            <div>${d.producto_nombre}</div>
            <div>${d.cantidad} x ${formatMoney(d.precio_unitario)}</div>
          </div>
          <div>${formatMoney(d.subtotal)}</div>
        </div>
      `;
    });

    const totalTicket = Number.isFinite(Number(venta.total))
      ? Number(venta.total)
      : (venta.detalles || []).reduce((sum, d) => sum + (Number(d.subtotal) || 0), 0);

    const qrImageSrc = getNoCacheAssetUrl('assets/qr.png', venta.id || ventaId || 'ticket');

    ticketHTML += `
        </div>
        <div class="ticket-total"><p>TOTAL: ${formatMoney(totalTicket)}</p></div>
        <div class="ticket-footer">
          <p>¡Gracias por su compra!</p>
          <br>
          <p style="font-weight: bold; font-size: 12px; margin-bottom: 2px;">Visita nuestra página web</p>
          <img src="${qrImageSrc}" class="ticket-qr" alt="QR">
        </div>
      </div>
    `;

    const cont = qs('ticket-contenido');
    if (cont) cont.innerHTML = ticketHTML;

    const modal = qs('modal-ticket');

    if (autoPrint) {
      // IMPRESIÓN AUTOMÁTICA VIA IFRAME (Estrategia más compatible)
      imprimirViaIframe(ticketHTML);
    } else {
      // MOSTRAR MODAL (Solo si no es auto-print, ej. desde historial)
      if (modal) modal.classList.add('active');
    }
  } catch (e) {
    console.error(e);
    alert(e.message || 'Error al mostrar el ticket');
  }
}

// Función para imprimir usando el iframe oculto (Solución definitiva para Android/PC)
function imprimirViaIframe(html) {
  const iframe = document.getElementById('iframe-impresion');
  if (!iframe) {
    window.print(); // Fallback si no existe el iframe
    return;
  }

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`
    <html>
      <head>
        <style>
          @page { size: 58mm auto; margin: 0; }
          body { 
            margin: 0; 
            padding: 0; 
            width: 58mm; 
            font-family: monospace;
            background: #fff;
            color: #000;
          }
          .ticket-container { 
            width: 58mm; 
            padding: 2mm; 
            box-sizing: border-box;
            page-break-after: always;
          }
          .ticket-container:last-child {
            page-break-after: auto;
          }
          .ticket-header { text-align: center; margin-bottom: 5px; border-bottom: 1px dashed #000; padding-bottom: 5px; }
          .ticket-logo { width: 140px; height: auto; display: block; margin: 0 auto 5px; }
          .ticket-header h2 { font-size: 15px; margin: 4px 0; text-transform: uppercase; }
          .ticket-header p { font-size: 11px; margin: 0; }
          .ticket-info { margin: 5px 0; font-size: 11px; }
          .ticket-info p { margin: 2px 0; }
          .ticket-productos { margin: 5px 0; padding: 5px 0; border-top: 1px dashed #000; border-bottom: 1px dashed #000; }
          .ticket-producto { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 11px; font-weight: bold; }
          .ticket-producto > div:first-child { flex: 1; padding-right: 5px; }
          .ticket-total { font-weight: 900; font-size: 16px; text-align: right; margin-top: 6px; border-top: 1px solid #000; padding-top: 4px; }
          .ticket-footer { text-align: center; margin-top: 10px; font-size: 11px; padding-bottom: 5mm; }
          .ticket-qr { width: 100%; max-width: 150px; height: auto; display: block; margin: 5px auto 0; }
        </style>
      </head>
      <body>
        <div class="ticket-container">
          ${html}
        </div>

        <script>
          // Esperar a que las imágenes carguen antes de imprimir
          window.onload = function() {
            window.print();
          };
        <\/script>
      </body>
    </html>
  `);
  doc.close();
}

function cerrarModalTicket() {
  const modal = qs('modal-ticket');
  if (modal) modal.classList.remove('active');
}

function imprimirTicket() {
  const html = qs('ticket-contenido') ? qs('ticket-contenido').innerHTML : '';
  imprimirViaIframe(html);
}

window.mostrarTicket = mostrarTicket;
window.cerrarModalTicket = cerrarModalTicket;
window.imprimirTicket = imprimirTicket;

// -------------------- Reportes (admin) --------------------

async function generarReporteTrabajadores() {
  try {
    const fechaInicio = qs('reporte-fecha-inicio').value;
    const fechaFin = qs('reporte-fecha-fin').value;

    let url = `${API_URL}/reportes/ventas-por-trabajador?`;
    if (fechaInicio) url += `fecha_inicio=${encodeURIComponent(fechaInicio)}&`;
    if (fechaFin) url += `fecha_fin=${encodeURIComponent(fechaFin)}&`;

    const data = await fetchJson(url, { method: 'GET' });
    if (!data) return;

    const container = qs('reporte-trabajadores-resultado');
    if (!container) return;

    if (!data.length) {
      container.innerHTML = '<p class="text-center">No hay datos para mostrar</p>';
      return;
    }

    container.innerHTML = data.map((t) => `
      <div class="reporte-item">
        <h4>${t.nombre}</h4>
        <p>Total Ventas: ${t.total_ventas}</p>
        <p>Total Vendido: ${formatMoney(t.total_vendido)}</p>
      </div>
  `).join('');
  } catch (e) {
    alert(e.message || 'Error al generar el reporte');
  }
}

async function generarReporteProductos() {
  try {
    const fechaInicio = qs('productos-fecha-inicio').value;
    const fechaFin = qs('productos-fecha-fin').value;

    let url = `${API_URL}/reportes/productos-mas-vendidos?`;
    if (fechaInicio) url += `fecha_inicio=${encodeURIComponent(fechaInicio)}&`;
    if (fechaFin) url += `fecha_fin=${encodeURIComponent(fechaFin)}&`;

    const data = await fetchJson(url, { method: 'GET' });
    if (!data) return;

    const container = qs('reporte-productos-resultado');
    if (!container) return;

    if (!data.length) {
      container.innerHTML = '<p class="text-center">No hay datos para mostrar</p>';
      return;
    }

    container.innerHTML = data.map((p) => `
      <div class="reporte-item">
        <h4>${p.nombre}</h4>
        <p>Categoría: ${p.categoria}</p>
        <p>Cantidad Vendida: ${p.cantidad_vendida}</p>
        <p>Total Vendido: ${formatMoney(p.total_vendido)}</p>
      </div>
  `).join('');
  } catch (e) {
    alert(e.message || 'Error al generar el reporte');
  }
}

// -------------------- Gestión de Inventario Masiva (Admin) --------------------

window.generarReporteTrabajadores = generarReporteTrabajadores;
window.generarReporteProductos = generarReporteProductos;

let datosAsignacionGlobal = []; // Para búsqueda local

function cargarSelectTrabajadoresAsignar() {
  const select = qs('asignar-trabajador-select');
  if (!select) return;

  select.innerHTML = '<option value="">Seleccionar trabajador...</option>' +
    trabajadores.filter(t => t.rol !== 'admin').map(t => `<option value="${t.id}">${t.nombre}</option>`).join('');
}

async function actualizarInterfazAsignacion() {
  const tid = qs('asignar-trabajador-select').value;
  const tbody = qs('asignaciones-tabla-masiva');
  if (!tbody) return;

  if (!tid) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center">Seleccione un trabajador para gestionar su inventario</td></tr>';
    return;
  }

  try {
    // 1. Cargar productos globales
    const prodsGlobales = await fetchJson(`${API_URL}/productos`);
    // 2. Cargar inventario del trabajador
    const invTrabajador = await fetchJson(`${API_URL}/inventario/trabajador/${tid}`);

    // Unir datos para la tabla
    datosAsignacionGlobal = prodsGlobales.map(p => {
      const enInv = invTrabajador.find(i => i.producto_id === p.id);
      return {
        id: p.id,
        nombre: p.nombre,
        categoria: p.categoria,
        stock_global: p.stock,
        stock_trabajador: enInv ? enInv.stock : 0
      };
    });

    renderTablaAsignacionMasiva();
  } catch (e) {
    console.error(e);
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-danger">Error al cargar datos de inventario</td></tr>';
  }
}

function renderTablaAsignacionMasiva() {
  const tbody = qs('asignaciones-tabla-masiva');
  const buscar = normalizeText(qs('asignar-stock-buscar')?.value || '');
  const words = buscar.split(' ').filter(w => w.length > 0);

  const filtered = datosAsignacionGlobal.filter(p => {
    if (words.length === 0) return true;
    const text = normalizeText(`${p.nombre} ${p.categoria}`);
    return words.every(w => text.includes(w));
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center">No se encontraron productos</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(p => `
    <tr>
      <td data-label="Producto">${p.nombre}</td>
      <td data-label="Categoria"><span class="badge" style="background:#e2e8f0; color:#475569;">${p.categoria}</span></td>
      <td data-label="Stock Global"><strong>${p.stock_global}</strong></td>
      <td data-label="En Inventario"><span class="text-primary" style="font-weight:600;">${p.stock_trabajador}</span></td>
      <td data-label="Anadir">
        <div class="assign-controls">
          <input type="number" class="form-control bulk-assign-input" 
                 id="assign-input-${p.id}"
                 data-id="${p.id}" data-global="${p.stock_global}" 
                 min="0" step="1" value="0" style="padding: 0.4rem; height: auto; width: 70px;">
          <button type="button" class="btn-mini" onclick="sumarAsignacion(${p.id}, 1)">+1</button>
          <button type="button" class="btn-mini" onclick="sumarAsignacion(${p.id}, 5)">+5</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function filtrarAsignacionMasiva() {
  renderTablaAsignacionMasiva();
}

async function guardarAsignacionMasiva() {
  const tid = qs('asignar-trabajador-select').value;
  if (!tid) {
    alert('Por favor seleccione un trabajador');
    return;
  }

  const inputs = document.querySelectorAll('.bulk-assign-input');
  const asignaciones = [];

  inputs.forEach(input => {
    const qty = Number(input.value);
    const pid = Number(input.dataset.id);
    const globalStock = Number(input.dataset.global);

    if (qty > 0) {
      if (qty > globalStock) {
        // En teoría ya validamos en el backend, pero avisamos aquí
        console.warn(`Producto ${pid} excede stock global`);
      }
      asignaciones.push({ producto_id: pid, cantidad: qty });
    }
  });

  if (asignaciones.length === 0) {
    alert('No has ingresado ninguna cantidad para asignar');
    return;
  }

  if (!confirm(`¿Estás seguro de asignar estos ${asignaciones.length} productos al trabajador?`)) return;

  try {
    await fetchJson(`${API_URL}/inventario/asignar-masivo`, {
      method: 'POST',
      body: JSON.stringify({ trabajador_id: tid, asignaciones })
    });

    alert('¡Inventario actualizado con éxito!');
    // Limpiar inputs y recargar
    qs('asignar-stock-buscar').value = '';
    await actualizarInterfazAsignacion();
  } catch (e) {
    alert(e.message || 'Error al guardar la asignación masiva');
  }
}

async function mostrarHistorialEntregas() {
  const tid = qs('asignar-trabajador-select').value;
  if (!tid) {
    alert('Por favor seleccione un trabajador primero');
    return;
  }

  try {
    const data = await fetchJson(`${API_URL}/inventario/historial-entregas/${tid}`);
    const modal = qs('modal-historial-entregas');
    const tbody = qs('tbody-historial-entregas');
    if (!modal || !tbody) return;

    if (!data.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center">No hay historial para este trabajador</td></tr>';
    } else {
      tbody.innerHTML = data.map(h => `
        <tr>
          <td data-label="Fecha">${formatDateTime(h.fecha)}</td>
          <td data-label="Total">${h.total_items} productos</td>
          <td data-label="Acciones">
            <button class="btn btn-sm btn-primary" onclick="verDetalleEntregaPasada(${h.id})">
              <i class="fas fa-eye"></i> Revisar / Repetir
            </button>
          </td>
        </tr>
      `).join('');
    }

    modal.classList.add('active');
  } catch (e) {
    alert('Error al cargar historial: ' + e.message);
  }
}

function cerrarModalHistorial() {
  qs('modal-historial-entregas').classList.remove('active');
}

async function verDetalleEntregaPasada(entregaId) {
  try {
    const data = await fetchJson(`${API_URL}/inventario/entrega/${entregaId}`);
    const modal = qs('modal-detalle-entrega');
    const tbody = qs('tbody-detalle-entrega');
    const btnRepetir = qs('btn-repetir-entrega');
    if (!modal || !tbody) return;

    tbody.innerHTML = data.map(d => `
      <tr>
        <td data-label="Producto">${d.nombre}</td>
        <td data-label="Cantidad"><strong>${d.cantidad}</strong></td>
      </tr>
    `).join('');

    // Configurar el botón de repetir
    btnRepetir.onclick = () => repetirEntregaAnterior(data);

    modal.classList.add('active');
  } catch (e) {
    alert('Error al cargar detalle: ' + e.message);
  }
}

function cerrarModalDetalleEntrega() {
  qs('modal-detalle-entrega').classList.remove('active');
}

async function repetirEntregaAnterior(productosRepetir) {
  const tid = qs('asignar-trabajador-select').value;
  if (!tid) return;

  if (!confirm(`¿Confirmas que deseas cargar estas mismas ${productosRepetir.length} variaciones de producto al trabajador?`)) return;

  try {
    const asignaciones = productosRepetir.map(p => ({
      producto_id: p.producto_id,
      cantidad: p.cantidad
    }));

    await fetchJson(`${API_URL}/inventario/asignar-masivo`, {
      method: 'POST',
      body: JSON.stringify({ trabajador_id: tid, asignaciones })
    });

    alert('¡Inventario repetido con éxito!');
    cerrarModalDetalleEntrega();
    cerrarModalHistorial();
    await actualizarInterfazAsignacion();
  } catch (e) {
    alert('Error al repetir entrega: ' + e.message);
  }
}

function sumarAsignacion(id, delta) {
  const input = document.getElementById(`assign-input-${id}`);
  if (!input) return;

  const current = Number(input.value || 0);
  const global = Number(input.dataset.global || 0);
  const next = current + delta;

  if (next > global) {
    input.value = global;
  } else if (next < 0) {
    input.value = 0;
  } else {
    input.value = next;
  }
}

window.actualizarInterfazAsignacion = actualizarInterfazAsignacion;
window.filtrarAsignacionMasiva = filtrarAsignacionMasiva;
window.guardarAsignacionMasiva = guardarAsignacionMasiva;
window.cargarSelectTrabajadoresAsignar = cargarSelectTrabajadoresAsignar;

window.mostrarHistorialEntregas = mostrarHistorialEntregas;
window.cerrarModalHistorial = cerrarModalHistorial;
window.verDetalleEntregaPasada = verDetalleEntregaPasada;
window.cerrarModalDetalleEntrega = cerrarModalDetalleEntrega;
window.repetirEntregaAnterior = repetirEntregaAnterior;
window.sumarAsignacion = sumarAsignacion;
