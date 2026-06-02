"""
AI Chat Server
==============
基于 Flask 的轻量级聊天服务器。
提供静态文件服务 + API 配置管理，局域网内所有用户共享配置。

用法:
    pip install flask
    python server.py

然后浏览器打开 http://localhost:8000
"""

import json
import os
import requests
from pathlib import Path

from flask import Flask, request, jsonify, send_from_directory, Response, stream_with_context

app = Flask(__name__, static_folder='src')

# Ensure JavaScript modules and ES modules get correct MIME type
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0

CONFIG_FILE = Path(__file__).parent / 'config' / 'server_config.json'
CONVERSATIONS_FILE = Path(__file__).parent / 'config' / 'conversations.json'

# ============================================================
#  Helpers
# ============================================================

def _load_conversations():
    if CONVERSATIONS_FILE.exists():
        try:
            with open(CONVERSATIONS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except (json.JSONDecodeError, OSError):
            return []
    return []


def _save_conversations(conversations):
    CONVERSATIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(CONVERSATIONS_FILE, 'w', encoding='utf-8') as f:
        json.dump(conversations, f, ensure_ascii=False, indent=2)


# ============================================================
#  Config API
# ============================================================

def _default_config():
    """默认配置结构"""
    return {
        "providers": [
            {
                "name": "OpenAI",
                "apiUrl": "https://api.openai.com/v1",
                "apiKey": "",
                "models": ["gpt-4o", "gpt-4o-mini", "gpt-3.5-turbo"]
            }
        ],
        "systemPrompt": "你是一个有用的AI助手，请用中文回答用户的问题。",
        "temperature": 0.7,
        "maxTokens": 2048,
        "defaultProvider": 0,
        "defaultModel": ""
    }


def _load_config():
    """从文件加载配置"""
    if CONFIG_FILE.exists():
        try:
            with open(CONFIG_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except (json.JSONDecodeError, OSError):
            pass
    return _default_config()


def _save_config(config):
    """保存配置到文件"""
    CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(CONFIG_FILE, 'w', encoding='utf-8') as f:
        json.dump(config, f, ensure_ascii=False, indent=2)


@app.route('/api/config', methods=['GET'])
def get_config():
    """获取服务器配置"""
    try:
        config = _load_config()
        # 返回配置时隐藏 API Key（前端已有完整 Key 时不影响编辑）
        # 但为了编辑方便，我们返回完整内容（因为这是局域网信任环境）
        return jsonify(config)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/config', methods=['POST'])
def save_config():
    """保存服务器配置"""
    try:
        config = request.get_json(force=True)
        if not config:
            return jsonify({"error": "无效的配置数据"}), 400

        # 基本校验
        if "providers" not in config:
            config["providers"] = []

        _save_config(config)
        return jsonify({"status": "ok", "message": "配置已保存"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/config/reset', methods=['POST'])
def reset_config():
    """重置配置为默认"""
    try:
        config = _default_config()
        _save_config(config)
        return jsonify({"status": "ok", "message": "配置已重置", "config": config})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/status', methods=['GET'])
def status():
    """服务器状态检查"""
    config = _load_config()
    provider_count = len(config.get("providers", []))
    model_count = sum(
        len(p.get("models", []))
        for p in config.get("providers", [])
    )
    return jsonify({
        "status": "running",
        "providers": provider_count,
        "models": model_count,
        "version": "1.0.0"
    })


@app.route('/api/conversations', methods=['GET'])
def get_conversations():
    try:
        conversations = _load_conversations()
        return jsonify(conversations)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/conversations', methods=['POST'])
def save_conversations():
    try:
        conversations = request.get_json(force=True)
        if not isinstance(conversations, list):
            return jsonify({"error": "无效的会话数据"}), 400
        _save_conversations(conversations)
        return jsonify({"status": "ok", "saved": len(conversations)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/conversations/<conv_id>', methods=['DELETE'])
def delete_conversation(conv_id):
    try:
        conversations = _load_conversations()
        filtered = [conv for conv in conversations if str(conv.get('id')) != str(conv_id)]
        if len(filtered) == len(conversations):
            return jsonify({"error": "会话不存在"}), 404
        _save_conversations(filtered)
        return jsonify({"status": "ok"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/chat', methods=['POST'])
def proxy_chat():
    try:
        data = request.get_json(force=True)
        if not data or not isinstance(data, dict):
            return jsonify({"error": "无效的请求体"}), 400

        config = _load_config()
        provider_index = int(data.get('providerIndex', config.get('defaultProvider', 0) or 0))
        providers = config.get('providers', [])
        if provider_index < 0 or provider_index >= len(providers):
            provider_index = config.get('defaultProvider', 0) or 0
        if provider_index < 0 or provider_index >= len(providers):
            return jsonify({"error": "未配置有效的 API 提供商"}), 400

        provider = providers[provider_index]
        api_url = provider.get('apiUrl', '').rstrip('/')
        api_key = provider.get('apiKey', '')
        model = data.get('model') or provider.get('models', [])[0]
        messages = data.get('messages')
        temperature = data.get('temperature', config.get('temperature', 0.7))
        max_tokens = data.get('maxTokens', config.get('maxTokens', 2048))

        if not api_url or not api_key or not model or not isinstance(messages, list):
            return jsonify({"error": "提供商配置或请求参数不完整"}), 400

        external_url = f"{api_url}/chat/completions"
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
        }

        # Add thinking/reasoning parameter if enabled (supported by DeepSeek-R1, etc.)
        if data.get('thinking'):
            payload["thinking"] = {"type": "enabled"}

        headers = {
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {api_key}',
        }

        # Stream request to external API and proxy the streamed response
        try:
            resp = requests.post(external_url, json=payload, headers=headers, stream=True, timeout=120)
        except requests.RequestException as e:
            return jsonify({"error": str(e)}), 502

        if resp.status_code >= 400:
            # Read body for error details
            try:
                return jsonify(resp.json()), resp.status_code
            except Exception:
                return jsonify({"error": resp.text}), resp.status_code

        # Determine content type to forward (prefer SSE/event-stream)
        content_type = resp.headers.get('Content-Type', 'text/event-stream')

        def generate():
            try:
                for chunk in resp.iter_content(chunk_size=1024):
                    if chunk:
                        yield chunk
            except Exception as e:
                # Yield a final error message in SSE format
                try:
                    yield ("data: {\"error\": \"%s\"}\n\n" % str(e)).encode('utf-8')
                except Exception:
                    pass

        return Response(stream_with_context(generate()), content_type=content_type, headers={
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive'
        })
    except urllib.error.HTTPError as e:
        try:
            error_body = e.read().decode('utf-8', errors='ignore')
            error_json = json.loads(error_body)
            error_message = error_json.get('error') or error_json
        except Exception:
            error_message = str(e)
        return jsonify({"error": error_message}), e.code
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ============================================================
#  Static Files (must be after API routes to avoid shadowing)
# ============================================================

@app.route('/')
def index():
    return send_from_directory('src', 'index.html')


@app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('src', filename)


# ============================================================
#  Main
# ============================================================

if __name__ == '__main__':
    print("=" * 50)
    print("  AI Chat Server")
    print("=" * 50)
    print(f"  服务地址: http://localhost:8000")
    print(f"  局域网地址: http://<本机IP>:8000")
    print(f"  配置文件: {CONFIG_FILE}")
    print(f"  按 Ctrl+C 停止服务器")
    print("=" * 50)
    app.run(host='0.0.0.0', port=8000, debug=True)
