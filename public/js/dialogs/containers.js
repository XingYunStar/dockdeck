/* 容器相关弹层：创建容器、日志、详情抽屉 */

import { api, logsStreamUrl } from '../api.js';
import {
  icon,
  esc,
  toast,
  openModal,
  openDrawer,
  confirmModal,
  setBusy,
  friendlyError,
  formatBytes,
  formatPercent,
  formatRate,
  formatDateTime,
  formatDuration,
  timeAgo,
  toMillis,
  shortId,
  statusPill,
  stateLabel,
  stateAction,
  stripAnsi,
  copyText,
  downloadText,
  usageLevel,
} from '../utils.js';
import { errorState } from '../widgets.js';
import { openVolumeFileManager } from './volume-files.js';

function containerName(container) {
  return (
    container.Name ||
    (container.Names && container.Names[0] ? container.Names[0].replace(/^\//, '') : '') ||
    shortId(container.Id || container.id)
  );
}

/* -------------------------------------------------------------------------- */
/* 创建容器                                                                    */
/* -------------------------------------------------------------------------- */

export function openCreateContainerModal({ image = '', onCreated } = {}) {
  const modal = openModal({
    title: '创建容器',
    subtitle: '从本地镜像启动一个新容器',
    size: 'lg',
    content: `<form class="form" id="create-container-form" novalidate>
      <div class="form-grid">
        <div class="field span-2">
          <label for="cc-image">镜像 <span class="req">*</span></label>
          <input class="input" id="cc-image" name="image" list="cc-image-list" value="${esc(image)}" placeholder="例如 nginx:latest" autocomplete="off" data-autofocus>
          <datalist id="cc-image-list"></datalist>
          <p class="hint">使用本地已有镜像；若镜像不存在，请先到「镜像」页面拉取。</p>
        </div>
        <div class="field">
          <label for="cc-name">容器名称</label>
          <input class="input" id="cc-name" name="name" placeholder="可选，例如 my-nginx" autocomplete="off">
        </div>
        <div class="field">
          <label for="cc-restart">重启策略</label>
          <select class="select" id="cc-restart" name="restartPolicy">
            <option value="no">不自动重启</option>
            <option value="on-failure">失败时重启</option>
            <option value="always">总是重启</option>
            <option value="unless-stopped">除非手动停止</option>
          </select>
        </div>
        <div class="field span-2">
          <label for="cc-cmd">启动命令</label>
          <input class="input" id="cc-cmd" name="cmd" placeholder="留空使用镜像默认命令，例如 nginx -g 'daemon off;'" autocomplete="off">
        </div>
        <div class="field">
          <label for="cc-ports">端口映射</label>
          <textarea class="textarea" id="cc-ports" name="ports" rows="3" placeholder="8080:80&#10;127.0.0.1:5432:5432"></textarea>
          <p class="hint">每行一条：宿主机端口:容器端口，或 IP:宿主机端口:容器端口。</p>
        </div>
        <div class="field">
          <label for="cc-volumes">数据卷</label>
          <textarea class="textarea" id="cc-volumes" name="volumes" rows="3" placeholder="/host/data:/data&#10;my-volume:/var/lib/data:ro"></textarea>
          <p class="hint">每行一条：源:目标[:ro]。宿主机路径必须是绝对路径，也可以直接写命名卷。</p>
        </div>
        <div class="field span-2">
          <label for="cc-env">环境变量</label>
          <textarea class="textarea" id="cc-env" name="env" rows="3" placeholder="KEY=VALUE&#10;TZ=Asia/Shanghai"></textarea>
        </div>
        <label class="checkbox span-2"><input type="checkbox" name="start" checked><span>创建后立即启动</span></label>
      </div>
      <div class="form-error" data-error hidden></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-overlay-close>取消</button>
        <button type="submit" class="btn btn-primary">${icon('plus', 15)}<span>创建容器</span></button>
      </div>
    </form>`,
  });

  const form = modal.body.querySelector('#create-container-form');
  const errorEl = form.querySelector('[data-error]');
  const submitBtn = form.querySelector('button[type="submit"]');
  let submitting = false;

  const showFormError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = false;
    errorEl.scrollIntoView({ block: 'nearest' });
  };

  api
    .images()
    .then((images) => {
      if (modal.isClosed()) return;
      const datalist = modal.body.querySelector('#cc-image-list');
      if (!datalist) return;
      const references = new Set();
      for (const item of images) {
        for (const tag of item.RepoTags || []) {
          if (tag && tag !== '<none>:<none>') references.add(tag);
        }
      }
      datalist.innerHTML = [...references]
        .sort()
        .map((reference) => `<option value="${esc(reference)}"></option>`)
        .join('');
    })
    .catch(() => {});

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;

    const imageValue = form.elements.image.value.trim();
    if (!imageValue) {
      showFormError('请填写镜像名称');
      form.elements.image.focus();
      return;
    }

    errorEl.hidden = true;
    submitting = true;
    setBusy(submitBtn, true);

    const payload = {
      image: imageValue,
      name: form.elements.name.value.trim(),
      cmd: form.elements.cmd.value.trim(),
      restartPolicy: form.elements.restartPolicy.value,
      ports: form.elements.ports.value,
      volumes: form.elements.volumes.value,
      env: form.elements.env.value,
      start: form.elements.start.checked,
    };

    try {
      const result = await api.createContainer(payload);
      const label = result.name || shortId(result.id);
      if (result.warning) {
        toast(result.warning, 'warning', 7000);
      } else if (result.started) {
        toast(`容器 ${label} 已创建并启动`, 'success');
      } else {
        toast(`容器 ${label} 已创建`, 'success');
      }
      modal.close();
      onCreated?.(result);
    } catch (error) {
      submitting = false;
      setBusy(submitBtn, false);
      showFormError(friendlyError(error));
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 容器日志                                                                    */
/* -------------------------------------------------------------------------- */

export function openLogsModal(container) {
  const id = container.Id || container.id;
  const name = containerName(container);
  let alive = true;
  let eventSource = null;

  const modal = openModal({
    title: `日志 · ${name}`,
    subtitle: '最近 300 行 · 支持实时跟随',
    size: 'xl',
    className: 'modal-log',
    bodyClass: 'log-modal-body',
    content: `<div class="log-toolbar">
        <label class="switch">
          <input type="checkbox" id="log-follow" checked>
          <span class="switch-track"></span>
          <span>实时跟随</span>
        </label>
        <span class="log-status" id="log-status">
          <span class="log-dot"></span>
          <span id="log-status-text">正在加载…</span>
        </span>
        <div class="log-tools">
          <button type="button" class="btn btn-ghost btn-sm" id="log-copy">${icon('copy', 13)}<span>复制</span></button>
          <button type="button" class="btn btn-ghost btn-sm" id="log-download">${icon('download', 13)}<span>下载</span></button>
        </div>
      </div>
      <div class="log-shell">
        <pre class="log-view" id="log-view" tabindex="0"></pre>
        <div class="log-overlay" id="log-overlay">正在加载日志…</div>
      </div>`,
    onClose: () => {
      alive = false;
      closeStream();
    },
  });

  const viewEl = modal.body.querySelector('#log-view');
  const overlayEl = modal.body.querySelector('#log-overlay');
  const followEl = modal.body.querySelector('#log-follow');
  const statusEl = modal.body.querySelector('#log-status');
  const statusTextEl = modal.body.querySelector('#log-status-text');
  const copyBtn = modal.body.querySelector('#log-copy');
  const downloadBtn = modal.body.querySelector('#log-download');

  function setStatus(text, tone = '') {
    if (statusTextEl) statusTextEl.textContent = text;
    if (statusEl) {
      statusEl.classList.toggle('is-warn', tone === 'warn');
      statusEl.classList.toggle('is-error', tone === 'error');
    }
  }

  function closeStream() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  }

  function append(text, { initial = false } = {}) {
    if (!alive) return;
    const cleaned = stripAnsi(String(text || ''));
    if (!cleaned) return;
    const stick = initial || viewEl.scrollHeight - viewEl.scrollTop - viewEl.clientHeight < 80;
    viewEl.appendChild(document.createTextNode(cleaned));
    overlayEl.hidden = true;
    if (stick) viewEl.scrollTop = viewEl.scrollHeight;
  }

  function connectFollow() {
    if (!alive || !followEl.checked) return;
    closeStream();
    setStatus('正在连接实时日志…');
    const source = new EventSource(logsStreamUrl(id, 0));
    eventSource = source;

    source.onopen = () => {
      if (alive && eventSource === source) setStatus('实时跟随中');
    };
    source.onmessage = (event) => {
      if (!alive || eventSource !== source) return;
      try {
        const payload = JSON.parse(event.data);
        if (payload.text) append(payload.text);
      } catch {
        /* 忽略无法解析的行 */
      }
    };
    source.addEventListener('end', () => {
      if (eventSource !== source) return;
      source.close();
      eventSource = null;
      if (alive) setStatus('日志流已结束');
    });
    source.addEventListener('error', (event) => {
      if (eventSource !== source) return;
      if (event?.data) {
        try {
          const payload = JSON.parse(event.data);
          if (payload.error && alive) setStatus(payload.error, 'error');
        } catch {
          /* 忽略 */
        }
      }
      source.close();
      eventSource = null;
      if (alive) setStatus('实时连接已断开', 'warn');
    });
  }

  async function loadSnapshot() {
    setStatus('正在加载日志…');
    try {
      const data = await api.containerLogs(id, 300);
      if (!alive) return;
      viewEl.textContent = stripAnsi(data.logs || '');
      if (viewEl.textContent) {
        overlayEl.hidden = true;
        viewEl.scrollTop = viewEl.scrollHeight;
        setStatus(followEl.checked ? '已加载，建立实时连接…' : '已加载');
      } else {
        overlayEl.textContent = '暂无日志输出';
        overlayEl.hidden = false;
        setStatus('暂无日志');
      }
    } catch (error) {
      if (!alive) return;
      overlayEl.textContent = `加载日志失败：${friendlyError(error)}`;
      overlayEl.hidden = false;
      followEl.checked = false;
      setStatus('加载失败', 'error');
    }
  }

  followEl.addEventListener('change', () => {
    if (followEl.checked) {
      connectFollow();
    } else {
      closeStream();
      setStatus('实时跟随已暂停');
    }
  });

  copyBtn.addEventListener('click', async () => {
    const text = viewEl.textContent;
    if (!text) {
      toast('暂无日志可复制', 'info');
      return;
    }
    const ok = await copyText(text);
    toast(ok ? '日志已复制到剪贴板' : '复制失败，请手动选择文本复制', ok ? 'success' : 'error');
  });

  downloadBtn.addEventListener('click', () => {
    const text = viewEl.textContent;
    if (!text) {
      toast('暂无日志可下载', 'info');
      return;
    }
    const safeName = name.replace(/[^\w.-]+/g, '_');
    downloadText(`${safeName}-logs.txt`, text);
  });

  loadSnapshot().finally(() => {
    if (alive && followEl.checked) connectFollow();
  });
}

/* -------------------------------------------------------------------------- */
/* 容器详情抽屉                                                                */
/* -------------------------------------------------------------------------- */

const ACTION_TOAST = {
  start: '已启动',
  stop: '已停止',
  restart: '已重启',
  unpause: '已恢复',
  pause: '已暂停',
  kill: '已终止',
};

const STATS_POLL_INTERVAL_MS = 2500;

const RESTART_POLICY_LABELS = {
  no: '不自动重启',
  'on-failure': '失败时重启',
  always: '总是重启',
  'unless-stopped': '除非手动停止',
};

function policyLabel(policy = {}) {
  const name = policy?.Name || 'no';
  const base = RESTART_POLICY_LABELS[name] || name;
  if (name === 'on-failure' && policy.MaximumRetryCount) {
    return `${base}（最多 ${policy.MaximumRetryCount} 次）`;
  }
  return base;
}

function joinCommand(entrypoint, cmd) {
  const parts = [...(Array.isArray(entrypoint) ? entrypoint : []), ...(Array.isArray(cmd) ? cmd : [])];
  return parts.join(' ');
}

function kvItem(label, valueHtml, { mono = false, title = '' } = {}) {
  return `<div class="kv-item">
    <div class="kv-label">${esc(label)}</div>
    <div class="kv-value${mono ? ' mono' : ''}"${title ? ` title="${esc(title)}"` : ''}>${valueHtml}</div>
  </div>`;
}

function portsMarkup(ports) {
  const entries = Object.entries(ports || {});
  if (entries.length === 0) return '<span class="muted">未配置端口映射</span>';
  const seen = new Set();
  const chips = [];
  for (const [portKey, bindings] of entries) {
    if (!bindings || bindings.length === 0) {
      if (!seen.has(portKey)) {
        seen.add(portKey);
        chips.push(`<span class="port-chip" title="仅暴露，未映射到宿主机">${esc(portKey)}</span>`);
      }
      continue;
    }
    for (const binding of bindings) {
      const key = `${binding.HostPort || ''}->${portKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hostIp = binding.HostIp && !['0.0.0.0', '::'].includes(binding.HostIp) ? `${binding.HostIp}:` : '';
      const label = `${hostIp}${binding.HostPort || '随机端口'} → ${portKey}`;
      chips.push(`<span class="port-chip" title="${esc(label)}">${esc(label)}</span>`);
    }
  }
  return `<div class="port-list">${chips.join('')}</div>`;
}

function networksMarkup(networks) {
  const entries = Object.entries(networks || {});
  if (entries.length === 0) return '<span class="muted">未连接网络</span>';
  return `<div class="network-list">
    ${entries
      .map(([name, network]) => {
        const ip = network?.IPAddress || network?.GlobalIPv6Address || '';
        return `<span class="net-chip">
          <span class="net-chip-name">${esc(name)}</span>
          ${ip ? `<span class="mono net-chip-ip">${esc(ip)}</span>` : ''}
        </span>`;
      })
      .join('')}
  </div>`;
}

function mountsMarkup(mounts) {
  if (!mounts || mounts.length === 0) return '<div class="muted drawer-muted">没有挂载数据卷或目录</div>';
  const typeLabels = { bind: '绑定', volume: '卷', tmpfs: 'tmpfs', npipe: 'npipe', cluster: '集群' };
  return `<div class="mount-list">
    ${mounts
      .map((mount) => {
        const type = String(mount.Type || 'mount');
        const destination = mount.Destination || mount.Target || '';
        const source = mount.Source || mount.Name || '';
        const readOnly = mount.RW === false || /^ro\b/.test(String(mount.Mode || ''));
        const manageable = type === 'volume' || type === 'bind';
        return `<div class="mount-row${manageable ? ' is-clickable' : ''}"${manageable ? ` data-action="open-volume" data-mount-destination="${esc(destination)}" data-volume-name="${esc(mount.Name || '')}" data-mount-read-only="${readOnly ? '1' : '0'}"` : ''}>
          <div class="mount-top">
            <span class="type-chip">${esc(typeLabels[type] || type)}</span>
            <span class="mount-dest mono" title="${esc(destination)}">${esc(destination)}</span>
            <span class="mode-chip ${readOnly ? 'is-ro' : ''}">${readOnly ? '只读' : '读写'}</span>
            ${manageable ? `<button type="button" class="mount-file-btn" data-action="open-volume" title="查看和修改挂载目录中的文件">${icon('folder', 12)}<span>文件</span></button>` : ''}
          </div>
          <div class="mount-source mono" title="${esc(source)}">${esc(source)}</div>
        </div>`;
      })
      .join('')}
  </div>`;
}

function metricsPlaceholder() {
  return `<div class="metric-grid">
    <div class="metric-card">
      <div class="metric-label">${icon('cpu', 13)} CPU 使用率</div>
      <div class="skeleton" style="width:78px;height:24px;margin-top:7px"></div>
      <div class="skeleton" style="width:100%;height:6px;margin-top:11px"></div>
    </div>
    <div class="metric-card">
      <div class="metric-label">${icon('activity', 13)} 内存占用</div>
      <div class="skeleton" style="width:102px;height:24px;margin-top:7px"></div>
      <div class="skeleton" style="width:100%;height:6px;margin-top:11px"></div>
    </div>
    <div class="metric-card">
      <div class="metric-label">${icon('network', 13)} 网络 I/O</div>
      <div class="skeleton" style="width:72%;height:13px;margin-top:9px"></div>
      <div class="skeleton" style="width:58%;height:13px;margin-top:8px"></div>
    </div>
    <div class="metric-card">
      <div class="metric-label">${icon('hardDrive', 13)} 磁盘读写</div>
      <div class="skeleton" style="width:64%;height:13px;margin-top:9px"></div>
      <div class="skeleton" style="width:76%;height:13px;margin-top:8px"></div>
    </div>
  </div>`;
}

function ioRow(label, totalBytes, rate) {
  return `<div class="io-row">
    <span class="io-label">${label}</span>
    <span class="io-total" title="${esc(formatBytes(totalBytes))}">${esc(formatBytes(totalBytes))}</span>
    <span class="io-rate" title="最近一次采样速率">${esc(formatRate(rate))}</span>
  </div>`;
}

function metricsMarkup(stats) {
  const cpu = Number(stats.cpuPercent) || 0;
  const memPercent = Number(stats.memoryPercent) || 0;
  const memoryLimit = Number(stats.memoryLimit) || 0;
  const pids = stats.pids;
  const network = stats.network || {};
  const blockIo = stats.blockIo || {};
  const rates = stats.rates || {};
  const pidsText = pids !== null && pids !== undefined ? ` · ${esc(String(pids))} 进程` : '';

  return `<div class="metric-grid">
    <div class="metric-card">
      <div class="metric-label">${icon('cpu', 13)} CPU 使用率</div>
      <div class="metric-value">${esc(formatPercent(cpu, 1))}</div>
      <div class="metric-sub">100% 代表 1 个 CPU 核心</div>
      <div class="metric-bar"><span class="${usageLevel(cpu)}" style="width:${Math.min(100, Math.max(0, cpu))}%"></span></div>
    </div>
    <div class="metric-card">
      <div class="metric-label">${icon('activity', 13)} 内存占用</div>
      <div class="metric-value">${esc(formatBytes(stats.memoryUsage))}</div>
      <div class="metric-sub">${memoryLimit > 0 ? `${esc(formatPercent(memPercent, 1))} · 上限 ${esc(formatBytes(memoryLimit))}` : '无内存上限数据'}${pidsText}</div>
      <div class="metric-bar"><span class="${usageLevel(memPercent)}" style="width:${Math.min(100, Math.max(0, memPercent))}%"></span></div>
    </div>
    <div class="metric-card">
      <div class="metric-label">${icon('network', 13)} 网络 I/O</div>
      ${ioRow('↓ 接收', network.rxBytes || 0, rates.networkRxBytesPerSec)}
      ${ioRow('↑ 发送', network.txBytes || 0, rates.networkTxBytesPerSec)}
    </div>
    <div class="metric-card">
      <div class="metric-label">${icon('hardDrive', 13)} 磁盘读写</div>
      ${ioRow('读', blockIo.readBytes || 0, rates.blockReadBytesPerSec)}
      ${ioRow('写', blockIo.writeBytes || 0, rates.blockWriteBytesPerSec)}
    </div>
  </div>
  <div class="metric-note">网络 / 磁盘数值为容器启动以来的累计 I/O，右侧为最近一次采样速率。</div>`;
}

function detailMarkup(inspect) {
  const config = inspect.Config || {};
  const state = inspect.State || {};
  const status = state.Status || 'unknown';
  const running = Boolean(state.Running);
  const name = String(inspect.Name || '').replace(/^\//, '');
  const imageName = config.Image || '—';
  const command = joinCommand(config.Entrypoint, config.Cmd) || '—';
  const created = inspect.Created || '';
  const startedAt = state.StartedAt || '';
  const startedMillis = toMillis(startedAt);
  const hasStarted = startedMillis > Date.UTC(2000, 0, 1);
  const env = Array.isArray(config.Env) ? config.Env : [];
  const labels = inspect.Config?.Labels || {};
  const labelEntries = Object.entries(labels);
  const mounts = Array.isArray(inspect.Mounts) ? inspect.Mounts : [];
  const ports = inspect.NetworkSettings?.Ports || {};
  const networks = inspect.NetworkSettings?.Networks || {};
  const primary = stateAction(status === 'restarting' ? 'running' : status);
  const disabled = ['removing', 'dead'].includes(status);
  const hasManagedMounts = mounts.some(
    (mount) => mount.Type === 'volume' || mount.Type === 'bind',
  );

  return `
    <div class="drawer-actions">
      <button type="button" class="btn btn-primary btn-sm" data-action="${primary.action}" ${disabled ? 'disabled' : ''}>
        ${icon(primary.icon, 14)}<span>${esc(primary.label)}</span>
      </button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="restart" ${disabled ? 'disabled' : ''}>
        ${icon('restart', 14)}<span>重启</span>
      </button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="logs">
        ${icon('fileText', 14)}<span>日志</span>
      </button>
      <button type="button" class="btn btn-ghost btn-sm danger-ghost" data-action="delete">
        ${icon('trash', 14)}<span>删除</span>
      </button>
    </div>

    <section class="drawer-section">
      <div class="section-title">${icon('activity', 14)} 资源占用${running ? '<span class="live-indicator"><span class="live-dot"></span>实时刷新</span>' : ''}</div>
      <div id="container-metrics">${running ? metricsPlaceholder() : '<div class="metrics-unavailable">容器未运行，暂无实时资源数据</div>'}</div>
    </section>

    <section class="drawer-section">
      <div class="section-title">${icon('info', 14)} 基本信息</div>
      <div class="kv-grid">
        ${kvItem('容器名称', esc(name || '—'))}
        ${kvItem(
          '容器 ID',
          `<span class="id-with-copy"><span class="mono" title="${esc(inspect.Id || '')}">${esc(shortId(inspect.Id, 12))}</span><button type="button" class="copy-btn" data-copy="${esc(inspect.Id || '')}" title="复制容器 ID" aria-label="复制容器 ID">${icon('copy', 13)}</button></span>`,
        )}
        ${kvItem('镜像', esc(imageName), { title: imageName, mono: true })}
        ${kvItem('镜像 ID', esc(shortId(inspect.Image || '', 12)), { title: inspect.Image || '' })}
        ${kvItem('启动命令', esc(command), { title: command, mono: true })}
        ${kvItem('工作目录', esc(config.WorkingDir || '—'), { mono: true })}
        ${kvItem('创建时间', esc(timeAgo(created)), { title: formatDateTime(created) })}
        ${kvItem('启动时间', hasStarted ? esc(formatDateTime(startedAt)) : '—', { title: hasStarted ? String(startedAt) : '' })}
        ${kvItem('运行时长', running ? esc(formatDuration(startedAt)) : '—')}
        ${kvItem('退出码', status === 'exited' || status === 'dead' ? esc(String(state.ExitCode ?? 0)) : '—')}
        ${kvItem('重启次数', esc(String(inspect.RestartCount ?? 0)))}
        ${kvItem('重启策略', esc(policyLabel(inspect.HostConfig?.RestartPolicy)))}
        ${kvItem('平台', esc(inspect.Platform || '—'))}
        ${kvItem('当前状态', esc(stateLabel(status)))}
      </div>
    </section>

    <section class="drawer-section">
      <div class="section-title">${icon('network', 14)} 端口与网络</div>
      <div class="drawer-block">
        <div class="kv-label">端口映射</div>
        ${portsMarkup(ports)}
      </div>
      <div class="drawer-block">
        <div class="kv-label">网络</div>
        ${networksMarkup(networks)}
      </div>
    </section>

    <section class="drawer-section">
      <div class="section-title">${icon('volume', 14)} 挂载 (${mounts.length})</div>
      ${mountsMarkup(mounts)}
      ${hasManagedMounts ? '<div class="drawer-muted mount-hint">点击数据卷或绑定挂载行，或“文件”按钮，可查看和修改其中的文件。</div>' : ''}
    </section>

    ${
      running
        ? `<section class="drawer-section">
          <div class="section-title">${icon('terminal', 14)} 执行命令</div>
          <form class="exec-form" id="exec-form">
            <input class="input mono" name="cmd" id="exec-cmd" placeholder="例如 ls -la /app" autocomplete="off" spellcheck="false">
            <button type="submit" class="btn btn-primary">${icon('play', 13)}<span>执行</span></button>
          </form>
          <p class="hint">通过 /bin/sh -c 执行，适用于非交互式命令，最长 30 秒。</p>
          <pre class="exec-output" id="exec-output" hidden></pre>
          <div class="exec-meta" id="exec-meta"></div>
        </section>`
        : ''
    }

    ${
      env.length
        ? `<section class="drawer-section">
          <details class="details">
            <summary><span class="details-caret">${icon('chevronRight', 14)}</span>${icon('fileText', 14)} 环境变量 <span class="summary-count">${env.length}</span></summary>
            <div class="details-body"><pre class="code-box">${esc(env.join('\n'))}</pre></div>
          </details>
        </section>`
        : ''
    }

    ${
      labelEntries.length
        ? `<section class="drawer-section">
          <details class="details">
            <summary><span class="details-caret">${icon('chevronRight', 14)}</span>${icon('tag', 14)} 标签 <span class="summary-count">${labelEntries.length}</span></summary>
            <div class="details-body"><pre class="code-box">${esc(labelEntries.map(([key, value]) => `${key}=${value}`).join('\n'))}</pre></div>
          </details>
        </section>`
        : ''
    }
  `;
}

export function openContainerDrawer(container, { onChanged } = {}) {
  const id = container.Id || container.id;
  const initialName = containerName(container);
  const initialState = container.State || 'unknown';
  let alive = true;
  let detailSeq = 0;
  let inspect = null;
  let statsTimer = null;
  let statsLoading = false;
  let statsFailures = 0;

  const drawer = openDrawer({
    title: initialName,
    subtitle: `${statusPill(initialState)}<span class="sub-sep">·</span><span class="mono">${esc(shortId(id, 12))}</span>`,
    content: `<div class="drawer-loading">
      <span class="skeleton" style="width:100%;height:36px;border-radius:10px"></span>
      <span class="skeleton" style="width:100%;height:76px;border-radius:12px;margin-top:14px"></span>
      <span class="skeleton" style="width:70%;height:14px;margin-top:20px"></span>
      <span class="skeleton" style="width:100%;height:140px;border-radius:12px;margin-top:12px"></span>
    </div>`,
    onClose: () => {
      alive = false;
      detailSeq += 1;
      stopStatsPolling();
    },
  });

  const body = drawer.body;
  body.addEventListener('click', onClick);
  body.addEventListener('submit', onSubmit);

  function updateHeader(currentInspect) {
    const status = currentInspect.State?.Status || 'unknown';
    const name = String(currentInspect.Name || '').replace(/^\//, '') || initialName;
    drawer.titleEl.textContent = name;
    drawer.subtitleEl.innerHTML = `${statusPill(status)}<span class="sub-sep">·</span><span class="mono">${esc(shortId(id, 12))}</span>`;
  }

  function stopStatsPolling() {
    if (statsTimer) {
      clearInterval(statsTimer);
      statsTimer = null;
    }
  }

  function startStatsPolling() {
    if (statsTimer || !alive) return;
    statsTimer = setInterval(() => {
      if (!alive || document.hidden) return;
      if (!inspect?.State?.Running) return;
      loadStats();
    }, STATS_POLL_INTERVAL_MS);
  }

  async function loadStats() {
    if (!alive || statsLoading) return;
    const token = detailSeq;
    statsLoading = true;
    try {
      const stats = await api.containerStats(id);
      if (!alive || token !== detailSeq) return;
      statsFailures = 0;
      const target = body.querySelector('#container-metrics');
      if (target) target.innerHTML = metricsMarkup(stats);
    } catch {
      if (!alive || token !== detailSeq) return;
      statsFailures += 1;
      const target = body.querySelector('#container-metrics');
      if (target) target.innerHTML = '<div class="metrics-unavailable">统计数据暂时不可用</div>';
      if (statsFailures >= 3) stopStatsPolling();
    } finally {
      statsLoading = false;
    }
  }

  async function refreshDetail({ silent = true } = {}) {
    const token = ++detailSeq;
    try {
      const data = await api.container(id);
      if (!alive || token !== detailSeq) return;
      inspect = data;
      const scrollTop = body.scrollTop;
      body.innerHTML = detailMarkup(data);
      body.scrollTop = scrollTop;
      updateHeader(data);
      if (data.State?.Running) {
        statsFailures = 0;
        startStatsPolling();
        loadStats();
      } else {
        stopStatsPolling();
      }
    } catch (error) {
      if (!alive || token !== detailSeq) return;
      if (!inspect) {
        body.innerHTML = errorState({
          title: '无法读取容器详情',
          message: friendlyError(error),
        });
      } else if (!silent) {
        toast(`刷新失败：${friendlyError(error)}`, 'error');
      }
    }
  }

  async function performAction(action, button) {
    setBusy(button, true);
    try {
      await api.containerAction(id, action);
      toast(`容器${ACTION_TOAST[action] || '操作已完成'}`, 'success');
      await refreshDetail();
      onChanged?.();
    } catch (error) {
      setBusy(button, false);
      toast(`操作失败：${friendlyError(error)}`, 'error');
    }
  }

  async function deleteCurrent(button) {
    const name = inspect ? String(inspect.Name || '').replace(/^\//, '') : initialName;
    const ok = await confirmModal({
      title: '删除容器',
      message: `确定要删除容器 <b>${esc(name)}</b> 吗？<br><span class="confirm-note">容器会被强制停止并永久删除，未命名卷可能保留。</span>`,
      confirmText: '删除容器',
      danger: true,
    });
    if (!ok) return;
    setBusy(button, true);
    try {
      await api.removeContainer(id, { force: true });
      toast(`容器 ${name} 已删除`, 'success');
      drawer.close();
      onChanged?.();
    } catch (error) {
      setBusy(button, false);
      toast(`删除失败：${friendlyError(error)}`, 'error');
    }
  }

  async function onClick(event) {
    const copyButton = event.target.closest('[data-copy]');
    if (copyButton) {
      const ok = await copyText(copyButton.dataset.copy || '');
      toast(ok ? '已复制到剪贴板' : '复制失败', ok ? 'success' : 'error');
      return;
    }

    const retryButton = event.target.closest('[data-retry]');
    if (retryButton) {
      refreshDetail();
      return;
    }

    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;

    if (action === 'logs') {
      const name = inspect ? String(inspect.Name || '').replace(/^\//, '') : initialName;
      openLogsModal({ Id: id, Name: name });
      return;
    }
    if (action === 'open-volume') {
      const mountEl = button.closest('[data-mount-destination]');
      const destination = mountEl?.dataset.mountDestination || '';
      const mountInfo = (inspect?.Mounts || []).find(
        (mount) =>
          (mount.Type === 'volume' || mount.Type === 'bind') &&
          mount.Destination === destination,
      );
      if (!mountInfo) {
        toast('未找到该挂载，请刷新后重试', 'error');
        return;
      }
      openVolumeFileManager({
        containerId: id,
        containerName: inspect ? String(inspect.Name || '').replace(/^\//, '') : initialName,
        mount: mountInfo,
      });
      return;
    }
    if (action === 'delete') {
      await deleteCurrent(button);
      return;
    }
    if (['start', 'stop', 'restart', 'unpause', 'pause', 'kill'].includes(action)) {
      await performAction(action, button);
    }
  }

  async function onSubmit(event) {
    const form = event.target.closest('.exec-form');
    if (!form) return;
    event.preventDefault();

    const input = form.elements.cmd;
    const button = form.querySelector('button[type="submit"]');
    const command = input.value.trim();
    if (!command) {
      input.focus();
      return;
    }

    const outputEl = body.querySelector('#exec-output');
    const metaEl = body.querySelector('#exec-meta');
    setBusy(button, true);
    if (metaEl) {
      metaEl.textContent = '正在执行…';
      metaEl.classList.remove('is-error');
    }

    try {
      const result = await api.containerExec(id, command);
      if (!alive) return;
      const currentOutput = body.querySelector('#exec-output');
      const currentMeta = body.querySelector('#exec-meta');
      if (currentOutput) {
        currentOutput.hidden = false;
        currentOutput.textContent = stripAnsi(result.output || '') || '（无输出）';
        currentOutput.scrollTop = currentOutput.scrollHeight;
      }
      if (currentMeta) {
        const ok = result.exitCode === 0;
        currentMeta.textContent = result.exitCode === null ? '执行完成' : ok ? '执行成功 · 退出码 0' : `执行失败 · 退出码 ${result.exitCode}`;
        currentMeta.classList.toggle('is-error', !ok && result.exitCode !== null);
      }
    } catch (error) {
      if (!alive) return;
      const currentOutput = body.querySelector('#exec-output');
      const currentMeta = body.querySelector('#exec-meta');
      if (currentOutput) {
        currentOutput.hidden = false;
        currentOutput.textContent = friendlyError(error);
      }
      if (currentMeta) {
        currentMeta.textContent = '执行失败';
        currentMeta.classList.add('is-error');
      }
    } finally {
      if (alive) setBusy(button, false);
    }
  }

  refreshDetail();
  return drawer;
}
