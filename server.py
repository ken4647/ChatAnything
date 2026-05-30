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
import sys
from pathlib import Path

from flask import Flask, request, jsonify, send_from_directory

app = Flask(__name__, static_folder='src')

CONFIG_FILE = Path(__file__).parent / 'config' / 'server_config.json'

# ============================================================
#  Static Files
# ============================================================

@app.route('/')
def index():
    return send_from_directory('src', 'index.html')


@app.route('/<path:filename>')
def static_files(filename):
    return send_from_directory('src', filename)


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
