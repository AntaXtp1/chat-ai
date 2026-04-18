/* =============================================
   CIPHER — app.js
   No async/await · No spread · ES6 safe
   ============================================= */

(function () {
  'use strict';

  /* ——— DEFAULT SETTINGS ——— */
  var DEFAULTS = {
    provider: 'openrouter',
    openrouter: {
      apiKey: '',
      defaultModel: 'google/gemini-2.0-flash-exp:free',
      models: [
        { id: 'google/gemini-2.0-flash-exp:free',         name: 'Gemini Flash 2.0',  vision: true  },
        { id: 'meta/llama-3.1-8b-instruct:free',          name: 'Llama 3.1 8B',      vision: false },
        { id: 'mistralai/mistral-7b-instruct:free',       name: 'Mistral 7B',        vision: false }
      ]
    },
    nvidia: {
      defaultModel: 'meta/llama-3.2-11b-vision-instruct',
      models: [
        { id: 'meta/llama-3.2-11b-vision-instruct',         name: 'Llama 3.2 Vision', apiKey: '', vision: true  },
        { id: 'nvidia/llama-3.1-nemotron-70b-instruct',     name: 'Nemotron 70B',     apiKey: '', vision: false },
        { id: 'mistralai/mistral-7b-instruct-v0.3',         name: 'Mistral 7B NIM',   apiKey: '', vision: false }
      ]
    },
    userName: 'User',
    systemPrompt: 'You are a helpful assistant named Cipher.',
    theme: 'obsidian',
    maxHistory: 50
  };

  /* ——— THEME META COLORS ——— */
  var THEME_META = {
    'obsidian':  '#0d0d0f',
    'ember':     '#0f0b08',
    'slate':     '#080c14',
    'rose-ash':  '#0f0809',
    'light':     '#eeece6'
  };

  /* ——— STATE ——— */
  var S = {
    settings: null,
    messages: [],     // current session
    selectedImg: null,// { base64, dataUrl, mime }
    busy: false,
    editingProvider: null,
    editingIndex: -1
  };

  /* ========== STORAGE ========== */
  function loadSettings() {
    try {
      var raw = localStorage.getItem('cipher_cfg');
      if (raw) return deepMerge(DEFAULTS, JSON.parse(raw));
    } catch (e) {}
    return deepCopy(DEFAULTS);
  }

  function saveCfg() {
    try { localStorage.setItem('cipher_cfg', JSON.stringify(S.settings)); } catch (e) {}
  }

  function loadHistory() {
    try {
      var raw = localStorage.getItem('cipher_hist');
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return [];
  }

  function saveHistory(hist) {
    try { localStorage.setItem('cipher_hist', JSON.stringify(hist)); } catch (e) {}
  }

  function deepCopy(o) { return JSON.parse(JSON.stringify(o)); }

  function deepMerge(base, over) {
    var r = deepCopy(base);
    for (var k in over) {
      if (!over.hasOwnProperty(k)) continue;
      if (over[k] !== null && typeof over[k] === 'object' && !Array.isArray(over[k])) {
        r[k] = deepMerge(base[k] || {}, over[k]);
      } else {
        r[k] = over[k];
      }
    }
    return r;
  }

  /* ========== INIT ========== */
  function init() {
    S.settings = loadSettings();
    applyTheme(S.settings.theme);
    bindEvents();
    syncSettingsUI();
    renderHistoryList();
    updateModelPill();
    updateAttachState();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  }

  /* ========== THEME ========== */
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var meta = document.getElementById('metaTheme');
    if (meta) meta.content = THEME_META[t] || '#0d0d0f';
  }

  /* ========== NAVIGATION ========== */
  function bindEvents() {

    /* Nav buttons */
    var navBtns = document.querySelectorAll('.nav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          switchView(btn.getAttribute('data-view'));
        });
      })(navBtns[i]);
    }

    /* New chat */
    var newBtn = document.getElementById('newChatBtn');
    if (newBtn) newBtn.addEventListener('click', newChat);

    /* Model pill */
    var pill = document.getElementById('modelPillBtn');
    var dropdown = document.getElementById('modelDropdown');
    if (pill) pill.addEventListener('click', function (e) {
      e.stopPropagation();
      renderModelDropdown();
      dropdown.classList.add('show');
    });
    if (dropdown) dropdown.addEventListener('click', function (e) {
      if (e.target === dropdown) dropdown.classList.remove('show');
    });

    /* Send */
    var sendBtn = document.getElementById('sendBtn');
    if (sendBtn) sendBtn.addEventListener('click', sendMsg);

    /* Input textarea */
    var input = document.getElementById('msgInput');
    if (input) {
      input.addEventListener('keypress', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMsg();
        }
      });
      input.addEventListener('input', autoResize.bind(input));
    }

    /* Attach image */
    var attachBtn = document.getElementById('attachBtn');
    var fileInput = document.getElementById('fileInput');
    if (attachBtn) attachBtn.addEventListener('click', function () {
      if (!attachBtn.classList.contains('disabled')) fileInput.click();
    });
    if (fileInput) fileInput.addEventListener('change', onFileSelect);

    var rmBtn = document.getElementById('rmImgBtn');
    if (rmBtn) rmBtn.addEventListener('click', clearImg);

    /* Settings provider radio */
    var radios = document.querySelectorAll('input[name="provider"]');
    for (var j = 0; j < radios.length; j++) {
      radios[j].addEventListener('change', onProviderChange);
    }

    /* Add model buttons */
    var addOR = document.getElementById('addOrModel');
    if (addOR) addOR.addEventListener('click', function () { openModelModal('openrouter', -1); });
    var addNV = document.getElementById('addNvModel');
    if (addNV) addNV.addEventListener('click', function () { openModelModal('nvidia', -1); });

    /* Save settings */
    var saveBtn = document.getElementById('saveSettBtn');
    if (saveBtn) saveBtn.addEventListener('click', saveSettings);

    /* Theme tiles */
    var tiles = document.querySelectorAll('.theme-tile');
    for (var k = 0; k < tiles.length; k++) {
      (function (tile) {
        tile.addEventListener('click', function () {
          var all = document.querySelectorAll('.theme-tile');
          for (var x = 0; x < all.length; x++) all[x].classList.remove('active');
          tile.classList.add('active');
          applyTheme(tile.getAttribute('data-theme'));
        });
      })(tiles[k]);
    }

    /* Modal close */
    var mClose = document.getElementById('modalCloseBtn');
    if (mClose) mClose.addEventListener('click', closeModal);

    var saveM = document.getElementById('saveModelBtn');
    if (saveM) saveM.addEventListener('click', handleSaveModel);

    var delM = document.getElementById('delModelBtn');
    if (delM) delM.addEventListener('click', handleDeleteModel);

    /* Eye toggle for all password inputs */
    var eyes = document.querySelectorAll('.eye-btn');
    for (var l = 0; l < eyes.length; l++) {
      (function (eye) {
        eye.addEventListener('click', function () {
          var t = eye.getAttribute('data-target');
          var inp = document.getElementById(t);
          if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
        });
      })(eyes[l]);
    }

    /* Clear all history */
    var clearAll = document.getElementById('clearAllHistBtn');
    if (clearAll) clearAll.addEventListener('click', function () {
      if (!confirm('Yakin hapus semua riwayat?')) return;
      saveHistory([]);
      renderHistoryList();
      toast('Semua riwayat dihapus');
    });
  }

  function switchView(viewId) {
    var views = document.querySelectorAll('.view');
    for (var i = 0; i < views.length; i++) views[i].classList.remove('active');

    var target = document.getElementById(viewId);
    if (target) target.classList.add('active');

    var navBtns = document.querySelectorAll('.nav-btn');
    for (var j = 0; j < navBtns.length; j++) {
      navBtns[j].classList.toggle('active', navBtns[j].getAttribute('data-view') === viewId);
    }

    var shell = document.getElementById('shell');
    var inputBar = document.getElementById('inputBar');
    var isChat = viewId === 'viewChat';

    if (inputBar) inputBar.style.display = isChat ? 'block' : 'none';
    if (shell) shell.classList.toggle('has-input', isChat);

    if (viewId === 'viewHistory') renderHistoryList();
  }

  /* ========== NEW CHAT ========== */
  function newChat() {
    if (S.messages.length > 0) persistSession();
    S.messages = [];
    clearImg();

    var list = document.getElementById('messagesList');
    list.innerHTML = '<div class="welcome-wrap" id="welcomeWrap">' +
      '<div class="welcome-hex">⬡</div>' +
      '<h1 class="welcome-title">CIPHER</h1>' +
      '<p class="welcome-sub">Tanya apa saja</p>' +
      '</div>';

    var inp = document.getElementById('msgInput');
    if (inp) { inp.value = ''; autoResize.call(inp); }
  }

  /* ========== SEND MESSAGE ========== */
  function sendMsg() {
    if (S.busy) return;

    var inp = document.getElementById('msgInput');
    var text = inp.value.trim();
    if (!text && !S.selectedImg) return;

    var cfg = S.settings;
    var model = getActiveModel();

    /* Validate API key */
    if (cfg.provider === 'openrouter' && !cfg.openrouter.apiKey) {
      toast('API Key OpenRouter belum diisi di Setelan');
      return;
    }
    if (cfg.provider === 'nvidia' && !model.apiKey) {
      toast('API Key NVIDIA untuk model ini belum diisi');
      return;
    }
    if (!model.id) {
      toast('Belum ada model dipilih. Cek Setelan dulu brok');
      return;
    }

    /* Hide welcome */
    var welcome = document.getElementById('welcomeWrap');
    if (welcome) welcome.style.display = 'none';

    /* Build user message */
    var userMsg;
    if (S.selectedImg && model.vision) {
      userMsg = {
        role: 'user',
        content: [
          { type: 'text', text: text || 'Apa ini?' },
          { type: 'image_url', image_url: { url: 'data:' + S.selectedImg.mime + ';base64,' + S.selectedImg.base64 } }
        ],
        _text: text || 'Apa ini?',
        _imgUrl: S.selectedImg.dataUrl
      };
    } else {
      userMsg = { role: 'user', content: text, _text: text };
    }

    S.messages.push(userMsg);
    trimMessages();

    renderBubble(userMsg, true);
    inp.value = '';
    autoResize.call(inp);
    clearImg();

    var typing = addTyping();
    S.busy = true;
    document.getElementById('sendBtn').disabled = true;

    callAPI(S.messages, model).then(function (reply) {
      removeEl(typing);
      S.busy = false;
      document.getElementById('sendBtn').disabled = false;

      var aiMsg = { role: 'assistant', content: reply, _text: reply };
      S.messages.push(aiMsg);
      trimMessages();
      renderBubble(aiMsg, false);
      scrollBottom();
    }).catch(function (err) {
      removeEl(typing);
      S.busy = false;
      document.getElementById('sendBtn').disabled = false;

      var errText = (err && err.message) ? err.message : 'Terjadi kesalahan';
      toast('Error: ' + errText.substring(0, 55));

      var errMsg = { role: 'assistant', content: '⚠️ ' + errText, _text: '⚠️ ' + errText, _err: true };
      S.messages.push(errMsg);
      renderBubble(errMsg, false);
      scrollBottom();
    });

    scrollBottom();
  }

  /* ========== API CALL ========== */
  function callAPI(messages, model) {
    var cfg = S.settings;
    var apiMsgs = [];

    if (cfg.systemPrompt) {
      apiMsgs.push({ role: 'system', content: cfg.systemPrompt });
    }

    for (var i = 0; i < messages.length; i++) {
      apiMsgs.push({ role: messages[i].role, content: messages[i].content });
    }

    var url, headers;

    if (cfg.provider === 'openrouter') {
      url = 'https://openrouter.ai/api/v1/chat/completions';
      headers = {
        'Authorization': 'Bearer ' + cfg.openrouter.apiKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': window.location.origin || 'https://cipher.local',
        'X-Title': 'Cipher'
      };
    } else {
      url = 'https://integrate.api.nvidia.com/v1/chat/completions';
      headers = {
        'Authorization': 'Bearer ' + model.apiKey,
        'Content-Type': 'application/json'
      };
    }

    var body = JSON.stringify({
      model: model.id,
      messages: apiMsgs,
      max_tokens: 1024,
      temperature: 0.7
    });

    return fetch(url, { method: 'POST', headers: headers, body: body }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) {
          var msg = (data.error && data.error.message) ? data.error.message : ('HTTP ' + res.status);
          throw new Error(msg);
        }
        if (!data.choices || !data.choices[0]) throw new Error('Response tidak valid');
        return data.choices[0].message.content || '';
      });
    });
  }

  /* ========== RENDER BUBBLES ========== */
  function renderBubble(msg, isUser) {
    var list = document.getElementById('messagesList');
    var wrapper = document.createElement('div');
    wrapper.className = 'msg ' + (isUser ? 'user' : 'ai') + (msg._err ? ' error' : '');

    /* Role label */
    var role = document.createElement('div');
    role.className = 'msg-role';
    role.textContent = isUser ? (S.settings.userName || 'User') : getActiveModel().name;
    wrapper.appendChild(role);

    /* Image (if user sent one) */
    if (msg._imgUrl) {
      var img = document.createElement('img');
      img.className = 'msg-image';
      img.src = msg._imgUrl;
      wrapper.appendChild(img);
    }

    /* Bubble */
    var bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = msg._text || String(msg.content);
    wrapper.appendChild(bubble);

    /* Time */
    var t = document.createElement('div');
    t.className = 'msg-time';
    t.textContent = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    wrapper.appendChild(t);

    list.appendChild(wrapper);
  }

  function addTyping() {
    var list = document.getElementById('messagesList');
    var wrap = document.createElement('div');
    wrap.className = 'msg ai typing-wrap';
    wrap.id = 'typingEl';

    var role = document.createElement('div');
    role.className = 'msg-role';
    role.textContent = getActiveModel().name;
    wrap.appendChild(role);

    var dots = document.createElement('div');
    dots.className = 'typing-dots';
    dots.innerHTML = '<div class="dot"></div><div class="dot"></div><div class="dot"></div>';
    wrap.appendChild(dots);

    list.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  function scrollBottom() {
    var chat = document.getElementById('viewChat');
    if (chat) setTimeout(function () { chat.scrollTop = chat.scrollHeight; }, 60);
  }

  /* ========== IMAGE HANDLING ========== */
  function onFileSelect(e) {
    var file = e.target.files[0];
    if (!file) return;
    if (!file.type.match('image.*')) { toast('File harus berupa gambar'); return; }

    compressImg(file, function (base64, dataUrl) {
      S.selectedImg = { base64: base64, dataUrl: dataUrl, mime: 'image/jpeg' };
      var strip = document.getElementById('imgStrip');
      var thumb = document.getElementById('imgThumb');
      strip.classList.add('show');
      thumb.src = dataUrl;
      document.getElementById('attachBtn').classList.add('active-img');
    });
    e.target.value = '';
  }

  function clearImg() {
    S.selectedImg = null;
    var strip = document.getElementById('imgStrip');
    strip.classList.remove('show');
    document.getElementById('imgThumb').src = '';
    document.getElementById('attachBtn').classList.remove('active-img');
  }

  function compressImg(file, cb) {
    var reader = new FileReader();
    reader.onload = function (e) {
      var img = new Image();
      img.onload = function () {
        var MAX = 512;
        var w = img.width, h = img.height;
        if (w > h) { if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; } }
        else        { if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; } }
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        var dataUrl = c.toDataURL('image/jpeg', 0.6);
        cb(dataUrl.split(',')[1], dataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function updateAttachState() {
    var model = getActiveModel();
    var btn = document.getElementById('attachBtn');
    if (!btn) return;
    btn.classList.toggle('disabled', !model.vision);
    btn.title = model.vision ? 'Lampirkan Gambar' : 'Model ini tidak support gambar';
    if (!model.vision && S.selectedImg) clearImg();
  }

  /* ========== MODEL DROPDOWN ========== */
  function renderModelDropdown() {
    var box = document.getElementById('modelDropdownBox');
    var cfg = S.settings;
    var models = cfg[cfg.provider].models || [];
    var curId = cfg[cfg.provider].defaultModel;

    box.innerHTML = '';
    if (models.length === 0) {
      box.innerHTML = '<div class="dropdown-item" style="color:var(--text2)">Belum ada model</div>';
      return;
    }

    for (var i = 0; i < models.length; i++) {
      (function (m) {
        var item = document.createElement('div');
        item.className = 'dropdown-item' + (m.id === curId ? ' selected' : '');

        var nameSpan = document.createElement('span');
        nameSpan.textContent = m.name;
        item.appendChild(nameSpan);

        if (m.vision) {
          var tag = document.createElement('span');
          tag.className = 'tag';
          tag.textContent = '📷 vision';
          item.appendChild(tag);
        }

        item.addEventListener('click', function () {
          cfg[cfg.provider].defaultModel = m.id;
          document.getElementById('modelDropdown').classList.remove('show');
          updateModelPill();
          updateAttachState();
        });

        box.appendChild(item);
      })(models[i]);
    }
  }

  function updateModelPill() {
    var m = getActiveModel();
    var el = document.getElementById('modelPillName');
    if (el) el.textContent = m.name || 'No Model';
  }

  function getActiveModel() {
    var cfg = S.settings;
    var p = cfg[cfg.provider];
    var models = p.models || [];
    var defId = p.defaultModel;
    for (var i = 0; i < models.length; i++) {
      if (models[i].id === defId) return models[i];
    }
    return models[0] || { id: '', name: 'No Model', vision: false };
  }

  /* ========== HISTORY ========== */
  function persistSession() {
    if (S.messages.length === 0) return;
    var hist = loadHistory();

    var firstUser = null;
    for (var i = 0; i < S.messages.length; i++) {
      if (S.messages[i].role === 'user') { firstUser = S.messages[i]; break; }
    }
    var title = firstUser
      ? (firstUser._text || 'Chat dengan gambar').substring(0, 65)
      : 'Sesi chat';

    var session = {
      id: Date.now().toString(),
      title: title,
      model: getActiveModel().name || getActiveModel().id,
      date: new Date().toLocaleDateString('id-ID'),
      messages: deepCopy(S.messages)
    };

    hist.unshift(session);
    if (hist.length > 30) hist = hist.slice(0, 30);
    saveHistory(hist);
  }

  function renderHistoryList() {
    var listEl = document.getElementById('historyList');
    var hist = loadHistory();

    if (hist.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Belum ada riwayat chat</div>';
      return;
    }

    listEl.innerHTML = '';
    for (var i = 0; i < hist.length; i++) {
      (function (sess) {
        var item = document.createElement('div');
        item.className = 'hist-item';

        var title = document.createElement('div');
        title.className = 'hist-title';
        title.textContent = sess.title;

        var meta = document.createElement('div');
        meta.className = 'hist-meta';
        meta.innerHTML = '<span>' + esc(sess.date) + '</span><span>' + esc(sess.model) + '</span><span>' + sess.messages.length + ' pesan</span>';

        var footer = document.createElement('div');
        footer.className = 'hist-footer';

        var delBtn = document.createElement('button');
        delBtn.className = 'btn-text danger';
        delBtn.textContent = 'Hapus';
        delBtn.style.fontSize = '11px';
        footer.appendChild(delBtn);

        item.appendChild(title);
        item.appendChild(meta);
        item.appendChild(footer);

        /* Load session on click (not on delete btn) */
        item.addEventListener('click', function (e) {
          if (e.target === delBtn) return;
          loadSession(sess);
        });

        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var h = loadHistory().filter(function (s) { return s.id !== sess.id; });
          saveHistory(h);
          renderHistoryList();
          toast('Session dihapus');
        });

        listEl.appendChild(item);
      })(hist[i]);
    }
  }

  function loadSession(sess) {
    if (S.messages.length > 0) persistSession();
    S.messages = deepCopy(sess.messages);

    var list = document.getElementById('messagesList');
    list.innerHTML = '';
    for (var i = 0; i < S.messages.length; i++) {
      renderBubble(S.messages[i], S.messages[i].role === 'user');
    }

    switchView('viewChat');
    scrollBottom();
  }

  function trimMessages() {
    var max = parseInt(S.settings.maxHistory) || 50;
    if (S.messages.length > max) {
      S.messages = S.messages.slice(S.messages.length - max);
    }
  }

  /* ========== SETTINGS UI ========== */
  function syncSettingsUI() {
    var cfg = S.settings;

    /* Provider */
    var provEl = document.getElementById(cfg.provider === 'openrouter' ? 'provOR' : 'provNV');
    if (provEl) provEl.checked = true;
    toggleProviderCards(cfg.provider);

    /* OR key */
    var orKey = document.getElementById('orKey');
    if (orKey) orKey.value = cfg.openrouter.apiKey || '';

    /* Model lists */
    renderORList();
    renderNVList();

    /* General */
    var name = document.getElementById('setName');
    if (name) name.value = cfg.userName || '';
    var prompt = document.getElementById('setPrompt');
    if (prompt) prompt.value = cfg.systemPrompt || '';
    var maxH = document.getElementById('setMaxHist');
    if (maxH) maxH.value = String(cfg.maxHistory || 50);

    /* Theme */
    var tiles = document.querySelectorAll('.theme-tile');
    for (var i = 0; i < tiles.length; i++) {
      tiles[i].classList.toggle('active', tiles[i].getAttribute('data-theme') === cfg.theme);
    }
    applyTheme(cfg.theme);
  }

  function onProviderChange() {
    var checked = document.querySelector('input[name="provider"]:checked');
    if (checked) toggleProviderCards(checked.value);
  }

  function toggleProviderCards(prov) {
    var cardOR = document.getElementById('cardOR');
    var cardNV = document.getElementById('cardNV');
    if (cardOR) cardOR.classList.toggle('hidden', prov !== 'openrouter');
    if (cardNV) cardNV.classList.toggle('hidden', prov !== 'nvidia');
  }

  function renderORList() {
    var el = document.getElementById('orModelsList');
    if (!el) return;
    var models = S.settings.openrouter.models || [];
    el.innerHTML = '';
    for (var i = 0; i < models.length; i++) {
      el.appendChild(makeModelRow(models[i], 'openrouter', i));
    }
  }

  function renderNVList() {
    var el = document.getElementById('nvModelsList');
    if (!el) return;
    var models = S.settings.nvidia.models || [];
    el.innerHTML = '';
    for (var i = 0; i < models.length; i++) {
      el.appendChild(makeModelRow(models[i], 'nvidia', i));
    }
  }

  function makeModelRow(m, prov, idx) {
    var row = document.createElement('div');
    row.className = 'model-row';

    var info = document.createElement('div');
    info.className = 'model-row-info';
    info.innerHTML = '<div class="model-row-name">' + esc(m.name) + '</div>' +
      '<div class="model-row-id">' + esc(m.id) + '</div>';

    var right = document.createElement('div');
    right.className = 'model-row-right';

    if (m.vision) {
      var badge = document.createElement('span');
      badge.className = 'badge-v';
      badge.textContent = 'VISION';
      right.appendChild(badge);
    }

    var editBtn = document.createElement('button');
    editBtn.className = 'edit-btn';
    editBtn.textContent = '✎';
    editBtn.addEventListener('click', function () { openModelModal(prov, idx); });
    right.appendChild(editBtn);

    row.appendChild(info);
    row.appendChild(right);
    return row;
  }

  function saveSettings() {
    var cfg = S.settings;

    var checkedProv = document.querySelector('input[name="provider"]:checked');
    if (checkedProv) cfg.provider = checkedProv.value;

    var orKey = document.getElementById('orKey');
    if (orKey) cfg.openrouter.apiKey = orKey.value.trim();

    var name = document.getElementById('setName');
    if (name) cfg.userName = name.value.trim() || 'User';

    var prompt = document.getElementById('setPrompt');
    if (prompt) cfg.systemPrompt = prompt.value;

    var maxH = document.getElementById('setMaxHist');
    if (maxH) cfg.maxHistory = parseInt(maxH.value) || 50;

    /* Theme */
    var activeTile = document.querySelector('.theme-tile.active');
    if (activeTile) cfg.theme = activeTile.getAttribute('data-theme');

    /* Ensure defaults are set */
    if (!cfg.openrouter.defaultModel && cfg.openrouter.models.length > 0) {
      cfg.openrouter.defaultModel = cfg.openrouter.models[0].id;
    }
    if (!cfg.nvidia.defaultModel && cfg.nvidia.models.length > 0) {
      cfg.nvidia.defaultModel = cfg.nvidia.models[0].id;
    }

    saveCfg();
    applyTheme(cfg.theme);
    updateModelPill();
    updateAttachState();
    toast('Pengaturan tersimpan ✓');
  }

  /* ========== MODEL MODAL ========== */
  function openModelModal(prov, idx) {
    S.editingProvider = prov;
    S.editingIndex = idx;

    var isEdit = idx >= 0;
    document.getElementById('modalTitle').textContent = isEdit ? 'Edit Model' : 'Tambah Model';

    var mKeyField = document.getElementById('mKeyField');
    mKeyField.classList.toggle('hidden', prov !== 'nvidia');

    var delBtn = document.getElementById('delModelBtn');
    delBtn.classList.toggle('hidden', !isEdit);

    if (isEdit) {
      var m = S.settings[prov].models[idx];
      document.getElementById('mName').value = m.name || '';
      document.getElementById('mId').value = m.id || '';
      document.getElementById('mVision').checked = !!m.vision;
      document.getElementById('mKey').value = (prov === 'nvidia' && m.apiKey) ? m.apiKey : '';
    } else {
      document.getElementById('mName').value = '';
      document.getElementById('mId').value = '';
      document.getElementById('mVision').checked = false;
      document.getElementById('mKey').value = '';
    }

    document.getElementById('modelModal').classList.add('show');
  }

  function closeModal() {
    document.getElementById('modelModal').classList.remove('show');
  }

  function handleSaveModel() {
    var prov = S.editingProvider;
    var idx = S.editingIndex;
    var name = document.getElementById('mName').value.trim();
    var id = document.getElementById('mId').value.trim();
    var vision = document.getElementById('mVision').checked;
    var apiKey = document.getElementById('mKey').value.trim();

    if (!name || !id) { toast('Nama & Model ID wajib diisi'); return; }

    var model = { id: id, name: name, vision: vision };
    if (prov === 'nvidia') model.apiKey = apiKey;

    var models = S.settings[prov].models;

    if (idx >= 0) {
      models[idx] = model;
    } else {
      if (models.length >= 10) { toast('Maks 10 model per provider'); return; }
      models.push(model);
      if (!S.settings[prov].defaultModel) S.settings[prov].defaultModel = id;
    }

    closeModal();
    if (prov === 'openrouter') renderORList();
    else renderNVList();
    toast('Model disimpan');
  }

  function handleDeleteModel() {
    if (!confirm('Hapus model ini?')) return;
    var prov = S.editingProvider;
    var idx = S.editingIndex;
    var models = S.settings[prov].models;
    var deleted = models.splice(idx, 1)[0];

    /* Fix default if needed */
    if (deleted.id === S.settings[prov].defaultModel) {
      S.settings[prov].defaultModel = models.length > 0 ? models[0].id : '';
    }

    closeModal();
    if (prov === 'openrouter') renderORList();
    else renderNVList();
    toast('Model dihapus');
  }

  /* ========== UTILS ========== */
  function autoResize() {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 110) + 'px';
  }

  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function esc(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function removeEl(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  /* ========== BOOT ========== */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
