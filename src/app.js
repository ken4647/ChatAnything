// ============================================================
//  STATE
// ============================================================
const THEME_KEY = 'ai_chat_theme';
const state = {
    conversations: [],
    currentId: null,
    config: {
        providers: [],
        systemPrompt: '你是一个有用的AI助手，请用中文回答用户的问题。',
        temperature: 0.7,
        maxTokens: 2048,
        defaultProvider: 0,
        defaultModel: ''
    },
    selectedProviderIndex: -1,
    selectedModel: '',
    configSource: 'local',
    editingIndex: null,
    thinkingEnabled: localStorage.getItem('ai_chat_thinking') === 'true',
    activeStreams: {},  // { convId: AbortController }
};

function getCurrentTheme() {
    const allowed = ['light','dark','solarized','sepia','highcontrast'];
    const stored = localStorage.getItem(THEME_KEY);
    if (stored && allowed.includes(stored)) return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
    const allowed = ['light','dark','solarized','sepia','highcontrast'];
    if (!allowed.includes(theme)) theme = 'light';
    // remove previous theme classes
    document.body.classList.remove('dark','theme-solarized','theme-sepia','theme-highcontrast');
    if (theme === 'dark') document.body.classList.add('dark');
    else if (theme === 'solarized') document.body.classList.add('theme-solarized');
    else if (theme === 'sepia') document.body.classList.add('theme-sepia');
    else if (theme === 'highcontrast') document.body.classList.add('theme-highcontrast');

    const btn = document.getElementById('themeToggle');
    if (btn) {
        const icons = {
            light: '🌙', dark: '☀️', solarized: '🍃', sepia: '📖', highcontrast: '⚡'
        };
        const titles = {
            light: '切换主题（当前：浅色）',
            dark: '切换主题（当前：暗色）',
            solarized: '切换主题（当前：Solarized）',
            sepia: '切换主题（当前：暖色）',
            highcontrast: '切换主题（当前：高对比）'
        };
        btn.textContent = icons[theme] || '🌙';
        btn.title = titles[theme] || '切换主题';
    }
    localStorage.setItem(THEME_KEY, theme);
}

function toggleTheme() {
    const allowed = ['light','dark','solarized','sepia','highcontrast'];
    const current = getCurrentTheme();
    const idx = allowed.indexOf(current);
    const next = allowed[(idx + 1) % allowed.length];
    applyTheme(next);
}

function toggleThinking() {
    state.thinkingEnabled = document.getElementById('thinkingCheckbox').checked;
    localStorage.setItem('ai_chat_thinking', state.thinkingEnabled);
}

// ============================================================
//  CONVERSATIONS STORAGE (SERVER)
// ============================================================
async function loadConversations() {
    try {
        const res = await fetch('/api/conversations');
        if (!res.ok) throw new Error('无法读取会话列表');
        return await res.json();
    } catch (err) {
        console.warn('Load conversations failed:', err);
        return [];
    }
}

async function saveConversations() {
    try {
        const res = await fetch('/api/conversations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(state.conversations),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            console.warn('Save conversations failed', res.status, text);
            return false;
        }
        return true;
    } catch (err) {
        console.warn('Save conversations failed:', err);
        return false;
    }
}

// ============================================================
//  SERVER CONFIG API
// ============================================================
const CONFIG_API = '/api/config';

async function fetchServerConfig() {
    try {
        const res = await fetch(CONFIG_API);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const config = await res.json();
        if (config && config.providers) {
            return config;
        }
        return null;
    } catch {
        return null;
    }
}

