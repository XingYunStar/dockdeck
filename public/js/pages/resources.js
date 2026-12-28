/* 资源监控页：所有运行中容器的 CPU、内存、网络、磁盘 I/O 与 PIDs */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  formatBytes,
  formatPercent,
  formatRate,
  shortId,
  usageLevel,
} from '../utils.js';
import { emptyState, errorState } from '../widgets.js';
import { openContainerDrawer, openLogsModal } from '../dialogs/containers.js';

const SORT_OPTIONS = [
  ['cpu', '按 CPU 使用率'],
  ['memory', '按内存占用'],
  ['network', '按网络速率'],
  ['disk', '按磁盘速率'],
  ['name', '按名称'],
];

function ioLine(tag, totalBytes, rate, title = '') {
  return `<div class="io-row"${title ? ` title="${esc(title)}"` : ''}>
    <span class="io-tag">${esc(tag)}</span>
    <span class="io-total">${esc(formatBytes(totalBytes))}</span>
    <span class="io-rate">${esc(formatRate(rate))}</span>
  </div>`;
}

function rowMarkup(item) {
  const unavailable = Boolean(item.unavailable);
  const cpu = Number(item.cpuPercent) || 0;
  const memoryPercent = Number(item.memoryPercent) || 0;
  const memoryLimit = Number(item.memoryLimit) || 0;
  const network = item.network || {};
  const blockIo = item.blockIo || {};
  const rates = item.rates || {};

  const cpuWidth = Math.min(100, Math.max(0, cpu));
  const memoryWidth = Math.min(100, Math.max(0, memoryPercent));
  const dash = '<span class="muted">—</span>';

  const networkTitle = (direction, bytes, packets) =>
    `${direction}累计 ${formatBytes(bytes)}，${Number(packets) || 0} 个数据包`;
  const diskTitle = (direction, bytes) => `${direction}累计 ${formatBytes(bytes)}`;

  return `<tr data-id="${esc(item.id)}" class="clickable-row">
    <td>
      <div class="cell-main">
        <span class="mini-tile state-running">${icon('container', 17)}</span>
        <span class="cell-name-wrap">
          <button type="button" class="name-btn" data-action="detail" title="${esc(item.name)}">${esc(item.name)}</button>
          <span class="mono-id">${esc(shortId(item.id, 12))}</span>
        </span>
      </div>
    </td>
    <td>
      ${
        unavailable
          ? dash
          : `<div class="metric-cell">
              <div class="metric-cell-value">${esc(formatPercent(cpu, 1))}</div>
              <div class="metric-inline-bar"><span class="${usageLevel(cpu)}" style="width:${cpuWidth.toFixed(1)}%"></span></div>
            </div>`
      }
    </td>
    <td>
      ${
        unavailable
          ? dash
          : `<div class="metric-cell">
              <div class="metric-cell-value">${esc(formatBytes(item.memoryUsage))}</div>
              <div class="metric-inline-bar"><span class="${usageLevel(memoryPercent)}" style="width:${memoryWidth.toFixed(1)}%"></span></div>
              <div class="metric-cell-sub">${esc(formatPercent(memoryPercent, 1))}${memoryLimit > 0 ? ` / ${esc(formatBytes(memoryLimit))}` : ''}</div>
            </div>`
      }
    </td>
    <td>
      ${
        unavailable
          ? dash
          : `<div class="io-cell">
              ${ioLine('↓', network.rxBytes || 0, rates.networkRxBytesPerSec, networkTitle('接收', network.rxBytes || 0, network.rxPackets))}
              ${ioLine('↑', network.txBytes || 0, rates.networkTxBytesPerSec, networkTitle('发送', network.txBytes || 0, network.txPackets))}
            </div>`
      }
    </td>
    <td>
      ${
        unavailable
          ? dash
          : `<div class="io-cell">
              ${ioLine('读', blockIo.readBytes || 0, rates.blockReadBytesPerSec, diskTitle('读取', blockIo.readBytes || 0))}
              ${ioLine('写', blockIo.writeBytes || 0, rates.blockWriteBytesPerSec, diskTitle('写入', blockIo.writeBytes || 0))}
            </div>`
      }
    </td>
    <td>${unavailable || item.pids === null || item.pids === undefined ? dash : esc(String(item.pids))}</td>
    <td class="cell-actions">
      <div class="row-actions">
        <button type="button" class="icon-btn" data-action="logs" title="查看日志" aria-label="查看日志">${icon('fileText', 16)}</button>
        <button type="button" class="icon-btn" data-action="detail" title="查看详情" aria-label="查看容器详情">${icon('info', 16)}</button>
      </div>
    </td>
  </tr>`;
}

