/* ==========================================================================
   NXTsavings — Frontend Application Controller
   Connected to Nexxtglobal's real Supabase tables:
     - semanas (numero=0 for Global Saldo Disponible; numero>=41 for each week)
     - gastos (id, semana_numero, producto, precio, precio_usdt, factura, fecha)
     - pending_purchases (id, item, priority, notes, date_added)
     - Storage bucket: recibos
   ========================================================================== */

const NG_SUPABASE_URL = "https://aswdqhmityjxyerblsfo.supabase.co";
const NG_SUPABASE_KEY = "sb_publishable_zOQEgkqE7PcpsqTOFUWN2w_Om3JjrxJ";
const STORAGE_BUCKET = "recibos";
const ADMIN_PASS = "nexxtsavings";
const VIEWER_PASS = "Ng90071";
const INVENTORY_USERS = [
  "Brhainer",
  "Samuel",
  "Carlos",
  "Kristian",
  "Orlando",
  "Gabriel",
  "Sherilyn",
];

// Clear any legacy persistent login from localStorage so closing the tab always ends the session
localStorage.removeItem("nxt_authenticated");
localStorage.removeItem("nxt_user_role");

const appState = {
  authenticated: sessionStorage.getItem("nxt_authenticated") === "true",
  userRole: sessionStorage.getItem("nxt_user_role") || "viewer", // 'admin' | 'viewer'
  backendMode: "detecting", // 'fastapi' or 'supabase-direct'
  lang: localStorage.getItem("nxt_lang") || "es",
  realCurrentWeek: null,
  selectedWeek: null,
  rate: 100.0,
  rateSource: "Binance P2P",
  rateUpdatedAt: "",
  logoBase64: "",
  logoPdfBase64: "",
  weekData: null,
  metrics: null,
  pendingPurchases: [],
  inventoryItems: [],
  inventoryLogs: [],
  recordCompressedFiles: [],
  editCompressedFiles: [],
  selectedPendingIds: [],
  multiTicketItems: [],
};

function isAdmin() {
  return appState.authenticated && appState.userRole === "admin";
}

function parsePendingMeta(notes) {
  if (!notes || typeof notes !== "string") return { purchased: false };
  const trimmed = notes.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.status === "purchased") {
        return {
          purchased: true,
          purchased_at: parsed.purchased_at || "",
          week: parsed.week || null,
          expense_id: parsed.expense_id || null,
          ticket_id: parsed.ticket_id || null,
        };
      }
    } catch (_) {
      // ignore invalid json
    }
  }
  return { purchased: false };
}

function getFileExt(fileRef) {
  const clean = String(fileRef || "").split("?")[0].split("#")[0];
  return (clean.split(".").pop() || "").toLowerCase();
}

function stripUrlQuery(url) {
  return String(url || "").split("?")[0].split("#")[0];
}

function getTicketIdFromUrl(url) {
  const m = String(url || "").match(/[?&]ticket=([^&|#]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

// ==========================================================================
// INTERNATIONALIZATION (i18n): EN & ES
// ==========================================================================
const TRANSLATIONS = {
  es: {
    brand_sub: "Nexxtglobal Weekly Budget Record",
    nav_logout: "Salir",
    rate_tooltip: "Tasa activa USDT / VES",
    sync_btn_title: "Sincronizar con Binance P2P",
    login_title: "🔒 Acceso al Sistema",
    login_subtitle: "Portal de Caja Chica y Presupuesto Semanal Nexxtglobal",
    login_user_lbl: "Tipo de Usuario",
    role_admin: "🔑 Superusuario (Acceso Total)",
    role_viewer: "👁️ Observador (Solo Lectura)",
    login_pass_lbl: "Contraseña",
    login_pass_ph: "Ingresa la clave de acceso...",
    login_session_note: "🔒 Por seguridad, la sesión se cierra automáticamente al cerrar esta pestaña o navegador.",
    login_btn: "Iniciar Sesión",
    role_badge_admin: "🔑 Superusuario",
    role_badge_viewer: "👁️ Solo Lectura",
    viewer_denied_toast: "Modo observador: no tienes permisos para modificar datos.",
    purchased_section_title: "✅ Adquiridos / Comprados",
    badge_purchased: "✅ Comprado",
    already_purchased_toast: (name, dt, wk) =>
      `ℹ️ "${name}" ya fue marcado como comprado${dt ? ` el ${dt}` : ""}${wk ? ` (Semana ${wk})` : ""}.`,
    pub_pending_title: "🛒 Lista de Compras Pendientes",
    pub_pending_sub: "Registra insumos o necesidades antes de entrar al sistema completo.",
    pub_pending_ph: "Insumo o necesidad (ej. Café, Papel, Marcadores)...",
    prio_high: "🔴 Alta",
    prio_med: "🟡 Media",
    prio_low: "🟢 Baja",
    prio_high_full: "🔴 Prioridad Alta",
    prio_med_full: "🟡 Prioridad Media",
    prio_low_full: "🟢 Prioridad Baja",
    btn_add: "Agregar",
    btn_add_short: "Añadir",
    week_ctrl_title: "📅 Control de Semana",
    week_caption_prefix: "Semana calendario actual: Semana",
    btn_sync_week: "Ir a Semana Actual",
    sb_pending_title: "🛒 Compras Pendientes",
    sb_pending_sub: "Toca ✅ para cargar al gasto y marcar como adquirido",
    sb_pending_ph: "Nuevo insumo pendiente...",
    funding_title_funded: (w, base) => `Semana ${w} fondeada (+$${formatNum(base)} USDT sumados al Saldo Disponible)`,
    funding_sub_funded: "El presupuesto semanal aprobado ya fue transferido y sumado al saldo disponible en caja.",
    btn_unfund: (base) => `➖ Revertir Fondeo (-$${formatNum(base)} USDT)`,
    funding_title_unfunded: (w) => `Presupuesto de Semana ${w} pendiente por transferir`,
    funding_sub_unfunded: "Haz clic en el botón cuando recibas la transferencia semanal para sumarla al saldo disponible.",
    btn_fund_week: "Fondear Semana",
    btn_fund_week_amt: (base) => `➕ Fondear Semana (+$${formatNum(base)} USDT)`,
    kpi_weekly_budget: "Presupuesto Semanal",
    kpi_global_avail: "Ahorro Disponible (Actual)",
    kpi_total_spent: "Total Gastado",
    kpi_rem_label: (b) => `Disponible de la semana (de $${formatNum(b)}):`,
    kpi_rem_unfunded: "⏳ Sin fondear aún — no han llegado los fondos de esta semana",
    kpi_rem_funded: "✅ Presupuesto semanal fondeado y activo",
    tab_record: "📝 Registrar Gasto",
    tab_summary: "📊 Historial y PDF",
    tab_inventory: "📦 Inventario",
    tab_edit: "✏️ Editar Gasto",
    tab_settings: "⚙️ Ajustes y Tasa",
    nav_m_record: "Registrar",
    nav_m_summary: "Historial/PDF",
    nav_m_inventory: "Inventario",
    nav_m_edit: "Editar",
    nav_m_settings: "Ajustes",
    pub_consume_title: "🥤 Registrar Consumo / Inventario Rápido",
    pub_consume_sub: "Selecciona tu nombre y el producto que tomaste para descontarlo automáticamente del inventario.",
    lbl_inv_user: "Usuario",
    lbl_inv_item: "Producto",
    lbl_inv_qty: "Cantidad",
    lbl_inv_qty_buy: "Cantidad comprada",
    lbl_inv_min: "Alerta stock bajo",
    lbl_inv_min_short: "Mínimo",
    lbl_inv_unit: "Unidad",
    lbl_inv_category: "Categoría",
    lbl_add_to_inv: "📦 Sumar este producto al inventario",
    btn_log_consumption: "Registrar Consumo",
    inv_title: "📦 Inventario y Consumos",
    inv_sub: "Controla el stock disponible, alertas de reposición y quién consume cada insumo.",
    inv_add_title: "➕ Agregar o Reponer Insumo Manualmente",
    empty_inv: "No hay productos registrados en el inventario todavía.",
    tbl_col_stock: "Stock",
    tbl_col_status: "Estado",
    tbl_col_last_buy: "Última Compra",
    inv_logs_title: "📋 Historial de Consumos y Entradas",
    inv_logs_only_week: "Filtrar por semana seleccionada",
    stock_ok: "✅ OK",
    stock_low: "⚠️ Bajo",
    stock_out: "🔴 Agotado",
    btn_restock_pending: "Reponer",
    btn_start_ticket: "Registrar Ticket",
    ticket_mode_title: "🧾 Compra Múltiple / Mismo Ticket",
    ticket_mode_sub: "Sube la factura una sola vez abajo; cada producto se guarda por separado para mantener tus estadísticas e inventario exactos.",
    btn_cancel_ticket: "✕ Cancelar ticket",
    ticket_total_lbl: "Total del ticket:",
    ticket_selected_count: (n) => `${n} seleccionado${n === 1 ? "" : "s"}`,
    ticket_inv_qty_lbl: "Cant. Inv.",
    ticket_price_lbl: "Monto (VES)",
    btn_delete_ticket_group: "Eliminar Ticket Completo",
    ticket_badge: "🧾 Ticket",
    ticket_group_banner: (n, names) =>
      `🧾 Parte de un Ticket Múltiple (${n} productos): ${names}`,
    ticket_pdf_header: (n, num) => `GASTO #${num} · ${n} PRODUCTOS`,
    cat_drinks: "Bebidas",
    cat_snacks: "Snacks",
    cat_coffee: "Café / Cocina",
    cat_office: "Oficina",
    cat_cleaning: "Limpieza",
    cat_medicine: "Medicina",
    cat_general: "General",
    record_title: "📝 Registrar Compra / Gasto",
    record_sub: "Las fotos tomadas desde el celular se comprimen automáticamente antes de subir.",
    resolving_pending_msg: "🛒 Completando compra pendiente:",
    btn_cancel_link: "✕ Cancelar vínculo",
    lbl_product_name: "Insumo, Producto o Servicio",
    ph_product_name: "Ej. Botellones de agua, Café, Artículos de limpieza...",
    lbl_price_ves: "Precio Pagado en Bolívares (VES)",
    lbl_est_usdt: "Equivalente estimado en USDT (a tasa actual)",
    lbl_receipts_dropzone: "Comprobantes de Pago / Facturas (Hasta 2 fotos PNG, JPG o PDF)",
    dropzone_prompt: "Toca aquí para tomar foto de la factura o elegir archivos (máx. 2)",
    dropzone_help: "Compresión inteligente integrada — se ajustan automáticamente de forma elegante en el PDF.",
    btn_save_expense: "Guardar Gasto en Semana",
    btn_saving_expense: "⏳ Guardando en Supabase y subiendo comprobantes...",
    summary_title: "📊 Historial de Gastos y Reportes",
    summary_sub: "Descarga o previsualiza el reporte PDF con las fotos de facturas incrustadas.",
    btn_preview_pdf: "Vista Previa PDF",
    btn_download_pdf: "Descargar PDF",
    btn_share_whatsapp: "Enviar a WhatsApp",
    wa_header: (w) => `🛒 *Compras Nexxtglobal — Semana ${w}*`,
    wa_footer: "📦 _Inventario actualizado._",
    wa_empty: "No hay compras registradas en esta semana para compartir.",
    empty_summary: "No hay gastos registrados en esta semana todavía.",
    tbl_col_item: "Insumo / Servicio",
    tbl_col_ves: "Monto (VES)",
    tbl_col_usdt: "Monto (USDT)",
    tbl_col_receipts: "Comprobantes",
    tbl_col_date: "Fecha",
    tbl_col_actions: "Acciones",
    no_receipt: "Sin adjunto",
    view_receipt_chip: (idx) => `Ver #${idx}`,
    edit_title: "✏️ Editar o Eliminar Gasto",
    edit_sub: "Corrige el nombre, el monto en VES o reemplaza los comprobantes adjuntos.",
    empty_edit: "No hay gastos registrados en esta semana para editar.",
    lbl_select_edit: "Selecciona el gasto a modificar",
    lbl_edit_price_ves: "Precio en Bolívares (VES)",
    lbl_new_est_usdt: "Nuevo equivalente en USDT",
    lbl_curr_receipts: "Comprobantes Actuales",
    no_curr_receipts: "Este gasto no tiene comprobantes adjuntos actualmente.",
    view_curr_chip: (idx, name) => `📎 Ver comprobante #${idx} (${name})`,
    edit_dropzone_prompt: "📎 Reemplazar comprobantes (opcional — hasta 2 fotos)",
    edit_dropzone_help: "Si no subes archivos nuevos, se conservarán los comprobantes actuales.",
    btn_save_changes: "Guardar Cambios",
    btn_updating_expense: "⏳ Actualizando en Supabase...",
    btn_delete_expense: "Eliminar Gasto",
    settings_title: "⚙️ Ajustes Financieros y Tasa USDT",
    settings_sub: "Configura el presupuesto aprobado por gerencia, el remanente acumulado y la tasa USDT/VES.",
    settings_budget_title: "💵 Presupuesto Semanal y Saldo Disponible",
    lbl_base_budget: "Presupuesto Semanal Aprobado ($ USDT)",
    lbl_global_bal: "Saldo Disponible Actual en Caja ($ USDT)",
    help_global_bal: "Este saldo es global y se mantiene actualizado sin importar qué semana consultes.",
    btn_save_settings: "Guardar Presupuesto y Saldo Disponible",
    settings_rate_title: "🪙 Tasa de Cambio USDT / VES",
    lbl_manual_rate: "Tasa Manual USDT (VES)",
    btn_apply_rate: "Aplicar Tasa Manual",
    btn_sync_binance: "Sincronizar en Vivo con Binance P2P",
    rate_last_sync_prefix: "Última sincronización:",
    btn_close_modal: "✕ Cerrar",
    pdf_modal_heading: "Vista Previa del Reporte PDF",
    toast_login_ok: "✅ Bienvenido al portal Nexxtglobal.",
    toast_logout: "Sesión cerrada.",
    toast_auth_err: "Contraseña incorrecta. Intenta de nuevo.",
    toast_max_photos: "Máximo 2 comprobantes por gasto. Se tomarán los primeros 2.",
    toast_optimizing: "Comprimiendo y optimizando comprobantes...",
    toast_pdf_generating: "📄 Generando reporte PDF...",
    toast_sync_week: (w) => `Sincronizado con Semana ${w}`,
    toast_rate_synced: (r) => `✅ Tasa actualizada: VES ${formatNum(r)}`,
    toast_rate_manual: (r) => `✅ Tasa establecida en VES ${formatNum(r)}`,
    toast_item_saved: (name, p) => `✅ Guardado "${name}" en Supabase (VES ${formatNum(p)})`,
    toast_item_updated: (name) => `✅ Gasto "${name}" actualizado en Supabase.`,
    toast_settings_saved: "✅ Presupuesto Semanal y Saldo Disponible Global actualizados.",
    confirm_delete: (name, p) => `¿Seguro que deseas eliminar el gasto "${name}" (VES ${formatNum(p)})? El monto se reintegrará al Saldo Disponible.`
  },
  en: {
    brand_sub: "Nexxtglobal Weekly Budget Record",
    nav_logout: "Log Out",
    rate_tooltip: "Active USDT / VES Rate",
    sync_btn_title: "Sync with Binance P2P",
    login_title: "🔒 System Access",
    login_subtitle: "Nexxtglobal Petty Cash & Weekly Budget Portal",
    login_user_lbl: "User Role",
    role_admin: "🔑 Superuser (Full Access)",
    role_viewer: "👁️ Viewer (Read-Only)",
    login_pass_lbl: "Password",
    login_pass_ph: "Enter access password...",
    login_session_note: "🔒 For security, your session closes automatically when you close this tab or browser.",
    login_btn: "Log In",
    role_badge_admin: "🔑 Superuser",
    role_badge_viewer: "👁️ Read-Only",
    viewer_denied_toast: "Viewer mode: you do not have permission to modify data.",
    purchased_section_title: "✅ Purchased / Acquired",
    badge_purchased: "✅ Purchased",
    already_purchased_toast: (name, dt, wk) =>
      `ℹ️ "${name}" was already marked as purchased${dt ? ` on ${dt}` : ""}${wk ? ` (Week ${wk})` : ""}.`,
    pub_pending_title: "🛒 Pending Purchases List",
    pub_pending_sub: "Log items or needs before entering the full system.",
    pub_pending_ph: "Item or supply needed (e.g. Coffee, Paper, Markers)...",
    prio_high: "🔴 High",
    prio_med: "🟡 Medium",
    prio_low: "🟢 Low",
    prio_high_full: "🔴 High Priority",
    prio_med_full: "🟡 Medium Priority",
    prio_low_full: "🟢 Low Priority",
    btn_add: "Add",
    btn_add_short: "Add",
    week_ctrl_title: "📅 Week Control",
    week_caption_prefix: "Current Calendar Week: Week",
    btn_sync_week: "Go to Current Week",
    sb_pending_title: "🛒 Pending Purchases",
    sb_pending_sub: "Tap ✅ to load into expense & mark as purchased",
    sb_pending_ph: "New pending item...",
    funding_title_funded: (w, base) => `Week ${w} funded (+$${formatNum(base)} USDT added to Available Savings)`,
    funding_sub_funded: "The approved weekly budget has been transferred and credited to available cash.",
    btn_unfund: (base) => `➖ Revert Funding (-$${formatNum(base)} USDT)`,
    funding_title_unfunded: (w) => `Week ${w} budget pending transfer`,
    funding_sub_unfunded: "Click this button once weekly funds arrive to add them to your available balance.",
    btn_fund_week: "Fund Week",
    btn_fund_week_amt: (base) => `➕ Fund Week (+$${formatNum(base)} USDT)`,
    kpi_weekly_budget: "Weekly Budget",
    kpi_global_avail: "Available Savings (Current)",
    kpi_total_spent: "Total Spent",
    kpi_rem_label: (b) => `Weekly Available (from $${formatNum(b)}):`,
    kpi_rem_unfunded: "⏳ Unfunded yet — weekly funds have not arrived",
    kpi_rem_funded: "✅ Weekly budget funded and active",
    tab_record: "📝 Record Expense",
    tab_summary: "📊 History & PDF",
    tab_inventory: "📦 Inventory",
    tab_edit: "✏️ Edit Expense",
    tab_settings: "⚙️ Settings & Rate",
    nav_m_record: "Record",
    nav_m_summary: "History/PDF",
    nav_m_inventory: "Inventory",
    nav_m_edit: "Edit",
    nav_m_settings: "Settings",
    pub_consume_title: "🥤 Log Consumption / Quick Inventory",
    pub_consume_sub: "Select your name and the item you took to deduct it automatically from inventory.",
    lbl_inv_user: "User",
    lbl_inv_item: "Product",
    lbl_inv_qty: "Quantity",
    lbl_inv_qty_buy: "Quantity bought",
    lbl_inv_min: "Low stock alert",
    lbl_inv_min_short: "Min",
    lbl_inv_unit: "Unit",
    lbl_inv_category: "Category",
    lbl_add_to_inv: "📦 Add this product to inventory",
    btn_log_consumption: "Log Consumption",
    inv_title: "📦 Inventory & Consumption",
    inv_sub: "Track available stock, restock alerts, and who consumes each supply.",
    inv_add_title: "➕ Manually Add or Restock Item",
    empty_inv: "No items registered in inventory yet.",
    tbl_col_stock: "Stock",
    tbl_col_status: "Status",
    tbl_col_last_buy: "Last Purchased",
    inv_logs_title: "📋 Consumption & Restock History",
    inv_logs_only_week: "Filter by selected week",
    stock_ok: "✅ OK",
    stock_low: "⚠️ Low",
    stock_out: "🔴 Out",
    btn_restock_pending: "Restock",
    btn_start_ticket: "Record Receipt",
    ticket_mode_title: "🧾 Multi-Item Purchase / Same Receipt",
    ticket_mode_sub: "Upload the receipt once below; each item is saved separately to keep your stats and inventory accurate.",
    btn_cancel_ticket: "✕ Cancel receipt",
    ticket_total_lbl: "Receipt total:",
    ticket_selected_count: (n) => `${n} selected`,
    ticket_inv_qty_lbl: "Inv. Qty",
    ticket_price_lbl: "Amount (VES)",
    btn_delete_ticket_group: "Delete Entire Receipt",
    ticket_badge: "🧾 Receipt",
    ticket_group_banner: (n, names) =>
      `🧾 Part of a Multi-Item Receipt (${n} items): ${names}`,
    ticket_pdf_header: (n, num) => `EXPENSE #${num} · ${n} ITEMS`,
    cat_drinks: "Drinks",
    cat_snacks: "Snacks",
    cat_coffee: "Coffee / Kitchen",
    cat_office: "Office",
    cat_cleaning: "Cleaning",
    cat_medicine: "Medicine",
    cat_general: "General",
    record_title: "📝 Record Expense / Purchase",
    record_sub: "Photos taken from your smartphone are automatically compressed before upload.",
    resolving_pending_msg: "🛒 Resolving pending item:",
    btn_cancel_link: "✕ Cancel link",
    lbl_product_name: "Item, Product or Service",
    ph_product_name: "E.g. Bottled water, Coffee, Cleaning supplies...",
    lbl_price_ves: "Price Paid in Bolivars (VES)",
    lbl_est_usdt: "Estimated USDT Equivalent (at current rate)",
    lbl_receipts_dropzone: "Payment Receipts / Invoices (Up to 2 photos PNG, JPG or PDF)",
    dropzone_prompt: "Tap here to take photo or choose files (max 2)",
    dropzone_help: "Built-in smart compression — photos fit automatically and elegantly in the PDF.",
    btn_save_expense: "Save Expense in Week",
    btn_saving_expense: "⏳ Saving to Supabase & uploading receipts...",
    summary_title: "📊 Expense History & Reports",
    summary_sub: "Download or preview the PDF report with embedded invoice photos.",
    btn_preview_pdf: "PDF Preview",
    btn_download_pdf: "Download PDF",
    btn_share_whatsapp: "Send to WhatsApp",
    wa_header: (w) => `🛒 *Nexxtglobal Purchases — Week ${w}*`,
    wa_footer: "📦 _Inventory updated._",
    wa_empty: "No purchases recorded for this week to share.",
    empty_summary: "No expenses recorded for this week yet.",
    tbl_col_item: "Item / Service",
    tbl_col_ves: "Amount (VES)",
    tbl_col_usdt: "Amount (USDT)",
    tbl_col_receipts: "Receipts",
    tbl_col_date: "Date",
    tbl_col_actions: "Actions",
    no_receipt: "No attachment",
    view_receipt_chip: (idx) => `View #${idx}`,
    edit_title: "✏️ Edit or Delete Expense",
    edit_sub: "Fix item name, price in VES or replace attached receipts.",
    empty_edit: "No expenses recorded for this week to edit.",
    lbl_select_edit: "Select expense to edit",
    lbl_edit_price_ves: "Price in Bolivars (VES)",
    lbl_new_est_usdt: "New USDT equivalent",
    lbl_curr_receipts: "Current Receipts",
    no_curr_receipts: "This expense currently has no receipts attached.",
    view_curr_chip: (idx, name) => `📎 View receipt #${idx} (${name})`,
    edit_dropzone_prompt: "📎 Replace receipts (optional — up to 2 photos)",
    edit_dropzone_help: "If you don't upload new files, existing receipts will be preserved.",
    btn_save_changes: "Save Changes",
    btn_updating_expense: "⏳ Updating in Supabase...",
    btn_delete_expense: "Delete Expense",
    settings_title: "⚙️ Financial Settings & USDT Rate",
    settings_sub: "Configure the approved budget from management, cumulative savings, and USDT/VES exchange rate.",
    settings_budget_title: "💵 Weekly Budget & Available Savings",
    lbl_base_budget: "Approved Weekly Budget ($ USDT)",
    lbl_global_bal: "Current Available Savings in Cash ($ USDT)",
    help_global_bal: "This balance is global and stays updated regardless of which week you view.",
    btn_save_settings: "Save Budget & Available Balance",
    settings_rate_title: "🪙 USDT / VES Exchange Rate",
    lbl_manual_rate: "Manual USDT Rate (VES)",
    btn_apply_rate: "Apply Manual Rate",
    btn_sync_binance: "Sync Live with Binance P2P",
    rate_last_sync_prefix: "Last sync:",
    btn_close_modal: "✕ Close",
    pdf_modal_heading: "PDF Report Preview",
    toast_login_ok: "✅ Welcome to the Nexxtglobal portal.",
    toast_logout: "Session closed.",
    toast_auth_err: "Incorrect password. Please try again.",
    toast_max_photos: "Maximum 2 receipts per expense. The first 2 will be processed.",
    toast_optimizing: "Compressing and optimizing receipts...",
    toast_pdf_generating: "📄 Generating PDF report...",
    toast_sync_week: (w) => `Synced to Week ${w}`,
    toast_rate_synced: (r) => `✅ Rate updated: VES ${formatNum(r)}`,
    toast_rate_manual: (r) => `✅ Rate set to VES ${formatNum(r)}`,
    toast_item_saved: (name, p) => `✅ Saved "${name}" to Supabase (VES ${formatNum(p)})`,
    toast_item_updated: (name) => `✅ Expense "${name}" updated in Supabase.`,
    toast_settings_saved: "✅ Weekly Budget and Global Available Savings updated.",
    confirm_delete: (name, p) => `Are you sure you want to delete expense "${name}" (VES ${formatNum(p)})? The amount will be refunded to Available Balance.`
  }
};

function t(key, ...args) {
  const dict = TRANSLATIONS[appState.lang] || TRANSLATIONS.es;
  const val = dict[key] !== undefined ? dict[key] : (TRANSLATIONS.es[key] || key);
  if (typeof val === "function") {
    return val(...args);
  }
  return val;
}

function applyTranslations() {
  document.documentElement.lang = appState.lang;
  const btnEs = document.getElementById("btn-lang-es");
  const btnEn = document.getElementById("btn-lang-en");
  if (btnEs) btnEs.classList.toggle("active", appState.lang === "es");
  if (btnEn) btnEn.classList.toggle("active", appState.lang === "en");

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    const translated = t(k);
    if (translated !== k) el.textContent = translated;
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const k = el.getAttribute("data-i18n-placeholder");
    el.setAttribute("placeholder", t(k));
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const k = el.getAttribute("data-i18n-title");
    el.setAttribute("title", t(k));
  });
}

function setLanguage(lang) {
  appState.lang = lang === "en" ? "en" : "es";
  localStorage.setItem("nxt_lang", appState.lang);
  applyTranslations();
  renderAll();
}

// ==========================================================================
// UTILITY HELPERS & AUTOMATIC IMAGE COMPRESSION
// ==========================================================================
function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 250);
  }, 3400);
}