async function saveConfigToServer(config) {
    try {
        const res = await fetch(CONFIG_API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(config),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const result = await res.json();
        return result.status === 'ok';
    } catch (err) {
        console.error('保存到服务器失败:', err);
        return false;
    }
}

// ============================================================
//  CONFIG MANAGEMENT
// ============================================================
function getActiveProvider() {
    const { providers } = state.config;
    if (state.selectedProviderIndex >= 0 && state.selectedProviderIndex < providers.length) {
        return providers[state.selectedProviderIndex];
    }
    return providers[0] || null;
}

function getActiveModel() {
    const provider = getActiveProvider();
    if (!provider) return '';
    if (state.selectedModel && provider.models.includes(state.selectedModel)) {
        return state.selectedModel;
    }
    return provider.models[0] || '';
}

function getApiSettingsForCall() {
    const provider = getActiveProvider();
    const model = getActiveModel();

    return {
        apiUrl: provider ? provider.apiUrl.replace(/\/+$/, '') : '',
        apiKey: provider ? (provider.apiKey || '') : '',
        model: model,
        systemPrompt: state.config.systemPrompt || '',
        temperature: state.config.temperature ?? 0.7,
        maxTokens: state.config.maxTokens || 2048,
    };
}

function updateProviderSelector() {
    const providerSelect = document.getElementById('providerSelect');
    const modelSelect = document.getElementById('modelSelect');
    const { providers } = state.config;

    providerSelect.innerHTML = providers.map((p, i) =>
        `<option value="${i}" ${i === state.selectedProviderIndex ? 'selected' : ''}>${escapeHtml(p.name || '未命名')}</option>`
    ).join('');

    const activeProvider = getActiveProvider();
    if (activeProvider) {
        modelSelect.innerHTML = activeProvider.models.map(m =>
            `<option value="${escapeHtml(m)}" ${m === state.selectedModel ? 'selected' : ''}>${escapeHtml(m)}</option>`
        ).join('');
        modelSelect.disabled = false;
    } else {
        modelSelect.innerHTML = '<option value="">未配置</option>';
        modelSelect.disabled = true;
    }

    updateHeaderInfo();
}

function updateHeaderInfo() {
    const provider = getActiveProvider();
    const model = getActiveModel();
    const label = document.getElementById('currentModelLabel');
    const badge = document.querySelector('.model-badge');
    if (!badge) return;

    if (provider && model) {
        label.textContent = `${provider.name} › ${model}`;
    } else if (provider) {
        label.textContent = provider.name + ' › 无模型';
    } else {
        label.textContent = '未配置';
    }
}

function onProviderSelectChange() {
    const select = document.getElementById('providerSelect');
    const idx = parseInt(select.value);
    if (!isNaN(idx) && idx >= 0) {
        state.selectedProviderIndex = idx;
        const provider = getActiveProvider();
        if (provider && provider.models.length > 0) {
            state.selectedModel = provider.models[0];
        } else {
            state.selectedModel = '';
        }
        updateProviderSelector();
    }
}

function onModelSelectChange() {
    const select = document.getElementById('modelSelect');
    state.selectedModel = select.value;
    updateHeaderInfo();
}

// ============================================================
//  INIT - Load config and conversations
// ============================================================
async function init() {
    state.conversations = await loadConversations();
    applyTheme(getCurrentTheme());

    const serverConfig = await fetchServerConfig();
    if (serverConfig) {
        state.config = serverConfig;
        state.configSource = 'server';
    } else {
        const localConfig = loadLocalConfig();
        if (localConfig) {
            state.config = migrateOldConfig(localConfig);
        }
        state.configSource = 'local';
    }

    if (state.config.providers.length > 0) {
        const defaultIdx = state.config.defaultProvider ?? 0;
        state.selectedProviderIndex = (defaultIdx >= 0 && defaultIdx < state.config.providers.length)
            ? defaultIdx : 0;
        const provider = state.config.providers[state.selectedProviderIndex];
        if (provider) {
            if (state.config.defaultModel && provider.models.includes(state.config.defaultModel)) {
                state.selectedModel = state.config.defaultModel;
            } else {
                state.selectedModel = provider.models[0] || '';
            }
        }
    }

    updateProviderSelector();

    const thinkingCheck = document.getElementById('thinkingCheckbox');
    if (thinkingCheck) thinkingCheck.checked = state.thinkingEnabled;

    if (state.conversations.length === 0) {
        await newChat();
    } else {
        const lastId = localStorage.getItem('ai_chat_active_id');
        const target = state.conversations.find(c => c.id === lastId) || state.conversations[0];
        switchConversation(target.id);
    }

    renderHistory();
}

// ============================================================
//  LOCAL CONFIG FALLBACK
// ============================================================
function loadLocalConfig() {
    try {
        return JSON.parse(localStorage.getItem('ai_chat_settings')) || null;
    } catch { return null; }
}

function migrateOldConfig(old) {
    const config = {
        providers: [],
        systemPrompt: old.systemPrompt || '你是一个有用的AI助手，请用中文回答用户的问题。',
        temperature: old.temperature ?? 0.7,
        maxTokens: old.maxTokens || 2048,
        defaultProvider: 0,
        defaultModel: old.model || ''
    };

    if (old.apiUrl || old.apiKey || old.model) {
        config.providers.push({
            name: old.providerName || '默认提供商',
            apiUrl: old.apiUrl || '',
            apiKey: old.apiKey || '',
            models: old.model ? [old.model] : ['gpt-3.5-turbo'],
        });
    }

    return config;
}

// ============================================================
//  SETTINGS MODAL
// ============================================================
function openSettings() {
    document.getElementById('systemPrompt').value = state.config.systemPrompt || '';
    document.getElementById('temperature').value = state.config.temperature ?? 0.7;
    document.getElementById('maxTokens').value = state.config.maxTokens || 2048;

    const badge = document.getElementById('configSourceBadge');
    badge.textContent = state.configSource === 'server' ? '💾 服务器' : '💻 本地';
    badge.title = state.configSource === 'server'
        ? '配置保存在服务器上，所有用户共享'
        : '配置仅保存在本地浏览器';

    renderProviderCards();

    const themeSelect = document.getElementById('themeSelect');
    if (themeSelect) {
        themeSelect.value = getCurrentTheme();
    }

    document.getElementById('settingsModal').classList.add('show');
}

function closeSettings() {
    document.getElementById('settingsModal').classList.remove('show');
}

// ============================================================
//  PROVIDER CARDS (Settings UI)
// ============================================================
function renderProviderCards() {
    const container = document.getElementById('providerList');
    container.innerHTML = state.config.providers.map((provider, idx) => `
        <div class="provider-card" data-provider-index="${idx}">
            <div class="provider-card-header">
                <span class="provider-drag-handle">⠿</span>
                <input class="provider-name-input" type="text"
                    value="${escapeHtml(provider.name)}"
                    placeholder="提供商名称"
                    onchange="updateProviderName(${idx}, this.value)"
                    onfocus="this.select()">
                <button class="btn-remove-provider" onclick="removeProvider(${idx})" title="删除此提供商">✕</button>
            </div>

            <div class="form-group">
                <label>API 地址</label>
                <input type="url" value="${escapeHtml(provider.apiUrl)}"
                    placeholder="https://api.openai.com/v1"
                    onchange="updateProviderField(${idx}, 'apiUrl', this.value)">
            </div>

            <div class="form-group">
                <label>API Key</label>
                <div class="api-key-row">
                    <input type="password" value="${escapeHtml(provider.apiKey || '')}"
                        placeholder="sk-..."
                        autocomplete="off"
                        id="providerKey_${idx}"
                        onchange="updateProviderField(${idx}, 'apiKey', this.value)">
                    <button class="btn-toggle-key" onclick="toggleProviderKeyVisibility(${idx})">👁️</button>
                </div>
            </div>

            <div class="form-group">
                <label>模型列表</label>
                <div class="model-tags" id="modelTags_${idx}">
                    ${provider.models.map(m => `
                        <span class="model-tag">
                            ${escapeHtml(m)}
                            <button class="btn-test btn-test-mini" data-model="${escapeHtml(m)}" onclick="testModelConnection(${idx}, this.dataset.model, this)">测试</button>
                            <button class="remove-model-btn" onclick="removeModel(${idx}, '${escapeHtml(m)}')">×</button>
                        </span>
                    `).join('')}
                    <div class="model-add-row">
                        <input type="text" placeholder="添加模型..."
                            id="newModelInput_${idx}"
                            onkeydown="if(event.key==='Enter')addModel(${idx})">
                        <button class="btn-add-model" onclick="addModel(${idx})">+ 添加</button>
                    </div>
                </div>
            </div>
        </div>
    `).join('');
}

function updateProviderName(idx, name) {
    if (state.config.providers[idx]) {
        state.config.providers[idx].name = name.trim() || '未命名';
    }
}

function updateProviderField(idx, field, value) {
    if (state.config.providers[idx]) {
        state.config.providers[idx][field] = value.trim();
    }
}

function toggleProviderKeyVisibility(idx) {
    const input = document.getElementById(`providerKey_${idx}`);
    const btn = input.parentElement.querySelector('.btn-toggle-key');
    if (!input || !btn) return;
    if (input.type === 'password') {
        input.type = 'text';
        btn.textContent = '🙈';
    } else {
        input.type = 'password';
        btn.textContent = '👁️';
    }
}

function addProvider() {
    state.config.providers.push({
        name: '新提供商',
        apiUrl: '',
        apiKey: '',
        models: ['gpt-3.5-turbo'],
    });
    renderProviderCards();
}

function removeProvider(idx) {
    if (state.config.providers.length <= 1) {
        showToast('至少保留一个提供商', 'error');
        return;
    }
    if (!confirm(`确定要删除提供商 "${state.config.providers[idx].name}" 吗？`)) return;
    state.config.providers.splice(idx, 1);
    renderProviderCards();
    if (state.selectedProviderIndex >= state.config.providers.length) {
        state.selectedProviderIndex = state.config.providers.length - 1;
    }
    if (state.selectedProviderIndex === idx) {
        state.selectedProviderIndex = Math.max(0, idx - 1);
        const p = getActiveProvider();
        state.selectedModel = p ? (p.models[0] || '') : '';
    }
    updateProviderSelector();
}

function addModel(idx) {
    const input = document.getElementById(`newModelInput_${idx}`);
    const name = input.value.trim();
    if (!name) return;
    if (state.config.providers[idx].models.includes(name)) {
        showToast('模型已存在', 'error');
        return;
    }
    state.config.providers[idx].models.push(name);
    input.value = '';
    renderProviderCards();
    if (idx === state.selectedProviderIndex) {
        updateProviderSelector();
    }
}

function removeModel(providerIdx, modelName) {
    const provider = state.config.providers[providerIdx];
    if (!provider) return;
    if (provider.models.length <= 1) {
        showToast('至少保留一个模型', 'error');
        return;
    }
    provider.models = provider.models.filter(m => m !== modelName);
    renderProviderCards();
    if (providerIdx === state.selectedProviderIndex && state.selectedModel === modelName) {
        state.selectedModel = provider.models[0] || '';
        updateProviderSelector();
    }
}

// ============================================================
//  SAVE / RESET CONFIG
// ============================================================
async function saveServerConfig() {
    const systemPrompt = document.getElementById('systemPrompt').value.trim();
    const temperature = parseFloat(document.getElementById('temperature').value) || 0.7;
    const maxTokens = parseInt(document.getElementById('maxTokens').value) || 2048;
    const themeSelect = document.getElementById('themeSelect');
    if (themeSelect) applyTheme(themeSelect.value || getCurrentTheme());

    state.config.systemPrompt = systemPrompt;
    state.config.temperature = temperature;
    state.config.maxTokens = maxTokens;

    const validProviders = state.config.providers.filter(p => p.apiUrl && p.apiKey);
    if (validProviders.length === 0) {
        showToast('请至少配置一个有效的 API 提供商（URL + Key）', 'error');
        return;
    }

    const saved = await saveConfigToServer(state.config);
    if (saved) {
        state.configSource = 'server';
        showToast('✅ 配置已保存到服务器，所有用户共享', 'success');
        closeSettings();
        updateProviderSelector();
    } else {
        try {
            localStorage.setItem('ai_chat_settings_fallback', JSON.stringify(state.config));
        } catch {}
        showToast('⚠️ 无法保存到服务器，配置仅在本次会话有效', 'error');
    }
}

async function resetServerConfig() {
    if (!confirm('确定要重置所有配置吗？这将删除所有提供商和设置。')) return;

    const defaultConfig = {
        providers: [
            {
                name: 'OpenAI',
                apiUrl: 'https://api.openai.com/v1',
                apiKey: '',
                models: ['gpt-4o', 'gpt-4o-mini', 'gpt-3.5-turbo'],
            },
        ],
        systemPrompt: '你是一个有用的AI助手，请用中文回答用户的问题。',
        temperature: 0.7,
        maxTokens: 2048,
        defaultProvider: 0,
        defaultModel: '',
    };

    const saved = await saveConfigToServer(defaultConfig);
    if (saved) {
        state.config = defaultConfig;
        state.selectedProviderIndex = 0;
        state.selectedModel = defaultConfig.providers[0].models[0];
        state.configSource = 'server';
        renderProviderCards();
        updateProviderSelector();
        showToast('✅ 配置已重置', 'success');
    } else {
        showToast('❌ 重置失败，请检查服务器连接', 'error');
    }
}

// ============================================================
//  TEST CONNECTION (from modal)
// ============================================================
async function testConnectionFromModal() {
    const providers = state.config.providers;
    const cards = document.querySelectorAll('.provider-card');
    cards.forEach((card, idx) => {
        const nameInput = card.querySelector('.provider-name-input');
        const urlInput = card.querySelector('.form-group input[type="url"]');
        const keyInput = card.querySelector('.api-key-row input[type="password"], .api-key-row input[type="text"]');
        if (nameInput && providers[idx]) providers[idx].name = nameInput.value.trim() || '未命名';
        if (urlInput && providers[idx]) providers[idx].apiUrl = urlInput.value.trim();
        if (keyInput && providers[idx]) providers[idx].apiKey = keyInput.value.trim();
    });

    const valid = providers.filter(p => p.apiUrl && p.apiKey);
    if (valid.length === 0) {
        showToast('请至少填写一个 API 地址和 Key', 'error');
        return;
    }

    const btn = document.querySelector('.btn-test');
    const originalText = btn.textContent;
    btn.textContent = '⏳ 测试中...';
    btn.disabled = true;

    for (const provider of valid) {
        if (!provider.models || provider.models.length === 0) {
            showToast(`⚠️ "${provider.name || '未命名提供商'}" 没有可用模型`, 'error');
            continue;
        }

        for (const model of provider.models) {
            try {
                const response = await fetch(`${provider.apiUrl.replace(/\/+$/, '')}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${provider.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: model,
                        messages: [{ role: 'user', content: '你好，请回复"连接成功"这四个字。' }],
                        max_tokens: 50,
                    }),
                });

                if (!response.ok) {
                    const errorText = await response.text().catch(() => '');
                    throw new Error(`HTTP ${response.status}: ${errorText || response.statusText}`);
                }

                const data = await response.json();
                const reply = data.choices?.[0]?.message?.content || '';
                showToast(`✅ "${provider.name || '未命名提供商'} - ${model}" 连接成功！回复: ${reply.slice(0, 50)}`, 'success');
            } catch (err) {
                showToast(`❌ "${provider.name || '未命名提供商'} - ${model}" 连接失败: ${err.message}`, 'error');
            }
        }
    }

    btn.textContent = originalText;
    btn.disabled = false;
}

async function testModelConnection(providerIdx, model, btnEl) {
    const provider = state.config.providers[providerIdx];
    if (!provider) {
        showToast('未找到提供商', 'error');
        return;
    }

    const card = document.querySelector(`.provider-card[data-provider-index="${providerIdx}"]`);
    if (card) {
        const urlInput = card.querySelector('.form-group input[type="url"]');
        const keyInput = card.querySelector('.api-key-row input[type="password"], .api-key-row input[type="text"]');
        if (urlInput) provider.apiUrl = urlInput.value.trim();
        if (keyInput) provider.apiKey = keyInput.value.trim();
    }

    if (!provider.apiUrl || !provider.apiKey) {
        showToast(`请填写提供商 "${provider.name || '未命名'}" 的 API 地址和 Key`, 'error');
        return;
    }

    const btn = btnEl || (card ? card.querySelector('.btn-test-mini') : null);
    const originalText = btn ? btn.textContent : '测试';
    if (btn) {
        btn.textContent = '⏳ 测试中...';
        btn.disabled = true;
    }

    try {
        const response = await fetch(`${provider.apiUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${provider.apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [{ role: 'user', content: '你好，请回复"连接成功"这四个字。' }],
                max_tokens: 50,
            }),
        });

        if (!response.ok) {
            const errorText = await response.text().catch(() => '');
            throw new Error(`HTTP ${response.status}: ${errorText || response.statusText}`);
        }

        const data = await response.json();
        const reply = data.choices?.[0]?.message?.content || '';
        showToast(`✅ "${provider.name || '未命名提供商'} - ${model}" 连接成功！回复: ${reply.slice(0, 50)}`, 'success');
    } catch (err) {
        showToast(`❌ "${provider.name || '未命名提供商'} - ${model}" 连接失败: ${err.message}`, 'error');
    } finally {
        if (btn) {
            btn.textContent = originalText;
            btn.disabled = false;
        }
    }
}

// ============================================================
//  CONVERSATIONS
// ============================================================
async function newChat() {
    const id = 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const conv = {
        id,
        title: '新对话',
        messages: [],
        createdAt: Date.now(),
    };
    state.conversations.unshift(conv);
    await saveConversations();
    switchConversation(id);
    renderHistory();
    document.getElementById('chatInput').focus();
}

function switchConversation(id) {
    state.currentId = id;
    localStorage.setItem('ai_chat_active_id', id);
    renderMessages();
    renderHistory();
}

async function deleteConversation(id, e) {
    e.stopPropagation();
    if (!confirm('确定要删除这个对话吗？')) return;

    try {
        const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            showToast('删除对话失败：' + text, 'error');
            return;
        }
    } catch (err) {
        showToast('删除对话失败，请检查服务器连接', 'error');
        return;
    }

    state.conversations = state.conversations.filter(c => c.id !== id);

    if (state.conversations.length === 0) {
        await newChat();
    } else {
        if (state.currentId === id) {
            switchConversation(state.conversations[0].id);
        } else {
            renderHistory();
        }
    }
}

function getCurrentConversation() {
    return state.conversations.find(c => c.id === state.currentId);
}

async function updateConversationTitle(id) {
    const conv = state.conversations.find(c => c.id === id);
    if (!conv || conv.messages.length === 0) return;
    const firstUserMsg = conv.messages.find(m => m.role === 'user');
    if (firstUserMsg) {
        const title = firstUserMsg.content.replace(/[\n\r]/g, ' ').slice(0, 30);
        conv.title = title + (firstUserMsg.content.length > 30 ? '...' : '');
        await saveConversations();
        renderHistory();
    }
}

// ============================================================
//  RENDER
// ============================================================
function renderHistory() {
    const container = document.getElementById('chatHistory');
    container.innerHTML = state.conversations.map(c => `
        <div class="chat-history-item ${c.id === state.currentId ? 'active' : ''}" onclick="switchConversation('${c.id}')">
            💬 <span class="history-title">${escapeHtml(c.title)}</span>
            <button class="delete-btn" onclick="deleteConversation('${c.id}', event)" title="删除对话">✕</button>
        </div>
    `).join('');
}

function renderMessages() {
    const container = document.getElementById('messagesInner');
    const conv = getCurrentConversation();

    if (!conv || conv.messages.length === 0) {
        container.innerHTML = `
            <div class="welcome">
                <div class="welcome-icon">✨</div>
                <h2>有什么可以帮你的？</h2>
                <p>我是 AI 助手，可以帮你回答问题、编写代码、分析数据、撰写文档等</p>
                <div class="tips">
                    <div class="tip" onclick="quickPrompt('用Python写一个冒泡排序算法')">💻 写代码</div>
                    <div class="tip" onclick="quickPrompt('解释什么是量子计算')">🔬 解释概念</div>
                    <div class="tip" onclick="quickPrompt('给我一些健康饮食的建议')">🥗 生活建议</div>
                    <div class="tip" onclick="quickPrompt('帮我润色这段文字')">✍️ 文案润色</div>
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = conv.messages.map((msg, i) => {
        if (state.editingIndex === i) {
            return `
        <div class="message ${msg.role}">
            <div class="avatar">${msg.role === 'user' ? '👤' : '🤖'}</div>
            <div class="content">
                <textarea id="editInput_${i}" class="inline-edit">${escapeHtml(msg.content)}</textarea>
                <div class="edit-actions">
                    <button class="btn btn-primary" onclick="saveEditMessage(${i})">保存</button>
                    <button class="btn btn-secondary" onclick="cancelEditMessage()">取消</button>
                    <button class="btn btn-secondary" onclick="deleteMessageAt(${i})">删除</button>
                </div>
            </div>
        </div>
        `;
        }

        const isRaw = msg._showRaw;
        const hasReasoning = msg.reasoning && msg.reasoning.trim();
        const showReasoningBlock = hasReasoning || (msg.role === 'assistant' && state.thinkingEnabled);
        // 思考模式下初始展开推理块，让用户第一时间感知到模型在思考
        const reasoningOpen = hasReasoning || state.thinkingEnabled;
        const reasoningHtml = showReasoningBlock ? `
            <details class="reasoning-block" ${reasoningOpen ? 'open' : ''}>
                <summary class="reasoning-summary">🧠 思考过程 <span class="reasoning-hint">（点击展开/收起）</span></summary>
                <div class="reasoning-body">${escapeHtml(msg.reasoning || '')}</div>
            </details>
        ` : '';

        const contentHtml = msg.role === 'assistant'
            ? (isRaw
                ? `<pre class="raw-content">${escapeHtml(msg.rawContent || msg.content)}</pre>`
                : (msg.html || marked.parse(escapeHtml(msg.content))))
            : (msg.html || marked.parse(escapeHtml(msg.content)));

        const actionButtons = `
            <div style="margin-left:8px;align-self:flex-start;display:flex;flex-direction:column;gap:6px;">
                <button class="btn btn-secondary btn-sm" onclick="startEditMessage(${i})">✏️ 编辑</button>
                <button class="btn btn-secondary btn-sm" onclick="deleteMessageAt(${i})">🗑️ 删除</button>
                ${msg.role === 'assistant' ? `<button class="btn btn-secondary btn-sm" onclick="toggleRawView(${i})">${isRaw ? '📝 渲染' : '📄 原始'}</button>` : ''}
            </div>`;

        return `
        <div class="message ${msg.role}">
            <div class="avatar">${msg.role === 'user' ? '👤' : '🤖'}</div>
            <div class="content">
                ${reasoningHtml}
                <div class="msg-content">${contentHtml}</div>
            </div>
            ${actionButtons}
        </div>
        `;
    }).join('');

    scrollToBottom();
}

function startEditMessage(index) {
    state.editingIndex = index;
    renderMessages();
    const ta = document.getElementById(`editInput_${index}`);
    if (ta) {
        ta.focus();
        ta.selectionStart = ta.value.length;
    }
}

async function saveEditMessage(index) {
    const conv = getCurrentConversation();
    if (!conv) return;
    const ta = document.getElementById(`editInput_${index}`);
    if (!ta) return;
    const newText = ta.value;
    conv.messages[index].content = newText;
    if (conv.messages[index].html) delete conv.messages[index].html;
    state.editingIndex = null;
    await saveConversations();
    renderMessages();
    await updateConversationTitle(conv.id);
}

function cancelEditMessage() {
    state.editingIndex = null;
    renderMessages();
}

function toggleRawView(index) {
    const conv = getCurrentConversation();
    if (!conv || !conv.messages[index]) return;
    conv.messages[index]._showRaw = !conv.messages[index]._showRaw;
    renderMessages();
}

async function deleteMessageAt(index) {
    const conv = getCurrentConversation();
    if (!conv) return;
    if (!confirm('确定删除这条消息吗？')) return;
    conv.messages.splice(index, 1);
    state.editingIndex = null;
    if (conv.messages.length === 0) {
        conv.title = '新对话';
    }
    await saveConversations();
    renderMessages();
    await updateConversationTitle(conv.id);
}

function scrollToBottom() {
    const container = document.getElementById('messagesContainer');
    if (!container) return;
    // 只有在用户已接近底部时才自动滚动
    const threshold = 120;
    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < threshold;
    if (!isNearBottom) return;
    setTimeout(() => {
        container.scrollTop = container.scrollHeight;
    }, 20);
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ============================================================
//  SEND MESSAGE
// ============================================================
async function sendMessage() {
    const input = document.getElementById('chatInput');
    const text = input.value.trim();
    if (!text) return;

    const settings = getApiSettingsForCall();
    if (!settings.apiUrl || !settings.apiKey || !settings.model) {
        showToast('请先在设置中配置 API 提供商和模型', 'error');
        openSettings();
        return;
    }

    input.value = '';
    autoResize(input);

    let conv = getCurrentConversation();
    if (!conv) {
        await newChat();
        conv = getCurrentConversation();
    }

    // 不允许对同一对话重复发送
    if (state.activeStreams[conv.id]) {
        showToast('该对话正在生成中...', 'error');
        return;
    }

    conv.messages.push({ role: 'user', content: text });
    await saveConversations();
    renderMessages();
    scrollToBottom();

    showTypingIndicator();

    const controller = new AbortController();
    state.activeStreams[conv.id] = controller;
    updateSendButton();

    try {
        await callAPI(conv, settings);
    } catch (err) {
        if (err.name === 'AbortError') {
            // 用户主动停止，不做额外处理
        } else {
            removeTypingIndicator();
            const errorMsg = {
                role: 'assistant',
                content: `请求失败: ${err.message}\n\n请检查 API 地址、密钥和网络连接。`,
            };
            conv.messages.push(errorMsg);
            saveConversations();
            renderMessages();
        }
    } finally {
        delete state.activeStreams[conv.id];
        updateSendButton();
        if (conv.id === state.currentId) {
            await updateConversationTitle(conv.id);
            scrollToBottom();
        }
    }
}

function updateSendButton() {
    const currentActive = state.activeStreams[state.currentId];
    document.getElementById('btnSend').style.display = currentActive ? 'none' : 'flex';
    document.getElementById('btnStop').style.display = currentActive ? 'flex' : 'none';
}

function showTypingIndicator() {
    const container = document.getElementById('messagesInner');
    removeTypingIndicator();

    const div = document.createElement('div');
    div.className = 'message assistant';
    div.id = 'typingIndicator';
    div.innerHTML = `
        <div class="avatar">🤖</div>
        <div class="content">
            <div class="typing-indicator">
                <span></span><span></span><span></span>
            </div>
        </div>
    `;
    container.appendChild(div);
    scrollToBottom();
}

function removeTypingIndicator() {
    const el = document.getElementById('typingIndicator');
    if (el) el.remove();
}

function stopGeneration() {
    const controller = state.activeStreams[state.currentId];
    if (controller) {
        controller.abort();
        delete state.activeStreams[state.currentId];
        updateSendButton();
    }
}

// ============================================================
//  API CALL (Streaming)
// ============================================================
async function callAPI(conv, settings) {
    const messages = [];

    if (settings.systemPrompt) {
        messages.push({ role: 'system', content: settings.systemPrompt });
    }

    const recentMessages = conv.messages.slice(-20);
    for (const msg of recentMessages) {
        messages.push({ role: msg.role, content: msg.content });
    }

    const controller = state.activeStreams[conv.id];
    const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            providerIndex: state.selectedProviderIndex,
            model: settings.model,
            messages: messages,
            temperature: settings.temperature ?? 0.7,
            maxTokens: settings.maxTokens || 2048,
            thinking: state.thinkingEnabled,
        }),
        signal: controller?.signal,
    });

    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        let errorMsg = `HTTP ${response.status}`;
        try {
            const errJson = JSON.parse(errorText);
            errorMsg = errJson.error?.message || errJson.error || errorMsg;
        } catch {}
        throw new Error(errorMsg);
    }

    removeTypingIndicator();

    const assistantMsg = { role: 'assistant', content: '', reasoning: '', rawContent: '' };
    conv.messages.push(assistantMsg);
    renderMessages();
    scrollToBottom();

    // 实时更新当前会话的 DOM
    function updateDOM() {
        if (conv.id !== state.currentId) {
            // 用户已切走→数据在后台累积，等切回时 renderMessages() 自然会显示
            return;
        }
        const container = document.getElementById('messagesInner');
        if (!container) return;
        const msgElements = container.querySelectorAll('.message.assistant');
        const lastMsgEl = msgElements[msgElements.length - 1];
        if (!lastMsgEl) {
            // DOM 被外部操作替换了（如切换历史），走完整重绘
            renderMessages();
            scrollToBottom();
            return;
        }

        const reasoningEl = lastMsgEl.querySelector('.reasoning-body');
        const contentEl = lastMsgEl.querySelector('.msg-content');

        // 更新推理内容
        if (reasoningEl && assistantMsg.reasoning) {
            if (!assistantMsg._reasoningExpanded) {
                const detailsEl = reasoningEl.closest('details');
                if (detailsEl) detailsEl.open = true;
                assistantMsg._reasoningExpanded = true;
            }
            reasoningEl.textContent = assistantMsg.reasoning;
        }

        // 更新正文内容
        if (contentEl && assistantMsg.content) {
            contentEl.innerHTML = marked.parse(escapeHtml(assistantMsg.content));
            contentEl.querySelectorAll('pre code').forEach(block => {
                hljs.highlightElement(block);
            });
        }

        scrollToBottom();
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed === 'data: [DONE]') continue;
            if (!trimmed.startsWith('data: ')) continue;

            try {
                const json = JSON.parse(trimmed.slice(6));
                const delta = json.choices?.[0]?.delta || {};
                const reasoningPiece = delta.reasoning_content || '';
                const contentPiece = delta.content || '';
                const fullContent = json.choices?.[0]?.message?.content || '';

                if (reasoningPiece) {
                    assistantMsg.reasoning += reasoningPiece;
                }
                const piece = contentPiece || fullContent || '';
                if (piece) {
                    assistantMsg.content += piece;
                }

                // 仅在用户正在查看此对话时更新 DOM
                if (conv.id === state.currentId) {
                    updateDOM();
                }
            } catch (err) {
            }
        }
    }

    assistantMsg.rawContent = assistantMsg.content;
    assistantMsg._reasoningExpanded = false;
    await saveConversations();

    // 流结束后，如果用户正在查看此对话，执行最终渲染
    if (conv.id === state.currentId) {
        const container = document.getElementById('messagesInner');
        const msgElements = container?.querySelectorAll('.message.assistant');
        const lastMsgEl = msgElements?.[msgElements.length - 1];
        if (lastMsgEl) {
            const reasoningEl = lastMsgEl.querySelector('.reasoning-body');
            const contentEl = lastMsgEl.querySelector('.msg-content');
            if (reasoningEl && assistantMsg.reasoning) {
                reasoningEl.textContent = assistantMsg.reasoning;
            }
            if (contentEl) {
                contentEl.innerHTML = marked.parse(escapeHtml(assistantMsg.content));
                contentEl.querySelectorAll('pre code').forEach(block => {
                    hljs.highlightElement(block);
                    const pre = block.parentElement;
                    if (!pre.querySelector('.copy-btn')) {
                        const btn = document.createElement('button');
                        btn.className = 'copy-btn';
                        btn.textContent = '📋 复制';
                        btn.onclick = () => {
                            navigator.clipboard.writeText(block.textContent).then(() => {
                                btn.textContent = '✅ 已复制';
                                setTimeout(() => { btn.textContent = '📋 复制'; }, 2000);
                            });
                        };
                        pre.appendChild(btn);
                    }
                });
            }
        }
        scrollToBottom();
    }
}

// ============================================================
//  UTILITIES
// ============================================================
function quickPrompt(text) {
    document.getElementById('chatInput').value = text;
    autoResize(document.getElementById('chatInput'));
    sendMessage();
}

function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
}

function autoResize(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 200) + 'px';
}

function showToast(message, type = '') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast ' + type;
    void toast.offsetWidth;
    toast.classList.add('show');
    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => {
        toast.classList.remove('show');
    }, 3500);
}

function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('open');
}

document.addEventListener('click', (e) => {
    const sidebar = document.getElementById('sidebar');
    if (window.innerWidth <= 768 && sidebar.classList.contains('open')) {
        if (!sidebar.contains(e.target) && !e.target.closest('.hamburger')) {
            sidebar.classList.remove('open');
        }
    }
});

document.getElementById('settingsModal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('settingsModal')) {
        closeSettings();
    }
});

document.addEventListener('DOMContentLoaded', init);