function tableMarkup(containers, rows) {
  return `<div class="table-card">
    <div class="list-summary">
      <span>运行中 ${containers.length} 个容器${rows.length !== containers.length ? ` · 当前显示 ${rows.length} 个` : ''}</span>
      <span class="list-summary-right">CPU% 100% = 1 核 · 小字为最近采样速率</span>
    </div>
    <div class="table-scroll">
      <table class="data-table metrics-table">
        <thead>
          <tr>
            <th>容器</th>
            <th title="100% 代表 1 个 CPU 核心，多核容器可以超过 100%">CPU</th>
            <th>内存</th>
            <th title="累计流量；小字为最近一次采样速率">网络 I/O</th>
            <th title="累计读写；小字为最近一次采样速率">磁盘 I/O</th>
            <th>PIDs</th>
            <th class="th-actions">操作</th>
          </tr>
        </thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
  </div>`;
}

function listSkeleton() {
  return `<div class="table-card">
    <div class="list-summary">
      <span class="skeleton" style="width:160px;height:12px"></span>
    </div>
    <div class="skeleton-table">
      ${Array.from(
        { length: 6 },
        () => `<div class="skeleton-table-row">
          <span class="skeleton" style="width:30px;height:30px;border-radius:9px;flex:none"></span>
          <span class="skeleton" style="width:18%;height:13px"></span>
          <span class="skeleton" style="width:6%;height:13px"></span>
          <span class="skeleton" style="width:10%;height:13px"></span>
          <span class="skeleton" style="width:12%;height:13px"></span>
          <span class="skeleton" style="width:12%;height:13px"></span>
          <span class="skeleton" style="width:5%;height:13px;margin-left:auto"></span>
        </div>`,
      ).join('')}
    </div>
  </div>`;
}

function networkRate(item) {
  const rates = item.rates || {};
  return (
    (Number(rates.networkRxBytesPerSec) || 0) +
    (Number(rates.networkTxBytesPerSec) || 0)
  );
}

function diskRate(item) {
  const rates = item.rates || {};
  return (
    (Number(rates.blockReadBytesPerSec) || 0) +
    (Number(rates.blockWriteBytesPerSec) || 0)
  );
}

function sortItems(items, sort) {
  const sorted = [...items];
  const byName = (a, b) => a.name.localeCompare(b.name, 'zh-CN');
  switch (sort) {
    case 'memory':
      sorted.sort((a, b) => (Number(b.memoryUsage) || 0) - (Number(a.memoryUsage) || 0) || byName(a, b));
      break;
    case 'network':
      sorted.sort((a, b) => networkRate(b) - networkRate(a) || byName(a, b));
      break;
    case 'disk':
      sorted.sort((a, b) => diskRate(b) - diskRate(a) || byName(a, b));
      break;
    case 'name':
      sorted.sort(byName);
      break;
    case 'cpu':
    default:
      sorted.sort((a, b) => (Number(b.cpuPercent) || 0) - (Number(a.cpuPercent) || 0) || byName(a, b));
      break;
  }
  return sorted;
}