function formatNum(num, decimals = 2) {
  const n = Number(num) || 0;
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function getISOWeekNumber() {
  const d = new Date();
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return weekNo;
}

function getISOWeekYear(d = new Date()) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  return date.getUTCFullYear();
}

function getISOWeekDates(weekNum, isoYear = getISOWeekYear()) {
  // Jan 4 is always inside ISO week 1
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7; // 1 (Mon) .. 7 (Sun)
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const targetMonday = new Date(week1Monday);
  targetMonday.setUTCDate(week1Monday.getUTCDate() + (Number(weekNum) - 1) * 7);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(targetMonday);
    dt.setUTCDate(targetMonday.getUTCDate() + i);
    days.push(dt);
  }
  return days;
}

function todayDateStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function nowFormatted() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function compressImageFile(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "pdf" || file.type === "application/pdf") {
    return {
      file,
      originalSize: file.size,
      compressedSize: file.size,
      previewUrl: null,
      isPdf: true,
    };
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1400;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve({
                file,
                originalSize: file.size,
                compressedSize: file.size,
                previewUrl: e.target.result,
                isPdf: false,
              });
              return;
            }
            const cleanBase = file.name.replace(/\.[^/.]+$/, "");
            const compressedFile = new File([blob], `${cleanBase}.jpg`, {
              type: "image/jpeg",
            });
            resolve({
              file: compressedFile,
              originalSize: file.size,
              compressedSize: compressedFile.size,
              previewUrl: URL.createObjectURL(blob),
              isPdf: false,
            });
          },
          "image/jpeg",
          0.82
        );
      };
      img.onerror = () => {
        resolve({
          file,
          originalSize: file.size,
          compressedSize: file.size,
          previewUrl: null,
          isPdf: false,
        });
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ==========================================================================
// DIRECT SUPABASE REST & STORAGE CLIENT (FOR GITHUB PAGES & FALLBACK)
// ==========================================================================
function sbHeaders(extra = {}) {
  return {
    apikey: NG_SUPABASE_KEY,
    Authorization: `Bearer ${NG_SUPABASE_KEY}`,
    ...extra,
  };
}

async function sbGetGlobalRow() {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/semanas?numero=eq.0&select=*`,
    { headers: sbHeaders() }
  );
  if (res.ok) {
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0) return rows[0];
  }
  const initPayload = {
    numero: 0,
    presupuesto_base: 25.0,
    remanente_anterior: 60.0,
    budget_funded: false,
    presupuesto_disponible: 60.0,
    total_gastado: 0.0,
  };
  await sbUpsertWeekRow(initPayload);
  return initPayload;
}

async function sbSetGlobalBalance(newBalanceUsdt, defaultBudget = null) {
  const row = await sbGetGlobalRow();
  const bal = Number(Number(newBalanceUsdt).toFixed(2));
  const baseB =
    defaultBudget !== null
      ? Number(Number(defaultBudget).toFixed(2))
      : Number(row.presupuesto_base || 25.0);
  return await sbUpsertWeekRow({
    numero: 0,
    presupuesto_base: baseB,
    remanente_anterior: bal,
    budget_funded: false,
    presupuesto_disponible: bal,
    total_gastado: 0.0,
  });
}

async function sbAdjustGlobalBalance(deltaUsdt) {
  const row = await sbGetGlobalRow();
  const currentBal = Number(row.presupuesto_disponible ?? 60.0);
  const newBal = Number((currentBal + Number(deltaUsdt)).toFixed(2));
  await sbSetGlobalBalance(newBal);
  return newBal;
}

async function sbGetWeekRow(weekNum) {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/semanas?numero=eq.${Number(weekNum)}&select=*`,
    { headers: sbHeaders() }
  );
  if (res.ok) {
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0) return rows[0];
  }
  return null;
}

async function sbUpsertWeekRow(weekPayload) {
  const clean = {
    numero: Number(weekPayload.numero),
    presupuesto_base: Number(Number(weekPayload.presupuesto_base ?? 25.0).toFixed(2)),
    remanente_anterior: Number(Number(weekPayload.remanente_anterior ?? 0.0).toFixed(2)),
    budget_funded: Boolean(weekPayload.budget_funded),
    presupuesto_disponible: Number(Number(weekPayload.presupuesto_disponible ?? 0.0).toFixed(2)),
    total_gastado: Number(Number(weekPayload.total_gastado ?? 0.0).toFixed(2)),
  };
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/semanas?on_conflict=numero`,
    {
      method: "POST",
      headers: sbHeaders({
        "Content-Type": "application/json",
        Prefer: "return=representation,resolution=merge-duplicates",
      }),
      body: JSON.stringify(clean),
    }
  );
  if (res.ok) {
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0) return rows[0];
  }
  return clean;
}

async function sbGetExpensesForWeek(weekNum) {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/gastos?semana_numero=eq.${Number(weekNum)}&select=*&order=id.asc`,
    { headers: sbHeaders() }
  );
  if (res.ok) {
    const rows = await res.json();
    if (Array.isArray(rows)) return rows;
  }
  return [];
}

async function sbInsertExpense(weekNum, producto, precio, precioUsdt, facturaStr) {
  const payload = {
    semana_numero: Number(weekNum),
    producto,
    precio: Number(Number(precio).toFixed(2)),
    precio_usdt: Number(Number(precioUsdt).toFixed(2)),
    factura: facturaStr || null,
    fecha: todayDateStr(),
  };
  const res = await fetch(`${NG_SUPABASE_URL}/rest/v1/gastos`, {
    method: "POST",
    headers: sbHeaders({
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("No se pudo guardar el gasto en Supabase.");
  }
  const rows = await res.json();
  return rows[0];
}

async function sbUpdateExpense(expenseId, producto, precio, precioUsdt, facturaStr) {
  const payload = {
    producto,
    precio: Number(Number(precio).toFixed(2)),
    precio_usdt: Number(Number(precioUsdt).toFixed(2)),
    factura: facturaStr || null,
  };
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/gastos?id=eq.${Number(expenseId)}`,
    {
      method: "PATCH",
      headers: sbHeaders({
        "Content-Type": "application/json",
        Prefer: "return=representation",
      }),
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    throw new Error("No se pudo actualizar el gasto en Supabase.");
  }
  const rows = await res.json();
  return rows[0];
}

async function sbDeleteExpense(expenseId) {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/gastos?id=eq.${Number(expenseId)}`,
    {
      method: "DELETE",
      headers: sbHeaders(),
    }
  );
  if (!res.ok) {
    throw new Error("No se pudo eliminar el gasto en Supabase.");
  }
}

async function sbUploadReceiptFile(weekNum, fileObj) {
  const ext = (fileObj.name.split(".").pop() || "jpg").toLowerCase();
  const rName = `receipt_wk${weekNum}_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;
  const url = `${NG_SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${rName}`;
  const res = await fetch(url, {
    method: "POST",
    headers: sbHeaders({
      "Content-Type": fileObj.type || "image/jpeg",
      "x-upsert": "true",
    }),
    body: fileObj,
  });
  if (!res.ok) {
    throw new Error("Error subiendo comprobante al bucket recibos en Supabase.");
  }
  return `${NG_SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${rName}`;
}

async function sbListPending() {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/pending_purchases?select=*&order=id.asc`,
    { headers: sbHeaders() }
  );
  if (res.ok) {
    const rows = await res.json();
    if (Array.isArray(rows)) return rows;
  }
  return [];
}

async function sbInsertPending(item, priority) {
  const res = await fetch(`${NG_SUPABASE_URL}/rest/v1/pending_purchases`, {
    method: "POST",
    headers: sbHeaders({
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify({
      item,
      priority,
      notes: "",
      date_added: todayDateStr(),
    }),
  });
  if (!res.ok) throw new Error("Error guardando pendiente en Supabase.");
}

async function sbDeletePending(id) {
  await fetch(
    `${NG_SUPABASE_URL}/rest/v1/pending_purchases?id=eq.${Number(id)}`,
    {
      method: "DELETE",
      headers: sbHeaders(),
    }
  );
}

async function sbMarkPendingPurchased(id, weekNum = null, expenseId = null, ticketId = null) {
  const meta = {
    status: "purchased",
    purchased_at: todayDateStr(),
    week: weekNum ? Number(weekNum) : null,
    expense_id: expenseId ? Number(expenseId) : null,
    ticket_id: ticketId || null,
  };
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/pending_purchases?id=eq.${Number(id)}`,
    {
      method: "PATCH",
      headers: sbHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ notes: JSON.stringify(meta) }),
    }
  );
  if (!res.ok) throw new Error("Error actualizando estado de compra en Supabase.");
}

async function sbUnmarkPendingPurchased(id) {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/pending_purchases?id=eq.${Number(id)}`,
    {
      method: "PATCH",
      headers: sbHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ notes: "" }),
    }
  );
  if (!res.ok) throw new Error("Error revirtiendo estado del insumo en Supabase.");
}

async function sbListInventory() {
  try {
    const res = await fetch(
      `${NG_SUPABASE_URL}/rest/v1/inventory?select=*&order=name.asc`,
      { headers: sbHeaders() }
    );
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) return rows;
    }
  } catch (_) {}
  return [];
}

async function sbListInventoryLogs(limit = 40) {
  try {
    const res = await fetch(
      `${NG_SUPABASE_URL}/rest/v1/inventory_logs?select=*&order=created_at.desc&limit=${Number(limit)}`,
      { headers: sbHeaders() }
    );
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) return rows;
    }
  } catch (_) {}
  return [];
}

async function sbInsertInventoryLog({ item_id, item_name, action, qty, user_name, week_num }) {
  const res = await fetch(`${NG_SUPABASE_URL}/rest/v1/inventory_logs`, {
    method: "POST",
    headers: sbHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      item_id: Number(item_id),
      item_name,
      action,
      qty: Number(qty),
      user_name,
      week_num: week_num ? Number(week_num) : null,
    }),
  });
  if (!res.ok) throw new Error("Error registrando movimiento de inventario en Supabase.");
}

async function sbUpsertInventoryIn({
  name,
  qty,
  category = "General",
  unit = "unidad",
  min_stock = 2,
  user_name = "Superusuario",
  week_num = null,
}) {
  const cleanName = String(name || "").trim();
  const addQty = Math.max(1, Number(qty) || 1);
  const existing = await sbListInventory();
  const match = existing.find(
    (it) => String(it.name || "").trim().toLowerCase() === cleanName.toLowerCase()
  );

  if (match) {
    const newQty = Number(match.quantity || 0) + addQty;
    const res = await fetch(
      `${NG_SUPABASE_URL}/rest/v1/inventory?id=eq.${Number(match.id)}`,
      {
        method: "PATCH",
        headers: sbHeaders({
          "Content-Type": "application/json",
          Prefer: "return=representation",
        }),
        body: JSON.stringify({
          quantity: newQty,
          category: category || match.category || "General",
          unit: unit || match.unit || "unidad",
          min_stock: Math.max(0, Number(min_stock) || 0),
          last_purchased_at: todayDateStr(),
          last_week: week_num ? Number(week_num) : match.last_week,
        }),
      }
    );
    if (!res.ok) throw new Error("Error actualizando inventario en Supabase (¿ya ejecutaste el SQL?).");
    await sbInsertInventoryLog({
      item_id: match.id,
      item_name: match.name,
      action: "in",
      qty: addQty,
      user_name,
      week_num,
    });
    return;
  }

  const res = await fetch(`${NG_SUPABASE_URL}/rest/v1/inventory`, {
    method: "POST",
    headers: sbHeaders({
      "Content-Type": "application/json",
      Prefer: "return=representation",
    }),
    body: JSON.stringify({
      name: cleanName,
      category: category || "General",
      unit: unit || "unidad",
      quantity: addQty,
      min_stock: Math.max(0, Number(min_stock) || 0),
      last_purchased_at: todayDateStr(),
      last_week: week_num ? Number(week_num) : null,
    }),
  });
  if (!res.ok) throw new Error("Error guardando en tabla inventory (¿ya ejecutaste el SQL en Supabase?).");
  const rows = await res.json();
  const created = Array.isArray(rows) ? rows[0] : rows;
  if (created && created.id) {
    await sbInsertInventoryLog({
      item_id: created.id,
      item_name: created.name,
      action: "in",
      qty: addQty,
      user_name,
      week_num,
    });
  }
}

