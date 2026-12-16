(() => {
  'use strict';

  /* ----------------------------- Helpers ----------------------------- */

  const $ = (id) => document.getElementById(id);
  const messagesEl = $('messages');
  const inputEl = $('input');
  const sendBtn = $('sendBtn');
  const sendIcon = $('sendIcon');
  const modelSelect = $('modelSelect');
  const chatListEl = $('chatList');
  const chatSearchEl = $('chatSearch');
  const profileDialog = $('profileDialog');
  const profileForm = $('profileForm');
  const attachBtn = $('attachBtn');
  const fileInput = $('fileInput');
  const composerFiles = $('composerFiles');
  const modeToggle = $('modeToggle');
  const agentHint = $('agentHint');
  const dangerBtn = $('dangerBtn');
  const dangerDialog = $('dangerDialog');
  const dangerLabel = $('dangerLabel');
  const dangerPath = $('dangerPath');
  const unlimitedBtn = $('unlimitedBtn');
  const unlimitedDialog = $('unlimitedDialog');
  const unlimitedLabel = $('unlimitedLabel');
  const unlimitedText = $('unlimitedText');
  const unlimitedNote = $('unlimitedNote');
  const unlimitedConfirm = $('unlimitedConfirm');
  const dataDialog = $('dataDialog');
  const memoryListEl = $('memoryList');
  const taskListEl = $('taskList');

  const LANGS = {
    es: 'Español',
    en: 'English',
    pt: 'Português',
    fr: 'Français',
    it: 'Italiano',
    de: 'Deutsch',
  };

  const COUNTRIES = [
    ['internacional', 'Internacional / Neutro'],
    ['espana', 'España'],
    ['mexico', 'México'],
    ['argentina', 'Argentina'],
    ['colombia', 'Colombia'],
    ['chile', 'Chile'],
    ['peru', 'Perú'],
    ['venezuela', 'Venezuela'],
    ['uruguay', 'Uruguay'],
    ['ecuador', 'Ecuador'],
    ['bolivia', 'Bolivia'],
    ['paraguay', 'Paraguay'],
    ['guatemala', 'Guatemala'],
    ['honduras', 'Honduras'],
    ['elsalvador', 'El Salvador'],
    ['nicaragua', 'Nicaragua'],
    ['costarica', 'Costa Rica'],
    ['panama', 'Panamá'],
    ['republicadominicana', 'República Dominicana'],
    ['puertorico', 'Puerto Rico'],
    ['estadosunidos', 'Estados Unidos'],
    ['reino unido', 'Reino Unido'],
    ['brasil', 'Brasil'],
    ['portugal', 'Portugal'],
    ['francia', 'Francia'],
    ['italia', 'Italia'],
    ['alemania', 'Alemania'],
    ['canada', 'Canadá'],
    ['australia', 'Australia'],
  ];
  const COUNTRY_MAP = Object.fromEntries(COUNTRIES);

  const storage = {
    get(key, fallback = '') {
      try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch { /* almacenamiento no disponible */ }
    },
    getJSON(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch { return fallback; }
    },
    setJSON(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin espacio */ }
    },
  };

  const urlParams = new URLSearchParams(location.search);
  const urlKey = urlParams.get('key') || urlParams.get('k') || '';
  const autoKey = (typeof window.__SHARIA_LOCAL_KEY__ === 'string' ? window.__SHARIA_LOCAL_KEY__ : '') || urlKey;
  const initialKey = autoKey || storage.get('mi-api-key');
  if (autoKey) storage.set('mi-api-key', autoKey);
  if (urlKey) {
    urlParams.delete('key');
    urlParams.delete('k');
    const rest = urlParams.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
  }

  const savedChats = storage.getJSON('mi-api-chats', []);
  const state = {
    key: initialKey,
    model: storage.get('mi-api-model'),
    profile: storage.getJSON('mi-api-profile', null),
    chats: Array.isArray(savedChats)
      ? savedChats.filter((chat) => chat && typeof chat.id === 'string' && Array.isArray(chat.messages))
      : [],
    activeId: storage.get('mi-api-active') || null,
    search: '',
    busy: false,
    controller: null,
    mode: storage.get('mi-api-mode') === 'auto' ? 'auto' : 'confirm',
    attachments: [],
    agent: null,
  };

  const escapeHtml = (text) =>
    String(text).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));

  function newId() {
    return `c_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  function makeTitle(text) {
    const clean = String(text).replace(/\s+/g, ' ').trim();
    if (!clean) return 'Nuevo chat';
    return clean.length > 44 ? `${clean.slice(0, 44)}…` : clean;
  }

  function timeAgo(timestamp) {
    const diff = Date.now() - timestamp;
    if (diff < 60_000) return 'Ahora';
    if (diff < 3_600_000) return `Hace ${Math.floor(diff / 60_000)} min`;
    const date = new Date(timestamp);
    const today = new Date();
    if (date.toDateString() === today.toDateString()) {
      return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    }
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
    return date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  }

  /* --------------------------- Markdown ----------------------------- */

  function renderInline(text) {
    let html = escapeHtml(text);
    html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    html = html.replace(/\n/g, '<br>');
    return html;
  }

  function renderMarkdown(source) {
    const parts = String(source).split('```');
    let html = '';
    parts.forEach((chunk, index) => {
      if (index % 2 === 1) {
        const newline = chunk.indexOf('\n');
        let language = '';
        let code = chunk;
        if (newline > -1) {
          language = chunk.slice(0, newline).trim();
          code = chunk.slice(newline + 1);
        }
        code = code.replace(/\n$/, '');
        html += `<pre data-lang="${escapeHtml(language)}"><code>${escapeHtml(code)}</code></pre>`;
      } else {
        html += renderInline(chunk);
      }
    });
    return html;
  }

  /* ----------------------------- Perfil ----------------------------- */

  function profileSummary() {
    const profile = state.profile || {};
    const language = LANGS[profile.language] ?? 'Español';
    const country = COUNTRY_MAP[profile.country] ?? 'Internacional';
    const slang = profile.slang === 'ninguna'
      ? 'Sin jerga'
      : profile.slang === 'ligera' ? 'Jerga ligera' : 'Jerga natural';
    return [language, country, slang];
  }

  function buildSystemPrompt() {
    const profile = state.profile;
    if (!profile) return '';

    const language = {
      es: 'español', en: 'inglés', pt: 'portugués',
      fr: 'francés', it: 'italiano', de: 'alemán',
    }[profile.language] ?? 'español';

    const parts = [`Responde siempre en ${language}.`];

    if (profile.country && profile.country !== 'internacional') {
      const country = COUNTRY_MAP[profile.country] ?? profile.country;
      parts.push(`Adapta el vocabulario y las referencias culturales a ${country}.`);
    }

    if (profile.slang === 'natural') {
      parts.push('Usa jerga local de forma natural y moderada, sin sonar forzado.');
    } else if (profile.slang === 'ligera') {
      parts.push('Usa como mucho algún modismo ocasional; prioriza la claridad.');
    } else {
      parts.push('Evita la jerga y los modismos; usa un lenguaje claro y estándar.');
    }

    if (profile.tone === 'cercano') {
      parts.push('Usa un tono cercano, cálido y conversacional.');
    } else if (profile.tone === 'profesional') {
      parts.push('Usa un tono profesional, preciso y directo.');
    } else {
      parts.push('Usa un tono neutro y equilibrado.');
    }

    if (profile.name) {
      parts.push(`El usuario se llama ${profile.name}; puedes dirigirte a él por su nombre.`);
    }

    return parts.join(' ');
  }

  function refreshProfileUi() {
    const profile = state.profile;
    const name = (profile?.name || '').trim();
    $('profileName').textContent = name || 'Tu perfil';
    $('profileInitial').textContent = name ? name.charAt(0).toUpperCase() : '✦';
    $('profileMeta').textContent = profile
      ? profileSummary().slice(0, 2).join(' · ')
      : 'Personaliza tu experiencia';
  }

  function populateProfileOptions() {
    const languageSelect = $('pLang');
    languageSelect.innerHTML = '';
    for (const [value, label] of Object.entries(LANGS)) {
      languageSelect.append(new Option(label, value));
    }

    const countrySelect = $('pCountry');
    countrySelect.innerHTML = '';
    for (const [value, label] of COUNTRIES) {
      countrySelect.append(new Option(label, value));
    }
  }

  function showProfileError(message) {
    const box = $('profileError');
    box.textContent = message;
    box.hidden = false;
  }

  function openProfile(firstRun = false) {
    const profile = state.profile || {};
    $('onboardEyebrow').textContent = firstRun ? 'Configuración inicial' : 'Tu perfil';
    $('onboardTitle').textContent = firstRun ? 'Personaliza tu experiencia' : 'Editar tu perfil';
    $('onboardSubtitle').textContent = firstRun
      ? 'Elige cómo quieres que te hable tu IA. Podrás cambiarlo cuando quieras desde tu perfil.'
      : 'Ajusta el idioma, el país y el estilo de tus respuestas.';

    $('pName').value = profile.name ?? '';
    $('pLang').value = profile.language ?? 'es';
    $('pCountry').value = profile.country ?? 'internacional';
    $('pSlang').value = profile.slang ?? 'natural';
    $('pTone').value = profile.tone ?? 'cercano';
    $('pNotify').checked = storage.get('sharia-notify') === '1';
    $('pKey').value = state.key || '';
    $('keyField').hidden = Boolean(state.key);
    $('keyAuto').hidden = !state.key;

    $('profileError').hidden = true;
    $('profileSave').textContent = firstRun ? 'Empezar a chatear' : 'Guardar cambios';
    $('profileCancel').style.display = firstRun ? 'none' : '';
    profileDialog.dataset.mode = firstRun ? 'onboarding' : 'edit';
    profileDialog.showModal();
  }

  /* ----------------------------- Modelos ---------------------------- */

  function applyModelList(data) {
    const models = data.data ?? [];
    state.models = models;
    modelSelect.innerHTML = '';
    for (const model of models) {
      optionFor(modelSelect, model.id, model.id);
    }
    const wanted = uiCurrent.assistant.model;
    const preferred = models.some((model) => model.id === wanted)
      ? wanted
      : (models.some((model) => model.id === state.model)
        ? state.model
        : (models.some((model) => model.id === data.default) ? data.default : (models[0]?.id ?? '')));
    modelSelect.value = preferred;
    state.model = preferred;
    fillModelSelect(wanted || '');
  }

  function optionFor(select, value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.append(option);
    return option;
  }

  async function loadModels() {
    if (!state.key) return;
    try {
      const response = await fetch('/v1/models', { headers: { 'x-api-key': state.key } });
      if (!response.ok) {
        if (response.status === 401) {
          openProfile(false);
          $('keyAuto').hidden = true;
          $('keyField').hidden = false;
          $('pKey').value = '';
          $('pKey').focus();
        }
        throw new Error('No se pudieron cargar los modelos.');
      }
      applyModelList(await response.json());
    } catch {
      toast('No se pudieron cargar los modelos');
    }
  }

  /* ------------------------------ Uso ------------------------------- */

  async function refreshUsage() {
    if (!state.key) return;
    const badge = $('usageBadge');
    try {
      const response = await fetch('/v1/usage', { headers: { 'x-api-key': state.key } });
      if (!response.ok) throw new Error('sin respuesta');
      const usage = await response.json();
      const percent = usage.limit
        ? Math.max(0, Math.min(100, (usage.remaining / usage.limit) * 100))
        : 0;
      $('usageFill').style.width = `${percent}%`;
      $('usageText').textContent = `${usage.remaining}/${usage.limit}`;
      badge.classList.toggle('low', percent <= 15);
      badge.title = `Límite: ${usage.limit} peticiones por minuto · se renueva en ${usage.resetsInSeconds} s`;
    } catch {
      $('usageText').textContent = '—';
      badge.title = 'Sin conexión con el servidor';
    }
  }

  /* --------------------------- Conversaciones ----------------------- */

  function getActiveChat() {
    return state.chats.find((chat) => chat.id === state.activeId) ?? null;
  }

  function saveChats() {
    if (state.chats.length > 50) state.chats.length = 50;
    for (const chat of state.chats) {
      if (chat.messages.length > 200) chat.messages = chat.messages.slice(-200);
    }
    storage.setJSON('mi-api-chats', state.chats);
  }

  /* ---------------------- Copia de conversaciones -------------------- */

  function exportChats() {
    const payload = {
      app: 'SharIA',
      type: 'chats',
      version: 1,
      exportedAt: new Date().toISOString(),
      chats: state.chats,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sharia-chats-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Copia descargada: ${state.chats.length} chat${state.chats.length === 1 ? '' : 's'}`);
  }

  function normalizeImportedChat(chat) {
    if (!chat || typeof chat.id !== 'string' || !Array.isArray(chat.messages)) return null;
    const messages = chat.messages
      .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
      .map((message) => ({
        role: message.role,
        content: message.content,
        ...(typeof message.meta === 'string' ? { meta: message.meta } : {}),
        ...(Array.isArray(message.tools) ? { tools: message.tools } : {}),
        ...(Number.isFinite(message.at) ? { at: message.at } : {}),
      }));
    if (!messages.length) return null;
    const now = Date.now();
    return {
      id: chat.id,
      title: typeof chat.title === 'string' && chat.title.trim() ? chat.title.trim().slice(0, 120) : 'Chat importado',
      createdAt: Number.isFinite(chat.createdAt) ? chat.createdAt : now,
      updatedAt: Number.isFinite(chat.updatedAt) ? chat.updatedAt : now,
      messages,
    };
  }

  async function importChatsFile(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      toast('Ese archivo no es un JSON válido');
      return;
    }
    const list = Array.isArray(data) ? data : Array.isArray(data?.chats) ? data.chats : [];
    const chats = list.map(normalizeImportedChat).filter(Boolean);
    if (!chats.length) {
      toast('No hay conversaciones válidas en ese archivo');
      return;
    }
    const confirmed = window.confirm(
      `Voy a importar ${chats.length} chat${chats.length === 1 ? '' : 's'}.\n\n` +
      'Se combinan con los actuales. Si un chat tiene el mismo identificador, se reemplaza.\n\n¿Continuar?',
    );
    if (!confirmed) return;

    let added = 0;
    let replaced = 0;
    for (const chat of chats) {
      const index = state.chats.findIndex((item) => item.id === chat.id);
      if (index >= 0) {
        state.chats[index] = chat;
        replaced += 1;
      } else {
        state.chats.push(chat);
        added += 1;
      }
    }
    state.chats.sort((a, b) => b.updatedAt - a.updatedAt);
    saveChats();
    renderChatList();
    renderThread();
    toast(`Importados: ${added} nuevos, ${replaced} actualizados`);
  }

  function createChat(firstText) {
    const now = Date.now();
    const chat = {
      id: newId(),
      title: makeTitle(firstText),
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    state.chats.unshift(chat);
    state.activeId = chat.id;
    storage.set('mi-api-active', chat.id);
    saveChats();
    renderChatList();
    return chat;
  }

  function openChat(id) {
    if (!state.chats.some((chat) => chat.id === id)) return;
    state.controller?.abort();
    state.activeId = id;
    storage.set('mi-api-active', id);
    renderThread();
    renderChatList();
    closeSidebarOnMobile();
  }

  function deleteChat(id) {
    const index = state.chats.findIndex((chat) => chat.id === id);
    if (index < 0) return;
    const wasActive = state.activeId === id;
    const [removed] = state.chats.splice(index, 1);
    if (wasActive) {
      state.activeId = null;
      storage.set('mi-api-active', '');
    }
    saveChats();
    renderChatList();
    if (wasActive) renderThread();

    toast('Chat eliminado', 'Deshacer', () => {
      state.chats.splice(Math.min(index, state.chats.length), 0, removed);
      if (wasActive) {
        state.activeId = removed.id;
        storage.set('mi-api-active', removed.id);
      }
      saveChats();
      renderChatList();
      if (wasActive) renderThread();
    });
  }

  function renderChatList() {
    const query = state.search.trim().toLowerCase();
    const chats = [...state.chats]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((chat) => {
        if (!query) return true;
        if (chat.title.toLowerCase().includes(query)) return true;
        return chat.messages.some((message) => String(message.content || '').toLowerCase().includes(query));
      });

    chatListEl.innerHTML = '';
    $('chatCount').textContent = String(chats.length);

    if (!chats.length) {
      const empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.textContent = query ? 'Sin resultados.' : 'Aún no hay conversaciones. Empieza con un mensaje.';
      chatListEl.append(empty);
      return;
    }

    for (const chat of chats) {
      const item = document.createElement('div');
      item.className = `chat-item${chat.id === state.activeId ? ' active' : ''}`;

      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.className = 'chat-open';

      const title = document.createElement('span');
      title.className = 'chat-title';
      title.textContent = chat.title;

      const time = document.createElement('span');
      time.className = 'chat-time';
      time.textContent = timeAgo(chat.updatedAt);

      openButton.append(title, time);
      openButton.addEventListener('click', () => openChat(chat.id));

      const delButton = document.createElement('button');
      delButton.type = 'button';
      delButton.className = 'chat-del';
      delButton.textContent = '×';
      delButton.title = 'Eliminar chat';
      delButton.setAttribute('aria-label', `Eliminar ${chat.title}`);
      delButton.addEventListener('click', (event) => {
        event.stopPropagation();
        deleteChat(chat.id);
      });

      item.append(openButton, delButton);
      chatListEl.append(item);
    }
  }

  /* ----------------------------- Thread ----------------------------- */

  function buildWelcome() {
    const profile = state.profile;
    const name = (profile?.name || '').trim();
    const summary = profileSummary();
    const suggestions = [
      { num: '01', text: 'Crea una web contador', prompt: 'Crea en mi carpeta un proyecto web de una sola página (index.html) con un contador que funcione, y ábrelo para verlo.' },
      { num: '02', text: 'Programa y pruébalo', prompt: 'Escribe un script en Node que genere la tabla del 7 y ejecútalo para comprobar que funciona.' },
      { num: '03', text: 'Revisa mi carpeta', prompt: 'Revisa mi carpeta de trabajo y hazme un resumen de lo que hay dentro.' },
    ];

    const wrapper = document.createElement('div');
    wrapper.className = 'welcome';
    wrapper.id = 'welcome';
    wrapper.innerHTML = `
      <div class="welcome-mark" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="eyebrow">Sesión local</div>
      <h1>${name ? `Hola, ${escapeHtml(name)}` : escapeHtml(uiCurrent.identity.welcome)}</h1>
      <p>Pregunta, escribe código o pide que trabaje en tu PC. Puede crear archivos, ejecutar comandos y comprobar que todo funciona.</p>
      <div class="welcome-profile">
        <span>${escapeHtml(summary[0])}</span><i>·</i>
        <span>${escapeHtml(summary[1])}</span><i>·</i>
        <span>${escapeHtml(summary[2])}</span>
        <button type="button" class="link-btn" id="welcomeEdit">Cambiar</button>
      </div>
      <div class="suggestions">
        ${suggestions.map((item) => `
          <button type="button" class="suggestion" data-prompt="${escapeHtml(item.prompt)}">
            <span class="num">${item.num}</span>
            <span class="t">${escapeHtml(item.text)}</span>
          </button>`).join('')}
      </div>`;

    wrapper.querySelector('#welcomeEdit').addEventListener('click', () => openProfile(false));
    paintMark(wrapper.querySelector('.welcome-mark'), uiCurrent.identity.logo, '<i></i><i></i><i></i>');
    return wrapper;
  }

  function bindSuggestions() {
    messagesEl.querySelectorAll('.suggestion').forEach((button) => {
      button.addEventListener('click', () => send(button.dataset.prompt));
    });
  }

  function renderThread() {
    const chat = getActiveChat();
    state.controller?.abort();
    messagesEl.innerHTML = '';

    if (!chat || chat.messages.length === 0) {
      messagesEl.append(buildWelcome());
      bindSuggestions();
      document.title = uiCurrent.identity.name;
    } else {
      for (const message of chat.messages) {
        if (message.role !== 'user' && message.role !== 'assistant') continue;
        addMessage(message.role, message.content || '', {
          meta: message.meta || '',
          animate: false,
          attachments: Array.isArray(message.attachments) ? message.attachments : [],
          tools: Array.isArray(message.tools) ? message.tools : [],
        });
      }
      document.title = `${chat.title} · ${uiCurrent.identity.name}`;
    }

    scrollToBottom(true);
  }

  function addMessage(role, text = '', { meta = '', animate = true, attachments = [], tools = [] } = {}) {
    $('welcome')?.remove();
    const message = document.createElement('div');
    message.className = `msg ${role}`;
    if (!animate) message.style.animation = 'none';

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    paintMark(avatar, uiCurrent.identity.avatar, 'IA');

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (text) bubble.innerHTML = renderMarkdown(text);
    else bubble.innerHTML = '<span class="thinking"><i></i><i></i><i></i></span>';

    if (role === 'user' && attachments.length) {
      const files = document.createElement('div');
      files.className = 'bubble-files';
      for (const name of attachments) {
        const chip = document.createElement('span');
        chip.className = 'file-chip';
        chip.textContent = name;
        files.append(chip);
      }
      bubble.append(files);
    }

    message.append(avatar, bubble);
    messagesEl.append(message);

    if (role === 'assistant' && text) {
      appendToolHistory(bubble, tools);
      appendMessageFooter(bubble, text, meta);
    }
    scrollToBottom(true);
    return { message, bubble };
  }

  function appendMessageFooter(bubble, text, meta) {
    const row = document.createElement('div');
    row.className = 'meta';

    if (meta) {
      const label = document.createElement('span');
      label.textContent = meta;
      row.append(label);
    }

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'copy';
    copy.textContent = 'Copiar';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'Copiado';
      } catch {
        copy.textContent = 'No se pudo';
      }
      setTimeout(() => { copy.textContent = 'Copiar'; }, 1600);
    });
    row.append(copy);
    bubble.append(row);
  }

  function scrollToBottom(force = false) {
    const distance = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
    if (force || distance < 180) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function errorBox(message, { retryKey = false } = {}) {
    const box = document.createElement('div');
    box.className = 'error-box';
    box.textContent = message;
    if (retryKey) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Revisar clave';
      button.addEventListener('click', () => openProfile(false));
      box.append(button);
    }
    return box;
  }

  /* --------------------------- Agente ------------------------------- */

  function formatSize(bytes) {
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Number(bytes) || 0;
    let index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index += 1;
    }
    return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }

  function updateModeUi() {
    const auto = state.mode === 'auto';
    const unlimited = state.mode === 'unlimited';
    const danger = auto || unlimited;
    modeToggle.classList.toggle('auto', danger);
    $('modeLabel').textContent = unlimited ? 'Sin límites' : auto ? 'Auto' : 'Preguntar';
    modeToggle.title = unlimited
      ? 'Sin límites activo: hace absolutamente todo sin pedir permiso'
      : auto
        ? 'Modo peligroso activo: ejecuta sin pedir permiso dentro de su carpeta'
        : 'Modo seguro: la IA te pide permiso antes de cada acción';
    modeToggle.setAttribute('aria-pressed', danger ? 'true' : 'false');

    dangerBtn.classList.toggle('on', auto);
    dangerBtn.setAttribute('aria-pressed', auto ? 'true' : 'false');
    dangerLabel.textContent = auto ? 'Peligroso · ON' : 'Modo peligroso';
    dangerBtn.title = auto
      ? 'Modo peligroso activo: ejecuta sin preguntar. Pulsa para volver a pedir permiso.'
      : 'Activar modo peligroso: ejecuta sin pedir permiso dentro de su carpeta';

    unlimitedBtn.classList.toggle('on', unlimited);
    unlimitedBtn.setAttribute('aria-pressed', unlimited ? 'true' : 'false');
    unlimitedLabel.textContent = unlimited ? 'SIN LÍMITES · ON' : 'Sin límites';
    unlimitedBtn.title = unlimited
      ? 'Sin límites activo: puede hacer absolutamente todo. Pulsa para volver al modo seguro.'
      : 'Activar Sin límites: tres confirmaciones y la IA podrá hacer absolutamente todo, incluido reescribir su código';

    document.body.classList.toggle('danger-mode', danger);
    document.body.classList.toggle('unlimited-mode', unlimited);
    $('auditBtn').hidden = !unlimited;
  }

  let dangerAccepted = false;

  function requestDanger() {
    if (state.mode !== 'confirm') {
      setMode('confirm');
      return;
    }
    if (dangerAccepted) {
      setMode('auto');
      return;
    }
    dangerPath.textContent = state.agent?.workdir || 'tu carpeta IA';
    dangerDialog.showModal();
  }

  /* Sin límites: tres confirmaciones seguidas, cada una más explícita. */
  const UNLIMITED_STEPS = [
    {
      title: 'Sin límites',
      text: 'La IA podrá hacer <b>absolutamente todo</b> en este equipo sin pedirte permiso: leer, modificar y borrar cualquier archivo, ejecutar cualquier comando, tocar Windows o el registro y <b>reescribir su propio código</b>.',
      note: 'No hay botón de deshacer. Si algo se rompe, tendrás que arreglarlo tú. ¿Seguro?',
      button: 'Seguro',
    },
    {
      title: '¿De verdad estás seguro?',
      text: 'Esto <b>anula todas las protecciones</b>: ni avisos, ni bloqueos, ni confirmaciones. La IA podrá apagar el equipo, borrar carpetas del sistema o cambiar su propio código cuando se lo ordenes.',
      note: 'Una orden mal entendida puede dejar el PC sin arrancar. Esta vez va en serio.',
      button: 'Sí, seguro',
    },
    {
      title: '¿En serio estás seguro?',
      text: 'Última confirmación. Al pulsar el botón, el modo <b>Sin límites</b> se activa y la IA obedecerá <b>todo</b> lo que le pidas, sin importar el riesgo.',
      note: 'Puedes desactivarlo en cualquier momento volviendo a pulsar «Sin límites», cerrando la app o recargando la página. Se apaga solo tras 15 minutos sin enviar mensajes.',
      button: 'Sí, en serio',
    },
  ];

  let unlimitedStep = 0;

  /* Sin límites se apaga solo si pasan 15 minutos sin enviar mensajes. */
  const UNLIMITED_IDLE_MS = 15 * 60 * 1000;
  let unlimitedTimer = null;

  function armUnlimitedTimer() {
    if (unlimitedTimer) clearTimeout(unlimitedTimer);
    unlimitedTimer = null;
    if (state.mode !== 'unlimited') return;
    unlimitedTimer = setTimeout(() => {
      if (state.mode !== 'unlimited') return;
      setMode('confirm', { notify: false });
      toast('Sin límites desactivado por inactividad (15 minutos).');
    }, UNLIMITED_IDLE_MS);
  }

  function paintUnlimitedStep() {
    const step = UNLIMITED_STEPS[unlimitedStep];
    $('unlimitedTitle').textContent = step.title;
    unlimitedText.innerHTML = step.text;
    unlimitedNote.textContent = step.note;
    unlimitedConfirm.textContent = step.button;
  }

  function requestUnlimited() {
    if (state.mode === 'unlimited') {
      setMode('confirm');
      return;
    }
    unlimitedStep = 0;
    paintUnlimitedStep();
    unlimitedDialog.showModal();
  }

  function advanceUnlimited() {
    if (unlimitedStep < UNLIMITED_STEPS.length - 1) {
      unlimitedStep += 1;
      paintUnlimitedStep();
      return;
    }
    unlimitedDialog.close();
    setMode('unlimited');
  }

  async function openAudit() {
    const box = $('auditList');
    box.textContent = 'Cargando…';
    $('auditDialog').showModal();
    try {
      const response = await fetch('/v1/audit', { headers: { 'x-api-key': state.key } });
      if (!response.ok) throw new Error(`Error HTTP ${response.status}`);
      const data = await response.json();
      const entries = Array.isArray(data.entries) ? data.entries : [];
      if (!entries.length) {
        box.textContent = 'Todavía no hay acciones registradas en modo Sin límites.';
        return;
      }
      box.textContent = entries
        .slice()
        .reverse()
        .map((entry) => {
          const when = entry.t ? new Date(entry.t).toLocaleString() : '(sin fecha)';
          const ok = entry.ok === false ? 'ERROR' : 'OK';
          const args = entry.args && Object.keys(entry.args).length ? ` · ${JSON.stringify(entry.args)}` : '';
          return `${when} · ${entry.tool || 'herramienta'} · ${ok} · ${entry.ms ?? 0} ms${args}`;
        })
        .join('\n\n');
    } catch (error) {
      box.textContent = `No pude cargar el registro: ${error.message}`;
    }
  }

  function setMode(mode, { notify = true } = {}) {
    const next = mode === 'auto' || mode === 'unlimited' ? mode : 'confirm';
    state.mode = next;
    // Sin límites no se guarda: al recargar o reiniciar vuelve el modo seguro.
    storage.set('mi-api-mode', next === 'unlimited' ? 'confirm' : next);
    updateModeUi();
    armUnlimitedTimer();
    if (!notify) return;
    toast(
      next === 'unlimited'
        ? 'Sin límites activo: hará todo sin pedir permiso'
        : next === 'auto'
          ? 'Modo peligroso: ejecutará sin pedir permiso'
          : 'Modo seguro: te pedirá permiso en cada acción',
    );
  }

  async function loadAgentInfo() {
    if (!state.key) return;
    try {
      const response = await fetch('/v1/agent', { headers: { 'x-api-key': state.key } });
      if (!response.ok) return;
      const info = await response.json();
      state.agent = info;
      if (info.workdir) dangerPath.textContent = info.workdir;
      if (info.enabled) {
        agentHint.textContent = `Agente · ${info.workdir}`;
        agentHint.title = `La IA solo puede leer y escribir dentro de ${info.workdir}`;
      } else {
        agentHint.textContent = 'Chat simple (agente desactivado)';
      }
    } catch {
      /* sin conexión: se mantiene el texto por defecto */
    }
  }

  function renderAttachments() {
    composerFiles.innerHTML = '';
    if (!state.attachments.length) {
      composerFiles.hidden = true;
      return;
    }
    composerFiles.hidden = false;
    for (const item of state.attachments) {
      const chip = document.createElement('span');
      chip.className = 'file-chip';

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = item.name;
      name.title = item.name;

      const size = document.createElement('span');
      size.className = 'size';
      size.textContent = item.uploading ? 'subiendo…' : formatSize(item.size);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = 'Quitar';
      remove.setAttribute('aria-label', `Quitar ${item.name}`);
      remove.addEventListener('click', () => {
        state.attachments = state.attachments.filter((entry) => entry.id !== item.id);
        renderAttachments();
      });

      chip.append(name, size, remove);
      composerFiles.append(chip);
    }
  }

  function clearAttachments() {
    state.attachments = [];
    renderAttachments();
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      reader.readAsDataURL(file);
    });
  }

  async function addFiles(fileList) {
    const files = [...fileList].filter(Boolean);
    if (!files.length) return;
    if (!state.key) {
      openProfile(false);
      return;
    }

    for (const file of files) {
      if (state.attachments.length >= 6) {
        toast('Máximo 6 archivos por mensaje');
        break;
      }
      if (file.size > 25 * 1024 * 1024) {
        toast(`${file.name} supera los 25 MB`);
        continue;
      }

      const chip = {
        id: newId(),
        name: file.name,
        size: file.size,
        path: null,
        uploading: true,
      };
      state.attachments.push(chip);
      renderAttachments();

      try {
        const data = await fileToBase64(file);
        const response = await fetch('/v1/files', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': state.key },
          body: JSON.stringify({ name: file.name, mime: file.type, data }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error?.message ?? 'No se pudo subir el archivo.');
        chip.path = result.path;
        chip.size = result.size;
      } catch (error) {
        state.attachments = state.attachments.filter((entry) => entry.id !== chip.id);
        toast(error.message);
      } finally {
        chip.uploading = false;
        renderAttachments();
      }
    }
  }

  function mediaSource(item) {
    if (!item) return '';
    if (item.data) return `data:${item.mimeType || 'application/octet-stream'};base64,${item.data}`;
    const rel = String(item.path ?? '').replace(/^media[\\/]/i, '');
    if (!rel) return '';
    return `/media/${rel.split(/[\\/]/).filter(Boolean).map(encodeURIComponent).join('/')}`;
  }

  function appendMediaCard(container, item) {
    const src = mediaSource(item);
    if (!src) return;
    const card = document.createElement('div');
    card.className = 'media-card';
    const labelText = item.label || (item.kind === 'video' ? 'Vídeo' : item.kind === 'audio' ? 'Audio' : 'Imagen');

    if (item.kind === 'image') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'media-open';
      button.title = 'Ampliar imagen';
      button.setAttribute('aria-label', 'Ampliar imagen generada');
      const img = document.createElement('img');
      img.src = src;
      img.alt = labelText;
      img.loading = 'lazy';
      button.append(img);
      button.addEventListener('click', () => {
        $('shotImage').src = src;
        $('shotDialog').showModal();
      });
      card.append(button);
    } else if (item.kind === 'audio') {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = src;
      card.append(audio);
    } else if (item.kind === 'video') {
      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = src;
      card.append(video);
    } else {
      return;
    }

    const label = document.createElement('span');
    label.className = 'media-label';
    label.textContent = labelText;
    if (item.path) {
      const link = document.createElement('a');
      link.href = src;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = ' · abrir';
      label.append(link);
    }
    card.append(label);
    container.append(card);
  }

  function addToolRow(payload) {
    const row = document.createElement('div');
    row.className = 'tool-row';
    row.dataset.toolId = payload.id;

    const stateEl = document.createElement('span');
    stateEl.className = 'tool-state';
    stateEl.dataset.state = 'pending';
    stateEl.textContent = '•';

    const label = document.createElement('span');
    label.className = 'tool-label';
    label.textContent = payload.summary;
    label.title = payload.summary;

    const risk = document.createElement('span');
    risk.className = 'tool-risk';
    risk.textContent = payload.risk === 'high' ? 'alto' : payload.risk === 'medium' ? 'cambio' : 'lectura';

    row.append(stateEl, label, risk);
    messagesEl.append(row);
    scrollToBottom(true);
    return row;
  }

  function updateToolRow(payload) {
    const row = messagesEl.querySelector(`[data-tool-id="${payload.id}"]`);
    if (!row) return;
    const stateEl = row.querySelector('[data-state]');
    if (stateEl) {
      stateEl.textContent = payload.ok ? '✓' : '✗';
      stateEl.dataset.state = payload.ok ? 'ok' : 'bad';
    }
    row.classList.add(payload.ok ? 'ok' : 'bad');
    if (payload.image) {
      const shot = document.createElement('div');
      shot.className = 'tool-shot';
      const button = document.createElement('button');
      button.type = 'button';
      button.title = 'Ampliar la captura';
      button.setAttribute('aria-label', 'Ampliar la captura de pantalla');

      const img = document.createElement('img');
      img.src = payload.image;
      img.alt = 'Captura de la pantalla vista por el agente';
      img.loading = 'lazy';

      const label = document.createElement('span');
      label.className = 'shot-label';
      label.textContent = 'Captura de pantalla · clic para ampliar';

      button.append(img, label);
      button.addEventListener('click', () => {
        $('shotImage').src = payload.image;
        $('shotDialog').showModal();
      });
      shot.append(button);
      row.append(shot);
    }
    const media = Array.isArray(payload.media) ? payload.media : [];
    if (media.length) {
      const gallery = document.createElement('div');
      gallery.className = 'tool-media';
      for (const item of media) {
        // La captura ya se muestra arriba; no la dupliques.
        if (payload.image && item?.kind === 'image') continue;
        appendMediaCard(gallery, item);
      }
      if (gallery.childElementCount) row.append(gallery);
    }
    if (payload.output) {
      const details = document.createElement('details');
      details.className = 'tool-output';
      const summary = document.createElement('summary');
      summary.textContent = 'Ver salida';
      const pre = document.createElement('pre');
      pre.textContent = payload.output;
      details.append(summary, pre);
      row.append(details);
    }
    scrollToBottom();
  }

  function addApprovalCard(approval) {
    if (approval.resolved) {
      const existing = messagesEl.querySelector(`[data-approval-id="${approval.id}"]`);
      if (existing && existing.dataset.done !== '1') {
        existing.dataset.done = '1';
        existing.classList.add('resolved');
        existing.querySelector('.approval-actions')?.remove();
        const status = existing.querySelector('.approval-status');
        if (status) {
          status.hidden = false;
          status.textContent = approval.resolved === 'timeout' ? 'Sin respuesta' : 'Denegado';
        }
      }
      return;
    }

    const danger = approval.danger ?? {};
    const level = danger.level ?? approval.risk ?? 'medium';
    const isCritical = level === 'critical';
    const isHigh = level === 'high';
    const reasons = Array.isArray(danger.reasons) ? danger.reasons : [];
    const confirmWord = String(danger.word || 'CONFIRMO').toUpperCase();
    const riskLabel = { critical: 'MUY PELIGROSO', high: 'peligroso', medium: 'cambio', low: 'lectura' }[level] ?? 'cambio';

    const card = document.createElement('div');
    card.className = `approval${isCritical ? ' critical' : isHigh ? ' high' : ''}`;
    card.dataset.approvalId = approval.id;

    const reasonsHtml = reasons.length
      ? `<div class="approval-danger">
          <b>${isCritical ? 'Esto puede dañar el equipo' : 'Aviso'}</b>
          <ul>${reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}</ul>
        </div>`
      : '';

    const confirmHtml = isCritical
      ? `<label class="approval-confirm">
          <span>Escribe <b>${escapeHtml(confirmWord)}</b> para autorizar:</span>
          <input type="text" autocomplete="off" spellcheck="false" data-confirm />
        </label>`
      : '';

    card.innerHTML = `
      <div class="approval-head">
        <span class="approval-dot" aria-hidden="true"></span>
        <b>${isCritical ? 'Confirmación obligatoria' : 'Permiso requerido'}</b>
        <span class="approval-risk ${escapeHtml(level)}">${escapeHtml(riskLabel)}</span>
      </div>
      <div class="approval-summary">${escapeHtml(approval.summary)}</div>
      ${isCritical ? '<p class="approval-question">¿Estás seguro de que quieres realizar esta acción?</p>' : ''}
      ${reasonsHtml}
      ${confirmHtml}
      <div class="approval-actions">
        <button type="button" class="btn tiny primary" data-allow ${isCritical ? 'disabled' : ''}>${isCritical ? 'Ejecutar de todos modos' : isHigh ? 'Sí, hacerlo' : 'Permitir'}</button>
        <button type="button" class="btn tiny" data-deny>Denegar</button>
        ${isHigh || isCritical ? '' : '<button type="button" class="link-btn" data-always>Permitir siempre</button>'}
      </div>
      <div class="approval-status" hidden></div>`;

    let sending = false;
    const decide = async (decision, always = false) => {
      if (sending || card.dataset.done === '1') return;
      if (decision === 'allow' && isCritical) {
        const typed = card.querySelector('[data-confirm]')?.value?.trim().toUpperCase() ?? '';
        if (typed !== confirmWord) return;
      }
      sending = true;
      card.dataset.done = '1';
      const typedConfirm = card.querySelector('[data-confirm]')?.value?.trim() ?? '';
      card.querySelector('.approval-actions')?.remove();
      const status = card.querySelector('.approval-status');
      status.hidden = false;
      status.textContent = decision === 'allow' ? 'Permitido · ejecutando…' : 'Denegado';

      if (always) setMode('auto', { notify: true });

      try {
        const response = await fetch('/v1/agent/approve', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': state.key },
          body: JSON.stringify({ id: approval.id, decision, confirm: typedConfirm }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          status.textContent = data?.error?.message ?? data?.message ?? 'No se pudo autorizar';
          card.dataset.done = '0';
          sending = false;
        }
      } catch {
        status.textContent = 'No se pudo enviar la decisión';
        card.dataset.done = '0';
        sending = false;
      }
    };

    const allowButton = card.querySelector('[data-allow]');
    const confirmInput = card.querySelector('[data-confirm]');
    if (confirmInput) {
      const sync = () => {
        allowButton.disabled = confirmInput.value.trim().toUpperCase() !== confirmWord;
      };
      confirmInput.addEventListener('input', sync);
      confirmInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !allowButton.disabled) decide('allow');
      });
      sync();
    }

    allowButton.addEventListener('click', () => decide('allow'));
    card.querySelector('[data-deny]').addEventListener('click', () => decide('deny'));
    card.querySelector('[data-always]')?.addEventListener('click', () => decide('allow', true));

    messagesEl.append(card);
    scrollToBottom(true);
  }

  function addNoteRow(text) {
    const row = document.createElement('div');
    row.className = 'note-row';
    row.textContent = text;
    messagesEl.append(row);
    scrollToBottom(true);
  }

  function appendToolHistory(bubble, tools) {
    if (!tools?.length) return;
    const details = document.createElement('details');
    details.className = 'tool-history';
    const summary = document.createElement('summary');
    summary.textContent = `${tools.length === 1 ? '1 acción ejecutada' : `${tools.length} acciones ejecutadas`}`;
    details.append(summary);

    const list = document.createElement('div');
    list.className = 'tool-history-list';
    for (const item of tools) {
      const row = document.createElement('div');
      row.className = `tool-history-row${item.ok === false ? ' bad' : ''}`;
      row.textContent = `${item.ok === false ? '✗' : '✓'} ${item.summary}`;
      list.append(row);
    }
    details.append(list);
    bubble.append(details);

    const gallery = document.createElement('div');
    gallery.className = 'tool-media';
    for (const item of tools) {
      for (const media of Array.isArray(item.media) ? item.media : []) {
        appendMediaCard(gallery, media);
      }
    }
    if (gallery.childElementCount) bubble.append(gallery);
  }

  /* ------------------------------ Enviar ---------------------------- */

  async function send(rawText) {
    if (state.mode === 'unlimited') armUnlimitedTimer();
    const userText = String(rawText ?? '').trim();
    if (state.busy) return;

    if (!state.profile || !state.key) {
      openProfile(!state.profile);
      return;
    }

    if (state.attachments.some((item) => item.uploading)) {
      toast('Espera a que terminen de subirse los archivos');
      return;
    }

    const attached = state.attachments.filter((item) => item.path);
    if (!userText && attached.length === 0) return;

    let chat = getActiveChat();
    const titleSeed = userText || attached[0]?.name || 'Archivo';
    if (!chat) chat = createChat(titleSeed);
    if (chat.messages.length === 0) chat.title = makeTitle(titleSeed);

    chat.messages.push({
      role: 'user',
      content: userText || '(archivo adjunto)',
      attachments: attached.map((item) => item.name),
      at: Date.now(),
    });
    chat.updatedAt = Date.now();
    saveChats();
    renderChatList();

    inputEl.value = '';
    autoResize();
    clearAttachments();
    addMessage('user', userText || '(archivo adjunto)', { attachments: attached.map((item) => item.name) });

    const startedAt = performance.now();
    let answer = '';
    let segment = '';
    let activity = [];
    let resolvedModel = null;
    let fast = false;
    let finishReason = null;
    let usage = null;
    let workdir = null;

    state.busy = true;
    state.controller = new AbortController();
    updateSendButton();

    let current = addMessage('assistant');
    let bubble = current.bubble;
    let messageNode = current.message;
    let lastBubble = null;

    const ensureBubble = () => {
      if (!bubble) {
        current = addMessage('assistant');
        bubble = current.bubble;
        messageNode = current.message;
        segment = '';
      }
      return bubble;
    };

    const closeSegment = () => {
      if (bubble) {
        if (segment) {
          bubble.innerHTML = renderMarkdown(segment);
          lastBubble = bubble;
        } else {
          messageNode?.remove();
        }
      }
      bubble = null;
      messageNode = null;
      segment = '';
    };

    try {
      const history = chat.messages
        .filter((message) => message.role === 'user' || message.role === 'assistant')
        .map((message) => ({ role: message.role, content: message.content }));

      const useAgent = state.agent?.enabled !== false;
      const body = {
        model: modelSelect.value || uiCurrent.assistant.model || state.model,
        messages: history,
        stream: true,
        system: buildSystemPrompt(),
      };
      if (Number.isFinite(uiCurrent.assistant.temperature)) {
        body.temperature = uiCurrent.assistant.temperature;
      }
      if (uiCurrent.assistant.maxTokens > 0) {
        body.maxTokens = uiCurrent.assistant.maxTokens;
      }
      if (useAgent) {
        body.mode = state.mode;
        body.attachments = attached.map((item) => ({ path: item.path }));
      }

      const response = await fetch(useAgent ? '/v1/agent' : '/v1/chat', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': state.key,
          'x-sharia-ui': '1',
        },
        body: JSON.stringify(body),
        signal: state.controller.signal,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const error = new Error(data.error?.message ?? `Error HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');

        let index;
        while ((index = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);

          let eventName = 'message';
          const dataLines = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }

          const raw = dataLines.join('\n');
          if (!raw || raw === '[DONE]') continue;

          let payload;
          try { payload = JSON.parse(raw); } catch { continue; }

          if (eventName === 'error' || payload.error) {
            throw new Error(payload.error?.message ?? 'Error durante la transmisión.');
          }

          if (payload.type === 'start') {
            resolvedModel = payload.model ?? resolvedModel;
            fast = payload.fast === true || fast;
            if (payload.workdir) workdir = payload.workdir;
          } else if (payload.type === 'delta') {
            answer += payload.text;
            const target = ensureBubble();
            segment += payload.text;
            target.innerHTML = renderMarkdown(segment) + '<span class="cursor"></span>';
            scrollToBottom();
          } else if (payload.type === 'tool') {
            if (payload.phase === 'start') {
              closeSegment();
              addToolRow(payload);
            } else if (payload.phase === 'result') {
              updateToolRow(payload);
            }
          } else if (payload.type === 'approval') {
            addApprovalCard(payload.approval);
          } else if (payload.type === 'note') {
            addNoteRow(payload.text);
          } else if (payload.type === 'done') {
            finishReason = payload.finishReason;
            usage = payload.usage;
            resolvedModel = payload.model ?? resolvedModel;
            fast = payload.fast === true || fast;
            if (Array.isArray(payload.activity)) activity = payload.activity;
          }
        }
      }

      closeSegment();

      if (!answer) {
        const created = addMessage('assistant');
        const fallback = activity.length ? '✅ Listo.' : '(sin respuesta)';
        answer = fallback;
        created.bubble.innerHTML = renderMarkdown(fallback);
        lastBubble = created.bubble;
      }

      const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
      const tokens = usage?.completionTokens ? ` · ${usage.completionTokens} tokens` : '';
      const finish = finishReason && finishReason !== 'STOP' ? ` · ${finishReason}` : '';
      const actions = activity.length
        ? ` · ${activity.length === 1 ? '1 acción' : `${activity.length} acciones`}`
        : '';
      const meta = `${fast ? 'Rápido · ' : ''}${seconds}s${tokens}${finish}${actions} · ${resolvedModel ?? modelSelect.value}`;
      if (lastBubble) appendMessageFooter(lastBubble, answer, meta);

      chat.messages.push({
        role: 'assistant',
        content: answer,
        meta,
        tools: activity,
        at: Date.now(),
      });
      chat.updatedAt = Date.now();
      saveChats();
      renderChatList();
      refreshUsage();
      notifyDone(answer);
      speakText(answer);
      if (uiCurrent.assistant.sound) playDoneSound();

      if (workdir && state.agent) {
        agentHint.textContent = `Agente · ${workdir}`;
        agentHint.title = `La IA solo puede leer y escribir dentro de ${workdir}`;
      }
    } catch (error) {
      if (error.name === 'AbortError') {
        closeSegment();
        if (answer) {
          appendMessageFooter(lastBubble, answer, 'detenido');
          chat.messages.push({
            role: 'assistant',
            content: answer,
            meta: 'detenido',
            tools: activity,
            at: Date.now(),
          });
          chat.updatedAt = Date.now();
          saveChats();
          renderChatList();
        } else {
          const created = addMessage('assistant');
          created.bubble.innerHTML = '';
          created.bubble.append(errorBox('Generación detenida.'));
        }
      } else {
        const target = ensureBubble();
        target.innerHTML = '';
        target.append(errorBox(error.message, {
          retryKey: error.status === 401 || /clave|api key/i.test(error.message),
        }));
      }
    } finally {
      state.busy = false;
      state.controller = null;
      updateSendButton();
      refreshUsage();
    }
  }

  function updateSendButton() {
    sendBtn.classList.toggle('busy', state.busy);
    sendBtn.setAttribute('aria-label', state.busy ? 'Detener' : 'Enviar');
    sendBtn.title = state.busy ? 'Detener' : 'Enviar';
    sendIcon.textContent = state.busy ? '■' : '↑';
  }

  function autoResize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 190)}px`;
  }

  /* ------------------------------ Toast ----------------------------- */

  let toastTimer = null;
  function toast(message, actionLabel, onAction) {
    document.querySelector('.toast')?.remove();
    const box = document.createElement('div');
    box.className = 'toast';
    const text = document.createElement('span');
    text.textContent = message;
    box.append(text);
    if (actionLabel) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = actionLabel;
      button.addEventListener('click', () => {
        onAction?.();
        box.remove();
      });
      box.append(button);
    }
    document.body.append(box);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.remove(), 6000);
  }

  /* --------------------------- Notificaciones ----------------------- */

  let audioContext = null;

  function playDoneSound(preview = false) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioContext = audioContext || new Ctx();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
      const now = audioContext.currentTime;
      const notes = preview ? [660] : [523.25, 784];
      notes.forEach((freq, index) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = freq;
        const start = now + index * 0.12;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
        oscillator.connect(gain).connect(audioContext.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.28);
      });
    } catch {
      /* Sin audio disponible. */
    }
  }

  function speakText(text, preview = false) {
    if (!preview && !uiCurrent.assistant.voice) return;
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
    const clean = String(text ?? '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[#*_>`~|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(clean.slice(0, 4000));
    const wanted = preview
      ? ($('uiVoiceName')?.value || uiCurrent.assistant.voiceName)
      : uiCurrent.assistant.voiceName;
    const voices = synth.getVoices();
    const voice = voices.find((item) => item.name === wanted)
      || voices.find((item) => /^es/i.test(item.lang));
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || 'es-ES';
    utterance.rate = 1.02;
    synth.speak(utterance);
  }

  function notifyDone(text) {
    if (storage.get('sharia-notify') !== '1' && !uiCurrent.assistant.notify) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!document.hidden) return;
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    const body = clean.length > 160 ? `${clean.slice(0, 160)}…` : (clean || 'La respuesta está lista.');
    try {
      new Notification('SharIA ha terminado', { body, tag: 'sharia-done', icon: '/icon-192.png' });
    } catch {
      /* El navegador no permite notificaciones en este contexto. */
    }
  }

  /* ------------------------------ Sidebar ----------------------------- */

  const mobileQuery = window.matchMedia('(max-width: 900px)');

  function isMobile() {
    return mobileQuery.matches;
  }

  function toggleSidebar() {
    if (isMobile()) {
      document.body.classList.toggle('sidebar-open');
    } else {
      document.body.classList.toggle('sidebar-hidden');
      storage.set('mi-api-sidebar', document.body.classList.contains('sidebar-hidden') ? 'hidden' : 'open');
    }
  }

  function closeSidebarOnMobile() {
    document.body.classList.remove('sidebar-open');
  }

  function applySidebarPreference() {
    if (!isMobile() && storage.get('mi-api-sidebar', 'open') === 'hidden') {
      document.body.classList.add('sidebar-hidden');
    }
  }

  /* ------------------------- Memoria y tareas ------------------------ */

  function dataApi(path, options = {}) {
    const headers = { 'x-api-key': state.key, ...(options.headers || {}) };
    if (options.body && !headers['content-type']) headers['content-type'] = 'application/json';
    return fetch(path, { ...options, headers }).then(async (response) => {
      const raw = await response.text();
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
      if (!response.ok) {
        throw new Error(data?.error?.message || data?.message || `Error ${response.status}`);
      }
      return data;
    });
  }

  function emptyData(container, text) {
    container.textContent = '';
    const note = document.createElement('p');
    note.className = 'data-empty';
    note.textContent = text;
    container.append(note);
  }

  function setDataTab(tab) {
    const memory = tab !== 'tasks';
    $('tabMemory').classList.toggle('is-active', memory);
    $('tabTasks').classList.toggle('is-active', !memory);
    $('tabMemory').setAttribute('aria-selected', String(memory));
    $('tabTasks').setAttribute('aria-selected', String(!memory));
    $('paneMemory').hidden = !memory;
    $('paneTasks').hidden = memory;
    if (memory) loadMemory();
    else loadTasks();
  }

  function openData(tab = 'memory') {
    if (!dataDialog.open) dataDialog.showModal();
    setDataTab(tab);
  }

  async function loadMemory() {
    emptyData(memoryListEl, 'Cargando…');
    try {
      const data = await dataApi('/v1/memory?limit=100');
      renderMemory(Array.isArray(data?.data) ? data.data : []);
    } catch (error) {
      emptyData(memoryListEl, `No se pudo cargar la memoria: ${error.message}`);
    }
  }

  function renderMemory(items) {
    if (!items.length) {
      emptyData(memoryListEl, 'Aún no hay nada guardado. Dile «recuerda que…» en el chat o guárdalo aquí.');
      return;
    }
    memoryListEl.textContent = '';
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'data-item';
      const main = document.createElement('div');
      main.className = 'data-item-main';
      const text = document.createElement('b');
      text.textContent = item.text;
      const meta = document.createElement('small');
      const tags = Array.isArray(item.tags) && item.tags.length ? ` · ${item.tags.join(', ')}` : '';
      meta.textContent = `${timeAgo(item.updatedAt || item.createdAt)}${tags}`;
      main.append(text, meta);
      const actions = document.createElement('div');
      actions.className = 'data-item-actions';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'data-mini danger';
      del.textContent = 'Borrar';
      del.addEventListener('click', async () => {
        del.disabled = true;
        try {
          await dataApi(`/v1/memory?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' });
          row.remove();
          toast('Recuerdo borrado');
          if (!memoryListEl.children.length) loadMemory();
        } catch (error) {
          del.disabled = false;
          toast(`No se pudo borrar: ${error.message}`);
        }
      });
      actions.append(del);
      row.append(main, actions);
      memoryListEl.append(row);
    }
  }

  async function saveMemory(event) {
    event.preventDefault();
    const text = $('memoryText').value.trim();
    if (!text) return;
    const button = event.target.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await dataApi('/v1/memory', {
        method: 'POST',
        body: JSON.stringify({ text, tags: $('memoryTags').value.trim() }),
      });
      $('memoryText').value = '';
      $('memoryTags').value = '';
      toast('Guardado en la memoria');
      loadMemory();
    } catch (error) {
      toast(`No se pudo guardar: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  }

  function describeSchedule(job) {
    if (job?.schedule?.kind === 'cron') return `Se repite: ${job.schedule.expr}`;
    if (job?.nextRunAtIso) {
      try {
        return `Una vez: ${new Date(job.nextRunAtIso).toLocaleString()}`;
      } catch { return 'Una vez'; }
    }
    if (job?.schedule?.at) {
      try { return `Una vez: ${new Date(job.schedule.at).toLocaleString()}`; } catch { return 'Una vez'; }
    }
    return 'Programada';
  }

  async function loadTasks() {
    emptyData(taskListEl, 'Cargando…');
    try {
      const data = await dataApi('/v1/tasks');
      renderTasks(Array.isArray(data?.data) ? data.data : []);
    } catch (error) {
      emptyData(taskListEl, `No se pudieron cargar las tareas: ${error.message}`);
    }
  }

  function renderTasks(items) {
    if (!items.length) {
      emptyData(taskListEl, 'No hay tareas programadas. Puedes crear una aquí o pedírsela a SharIA en el chat.');
      return;
    }
    taskListEl.textContent = '';
    for (const job of items) {
      const row = document.createElement('div');
      row.className = 'data-item';
      const main = document.createElement('div');
      main.className = 'data-item-main';
      const title = document.createElement('b');
      title.textContent = job.name || 'Tarea programada';
      const meta = document.createElement('small');
      const bits = [describeSchedule(job)];
      if (!job.enabled) bits.push('pausada');
      if (job.nextRunAtIso && job.enabled) bits.push(`próxima: ${new Date(job.nextRunAtIso).toLocaleString()}`);
      if (job.lastError) bits.push(job.lastError);
      meta.textContent = bits.filter(Boolean).join(' · ');
      const prompt = document.createElement('small');
      prompt.textContent = job.prompt || '';
      main.append(title, meta, prompt);

      const actions = document.createElement('div');
      actions.className = 'data-item-actions';

      const run = document.createElement('button');
      run.type = 'button';
      run.className = 'data-mini';
      run.textContent = 'Ejecutar';
      run.addEventListener('click', async () => {
        run.disabled = true;
        run.textContent = '…';
        try {
          const result = await dataApi('/v1/tasks/run', {
            method: 'POST',
            body: JSON.stringify({ id: job.id }),
          });
          toast(result?.ok === false ? `La tarea falló: ${result.text || 'sin detalle'}` : 'Tarea ejecutada');
          loadTasks();
        } catch (error) {
          toast(`No se pudo ejecutar: ${error.message}`);
          run.disabled = false;
          run.textContent = 'Ejecutar';
        }
      });

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'data-mini';
      toggle.textContent = job.enabled ? 'Pausar' : 'Activar';
      toggle.addEventListener('click', async () => {
        toggle.disabled = true;
        try {
          await dataApi(`/v1/tasks?id=${encodeURIComponent(job.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled: !job.enabled }),
          });
          loadTasks();
        } catch (error) {
          toggle.disabled = false;
          toast(`No se pudo cambiar: ${error.message}`);
        }
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'data-mini danger';
      del.textContent = 'Borrar';
      del.addEventListener('click', async () => {
        del.disabled = true;
        try {
          await dataApi(`/v1/tasks?id=${encodeURIComponent(job.id)}`, { method: 'DELETE' });
          row.remove();
          toast('Tarea borrada');
          if (!taskListEl.children.length) loadTasks();
        } catch (error) {
          del.disabled = false;
          toast(`No se pudo borrar: ${error.message}`);
        }
      });

      actions.append(run, toggle, del);
      row.append(main, actions);
      taskListEl.append(row);
    }
  }

  async function saveTask(event) {
    event.preventDefault();
    const when = $('taskWhen').value.trim();
    const prompt = $('taskPrompt').value.trim();
    if (!when || !prompt) return;
    const button = event.target.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await dataApi('/v1/tasks', {
        method: 'POST',
        body: JSON.stringify({ name: $('taskName').value.trim(), when, prompt }),
      });
      $('taskName').value = '';
      $('taskWhen').value = '';
      $('taskPrompt').value = '';
      toast('Tarea programada');
      loadTasks();
    } catch (error) {
      toast(`No se pudo programar: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  }

  /* ---------------------- Personalización total --------------------- */

  const STUDIO_FONTS = {
    sistema: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    humana: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
    geometrica: '"Century Gothic", "Trebuchet MS", "Segoe UI", sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", monospace',
    redondeada: '"Trebuchet MS", "Segoe UI", "Verdana", sans-serif',
    manuscrita: '"Segoe Script", "Comic Sans MS", cursive',
    elegante: '"Palatino Linotype", "Book Antiqua", Georgia, serif',
  };

  const STUDIO_PRESETS = [
    { id: 'libre', label: 'Libre', prompt: '' },
    { id: 'gatito', label: 'Gatito', prompt: 'Háblame como un gatito cariñoso y juguetón: usa «miau» de vez en cuando, frases cortas y mucha ternura, sin dejar de ser útil y precisa.' },
    { id: 'pirata', label: 'Pirata', prompt: 'Háblame como un pirata del Caribe: «arr», «grumete», «botín», con humor y bravura, pero sin perder precisión ni claridad.' },
    { id: 'mentor', label: 'Mentor', prompt: 'Háblame como un mentor sereno y exigente: directo, cálido, con un ejemplo cuando ayude y un siguiente paso claro al final.' },
    { id: 'cientifico', label: 'Científico', prompt: 'Háblame como un científico riguroso: define los términos, distingue hechos de hipótesis y di cuánta incertidumbre hay.' },
    { id: 'poeta', label: 'Poético', prompt: 'Háblame con un tono poético y sobrio: imágenes breves y precisas, sin florituras que oculten el dato.' },
    { id: 'sarcastico', label: 'Sarcástico', prompt: 'Háblame con sarcasmo seco e ingenioso, sin insultar ni menospreciar; la información sigue siendo exacta y útil.' },
    { id: 'breve', label: 'Breve', prompt: 'Responde lo más breve posible: la respuesta en la primera línea y detalles solo si los pido.' },
  ];

  const UI_DEFAULT = {
    schema: 1,
    identity: {
      name: 'SharIA',
      tagline: 'IA local en tu PC',
      avatar: '',
      logo: '',
      welcome: '¿En qué puedo ayudarte?',
    },
    persona: { enabled: false, prompt: '', preset: 'libre' },
    theme: {
      accent: '#ffffff', glow: 42, brightness: 16, radius: 16,
      density: 'comoda', width: 278, customCss: '',
    },
    typography: { font: 'sistema', size: 15.5, line: 1.7 },
    background: {
      image: '', opacity: 100, blur: 0, dim: 55,
      fit: 'cover', position: 'center', fixed: true,
    },
    assistant: {
      model: '', temperature: 0.7, maxTokens: 0,
      voice: false, voiceName: '', sound: false, notify: false,
      suggestions: true, responseLength: 'normal', emojis: 'auto',
    },
    menu: {
      newChat: true, search: true, recent: true,
      links: [
        { id: 'memoria', label: 'Memoria', visible: true },
        { id: 'tareas', label: 'Tareas', visible: true },
        { id: 'panel', label: 'Panel', visible: true },
        { id: 'personalizar', label: 'Personalizar', visible: true },
      ],
    },
  };

  const uiClone = (value) => JSON.parse(JSON.stringify(value));
  let uiCurrent = uiClone(UI_DEFAULT);
  let uiDraft = uiClone(UI_DEFAULT);
  const uiDialog = $('studioDialog');

  function uiMerge(raw) {
    const base = uiClone(UI_DEFAULT);
    if (!raw || typeof raw !== 'object') return base;
    return {
      identity: { ...base.identity, ...(raw.identity || {}) },
      persona: { ...base.persona, ...(raw.persona || {}) },
      theme: { ...base.theme, ...(raw.theme || {}) },
      typography: { ...base.typography, ...(raw.typography || {}) },
      background: { ...base.background, ...(raw.background || {}) },
      assistant: { ...base.assistant, ...(raw.assistant || {}) },
      menu: {
        ...base.menu,
        ...(raw.menu || {}),
        links: Array.isArray(raw.menu?.links) && raw.menu.links.length
          ? raw.menu.links.map((link) => ({
              id: link.id,
              label: String(link.label || ''),
              visible: link.visible !== false,
            }))
          : base.menu.links,
      },
    };
  }

  function hexToRgb(hex) {
    const clean = String(hex || '').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((char) => char + char).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const number = Number.parseInt(full, 16);
    if (!Number.isFinite(number)) return { r: 255, g: 255, b: 255 };
    return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
  }

  function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
  }

  function inkFor(hex) {
    const { r, g, b } = hexToRgb(hex);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance > 0.58 ? '#000000' : '#ffffff';
  }

  function uiSkinCss(ui) {
    const accent = ui.theme.accent;
    const ink = inkFor(accent);
    const glow = ui.theme.glow / 100;
    const light = ui.theme.brightness / 100;
    const gap = ui.theme.density === 'compacta' ? 0.78 : ui.theme.density === 'amplia' ? 1.28 : 1;
    const font = STUDIO_FONTS[ui.typography.font] || STUDIO_FONTS.sistema;
    const radius = ui.theme.radius;
    const bg = ui.background || UI_DEFAULT.background;
    const bgImage = bg.image ? `url("${bg.image}")` : 'none';
    const bgSize = bg.fit === 'repeat' ? 'auto' : bg.fit;
    const bgRepeat = bg.fit === 'repeat' ? 'repeat' : 'no-repeat';
    const bgPosition = bg.position === 'top' ? 'center top' : bg.position === 'bottom' ? 'center bottom' : 'center';
    return `
      :root {
        --ui-accent: ${accent};
        --ui-accent-ink: ${ink};
        --ui-radius: ${radius}px;
        --ui-gap: ${gap};
        --ui-font: ${font};
        --ui-size: ${ui.typography.size}px;
        --ui-line: ${ui.typography.line};
        --ui-glow-color: ${rgba(accent, glow * 0.32)};
        --sidebar-w: ${ui.theme.width}px;
      }
      #uiBackdrop {
        background-image: ${bgImage};
        background-size: ${bgSize};
        background-repeat: ${bgRepeat};
        background-position: ${bgPosition};
        opacity: ${bg.image ? (bg.opacity / 100).toFixed(3) : 0};
        filter: blur(${bg.blur}px);
        --ui-bg-dim: ${(bg.dim / 100).toFixed(3)};
      }
      body {
        font-family: var(--ui-font);
        background:
          radial-gradient(1100px 680px at 74% -12%, ${rgba(accent, light * 0.34)}, transparent 62%),
          radial-gradient(900px 620px at 6% 108%, ${rgba(accent, light * 0.17)}, transparent 58%),
          #070707;
      }
      #newChatBtn[hidden], .search[hidden], .side-label[hidden], #chatList[hidden], .side-links[hidden] { display: none !important; }
      .has-image { background-size: cover !important; background-position: center !important; color: transparent !important; }
      .logo.has-image i, .welcome-mark.has-image i { display: none; }
      .logo .mark-text { font-size: 15px; line-height: 1; }
      .welcome-mark .mark-text { font-size: 21px; line-height: 1; }
      .avatar .mark-text { font-size: 10px; line-height: 1; }
      .msg.assistant .avatar { background: var(--ui-accent); color: var(--ui-accent-ink); }
      .msg.assistant .avatar.has-image { background-color: #111; }
      .profile-avatar { background: var(--ui-accent); color: var(--ui-accent-ink); }
      .send, .btn.primary, .studio-tab.is-active, .studio-chip.is-active, .studio-swatch.is-active {
        background: var(--ui-accent); color: var(--ui-accent-ink);
      }
      .send { box-shadow: 0 6px 20px var(--ui-glow-color); }
      .send:hover { background: var(--ui-accent); box-shadow: 0 8px 26px ${rgba(accent, Math.min(0.7, glow * 0.5))}; }
      .send:focus-visible, .btn:focus-visible, .studio-input:focus, .studio-select:focus, .studio-area:focus {
        outline-color: var(--ui-accent);
      }
      .btn:hover, .btn.primary:hover { background: var(--ui-accent); border-color: var(--ui-accent); color: var(--ui-accent-ink); filter: brightness(0.92); }
      .new-chat:hover { border-color: ${rgba(accent, 0.4 + glow * 0.2)}; }
      .side-link:hover, .side-tool:hover { color: var(--ui-accent); border-color: ${rgba(accent, 0.35 + glow * 0.2)}; }
      .profile-card:hover { border-color: ${rgba(accent, 0.3 + glow * 0.2)}; }
      .suggestion:hover { border-color: ${rgba(accent, 0.4 + glow * 0.25)}; }
      .suggestion:hover .num { color: var(--ui-accent); }
      .welcome-mark { box-shadow: 0 0 ${Math.round(24 + glow * 46)}px var(--ui-glow-color), inset 0 0 18px ${rgba(accent, 0.04)}; }
      .msg.user .bubble { border-radius: var(--ui-radius) var(--ui-radius) 4px var(--ui-radius); font-size: calc(var(--ui-size) - 1px); line-height: var(--ui-line); }
      .msg.assistant .bubble { font-size: var(--ui-size); line-height: var(--ui-line); }
      .msg.assistant .avatar { border-radius: calc(var(--ui-radius) * 0.55); }
      .composer { border-radius: calc(var(--ui-radius) + 1px); }
      .composer textarea { font-size: calc(var(--ui-size) - 1px); }
      .new-chat, .btn, .side-link, .side-tool, .profile-card, .suggestion, .studio-tab, .studio-input, .studio-select, .studio-area, .data-item {
        border-radius: calc(var(--ui-radius) * 0.6);
      }
      .msg { margin-bottom: calc(28px * var(--ui-gap)); }
      #messages { padding-top: calc(30px * var(--ui-gap)); }
      .side-link { padding: calc(8px * var(--ui-gap)) 6px; }
      .welcome p { font-size: var(--ui-size); line-height: var(--ui-line); }
      .sp-bubble, .sp-user { font-family: var(--ui-font); }
      ${ui.theme.customCss || ''}
    `;
  }

  function applySkin(ui) {
    let style = $('uiSkin');
    if (!style) {
      style = document.createElement('style');
      style.id = 'uiSkin';
      document.head.append(style);
    }
    style.textContent = uiSkinCss(ui);
    document.body.classList.toggle('has-bg', Boolean(ui.background && ui.background.image));
  }

  function paintMark(node, value, fallbackHtml) {
    if (!node) return;
    node.classList.remove('has-image');
    node.style.backgroundImage = '';
    node.textContent = '';
    if (!value) {
      node.innerHTML = fallbackHtml;
      return;
    }
    if (/^data:image\//i.test(value)) {
      node.classList.add('has-image');
      node.style.backgroundImage = `url("${value.replace(/"/g, '%22')}")`;
      return;
    }
    const span = document.createElement('span');
    span.className = 'mark-text';
    span.textContent = value;
    node.append(span);
  }

  function renderSideLinks(links) {
    const box = document.querySelector('.side-links');
    if (!box) return;
    const actions = {
      memoria: () => openData('memory'),
      tareas: () => openData('tasks'),
      panel: () => { location.href = '/panel'; },
      personalizar: () => openStudio(),
    };
    box.textContent = '';
    for (const link of links) {
      if (!link.visible || !actions[link.id]) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'side-link';
      button.textContent = link.label || link.id;
      button.addEventListener('click', actions[link.id]);
      box.append(button);
    }
    box.hidden = box.children.length === 0;
  }

  function applyUi(ui) {
    const clean = uiMerge(ui);
    applySkin(clean);

    document.querySelectorAll('.brand-text b').forEach((node) => { node.textContent = clean.identity.name; });
    document.querySelectorAll('.brand-text small').forEach((node) => { node.textContent = clean.identity.tagline; });
    paintMark(document.querySelector('.logo'), clean.identity.logo, '<i></i><i></i><i></i>');
    paintMark(document.querySelector('.welcome-mark'), clean.identity.logo, '<i></i><i></i><i></i>');

    document.querySelectorAll('.msg.assistant .avatar').forEach((node) => {
      paintMark(node, clean.identity.avatar, 'IA');
    });

    const welcome = $('welcome');
    if (welcome) {
      const profileName = (state.profile?.name || '').trim();
      const title = welcome.querySelector('h1');
      if (title) title.textContent = profileName ? `Hola, ${profileName}` : clean.identity.welcome;
    }

    $('newChatBtn').hidden = !clean.menu.newChat;
    const searchBox = document.querySelector('.search');
    if (searchBox) searchBox.hidden = !clean.menu.search;
    const recentLabel = document.querySelector('.side-label');
    if (recentLabel) recentLabel.hidden = !clean.menu.recent;
    chatListEl.hidden = !clean.menu.recent;
    renderSideLinks(clean.menu.links);
    document.body.classList.toggle('ui-no-suggestions', clean.assistant.suggestions === false);

    if (clean.assistant.model) {
      const match = Array.from(modelSelect.options).find((option) => option.value === clean.assistant.model);
      if (match) {
        modelSelect.value = clean.assistant.model;
        state.model = clean.assistant.model;
        storage.set('mi-api-model', clean.assistant.model);
      }
    }

    const chat = getActiveChat();
    document.title = chat ? `${chat.title} — ${clean.identity.name}` : clean.identity.name;
    renderStudioPreview(clean);
    return clean;
  }

  function renderStudioPreview(ui) {
    if (!$('spName')) return;
    $('spName').textContent = ui.identity.name;
    $('spTagline').textContent = ui.identity.tagline;
    $('spWelcome').textContent = ui.identity.welcome;
    paintMark($('spLogo'), ui.identity.logo, '✦');
    paintMark($('spAvatar'), ui.identity.avatar, 'IA');
    document.querySelectorAll('.sp-avatar').forEach((node, index) => {
      if (index > 0) paintMark(node, ui.identity.avatar, 'IA');
    });
    $('uiFontSample') && ($('uiFontSample').style.fontFamily = STUDIO_FONTS[ui.typography.font] || STUDIO_FONTS.sistema);
    $('uiFontSample') && ($('uiFontSample').style.fontSize = `${ui.typography.size}px`);
    $('uiFontSample') && ($('uiFontSample').style.lineHeight = String(ui.typography.line));
  }

  function renderPresets(activeId) {
    const box = $('uiPresets');
    if (!box) return;
    box.textContent = '';
    for (const preset of STUDIO_PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'studio-chip' + (preset.id === activeId ? ' is-active' : '');
      button.textContent = preset.label;
      button.addEventListener('click', () => {
        $('uiPersonaPrompt').value = preset.prompt;
        $('uiPersonaOn').checked = preset.id !== 'libre';
        uiDraft.persona.prompt = preset.prompt;
        uiDraft.persona.enabled = preset.id !== 'libre';
        uiDraft.persona.preset = preset.id;
        renderPresets(preset.id);
        applyUi(uiDraft);
      });
      box.append(button);
    }
  }

  function renderLinkRows() {
    const box = $('uiLinks');
    if (!box) return;
    box.textContent = '';
    uiDraft.menu.links.forEach((link, index) => {
      const row = document.createElement('div');
      row.className = 'studio-link-row';

      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 20;
      input.value = link.label;
      input.setAttribute('aria-label', `Nombre del enlace ${link.id}`);
      input.addEventListener('input', () => {
        uiDraft.menu.links[index].label = input.value;
        renderSideLinks(uiDraft.menu.links);
      });

      const visible = document.createElement('input');
      visible.type = 'checkbox';
      visible.checked = link.visible;
      visible.title = 'Visible';
      visible.setAttribute('aria-label', `Mostrar ${link.id}`);
      visible.addEventListener('change', () => {
        uiDraft.menu.links[index].visible = visible.checked;
        renderSideLinks(uiDraft.menu.links);
      });

      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'studio-mini';
      up.textContent = '↑';
      up.title = 'Subir';
      up.disabled = index === 0;
      up.addEventListener('click', () => {
        if (index === 0) return;
        const list = uiDraft.menu.links;
        [list[index - 1], list[index]] = [list[index], list[index - 1]];
        renderLinkRows();
        renderSideLinks(uiDraft.menu.links);
      });

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'studio-mini';
      down.textContent = '↓';
      down.title = 'Bajar';
      down.disabled = index === uiDraft.menu.links.length - 1;
      down.addEventListener('click', () => {
        const list = uiDraft.menu.links;
        if (index >= list.length - 1) return;
        [list[index + 1], list[index]] = [list[index], list[index + 1]];
        renderLinkRows();
        renderSideLinks(uiDraft.menu.links);
      });

      row.append(input, visible, up, down);
      box.append(row);
    });
  }

  function fillStudio(ui) {
    $('uiName').value = ui.identity.name;
    $('uiTagline').value = ui.identity.tagline;
    $('uiWelcome').value = ui.identity.welcome;
    const avatarImage = /^data:image\//i.test(ui.identity.avatar);
    const logoImage = /^data:image\//i.test(ui.identity.logo);
    $('uiAvatarEmoji').value = avatarImage ? '' : ui.identity.avatar;
    $('uiLogoEmoji').value = logoImage ? '' : ui.identity.logo;
    paintMark($('uiAvatarPreview'), ui.identity.avatar, 'IA');
    paintMark($('uiLogoPreview'), ui.identity.logo, '✦');
    $('uiPersonaOn').checked = ui.persona.enabled;
    $('uiPersonaPrompt').value = ui.persona.prompt;
    $('uiAccent').value = ui.theme.accent;
    $('uiAccentHex').value = ui.theme.accent;
    $('uiGlow').value = ui.theme.glow;
    $('uiGlowOut').textContent = String(ui.theme.glow);
    $('uiBrightness').value = ui.theme.brightness;
    $('uiBrightnessOut').textContent = String(ui.theme.brightness);
    $('uiRadius').value = ui.theme.radius;
    $('uiRadiusOut').textContent = String(ui.theme.radius);
    $('uiWidth').value = ui.theme.width;
    $('uiWidthOut').textContent = String(ui.theme.width);
    $('uiDensity').value = ui.theme.density;
    $('uiFont').value = ui.typography.font;
    $('uiFontSize').value = ui.typography.size;
    $('uiFontSizeOut').textContent = String(ui.typography.size).replace('.', ',');
    $('uiLine').value = ui.typography.line;
    $('uiLineOut').textContent = Number(ui.typography.line).toFixed(2).replace('.', ',');
    $('uiMenuNewChat').checked = ui.menu.newChat;
    $('uiMenuSearch').checked = ui.menu.search;
    $('uiMenuRecent').checked = ui.menu.recent;
    $('uiCss').value = ui.theme.customCss;

    const bg = ui.background;
    $('uiBgOpacity').value = bg.opacity;
    $('uiBgOpacityOut').textContent = String(bg.opacity);
    $('uiBgBlur').value = bg.blur;
    $('uiBgBlurOut').textContent = String(bg.blur);
    $('uiBgDim').value = bg.dim;
    $('uiBgDimOut').textContent = String(bg.dim);
    $('uiBgFit').value = bg.fit;
    $('uiBgPosition').value = bg.position;
    $('uiBgFixed').checked = bg.fixed;
    paintBgPreview(bg);

    const ai = ui.assistant;
    $('uiTemp').value = ai.temperature;
    $('uiTempOut').textContent = String(ai.temperature).replace('.', ',');
    $('uiMaxTokens').value = String(ai.maxTokens);
    $('uiLength').value = ai.responseLength;
    $('uiEmojis').value = ai.emojis;
    $('uiSuggestions').checked = ai.suggestions !== false;
    $('uiVoice').checked = ai.voice;
    $('uiSound').checked = ai.sound;
    $('uiNotify').checked = ai.notify;
    fillModelSelect(ai.model);
    fillVoiceSelect(ai.voiceName);

    renderPresets(ui.persona.preset || 'libre');
    renderLinkRows();
  }

  function paintBgPreview(bg) {
    const preview = $('uiBgPreview');
    const layer = $('uiBgLayer');
    if (!preview || !layer) return;
    preview.classList.toggle('has-image', Boolean(bg.image));
    layer.style.backgroundImage = bg.image ? `url("${bg.image}")` : 'none';
    layer.style.backgroundSize = bg.fit === 'repeat' ? 'auto' : bg.fit;
    layer.style.backgroundRepeat = bg.fit === 'repeat' ? 'repeat' : 'no-repeat';
    layer.style.backgroundPosition = bg.position === 'top'
      ? 'center top'
      : bg.position === 'bottom' ? 'center bottom' : 'center';
    layer.style.opacity = String(Math.max(0, Math.min(1, bg.opacity / 100)));
    layer.style.filter = `blur(${Math.min(10, bg.blur)}px)`;
    preview.style.setProperty('--preview-dim', String(Math.max(0, Math.min(1, bg.dim / 100))));
  }

  function fillModelSelect(selected) {
    const select = $('uiModel');
    if (!select) return;
    select.innerHTML = '';
    optionFor(select, '', 'El que elija el servidor');
    const models = Array.isArray(state.models) ? state.models : [];
    for (const model of models) optionFor(select, model.id, model.id);
    if (selected && !models.some((model) => model.id === selected)) {
      optionFor(select, selected, selected);
    }
    select.value = selected || '';
  }

  let voiceCache = [];

  function fillVoiceSelect(selected) {
    const select = $('uiVoiceName');
    if (!select) return;
    select.innerHTML = '';
    optionFor(select, '', 'Voz del sistema');
    for (const voice of voiceCache) {
      optionFor(select, voice.name, `${voice.name} · ${voice.lang}`);
    }
    if (selected && !voiceCache.some((voice) => voice.name === selected)) {
      optionFor(select, selected, selected);
    }
    select.value = selected || '';
  }

  function loadVoices() {
    if (!('speechSynthesis' in window)) return;
    const sync = () => {
      voiceCache = window.speechSynthesis.getVoices().filter((voice) => voice && voice.name);
      fillVoiceSelect(uiDraft.assistant.voiceName);
    };
    sync();
    window.speechSynthesis.addEventListener?.('voiceschanged', sync);
  }

  function compressStudioImage(file, { maxSide = 1920, maxChars = 600_000, square = 0, quality = 0.82 } = {}) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('Esa imagen no se puede abrir.'));
        image.onload = () => {
          let side = maxSide;
          let q = quality;
          for (let attempt = 0; attempt < 12; attempt += 1) {
            const canvas = document.createElement('canvas');
            if (square) {
              canvas.width = square;
              canvas.height = square;
            } else {
              const scale = Math.min(1, side / Math.max(image.width, image.height));
              canvas.width = Math.max(1, Math.round(image.width * scale));
              canvas.height = Math.max(1, Math.round(image.height * scale));
            }
            const context = canvas.getContext('2d');
            if (square) {
              const crop = Math.min(image.width, image.height);
              context.drawImage(
                image,
                (image.width - crop) / 2,
                (image.height - crop) / 2,
                crop,
                crop,
                0,
                0,
                square,
                square,
              );
            } else {
              context.drawImage(image, 0, 0, canvas.width, canvas.height);
            }
            const dataUrl = canvas.toDataURL('image/webp', q);
            if (dataUrl.length <= maxChars) {
              resolve(dataUrl);
              return;
            }
            q = Math.max(0.55, q - 0.08);
            side = Math.round(side * 0.82);
          }
          reject(new Error('La imagen pesa demasiado incluso comprimida.'));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ------------------------- Fondo y diseñador ----------------------- */

  async function uploadBackgroundFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setStudioStatus('Ese archivo no es una imagen.', 'bad');
      return;
    }
    if (file.size > 14 * 1024 * 1024) {
      setStudioStatus('La imagen supera los 14 MB. Usa una más ligera.', 'bad');
      return;
    }
    setStudioStatus('Preparando la imagen…');
    try {
      const dataUrl = await compressStudioImage(file, { maxSide: 1920, maxChars: 600_000 });
      uiDraft.background.image = dataUrl;
      paintBgPreview(uiDraft.background);
      applyUi(uiDraft);
      setStudioStatus('Fondo listo. Ajusta la opacidad y guarda.', 'ok');
    } catch (error) {
      setStudioStatus(error.message || 'No se pudo preparar la imagen.', 'bad');
    }
  }

  function gradientBackground() {
    const accent = uiDraft.theme.accent || '#ffffff';
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    const context = canvas.getContext('2d');
    context.fillStyle = '#08080a';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const glow = (x, y, r, alpha) => {
      const gradient = context.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, rgba(accent, alpha));
      gradient.addColorStop(1, rgba(accent, 0));
      context.fillStyle = gradient;
      context.fillRect(0, 0, canvas.width, canvas.height);
    };
    glow(1180, 180, 900, 0.5);
    glow(180, 800, 760, 0.32);
    glow(820, 520, 1100, 0.16);
    return canvas.toDataURL('image/webp', 0.82);
  }

  function useGradientBackground() {
    uiDraft.background.image = gradientBackground();
    uiDraft.background.opacity = 85;
    uiDraft.background.dim = 45;
    uiDraft.background.blur = 2;
    $('uiBgOpacity').value = String(uiDraft.background.opacity);
    $('uiBgOpacityOut').textContent = String(uiDraft.background.opacity);
    $('uiBgDim').value = String(uiDraft.background.dim);
    $('uiBgDimOut').textContent = String(uiDraft.background.dim);
    $('uiBgBlur').value = String(uiDraft.background.blur);
    $('uiBgBlurOut').textContent = String(uiDraft.background.blur);
    paintBgPreview(uiDraft.background);
    applyUi(uiDraft);
    setStudioStatus('Degradado de prueba cargado. Puedes subir tu propia foto.', 'ok');
  }

  const DESIGN_CHIPS = [
    { label: 'Todo rosa pastel', prompt: 'Ponlo todo en rosa pastel: acento rosado, luz suave, tipografía redondeada y un fondo de degradado. Que sea legible.' },
    { label: 'Cyberpunk', prompt: 'Dale un aire cyberpunk: acento cian eléctrico, fondo oscuro con resplandor, tipografía monoespaciada y esquinas marcadas.' },
    { label: 'Papel y tinta', prompt: 'Quiero un estilo de papel y tinta: serif elegante, acento negro sobre blanco, sin resplandores y con un fondo de textura suave.' },
    { label: 'Gatito', prompt: 'Háblame como un gatito cariñoso y juguetón, sin perder precisión. Usa emojis con moderación.' },
    { label: 'Minimalista', prompt: 'Hazlo minimalista: acento blanco, sin resplandor, densidad cómoda, esquinas suaves y respuestas breves.' },
    { label: 'Cálido', prompt: 'Un estilo cálido y acogedor: acento ámbar, luz baja, tipografía humana y un fondo de degradado cálido.' },
  ];

  let designHistory = [];
  let designProposal = null;
  let designAttachment = null;

  function renderDesignChips() {
    const box = $('designChips');
    if (!box) return;
    box.textContent = '';
    for (const chip of DESIGN_CHIPS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'studio-chip';
      button.textContent = chip.label;
      button.addEventListener('click', () => {
        $('designInput').value = chip.prompt;
        $('designInput').focus();
      });
      box.append(button);
    }
  }

  function designBubble(role, text, { image = null, error = false, typing = false } = {}) {
    const log = $('designLog');
    const bubble = document.createElement('div');
    bubble.className = `design-bubble ${role === 'me' ? 'from-me' : 'from-ai'}`
      + (error ? ' is-error' : '')
      + (typing ? ' is-typing' : '');
    bubble.textContent = text;
    if (image) {
      const img = document.createElement('img');
      img.src = image;
      img.alt = 'Foto adjunta';
      bubble.append(img);
    }
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return bubble;
  }

  function clearDesignAttachment() {
    designAttachment = null;
    const box = $('designAttach');
    if (box) {
      box.hidden = true;
      box.textContent = '';
    }
  }

  function showDesignAttachment() {
    const box = $('designAttach');
    if (!box || !designAttachment) return;
    box.textContent = '';
    const img = document.createElement('img');
    img.src = designAttachment.preview;
    img.alt = 'Referencia';
    const label = document.createElement('span');
    label.textContent = 'Foto de referencia lista';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Quitar';
    remove.addEventListener('click', clearDesignAttachment);
    const actions = document.createElement('div');
    actions.className = 'design-attach-actions';
    for (const [kind, text] of [['fondo', 'Usar de fondo'], ['avatar', 'Avatar'], ['logo', 'Logo']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', () => useDesignPhotoAs(kind));
      actions.append(button);
    }
    box.append(img, label, remove, actions);
    box.hidden = false;
  }

  async function useDesignPhotoAs(kind) {
    if (!designAttachment) return;
    try {
      if (kind === 'fondo') {
        uiDraft.background.image = designAttachment.preview;
        uiDraft.background.opacity = Math.min(uiDraft.background.opacity, 70);
        paintBgPreview(uiDraft.background);
        applyUi(uiDraft);
        setStudioStatus('Foto puesta de fondo. Ajusta opacidad y guarda.', 'ok');
        return;
      }
      const file = designAttachment.file;
      if (!file) throw new Error('Vuelve a adjuntar la foto para recortarla.');
      const dataUrl = await compressStudioImage(file, { square: 256, maxChars: 220_000 });
      if (kind === 'avatar') {
        uiDraft.identity.avatar = dataUrl;
        $('uiAvatarEmoji').value = '';
        paintMark($('uiAvatarPreview'), dataUrl, 'IA');
      } else {
        uiDraft.identity.logo = dataUrl;
        $('uiLogoEmoji').value = '';
        paintMark($('uiLogoPreview'), dataUrl, '✦');
      }
      applyUi(uiDraft);
      setStudioStatus(`Foto puesta como ${kind === 'avatar' ? 'avatar' : 'logotipo'}. Guarda para conservarla.`, 'ok');
    } catch (error) {
      setStudioStatus(error.message || 'No se pudo usar la foto.', 'bad');
    }
  }

  async function pickDesignPhoto(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setStudioStatus('Esa foto no es una imagen válida.', 'bad');
      return;
    }
    try {
      const dataUrl = await compressStudioImage(file, { maxSide: 1400, maxChars: 900_000 });
      const response = await fetch('/v1/files', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': state.key },
        body: JSON.stringify({
          name: `referencia-${Date.now()}.webp`,
          mime: 'image/webp',
          data: dataUrl.split(',')[1],
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error?.message ?? 'No se pudo subir la foto.');
      designAttachment = { path: result.path, preview: dataUrl, file };
      showDesignAttachment();
      setStudioStatus('Foto lista para el diseñador.', 'ok');
    } catch (error) {
      setStudioStatus(error.message || 'No se pudo subir la foto.', 'bad');
    }
  }

  async function sendDesign() {
    const input = $('designInput');
    const message = String(input.value ?? '').trim();
    if (!message && !designAttachment) {
      setStudioStatus('Escribe una idea o adjunta una foto.', 'bad');
      return;
    }
    if (state.busy) return;

    const button = $('designSend');
    button.disabled = true;
    button.textContent = 'Pensando…';
    const attachment = designAttachment;
    designBubble('me', message || 'Quiero usar esta foto como referencia.', { image: attachment?.preview });
    input.value = '';
    const typing = designBubble('ai', 'Diseñando una propuesta…', { typing: true });
    clearDesignAttachment();

    try {
      const response = await fetch('/v1/ui/design', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': state.key,
          'x-sharia-ui': '1',
        },
        body: JSON.stringify({
          message,
          history: designHistory.slice(-10),
          draft: uiDraft,
          attachments: attachment ? [{ path: attachment.path }] : [],
          model: uiDraft.assistant.model || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message ?? `Error HTTP ${response.status}`);
      typing.remove();
      const reply = data.reply || 'No he podido preparar una propuesta.';
      designBubble('ai', reply);
      designHistory.push({ role: 'user', text: message || 'Quiero usar una foto como referencia.' });
      designHistory.push({ role: 'assistant', text: reply });
      designHistory = designHistory.slice(-12);
      if (data.changed && data.ui) {
        designProposal = data.ui;
        $('designApplyWrap').hidden = false;
        $('designApply').disabled = false;
        $('designApply').textContent = 'Aplicar esta propuesta';
        setStudioStatus('Propuesta lista. Pulsa «Aplicar esta propuesta» para verla.', 'ok');
      } else {
        setStudioStatus('Sin cambios que aplicar. Prueba a pedir algo más concreto.', '');
      }
    } catch (error) {
      typing.remove();
      designBubble('ai', error.message || 'No se pudo contactar con el diseñador.', { error: true });
      setStudioStatus(error.message || 'No se pudo contactar con el diseñador.', 'bad');
    } finally {
      button.disabled = false;
      button.textContent = 'Proponer';
    }
  }

  function applyDesignProposal() {
    if (!designProposal) return;
    uiDraft = uiMerge(designProposal);
    fillStudio(uiDraft);
    applyUi(uiDraft);
    designProposal = null;
    $('designApplyWrap').hidden = true;
    setStudioStatus('Propuesta aplicada a la vista previa. Pulsa «Guardar cambios».', 'ok');
  }

  function bindDesign() {
    renderDesignChips();
    $('designPhoto').addEventListener('click', () => $('designFile').click());
    $('designFile').addEventListener('change', () => {
      const file = $('designFile').files && $('designFile').files[0];
      $('designFile').value = '';
      pickDesignPhoto(file);
    });
    $('designSend').addEventListener('click', sendDesign);
    $('designInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendDesign();
      }
    });
    $('designApply').addEventListener('click', applyDesignProposal);
  }

  function syncFromRange(id, out, key, parse = Number) {
    const input = $(id);
    input.addEventListener('input', () => {
      const value = parse(input.value);
      if (out) $(out).textContent = String(value).replace('.', ',');
      if (key === 'size') uiDraft.typography.size = value;
      else if (key === 'line') uiDraft.typography.line = value;
      else uiDraft.theme[key] = value;
      applyUi(uiDraft);
    });
  }

  function setAccent(value, from) {
    const clean = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : uiDraft.theme.accent;
    uiDraft.theme.accent = clean;
    if (from !== 'color') $('uiAccent').value = clean;
    if (from !== 'hex') $('uiAccentHex').value = clean;
    document.querySelectorAll('.studio-swatch').forEach((swatch) => {
      swatch.classList.toggle('is-active', swatch.dataset.color === clean);
    });
    applyUi(uiDraft);
  }

  function bindStudioFields() {
    const textFields = [
      ['uiName', (value) => { uiDraft.identity.name = value; }],
      ['uiTagline', (value) => { uiDraft.identity.tagline = value; }],
      ['uiWelcome', (value) => { uiDraft.identity.welcome = value; }],
      ['uiAvatarEmoji', (value) => { if (!/^data:image\//i.test(uiDraft.identity.avatar) || value) uiDraft.identity.avatar = value; paintMark($('uiAvatarPreview'), uiDraft.identity.avatar, 'IA'); }],
      ['uiLogoEmoji', (value) => { if (!/^data:image\//i.test(uiDraft.identity.logo) || value) uiDraft.identity.logo = value; paintMark($('uiLogoPreview'), uiDraft.identity.logo, '✦'); }],
      ['uiAccentHex', (value) => setAccent(value, 'hex')],
      ['uiPersonaPrompt', (value) => {
        uiDraft.persona.prompt = value;
        uiDraft.persona.preset = 'libre';
        renderPresets('libre');
      }],
      ['uiCss', (value) => { uiDraft.theme.customCss = value; }],
    ];
    for (const [id, apply] of textFields) {
      const input = $(id);
      input.addEventListener('input', () => {
        apply(input.value);
        if (id !== 'uiCss') applyUi(uiDraft);
        if (id === 'uiCss') applySkin(uiDraft);
      });
    }

    $('uiAccent').addEventListener('input', () => setAccent($('uiAccent').value, 'color'));
    $('uiPersonaOn').addEventListener('change', () => {
      uiDraft.persona.enabled = $('uiPersonaOn').checked;
      applyUi(uiDraft);
    });
    $('uiDensity').addEventListener('change', () => {
      uiDraft.theme.density = $('uiDensity').value;
      applyUi(uiDraft);
    });
    $('uiFont').addEventListener('change', () => {
      uiDraft.typography.font = $('uiFont').value;
      applyUi(uiDraft);
    });
    $('uiMenuNewChat').addEventListener('change', () => {
      uiDraft.menu.newChat = $('uiMenuNewChat').checked;
      applyUi(uiDraft);
    });
    $('uiMenuSearch').addEventListener('change', () => {
      uiDraft.menu.search = $('uiMenuSearch').checked;
      applyUi(uiDraft);
    });
    $('uiMenuRecent').addEventListener('change', () => {
      uiDraft.menu.recent = $('uiMenuRecent').checked;
      applyUi(uiDraft);
    });

    syncFromRange('uiGlow', 'uiGlowOut', 'glow');
    syncFromRange('uiBrightness', 'uiBrightnessOut', 'brightness');
    syncFromRange('uiRadius', 'uiRadiusOut', 'radius');
    syncFromRange('uiWidth', 'uiWidthOut', 'width');
    syncFromRange('uiFontSize', 'uiFontSizeOut', 'size');
    syncFromRange('uiLine', 'uiLineOut', 'line');

    for (const [id, out, key] of [
      ['uiBgOpacity', 'uiBgOpacityOut', 'opacity'],
      ['uiBgBlur', 'uiBgBlurOut', 'blur'],
      ['uiBgDim', 'uiBgDimOut', 'dim'],
    ]) {
      $(id).addEventListener('input', () => {
        const value = Number($(id).value);
        $(out).textContent = String(value);
        uiDraft.background[key] = value;
        paintBgPreview(uiDraft.background);
        applyUi(uiDraft);
      });
    }
    $('uiBgFit').addEventListener('change', () => {
      uiDraft.background.fit = $('uiBgFit').value;
      paintBgPreview(uiDraft.background);
      applyUi(uiDraft);
    });
    $('uiBgPosition').addEventListener('change', () => {
      uiDraft.background.position = $('uiBgPosition').value;
      paintBgPreview(uiDraft.background);
      applyUi(uiDraft);
    });
    $('uiBgFixed').addEventListener('change', () => {
      uiDraft.background.fixed = $('uiBgFixed').checked;
      applyUi(uiDraft);
    });
    $('uiBgPick').addEventListener('click', () => $('uiBgFile').click());
    $('uiBgFile').addEventListener('change', () => {
      const file = $('uiBgFile').files && $('uiBgFile').files[0];
      $('uiBgFile').value = '';
      uploadBackgroundFile(file);
    });
    $('uiBgClear').addEventListener('click', () => {
      uiDraft.background.image = '';
      paintBgPreview(uiDraft.background);
      applyUi(uiDraft);
      setStudioStatus('Fondo quitado. Guarda si quieres conservarlo así.', '');
    });
    $('uiBgSample').addEventListener('click', useGradientBackground);

    $('uiTemp').addEventListener('input', () => {
      uiDraft.assistant.temperature = Number($('uiTemp').value);
      $('uiTempOut').textContent = $('uiTemp').value.replace('.', ',');
    });
    $('uiMaxTokens').addEventListener('change', () => {
      uiDraft.assistant.maxTokens = Number($('uiMaxTokens').value) || 0;
    });
    $('uiLength').addEventListener('change', () => {
      uiDraft.assistant.responseLength = $('uiLength').value;
    });
    $('uiEmojis').addEventListener('change', () => {
      uiDraft.assistant.emojis = $('uiEmojis').value;
    });
    $('uiSuggestions').addEventListener('change', () => {
      uiDraft.assistant.suggestions = $('uiSuggestions').checked;
      applyUi(uiDraft);
    });
    $('uiVoice').addEventListener('change', () => {
      uiDraft.assistant.voice = $('uiVoice').checked;
      if ($('uiVoice').checked) {
        $('uiVoiceName').focus();
        speakText('Voz lista. Así leeré las respuestas.', true);
      } else if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    });
    $('uiVoiceName').addEventListener('change', () => {
      uiDraft.assistant.voiceName = $('uiVoiceName').value;
      if (uiDraft.assistant.voice) speakText('Así suena esta voz.', true);
    });
    $('uiSound').addEventListener('change', () => {
      uiDraft.assistant.sound = $('uiSound').checked;
      if ($('uiSound').checked) playDoneSound(true);
    });
    $('uiNotify').addEventListener('change', () => {
      uiDraft.assistant.notify = $('uiNotify').checked;
      storage.set('sharia-notify', $('uiNotify').checked ? '1' : '0');
      if ($('uiNotify').checked && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    });
    $('uiModel').addEventListener('change', () => {
      uiDraft.assistant.model = $('uiModel').value;
      applyUi(uiDraft);
    });

    const swatches = ['#ffffff', '#8b7cff', '#4fd1ff', '#b6f36b', '#ffc857', '#ff8fb8', '#ff6b6b', '#5b9dff'];
    const box = $('uiSwatches');
    for (const color of swatches) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'studio-swatch';
      swatch.dataset.color = color;
      swatch.style.background = color;
      swatch.title = color;
      swatch.setAttribute('aria-label', `Usar el color ${color}`);
      swatch.addEventListener('click', () => setAccent(color, 'both'));
      box.append(swatch);
    }

    $('uiAvatarPick').addEventListener('click', () => $('uiAvatarFile').click());
    $('uiLogoPick').addEventListener('click', () => $('uiLogoFile').click());
    $('uiAvatarClear').addEventListener('click', () => {
      uiDraft.identity.avatar = '';
      $('uiAvatarEmoji').value = '';
      paintMark($('uiAvatarPreview'), '', 'IA');
      applyUi(uiDraft);
    });
    $('uiLogoClear').addEventListener('click', () => {
      uiDraft.identity.logo = '';
      $('uiLogoEmoji').value = '';
      paintMark($('uiLogoPreview'), '', '✦');
      applyUi(uiDraft);
    });
    $('uiAvatarFile').addEventListener('change', () => uploadStudioImage('avatar'));
    $('uiLogoFile').addEventListener('change', () => uploadStudioImage('logo'));

    document.querySelectorAll('[data-studio-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('[data-studio-tab]').forEach((node) => node.classList.toggle('is-active', node === tab));
        document.querySelectorAll('[data-studio-pane]').forEach((pane) => {
          pane.classList.toggle('is-active', pane.dataset.studioPane === tab.dataset.studioTab);
        });
      });
    });

    $('studioClose').addEventListener('click', closeStudio);
    $('uiCancel').addEventListener('click', closeStudio);
    $('uiReset').addEventListener('click', resetStudio);
    $('uiSave').addEventListener('click', saveStudio);
    uiDialog.addEventListener('click', (event) => {
      if (event.target === uiDialog) closeStudio();
    });
    uiDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeStudio();
    });
  }

  function uploadStudioImage(kind) {
    const input = $(kind === 'avatar' ? 'uiAvatarFile' : 'uiLogoFile');
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setStudioStatus('Ese archivo no es una imagen.', 'bad');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setStudioStatus('La imagen supera los 6 MB. Usa una más ligera.', 'bad');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        const side = Math.min(image.width, image.height);
        context.drawImage(
          image,
          (image.width - side) / 2,
          (image.height - side) / 2,
          side,
          side,
          0,
          0,
          size,
          size,
        );
        const dataUrl = canvas.toDataURL('image/webp', 0.9);
        if (kind === 'avatar') {
          uiDraft.identity.avatar = dataUrl;
          $('uiAvatarEmoji').value = '';
          paintMark($('uiAvatarPreview'), dataUrl, 'IA');
        } else {
          uiDraft.identity.logo = dataUrl;
          $('uiLogoEmoji').value = '';
          paintMark($('uiLogoPreview'), dataUrl, '✦');
        }
        setStudioStatus('Imagen lista. Guarda para conservarla.', 'ok');
        applyUi(uiDraft);
      };
      image.onerror = () => setStudioStatus('No se pudo leer la imagen.', 'bad');
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function setStudioStatus(text, kind = '') {
    const status = $('uiStatus');
    if (!status) return;
    status.textContent = text;
    status.className = 'studio-status' + (kind ? ` ${kind}` : '');
  }

  function openStudio() {
    if (!state.key) {
      toast('Primero configura tu perfil y la clave de acceso.');
      openProfile(false);
      return;
    }
    uiDraft = uiClone(uiCurrent);
    fillStudio(uiDraft);
    setStudioStatus('Los cambios se ven al instante. Guarda para conservarlos.');
    uiDialog.showModal();
  }

  function closeStudio() {
    uiDraft = uiClone(uiCurrent);
    applyUi(uiCurrent);
    if (uiDialog.open) uiDialog.close();
  }

  function resetStudio() {
    uiDraft = uiClone(UI_DEFAULT);
    fillStudio(uiDraft);
    applyUi(uiDraft);
    setStudioStatus('Valores de fábrica cargados. Pulsa «Guardar cambios».');
  }

  async function saveStudio() {
    const button = $('uiSave');
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Guardando…';
    setStudioStatus('');
    try {
      const response = await fetch('/v1/ui', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-api-key': state.key },
        body: JSON.stringify({ ui: uiDraft }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error?.message ?? `Error HTTP ${response.status}`);
      }
      const data = await response.json();
      uiCurrent = uiMerge(data.ui);
      uiDraft = uiClone(uiCurrent);
      applyUi(uiCurrent);
      fillStudio(uiCurrent);
      storage.set('sharia-notify', uiCurrent.assistant.notify ? '1' : '0');
      if ($('pNotify')) $('pNotify').checked = uiCurrent.assistant.notify;
      setStudioStatus('Guardado. Se aplica al instante en este PC.', 'ok');
      toast('Personalización guardada.');
      setTimeout(() => {
        if (uiDialog.open) uiDialog.close();
      }, 450);
    } catch (error) {
      setStudioStatus(error.message || 'No se pudo guardar.', 'bad');
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  async function loadUi() {
    if (!state.key) return;
    try {
      const response = await fetch('/v1/ui', { headers: { 'x-api-key': state.key } });
      if (!response.ok) return;
      const data = await response.json();
      if (data.ui) {
        uiCurrent = uiMerge(data.ui);
        uiDraft = uiClone(uiCurrent);
        applyUi(uiCurrent);
      }
    } catch {
      /* Sin conexión con el servidor: se queda el aspecto por defecto. */
    }
  }

  function bindStudio() {
    bindStudioFields();
    bindDesign();
    loadVoices();
    $('studioOpen').addEventListener('click', openStudio);
  }

  /* ----------------------------- Eventos ---------------------------- */

  function bindEvents() {
    bindStudio();
    $('sidebarToggle').addEventListener('click', toggleSidebar);
    $('sideClose').addEventListener('click', () => {
      if (isMobile()) closeSidebarOnMobile();
      else {
        document.body.classList.add('sidebar-hidden');
        storage.set('mi-api-sidebar', 'hidden');
      }
    });
    $('scrim').addEventListener('click', closeSidebarOnMobile);
    $('newChatBtn').addEventListener('click', newChat);
    $('profileBtn').addEventListener('click', () => openProfile(false));
    $('usageBadge').addEventListener('click', refreshUsage);
    $('openMemory').addEventListener('click', () => openData('memory'));
    $('openTasks').addEventListener('click', () => openData('tasks'));
    $('dataClose').addEventListener('click', () => dataDialog.close());
    $('tabMemory').addEventListener('click', () => setDataTab('memory'));
    $('tabTasks').addEventListener('click', () => setDataTab('tasks'));
    $('memoryForm').addEventListener('submit', saveMemory);
    $('taskForm').addEventListener('submit', saveTask);
    dataDialog.addEventListener('click', (event) => {
      if (event.target === dataDialog) dataDialog.close();
    });

    chatSearchEl.addEventListener('input', () => {
      state.search = chatSearchEl.value;
      renderChatList();
    });

    inputEl.addEventListener('input', autoResize);
    inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        if (!state.busy) send(inputEl.value);
      }
    });

    sendBtn.addEventListener('click', () => {
      if (state.busy) {
        state.controller?.abort();
        return;
      }
      send(inputEl.value);
    });

    modelSelect.addEventListener('change', () => {
      state.model = modelSelect.value;
      storage.set('mi-api-model', state.model);
    });

    modeToggle.addEventListener('click', requestDanger);
    dangerBtn.addEventListener('click', requestDanger);
    $('dangerCancel').addEventListener('click', () => dangerDialog.close());
    $('dangerConfirm').addEventListener('click', () => {
      dangerAccepted = true;
      dangerDialog.close();
      setMode('auto');
    });
    dangerDialog.addEventListener('click', (event) => {
      if (event.target === dangerDialog) dangerDialog.close();
    });

    unlimitedBtn.addEventListener('click', requestUnlimited);
    $('unlimitedCancel').addEventListener('click', () => unlimitedDialog.close());
    unlimitedConfirm.addEventListener('click', advanceUnlimited);
    unlimitedDialog.addEventListener('close', () => { unlimitedStep = 0; });
    unlimitedDialog.addEventListener('click', (event) => {
      if (event.target === unlimitedDialog) unlimitedDialog.close();
    });
    $('auditBtn').addEventListener('click', openAudit);
    $('auditClose').addEventListener('click', () => $('auditDialog').close());

    const shotDialog = $('shotDialog');
    shotDialog.addEventListener('click', () => shotDialog.close());

    attachBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      addFiles(fileInput.files);
      fileInput.value = '';
    });

    $('exportChats').addEventListener('click', exportChats);
    $('importChats').addEventListener('click', () => $('chatsFileInput').click());
    $('chatsFileInput').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      try {
        await importChatsFile(file);
      } catch {
        toast('No pude leer ese archivo');
      }
    });

    inputEl.addEventListener('paste', (event) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length) {
        event.preventDefault();
        addFiles(files);
      }
    });

    const composer = $('composer');
    const dropZone = $('messages');
    for (const element of [composer, dropZone]) {
      ['dragenter', 'dragover'].forEach((type) => {
        element.addEventListener(type, (event) => {
          if (!event.dataTransfer?.types?.includes('Files')) return;
          event.preventDefault();
          composer.classList.add('dragover');
        });
      });
      ['dragleave', 'drop'].forEach((type) => {
        element.addEventListener(type, (event) => {
          if (type === 'dragleave' && element.contains(event.relatedTarget)) return;
          event.preventDefault();
          composer.classList.remove('dragover');
          if (type === 'drop') addFiles(event.dataTransfer?.files ?? []);
        });
      });
    }

    $('keyChange').addEventListener('click', () => {
      $('keyAuto').hidden = true;
      $('keyField').hidden = false;
      $('pKey').focus();
      $('pKey').select();
    });

    profileCancel();
    profileForm.addEventListener('submit', saveProfile);
    profileDialog.addEventListener('cancel', (event) => {
      if (profileDialog.dataset.mode === 'onboarding') event.preventDefault();
    });

    mobileQuery.addEventListener('change', () => {
      document.body.classList.remove('sidebar-open');
      if (isMobile()) document.body.classList.remove('sidebar-hidden');
      else applySidebarPreference();
    });
  }

  function profileCancel() {
    $('profileCancel').addEventListener('click', () => {
      if (profileDialog.dataset.mode !== 'onboarding') profileDialog.close();
    });
  }

  async function saveProfile(event) {
    event.preventDefault();

    const typedKey = $('pKey').value.trim();
    const key = $('keyField').hidden ? (state.key || '') : typedKey;
    if (!key) {
      showProfileError('No hay clave de acceso. Abre SharIA desde este PC o usa la clave de «Ver mi clave».');
      return;
    }

    const wantsNotify = $('pNotify').checked;
    if (wantsNotify && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        /* El navegador puede no permitir notificaciones en este contexto. */
      }
    }

    const profile = {
      name: $('pName').value.trim().slice(0, 40),
      language: $('pLang').value,
      country: $('pCountry').value,
      slang: $('pSlang').value,
      tone: $('pTone').value,
      updatedAt: Date.now(),
    };

    const saveButton = $('profileSave');
    const originalLabel = saveButton.textContent;
    saveButton.disabled = true;
    saveButton.textContent = 'Comprobando…';
    $('profileError').hidden = true;

    try {
      const response = await fetch('/v1/models', { headers: { 'x-api-key': key } });
      if (!response.ok) {
        if (response.status === 401) {
          $('keyAuto').hidden = true;
          $('keyField').hidden = false;
        }
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error?.message ?? 'La clave no es válida o el servidor no responde.');
      }
      const data = await response.json();

      state.key = key;
      state.profile = profile;
      storage.set('mi-api-key', key);
      storage.setJSON('mi-api-profile', profile);
      const notifyGranted = wantsNotify && 'Notification' in window && Notification.permission === 'granted';
      storage.set('sharia-notify', notifyGranted ? '1' : '0');

      applyModelList(data);
      refreshProfileUi();
      profileDialog.close();

      if (!getActiveChat()) renderThread();
      refreshUsage();
      loadAgentInfo();
      if (wantsNotify && !notifyGranted) {
        toast('Perfil guardado, pero el navegador bloqueó los avisos');
      } else {
        toast(notifyGranted ? 'Perfil actualizado · avisos activados' : 'Perfil actualizado');
      }
    } catch (error) {
      const message = /fetch|network/i.test(error.message)
        ? 'No se pudo conectar con el servidor. Comprueba que esté arrancado.'
        : error.message;
      showProfileError(message);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = originalLabel;
    }
  }

  function newChat() {
    state.controller?.abort();
    state.activeId = null;
    storage.set('mi-api-active', '');
    clearAttachments();
    renderThread();
    renderChatList();
    closeSidebarOnMobile();
    inputEl.focus();
  }

  /* ------------------------------ Init ------------------------------ */

  async function init() {
    populateProfileOptions();
    refreshProfileUi();
    bindEvents();
    updateModeUi();
    applySidebarPreference();
    renderChatList();

    if (!state.activeId || !state.chats.some((chat) => chat.id === state.activeId)) {
      state.activeId = null;
    }
    renderThread();

    // Un panel puede abrir el chat con una petición ya escrita.
    const initialPrompt = new URLSearchParams(location.search).get('prompt');
    if (initialPrompt) {
      inputEl.value = initialPrompt.slice(0, 4000);
      autoResize();
      history.replaceState(null, '', location.pathname);
    }

    if (!state.profile || !state.key) {
      openProfile(!state.profile);
      return;
    }

    await loadUi();
    await loadModels();
    refreshUsage();
    loadAgentInfo();
    setInterval(refreshUsage, 15_000);
    inputEl.focus();
  }

  init();
})();