export default {
  mount(root, ctx) {
    root.innerHTML = `<div class="resources-page">
      <div class="toolbar">
        <div class="toolbar-left">
          <span class="toolbar-summary" id="resources-summary">正在采集资源数据…</span>
        </div>
        <div class="toolbar-right">
          <label class="refresh-control" title="排序方式">
            ${icon('filter', 14)}
            <span class="refresh-label">排序</span>
            <select id="resources-sort" aria-label="排序方式">
              ${SORT_OPTIONS.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select>
          </label>
          <label class="search-box">
            ${icon('search', 16)}
            <input type="search" id="resource-search" placeholder="搜索容器名称或 ID" autocomplete="off" spellcheck="false" aria-label="搜索容器">
          </label>
        </div>
      </div>
      <div id="resources-list"></div>
    </div>`;

    const listEl = root.querySelector('#resources-list');
    const summaryEl = root.querySelector('#resources-summary');
    const searchEl = root.querySelector('#resource-search');
    const sortEl = root.querySelector('#resources-sort');
    const state = { containers: null, error: null, query: '', sort: 'cpu' };
    let alive = true;
    let inflight = null;

    function filtered() {
      const containers = state.containers || [];
      const query = state.query.trim().toLowerCase();
      const rows = query
        ? containers.filter((item) =>
            `${item.name} ${item.id}`.toLowerCase().includes(query),
          )
        : containers;
      return sortItems(rows, state.sort);
    }

    function updateSummary(displayed = null) {
      if (!state.containers) {
        summaryEl.textContent = '正在采集资源数据…';
        return;
      }
      const total = state.containers.length;
      summaryEl.textContent =
        displayed !== null && displayed !== total
          ? `运行中 ${total} 个容器 · 当前显示 ${displayed} 个`
          : `运行中 ${total} 个容器`;
    }

    function renderList() {
      if (!state.containers) {
        if (state.error) {
          listEl.innerHTML = `<div class="table-card">${errorState({
            title: '无法加载资源数据',
            message: friendlyError(state.error),
          })}</div>`;
        } else {
          listEl.innerHTML = listSkeleton();
        }
        updateSummary();
        return;
      }

      if (state.containers.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'activity',
          title: '没有运行中的容器',
          text: '启动容器后，这里会显示实时的 CPU、内存、网络与磁盘 I/O。',
          action: `<a class="btn btn-ghost" href="#/containers">${icon('container', 15)} 查看容器列表</a>`,
        })}</div>`;
        updateSummary(0);
        return;
      }

      const rows = filtered();
      updateSummary(rows.length);
      if (rows.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'filter',
          title: '没有匹配的容器',
          text: '尝试更换搜索关键词。',
          action: `<button type="button" class="btn btn-ghost" data-action="reset-filters">${icon('x', 14)} 清除搜索</button>`,
        })}</div>`;
        return;
      }

      listEl.innerHTML = tableMarkup(state.containers, rows.map(rowMarkup));
    }

    async function loadOnce({ silent = false } = {}) {
      try {
        const data = await api.metrics();
        if (!alive) return;
        state.containers = Array.isArray(data?.containers) ? data.containers : [];
        state.error = null;
        renderList();
      } catch (error) {
        if (!alive) return;
        if (!state.containers) {
          state.error = error;
          renderList();
        } else if (!silent) {
          toast(`刷新失败：${friendlyError(error)}`, 'error');
        }
      }
    }

    function load(options = {}) {
      if (inflight) return inflight;
      inflight = loadOnce(options).finally(() => {
        inflight = null;
      });
      return inflight;
    }

    function findItem(id) {
      return (state.containers || []).find((item) => item.id === id);
    }

    function openDetail(item) {
      openContainerDrawer(
        { Id: item.id, Name: item.name, State: 'running' },
        {
          onChanged: () => {
            ctx.refreshHealth?.();
            load({ silent: true });
          },
        },
      );
    }

    listEl.addEventListener('click', (event) => {
      const retryButton = event.target.closest('[data-retry]');
      if (retryButton) {
        state.error = null;
        state.containers = null;
        renderList();
        load();
        return;
      }
      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        const action = actionButton.dataset.action;
        if (action === 'reset-filters') {
          state.query = '';
          searchEl.value = '';
          renderList();
          return;
        }
        const row = actionButton.closest('tr[data-id]');
        const item = row ? findItem(row.dataset.id) : null;
        if (!item) return;
        if (action === 'logs') {
          openLogsModal({ Id: item.id, Name: item.name });
        } else if (action === 'detail') {
          openDetail(item);
        }
        return;
      }
      const row = event.target.closest('tr[data-id]');
      if (row) {
        const item = findItem(row.dataset.id);
        if (item) openDetail(item);
      }
    });

    searchEl.addEventListener('input', () => {
      state.query = searchEl.value;
      renderList();
    });

    sortEl.addEventListener('change', () => {
      state.sort = sortEl.value;
      renderList();
    });

    updateSummary();
    renderList();
    load();

    return {
      refresh: (options = {}) => load(options),
      cleanup: () => {
        alive = false;
      },
    };
  },
};