async function sbConsumeInventory(itemId, qty, userName, weekNum = null) {
  const takeQty = Math.max(1, Number(qty) || 1);
  const items = await sbListInventory();
  const target = items.find((it) => Number(it.id) === Number(itemId));
  if (!target) throw new Error("Producto no encontrado en el inventario.");
  const currQty = Number(target.quantity || 0);
  if (takeQty > currQty) {
    throw new Error(`Stock insuficiente (${currQty} disponible).`);
  }
  const newQty = currQty - takeQty;
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/inventory?id=eq.${Number(itemId)}`,
    {
      method: "PATCH",
      headers: sbHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ quantity: newQty }),
    }
  );
  if (!res.ok) throw new Error("Error descontando del inventario en Supabase.");
  await sbInsertInventoryLog({
    item_id: target.id,
    item_name: target.name,
    action: "out",
    qty: takeQty,
    user_name: userName,
    week_num: weekNum,
  });
}

async function sbDeleteInventory(id) {
  const res = await fetch(
    `${NG_SUPABASE_URL}/rest/v1/inventory?id=eq.${Number(id)}`,
    {
      method: "DELETE",
      headers: sbHeaders(),
    }
  );
  if (!res.ok) throw new Error("Error al eliminar producto del inventario.");
}

async function sbRevertInventoryForExpense(itemName, weekNum) {
  const cleanName = String(itemName || "").trim().toLowerCase();
  if (!cleanName) return 0;
  const logs = await sbListInventoryLogs(200);
  const matchLog = logs.find(
    (lg) =>
      lg.action === "in" &&
      Number(lg.week_num) === Number(weekNum) &&
      String(lg.item_name || "").trim().toLowerCase() === cleanName
  );
  if (!matchLog) return 0;

  const revertQty = Math.max(0, Number(matchLog.qty || 0));
  if (revertQty <= 0) return 0;

  const items = await sbListInventory();
  const invItem = items.find(
    (it) =>
      Number(it.id) === Number(matchLog.item_id) ||
      String(it.name || "").trim().toLowerCase() === cleanName
  );
  if (invItem) {
    const newQty = Math.max(0, Number(invItem.quantity || 0) - revertQty);
    await fetch(
      `${NG_SUPABASE_URL}/rest/v1/inventory?id=eq.${Number(invItem.id)}`,
      {
        method: "PATCH",
        headers: sbHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ quantity: newQty }),
      }
    );
  }

  await fetch(
    `${NG_SUPABASE_URL}/rest/v1/inventory_logs?id=eq.${Number(matchLog.id)}`,
    {
      method: "DELETE",
      headers: sbHeaders(),
    }
  );
  return revertQty;
}

function getExpenseReceiptsList(g) {
  if (!g) return [];
  if (Array.isArray(g.facturas)) return g.facturas.filter(Boolean).map(String);
  if (g.factura) {
    return String(g.factura)
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function getExpenseTicketId(g) {
  const recs = getExpenseReceiptsList(g);
  for (const url of recs) {
    const tid = getTicketIdFromUrl(url);
    if (tid) return tid;
  }
  return "";
}

function groupExpensesByTicket(gastos) {
  const list = Array.isArray(gastos) ? gastos : [];
  if (list.length === 0) return [];

  // Build union-find across expenses that share a ticket_id OR share a normalized receipt URL
  const parent = list.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const ticketFirstIdx = new Map();
  const urlFirstIdx = new Map();
  const urlExpenseCount = new Map();

  list.forEach((g, idx) => {
    const tid = getExpenseTicketId(g);
    if (tid) {
      if (ticketFirstIdx.has(tid)) union(ticketFirstIdx.get(tid), idx);
      else ticketFirstIdx.set(tid, idx);
    }

    const seenForThisExpense = new Set();
    for (const u of getExpenseReceiptsList(g)) {
      const clean = stripUrlQuery(u);
      if (!clean || seenForThisExpense.has(clean)) continue;
      seenForThisExpense.add(clean);
      urlExpenseCount.set(clean, (urlExpenseCount.get(clean) || 0) + 1);
      if (urlFirstIdx.has(clean)) union(urlFirstIdx.get(clean), idx);
      else urlFirstIdx.set(clean, idx);
    }
  });

  const buckets = new Map();
  list.forEach((g, idx) => {
    const root = find(idx);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(g);
  });

  const groups = [];
  for (const items of buckets.values()) {
    const isMulti = items.length > 1;
    const explicitTid = items.map(getExpenseTicketId).find(Boolean) || "";

    if (!isMulti) {
      const ownUrls = getExpenseReceiptsList(items[0]);
      groups.push({
        groupKey: explicitTid || `single_${items[0].id}`,
        ticketId: explicitTid,
        isMulti: false,
        items,
        sharedUrls: [],
        ownUrlsById: { [items[0].id]: ownUrls },
      });
      continue;
    }

    // Identify shared URLs (either tagged with ?ticket= OR appearing on >=2 items in the group)
    const countInGroup = new Map();
    const canonicalByClean = new Map();
    for (const it of items) {
      const seenClean = new Set();
      for (const u of getExpenseReceiptsList(it)) {
        const clean = stripUrlQuery(u);
        if (!clean) continue;
        if (!canonicalByClean.has(clean)) canonicalByClean.set(clean, u);
        if (!seenClean.has(clean)) {
          seenClean.add(clean);
          countInGroup.set(clean, (countInGroup.get(clean) || 0) + 1);
        }
      }
    }

    const sharedCleanSet = new Set();
    for (const [clean, cnt] of countInGroup.entries()) {
      const canon = canonicalByClean.get(clean);
      if (cnt >= 2 || getTicketIdFromUrl(canon)) {
        sharedCleanSet.add(clean);
      }
    }

    const sharedUrls = Array.from(sharedCleanSet).map((c) => canonicalByClean.get(c));
    const ownUrlsById = {};
    for (const it of items) {
      const seenOwn = new Set();
      const own = [];
      for (const u of getExpenseReceiptsList(it)) {
        const clean = stripUrlQuery(u);
        if (!clean || sharedCleanSet.has(clean) || seenOwn.has(clean)) continue;
        seenOwn.add(clean);
        own.push(u);
      }
      ownUrlsById[it.id] = own;
    }

    const firstSharedClean = sharedUrls.length > 0 ? stripUrlQuery(sharedUrls[0]) : "";
    groups.push({
      groupKey: explicitTid || firstSharedClean || `grp_${items[0].id}`,
      ticketId: explicitTid,
      isMulti: true,
      items,
      sharedUrls,
      ownUrlsById,
    });
  }
  return groups;
}

function getExpenseReceiptKey(g) {
  const gastos = (appState.weekData && appState.weekData.gastos) || [g];
  const groups = groupExpensesByTicket(gastos);
  const found = groups.find((grp) => grp.items.some((x) => Number(x.id) === Number(g.id)));
  if (found) return found.groupKey;
  return getExpenseReceiptsList(g).map(stripUrlQuery).join("|");
}

function getTicketGroupForExpense(expense, allGastos = null) {
  const gastos = allGastos || (appState.weekData && appState.weekData.gastos) || [];
  const groups = groupExpensesByTicket(gastos);
  const found = groups.find((grp) => grp.items.some((x) => Number(x.id) === Number(expense.id)));
  return found ? found.items : [expense];
}

async function fetchLiveRateClient() {
  try {
    const res = await fetch("https://ve.dolarapi.com/v1/dolares/paralelo");
    if (res.ok) {
      const data = await res.json();
      if (data && data.promedio > 0) {
        appState.rate = Number(Number(data.promedio).toFixed(2));
        appState.rateSource = "Binance P2P / Paralelo";
        appState.rateUpdatedAt = nowFormatted();
        return;
      }
    }
  } catch (_) {}
}

// ==========================================================================
// STATE LOADING (FASTAPI OR DIRECT SUPABASE)
// ==========================================================================
async function loadState(weekNum = null) {
  const targetWeek = weekNum || appState.selectedWeek || getISOWeekNumber();

  // 1. Try FastAPI backend if available
  if (appState.backendMode !== "supabase-direct") {
    try {
      const res = await fetch(`/api/state?week=${targetWeek}`, {
        headers: { Accept: "application/json" },
      });
      if (res.ok && (res.headers.get("content-type") || "").includes("json")) {
        const payload = await res.json();
        appState.backendMode = "fastapi";
        appState.realCurrentWeek = payload.real_current_week;
        appState.selectedWeek = payload.selected_week;
        appState.rate = payload.rate;
        appState.rateSource = payload.rate_source;
        appState.rateUpdatedAt = payload.rate_updated_at;
        appState.logoBase64 = payload.logo_base64 || appState.logoBase64;
        appState.logoPdfBase64 = payload.logo_pdf_base64 || appState.logoPdfBase64;
        appState.weekData = payload.week;
        appState.metrics = payload.metrics;
        appState.pendingPurchases = payload.pending_purchases || [];
        appState.inventoryItems = payload.inventory_items || [];
        appState.inventoryLogs = payload.inventory_logs || [];
        renderAll();
        return;
      }
    } catch (_) {
      appState.backendMode = "supabase-direct";
    }
  }

  // 2. Direct Supabase mode (GitHub Pages / Static Browser Mode)
  appState.backendMode = "supabase-direct";
  if (!appState.logoBase64) {
    try {
      const lRes = await fetch("logo.txt");
      if (lRes.ok) appState.logoBase64 = (await lRes.text()).trim();
    } catch (_) {}
  }
  if (!appState.logoPdfBase64) {
    try {
      const lpRes = await fetch("logo_pdf.txt");
      if (lpRes.ok) appState.logoPdfBase64 = (await lpRes.text()).trim();
    } catch (_) {}
  }
  if (!appState.rateUpdatedAt) {
    await fetchLiveRateClient();
  }

  appState.realCurrentWeek = getISOWeekNumber();
  appState.selectedWeek = Number(targetWeek) || appState.realCurrentWeek;
  const rate = appState.rate || 100.0;

  const globalRow = await sbGetGlobalRow();
  const globalAvailableUsdt = Number(
    Number(globalRow.presupuesto_disponible ?? 60.0).toFixed(2)
  );
  const defaultBaseBudget = Number(
    Number(globalRow.presupuesto_base ?? 25.0).toFixed(2)
  );

  let weekRow = await sbGetWeekRow(appState.selectedWeek);
  if (!weekRow) {
    weekRow = await sbUpsertWeekRow({
      numero: appState.selectedWeek,
      presupuesto_base: defaultBaseBudget,
      remanente_anterior: globalAvailableUsdt,
      budget_funded: false,
      presupuesto_disponible: globalAvailableUsdt,
      total_gastado: 0.0,
    });
  }

  const rawExpenses = await sbGetExpensesForWeek(appState.selectedWeek);
  let totalVes = 0;
  const gastos = rawExpenses.map((g) => {
    const pVes = Number(Number(g.precio || 0).toFixed(2));
    const pUsdt = Number(
      Number(g.precio_usdt || (rate > 0 ? pVes / rate : 0)).toFixed(2)
    );
    totalVes += pVes;
    const facturasList = g.factura
      ? String(g.factura)
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    return {
      id: g.id,
      semana_numero: appState.selectedWeek,
      producto: g.producto || "",
      precio: pVes,
      precio_usdt: pUsdt,
      factura: facturasList[0] || null,
      facturas: facturasList,
      fecha: g.fecha || "",
    };
  });

  totalVes = Number(totalVes.toFixed(2));
  if (Math.abs(Number(weekRow.total_gastado || 0) - totalVes) > 0.01) {
    weekRow.total_gastado = totalVes;
    weekRow.presupuesto_disponible = globalAvailableUsdt;
    await sbUpsertWeekRow(weekRow);
  }

  const weeklyBudgetUsdt = Number(
    Number(weekRow.presupuesto_base ?? defaultBaseBudget).toFixed(2)
  );
  const totalSpentUsdt =
    rate > 0 ? Number((totalVes / rate).toFixed(2)) : 0.0;
  const weeklyRemainingUsdt = Number(
    (weeklyBudgetUsdt - totalSpentUsdt).toFixed(2)
  );

  appState.weekData = {
    id: weekRow.id,
    numero: appState.selectedWeek,
    presupuesto_base: weeklyBudgetUsdt,
    remanente_anterior: globalAvailableUsdt,
    budget_funded: Boolean(weekRow.budget_funded),
    presupuesto_disponible: globalAvailableUsdt,
    total_gastado: totalVes,
    gastos,
  };

  appState.metrics = {
    weekly_budget_usdt: weeklyBudgetUsdt,
    weekly_budget_ves: Number((weeklyBudgetUsdt * rate).toFixed(2)),
    total_spent_ves: totalVes,
    total_spent_usdt: totalSpentUsdt,
    weekly_remaining_usdt: weeklyRemainingUsdt,
    weekly_remaining_ves: Number((weeklyRemainingUsdt * rate).toFixed(2)),
    global_available_usdt: globalAvailableUsdt,
    global_available_ves: Number((globalAvailableUsdt * rate).toFixed(2)),
  };

  appState.pendingPurchases = await sbListPending();
  appState.inventoryItems = await sbListInventory();
  appState.inventoryLogs = await sbListInventoryLogs(40);
  renderAll();
}

// ==========================================================================
// UI RENDERING
// ==========================================================================
function renderAll() {
  if (appState.logoBase64) {
    const isJpeg = appState.logoBase64.startsWith("/9j/");
    const mime = isJpeg ? "image/jpeg" : "image/png";
    const src = `data:${mime};base64,${appState.logoBase64}`;
    const hLogo = document.getElementById("header-logo");
    const lLogo = document.getElementById("login-logo");
    if (hLogo) {
      hLogo.src = src;
      hLogo.classList.remove("hidden");
    }
    if (lLogo) {
      lLogo.src = src;
      lLogo.classList.remove("hidden");
    }
  }

  const rateValEl = document.getElementById("header-rate-value");
  if (rateValEl) rateValEl.textContent = `VES ${formatNum(appState.rate)}`;
  const rateSourceEl = document.getElementById("rate-source-label");
  if (rateSourceEl)
    rateSourceEl.textContent = `USDT (${appState.rateSource || "Binance"}):`;

  const lastUpdEl = document.getElementById("rate-last-updated");
  if (lastUpdEl) {
    lastUpdEl.textContent = appState.rateUpdatedAt
      ? `${t("rate_last_sync_prefix")} ${appState.rateUpdatedAt} (${appState.rateSource})`
      : "";
  }

  const authView = document.getElementById("auth-view");
  const appView = document.getElementById("app-view");
  const logoutBtn = document.getElementById("btn-logout");
  const mobileNav = document.getElementById("mobile-bottom-nav");
  const roleBadge = document.getElementById("user-role-badge");

  if (!appState.authenticated) {
    authView.classList.remove("hidden");
    appView.classList.add("hidden");
    logoutBtn.classList.add("hidden");
    mobileNav.classList.add("hidden");
    if (roleBadge) roleBadge.classList.add("hidden");
    renderWeekMiniCalendar("pub-week-mini-calendar", appState.realCurrentWeek || getISOWeekNumber(), true);
    renderPendingLists();
    renderPublicConsumption();
    return;
  }

  authView.classList.add("hidden");
  appView.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");
  mobileNav.classList.remove("hidden");

  applyRolePermissions();

  document.getElementById("real-week-caption").textContent =
    `${t("week_caption_prefix")} ${appState.realCurrentWeek}`;
  const weekInput = document.getElementById("input-week-num");
  if (document.activeElement !== weekInput) {
    weekInput.value = appState.selectedWeek;
  }

  const wkWord = appState.lang === "en" ? "Week" : "Semana";
  document.querySelectorAll(".week-label-inline").forEach((el) => {
    el.textContent = `${wkWord} ${appState.selectedWeek}`;
  });

  renderWeekMiniCalendar();
  renderPendingLists();
  renderPublicConsumption();
  renderInventoryTab();
  renderFundingAndMetrics();
  renderSummaryTable();
  renderEditSection();
  renderSettingsInputs();
  updateLiveConversions();
}

function applyRolePermissions() {
  const admin = isAdmin();
  const roleBadge = document.getElementById("user-role-badge");
  if (roleBadge) {
    roleBadge.classList.remove("hidden", "badge-role-admin", "badge-role-viewer");
    if (admin) {
      roleBadge.classList.add("badge-role-admin");
      roleBadge.textContent = t("role_badge_admin");
    } else {
      roleBadge.classList.add("badge-role-viewer");
      roleBadge.textContent = t("role_badge_viewer");
    }
  }

  const quickSyncBtn = document.getElementById("btn-quick-sync-rate");
  if (quickSyncBtn) quickSyncBtn.classList.toggle("hidden", !admin);

  const sbPendingForm = document.getElementById("sb-pending-form");
  if (sbPendingForm) sbPendingForm.classList.toggle("hidden", !admin);

  const fundBtn = document.getElementById("btn-toggle-fund");
  if (fundBtn) fundBtn.classList.toggle("hidden", !admin);

  const invAdminCard = document.getElementById("inv-admin-add-card");
  if (invAdminCard) invAdminCard.classList.toggle("hidden", !admin);

  const invActionsTh = document.getElementById("inv-actions-th");
  if (invActionsTh) invActionsTh.classList.toggle("hidden", !admin);

  const shareWaBtn = document.getElementById("btn-share-whatsapp");
  if (shareWaBtn) shareWaBtn.classList.toggle("hidden", !admin);

  const restrictedTabs = ["tab-record", "tab-edit", "tab-settings"];
  document.querySelectorAll(".tab-btn, .mobile-nav-btn").forEach((btn) => {
    if (restrictedTabs.includes(btn.dataset.tab)) {
      btn.classList.toggle("hidden", !admin);
    }
  });

  if (!admin) {
    const activePanel = document.querySelector(".tab-panel:not(.hidden)");
    if (!activePanel || restrictedTabs.includes(activePanel.id)) {
      switchTab("tab-summary");
    }
  }

  const actionsTh = document.getElementById("summary-actions-th");
  if (actionsTh) actionsTh.classList.toggle("hidden", !admin);
}

function renderWeekMiniCalendar(containerId = "week-mini-calendar", explicitWeekNum = null, showWeekTitle = false) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const weekNum = Number(explicitWeekNum || appState.selectedWeek || appState.realCurrentWeek || getISOWeekNumber());
  const days = getISOWeekDates(weekNum);
  const isEn = appState.lang === "en";

  const dayNames = isEn
    ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    : ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const monthNames = isEn
    ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    : ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const first = days[0];
  const last = days[6];
  const fDay = first.getUTCDate();
  const lDay = last.getUTCDate();
  const fMon = monthNames[first.getUTCMonth()];
  const lMon = monthNames[last.getUTCMonth()];
  const fYear = first.getUTCFullYear();
  const lYear = last.getUTCFullYear();

  let rangeText = "";
  if (fYear !== lYear) {
    rangeText = isEn
      ? `${fMon} ${fDay}, ${fYear} – ${lMon} ${lDay}, ${lYear}`
      : `${fDay} ${fMon} ${fYear} – ${lDay} ${lMon} ${lYear}`;
  } else if (fMon !== lMon) {
    rangeText = isEn
      ? `${fMon} ${fDay} – ${lMon} ${lDay}, ${lYear}`
      : `${fDay} ${fMon} – ${lDay} ${lMon} ${lYear}`;
  } else {
    rangeText = isEn
      ? `${fMon} ${fDay} – ${lDay}, ${lYear}`
      : `${fDay} – ${lDay} ${lMon} ${lYear}`;
  }

  const cellsHtml = days
    .map((dt, idx) => {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
      const d = String(dt.getUTCDate()).padStart(2, "0");
      const key = `${y}-${m}-${d}`;
      const isToday = key === todayKey;
      const isWeekend = idx >= 5;
      const cls = [
        "week-cal-day",
        isWeekend ? "is-weekend" : "",
        isToday ? "is-today" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<div class="${cls}" title="${y}-${m}-${d}">
        <span class="week-cal-day-name">${dayNames[idx]}</span>
        <span class="week-cal-day-num">${dt.getUTCDate()}</span>
      </div>`;
    })
    .join("");

  const headerText = showWeekTitle
    ? `${isEn ? "Week" : "Semana"} ${weekNum} · ${rangeText}`
    : rangeText;

  container.innerHTML = `
    <div class="week-cal-range">${headerText}</div>
    <div class="week-cal-grid">${cellsHtml}</div>
  `;
}

