/* 镜像相关弹层：拉取镜像、查看镜像详情 */

import { api, pullImage } from '../api.js';
import {
  icon,
  esc,
  toast,
  openModal,
  setBusy,
  friendlyError,
  formatBytes,
  formatDateTime,
  shortId,
} from '../utils.js';
import { openCreateContainerModal } from './containers.js';

const PULL_STATUS_LABELS = {
  'Pulling fs layer': '拉取镜像层',
  Waiting: '等待中',
  Downloading: '下载中',
  'Verifying Checksum': '校验中',
  'Download complete': '下载完成',
  Extracting: '解压中',
  'Pull complete': '层拉取完成',
  'Already exists': '层已存在',
  'Layer already exists': '层已存在',
};

const LAYER_STATUSES = new Set([
  'Pulling fs layer',
  'Waiting',
  'Downloading',
  'Verifying Checksum',
  'Download complete',
  'Extracting',
  'Pull complete',
  'Already exists',
  'Layer already exists',
]);

const LAYER_DONE_STATUSES = new Set(['Pull complete', 'Already exists', 'Layer already exists']);

export function openPullImageModal({ onPulled } = {}) {
  const controller = new AbortController();
  let alive = true;
  let finished = false;
  let submitting = false;
  const layers = new Map();
  const logLines = [];
  const lastStatusById = new Map();
  let lastNonLayerStatus = '';

  const suggestions = ['nginx:alpine', 'redis:7-alpine', 'postgres:16-alpine', 'mysql:8', 'httpd:2.4-alpine'];

  const modal = openModal({
    title: '拉取镜像',
    subtitle: '从镜像仓库下载并缓存到本地',
    size: 'md',
    content: `<form class="form" id="pull-form" novalidate>
      <div class="field">
        <label for="pull-name">镜像名称 <span class="req">*</span></label>
        <input class="input" id="pull-name" name="name" placeholder="nginx:latest" autocomplete="off" spellcheck="false" data-autofocus>
        <p class="hint">格式：仓库/镜像:标签，例如 nginx:alpine、postgres:16。</p>
      </div>
      <div class="chip-row">
        ${suggestions.map((item) => `<button type="button" class="chip-btn" data-suggestion="${esc(item)}">${esc(item)}</button>`).join('')}
      </div>
      <div class="form-error" data-error hidden></div>
      <div class="pull-progress" id="pull-progress" hidden>
        <div class="progress-head">
          <span class="progress-label" id="pull-status">准备拉取…</span>
          <span class="progress-value" id="pull-percent">0%</span>
        </div>
        <div class="progress-bar"><div class="progress-fill" id="pull-fill"></div></div>
        <div class="progress-sub" id="pull-sub"></div>
        <pre class="pull-log" id="pull-log" aria-live="polite"></pre>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-overlay-close>取消</button>
        <button type="submit" class="btn btn-primary">${icon('cloudDownload', 15)}<span>拉取镜像</span></button>
      </div>
    </form>`,
    onClose: () => {
      alive = false;
      if (!finished) controller.abort();
    },
  });

  const form = modal.body.querySelector('#pull-form');
  const input = form.querySelector('#pull-name');
  const errorEl = form.querySelector('[data-error]');
  const submitBtn = form.querySelector('button[type="submit"]');
  const cancelBtn = form.querySelector('[data-overlay-close]');
  const progressEl = form.querySelector('#pull-progress');
  const statusEl = form.querySelector('#pull-status');
  const percentEl = form.querySelector('#pull-percent');
  const fillEl = form.querySelector('#pull-fill');
  const subEl = form.querySelector('#pull-sub');
  const logEl = form.querySelector('#pull-log');
  const suggestionButtons = Array.from(form.querySelectorAll('[data-suggestion]'));

  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.hidden = false;
    errorEl.scrollIntoView({ block: 'nearest' });
  };

  const setControlsDisabled = (disabled) => {
    input.disabled = disabled;
    suggestionButtons.forEach((button) => {
      button.disabled = disabled;
    });
  };

  const appendLog = (line) => {
    const text = String(line || '').trim();
    if (!text) return;
    logLines.push(text);
    while (logLines.length > 300) logLines.shift();
    logEl.textContent = logLines.join('\n');
    logEl.scrollTop = logEl.scrollHeight;
  };

  const setProgress = (percent, label, sub = '') => {
    const safePercent = Math.max(0, Math.min(100, percent));
    percentEl.textContent = `${Math.round(safePercent)}%`;
    fillEl.style.width = `${safePercent}%`;
    if (label) statusEl.textContent = label;
    subEl.textContent = sub;
  };

  const updateFromEvent = (event) => {
    if (!alive) return;
    const status = String(event.status || '');
    const itemId = event.id ? String(event.id) : '';
    const shortItem = itemId ? shortId(itemId, 12) : '';

    if (status) {
      const isLayerEvent = itemId && LAYER_STATUSES.has(status);
      if (isLayerEvent) {
        if (!layers.has(itemId)) {
          layers.set(itemId, { current: 0, total: 0, done: false });
        }
        const layer = layers.get(itemId);
        const detail = event.progressDetail || {};
        if (status === 'Downloading' || status === 'Download complete') {
          if (Number.isFinite(detail.total)) {
            layer.total = Math.max(layer.total, Number(detail.total) || 0);
          }
          if (Number.isFinite(detail.current)) {
            layer.current = Math.max(layer.current, Number(detail.current) || 0);
          }
          if (status === 'Download complete' && layer.total > 0) {
            layer.current = layer.total;
          }
        }
        if (LAYER_DONE_STATUSES.has(status)) {
          layer.done = true;
          if (layer.total > 0) layer.current = layer.total;
        }
      }

      let shouldLog = false;
      if (isLayerEvent) {
        shouldLog = lastStatusById.get(itemId) !== status;
        if (shouldLog) lastStatusById.set(itemId, status);
      } else {
        shouldLog = lastNonLayerStatus !== status;
        if (shouldLog) lastNonLayerStatus = status;
      }

      if (shouldLog) {
        const progressText =
          status === 'Downloading' && Number.isFinite(event.progressDetail?.total)
            ? ` ${Math.round((Number(event.progressDetail.current || 0) / Number(event.progressDetail.total || 1)) * 100)}%`
            : '';
        appendLog(`${shortItem ? `[${shortItem}] ` : ''}${status}${progressText}`);
        statusEl.textContent = PULL_STATUS_LABELS[status] || status || '拉取中…';
      }
    }

    const layerValues = [...layers.values()];
    const layerCount = layerValues.length;
    const doneCount = layerValues.filter((layer) => layer.done).length;
    const totalBytes = layerValues.reduce((sum, layer) => sum + layer.total, 0);
    const currentBytes = layerValues.reduce((sum, layer) => sum + layer.current, 0);
    let percent = 0;
    if (totalBytes > 0) percent = (currentBytes / totalBytes) * 100;
    else if (layerCount > 0) percent = (doneCount / layerCount) * 100;
    const sub = layerCount > 0 ? `镜像层 ${doneCount}/${layerCount} 已完成` : '';
    setProgress(Math.min(99, percent), null, sub);
  };

  form.addEventListener('click', (event) => {
    const suggestion = event.target.closest('[data-suggestion]');
    if (!suggestion || submitting || finished) return;
    input.value = suggestion.dataset.suggestion || '';
    input.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (finished) {
      modal.close();
      return;
    }
    if (submitting) return;

    const name = input.value.trim();
    if (!name) {
      showError('请填写镜像名称');
      input.focus();
      return;
    }

    errorEl.hidden = true;
    submitting = true;
    setControlsDisabled(true);
    setBusy(submitBtn, true);
    progressEl.hidden = false;
    logLines.length = 0;
    layers.clear();
    lastStatusById.clear();
    lastNonLayerStatus = '';
    logEl.textContent = '';
    statusEl.textContent = '准备拉取…';
    setProgress(0, null, '');

    try {
      await pullImage(name, {
        signal: controller.signal,
        onEvent: updateFromEvent,
      });
      if (!alive) return;
      finished = true;
      setProgress(100, '拉取完成', '镜像已下载到本地');
      appendLog(`Successfully pulled ${name}`);
      toast(`镜像 ${name} 拉取成功`, 'success');
      setBusy(submitBtn, false);
      submitBtn.innerHTML = `${icon('check', 15)}<span>完成</span>`;
      if (cancelBtn) cancelBtn.textContent = '关闭';
      onPulled?.();
    } catch (error) {
      if (!alive || error?.name === 'AbortError') return;
      submitting = false;
      setControlsDisabled(false);
      setBusy(submitBtn, false);
      statusEl.textContent = '拉取失败';
      appendLog(`ERROR: ${error.message || error}`);
      showError(friendlyError(error));
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 镜像详情                                                                    */
/* -------------------------------------------------------------------------- */

function kvItem(label, valueHtml, { mono = false, title = '' } = {}) {
  return `<div class="kv-item">
    <div class="kv-label">${esc(label)}</div>
    <div class="kv-value${mono ? ' mono' : ''}"${title ? ` title="${esc(title)}"` : ''}>${valueHtml}</div>
  </div>`;
}

function imageReferences(image) {
  const tags = (image.RepoTags || []).filter((tag) => tag && tag !== '<none>:<none>');
  const digests = (image.RepoDigests || []).filter((digest) => digest && digest !== '<none>@<none>');
  return { tags, digests };
}

function inspectMarkup(detail) {
  const config = detail.Config || {};
  const env = Array.isArray(config.Env) ? config.Env : [];
  const labels = Object.entries(config.Labels || {});
  const exposed = Object.keys(config.ExposedPorts || {});
  const entrypoint = Array.isArray(config.Entrypoint) ? config.Entrypoint.join(' ') : '';
  const cmd = Array.isArray(config.Cmd) ? config.Cmd.join(' ') : '';
  const references = imageReferences(detail);

  return `
    <div class="detail-chips">
      <span class="summary-chip">${icon('hardDrive', 13)} ${esc(formatBytes(detail.Size))}</span>
      <span class="summary-chip">${icon('cpu', 13)} ${esc(detail.Os || '')}/${esc(detail.Architecture || '')}</span>
      <span class="summary-chip">${icon('clock', 13)} ${esc(formatDateTime(detail.Created))}</span>
    </div>

    <section class="drawer-section">
      <div class="section-title">${icon('tag', 14)} 引用</div>
      <div class="tag-list">
        ${references.tags.length ? references.tags.map((tag) => `<span class="tag-chip">${esc(tag)}</span>`).join('') : '<span class="muted">悬空镜像（没有标签）</span>'}
      </div>
      ${
        references.digests.length
          ? `<div class="detail-digests">${references.digests
              .map((digest) => `<div class="mono detail-digest" title="${esc(digest)}">${esc(digest)}</div>`)
              .join('')}</div>`
          : ''
      }
    </section>

    <section class="drawer-section">
      <div class="section-title">${icon('info', 14)} 基本信息</div>
      <div class="kv-grid">
        ${kvItem('镜像 ID', esc(shortId(detail.Id, 12)), { title: detail.Id || '', mono: true })}
        ${kvItem('镜像大小', esc(formatBytes(detail.Size)))}
        ${kvItem('创建时间', esc(formatDateTime(detail.Created)))}
        ${kvItem('作者', esc(detail.Author || '—'))}
        ${kvItem('架构 / 系统', esc(`${detail.Architecture || '—'} / ${detail.Os || '—'}`))}
        ${kvItem('用户', esc(config.User || '—'), { mono: true })}
        ${kvItem('工作目录', esc(config.WorkingDir || '—'), { mono: true })}
        ${kvItem('暴露端口', esc(exposed.join(', ') || '—'), { mono: true })}
        ${kvItem('Entrypoint', esc(entrypoint || '—'), { mono: true })}
        ${kvItem('Cmd', esc(cmd || '—'), { mono: true })}
      </div>
    </section>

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
      labels.length
        ? `<section class="drawer-section">
          <details class="details">
            <summary><span class="details-caret">${icon('chevronRight', 14)}</span>${icon('tag', 14)} 标签 <span class="summary-count">${labels.length}</span></summary>
            <div class="details-body"><pre class="code-box">${esc(labels.map(([key, value]) => `${key}=${value}`).join('\n'))}</pre></div>
          </details>
        </section>`
        : ''
    }
  `;
}

export function openImageInspectModal(image, { onCreated } = {}) {
  const references = imageReferences(image);
  const title = references.tags[0] || `悬空镜像 ${shortId(image.Id)}`;
  const createRef = references.tags[0] || image.Id;
  let closed = false;
  const modal = openModal({
    title: '镜像详情',
    subtitle: title,
    size: 'lg',
    content: `<div class="detail-loading">
      <div class="skeleton" style="width:100%;height:32px;border-radius:10px"></div>
      <div class="skeleton" style="width:82%;height:14px;margin-top:20px"></div>
      <div class="skeleton" style="width:100%;height:130px;border-radius:12px;margin-top:12px"></div>
      <div class="skeleton" style="width:70%;height:14px;margin-top:20px"></div>
      <div class="skeleton" style="width:100%;height:100px;border-radius:12px;margin-top:12px"></div>
    </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-overlay-close>关闭</button>
      <button type="button" class="btn btn-primary" data-create>${icon('plus', 15)}<span>使用此镜像创建容器</span></button>`,
    onClose: () => {
      closed = true;
    },
  });

  modal.el.querySelector('[data-create]')?.addEventListener('click', () => {
    modal.close();
    openCreateContainerModal({ image: createRef, onCreated });
  });

  modal.body.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) load();
  });

  async function load() {
    modal.body.innerHTML = `<div class="detail-loading">
      <div class="skeleton" style="width:100%;height:32px;border-radius:10px"></div>
      <div class="skeleton" style="width:82%;height:14px;margin-top:20px"></div>
      <div class="skeleton" style="width:100%;height:130px;border-radius:12px;margin-top:12px"></div>
    </div>`;
    try {
      const detail = await api.imageDetail(image.Id);
      if (closed) return;
      modal.body.innerHTML = inspectMarkup(detail);
    } catch (error) {
      if (closed) return;
      modal.body.innerHTML = `<div class="error-state">
        <div class="error-icon">${icon('alertCircle', 24)}</div>
        <h3>无法读取镜像详情</h3>
        <p>${esc(friendlyError(error))}</p>
        <button type="button" class="btn btn-ghost" data-retry>${icon('refresh', 15)} 重试</button>
      </div>`;
    }
  }

  load();
}
