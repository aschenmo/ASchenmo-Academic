package admin

import (
	"net/http"
)

const AdminHTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Gemini API - 网关管理控制台</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <style>
        :root {
            --bg-color: #f8fafc;
            --sidebar-bg: #ffffff;
            --card-bg: #ffffff;
            --text-main: #0f172a;
            --text-muted: #64748b;
            --border-color: #e2e8f0;
            --primary: #6366f1;
            --primary-hover: #4f46e5;
            --primary-light: #eeeffe;
            --success: #16a34a;
            --warning: #ea580c;
            --danger: #dc2626;
        }

        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: 'Inter', system-ui, -apple-system, sans-serif;
            background-color: var(--bg-color);
            color: var(--text-main);
            font-size: 13px;
        }

        .top-navbar {
            height: 56px;
            background: #ffffff;
            border-bottom: 1px solid var(--border-color);
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 0 24px;
            position: sticky;
            top: 0;
            z-index: 100;
        }
        .logo-group {
            display: flex;
            align-items: center;
            gap: 10px;
            font-weight: 700;
            font-size: 16px;
            cursor: pointer;
        }
        .logo-icon {
            width: 28px;
            height: 28px;
            border-radius: 50%;
            background: linear-gradient(135deg, #ec4899 0%, #8b5cf6 50%, #3b82f6 100%);
        }
        .top-links {
            display: flex;
            gap: 24px;
            font-weight: 500;
        }
        .top-links a {
            color: var(--text-main);
            text-decoration: none;
            padding: 6px 0;
            transition: color 0.15s;
        }
        .top-links a:hover {
            color: var(--primary);
        }
        .top-links a.active {
            color: var(--primary);
            border-bottom: 2px solid var(--primary);
        }
        .user-profile {
            display: flex;
            align-items: center;
            gap: 10px;
            cursor: pointer;
            padding: 4px 8px;
            border-radius: 20px;
            transition: background 0.15s;
        }
        .user-profile:hover {
            background: #f1f5f9;
        }
        .avatar-circle {
            width: 32px;
            height: 32px;
            border-radius: 50%;
            background: #06b6d4;
            color: white;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 600;
            font-size: 14px;
        }

        .app-container {
            display: flex;
            min-height: calc(100vh - 56px);
        }

        .sidebar {
            width: 200px;
            background: var(--sidebar-bg);
            border-right: 1px solid var(--border-color);
            padding: 16px 12px;
            flex-shrink: 0;
        }
        .sidebar-section {
            margin-bottom: 20px;
        }
        .sidebar-title {
            font-size: 11px;
            font-weight: 600;
            color: var(--text-muted);
            margin-bottom: 8px;
            padding-left: 12px;
        }
        .sidebar-item {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 9px 12px;
            color: var(--text-main);
            text-decoration: none;
            border-radius: 8px;
            font-weight: 500;
            margin-bottom: 2px;
            cursor: pointer;
            transition: background 0.15s;
        }
        .sidebar-item:hover {
            background: #f1f5f9;
        }
        .sidebar-item.active {
            background: var(--primary-light);
            color: var(--primary);
            font-weight: 600;
        }

        .main-content {
            flex: 1;
            padding: 24px;
            overflow-x: auto;
        }

        .view-panel { display: none; }
        .view-panel.active { display: block; }

        .filter-tabs {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-bottom: 16px;
        }
        .tab-pill {
            background: #ffffff;
            border: 1px solid var(--border-color);
            border-radius: 20px;
            padding: 4px 14px;
            font-size: 12px;
            font-weight: 500;
            color: var(--text-main);
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .tab-pill.active {
            border-color: var(--primary);
            color: var(--primary);
            font-weight: 600;
        }
        .tab-pill .count {
            background: #f1f5f9;
            color: var(--text-muted);
            border-radius: 10px;
            padding: 0 6px;
            font-size: 11px;
        }

        .stats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 16px;
            margin-bottom: 24px;
        }
        .stat-card {
            background: var(--card-bg);
            border: 1px solid var(--border-color);
            border-radius: 12px;
            padding: 20px;
        }
        .stat-label { font-size: 13px; color: var(--text-muted); margin-bottom: 6px; }
        .stat-val { font-size: 26px; font-weight: 700; }
        .stat-val.success { color: var(--success); }
        .stat-val.warning { color: var(--warning); }

        .charts-grid {
            display: grid;
            grid-template-columns: 2fr 1fr;
            gap: 20px;
            margin-bottom: 24px;
        }
        .chart-card {
            background: #ffffff;
            border: 1px solid var(--border-color);
            border-radius: 12px;
            padding: 20px;
        }
        .chart-title {
            font-size: 14px;
            font-weight: 700;
            color: var(--text-main);
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .deduction-card {
            background: #f8fafc;
            border: 1px solid var(--border-color);
            border-radius: 10px;
            padding: 14px 16px;
        }
        .deduction-title {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-weight: 700;
            font-size: 13px;
            margin-bottom: 8px;
        }
        .deduction-bar-label {
            display: flex;
            justify-content: space-between;
            font-size: 12px;
            color: var(--text-muted);
            margin-bottom: 4px;
        }
        .progress-bar-bg {
            height: 10px;
            background: #e2e8f0;
            border-radius: 5px;
            overflow: hidden;
            margin-bottom: 10px;
        }
        .progress-bar-fill {
            height: 100%;
            background: var(--success);
            border-radius: 5px;
            transition: width 0.3s ease;
        }
        .progress-bar-fill.warning { background: #f59e0b; }
        .progress-bar-fill.danger { background: #ef4444; }

        .key-item-card {
            background: #ffffff;
            border: 1px solid var(--border-color);
            border-radius: 8px;
            padding: 10px 14px;
            transition: all 0.15s;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .key-item-card:hover {
            border-color: var(--primary);
            background: #f8fafc;
        }
        .key-item-card.active {
            border: 2px solid var(--primary);
            background: var(--primary-light);
        }

        .toolbar {
            background: var(--card-bg);
            border: 1px solid var(--border-color);
            border-radius: 12px;
            padding: 16px;
            margin-bottom: 16px;
            display: flex;
            flex-wrap: wrap;
            gap: 12px;
            align-items: center;
            justify-content: space-between;
        }
        .toolbar-left, .toolbar-right {
            display: flex;
            gap: 8px;
            align-items: center;
        }
        .btn {
            height: 34px;
            padding: 0 14px;
            border-radius: 6px;
            font-size: 13px;
            font-weight: 500;
            border: 1px solid var(--border-color);
            background: #ffffff;
            color: var(--text-main);
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            transition: all 0.15s;
        }
        .btn:hover {
            background: #f8fafc;
            border-color: #cbd5e1;
        }
        .btn-primary {
            background: var(--primary);
            color: white;
            border-color: var(--primary);
        }
        .btn-primary:hover {
            background: var(--primary-hover);
        }
        .btn-sm { padding: 0 10px; height: 28px; font-size: 12px; }
        .input-text, .select-box {
            height: 34px;
            border: 1px solid var(--border-color);
            border-radius: 6px;
            padding: 0 10px;
            font-size: 12px;
            outline: none;
            background: #ffffff;
        }
        .input-text:focus, .select-box:focus {
            border-color: var(--primary);
        }

        .table-card {
            background: var(--card-bg);
            border: 1px solid var(--border-color);
            border-radius: 12px;
            overflow: hidden;
        }
        table {
            width: 100%;
            border-collapse: collapse;
            text-align: left;
        }
        th, td {
            padding: 12px 16px;
            border-bottom: 1px solid var(--border-color);
        }
        th {
            background: #f8fafc;
            color: var(--text-muted);
            font-weight: 600;
            font-size: 12px;
        }
        tr:hover td {
            background: #f8fafc;
        }

        .pill-group {
            background: #e0f2fe;
            color: #0284c7;
            padding: 2px 10px;
            border-radius: 12px;
            font-size: 11px;
            font-weight: 600;
            display: inline-block;
        }
        .pill-type {
            background: #ffedd5;
            color: #ea580c;
            padding: 2px 10px;
            border-radius: 12px;
            font-size: 11px;
            font-weight: 600;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .badge-status {
            display: inline-block;
            padding: 2px 10px;
            border-radius: 12px;
            font-size: 11px;
            font-weight: 600;
        }
        .badge-enabled { background: #dcfce7; color: #16a34a; }
        .badge-disabled { background: #fee2e2; color: #dc2626; }
        .badge-cooldown { background: #fef3c7; color: #d97706; }

        .badge-rpd-500 { background: #dcfce7; color: #15803d; font-weight:700; padding: 2px 8px; border-radius: 10px; }
        .badge-rpd-100 { background: #e0f2fe; color: #0369a1; font-weight:700; padding: 2px 8px; border-radius: 10px; }
        .badge-rpd-20 { background: #ffedd5; color: #c2410c; font-weight:700; padding: 2px 8px; border-radius: 10px; }

        .modal-overlay {
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(15, 23, 42, 0.5);
            display: none;
            justify-content: center;
            align-items: center;
            z-index: 1000;
        }
        .modal {
            background: #ffffff;
            border-radius: 12px;
            width: 540px;
            padding: 24px;
            box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
        }
        .modal-header {
            font-size: 16px;
            font-weight: 700;
            margin-bottom: 16px;
        }
        .form-row {
            margin-bottom: 14px;
        }
        .form-row label {
            display: block;
            font-size: 12px;
            font-weight: 600;
            color: var(--text-muted);
            margin-bottom: 6px;
        }
        .form-row input, .form-row select, .form-row textarea {
            width: 100%;
            border: 1px solid var(--border-color);
            border-radius: 6px;
            padding: 8px 12px;
            font-size: 13px;
        }
        .modal-footer {
            display: flex;
            justify-content: flex-end;
            gap: 8px;
            margin-top: 20px;
        }

        .toast {
            position: fixed;
            bottom: 24px; right: 24px;
            background: #0f172a;
            color: white;
            padding: 10px 18px;
            border-radius: 8px;
            font-size: 13px;
            display: none;
            z-index: 2000;
        }
    </style>
</head>
<body>
    <div class="top-navbar">
        <div class="logo-group" onclick="switchView('channels-view')">
            <div class="logo-icon"></div>
            <span>Gemini API 网关</span>
            <span class="badge-status badge-enabled" style="font-size:11px; margin-left:6px;">v2.5.0</span>
        </div>
        <div class="user-profile" style="cursor:default;">
            <span class="badge-status badge-enabled">🟢 服务正常运行中 (:8090)</span>
        </div>
    </div>

    <div class="app-container">
        <div class="sidebar">
            <div class="sidebar-section">
                <div class="sidebar-title">控制台</div>
                <div class="sidebar-item" id="nav-dashboard" onclick="switchView('dashboard-view')">📊 数据看板</div>
                <div class="sidebar-item" id="nav-governor" onclick="switchView('governor-view')">⚡ 速率限额守护</div>
                <div class="sidebar-item" id="nav-tokens" onclick="switchView('tokens-view')">🔑 令牌管理</div>
                <div class="sidebar-item" id="nav-logs" onclick="switchView('logs-view')">📋 使用日志</div>
                <div class="sidebar-item" id="nav-tasks" onclick="switchView('tasks-view')">📌 任务日志</div>
            </div>
            <div class="sidebar-section">
                <div class="sidebar-title">系统管理</div>
                <div class="sidebar-item active" id="nav-channels" onclick="switchView('channels-view')">⚡ 渠道管理</div>
                <div class="sidebar-item" id="nav-models" onclick="switchView('models-view')">🧩 模型管理</div>
                <div class="sidebar-item" id="nav-settings" onclick="switchView('settings-view')">⚙️ 系统设置</div>
            </div>
            <div class="sidebar-section">
                <div class="sidebar-title">帮助与支持</div>
                <div class="sidebar-item" onclick="openDocsModal()">📚 接口文档</div>
                <div class="sidebar-item" onclick="openAboutModal()">ℹ️ 关于系统</div>
            </div>
        </div>

        <div class="main-content">
            <!-- 1. Channels View -->
            <div id="channels-view" class="view-panel active">
                <div class="filter-tabs">
                    <div class="tab-pill active">全部 <span class="count" id="total-count-badge">0</span></div>
                    <div class="tab-pill">✨ Google Gemini <span class="count" id="gemini-count-badge">0</span></div>
                </div>

                <div class="toolbar">
                    <div class="toolbar-left">
                        <button class="btn btn-primary" onclick="openAddModal()">+ 添加渠道</button>
                        <button class="btn" onclick="batchTestKeys()">⚡ 批量真实连通测试</button>
                        <button class="btn" onclick="openBatchModal()">📋 批量导入 Key</button>
                        <button class="btn" onclick="loadAccounts()">刷新</button>
                    </div>
                    <div class="toolbar-right">
                        <input type="text" class="input-text" placeholder="渠道ID, 名称, 密钥" id="search-input" onkeyup="filterTable()">
                        <select class="select-box" id="group-filter" onchange="filterTable()">
                            <option value="">选择分组 (全部)</option>
                            <option value="default">default</option>
                            <option value="vip">vip</option>
                        </select>
                    </div>
                </div>

                <div class="table-card">
                    <table>
                        <thead>
                            <tr>
                                <th>ID</th>
                                <th>名称</th>
                                <th>分组</th>
                                <th>类型</th>
                                <th>状态</th>
                                <th>响应时间</th>
                                <th>已用/剩余</th>
                                <th>优先级</th>
                                <th>权重</th>
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody id="channels-table-body">
                            <tr><td colspan="10" style="text-align:center; padding:30px; color:var(--text-muted);">加载中...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 2. Dashboard View -->
            <div id="dashboard-view" class="view-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 20px;">
                    <h2 style="font-size: 18px; font-weight:700;">数据看板 (Analytics & Real-time Charts)</h2>
                </div>

                <div class="toolbar" style="margin-bottom: 20px;">
                    <div class="toolbar-left">
                        <span style="font-weight:600; color:var(--text-main);">🔍 维度过滤：</span>
                        <label style="font-size:12px; color:var(--text-muted);">时间范围</label>
                        <select class="select-box" id="dash-timeframe" onchange="loadAnalytics()">
                            <option value="24h">最近 24 小时</option>
                            <option value="1h">最近 1 小时</option>
                            <option value="7d">最近 7 天</option>
                            <option value="all">全部历史</option>
                        </select>
                        <label style="font-size:12px; color:var(--text-muted); margin-left:8px;">模型筛选</label>
                        <select class="select-box" id="dash-model-filter" onchange="loadAnalytics()">
                            <option value="all">全部模型</option>
                            <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                            <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
                            <option value="gemini-3.6-flash">Gemini 3.6 Flash</option>
                            <option value="gemini-3.5-flash">Gemini 3.5 Flash</option>
                            <option value="gemini-3-flash">Gemini 3 Flash</option>
                            <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                            <option value="gemini-2.5-flash-lite">Gemini 2.5 Flash Lite</option>
                            <option value="gemma-4-31b-it">Gemma 4 31B</option>
                            <option value="gemma-4-26b-it">Gemma 4 26B</option>
                            <option value="gemini-embedding-001">Gemini Embedding 1</option>
                            <option value="gemini-embedding-2">Gemini Embedding 2</option>
                            <option value="antigravity">Antigravity Agent</option>
                        </select>
                    </div>
                    <div class="toolbar-right">
                        <button class="btn btn-sm" onclick="loadAnalytics()">🔄 实时刷新数据</button>
                    </div>
                </div>
                
                <div class="stats-grid">
                    <div class="stat-card">
                        <div class="stat-label">Prompt Tokens (输入)</div>
                        <div class="stat-val" id="dash-prompt-tokens">0</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">KV Cache Saved (前缀缓存节省)</div>
                        <div class="stat-val success" id="dash-cached-tokens">0</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Completion Tokens (生成)</div>
                        <div class="stat-val" id="dash-completion-tokens">0</div>
                    </div>
                </div>

                <div class="charts-grid">
                    <div class="chart-card">
                        <div class="chart-title">
                            <span>📈 API 请求量 (左轴) 与平均延迟 (右轴) 趋势</span>
                            <span style="font-size:12px; font-weight:normal; color:var(--text-muted);">动态聚合图表</span>
                        </div>
                        <div style="height: 240px; position: relative;">
                            <canvas id="trendChart"></canvas>
                        </div>
                    </div>
                    <div class="chart-card">
                        <div class="chart-title">
                            <span>🍩 模型调用占比分布</span>
                        </div>
                        <div style="height: 240px; position: relative;">
                            <canvas id="modelPieChart"></canvas>
                        </div>
                    </div>
                </div>

                <div class="chart-card">
                    <div class="chart-title">
                        <span>📊 Token 消耗柱状图对比 (Prompt vs Cache vs Generation)</span>
                    </div>
                    <div style="height: 200px; position: relative;">
                        <canvas id="tokenBarChart"></canvas>
                    </div>
                </div>
            </div>

            <!-- 3. Governor Quota Real-Time Master-Detail Inspector -->
            <div id="governor-view" class="view-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
                    <div>
                        <h2 style="font-size: 18px; font-weight:700;">⚡ 速率限额守护与 Key 专属模型额度扣减面板</h2>
                        <p style="font-size: 12px; color:var(--text-muted); margin-top: 4px;">列表已固定按 Priority 降序与 ID 稳定排序。点击 ⬆️ 可提升 Key 权重并自动锁定顶部展示。</p>
                    </div>
                    <span class="badge-status badge-enabled" style="padding: 6px 14px; font-size:12px;">🟢 守护引擎 1000ms 毫秒级刷新</span>
                </div>

                <div style="display:grid; grid-template-columns: 320px 1fr; gap: 20px; align-items: flex-start;">
                    <!-- Left Single Vertical Key Column -->
                    <div class="chart-card" style="padding: 16px;">
                        <div class="chart-title" style="margin-bottom: 12px;">
                            <span>🔑 Key 渠道列表 (固定排序)</span>
                            <span style="font-size:11px; color:var(--text-muted);" id="governor-key-count">加载中...</span>
                        </div>
                        <div id="governor-key-list" style="display:flex; flex-direction:column; gap:8px;">
                            <div style="text-align:center; padding:20px; color:var(--text-muted);">加载 Key 列表...</div>
                        </div>
                    </div>

                    <!-- Right Inspector: Selected Key's Deducted Model Quotas (Bar Charts) -->
                    <div class="chart-card" style="padding: 20px;">
                        <div class="chart-title" style="border-bottom: 1px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
                            <div>
                                <span id="selected-key-title" style="font-size:16px;">🔑 Key 专属额度扣减监控</span>
                                <div id="selected-key-subtitle" style="font-size:12px; font-weight:normal; color:var(--text-muted); margin-top:4px;">正在加载所选 Key 的额度扣减图表...</div>
                            </div>
                            <span id="selected-key-status" class="badge-status badge-enabled">已选择</span>
                        </div>

                        <!-- Bar chart list for models -->
                        <div id="governor-model-deduction-bars" style="display:flex; flex-direction:column; gap:14px;">
                            <div style="text-align:center; padding:40px; color:var(--text-muted);">请在左侧点击选择一个 Key 查看详细额度扣减...</div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 4. Tokens View -->
            <div id="tokens-view" class="view-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
                    <h2 style="font-size: 18px; font-weight:700;">网关 API 令牌管理 (Gateway Bearer Tokens)</h2>
                    <button class="btn btn-primary" onclick="openTokenModal()">+ 生成新 API 令牌</button>
                </div>
                <div class="table-card">
                    <table>
                        <thead>
                            <tr>
                                <th>ID</th>
                                <th>令牌名称</th>
                                <th>Bearer Token</th>
                                <th>状态</th>
                                <th>创建时间</th>
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody id="tokens-table-body">
                            <tr><td colspan="6" style="text-align:center; padding:20px;">加载中...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 5. Usage Logs View -->
            <div id="logs-view" class="view-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 16px;">
                    <h2 style="font-size: 18px; font-weight:700;">调用审计日志 (Usage Logs)</h2>
                    <button class="btn btn-sm" onclick="loadLogs()">🔄 刷新日志</button>
                </div>
                <div class="table-card">
                    <table>
                        <thead>
                            <tr>
                                <th>ID</th>
                                <th>请求 ID</th>
                                <th>渠道 ID</th>
                                <th>模型</th>
                                <th>Prompt / Cached / Completion Tokens</th>
                                <th>耗时 (ms)</th>
                                <th>状态</th>
                                <th>时间</th>
                            </tr>
                        </thead>
                        <tbody id="logs-table-body">
                            <tr><td colspan="8" style="text-align:center; padding:20px;">暂无日志数据</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 6. Task Logs View -->
            <div id="tasks-view" class="view-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 16px;">
                    <h2 style="font-size: 18px; font-weight:700;">长任务日志 (Task Logs)</h2>
                    <button class="btn btn-sm" onclick="loadTasks()">🔄 刷新任务</button>
                </div>
                <div class="table-card">
                    <table>
                        <thead>
                            <tr>
                                <th>Task ID</th>
                                <th>Session ID</th>
                                <th>模型</th>
                                <th>状态</th>
                                <th>提示词摘要</th>
                                <th>最后更新时间</th>
                            </tr>
                        </thead>
                        <tbody id="tasks-table-body">
                            <tr><td colspan="6" style="text-align:center; padding:20px;">暂无任务日志</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 7. Models View -->
            <div id="models-view" class="view-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
                    <h2 style="font-size: 18px; font-weight:700;">支持模型列表与免费额度限制 (Model Management & AI Studio Rates)</h2>
                    <button class="btn btn-primary" onclick="fetchOfficialModels()">🔄 一键从 Gemini 官方同步最新模型列表</button>
                </div>
                <div class="table-card">
                    <table>
                        <thead>
                            <tr>
                                <th>模型 ID</th>
                                <th>显示名称</th>
                                <th>每日免费额度 (RPD)</th>
                                <th>速率限制 (RPM / TPM)</th>
                                <th>类别</th>
                                <th>状态</th>
                            </tr>
                        </thead>
                        <tbody id="models-table-body">
                            <tr><td colspan="6" style="text-align:center; padding:20px;">加载中...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 8. Settings View -->
            <div id="settings-view" class="view-panel">
                <h2 style="font-size: 18px; font-weight:700; margin-bottom: 16px;">系统设置 (System Settings)</h2>
                <div class="stat-card" style="max-width: 600px;">
                    <div class="form-row">
                        <label>Gemini API 目标端点</label>
                        <input type="text" id="setting-url" value="https://generativelanguage.googleapis.com">
                    </div>
                    <div class="form-row">
                        <label>前缀 KV Cache 亲和路由</label>
                        <select id="setting-prefix">
                            <option value="true">开启 (推荐: 提升 300% 响应速度)</option>
                            <option value="false">关闭</option>
                        </select>
                    </div>
                    <div class="form-row">
                        <label>429 Rate Limit 冷却秒数</label>
                        <input type="number" id="setting-cooldown" value="600">
                    </div>
                    <button class="btn btn-primary" onclick="saveSettings()">保存系统设置</button>
                </div>
            </div>
        </div>
    </div>

    <!-- Modals -->
    <div class="modal-overlay" id="docs-modal">
        <div class="modal" style="width: 650px;">
            <div class="modal-header">📚 Gemini Gateway API 开发者集成文档</div>
            <div style="max-height: 380px; overflow-y: auto; font-size: 13px; line-height: 1.7; background: #f8fafc; padding: 16px; border-radius: 8px;">
                <h4 style="margin-bottom:8px; color:var(--primary);">1. OpenAI 标准 Chat Completions 接入</h4>
                <pre style="background:#e2e8f0; padding:8px; border-radius:4px; font-size:12px; overflow-x:auto;">POST http://localhost:8090/v1/chat/completions
Authorization: Bearer sk-gemini-dev-key
Content-Type: application/json

{
  "model": "gemini-3.5-flash-lite",
  "messages": [{"role": "user", "content": "Hello!"}],
  "stream": true
}</pre>
                <h4 style="margin-top:14px; margin-bottom:8px; color:var(--primary);">2. Native Gemini API 透传接入</h4>
                <pre style="background:#e2e8f0; padding:8px; border-radius:4px; font-size:12px; overflow-x:auto;">POST http://localhost:8090/v1beta/models/gemini-2.5-flash:generateContent</pre>
                <h4 style="margin-top:14px; margin-bottom:8px; color:var(--primary);">3. 核心调优特性</h4>
                <p>• <strong>前缀 Locality 亲和路由</strong>：自动解析 System Instruction 与前两轮对话 Hash 值，优先路由至同一 API Key 节点，保持 KV Cache 命中。</p>
                <p>• <strong>额度护卫 (Governor Engine)</strong>：基于滑动时间窗口自动扣减 RPD/RPM，遇到 429 异常自动隔离并毫秒级重试备用 Key。</p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="closeModal('docs-modal')">关闭文档</button>
            </div>
        </div>
    </div>

    <div class="modal-overlay" id="about-modal">
        <div class="modal" style="width: 480px;">
            <div class="modal-header">🚀 关于 Antigravity Enhanced Gateway</div>
            <div style="font-size: 13px; line-height: 1.8; color: var(--text-main);">
                <p><strong>版本号</strong>：v2.5.0 (Enhanced Edition)</p>
                <p><strong>部署类型</strong>：Production Local Gateway</p>
                <p><strong>网关引擎</strong>：Go HTTP Reverse Proxy with SQLite WAL Persistence</p>
                <p><strong>配套桌面端</strong>：Tauri Desktop App Client v0.1.0</p>
                <p style="margin-top:12px; color:var(--text-muted); font-size:12px;">已完成 Gemini 2.5 / 3.5 / Gemma 全系 12 个免费层级核心模型的速率限制校准与额度保护。</p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="closeModal('about-modal')">关闭</button>
            </div>
        </div>
    </div>

    <div class="modal-overlay" id="test-model-modal">
        <div class="modal">
            <div class="modal-header" id="test-modal-header">选定模型进行真实 generateContent 校验</div>
            <input type="hidden" id="test-target-id" value="">
            <div class="form-row">
                <label>选择要测试的 Gemini 模型</label>
                <select id="test-model-select">
                    <option value="all">⚡ 真实全模型连通测试 (测试所有关键模型)</option>
                    <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (500/天 高额度)</option>
                    <option value="gemini-2.5-flash">Gemini 2.5 Flash (20/天)</option>
                    <option value="gemini-3.6-flash">Gemini 3.6 Flash (20/天)</option>
                </select>
            </div>
            <div class="modal-footer">
                <button class="btn" onclick="closeModal('test-model-modal')">取消</button>
                <button class="btn btn-primary" onclick="executeModelTest()">开始真实生成测试</button>
            </div>
        </div>
    </div>

    <div class="modal-overlay" id="test-result-modal">
        <div class="modal" style="width: 600px;">
            <div class="modal-header" id="result-modal-header">真实 API 生成验证结果</div>
            <div id="result-modal-body" style="max-height: 350px; overflow-y: auto; font-family: monospace; background: #f8fafc; padding: 14px; border-radius: 8px; font-size: 12px; line-height: 1.6;">
            </div>
            <div class="modal-footer">
                <button class="btn btn-primary" onclick="closeModal('test-result-modal')">确定</button>
            </div>
        </div>
    </div>

    <div class="modal-overlay" id="token-modal">
        <div class="modal">
            <div class="modal-header">生成新 API 令牌 (Gateway Bearer Token)</div>
            <div class="form-row">
                <label>令牌名称</label>
                <input type="text" id="token-name-input" placeholder="例如: Tauri Desktop Key">
            </div>
            <div class="form-row">
                <label>自定义 Token (留空则自动生成 sk-gemini-...)</label>
                <input type="text" id="token-val-input" placeholder="sk-gemini-...">
            </div>
            <div class="modal-footer">
                <button class="btn" onclick="closeModal('token-modal')">取消</button>
                <button class="btn btn-primary" onclick="saveGatewayToken()">生成令牌</button>
            </div>
        </div>
    </div>

    <div class="modal-overlay" id="add-modal">
        <div class="modal">
            <div class="modal-header" id="modal-title-text">添加渠道 (Gemini API Key)</div>
            <input type="hidden" id="edit-id" value="">
            <div class="form-row">
                <label>渠道名称</label>
                <input type="text" id="add-name" placeholder="例如: ASchenmo Gemini Key 1">
            </div>
            <div class="form-row">
                <label>API 密钥 (API Key)</label>
                <input type="text" id="add-key" placeholder="AIzaSy...">
            </div>
            <div class="form-row">
                <label>分组 (Group)</label>
                <input type="text" id="add-group" value="default">
            </div>
            <div class="form-row">
                <label>权重 (Weight)</label>
                <input type="number" id="add-weight" value="10">
            </div>
            <div class="form-row">
                <label>优先级 (Priority)</label>
                <input type="number" id="add-priority" value="0">
            </div>
            <div class="modal-footer">
                <button class="btn" onclick="closeModal('add-modal')">取消</button>
                <button class="btn btn-primary" onclick="saveSingleAccount()">保存</button>
            </div>
        </div>
    </div>

    <div class="modal-overlay" id="batch-modal">
        <div class="modal">
            <div class="modal-header">批量导入 Gemini API Key</div>
            <div class="form-row">
                <label>粘贴多行 API Key (每行一个)</label>
                <textarea id="batch-keys-text" rows="8" placeholder="AIzaSy...\nAIzaSy..."></textarea>
            </div>
            <div class="form-row">
                <label>分配分组</label>
                <input type="text" id="batch-group" value="default">
            </div>
            <div class="modal-footer">
                <button class="btn" onclick="closeModal('batch-modal')">取消</button>
                <button class="btn btn-primary" onclick="saveBatchAccounts()">批量导入</button>
            </div>
        </div>
    </div>

    <div class="toast" id="toast">消息提示</div>

    <script>
        var allAccountsData = [];
        var trendChartObj = null;
        var modelPieChartObj = null;
        var tokenBarChartObj = null;
        var governorTimer = null;
        var selectedGovernorKeyId = "";

        // 🔐 G1 管理 Token 引导：页面加载时从 localStorage 读取，没有则 prompt 让用户输入并存入
        var AGW_TOKEN_KEY = 'agw_admin_token';
        function getAdminToken() {
            var t = localStorage.getItem(AGW_TOKEN_KEY);
            if (!t) {
                t = prompt('请输入网关管理 Token');
                if (t) {
                    t = t.trim();
                    localStorage.setItem(AGW_TOKEN_KEY, t);
                }
            }
            return t || '';
        }

        // 🛡️ G1 统一带鉴权的 fetch 封装：自动携带 Authorization: Bearer <token>；
        // 响应 401 时清除本地 token 并重新 prompt 后重试一次
        function authFetch(url, opts, retried) {
            opts = opts || {};
            opts.headers = opts.headers || {};
            var token = getAdminToken();
            if (token) {
                opts.headers['Authorization'] = 'Bearer ' + token;
            }
            return fetch(url, opts).then(function(res) {
                if (res.status === 401 && !retried) {
                    localStorage.removeItem(AGW_TOKEN_KEY);
                    getAdminToken();
                    return authFetch(url, opts, true);
                }
                return res;
            });
        }

        function showToast(msg) {
            var toast = document.getElementById('toast');
            toast.innerText = msg;
            toast.style.display = 'block';
            setTimeout(function() { toast.style.display = 'none'; }, 3000);
        }

        function openDocsModal() { document.getElementById('docs-modal').style.display = 'flex'; }
        function openAboutModal() { document.getElementById('about-modal').style.display = 'flex'; }

        function switchView(viewId) {
            document.querySelectorAll('.view-panel').forEach(function(el) { el.classList.remove('active'); });
            document.querySelectorAll('.sidebar-item').forEach(function(el) { el.classList.remove('active'); });
            
            var targetPanel = document.getElementById(viewId);
            if (targetPanel) targetPanel.classList.add('active');
            
            var navMap = {
                'channels-view': 'nav-channels',
                'dashboard-view': 'nav-dashboard',
                'governor-view': 'nav-governor',
                'tokens-view': 'nav-tokens',
                'logs-view': 'nav-logs',
                'tasks-view': 'nav-tasks',
                'models-view': 'nav-models',
                'settings-view': 'nav-settings'
            };
            if (navMap[viewId] && document.getElementById(navMap[viewId])) {
                document.getElementById(navMap[viewId]).classList.add('active');
            }

            if (governorTimer) { clearInterval(governorTimer); governorTimer = null; }

            if (viewId === 'dashboard-view') loadAnalytics();
            if (viewId === 'governor-view') {
                loadGovernorStatus();
                governorTimer = setInterval(loadGovernorStatus, 1000);
            }
            if (viewId === 'tokens-view') loadTokens();
            if (viewId === 'logs-view') loadLogs();
            if (viewId === 'tasks-view') loadTasks();
            if (viewId === 'models-view') loadModels();
        }

        function setKeyPriority(keyId, newPriority) {
            var target = allAccountsData.find(function(acc) { return acc.config.id === keyId; });
            if (!target) return;
            var cfg = target.config || {};
            authFetch('/api/admin/accounts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: cfg.id,
                    name: cfg.name,
                    api_key: cfg.api_key,
                    group: cfg.group || 'default',
                    weight: cfg.weight || 10,
                    priority: newPriority,
                    type: cfg.type || 'Google Gemini'
                })
            }).then(function(res) {
                if (res.ok) {
                    showToast('已更新 Key #' + keyId + ' 优先级为 ' + newPriority);
                    loadAccounts();
                    loadGovernorStatus();
                }
            });
        }

        function loadGovernorStatus() {
            authFetch('/api/admin/governor/status')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    var accounts = data.accounts || [];
                    if (!selectedGovernorKeyId && accounts.length > 0) {
                        selectedGovernorKeyId = accounts[0].config.id;
                    }
                    renderGovernorKeyList(accounts);
                    renderGovernorDeductionPanel(selectedGovernorKeyId, data.account_usage_map || {}, accounts);
                });
        }

        function selectGovernorKey(keyId) {
            selectedGovernorKeyId = keyId;
            loadGovernorStatus();
        }

        function renderGovernorKeyList(accounts) {
            var container = document.getElementById('governor-key-list');
            container.innerHTML = '';
            document.getElementById('governor-key-count').innerText = '共 ' + accounts.length + ' 个 Key (Priority 降序排列)';

            accounts.forEach(function(acc) {
                var cfg = acc.config || {};
                var id = cfg.id;
                var isSelected = id === selectedGovernorKeyId;

                var isCooling = acc.is_cooling_down;
                var isEnabled = cfg.status !== 'disabled';
                var statusBadge = '';
                if (!isEnabled) statusBadge = '<span class="badge-status badge-disabled">禁用</span>';
                else if (isCooling) statusBadge = '<span class="badge-status badge-cooldown">冷却</span>';
                else statusBadge = '<span class="badge-status badge-enabled">活跃</span>';

                var card = document.createElement('div');
                card.className = 'key-item-card' + (isSelected ? ' active' : '');

                card.innerHTML = 
                    '<div onclick="selectGovernorKey(\'' + id + '\')" style="flex:1; cursor:pointer;">' +
                        '<div style="font-weight:700; font-size:12px;">' + (cfg.name || 'ASchenmo Key') + ' <span style="font-size:10px; background:#e2e8f0; padding:1px 5px; border-radius:4px; color:#475569;">P:' + (cfg.priority || 0) + '</span></div>' +
                        '<div style="font-size:11px; font-family:monospace; color:var(--text-muted);">' + id + '</div>' +
                    '</div>' +
                    '<div style="display:flex; align-items:center; gap:6px;">' +
                        statusBadge +
                        '<button class="btn btn-sm" title="提升优先级 +10" onclick="event.stopPropagation(); setKeyPriority(\'' + id + '\', ' + ((cfg.priority || 0) + 10) + ')">⬆️</button>' +
                    '</div>';

                container.appendChild(card);
            });
        }

        function renderGovernorDeductionPanel(keyId, accountUsageMap, accounts) {
            var targetAcc = accounts.find(function(a) { return a.config.id === keyId; });
            var titleEl = document.getElementById('selected-key-title');
            var subtitleEl = document.getElementById('selected-key-subtitle');
            var statusEl = document.getElementById('selected-key-status');
            var container = document.getElementById('governor-model-deduction-bars');

            if (!targetAcc) {
                titleEl.innerText = '🔑 请在左侧点击选择一个 Key 渠道';
                subtitleEl.innerText = '';
                container.innerHTML = '<div style="text-align:center; padding:40px; color:var(--text-muted);">暂无选中的 Key 渠道数据</div>';
                return;
            }

            var cfg = targetAcc.config || {};
            titleEl.innerText = '🔑 ' + (cfg.name || 'ASchenmo Key') + ' (ID: ' + cfg.id + ') 额度自动扣减柱状图';
            subtitleEl.innerText = '密钥前缀: ' + (cfg.api_key ? cfg.api_key.substring(0, 12) + '...' : '-') + ' | 分组: ' + (cfg.group || 'default') + ' | 优先级: P:' + (cfg.priority || 0);

            if (cfg.status === 'disabled') {
                statusEl.className = 'badge-status badge-disabled';
                statusEl.innerText = '已禁用';
            } else if (targetAcc.is_cooling_down) {
                statusEl.className = 'badge-status badge-cooldown';
                statusEl.innerText = '⏳ 429 限流冷却中';
            } else {
                statusEl.className = 'badge-status badge-enabled';
                statusEl.innerText = '💚 正常活跃';
            }

            var specs = accountUsageMap[keyId] || [];
            container.innerHTML = '';

            specs.forEach(function(s) {
                var rpdRem = s.rem_rpd;
                var rpdLimit = s.limit_rpd;
                var rpdPct = Math.round((rpdRem / rpdLimit) * 100);

                var rpmRem = s.rem_rpm;
                var rpmLimit = s.limit_rpm;
                var rpmPct = Math.round((rpmRem / rpmLimit) * 100);

                var rpdColorClass = rpdPct > 50 ? '' : (rpdPct > 20 ? 'warning' : 'danger');
                var rpmColorClass = rpmPct > 50 ? '' : (rpmPct > 20 ? 'warning' : 'danger');

                var card = document.createElement('div');
                card.className = 'deduction-card';

                card.innerHTML = 
                    '<div class="deduction-title">' +
                        '<span>✨ ' + s.name + '</span>' +
                        '<span style="font-size:11px; font-weight:normal; color:var(--text-muted);"><code>' + s.model_id + '</code></span>' +
                    '</div>' +
                    '<div>' +
                        '<div class="deduction-bar-label">' +
                            '<span>每日 RPD 剩余额度 (自动扣减)</span>' +
                            '<span><strong style="color:var(--text-main); font-size:13px;">' + rpdRem + '</strong> / ' + rpdLimit + ' 次 (' + rpdPct + '% 剩余)</span>' +
                        '</div>' +
                        '<div class="progress-bar-bg"><div class="progress-bar-fill ' + rpdColorClass + '" style="width:' + rpdPct + '%;"></div></div>' +
                    '</div>' +
                    '<div>' +
                        '<div class="deduction-bar-label">' +
                            '<span>分钟 RPM 速率剩余</span>' +
                            '<span><strong style="color:var(--text-main); font-size:13px;">' + rpmRem + '</strong> / ' + rpmLimit + ' 次 (' + rpmPct + '% 剩余)</span>' +
                        '</div>' +
                        '<div class="progress-bar-bg"><div class="progress-bar-fill ' + rpmColorClass + '" style="width:' + rpmPct + '%;"></div></div>' +
                    '</div>';

                container.appendChild(card);
            });
        }

        function loadAccounts() {
            authFetch('/api/admin/accounts')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    allAccountsData = data.accounts || [];
                    document.getElementById('total-count-badge').innerText = allAccountsData.length;
                    document.getElementById('gemini-count-badge').innerText = allAccountsData.length;
                    renderTable(allAccountsData);
                });
        }

        function renderTable(accounts) {
            var tbody = document.getElementById('channels-table-body');
            tbody.innerHTML = '';

            if (accounts.length === 0) {
                tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:30px; color:var(--text-muted);">暂无渠道数据</td></tr>';
                return;
            }

            accounts.forEach(function(acc) {
                var cfg = acc.config || {};
                var id = cfg.id || '1';
                var name = cfg.name || ('ASchenmo ' + id);
                var group = cfg.group || 'default';
                var typeStr = cfg.type || 'Google Gemini';
                var isCooling = acc.is_cooling_down;
                var isEnabled = cfg.status !== 'disabled';
                var latency = acc.response_time_ms || cfg.response_time_ms || 0;
                var latencyStr = latency > 0 ? ((latency / 1000).toFixed(2) + ' 秒') : '-';

                var statusBadge = '';
                if (!isEnabled) {
                    statusBadge = '<span class="badge-status badge-disabled">已禁用</span>';
                } else if (isCooling) {
                    statusBadge = '<span class="badge-status badge-cooldown">冷却中</span>';
                } else {
                    statusBadge = '<span class="badge-status badge-enabled">已启用</span>';
                }

                var toggleBtn = isEnabled 
                    ? '<button class="btn btn-sm" style="color:var(--danger);" onclick="toggleStatus(\'' + id + '\')">禁用</button>'
                    : '<button class="btn btn-sm" style="color:var(--success);" onclick="toggleStatus(\'' + id + '\')">启用</button>';

                var row = document.createElement('tr');
                row.innerHTML = '<td>' + id + '</td>' +
                    '<td><strong>' + name + '</strong></td>' +
                    '<td><span class="pill-group">' + group + '</span></td>' +
                    '<td><span class="pill-type">✨ ' + typeStr + '</span></td>' +
                    '<td>' + statusBadge + '</td>' +
                    '<td style="color:var(--success); font-weight:500;">' + latencyStr + '</td>' +
                    '<td>$0.00 | $0.00</td>' +
                    '<td>' + (cfg.priority || 0) + '</td>' +
                    '<td>' + (cfg.weight || 10) + '</td>' +
                    '<td>' +
                        '<button class="btn btn-sm" onclick="openTestModal(\'' + id + '\')">测试 ▼</button> ' +
                        toggleBtn + ' ' +
                        '<button class="btn btn-sm" onclick="editChannel(\'' + id + '\')">编辑</button> ' +
                        '<button class="btn btn-sm" style="color:var(--danger);" onclick="deleteChannel(\'' + id + '\')">删除</button>' +
                    '</td>';
                tbody.appendChild(row);
            });
        }

        function filterTable() {
            var q = document.getElementById('search-input').value.toLowerCase();
            var g = document.getElementById('group-filter').value;
            var filtered = allAccountsData.filter(function(acc) {
                var cfg = acc.config || {};
                var matchQ = !q || (cfg.id && cfg.id.toLowerCase().indexOf(q) >= 0) || (cfg.name && cfg.name.toLowerCase().indexOf(q) >= 0) || (cfg.api_key && cfg.api_key.toLowerCase().indexOf(q) >= 0);
                var matchG = !g || (cfg.group === g);
                return matchQ && matchG;
            });
            renderTable(filtered);
        }

        function openAddModal() {
            document.getElementById('modal-title-text').innerText = '添加渠道 (Gemini API Key)';
            document.getElementById('edit-id').value = '';
            document.getElementById('add-name').value = 'ASchenmo Gemini Key';
            document.getElementById('add-key').value = '';
            document.getElementById('add-group').value = 'default';
            document.getElementById('add-weight').value = '10';
            document.getElementById('add-priority').value = '0';
            document.getElementById('add-modal').style.display = 'flex';
        }

        function editChannel(id) {
            var target = allAccountsData.find(function(acc) { return acc.config.id === id; });
            if (!target) return;
            var cfg = target.config || {};

            document.getElementById('modal-title-text').innerText = '编辑渠道 #' + id;
            document.getElementById('edit-id').value = id;
            document.getElementById('add-name').value = cfg.name || '';
            document.getElementById('add-key').value = cfg.api_key || '';
            document.getElementById('add-group').value = cfg.group || 'default';
            document.getElementById('add-weight').value = cfg.weight || 10;
            document.getElementById('add-priority').value = cfg.priority || 0;
            document.getElementById('add-modal').style.display = 'flex';
        }

        function openBatchModal() { document.getElementById('batch-modal').style.display = 'flex'; }
        function openTokenModal() { document.getElementById('token-modal').style.display = 'flex'; }

        function openTestModal(id) {
            document.getElementById('test-target-id').value = id;
            document.getElementById('test-modal-header').innerText = '测试渠道 #' + id + ' 模型连通性与实际文本生成';
            document.getElementById('test-model-modal').style.display = 'flex';
        }

        function closeModal(id) { document.getElementById(id).style.display = 'none'; }

        function executeModelTest() {
            var id = document.getElementById('test-target-id').value;
            var model = document.getElementById('test-model-select').value;
            closeModal('test-model-modal');

            showToast('正在向 Gemini API 发送真实 generateContent 测试请求...');

            authFetch('/api/admin/accounts/test', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: id, model: model })
            }).then(function(res) { return res.json(); }).then(function(data) {
                var modalBody = document.getElementById('result-modal-body');
                var html = '<strong>渠道 ID:</strong> ' + id + '<br>';
                html += '<strong>整体测试结论:</strong> ' + (data.valid ? '<span style="color:var(--success);font-weight:bold;">✅ 全部测试通过</span>' : '<span style="color:var(--danger);font-weight:bold;">❌ 存在不可用或限流模型</span>') + '<br><br>';
                html += '<table style="width:100%; border-collapse:collapse;">';
                html += '<thead><tr style="background:#e2e8f0;"><th>测试模型</th><th>HTTP 状态码</th><th>真实耗时</th><th>结果详情</th></tr></thead><tbody>';

                (data.model_results || []).forEach(function(r) {
                    var statusStr = r.valid ? '<span style="color:var(--success);font-weight:bold;">200 OK (可用)</span>' : '<span style="color:var(--danger);font-weight:bold;">' + r.status_code + ' (不可用)</span>';
                    html += '<tr><td><code>' + r.model + '</code></td><td>' + statusStr + '</td><td>' + r.latency_ms + ' ms</td><td>' + (r.error || '支持文本生成') + '</td></tr>';
                });
                html += '</tbody></table>';

                modalBody.innerHTML = html;
                document.getElementById('result-modal-header').innerText = '渠道 #' + id + ' 真实 API 校验报告';
                document.getElementById('test-result-modal').style.display = 'flex';
                loadAccounts();
            });
        }

        function saveSingleAccount() {
            var editId = document.getElementById('edit-id').value;
            var name = document.getElementById('add-name').value.trim();
            var apiKey = document.getElementById('add-key').value.trim();
            var group = document.getElementById('add-group').value.trim() || 'default';
            var weight = parseInt(document.getElementById('add-weight').value) || 10;
            var priority = parseInt(document.getElementById('add-priority').value) || 0;

            if (!apiKey) { alert('请填写 API 密钥'); return; }

            var payload = { id: editId, name: name, api_key: apiKey, group: group, weight: weight, priority: priority, type: 'Google Gemini' };
            authFetch('/api/admin/accounts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }).then(function(res) {
                if (res.ok) {
                    showToast('保存成功');
                    closeModal('add-modal');
                    loadAccounts();
                }
            });
        }

        function saveBatchAccounts() {
            var keysText = document.getElementById('batch-keys-text').value;
            var group = document.getElementById('batch-group').value.trim() || 'default';
            if (!keysText) { alert('请填写 API 密钥'); return; }

            authFetch('/api/admin/accounts/batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ keys_text: keysText, group: group, type: 'Google Gemini', name: 'ASchenmo' })
            }).then(function(res) { return res.json(); }).then(function(data) {
                showToast('已成功批量导入 ' + data.imported_count + ' 个渠道！');
                closeModal('batch-modal');
                loadAccounts();
            });
        }

        function batchTestKeys() {
            showToast('正在批量并发测试所有渠道真实 generateContent 连通性...');
            authFetch('/api/admin/accounts/batch-test', { method: 'POST' })
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    showToast('已完成 ' + data.total_tested + ' 个渠道批量真实测试！');
                    loadAccounts();
                });
        }

        function toggleStatus(id) {
            authFetch('/api/admin/accounts/toggle?id=' + encodeURIComponent(id), { method: 'POST' })
                .then(function() { loadAccounts(); });
        }

        function deleteChannel(id) {
            if (!confirm('确定要删除渠道 ' + id + ' 吗？')) return;
            authFetch('/api/admin/accounts?id=' + encodeURIComponent(id), { method: 'DELETE' })
                .then(function() {
                    showToast('已删除渠道');
                    loadAccounts();
                });
        }

        function loadAnalytics() {
            var timeframe = document.getElementById('dash-timeframe') ? document.getElementById('dash-timeframe').value : '24h';
            var modelFilter = document.getElementById('dash-model-filter') ? document.getElementById('dash-model-filter').value : 'all';

            authFetch('/api/admin/analytics')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    document.getElementById('dash-prompt-tokens').innerText = data.prompt_tokens;
                    document.getElementById('dash-cached-tokens').innerText = data.kv_cache_saved;
                    document.getElementById('dash-completion-tokens').innerText = data.completion_tokens;
                    renderCharts(data, timeframe, modelFilter);
                });
        }

        function renderCharts(statData, timeframe, modelFilter) {
            var url = '/api/admin/analytics/charts?timeframe=' + encodeURIComponent(timeframe || '24h') + '&model=' + encodeURIComponent(modelFilter || 'all');
            authFetch(url)
                .then(function(res) { return res.json(); })
                .then(function(chartData) {
                    var ctxTrend = document.getElementById('trendChart').getContext('2d');
                    if (trendChartObj) trendChartObj.destroy();
                    trendChartObj = new Chart(ctxTrend, {
                        type: 'line',
                        data: {
                            labels: chartData.time_labels || [],
                            datasets: [
                                {
                                    label: '请求量 (次)',
                                    data: chartData.req_counts || [],
                                    borderColor: '#6366f1',
                                    backgroundColor: 'rgba(99, 102, 241, 0.15)',
                                    fill: true,
                                    tension: 0.4,
                                    yAxisID: 'y'
                                },
                                {
                                    label: '平均延迟 (ms)',
                                    data: chartData.latencies || [],
                                    borderColor: '#10b981',
                                    borderDash: [4, 4],
                                    fill: false,
                                    tension: 0.3,
                                    yAxisID: 'y1'
                                }
                            ]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: { legend: { position: 'top' } },
                            scales: {
                                y: {
                                    type: 'linear',
                                    display: true,
                                    position: 'left',
                                    title: { display: true, text: '请求量 (次)' },
                                    beginAtZero: true,
                                    suggestedMax: 10
                                },
                                y1: {
                                    type: 'linear',
                                    display: true,
                                    position: 'right',
                                    title: { display: true, text: '平均延迟 (ms)' },
                                    grid: { drawOnChartArea: false },
                                    beginAtZero: true
                                }
                            }
                        }
                    });

                    var ctxPie = document.getElementById('modelPieChart').getContext('2d');
                    if (modelPieChartObj) modelPieChartObj.destroy();
                    modelPieChartObj = new Chart(ctxPie, {
                        type: 'doughnut',
                        data: {
                            labels: chartData.model_labels || [],
                            datasets: [{
                                data: chartData.model_data || [],
                                backgroundColor: ['#6366f1', '#3b82f6', '#ec4899', '#8b5cf6', '#10b981']
                            }]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: { legend: { position: 'bottom' } }
                        }
                    });

                    var ctxBar = document.getElementById('tokenBarChart').getContext('2d');
                    if (tokenBarChartObj) tokenBarChartObj.destroy();
                    tokenBarChartObj = new Chart(ctxBar, {
                        type: 'bar',
                        data: {
                            labels: ['Prompt Input', 'KV Cache Saved', 'Completion Output'],
                            datasets: [{
                                label: 'Tokens 数量',
                                data: [statData.prompt_tokens || 0, statData.cached_tokens || 0, statData.completion_tokens || 0],
                                backgroundColor: ['#6366f1', '#10b981', '#f59e0b'],
                                borderRadius: 6
                            }]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: { legend: { display: false } },
                            scales: { y: { beginAtZero: true } }
                        }
                    });
                });
        }

        function loadTokens() {
            authFetch('/api/admin/tokens')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    var tbody = document.getElementById('tokens-table-body');
                    tbody.innerHTML = '';
                    var list = data.tokens || [];
                    if (list.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:20px;">暂无网关令牌</td></tr>';
                        return;
                    }
                    list.forEach(function(tok) {
                        var dateStr = (tok.created_at || '').substring(0, 10) || '2026-07-25';
                        var row = document.createElement('tr');
                        row.innerHTML = '<td>' + tok.id + '</td>' +
                            '<td><strong>' + tok.name + '</strong></td>' +
                            '<td style="font-family:monospace;">' + tok.token + '</td>' +
                            '<td><span class="badge-status badge-enabled">已启用</span></td>' +
                            '<td>' + dateStr + '</td>' +
                            '<td>' +
                                '<button class="btn btn-sm" onclick="copyText(\'' + tok.token + '\')">复制</button> ' +
                                '<button class="btn btn-sm" style="color:var(--danger);" onclick="deleteToken(\'' + tok.id + '\')">删除</button>' +
                            '</td>';
                        tbody.appendChild(row);
                    });
                });
        }

        function saveGatewayToken() {
            var name = document.getElementById('token-name-input').value.trim() || 'Desktop App Token';
            var val = document.getElementById('token-val-input').value.trim();

            authFetch('/api/admin/tokens', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name, token: val })
            }).then(function(res) { return res.json(); }).then(function(data) {
                showToast('✅ 已成功创建网关令牌！');
                closeModal('token-modal');
                loadTokens();
            });
        }

        function copyText(str) {
            navigator.clipboard.writeText(str).then(function() { showToast('已复制到剪贴板'); });
        }

        function deleteToken(id) {
            if (!confirm('确定删除该网关令牌吗？')) return;
            authFetch('/api/admin/tokens?id=' + encodeURIComponent(id), { method: 'DELETE' }).then(function() {
                showToast('已删除令牌');
                loadTokens();
            });
        }

        function loadLogs() {
            authFetch('/api/admin/logs')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    var tbody = document.getElementById('logs-table-body');
                    tbody.innerHTML = '';
                    if (!data.logs || data.logs.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:20px;">暂无日志数据</td></tr>';
                        return;
                    }
                    data.logs.forEach(function(l) {
                        var row = document.createElement('tr');
                        row.innerHTML = '<td>' + l.id + '</td>' +
                            '<td style="font-family:monospace;">' + l.request_id + '</td>' +
                            '<td>' + l.account_id + '</td>' +
                            '<td><code>' + l.model + '</code></td>' +
                            '<td>' + l.prompt_tokens + ' / ' + l.cached_tokens + ' / ' + l.completion_tokens + '</td>' +
                            '<td>' + l.latency_ms + ' ms</td>' +
                            '<td><span class="badge-status badge-enabled">' + l.status_code + '</span></td>' +
                            '<td>' + l.created_at + '</td>';
                        tbody.appendChild(row);
                    });
                });
        }

        function loadTasks() {
            authFetch('/api/admin/tasks')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    var tbody = document.getElementById('tasks-table-body');
                    tbody.innerHTML = '';
                    if (!data.tasks || data.tasks.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:20px;">暂无长任务运行记录</td></tr>';
                        return;
                    }
                    data.tasks.forEach(function(t) {
                        var row = document.createElement('tr');
                        row.innerHTML = '<td><code>' + t.id + '</code></td>' +
                            '<td>' + (t.session_id || '-') + '</td>' +
                            '<td><code>' + t.model + '</code></td>' +
                            '<td><span class="badge-status badge-enabled">' + t.status + '</span></td>' +
                            '<td>' + t.prompt_summary + '</td>' +
                            '<td>' + t.updated_at + '</td>';
                        tbody.appendChild(row);
                    });
                });
        }

        function loadModels() {
            authFetch('/api/admin/models')
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    renderModelsTable(data.models || []);
                });
        }

        function fetchOfficialModels() {
            showToast('正在实时向 Google Gemini 官方 API 获取最新模型列表...');
            authFetch('/api/admin/models/fetch-official', { method: 'POST' })
                .then(function(res) { return res.json(); })
                .then(function(data) {
                    if (data.status === 'ok') {
                        showToast('✅ 已成功从 Gemini 官方获取 ' + data.total_fetched + ' 个可用模型，并按 RPD 额度排序！');
                        renderModelsTable(data.models || []);
                    } else {
                        alert('❌ 同步失败: ' + (data.error || '无法连通官方 API'));
                    }
                });
        }

        function renderModelsTable(models) {
            var tbody = document.getElementById('models-table-body');
            tbody.innerHTML = '';
            models.forEach(function(m) {
                var rpdBadge = '';
                if (m.rpd >= 500) {
                    rpdBadge = '<span class="badge-rpd-500">' + m.rpd + ' 次 / 天 (高额度)</span>';
                } else if (m.rpd >= 100) {
                    rpdBadge = '<span class="badge-rpd-100">' + m.rpd + ' 次 / 天</span>';
                } else {
                    rpdBadge = '<span class="badge-rpd-20">' + m.rpd + ' 次 / 天</span>';
                }

                var row = document.createElement('tr');
                row.innerHTML = '<td><code>' + m.id + '</code></td>' +
                    '<td><strong>' + m.display_name + '</strong></td>' +
                    '<td>' + rpdBadge + '</td>' +
                    '<td>' + m.rpm + ' RPM / ' + m.tpm + ' TPM</td>' +
                    '<td><span class="pill-type">' + m.category + '</span></td>' +
                    '<td><span class="badge-status badge-enabled">可用</span></td>';
                tbody.appendChild(row);
            });
        }

        function saveSettings() {
            var url = document.getElementById('setting-url').value;
            var prefix = document.getElementById('setting-prefix').value === 'true';
            var cooldown = parseInt(document.getElementById('setting-cooldown').value) || 600;

            authFetch('/api/admin/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gemini_base_url: url, enable_prefix_locality: prefix, default_cooldown_sec: cooldown })
            }).then(function(res) { if (res.ok) showToast('已成功更新系统设置'); });
        }

        loadAccounts();
    </script>
</body>
</html>`

func ServeAdminUI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(AdminHTML))
}