function renderPublicConsumption() {
  const userSel = document.getElementById("pub-consume-user");
  const itemSel = document.getElementById("pub-consume-item");
  const countBadge = document.getElementById("pub-inv-count");
  const pillsEl = document.getElementById("pub-inv-pills");
  const recentEl = document.getElementById("pub-inv-recent-logs");
  const submitBtn = document.getElementById("btn-pub-consume");

  if (userSel && userSel.options.length === 0) {
    userSel.innerHTML =
      `<option value="" disabled selected>${appState.lang === "en" ? "Select your name..." : "Selecciona tu nombre..."}</option>` +
      INVENTORY_USERS.map((u) => `<option value="${escapeAttr(u)}">${escapeHtml(u)}</option>`).join("");
  }

  const items = appState.inventoryItems || [];
  const available = items.filter((it) => Number(it.quantity || 0) > 0);

  if (countBadge) {
    const word = appState.lang === "en" ? "available" : "disponible(s)";
    countBadge.textContent = `${available.length} ${word}`;
  }

  if (itemSel) {
    const prevVal = itemSel.value;
    if (available.length === 0) {
      itemSel.innerHTML = `<option value="">${appState.lang === "en" ? "No items in stock" : "Sin productos con stock"}</option>`;
      if (submitBtn) submitBtn.disabled = true;
    } else {
      itemSel.innerHTML = available
        .map(
          (it) =>
            `<option value="${it.id}">${escapeHtml(it.name)} (${Number(it.quantity)} ${escapeHtml(it.unit || "u.")})</option>`
        )
        .join("");
      if (prevVal && available.some((it) => String(it.id) === String(prevVal))) {
        itemSel.value = prevVal;
      }
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  if (pillsEl) {
    if (items.length === 0) {
      pillsEl.innerHTML = `<span class="card-subtitle">${appState.lang === "en" ? "Inventory is empty. An admin can add stock from purchases or the Inventory tab." : "El inventario está vacío. El superusuario puede sumar stock al registrar compras o desde la pestaña Inventario."}</span>`;
    } else {
      pillsEl.innerHTML = items
        .map((it) => {
          const qty = Number(it.quantity || 0);
          const min = Number(it.min_stock ?? 2);
          const cls = qty <= 0 ? "is-out" : qty <= min ? "is-low" : "";
          return `<span class="inv-stock-pill ${cls}">${escapeHtml(it.name)}: <strong>${qty}</strong></span>`;
        })
        .join("");
    }
  }

  if (recentEl) {
    const logs = (appState.inventoryLogs || []).filter((l) => l.action === "out").slice(0, 5);
    if (logs.length === 0) {
      recentEl.innerHTML = "";
    } else {
      recentEl.innerHTML =
        `<div class="pending-section-divider">${appState.lang === "en" ? "Recent Consumption" : "Últimos consumos registrados"}</div>` +
        logs
          .map((l) => {
            const dt = l.created_at ? String(l.created_at).slice(0, 16).replace("T", " ") : "";
            return `<div class="inv-log-row">
              <span><strong>${escapeHtml(l.user_name)}</strong> ${appState.lang === "en" ? "took" : "tomó"} <strong>${Number(l.qty)}x</strong> ${escapeHtml(l.item_name)}</span>
              <span style="font-size:0.72rem; color:var(--text-secondary);">${escapeHtml(dt)}</span>
            </div>`;
          })
          .join("");
    }
  }
}

function renderInventoryTab() {
  const items = appState.inventoryItems || [];
  const logs = appState.inventoryLogs || [];
  const admin = isAdmin();

  const lowBadge = document.getElementById("inv-low-badge");
  const emptyEl = document.getElementById("inv-empty-state");
  const tableWrap = document.getElementById("inv-table-container");
  const tbody = document.getElementById("inv-tbody");
  const logsEl = document.getElementById("inv-logs-list");
  const filterWeekEl = document.getElementById("inv-logs-filter-week");

  const lowCount = items.filter((it) => Number(it.quantity || 0) <= Number(it.min_stock ?? 2)).length;
  if (lowBadge) {
    lowBadge.textContent =
      appState.lang === "en" ? `${lowCount} low stock` : `${lowCount} stock bajo`;
  }

  if (items.length === 0) {
    if (emptyEl) emptyEl.classList.remove("hidden");
    if (tableWrap) tableWrap.classList.add("hidden");
    if (tbody) tbody.innerHTML = "";
  } else {
    if (emptyEl) emptyEl.classList.add("hidden");
    if (tableWrap) tableWrap.classList.remove("hidden");
    if (tbody) {
      tbody.innerHTML = items
        .map((it) => {
          const qty = Number(it.quantity || 0);
          const min = Number(it.min_stock ?? 2);
          let statusBadge = `<span class="badge badge-stock-ok">${t("stock_ok")}</span>`;
          if (qty <= 0) statusBadge = `<span class="badge badge-stock-out">${t("stock_out")}</span>`;
          else if (qty <= min) statusBadge = `<span class="badge badge-stock-low">${t("stock_low")}</span>`;

          const lastBuy = [
            it.last_purchased_at || "",
            it.last_week ? `${appState.lang === "en" ? "Wk" : "Sem."} ${it.last_week}` : "",
          ]
            .filter(Boolean)
            .join(" · ");

          const catKeyMap = {
            Bebidas: "cat_drinks",
            Snacks: "cat_snacks",
            "Café / Cocina": "cat_coffee",
            Oficina: "cat_office",
            Limpieza: "cat_cleaning",
            Medicina: "cat_medicine",
            General: "cat_general",
          };
          const catRaw = it.category || "General";
          const catLabel = catKeyMap[catRaw] ? t(catKeyMap[catRaw]) : catRaw;

          return `
            <tr>
              <td style="font-weight:600;">${escapeHtml(it.name)}</td>
              <td>${escapeHtml(catLabel)}</td>
              <td class="mono" style="font-weight:700;">${qty} ${escapeHtml(it.unit || "u.")}</td>
              <td>${statusBadge}</td>
              <td style="font-size:0.78rem; color:var(--text-secondary);">${escapeHtml(lastBuy || "—")}</td>
              ${
                admin
                  ? `<td>
                      <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="handleInvAdjust(${it.id}, 1)" title="+1">+1</button>
                        <button type="button" class="btn btn-secondary btn-sm" onclick="handleInvAdjust(${it.id}, -1)" title="-1">-1</button>
                        <button type="button" class="btn btn-primary btn-sm" onclick="handleInvRestockToPending('${escapeAttr(it.name)}')" title="${t("btn_restock_pending")}">🛒</button>
                        <button type="button" class="btn btn-danger btn-sm" onclick="handleDeleteInventory(${it.id})" title="🗑️">🗑️</button>
                      </div>
                    </td>`
                  : ""
              }
            </tr>
          `;
        })
        .join("");
    }
  }

  if (logsEl) {
    const onlyWeek = Boolean(filterWeekEl && filterWeekEl.checked);
    const filtered = onlyWeek
      ? logs.filter((l) => Number(l.week_num) === Number(appState.selectedWeek))
      : logs;

    if (filtered.length === 0) {
      logsEl.innerHTML = `<div class="card-subtitle">${appState.lang === "en" ? "No movements recorded." : "Sin movimientos registrados."}</div>`;
    } else {
      logsEl.innerHTML = filtered
        .map((l) => {
          const isIn = l.action === "in";
          const dt = l.created_at ? String(l.created_at).slice(0, 16).replace("T", " ") : "";
          const wk = l.week_num
            ? ` · ${appState.lang === "en" ? "Wk" : "Sem."} ${l.week_num}`
            : "";
          const icon = isIn ? "📦 +" : "🥤 -";
          const verb = isIn
            ? appState.lang === "en"
              ? "restocked"
              : "agregó"
            : appState.lang === "en"
            ? "took"
            : "tomó";
          return `<div class="inv-log-row">
            <span>${icon}<strong>${Number(l.qty)}x</strong> ${escapeHtml(l.item_name)} — <strong>${escapeHtml(l.user_name)}</strong> (${verb})</span>
            <span style="font-size:0.72rem; color:var(--text-secondary);">${escapeHtml(dt + wk)}</span>
          </div>`;
        })
        .join("");
    }
  }
}

function renderPendingLists() {
  const items = appState.pendingPurchases || [];
  const activeItems = [];
  const allPurchasedItems = [];
  items.forEach((it) => {
    const meta = parsePendingMeta(it.notes);
    if (meta.purchased) {
      allPurchasedItems.push({ ...it, _meta: meta });
    } else {
      activeItems.push(it);
    }
  });

  const targetSbWeek = Number(appState.selectedWeek || appState.realCurrentWeek || 0);
  const targetPubWeek = Number(appState.realCurrentWeek || appState.selectedWeek || 0);

  const sbPurchasedItems = targetSbWeek
    ? allPurchasedItems.filter((it) => Number(it._meta.week) === targetSbWeek)
    : allPurchasedItems;

  const pubPurchasedItems = targetPubWeek
    ? allPurchasedItems.filter((it) => Number(it._meta.week) === targetPubWeek)
    : allPurchasedItems;

  const pubCount = document.getElementById("pub-pending-count");
  const sbCount = document.getElementById("sb-pending-count");
  const pWord = appState.lang === "en" ? "pending" : "pendiente(s)";
  if (pubCount) pubCount.textContent = `${activeItems.length} ${pWord}`;
  if (sbCount) sbCount.textContent = String(activeItems.length);

  const buildBadge = (prio) => {
    if (prio === "High") return `<span class="badge badge-high">${t("prio_high")}</span>`;
    if (prio === "Low") return `<span class="badge badge-low">${t("prio_low")}</span>`;
    return `<span class="badge badge-medium">${t("prio_med")}</span>`;
  };

  const formatPurchasedSub = (it) => {
    const dt = it._meta.purchased_at || "";
    const wk = it._meta.week
      ? `${appState.lang === "en" ? "Wk" : "Sem."} ${it._meta.week}`
      : "";
    return [dt, wk].filter(Boolean).join(" · ");
  };

  const purchasedDividerLabel = (weekNum, count) => {
    const wkSuffix = weekNum
      ? ` — ${appState.lang === "en" ? "Wk" : "Sem."} ${weekNum}`
      : "";
    return `${t("purchased_section_title")}${wkSuffix} (${count})`;
  };

  const pubContainer = document.getElementById("pub-pending-list");
  if (pubContainer) {
    if (activeItems.length === 0 && pubPurchasedItems.length === 0) {
      pubContainer.innerHTML = `<div class="card-subtitle" style="padding:12px 0;">${appState.lang === "en" ? "No pending items logged." : "No hay insumos pendientes registrados."}</div>`;
    } else {
      const activeHtml = activeItems
        .map(
          (it) => `
        <div class="pending-row">
          <div>
            <div class="pending-item-title" style="font-weight: 600; font-size: 0.9rem;">${escapeHtml(it.item)}</div>
            <div style="font-size: 0.74rem; color: var(--text-secondary);">${it.date_added || ""}</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            ${buildBadge(it.priority)}
            <button type="button" class="btn btn-danger btn-sm" onclick="handleDeletePending(${it.id})" title="${t("btn_delete_expense")}">🗑️</button>
          </div>
        </div>
      `
        )
        .join("");

      const purchasedHtml =
        pubPurchasedItems.length > 0
          ? `<div class="pending-section-divider">${purchasedDividerLabel(targetPubWeek, pubPurchasedItems.length)}</div>` +
            pubPurchasedItems
              .map(
                (it) => `
              <div class="pending-row is-purchased">
                <div>
                  <div class="pending-item-title" style="font-weight: 600; font-size: 0.88rem;">${escapeHtml(it.item)}</div>
                  <div style="font-size: 0.72rem; color: var(--text-secondary);">${escapeHtml(formatPurchasedSub(it))}</div>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                  <span class="badge badge-purchased">${t("badge_purchased")}</span>
                  <button type="button" class="btn btn-danger btn-sm" onclick="handleDeletePending(${it.id})" title="${t("btn_delete_expense")}">🗑️</button>
                </div>
              </div>
            `
              )
              .join("")
          : "";

      pubContainer.innerHTML =
        (activeHtml ||
          `<div class="card-subtitle" style="padding:8px 0;">${appState.lang === "en" ? "All items have been purchased." : "Todos los insumos han sido adquiridos."}</div>`) +
        purchasedHtml;
    }
  }

  const sbContainer = document.getElementById("sb-pending-list");
  if (sbContainer) {
    const admin = isAdmin();
    // Prune any selected IDs that are no longer active
    const activeIdSet = new Set(activeItems.map((it) => Number(it.id)));
    appState.selectedPendingIds = (appState.selectedPendingIds || []).filter((id) =>
      activeIdSet.has(Number(id))
    );
    updateMultiTicketBar();

    if (activeItems.length === 0 && sbPurchasedItems.length === 0) {
      sbContainer.innerHTML = `<div class="card-subtitle">${appState.lang === "en" ? "No pending items." : "Sin insumos pendientes."}</div>`;
    } else {
      const activeHtml = activeItems
        .map((it) => {
          const isChecked = (appState.selectedPendingIds || []).includes(Number(it.id));
          return `
        <div class="pending-row">
          ${
            admin
              ? `<input type="checkbox" class="pending-check" ${isChecked ? "checked" : ""} onchange="toggleSelectPending(${it.id}, this.checked)" title="${t("btn_start_ticket")}" />`
              : ""
          }
          <div style="min-width: 0; flex: 1;">
            <div class="pending-item-title" style="font-weight: 600; font-size: 0.85rem; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(it.item)}</div>
            <div style="margin-top: 2px;">${buildBadge(it.priority)}</div>
          </div>
          ${
            admin
              ? `<div style="display:flex; align-items:center; gap:5px;">
                  <button type="button" class="btn btn-secondary btn-sm" onclick="prefillExpenseFromPending(${it.id})" title="✅">✅</button>
                  <button type="button" class="btn btn-danger btn-sm" onclick="handleDeletePending(${it.id})" title="🗑️">🗑️</button>
                </div>`
              : ""
          }
        </div>
      `;
        })
        .join("");

      let purchasedHtml = "";
      if (sbPurchasedItems.length > 0) {
        const groupedPurchased = [];
        const tidMap = new Map();
        for (const it of sbPurchasedItems) {
          const tid = it._meta && it._meta.ticket_id ? String(it._meta.ticket_id) : "";
          if (tid && tidMap.has(tid)) {
            groupedPurchased[tidMap.get(tid)].items.push(it);
          } else {
            if (tid) tidMap.set(tid, groupedPurchased.length);
            groupedPurchased.push({ tid, items: [it] });
          }
        }

        const blocks = groupedPurchased
          .map((grp) => {
            if (grp.items.length > 1 && grp.tid) {
              const first = grp.items[0];
              const rowsHtml = grp.items
                .map(
                  (it) => `
                  <div class="pending-row is-purchased">
                    <div style="min-width: 0; flex: 1;">
                      <div class="pending-item-title" style="font-weight: 600; font-size: 0.82rem; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(it.item)}</div>
                    </div>
                    <span class="badge badge-purchased" style="font-size:0.66rem;">${t("badge_purchased")}</span>
                  </div>
                `
                )
                .join("");
              return `
                <div class="ticket-purchased-group">
                  <div class="ticket-purchased-header">
                    <span>🧾 ${appState.lang === "en" ? "Receipt" : "Ticket"} (${grp.items.length}) · ${escapeHtml(formatPurchasedSub(first))}</span>
                    ${
                      admin
                        ? `<button type="button" class="btn btn-danger btn-sm" onclick="handleUnmarkTicketGroup('${escapeAttr(grp.tid)}')" title="${appState.lang === "en" ? "Undo entire receipt" : "Deshacer ticket completo"}">❌</button>`
                        : ""
                    }
                  </div>
                  ${rowsHtml}
                </div>
              `;
            }

            const it = grp.items[0];
            return `
              <div class="pending-row is-purchased">
                <div style="min-width: 0; flex: 1;">
                  <div class="pending-item-title" style="font-weight: 600; font-size: 0.83rem; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(it.item)}</div>
                  <div style="margin-top: 3px; display:flex; flex-wrap:wrap; gap:5px; align-items:center;">
                    <span class="badge badge-purchased">${t("badge_purchased")}</span>
                    <span style="font-size:0.7rem; color:var(--text-secondary);">${escapeHtml(formatPurchasedSub(it))}</span>
                  </div>
                </div>
                ${
                  admin
                    ? `<div style="display:flex; align-items:center; gap:5px;">
                        <button type="button" class="btn btn-danger btn-sm" onclick="handleUnmarkPendingPurchase(${it.id})" title="${appState.lang === "en" ? "Undo purchase (delete expense, revert inventory & return to pending)" : "Deshacer compra (eliminar gasto, revertir inventario y devolver a pendientes)"}">❌</button>
                        <button type="button" class="btn btn-danger btn-sm" onclick="handleDeletePending(${it.id})" title="🗑️">🗑️</button>
                      </div>`
                    : ""
                }
              </div>
            `;
          })
          .join("");

        purchasedHtml =
          `<div class="pending-section-divider">${purchasedDividerLabel(targetSbWeek, sbPurchasedItems.length)}</div>` +
          blocks;
      }

      sbContainer.innerHTML =
        (activeHtml ||
          `<div class="card-subtitle">${appState.lang === "en" ? "No pending items." : "Sin insumos pendientes."}</div>`) +
        purchasedHtml;
    }
  }
}

function renderFundingAndMetrics() {
  if (!appState.weekData || !appState.metrics) return;
  const w = appState.weekData;
  const m = appState.metrics;

  const banner = document.getElementById("funding-banner");
  const icon = document.getElementById("funding-icon");
  const title = document.getElementById("funding-title");
  const subtitle = document.getElementById("funding-subtitle");
  const btn = document.getElementById("btn-toggle-fund");

  if (w.budget_funded) {
    banner.className = "funding-banner is-funded";
    icon.textContent = "✅";
    title.textContent = t("funding_title_funded", w.numero, w.presupuesto_base);
    subtitle.textContent = t("funding_sub_funded");
    btn.className = "btn btn-secondary";
    btn.textContent = t("btn_unfund", w.presupuesto_base);
  } else {
    banner.className = "funding-banner is-unfunded";
    icon.textContent = "ℹ️";
    title.textContent = t("funding_title_unfunded", w.numero);
    subtitle.textContent = t("funding_sub_unfunded");
    btn.className = "btn btn-primary";
    btn.textContent = t("btn_fund_week_amt", w.presupuesto_base);
  }
  btn.classList.toggle("hidden", !isAdmin());

  // Recuadro 1: Presupuesto Semanal + Saldo Disponible Global (dentro del mismo recuadro)
  document.getElementById("kpi-budget-usdt").textContent = `$${formatNum(m.weekly_budget_usdt)} USDT`;
  document.getElementById("kpi-budget-ves").textContent = `VES ${formatNum(m.weekly_budget_ves)}`;

  const availEl = document.getElementById("kpi-avail-usdt");
  availEl.textContent = `$${formatNum(m.global_available_usdt)} USDT`;
  availEl.classList.toggle("negative", m.global_available_usdt < 0);
  document.getElementById("kpi-avail-ves").textContent = `VES ${formatNum(m.global_available_ves)}`;

  // Recuadro 2: Total Gastado + abajo/pequeño el Total Disponible DE LA SEMANA
  document.getElementById("kpi-spent-usdt").textContent = `$${formatNum(m.total_spent_usdt)} USDT`;
  document.getElementById("kpi-spent-ves").textContent = `VES ${formatNum(m.total_spent_ves)}`;

  const remLabel = document.getElementById("kpi-weekly-rem-label");
  const remVal = document.getElementById("kpi-weekly-rem-val");
  const remNote = document.getElementById("kpi-weekly-rem-note");
  const isFunded = Boolean(w.budget_funded);
  remLabel.textContent = t("kpi_rem_label", m.weekly_budget_usdt);
  remVal.textContent = `$${formatNum(m.weekly_remaining_usdt)} USDT (VES ${formatNum(m.weekly_remaining_ves)})`;
  remVal.classList.toggle("unfunded", !isFunded);
  remVal.classList.toggle("negative", isFunded && m.weekly_remaining_usdt < 0);
  if (remNote) {
    if (!isFunded) {
      remNote.textContent = t("kpi_rem_unfunded");
      remNote.classList.remove("funded");
    } else {
      remNote.textContent = t("kpi_rem_funded");
      remNote.classList.add("funded");
    }
  }
}

function getReceiptUrl(fileRef) {
  if (!fileRef) return "";
  if (fileRef.startsWith("http")) return fileRef;
  const safeName = fileRef.split("/").pop();
  return `${NG_SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${encodeURIComponent(safeName)}`;
}

function renderSummaryTable() {
  const gastos = (appState.weekData && appState.weekData.gastos) || [];
  document.getElementById("tab-count-badge").textContent = String(gastos.length);

  const emptyEl = document.getElementById("summary-empty-state");
  const tableWrap = document.getElementById("summary-table-container");
  const tbody = document.getElementById("summary-tbody");

  if (gastos.length === 0) {
    emptyEl.classList.remove("hidden");
    tableWrap.classList.add("hidden");
    tbody.innerHTML = "";
    return;
  }

  emptyEl.classList.add("hidden");
  tableWrap.classList.remove("hidden");

  tbody.innerHTML = gastos
    .map((g, idx) => {
      const pVes = Number(g.precio) || 0;
      const pUsdt =
        Number(g.precio_usdt) ||
        (appState.rate > 0 ? pVes / appState.rate : 0);
      const receipts = Array.isArray(g.facturas)
        ? g.facturas.filter(Boolean)
        : g.factura
        ? [g.factura]
        : [];

      const receiptsHtml =
        receipts.length === 0
          ? `<span style="color:var(--text-muted); font-size:0.78rem;">${t("no_receipt")}</span>`
          : receipts
              .map((rFile, rIdx) => {
                const ext = getFileExt(rFile);
                const icon = ext === "pdf" ? "📄" : "🖼️";
                return `<button type="button" class="receipt-chip" onclick="openReceiptModal('${escapeAttr(rFile)}', '${escapeAttr(g.producto)}')">${icon} ${t("view_receipt_chip", rIdx + 1)}</button>`;
              })
              .join("");

      const group = getTicketGroupForExpense(g, gastos);
      const groupBadge =
        group.length > 1
          ? `<span class="badge badge-ticket" title="${escapeAttr(group.map((x) => x.producto).join(", "))}">${t("ticket_badge")} (${group.length})</span>`
          : "";

      return `
      <tr>
        <td class="mono">${idx + 1}</td>
        <td style="font-weight: 600;">${escapeHtml(g.producto)}${groupBadge}</td>
        <td class="mono">VES ${formatNum(pVes)}</td>
        <td class="mono" style="color: var(--accent-primary); font-weight: 600;">$${formatNum(pUsdt)} USDT</td>
        <td>${receiptsHtml}</td>
        <td style="font-size: 0.78rem; color: var(--text-secondary);">${escapeHtml(g.fecha || "")}</td>
        ${
          isAdmin()
            ? `<td>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-secondary btn-sm" onclick="jumpToEditExpense(${g.id})" title="${t("tab_edit")}">✏️</button>
                  <button type="button" class="btn btn-danger btn-sm" onclick="handleDeleteExpense(${g.id})" title="${t("btn_delete_expense")}">🗑️</button>
                </div>
              </td>`
            : ""
        }
      </tr>
    `;
    })
    .join("");
}

function renderEditSection() {
  const gastos = (appState.weekData && appState.weekData.gastos) || [];
  const emptyEl = document.getElementById("edit-empty-state");
  const wrapper = document.getElementById("edit-form-wrapper");
  const selectEl = document.getElementById("edit-select-expense");

  if (gastos.length === 0) {
    emptyEl.classList.remove("hidden");
    wrapper.classList.add("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  wrapper.classList.remove("hidden");

  const groups = groupExpensesByTicket(gastos);
  const prevId = Number(selectEl.value);

  selectEl.innerHTML = groups
    .map((grp, idx) => {
      const lead = grp.items[0];
      if (grp.isMulti) {
        const names = grp.items.map((x) => x.producto).join(", ");
        const totalVes = grp.items.reduce((acc, x) => acc + (Number(x.precio) || 0), 0);
        return `<option value="${lead.id}">${idx + 1}. 🧾 ${escapeHtml(names)} (${grp.items.length}) — VES ${formatNum(totalVes)}</option>`;
      }
      return `<option value="${lead.id}">${idx + 1}. ${escapeHtml(lead.producto)} — VES ${formatNum(lead.precio)}</option>`;
    })
    .join("");

  // Map previous selected expense ID to its group lead ID so switching stays inside the same group
  const matchedGroup = groups.find((grp) =>
    grp.items.some((x) => Number(x.id) === prevId)
  );
  const activeId = matchedGroup ? matchedGroup.items[0].id : groups[0].items[0].id;
  selectEl.value = String(activeId);
  populateEditFormForId(activeId);
}

function updateEditGroupTotals() {
  let totalVes = 0;
  (appState.editingGroupItems || []).forEach((row) => {
    totalVes += Number(row.precio) || 0;
  });
  const totalUsdt = appState.rate > 0 ? totalVes / appState.rate : 0;
  const vesEl = document.getElementById("edit-group-total-ves");
  const usdtEl = document.getElementById("edit-group-total-usdt");
  if (vesEl) vesEl.textContent = `VES ${formatNum(totalVes)}`;
  if (usdtEl) usdtEl.textContent = `$${formatNum(totalUsdt)} USDT`;
}

window.updateEditGroupField = function (idx, field, value) {
  const row = (appState.editingGroupItems || [])[idx];
  if (!row) return;
  if (field === "precio") {
    row.precio = Number(value) || 0;
    updateEditGroupTotals();
  } else {
    row[field] = value;
  }
};

function populateEditFormForId(expenseId) {
  const gastos = (appState.weekData && appState.weekData.gastos) || [];
  const target = gastos.find((g) => Number(g.id) === Number(expenseId));
  if (!target) return;

  const groups = groupExpensesByTicket(gastos);
  const grp = groups.find((x) => x.items.some((it) => Number(it.id) === Number(expenseId)));
  const isMulti = Boolean(grp && grp.isMulti);

  const singleForm = document.getElementById("form-edit-expense");
  const groupForm = document.getElementById("form-edit-group");
  const groupBanner = document.getElementById("edit-ticket-group-banner");
  const groupText = document.getElementById("edit-ticket-group-text");
  const groupDelBtn = document.getElementById("btn-delete-ticket-group");

  if (isMulti) {
    singleForm?.classList.add("hidden");
    groupForm?.classList.remove("hidden");

    const names = grp.items.map((x) => x.producto).join(", ");
    if (groupBanner && groupText && groupDelBtn) {
      groupText.textContent = t("ticket_group_banner", grp.items.length, names);
      groupDelBtn.onclick = () => window.handleDeleteTicketGroup(grp.groupKey);
      groupBanner.classList.remove("hidden");
    }

    appState.editingGroupItems = grp.items.map((it) => ({
      id: it.id,
      producto: it.producto || "",
      precio: Number(it.precio) || 0,
      old_usdt: Number(it.precio_usdt) || 0,
      factura: getExpenseReceiptsList(it).join("|") || null,
    }));

    const rowsEl = document.getElementById("edit-group-rows");
    if (rowsEl) {
      rowsEl.innerHTML = appState.editingGroupItems
        .map(
          (row, idx) => `
          <div class="multi-ticket-row" style="grid-template-columns: 1.5fr 140px;">
            <div>
              <label class="form-label">${idx + 1}. ${escapeHtml(t("lbl_product_name"))}</label>
              <input type="text" class="form-input" value="${escapeAttr(row.producto)}" oninput="updateEditGroupField(${idx}, 'producto', this.value)" required />
            </div>
            <div>
              <label class="form-label">${escapeHtml(t("ticket_price_lbl"))}</label>
              <input type="number" class="form-input mono" min="0.01" step="0.01" value="${row.precio}" oninput="updateEditGroupField(${idx}, 'precio', this.value)" required />
            </div>
          </div>
        `
        )
        .join("");
    }
    updateEditGroupTotals();

    const grpRecEl = document.getElementById("edit-group-receipts");
    if (grpRecEl) {
      const shared = grp.sharedUrls || [];
      if (shared.length === 0) {
        grpRecEl.innerHTML = `<span class="card-subtitle">${t("no_curr_receipts")}</span>`;
      } else {
        grpRecEl.innerHTML = shared
          .map((rFile, i) => {
            const shortName = stripUrlQuery(rFile).split("/").pop();
            return `<button type="button" class="receipt-chip" onclick="openReceiptModal('${escapeAttr(rFile)}', '${escapeAttr(names)}')">${t("view_curr_chip", i + 1, escapeHtml(shortName))}</button>`;
          })
          .join("");
      }
    }
    return;
  }

  // Single expense mode
  appState.editingGroupItems = [];
  groupForm?.classList.add("hidden");
  groupBanner?.classList.add("hidden");
  singleForm?.classList.remove("hidden");
  if (groupDelBtn) groupDelBtn.onclick = null;

  document.getElementById("edit-expense-name").value = target.producto || "";
  document.getElementById("edit-expense-price").value = target.precio || 0;
  appState.editCompressedFiles = [];
  document.getElementById("edit-file-previews").innerHTML = "";
  document.getElementById("edit-expense-files").value = "";

  const receipts = getExpenseReceiptsList(target);
  const currContainer = document.getElementById("edit-current-receipts");
  if (receipts.length === 0) {
    currContainer.innerHTML = `<span class="card-subtitle">${t("no_curr_receipts")}</span>`;
  } else {
    currContainer.innerHTML = receipts
      .map((rFile, i) => {
        const shortName = stripUrlQuery(rFile).split("/").pop();
        return `<button type="button" class="receipt-chip" onclick="openReceiptModal('${escapeAttr(rFile)}', '${escapeAttr(target.producto)}')">${t("view_curr_chip", i + 1, escapeHtml(shortName))}</button>`;
      })
      .join("");
  }
  updateLiveConversions();
}

function renderSettingsInputs() {
  if (!appState.weekData || !appState.metrics) return;
  const bInput = document.getElementById("setting-base-budget");
  const gInput = document.getElementById("setting-global-balance");
  const mInput = document.getElementById("setting-manual-rate");

  if (bInput && document.activeElement !== bInput) {
    bInput.value = Number(appState.metrics.weekly_budget_usdt).toFixed(2);
  }
  if (gInput && document.activeElement !== gInput) {
    gInput.value = Number(appState.metrics.global_available_usdt).toFixed(2);
  }
  if (mInput && document.activeElement !== mInput) {
    mInput.value = Number(appState.rate).toFixed(2);
  }
}

function updateLiveConversions() {
  const rate = appState.rate || 100;
  const recVes = Number(document.getElementById("expense-price-ves").value) || 0;
  const recUsdt = rate > 0 ? recVes / rate : 0;
  document.getElementById("expense-live-usdt").textContent = `$${formatNum(recUsdt)} USDT`;

  const editVesEl = document.getElementById("edit-expense-price");
  if (editVesEl) {
    const editVes = Number(editVesEl.value) || 0;
    const editUsdt = rate > 0 ? editVes / rate : 0;
    document.getElementById("edit-live-usdt").textContent = `$${formatNum(editUsdt)} USDT`;
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return String(str || "").replace(/'/g, "\\'").replace(/"/g, "&quot;");
}

// ==========================================================================
// INTERACTIVE ACTIONS & CRUD HANDLERS
// ==========================================================================
window.openReceiptModal = function (fileRef, itemTitle) {
  const modal = document.getElementById("receipt-modal");
  const title = document.getElementById("modal-title");
  const subtitle = document.getElementById("modal-subtitle");
  const body = document.getElementById("modal-body");

  const shortName = fileRef.split("/").pop();
  title.textContent = `📎 ${itemTitle || "Comprobante"}`;
  subtitle.textContent = shortName;

  const url = getReceiptUrl(fileRef);
  const ext = getFileExt(shortName);

  if (ext === "pdf") {
    body.innerHTML = `
      <div style="padding: 24px;">
        <p style="margin-bottom: 14px;">Este comprobante es un documento PDF.</p>
        <a href="${url}" target="_blank" download="${escapeAttr(shortName)}" class="btn btn-primary">
          📄 Abrir / Descargar Comprobante PDF
        </a>
      </div>
    `;
  } else {
    body.innerHTML = `
      <img src="${url}" alt="Comprobante" class="modal-receipt-img" />
      <div style="margin-top: 14px;">
        <a href="${url}" target="_blank" download="${escapeAttr(shortName)}" class="btn btn-secondary btn-sm">
          ⬇️ Abrir / Descargar Imagen Original
        </a>
      </div>
    `;
  }
  modal.classList.remove("hidden");
};

function updateMultiTicketBar() {
  const bar = document.getElementById("sb-multi-ticket-bar");
  const countEl = document.getElementById("sb-multi-count");
  if (!bar) return;
  const count = (appState.selectedPendingIds || []).length;
  const show = isAdmin() && count > 0;
  bar.classList.toggle("hidden", !show);
  if (countEl) {
    countEl.textContent = t("ticket_selected_count", count);
  }
}

window.toggleSelectPending = function (pendingId, checked) {
  if (!isAdmin()) return;
  const idNum = Number(pendingId);
  const current = new Set((appState.selectedPendingIds || []).map(Number));
  if (checked) {
    current.add(idNum);
  } else {
    current.delete(idNum);
  }
  appState.selectedPendingIds = Array.from(current);
  updateMultiTicketBar();
};

function setSingleExpenseRequired(isRequired) {
  const nameEl = document.getElementById("expense-name");
  const priceEl = document.getElementById("expense-price-ves");
  if (nameEl) nameEl.required = isRequired;
  if (priceEl) priceEl.required = isRequired;
}

function updateMultiTicketTotals() {
  let totalVes = 0;
  (appState.multiTicketItems || []).forEach((row) => {
    totalVes += Number(row.precio) || 0;
  });
  const totalUsdt = appState.rate > 0 ? totalVes / appState.rate : 0;
  const vesEl = document.getElementById("multi-ticket-total-ves");
  const usdtEl = document.getElementById("multi-ticket-total-usdt");
  if (vesEl) vesEl.textContent = `VES ${formatNum(totalVes)}`;
  if (usdtEl) usdtEl.textContent = `$${formatNum(totalUsdt)} USDT`;
}

function buildCategoryOptionsHtml(selectedVal) {
  const cats = [
    ["Bebidas", "cat_drinks"],
    ["Snacks", "cat_snacks"],
    ["Café / Cocina", "cat_coffee"],
    ["Oficina", "cat_office"],
    ["Limpieza", "cat_cleaning"],
    ["Medicina", "cat_medicine"],
    ["General", "cat_general"],
  ];
  return cats
    .map(
      ([val, key]) =>
        `<option value="${escapeAttr(val)}" ${selectedVal === val ? "selected" : ""}>${escapeHtml(t(key))}</option>`
    )
    .join("");
}

function renderMultiTicketRows() {
  const container = document.getElementById("multi-ticket-rows");
  if (!container) return;
  const rows = appState.multiTicketItems || [];
  container.innerHTML = rows
    .map(
      (row, idx) => `
      <div class="multi-ticket-row" data-ticket-idx="${idx}">
        <div>
          <label class="form-label">${escapeHtml(t("lbl_product_name"))}</label>
          <input type="text" class="form-input" value="${escapeAttr(row.producto)}" oninput="updateMultiTicketField(${idx}, 'producto', this.value)" required />
        </div>
        <div>
          <label class="form-label">${escapeHtml(t("ticket_price_lbl"))}</label>
          <input type="number" class="form-input mono" min="0.01" step="0.01" placeholder="0.00" value="${row.precio > 0 ? row.precio : ""}" oninput="updateMultiTicketField(${idx}, 'precio', this.value)" required />
        </div>
        <div>
          <label class="form-label">${escapeHtml(t("ticket_inv_qty_lbl"))}</label>
          <input type="number" class="form-input mono" min="0" step="1" value="${Number(row.inv_qty) || 0}" oninput="updateMultiTicketField(${idx}, 'inv_qty', this.value)" title="0 = no sumar al inventario" />
        </div>
        <div>
          <label class="form-label">${escapeHtml(t("lbl_inv_category"))}</label>
          <select class="form-select" onchange="updateMultiTicketField(${idx}, 'inv_category', this.value)">
            ${buildCategoryOptionsHtml(row.inv_category || "General")}
          </select>
        </div>
        <label class="btn btn-secondary btn-sm ticket-photo-btn ${row.itemFile ? "has-file" : ""}" title="${appState.lang === "en" ? "Optional individual photo for this item" : "Foto individual opcional para este producto"}">
          ${row.itemFile ? "📷✓" : "📷"}
          <input type="file" accept=".png,.jpg,.jpeg,.webp,image/*" class="hidden" onchange="handleMultiTicketItemFile(${idx}, this)" />
        </label>
        <button type="button" class="btn btn-danger btn-sm" onclick="removeMultiTicketRow(${idx})" title="✕">✕</button>
      </div>
    `
    )
    .join("");
  updateMultiTicketTotals();
}

window.handleMultiTicketItemFile = async function (idx, inputEl) {
  const row = (appState.multiTicketItems || [])[idx];
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!row || !file) return;
  try {
    const compressed = await compressImageFile(file);
    row.itemFile = compressed;
    renderMultiTicketRows();
    showToast(`📷 Foto adjuntada a "${row.producto}".`);
  } catch (_) {
    showToast("No se pudo procesar la imagen.", "error");
  }
};

window.updateMultiTicketField = function (idx, field, value) {
  const row = (appState.multiTicketItems || [])[idx];
  if (!row) return;
  if (field === "precio") {
    row.precio = Number(value) || 0;
    updateMultiTicketTotals();
  } else if (field === "inv_qty") {
    row.inv_qty = Math.max(0, Math.floor(Number(value) || 0));
  } else {
    row[field] = value;
  }
};

window.removeMultiTicketRow = function (idx) {
  appState.multiTicketItems = (appState.multiTicketItems || []).filter((_, i) => i !== idx);
  if (appState.multiTicketItems.length === 0) {
    cancelMultiTicketMode();
    return;
  }
  renderMultiTicketRows();
};

function cancelMultiTicketMode() {
  appState.multiTicketItems = [];
  document.getElementById("multi-ticket-section")?.classList.add("hidden");
  document.getElementById("single-expense-fields")?.classList.remove("hidden");
  document.getElementById("single-inv-expense-box")?.classList.remove("hidden");
  setSingleExpenseRequired(true);
}

function openMultiTicketMode() {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const ids = appState.selectedPendingIds || [];
  if (ids.length === 0) return;

  const rows = [];
  ids.forEach((id) => {
    const p = (appState.pendingPurchases || []).find((x) => Number(x.id) === Number(id));
    if (!p) return;
    const existingInv = (appState.inventoryItems || []).find(
      (it) => String(it.name || "").trim().toLowerCase() === String(p.item || "").trim().toLowerCase()
    );
    rows.push({
      resolve_pending_id: Number(p.id),
      producto: p.item,
      precio: 0,
      inv_qty: 1,
      inv_min: existingInv ? Number(existingInv.min_stock ?? 2) : 2,
      inv_category: existingInv ? existingInv.category || "General" : "General",
    });
  });

  if (rows.length === 0) return;
  appState.multiTicketItems = rows;

  // Clear single pending banner
  document.getElementById("record-resolve-pending-idx").value = "";
  document.getElementById("resolving-pending-banner")?.classList.add("hidden");

  document.getElementById("single-expense-fields")?.classList.add("hidden");
  document.getElementById("single-inv-expense-box")?.classList.add("hidden");
  document.getElementById("multi-ticket-section")?.classList.remove("hidden");
  setSingleExpenseRequired(false);

  renderMultiTicketRows();
  switchTab("tab-record");
  showToast(`🧾 Ticket listo con ${rows.length} producto(s). Sube la factura una sola vez.`);
}

window.prefillExpenseFromPending = function (pendingId) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  cancelMultiTicketMode();
  const item = appState.pendingPurchases.find((p) => Number(p.id) === Number(pendingId));
  if (!item) return;

  const meta = parsePendingMeta(item.notes);
  if (meta.purchased) {
    showToast(t("already_purchased_toast", item.item, meta.purchased_at, meta.week));
    return;
  }

  document.getElementById("record-resolve-pending-idx").value = String(item.id);
  document.getElementById("resolving-pending-label").textContent = item.item;
  document.getElementById("resolving-pending-banner").classList.remove("hidden");
  document.getElementById("expense-name").value = item.item;

  const addToInvChk = document.getElementById("expense-add-to-inventory");
  const invFieldsBox = document.getElementById("expense-inv-fields");
  const invQtyEl = document.getElementById("expense-inv-qty");
  const invMinEl = document.getElementById("expense-inv-min");
  const invCatEl = document.getElementById("expense-inv-category");
  if (addToInvChk && invFieldsBox) {
    addToInvChk.checked = true;
    invFieldsBox.classList.remove("hidden");
    const existingInv = (appState.inventoryItems || []).find(
      (it) => String(it.name || "").trim().toLowerCase() === String(item.item || "").trim().toLowerCase()
    );
    if (invQtyEl) invQtyEl.value = "1";
    if (existingInv) {
      if (invMinEl && existingInv.min_stock !== undefined) invMinEl.value = String(existingInv.min_stock);
      if (invCatEl && existingInv.category) invCatEl.value = existingInv.category;
    }
  }

  switchTab("tab-record");
  document.getElementById("expense-price-ves").focus();
  showToast(`Cargado "${item.item}" — indica el monto y la cantidad adquirida para el inventario.`);
};

window.jumpToEditExpense = function (expenseId) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const selectEl = document.getElementById("edit-select-expense");
  if (selectEl) {
    selectEl.value = String(expenseId);
    populateEditFormForId(expenseId);
  }
  switchTab("tab-edit");
};

window.handleInvAdjust = async function (itemId, delta) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const target = (appState.inventoryItems || []).find((it) => Number(it.id) === Number(itemId));
  if (!target) return;
  try {
    if (delta > 0) {
      if (appState.backendMode === "fastapi") {
        const res = await fetch("/api/inventory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: target.name,
            category: target.category || "General",
            unit: target.unit || "unidad",
            quantity: delta,
            min_stock: Number(target.min_stock ?? 2),
            week: appState.selectedWeek,
          }),
        });
        if (!res.ok) throw new Error("Error ajustando stock.");
      } else {
        await sbUpsertInventoryIn({
          name: target.name,
          qty: delta,
          category: target.category || "General",
          unit: target.unit || "unidad",
          min_stock: Number(target.min_stock ?? 2),
          user_name: "Superusuario",
          week_num: appState.selectedWeek,
        });
      }
      showToast(`✅ +${delta} en "${target.name}".`);
    } else {
      const take = Math.abs(delta);
      if (appState.backendMode === "fastapi") {
        const res = await fetch("/api/inventory/consume", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            item_id: Number(itemId),
            qty: take,
            user_name: "Superusuario",
            week: appState.selectedWeek,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || "No se pudo descontar stock.");
        }
      } else {
        await sbConsumeInventory(Number(itemId), take, "Superusuario", appState.selectedWeek);
      }
      showToast(`➖ -${take} en "${target.name}".`);
    }
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error ajustando inventario.", "error");
  }
};

window.handleInvRestockToPending = async function (itemName) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const cleanName = String(itemName || "").trim();
  if (!cleanName) return;
  try {
    if (appState.backendMode === "fastapi") {
      const res = await fetch("/api/pending", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: cleanName, priority: "High", notes: "" }),
      });
      if (!res.ok) throw new Error("Error añadiendo a pendientes.");
    } else {
      await sbInsertPending(cleanName, "High");
    }
    showToast(`🛒 "${cleanName}" añadido a Compras Pendientes (Alta).`);
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error añadiendo a pendientes.", "error");
  }
};

window.handleDeleteInventory = async function (itemId) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  try {
    if (appState.backendMode === "fastapi") {
      const res = await fetch(`/api/inventory/${itemId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Error al eliminar del inventario.");
    } else {
      await sbDeleteInventory(itemId);
    }
    showToast("Producto eliminado del inventario.");
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error al eliminar producto.", "error");
  }
};

window.handleUnmarkPendingPurchase = async function (pendingId) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const item = (appState.pendingPurchases || []).find(
    (p) => Number(p.id) === Number(pendingId)
  );
  if (!item) return;

  const confirmMsg =
    appState.lang === "en"
      ? `Undo purchase "${item.item}"? This will delete its expense record, refund the weekly balance, revert its inventory entry, and move it back to Pending.`
      : `¿Deshacer la compra "${item.item}"? Se eliminará el gasto registrado, se reintegrará el saldo de la semana, se revertirá el inventario y volverá a Compras Pendientes.`;
  if (!confirm(confirmMsg)) return;

  try {
    let revertedQty = 0;
    let deletedExpense = false;

    if (appState.backendMode === "fastapi") {
      const res = await fetch(
        `/api/pending/${pendingId}/revert?week=${appState.selectedWeek}`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error("Error al deshacer la compra.");
      const data = await res.json().catch(() => ({}));
      revertedQty = Number(data.reverted_inventory_qty || 0);
      deletedExpense = Boolean(data.deleted_expense);
    } else {
      const meta = parsePendingMeta(item.notes);
      const targetWeek = Number(meta.week || appState.selectedWeek || appState.realCurrentWeek);
      const gastos =
        Number(targetWeek) === Number(appState.selectedWeek) && appState.weekData
          ? appState.weekData.gastos || []
          : await sbGetExpensesForWeek(targetWeek);

      let targetExpense = null;
      if (meta.expense_id) {
        targetExpense = gastos.find((g) => Number(g.id) === Number(meta.expense_id)) || null;
      }
      if (!targetExpense) {
        const cleanName = String(item.item || "").trim().toLowerCase();
        const matches = gastos.filter(
          (g) => String(g.producto || "").trim().toLowerCase() === cleanName
        );
        if (matches.length > 0) targetExpense = matches[matches.length - 1];
      }

      if (targetExpense) {
        await sbDeleteExpense(targetExpense.id);
        await sbAdjustGlobalBalance(Number(targetExpense.precio_usdt || 0));
        deletedExpense = true;
        try {
          revertedQty = await sbRevertInventoryForExpense(
            targetExpense.producto,
            targetWeek
          );
        } catch (_) {}
      }

      await sbUnmarkPendingPurchased(pendingId);
    }

    const details = [];
    if (deletedExpense) {
      details.push(appState.lang === "en" ? "expense deleted & balance refunded" : "gasto eliminado y saldo reintegrado");
    }
    if (revertedQty > 0) {
      details.push(appState.lang === "en" ? `-${revertedQty} inventory` : `-${revertedQty} inventario`);
    }
    const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
    showToast(
      appState.lang === "en"
        ? `↩️ "${item.item}" moved back to Pending${suffix}.`
        : `↩️ "${item.item}" volvió a Compras Pendientes${suffix}.`
    );
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error al deshacer la compra.", "error");
  }
};

window.handleUnmarkTicketGroup = async function (ticketId) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const items = (appState.pendingPurchases || []).filter((p) => {
    const meta = parsePendingMeta(p.notes);
    return meta.purchased && meta.ticket_id === ticketId;
  });
  if (items.length === 0) return;

  const names = items.map((p) => p.item).join(", ");
  const confirmMsg =
    appState.lang === "en"
      ? `Undo entire receipt (${items.length} items: ${names})? All linked expenses will be deleted, balance refunded, inventory reverted, and items returned to Pending.`
      : `¿Deshacer el ticket completo (${items.length} productos: ${names})? Se eliminarán los gastos vinculados, se reintegrará el saldo, se revertirá el inventario y volverán a Compras Pendientes.`;
  if (!confirm(confirmMsg)) return;

  try {
    let totalReverted = 0;
    let deletedCount = 0;
    for (const item of items) {
      if (appState.backendMode === "fastapi") {
        const res = await fetch(
          `/api/pending/${item.id}/revert?week=${appState.selectedWeek}`,
          { method: "POST" }
        );
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          totalReverted += Number(data.reverted_inventory_qty || 0);
          if (data.deleted_expense) deletedCount += 1;
        }
      } else {
        const meta = parsePendingMeta(item.notes);
        const targetWeek = Number(meta.week || appState.selectedWeek || appState.realCurrentWeek);
        const gastos =
          Number(targetWeek) === Number(appState.selectedWeek) && appState.weekData
            ? appState.weekData.gastos || []
            : await sbGetExpensesForWeek(targetWeek);

        let targetExpense = null;
        if (meta.expense_id) {
          targetExpense = gastos.find((g) => Number(g.id) === Number(meta.expense_id)) || null;
        }
        if (!targetExpense) {
          const cleanName = String(item.item || "").trim().toLowerCase();
          const matches = gastos.filter(
            (g) => String(g.producto || "").trim().toLowerCase() === cleanName
          );
          if (matches.length > 0) targetExpense = matches[matches.length - 1];
        }

        if (targetExpense) {
          await sbDeleteExpense(targetExpense.id);
          await sbAdjustGlobalBalance(Number(targetExpense.precio_usdt || 0));
          deletedCount += 1;
          try {
            totalReverted += await sbRevertInventoryForExpense(
              targetExpense.producto,
              targetWeek
            );
          } catch (_) {}
        }
        await sbUnmarkPendingPurchased(item.id);
      }
    }

    const invNote =
      totalReverted > 0
        ? appState.lang === "en"
          ? `, -${totalReverted} inventory`
          : `, -${totalReverted} inventario`
        : "";
    showToast(
      appState.lang === "en"
        ? `↩️ Receipt reverted (${items.length} items back to Pending${invNote}).`
        : `↩️ Ticket revertido (${items.length} productos devueltos a Pendientes${invNote}).`
    );
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error al deshacer el ticket completo.", "error");
  }
};

window.handleDeletePending = async function (pendingId) {
  if (appState.authenticated && !isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  try {
    if (appState.backendMode === "fastapi") {
      const res = await fetch(`/api/pending/${pendingId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Error al eliminar pendiente.");
    } else {
      await sbDeletePending(pendingId);
    }
    showToast("Insumo pendiente eliminado.");
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error al eliminar pendiente.", "error");
  }
};

window.handleDeleteExpense = async function (expenseId) {
  const gastos = (appState.weekData && appState.weekData.gastos) || [];
  const target = gastos.find((g) => Number(g.id) === Number(expenseId));
  if (!target) return;
  if (
    !confirm(
      t("confirm_delete", target.producto, target.precio)
    )
  ) {
    return;
  }

  try {
    let revertedQty = 0;
    if (appState.backendMode === "fastapi") {
      const res = await fetch(
        `/api/week/${appState.selectedWeek}/expenses/${expenseId}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("No se pudo eliminar el gasto.");
      const data = await res.json().catch(() => ({}));
      revertedQty = Number(data.reverted_inventory_qty || 0);
    } else {
      const oldUsdt = Number(target.precio_usdt || 0);
      await sbDeleteExpense(expenseId);
      await sbAdjustGlobalBalance(oldUsdt);
      try {
        revertedQty = await sbRevertInventoryForExpense(
          target.producto,
          appState.selectedWeek
        );
      } catch (_) {}
    }
    const invNote =
      revertedQty > 0
        ? appState.lang === "en"
          ? ` (-${revertedQty} reverted from inventory)`
          : ` (-${revertedQty} descontado del inventario)`
        : "";
    showToast(
      appState.lang === "en"
        ? `🗑️ Expense "${target.producto}" deleted and balance refunded${invNote}.`
        : `🗑️ Gasto "${target.producto}" eliminado y saldo reintegrado${invNote}.`
    );
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error al eliminar gasto.", "error");
  }
};

window.handleDeleteTicketGroup = async function (receiptKey) {
  if (!isAdmin()) {
    showToast(t("viewer_denied_toast"), "error");
    return;
  }
  const gastos = (appState.weekData && appState.weekData.gastos) || [];
  const group = gastos.filter((g) => getExpenseReceiptKey(g) === receiptKey);
  if (group.length === 0) return;

  const totalVes = group.reduce((acc, g) => acc + (Number(g.precio) || 0), 0);
  const names = group.map((g) => g.producto).join(", ");
  const msg =
    appState.lang === "en"
      ? `Delete entire receipt (${group.length} items: ${names} — VES ${formatNum(totalVes)})? Balance and inventory will be refunded.`
      : `¿Eliminar el ticket completo (${group.length} productos: ${names} — VES ${formatNum(totalVes)})? Se reintegrará el saldo y se revertirá el inventario.`;
  if (!confirm(msg)) return;

  try {
    let totalReverted = 0;
    for (const g of group) {
      if (appState.backendMode === "fastapi") {
        const res = await fetch(
          `/api/week/${appState.selectedWeek}/expenses/${g.id}`,
          { method: "DELETE" }
        );
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          totalReverted += Number(data.reverted_inventory_qty || 0);
        }
      } else {
        await sbDeleteExpense(g.id);
        await sbAdjustGlobalBalance(Number(g.precio_usdt || 0));
        try {
          totalReverted += await sbRevertInventoryForExpense(
            g.producto,
            appState.selectedWeek
          );
        } catch (_) {}
      }
    }
    const invNote =
      totalReverted > 0
        ? appState.lang === "en"
          ? ` (-${totalReverted} reverted from inventory)`
          : ` (-${totalReverted} revertido del inventario)`
        : "";
    showToast(
      appState.lang === "en"
        ? `🗑️ Deleted receipt (${group.length} items) and refunded balance${invNote}.`
        : `🗑️ Ticket eliminado (${group.length} productos) y saldo reintegrado${invNote}.`
    );
    await loadState(appState.selectedWeek);
  } catch (err) {
    showToast(err.message || "Error al eliminar el ticket completo.", "error");
  }
};

function switchTab(tabId) {
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("hidden", panel.id !== tabId);
  });
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });
  document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });
}

async function handleFileSelection(inputEl, previewContainerId, targetKey) {
  const rawFiles = Array.from(inputEl.files || []);
  if (rawFiles.length === 0) return;

  if (rawFiles.length > 2) {
    showToast(t("toast_max_photos"), "error");
  }
  const slice = rawFiles.slice(0, 2);
  const container = document.getElementById(previewContainerId);
  container.innerHTML = `<div class="card-subtitle">${t("toast_optimizing")}</div>`;

  const processed = [];
  for (const f of slice) {
    const item = await compressImageFile(f);
    processed.push(item);
  }
  appState[targetKey] = processed;

  container.innerHTML = processed
    .map((p, idx) => {
      if (p.isPdf) {
        return `
          <div class="preview-item">
            <div style="height:86px; display:flex; align-items:center; justify-content:center; font-size:2rem;">📄</div>
            <div class="preview-meta">${escapeHtml(p.file.name)} (${formatBytes(p.compressedSize)})</div>
          </div>
        `;
      }
      const savedRatio =
        p.originalSize > p.compressedSize
          ? `${formatBytes(p.originalSize)} → ${formatBytes(p.compressedSize)}`
          : formatBytes(p.compressedSize);
      return `
        <div class="preview-item">
          <img src="${p.previewUrl}" alt="Vista previa ${idx + 1}" />
          <div class="preview-meta">✅ ${savedRatio}</div>
        </div>
      `;
    })
    .join("");
}

// ==========================================================================
// CLIENT-SIDE PDF GENERATOR WITH EMBEDDED RECEIPT PHOTOS (FOR GITHUB PAGES)
// ==========================================================================
async function fetchImageAsDataUrl(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch (_) {
    return null;
  }
}

async function buildClientSidePdfDoc() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast(t("toast_pdf_generating"), "error");
    return null;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const w = appState.weekData;
  const m = appState.metrics;
  const r = appState.rate;
  const isEn = appState.lang === "en";

  let y = 36;
  const pdfLogo = appState.logoPdfBase64 || appState.logoBase64;
  if (pdfLogo) {
    try {
      // 165 pt width x 26 pt height matches the ~6.4:1 aspect ratio of the transparent NexxtGlobal logo
      doc.addImage(
        `data:image/png;base64,${pdfLogo}`,
        "PNG",
        36,
        y,
        165,
        26
      );
      y += 46;
    } catch (_) {
      y += 10;
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(17, 24, 39);
  doc.text("NEXXTGLOBAL — WEEKLY EXPENSE REPORT", 36, y);
  y += 16;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99);
  const genLbl = isEn ? "Generated" : "Generado";
  const rateLbl = isEn ? "USDT Exchange Rate" : "Tasa de Cambio USDT";
  const wkLbl = isEn ? "Week" : "Semana";
  doc.text(
    `${wkLbl} ${w.numero}   |   ${genLbl}: ${nowFormatted()}   |   ${rateLbl}: VES ${formatNum(r)}`,
    36,
    y
  );
  y += 14;

  const hdrBudget = isEn ? "Weekly Budget" : "Presupuesto Semanal";
  const hdrSpent = isEn ? "Total Spent (Week)" : "Total Gastado (Semana)";
  const hdrRem = isEn ? "Available (Week)" : "Disponible de la Semana";
  const hdrGlobal = isEn ? "Updated Total Savings" : "Ahorro Disponible Actualizado";

  doc.autoTable({
    startY: y,
    head: [[hdrBudget, hdrSpent, hdrRem, hdrGlobal]],
    body: [
      [
        `$${formatNum(m.weekly_budget_usdt)} USDT\n(VES ${formatNum(m.weekly_budget_ves)})`,
        `$${formatNum(m.total_spent_usdt)} USDT\n(VES ${formatNum(m.total_spent_ves)})`,
        `$${formatNum(m.weekly_remaining_usdt)} USDT\n(VES ${formatNum(m.weekly_remaining_ves)})`,
        `$${formatNum(m.global_available_usdt)} USDT\n(VES ${formatNum(m.global_available_ves)})`,
      ],
    ],
    theme: "grid",
    headStyles: { fillColor: [17, 24, 39], textColor: 255, halign: "center" },
    bodyStyles: { halign: "center", fontSize: 9, fontStyle: "bold" },
  });

  y = doc.lastAutoTable.finalY + 22;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(17, 24, 39);
  const bTitle = isEn ? "Expenses Breakdown" : "Desglose de Gastos (Expenses Breakdown)";
  doc.text(bTitle, 36, y);
  y += 12;

  const gastos = w.gastos || [];
  if (gastos.length === 0) {
    doc.setDrawColor(209, 213, 219);
    doc.setFillColor(249, 250, 251);
    doc.roundedRect(36, y, 540, 42, 6, 6, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(107, 114, 128);
    const noExpMsg = isEn ? "No expenses recorded for this week." : "Sin gastos registrados en esta semana.";
    doc.text(noExpMsg, 50, y + 25);
  } else {
    const groups = groupExpensesByTicket(gastos);

    let cardNumber = 0;
    for (const grp of groups) {
      cardNumber += 1;
      const items = grp.items;
      const isMulti = grp.isMulti;
      const lead = items[0];

      // Shared receipt URLs for multi-item tickets, or item's own URLs for single expenses
      const rightUrls = isMulti
        ? grp.sharedUrls.slice(0, 2)
        : (grp.ownUrlsById[lead.id] || []).slice(0, 2);
      const recs = rightUrls;

      const fetchedImages = [];
      for (const rFile of recs) {
        const ext = getFileExt(rFile);
        if (["jpg", "jpeg", "png", "webp"].includes(ext)) {
          const dataUrl = await fetchImageAsDataUrl(getReceiptUrl(rFile));
          if (dataUrl) fetchedImages.push(dataUrl);
        }
      }

      // For multi-item tickets, also fetch optional per-item thumbnail (1 per item)
      const ownThumbById = {};
      let itemsRowsHeight = 0;
      if (isMulti) {
        for (const it of items) {
          const ownList = grp.ownUrlsById[it.id] || [];
          let thumb = null;
          if (ownList.length > 0) {
            const ext = getFileExt(ownList[0]);
            if (["jpg", "jpeg", "png", "webp"].includes(ext)) {
              thumb = await fetchImageAsDataUrl(getReceiptUrl(ownList[0]));
            }
          }
          ownThumbById[it.id] = thumb;
          itemsRowsHeight += thumb ? 42 : 18;
        }
      }

      const cardHeight = isMulti ? Math.max(128, 76 + itemsRowsHeight) : 116;
      if (y + cardHeight > 745) {
        doc.addPage();
        y = 40;
      }

      // Draw outer expense/ticket card
      doc.setDrawColor(isMulti ? 125 : 209, isMulti ? 211 : 213, isMulti ? 252 : 219);
      doc.setLineWidth(isMulti ? 1.2 : 0.9);
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(36, y, 540, cardHeight, 6, 6, "FD");

      // Right-hand container for up to 2 shared/attached photos
      const splitX = 350;
      const rightW = 226;
      doc.setFillColor(249, 250, 251);
      doc.rect(splitX, y + 1, rightW, cardHeight - 2, "F");
      doc.setDrawColor(229, 231, 235);
      doc.line(splitX, y, splitX, y + cardHeight);

      const leftX = 50;
      if (isMulti) {
        const totalVes = items.reduce((acc, it) => acc + (Number(it.precio) || 0), 0);
        const totalUsdt = items.reduce(
          (acc, it) => acc + (Number(it.precio_usdt) || (r > 0 ? (Number(it.precio) || 0) / r : 0)),
          0
        );

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(3, 105, 161);
        doc.text(t("ticket_pdf_header", items.length, cardNumber), leftX, y + 19);

        let iy = y + 32;
        for (const it of items) {
          const pv = Number(it.precio) || 0;
          const pu = Number(it.precio_usdt) || (r > 0 ? pv / r : 0);
          const thumb = ownThumbById[it.id];

          if (thumb) {
            try {
              doc.addImage(thumb, "JPEG", leftX, iy - 4, 34, 34);
            } catch (_) {}
            doc.setFont("helvetica", "bold");
            doc.setFontSize(9.5);
            doc.setTextColor(17, 24, 39);
            doc.text(String(it.producto || "").slice(0, 26), leftX + 42, iy + 9);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(8.5);
            doc.setTextColor(75, 85, 99);
            doc.text(`VES ${formatNum(pv)} ($${formatNum(pu)})`, leftX + 42, iy + 22);
            iy += 42;
          } else {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(9.5);
            doc.setTextColor(17, 24, 39);
            doc.text(`• ${String(it.producto || "").slice(0, 28)}`, leftX, iy + 4);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(9);
            doc.setTextColor(75, 85, 99);
            doc.text(`VES ${formatNum(pv)} ($${formatNum(pu)})`, 336, iy + 4, { align: "right" });
            iy += 18;
          }
        }

        doc.setDrawColor(229, 231, 235);
        doc.line(leftX, iy + 2, 336, iy + 2);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(17, 24, 39);
        doc.text(isEn ? "Ticket Total:" : "Total Ticket:", leftX, iy + 16);
        doc.setTextColor(4, 120, 87);
        doc.text(`VES ${formatNum(totalVes)} ($${formatNum(totalUsdt)} USDT)`, 336, iy + 16, { align: "right" });

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(107, 114, 128);
        doc.text(`${isEn ? "Date:" : "Fecha:"} ${String(lead.fecha || "—")}`, leftX, iy + 30);
      } else {
        const g = lead;
        const pVes = Number(g.precio) || 0;
        const pUsdt = Number(g.precio_usdt) || (r > 0 ? pVes / r : 0);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(107, 114, 128);
        const cardHeaderTxt = isEn
          ? `EXPENSE #${cardNumber} · ITEM / SERVICE`
          : `GASTO #${cardNumber} · INSUMO / SERVICIO`;
        doc.text(cardHeaderTxt, leftX, y + 20);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.setTextColor(17, 24, 39);
        const prodLines = doc.splitTextToSize(
          String(g.producto || (isEn ? "No description" : "Sin descripción")),
          285
        );
        doc.text(prodLines.slice(0, 2), leftX, y + 35);

        const detailsY = y + 64;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(55, 65, 81);
        doc.text(isEn ? "Amount (VES):" : "Monto (VES):", leftX, detailsY);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(17, 24, 39);
        doc.text(`VES ${formatNum(pVes)}`, leftX + 80, detailsY);

        doc.setFont("helvetica", "bold");
        doc.setTextColor(55, 65, 81);
        doc.text(isEn ? "Amount (USDT):" : "Monto (USDT):", leftX, detailsY + 18);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(4, 120, 87);
        doc.text(`$${formatNum(pUsdt)} USDT`, leftX + 80, detailsY + 18);

        doc.setFont("helvetica", "bold");
        doc.setTextColor(55, 65, 81);
        doc.text(isEn ? "Date:" : "Fecha:", leftX, detailsY + 36);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(75, 85, 99);
        doc.text(String(g.fecha || "—"), leftX + 80, detailsY + 36);
      }

      // Right side: render shared receipt photo(s) cleanly ONCE
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(107, 114, 128);
      const attHeaderTxt = isMulti
        ? isEn
          ? "SHARED RECEIPT"
          : "FACTURA COMPARTIDA"
        : isEn
        ? "ATTACHED RECEIPTS"
        : "COMPROBANTES ADJUNTOS";
      doc.text(attHeaderTxt, splitX + rightW / 2, y + 14, { align: "center" });

      const imgTop = y + Math.max(20, (cardHeight - 86) / 2 + 4);
      if (fetchedImages.length === 2) {
        try {
          doc.addImage(fetchedImages[0], "JPEG", splitX + 10, imgTop, 98, 86);
        } catch (_) {}
        try {
          doc.addImage(fetchedImages[1], "JPEG", splitX + 118, imgTop, 98, 86);
        } catch (_) {}
      } else if (fetchedImages.length === 1) {
        try {
          doc.addImage(fetchedImages[0], "JPEG", splitX + 46, imgTop, 134, 86);
        } catch (_) {
          doc.setFont("helvetica", "italic");
          doc.setFontSize(8.5);
          doc.text(isEn ? "Receipt attached" : "Adjunto registrado", splitX + rightW / 2, y + cardHeight / 2, { align: "center" });
        }
      } else if (recs.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(75, 85, 99);
        const docMsg = isEn ? `Document attached (${recs.length})` : `Documento adjunto (${recs.length})`;
        doc.text(docMsg, splitX + rightW / 2, y + cardHeight / 2, { align: "center" });
      } else {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8.5);
        doc.setTextColor(156, 163, 175);
        const noAttMsg = isEn ? "No receipt attached" : "Sin comprobante adjunto";
        doc.text(noAttMsg, splitX + rightW / 2, y + cardHeight / 2, { align: "center" });
      }

      y += cardHeight + 12;
    }
  }

  return doc;
}

async function generateClientSidePdf() {
  showToast(t("toast_pdf_generating"));
  const doc = await buildClientSidePdfDoc();
  if (doc) {
    const wNum = (appState.weekData && appState.weekData.numero) || "report";
    doc.save(`Nexxtglobal_Expense_Report_Week_${wNum}.pdf`);
  }
}

async function openPdfPreviewModal() {
  const modal = document.getElementById("pdf-preview-modal");
  const iframe = document.getElementById("pdf-preview-iframe");
  const sub = document.getElementById("pdf-modal-subtitle");
  const wNum = (appState.weekData && appState.weekData.numero) || "—";
  sub.textContent = `${t("week_caption_prefix")} ${wNum}`;

  showToast(t("toast_pdf_generating"));

  if (appState.backendMode === "fastapi") {
    iframe.src = `/api/week/${appState.selectedWeek}/report.pdf?lang=${appState.lang}#toolbar=0`;
  } else {
    const doc = await buildClientSidePdfDoc();
    if (!doc) return;
    const blob = doc.output("blob");
    const blobUrl = URL.createObjectURL(blob);
    iframe.src = blobUrl;
  }
  modal.classList.remove("hidden");
}

// ==========================================================================
// EVENT LISTENERS INITIALIZATION
// ==========================================================================
document.addEventListener("DOMContentLoaded", () => {
  // Initialize language & translations
  applyTranslations();

  const btnLangEs = document.getElementById("btn-lang-es");
  const btnLangEn = document.getElementById("btn-lang-en");
  if (btnLangEs) btnLangEs.addEventListener("click", () => setLanguage("es"));
  if (btnLangEn) btnLangEn.addEventListener("click", () => setLanguage("en"));

  document.querySelectorAll(".tab-btn, .mobile-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("btn-close-modal").addEventListener("click", () => {
    document.getElementById("receipt-modal").classList.add("hidden");
  });
  document.getElementById("receipt-modal").addEventListener("click", (e) => {
    if (e.target.id === "receipt-modal") {
      document.getElementById("receipt-modal").classList.add("hidden");
    }
  });

  // Login Form
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const selectedRole = (document.getElementById("login-username").value || "admin").trim();
    const pass = document.getElementById("login-password").value;

    try {
      let resolvedRole = selectedRole;
      if (appState.backendMode === "fastapi") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: selectedRole, password: pass }),
        });
        if (!res.ok) throw new Error(t("toast_auth_err"));
        const data = await res.json();
        resolvedRole = data.role || selectedRole;
      } else {
        const expectedPass = selectedRole === "admin" ? ADMIN_PASS : VIEWER_PASS;
        if (pass !== expectedPass) {
          throw new Error(t("toast_auth_err"));
        }
      }

      appState.authenticated = true;
      appState.userRole = resolvedRole;
      sessionStorage.setItem("nxt_authenticated", "true");
      sessionStorage.setItem("nxt_user_role", resolvedRole);
      document.getElementById("login-password").value = "";
      showToast(t("toast_login_ok"));
      renderAll();
    } catch (err) {
      showToast(err.message || t("toast_auth_err"), "error");
    }
  });

  // Logout
  document.getElementById("btn-logout").addEventListener("click", () => {
    appState.authenticated = false;
    appState.userRole = "viewer";
    sessionStorage.removeItem("nxt_authenticated");
    sessionStorage.removeItem("nxt_user_role");
    localStorage.removeItem("nxt_authenticated");
    localStorage.removeItem("nxt_user_role");
    showToast(t("toast_logout"));
    renderAll();
  });

  // Add Pending Purchase
  async function submitPendingItem(nameInputId, prioSelectId) {
    const nameEl = document.getElementById(nameInputId);
    const prioEl = document.getElementById(prioSelectId);
    const item = nameEl.value.trim();
    const priority = prioEl.value;
    if (!item) return;

    try {
      if (appState.backendMode === "fastapi") {
        const res = await fetch("/api/pending", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ item, priority, notes: "" }),
        });
        if (!res.ok) throw new Error("Error al guardar pendiente.");
      } else {
        await sbInsertPending(item, priority);
      }
      nameEl.value = "";
      showToast(`"${item}" añadido a compras pendientes.`);
      await loadState(appState.selectedWeek);
    } catch (err) {
      showToast(err.message || "Error al guardar pendiente.", "error");
    }
  }

  document.getElementById("pub-pending-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitPendingItem("pub-pending-name", "pub-pending-prio");
  });

  document.getElementById("sb-pending-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitPendingItem("sb-pending-name", "sb-pending-prio");
  });

  // Week Stepper & Sync
  document.getElementById("btn-prev-week").addEventListener("click", () => {
    const next = Math.max(1, Number(appState.selectedWeek) - 1);
    loadState(next);
  });
  document.getElementById("btn-next-week").addEventListener("click", () => {
    const next = Number(appState.selectedWeek) + 1;
    loadState(next);
  });
  document.getElementById("input-week-num").addEventListener("change", (e) => {
    const val = Math.max(1, Number(e.target.value) || appState.realCurrentWeek);
    loadState(val);
  });
  document.getElementById("btn-sync-real-week").addEventListener("click", () => {
    loadState(appState.realCurrentWeek);
    showToast(`Sincronizado con Semana ${appState.realCurrentWeek}`);
  });

  // Fund / Unfund Week Toggle
  document.getElementById("btn-toggle-fund").addEventListener("click", async () => {
    if (!isAdmin()) {
      showToast(t("viewer_denied_toast"), "error");
      return;
    }
    if (!appState.weekData) return;
    const newFunded = !appState.weekData.budget_funded;
    try {
      if (appState.backendMode === "fastapi") {
        const res = await fetch(`/api/week/${appState.selectedWeek}/fund`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ funded: newFunded }),
        });
        if (!res.ok) throw new Error("No se pudo actualizar el fondeo.");
      } else {
        const baseB = Number(appState.weekData.presupuesto_base || 25.0);
        const delta = newFunded ? baseB : -baseB;
        const newGlobalAvail = await sbAdjustGlobalBalance(delta);
        appState.weekData.budget_funded = newFunded;
        appState.weekData.presupuesto_disponible = newGlobalAvail;
        await sbUpsertWeekRow(appState.weekData);
      }
      showToast(
        newFunded
          ? "✅ Presupuesto semanal sumado al Saldo Disponible."
          : "ℹ️ Fondeo semanal revertido del Saldo Disponible."
      );
      await loadState(appState.selectedWeek);
    } catch (err) {
      showToast(err.message || "Error al actualizar fondeo.", "error");
    }
  });

  // Live conversion on price input
  document
    .getElementById("expense-price-ves")
    .addEventListener("input", updateLiveConversions);
  document
    .getElementById("edit-expense-price")
    .addEventListener("input", updateLiveConversions);

  // Dropzones & File Inputs
  document.getElementById("record-dropzone").addEventListener("click", () => {
    document.getElementById("expense-files").click();
  });
  document.getElementById("expense-files").addEventListener("change", (e) => {
    handleFileSelection(e.target, "record-file-previews", "recordCompressedFiles");
  });

  document.getElementById("edit-dropzone").addEventListener("click", () => {
    document.getElementById("edit-expense-files").click();
  });
  document.getElementById("edit-expense-files").addEventListener("change", (e) => {
    handleFileSelection(e.target, "edit-file-previews", "editCompressedFiles");
  });

  // Public Quick Consumption Form
  const pubConsumeForm = document.getElementById("pub-consume-form");
  if (pubConsumeForm) {
    pubConsumeForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const userName = (document.getElementById("pub-consume-user").value || "").trim();
      const itemId = Number(document.getElementById("pub-consume-item").value || 0);
      const qty = Math.max(1, Number(document.getElementById("pub-consume-qty").value || 1));
      if (!userName) {
        showToast("Selecciona tu nombre para registrar el consumo.", "error");
        return;
      }
      if (!itemId) {
        showToast("No hay productos disponibles en inventario.", "error");
        return;
      }
      const btn = document.getElementById("btn-pub-consume");
      if (btn) btn.disabled = true;
      try {
        const weekNum = appState.realCurrentWeek || getISOWeekNumber();
        if (appState.backendMode === "fastapi") {
          const res = await fetch("/api/inventory/consume", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              item_id: itemId,
              qty,
              user_name: userName,
              week: weekNum,
            }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.detail || "No se pudo registrar el consumo.");
          }
        } else {
          await sbConsumeInventory(itemId, qty, userName, weekNum);
        }
        document.getElementById("pub-consume-qty").value = "1";
        showToast(`✅ Consumo registrado: ${userName} (-${qty}).`);
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error registrando consumo.", "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  // Admin Manual Add / Restock Inventory Form
  const invAddForm = document.getElementById("inv-add-form");
  if (invAddForm) {
    invAddForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isAdmin()) {
        showToast(t("viewer_denied_toast"), "error");
        return;
      }
      const name = document.getElementById("inv-add-name").value.trim();
      const category = document.getElementById("inv-add-category").value || "General";
      const quantity = Math.max(1, Number(document.getElementById("inv-add-qty").value || 1));
      const minStock = Math.max(0, Number(document.getElementById("inv-add-min").value || 2));
      const unit = document.getElementById("inv-add-unit").value.trim() || "unidad";
      if (!name) return;

      try {
        if (appState.backendMode === "fastapi") {
          const res = await fetch("/api/inventory", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name,
              category,
              unit,
              quantity,
              min_stock: minStock,
              week: appState.selectedWeek,
            }),
          });
          if (!res.ok) throw new Error("Error guardando en inventario.");
        } else {
          await sbUpsertInventoryIn({
            name,
            qty: quantity,
            category,
            unit,
            min_stock: minStock,
            user_name: "Superusuario",
            week_num: appState.selectedWeek,
          });
        }
        document.getElementById("inv-add-name").value = "";
        document.getElementById("inv-add-qty").value = "1";
        showToast(`✅ "${name}" (+${quantity}) actualizado en inventario.`);
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error actualizando inventario.", "error");
      }
    });
  }

  // Inventory Logs Week Filter Toggle
  const invLogsFilter = document.getElementById("inv-logs-filter-week");
  if (invLogsFilter) {
    invLogsFilter.addEventListener("change", () => renderInventoryTab());
  }

  // Expense -> Add to Inventory Toggle
  const addToInvChk = document.getElementById("expense-add-to-inventory");
  const invFieldsBox = document.getElementById("expense-inv-fields");
  if (addToInvChk && invFieldsBox) {
    addToInvChk.addEventListener("change", () => {
      invFieldsBox.classList.toggle("hidden", !addToInvChk.checked);
    });
  }

  document
    .getElementById("btn-start-multi-ticket")
    ?.addEventListener("click", () => {
      openMultiTicketMode();
    });

  document
    .getElementById("btn-cancel-multi-ticket")
    ?.addEventListener("click", () => {
      cancelMultiTicketMode();
    });

  document
    .getElementById("btn-clear-resolve-pending")
    .addEventListener("click", () => {
      document.getElementById("record-resolve-pending-idx").value = "";
      document.getElementById("resolving-pending-banner").classList.add("hidden");
    });

  // Record Expense Submit (supports both Single Expense and Multi-Item Ticket Mode)
  document
    .getElementById("form-record-expense")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("btn-save-expense");

      // --- MULTI-ITEM RECEIPT / TICKET MODE ---
      const ticketItems = appState.multiTicketItems || [];
      if (ticketItems.length > 0) {
        const cleaned = ticketItems.map((it) => ({
          ...it,
          producto: String(it.producto || "").trim(),
          precio: Number(it.precio) || 0,
          inv_qty: Math.max(0, Math.floor(Number(it.inv_qty) || 0)),
        }));
        const invalid = cleaned.some((it) => !it.producto || it.precio <= 0);
        if (invalid) {
          showToast(
            appState.lang === "en"
              ? "Each item in the receipt needs a name and amount > 0 VES."
              : "Cada producto del ticket debe tener nombre y monto mayor a 0 VES.",
            "error"
          );
          return;
        }

        btn.disabled = true;
        btn.textContent = "⏳ Guardando ticket y subiendo comprobante una sola vez...";
        try {
          if (appState.backendMode === "fastapi") {
            const fd = new FormData();
            fd.append("items_json", JSON.stringify(cleaned));
            for (const item of appState.recordCompressedFiles) {
              fd.append("receipts", item.file, item.file.name);
            }
            const res = await fetch(
              `/api/week/${appState.selectedWeek}/expenses/batch`,
              { method: "POST", body: fd }
            );
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.detail || "Error guardando ticket en el servidor.");
            }
          } else {
            // Generate a unique ticket_id so all items stay grouped even with individual photos
            const ticketId = cleaned.length > 1 ? `t_${Date.now()}` : "";

            // Upload shared receipt photo(s) ONCE and tag with ?ticket=<id>
            const uploadedUrls = [];
            for (const item of appState.recordCompressedFiles) {
              const pubUrl = await sbUploadReceiptFile(
                appState.selectedWeek,
                item.file
              );
              const taggedUrl = ticketId
                ? `${pubUrl}${pubUrl.includes("?") ? "&" : "?"}ticket=${encodeURIComponent(ticketId)}`
                : pubUrl;
              uploadedUrls.push(taggedUrl);
            }
            const facturaStr =
              uploadedUrls.length > 0 ? uploadedUrls.join("|") : null;

            let totalUsdt = 0;
            for (const it of cleaned) {
              const pUsdt =
                appState.rate > 0
                  ? Number((it.precio / appState.rate).toFixed(2))
                  : 0;
              totalUsdt += pUsdt;

              let itemFacturaStr = facturaStr;
              if (it.itemFile && it.itemFile.file) {
                const ownUrl = await sbUploadReceiptFile(
                  appState.selectedWeek,
                  it.itemFile.file
                );
                const combined = [...uploadedUrls, ownUrl].filter(Boolean);
                itemFacturaStr = combined.length > 0 ? combined.join("|") : null;
              }

              await sbInsertExpense(
                appState.selectedWeek,
                it.producto,
                it.precio,
                pUsdt,
                itemFacturaStr
              );

              if (it.resolve_pending_id !== undefined && it.resolve_pending_id !== null && String(it.resolve_pending_id) !== "") {
                await sbMarkPendingPurchased(
                  Number(it.resolve_pending_id),
                  appState.selectedWeek,
                  null,
                  ticketId || null
                );
              }

              if (it.inv_qty > 0) {
                try {
                  await sbUpsertInventoryIn({
                    name: it.producto,
                    qty: it.inv_qty,
                    min_stock: Math.max(0, Number(it.inv_min ?? 2)),
                    category: it.inv_category || "General",
                    user_name: "Superusuario",
                    week_num: appState.selectedWeek,
                  });
                } catch (invErr) {
                  showToast(invErr.message || `No se pudo sumar "${it.producto}" al inventario.`, "error");
                }
              }
            }

            await sbAdjustGlobalBalance(-Number(totalUsdt.toFixed(2)));
          }

          // Reset form & multi-ticket state
          const savedCount = cleaned.length;
          const totalVes = cleaned.reduce((acc, it) => acc + it.precio, 0);
          appState.selectedPendingIds = [];
          cancelMultiTicketMode();
          document.getElementById("expense-files").value = "";
          document.getElementById("record-file-previews").innerHTML = "";
          appState.recordCompressedFiles = [];
          updateMultiTicketBar();

          showToast(
            appState.lang === "en"
              ? `✅ Receipt saved with ${savedCount} items (VES ${formatNum(totalVes)}).`
              : `✅ Ticket guardado con ${savedCount} producto(s) (VES ${formatNum(totalVes)}).`
          );
          await loadState(appState.selectedWeek);
        } catch (err) {
          showToast(err.message || "Error al guardar ticket.", "error");
        } finally {
          btn.disabled = false;
          btn.textContent = "💾 " + t("btn_save_expense");
        }
        return;
      }

      // --- SINGLE EXPENSE MODE ---
      const name = document.getElementById("expense-name").value.trim();
      const priceVes = Number(
        document.getElementById("expense-price-ves").value
      );
      const resolvePendingId = document.getElementById(
        "record-resolve-pending-idx"
      ).value;

      if (!name || priceVes <= 0) {
        showToast("Verifica el nombre y un monto mayor a 0 VES.", "error");
        return;
      }

      btn.disabled = true;
      btn.textContent = "⏳ Guardando en Supabase y subiendo comprobante...";

      try {
        if (appState.backendMode === "fastapi") {
          const fd = new FormData();
          fd.append("producto", name);
          fd.append("precio", String(priceVes));
          if (resolvePendingId !== "") {
            fd.append("resolve_pending_id", resolvePendingId);
          }
          const addToInv = Boolean(document.getElementById("expense-add-to-inventory")?.checked);
          const invQty = Math.max(1, Number(document.getElementById("expense-inv-qty")?.value || 1));
          const invMin = Math.max(0, Number(document.getElementById("expense-inv-min")?.value || 2));
          const invCat = document.getElementById("expense-inv-category")?.value || "General";
          if (addToInv) {
            fd.append("add_to_inventory", "true");
            fd.append("inv_qty", String(invQty));
            fd.append("inv_min", String(invMin));
            fd.append("inv_category", invCat);
          }
          for (const item of appState.recordCompressedFiles) {
            fd.append("receipts", item.file, item.file.name);
          }
          const res = await fetch(
            `/api/week/${appState.selectedWeek}/expenses`,
            {
              method: "POST",
              body: fd,
            }
          );
          if (!res.ok) throw new Error("Error guardando gasto en el servidor.");
        } else {
          const uploadedUrls = [];
          for (const item of appState.recordCompressedFiles) {
            const pubUrl = await sbUploadReceiptFile(
              appState.selectedWeek,
              item.file
            );
            uploadedUrls.push(pubUrl);
          }
          const pUsdt =
            appState.rate > 0
              ? Number((priceVes / appState.rate).toFixed(2))
              : 0;
          const facturaStr =
            uploadedUrls.length > 0 ? uploadedUrls.join("|") : null;

          await sbInsertExpense(
            appState.selectedWeek,
            name,
            priceVes,
            pUsdt,
            facturaStr
          );
          await sbAdjustGlobalBalance(-pUsdt);

          if (resolvePendingId !== "") {
            await sbMarkPendingPurchased(Number(resolvePendingId), appState.selectedWeek);
          }

          if (document.getElementById("expense-add-to-inventory")?.checked) {
            try {
              await sbUpsertInventoryIn({
                name,
                qty: Math.max(1, Number(document.getElementById("expense-inv-qty")?.value || 1)),
                min_stock: Math.max(0, Number(document.getElementById("expense-inv-min")?.value || 2)),
                category: document.getElementById("expense-inv-category")?.value || "General",
                user_name: "Superusuario",
                week_num: appState.selectedWeek,
              });
            } catch (invErr) {
              showToast(invErr.message || "Gasto guardado, pero no se pudo sumar al inventario.", "error");
            }
          }
        }

        // Reset form
        document.getElementById("expense-name").value = "";
        document.getElementById("expense-price-ves").value = "";
        document.getElementById("expense-files").value = "";
        document.getElementById("record-file-previews").innerHTML = "";
        document.getElementById("record-resolve-pending-idx").value = "";
        const invChk = document.getElementById("expense-add-to-inventory");
        if (invChk) {
          invChk.checked = false;
          document.getElementById("expense-inv-fields")?.classList.add("hidden");
          const invQtyEl = document.getElementById("expense-inv-qty");
          if (invQtyEl) invQtyEl.value = "1";
        }
        document
          .getElementById("resolving-pending-banner")
          .classList.add("hidden");
        appState.recordCompressedFiles = [];

        showToast(`✅ Guardado "${name}" en Supabase (VES ${formatNum(priceVes)})`);
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error al guardar gasto.", "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "💾 Guardar Gasto en Semana";
      }
    });

  // Edit Select Change
  document
    .getElementById("edit-select-expense")
    .addEventListener("change", (e) => {
      populateEditFormForId(Number(e.target.value));
    });

  // Edit Expense Submit
  // Edit Group Submit (updates all items in the grouped purchase & adjusts balance)
  document
    .getElementById("form-edit-group")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rows = appState.editingGroupItems || [];
      if (rows.length === 0) return;

      const cleaned = rows.map((r) => ({
        ...r,
        producto: String(r.producto || "").trim(),
        precio: Number(r.precio) || 0,
      }));
      if (cleaned.some((r) => !r.producto || r.precio <= 0)) {
        showToast(
          appState.lang === "en"
            ? "Each item needs a name and amount > 0 VES."
            : "Cada producto debe tener nombre y monto mayor a 0 VES.",
          "error"
        );
        return;
      }

      const btn = document.getElementById("btn-update-group");
      if (btn) btn.disabled = true;
      try {
        let totalDeltaUsdt = 0;
        for (const row of cleaned) {
          const newUsdt =
            appState.rate > 0 ? Number((row.precio / appState.rate).toFixed(2)) : 0;
          if (appState.backendMode === "fastapi") {
            const fd = new FormData();
            fd.append("producto", row.producto);
            fd.append("precio", String(row.precio));
            fd.append("keep_existing_receipts", "true");
            const res = await fetch(
              `/api/week/${appState.selectedWeek}/expenses/${row.id}`,
              { method: "PUT", body: fd }
            );
            if (!res.ok) throw new Error(`Error actualizando "${row.producto}".`);
          } else {
            await sbUpdateExpense(
              row.id,
              row.producto,
              row.precio,
              newUsdt,
              row.factura
            );
            totalDeltaUsdt += newUsdt - Number(row.old_usdt || 0);
          }
        }
        if (appState.backendMode !== "fastapi" && Math.abs(totalDeltaUsdt) > 0.001) {
          await sbAdjustGlobalBalance(-Number(totalDeltaUsdt.toFixed(2)));
        }
        showToast(
          appState.lang === "en"
            ? `✅ Updated grouped purchase (${cleaned.length} items).`
            : `✅ Compra grupal actualizada (${cleaned.length} productos).`
        );
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error al actualizar compra grupal.", "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });

  document
    .getElementById("form-edit-expense")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const expenseId = Number(
        document.getElementById("edit-select-expense").value
      );
      const name = document.getElementById("edit-expense-name").value.trim();
      const priceVes = Number(
        document.getElementById("edit-expense-price").value
      );
      const btn = document.getElementById("btn-update-expense");

      if (!name || priceVes <= 0) {
        showToast("Verifica el nombre y el precio en VES.", "error");
        return;
      }

      btn.disabled = true;
      btn.textContent = "⏳ Actualizando en Supabase...";

      try {
        if (appState.backendMode === "fastapi") {
          const fd = new FormData();
          fd.append("producto", name);
          fd.append("precio", String(priceVes));
          fd.append("keep_existing_receipts", "true");
          for (const item of appState.editCompressedFiles) {
            fd.append("receipts", item.file, item.file.name);
          }
          const res = await fetch(
            `/api/week/${appState.selectedWeek}/expenses/${expenseId}`,
            {
              method: "PUT",
              body: fd,
            }
          );
          if (!res.ok) throw new Error("No se pudo actualizar el gasto.");
        } else {
          const gastos = (appState.weekData && appState.weekData.gastos) || [];
          const target = gastos.find((g) => Number(g.id) === expenseId);
          if (!target) throw new Error("Gasto no encontrado.");

          const oldUsdt = Number(target.precio_usdt || 0);
          let finalUrls = Array.isArray(target.facturas) ? target.facturas : [];

          if (appState.editCompressedFiles.length > 0) {
            finalUrls = [];
            for (const item of appState.editCompressedFiles) {
              const pubUrl = await sbUploadReceiptFile(
                appState.selectedWeek,
                item.file
              );
              finalUrls.push(pubUrl);
            }
          }

          const newUsdt =
            appState.rate > 0
              ? Number((priceVes / appState.rate).toFixed(2))
              : 0;
          const facturaStr = finalUrls.length > 0 ? finalUrls.join("|") : null;

          await sbUpdateExpense(expenseId, name, priceVes, newUsdt, facturaStr);
          const deltaUsdt = Number((oldUsdt - newUsdt).toFixed(2));
          await sbAdjustGlobalBalance(deltaUsdt);
        }

        appState.editCompressedFiles = [];
        document.getElementById("edit-file-previews").innerHTML = "";
        showToast(`✅ Gasto "${name}" actualizado en Supabase.`);
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error al actualizar gasto.", "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "💾 Guardar Cambios";
      }
    });

  // Delete from Edit Tab
  document
    .getElementById("btn-delete-selected-expense")
    .addEventListener("click", () => {
      const expenseId = Number(
        document.getElementById("edit-select-expense").value
      );
      window.handleDeleteExpense(expenseId);
    });

  // Share purchases list to WhatsApp (admin only — no prices, no link)
  const btnShareWhatsapp = document.getElementById("btn-share-whatsapp");
  if (btnShareWhatsapp) {
    btnShareWhatsapp.addEventListener("click", () => {
      if (!isAdmin()) {
        showToast(t("viewer_denied_toast"), "error");
        return;
      }
      const gastos = (appState.weekData && appState.weekData.gastos) || [];
      if (gastos.length === 0) {
        showToast(t("wa_empty"), "error");
        return;
      }

      const weekNum = appState.selectedWeek;
      const qtyByName = {};
      (appState.inventoryLogs || []).forEach((l) => {
        if (l.action === "in" && Number(l.week_num) === Number(weekNum)) {
          const key = String(l.item_name || "").trim().toLowerCase();
          if (key) {
            qtyByName[key] = (qtyByName[key] || 0) + (Number(l.qty) || 0);
          }
        }
      });

      const seenNames = new Set();
      const bulletLines = [];
      gastos.forEach((g) => {
        const cleanName = String(g.producto || "").trim();
        if (!cleanName) return;
        const key = cleanName.toLowerCase();
        if (seenNames.has(key)) return;
        seenNames.add(key);
        const qty = qtyByName[key];
        bulletLines.push(qty ? `• ${cleanName} x${qty}` : `• ${cleanName}`);
      });

      const message = [
        t("wa_header", weekNum),
        "",
        ...bulletLines,
        "",
        t("wa_footer"),
      ].join("\n");

      const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
      window.open(waUrl, "_blank", "noopener,noreferrer");
    });
  }

  // Download PDF & Preview PDF
  const btnDownloadPdf = document.getElementById("btn-download-pdf");
  if (btnDownloadPdf) {
    btnDownloadPdf.addEventListener("click", () => {
      if (appState.backendMode === "fastapi") {
        window.open(
          `/api/week/${appState.selectedWeek}/report.pdf?lang=${appState.lang}`,
          "_blank"
        );
      } else {
        generateClientSidePdf();
      }
    });
  }

  const btnPreviewPdf = document.getElementById("btn-preview-pdf");
  if (btnPreviewPdf) {
    btnPreviewPdf.addEventListener("click", () => {
      openPdfPreviewModal();
    });
  }

  // PDF Preview Modal listeners
  const btnClosePdfModal = document.getElementById("btn-close-pdf-modal");
  if (btnClosePdfModal) {
    btnClosePdfModal.addEventListener("click", () => {
      document.getElementById("pdf-preview-modal").classList.add("hidden");
    });
  }
  const pdfModal = document.getElementById("pdf-preview-modal");
  if (pdfModal) {
    pdfModal.addEventListener("click", (e) => {
      if (e.target.id === "pdf-preview-modal") {
        pdfModal.classList.add("hidden");
      }
    });
  }
  const btnModalDownloadPdf = document.getElementById("btn-modal-download-pdf");
  if (btnModalDownloadPdf) {
    btnModalDownloadPdf.addEventListener("click", () => {
      if (appState.backendMode === "fastapi") {
        window.open(
          `/api/week/${appState.selectedWeek}/report.pdf?lang=${appState.lang}`,
          "_blank"
        );
      } else {
        generateClientSidePdf();
      }
    });
  }

  // Financial Settings Save (Weekly Budget + Global Saldo Disponible)
  document
    .getElementById("form-week-settings")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const base = Number(document.getElementById("setting-base-budget").value);
      const globalBal = Number(
        document.getElementById("setting-global-balance").value
      );

      try {
        if (appState.backendMode === "fastapi") {
          const res = await fetch(
            `/api/week/${appState.selectedWeek}/settings`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                presupuesto_base: base,
                saldo_disponible: globalBal,
              }),
            }
          );
          if (!res.ok) throw new Error("Error guardando configuración.");
        } else {
          await sbSetGlobalBalance(globalBal, base);
          appState.weekData.presupuesto_base = base;
          appState.weekData.presupuesto_disponible = globalBal;
          appState.weekData.remanente_anterior = globalBal;
          await sbUpsertWeekRow(appState.weekData);
        }
        showToast("✅ Presupuesto Semanal y Saldo Disponible Global actualizados.");
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error al actualizar ajustes.", "error");
      }
    });

  // Manual Rate & Live Sync with Binance P2P
  document
    .getElementById("form-manual-rate")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      const manualVal = Number(
        document.getElementById("setting-manual-rate").value
      );
      if (manualVal <= 0) return;

      try {
        if (appState.backendMode === "fastapi") {
          const res = await fetch("/api/rate/manual", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rate: manualVal }),
          });
          if (!res.ok) throw new Error("Error aplicando tasa manual.");
        } else {
          appState.rate = manualVal;
          appState.rateSource = "Manual";
          appState.rateUpdatedAt = nowFormatted();
        }
        showToast(`✅ Tasa establecida en VES ${formatNum(manualVal)}`);
        await loadState(appState.selectedWeek);
      } catch (err) {
        showToast(err.message || "Error al fijar tasa.", "error");
      }
    });

  async function triggerLiveRateSync() {
    try {
      showToast("🔄 Sincronizando tasa USDT con Binance P2P...");
      if (appState.backendMode === "fastapi") {
        const res = await fetch("/api/rate/sync", { method: "POST" });
        if (!res.ok) throw new Error("Error sincronizando tasa.");
      } else {
        await fetchLiveRateClient();
      }
      await loadState(appState.selectedWeek);
      showToast(`✅ Tasa actualizada: VES ${formatNum(appState.rate)}`);
    } catch (err) {
      showToast(err.message || "No se pudo sincronizar la tasa.", "error");
    }
  }

  document
    .getElementById("btn-quick-sync-rate")
    .addEventListener("click", triggerLiveRateSync);
  document
    .getElementById("btn-settings-sync-binance")
    .addEventListener("click", triggerLiveRateSync);

  // Initial Load
  loadState();
});
