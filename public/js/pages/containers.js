/* 容器列表页 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  timeAgo,
  formatDateTime,
  shortId,
  statusPill,
  stateAction,
  stateClass,
  setBusy,
  confirmModal,
} from '../utils.js';
import { emptyState, errorState } from '../widgets.js';
import {
  openCreateContainerModal,
  openContainerDrawer,
  openLogsModal,
} from '../dialogs/containers.js';

function primaryAction(state) {
  if (state === 'restarting') return { action: 'stop', icon: 'stop', label: '停止' };
  return stateAction(state);
}

function matchesFilter(state, filter) {
  if (filter === 'all') return true;
  const active = ['running', 'paused', 'restarting'].includes(state);
  return filter === 'running' ? active : !active;
}

function portsCell(ports) {
  if (!Array.isArray(ports) || ports.length === 0) return '<span class="muted">—</span>';
  const seen = new Set();
  const labels = [];
  for (const port of ports) {
    const key = `${port.PublicPort || ''}->${port.PrivatePort}/${port.Type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const protocol = String(port.Type || 'tcp');
    const main = port.PublicPort
      ? `${port.PublicPort}→${port.PrivatePort}`
      : `${port.PrivatePort}`;
    labels.push({
      title: `${port.PublicPort ? `${port.PublicPort}→` : ''}${port.PrivatePort}/${protocol}`,
      html: `<span class="port-chip"><span>${esc(main)}</span><span class="port-proto">/${esc(protocol)}</span></span>`,
    });
  }
  const shown = labels.slice(0, 2).map((item) => item.html).join('');
  const extra = labels.length - 2;
  const allTitles = labels.map((item) => item.title).join('\n');
  return `<div class="port-list" title="${esc(allTitles)}">${shown}${
    extra > 0 ? `<span class="port-chip port-more">+${extra}</span>` : ''
  }</div>`;
}

function listSkeleton() {
  return `<div class="table-card">
    <div class="list-summary">
      <span class="skeleton" style="width:140px;height:12px"></span>
    </div>
    <div class="skeleton-table">
      ${Array.from(
        { length: 6 },
        () => `<div class="skeleton-table-row">
          <span class="skeleton" style="width:30px;height:30px;border-radius:9px;flex:none"></span>
          <span class="skeleton" style="width:24%;height:13px"></span>
          <span class="skeleton" style="width:12%;height:13px"></span>
          <span class="skeleton" style="width:18%;height:13px"></span>
          <span class="skeleton" style="width:12%;height:13px;margin-left:auto"></span>
        </div>`,
      ).join('')}
    </div>
  </div>`;
}

function rowMarkup(container, pending) {
  const state = container.State || 'unknown';
  const name =
    container.Name ||
    (container.Names && container.Names[0] ? container.Names[0].replace(/^\//, '') : '') ||
    shortId(container.Id);
  const primary = primaryAction(state);
  const isPending = pending.has(container.Id);
  const disabled = isPending || state === 'removing';

  return `<tr data-id="${esc(container.Id)}" class="clickable-row">
    <td>
      <div class="cell-main">
        <span class="mini-tile state-${esc(stateClass(state))}">${icon('container', 17)}</span>
        <span class="cell-name-wrap">
          <button type="button" class="name-btn" data-action="detail" title="${esc(name)}">${esc(name)}</button>
          <span class="mono-id">${esc(shortId(container.Id, 12))}</span>
        </span>
      </div>
    </td>
    <td>${statusPill(state)}</td>
    <td><div class="image-ref" title="${esc(container.Image || '')}">${esc(container.Image || '—')}</div></td>
    <td>${portsCell(container.Ports)}</td>
    <td><span title="${esc(formatDateTime(container.Created))}">${esc(timeAgo(container.Created))}</span></td>
    <td class="cell-actions">
      <div class="row-actions">
        <button type="button" class="icon-btn" data-action="${primary.action}" title="${esc(primary.label)}" aria-label="${esc(primary.label)}" ${disabled ? 'disabled' : ''}>${icon(primary.icon, 16)}</button>
        <button type="button" class="icon-btn" data-action="restart" title="重启" aria-label="重启" ${disabled ? 'disabled' : ''}>${icon('restart', 16)}</button>
        <button type="button" class="icon-btn" data-action="logs" title="日志" aria-label="查看日志" ${isPending ? 'disabled' : ''}>${icon('fileText', 16)}</button>
        <button type="button" class="icon-btn danger-hover" data-action="delete" title="删除" aria-label="删除容器" ${disabled ? 'disabled' : ''}>${icon('trash', 16)}</button>
      </div>
    </td>
  </tr>`;
}

function tableMarkup(containers, rows) {
  return `<div class="table-card">
    <div class="list-summary">
      <span>共 ${containers.length} 个容器${rows.length !== containers.length ? ` · 当前显示 ${rows.length} 个` : ''}</span>
      <span class="list-summary-right">点击行查看详情</span>
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>容器</th>
            <th>状态</th>
            <th>镜像</th>
            <th>端口</th>
            <th>创建时间</th>
            <th class="th-actions">操作</th>
          </tr>
        </thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
  </div>`;
}

export default {
  mount(root, ctx) {
    root.innerHTML = `<div class="containers-page">
      <div class="toolbar">
        <div class="segmented" id="container-filters" role="group" aria-label="按状态筛选">
          <button type="button" class="seg-btn is-active" data-filter="all">全部 <span class="seg-count" data-count="all">—</span></button>
          <button type="button" class="seg-btn" data-filter="running">运行中 <span class="seg-count" data-count="running">—</span></button>
          <button type="button" class="seg-btn" data-filter="stopped">已停止 <span class="seg-count" data-count="stopped">—</span></button>
        </div>
        <div class="toolbar-right">
          <label class="search-box">
            ${icon('search', 16)}
            <input type="search" id="container-search" placeholder="搜索名称、镜像或 ID" autocomplete="off" spellcheck="false" aria-label="搜索容器">
          </label>
          <button type="button" class="btn btn-primary" id="create-container-btn">${icon('plus', 15)}<span>创建容器</span></button>
        </div>
      </div>
      <div id="containers-list"></div>
    </div>`;

    const listEl = root.querySelector('#containers-list');
    const searchEl = root.querySelector('#container-search');
    const createBtn = root.querySelector('#create-container-btn');
    const filterButtons = Array.from(root.querySelectorAll('#container-filters [data-filter]'));

    const state = {
      containers: null,
      error: null,
      filter: 'all',
      query: '',
    };
    const pending = new Set();
    let alive = true;

    function counts() {
      const containers = state.containers || [];
      let running = 0;
      for (const container of containers) {
        if (matchesFilter(container.State, 'running')) running += 1;
      }
      return { all: containers.length, running, stopped: containers.length - running };
    }

    function updateControls() {
      const values = counts();
      for (const button of filterButtons) {
        button.classList.toggle('is-active', button.dataset.filter === state.filter);
        const countEl = button.querySelector('[data-count]');
        if (countEl) countEl.textContent = String(values[button.dataset.filter] ?? 0);
      }
    }

    function filtered() {
      const containers = state.containers || [];
      const query = state.query.trim().toLowerCase();
      return containers.filter((container) => {
        if (!matchesFilter(container.State, state.filter)) return false;
        if (!query) return true;
        const name = container.Name || (container.Names?.[0] || '').replace(/^\//, '');
        const haystack = [name, container.Image, container.Id].join(' ').toLowerCase();
        return haystack.includes(query);
      });
    }

    function renderList() {
      if (!state.containers) {
        if (state.error) {
          listEl.innerHTML = `<div class="table-card">${errorState({
            title: '无法加载容器列表',
            message: friendlyError(state.error),
          })}</div>`;
        } else {
          listEl.innerHTML = listSkeleton();
        }
        return;
      }

      if (state.containers.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'container',
          title: '还没有容器',
          text: '从本地镜像创建第一个容器，或先到「镜像」页面拉取镜像。',
          action: `<button type="button" class="btn btn-primary" data-action="create">${icon('plus', 15)} 创建容器</button>`,
        })}</div>`;
        return;
      }

      const rows = filtered().map((container) => rowMarkup(container, pending));
      if (rows.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'filter',
          title: '没有匹配的容器',
          text: '尝试更换筛选条件或搜索关键词。',
          action: `<button type="button" class="btn btn-ghost" data-action="reset-filters">${icon('x', 14)} 清除筛选</button>`,
        })}</div>`;
        return;
      }
      listEl.innerHTML = tableMarkup(state.containers, rows);
    }

    async function load({ silent = false } = {}) {
      try {
        const containers = await api.containers();
        if (!alive) return;
        state.containers = containers;
        state.error = null;
        updateControls();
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

    function findContainer(id) {
      return (state.containers || []).find((container) => container.Id === id);
    }

    function openCreate(image = '') {
      openCreateContainerModal({
        image,
        onCreated: () => {
          load({ silent: true });
          ctx.refreshHealth?.();
        },
      });
    }

    function openDetail(container) {
      openContainerDrawer(container, {
        onChanged: () => {
          load({ silent: true });
          ctx.refreshHealth?.();
        },
      });
    }

    async function runAction(container, action, button) {
      if (!container || pending.has(container.Id)) return;
      if (action === 'detail') {
        openDetail(container);
        return;
      }
      if (action === 'logs') {
        openLogsModal(container);
        return;
      }
      if (action === 'create') {
        openCreate();
        return;
      }
      if (action === 'delete') {
        const name = container.Name || (container.Names?.[0] || '').replace(/^\//, '') || shortId(container.Id);
        const ok = await confirmModal({
          title: '删除容器',
          message: `确定要删除容器 <b>${esc(name)}</b> 吗？<br><span class="confirm-note">容器会被强制停止并永久删除，未命名卷可能保留。</span>`,
          confirmText: '删除容器',
          danger: true,
        });
        if (!ok) return;
        pending.add(container.Id);
        setBusy(button, true);
        try {
          await api.removeContainer(container.Id, { force: true });
          toast(`容器 ${name} 已删除`, 'success');
        } catch (error) {
          setBusy(button, false);
          toast(`删除失败：${friendlyError(error)}`, 'error');
        } finally {
          pending.delete(container.Id);
        }
        await load({ silent: true });
        ctx.refreshHealth?.();
        return;
      }

      if (!['start', 'stop', 'restart', 'unpause', 'pause', 'kill'].includes(action)) return;
      const toastLabels = { start: '已启动', stop: '已停止', restart: '已重启', unpause: '已恢复', pause: '已暂停', kill: '已终止' };
      pending.add(container.Id);
      setBusy(button, true);
      try {
        await api.containerAction(container.Id, action);
        toast(`容器${toastLabels[action] || '操作已完成'}`, 'success');
      } catch (error) {
        setBusy(button, false);
        toast(`操作失败：${friendlyError(error)}`, 'error');
      } finally {
        pending.delete(container.Id);
      }
      await load({ silent: true });
      ctx.refreshHealth?.();
    }

    listEl.addEventListener('click', (event) => {
      const retryButton = event.target.closest('[data-retry]');
      if (retryButton) {
        state.error = null;
        state.containers = null;
        updateControls();
        renderList();
        load();
        return;
      }

      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        const action = actionButton.dataset.action;
        if (action === 'reset-filters') {
          state.filter = 'all';
          state.query = '';
          searchEl.value = '';
          updateControls();
          renderList();
          return;
        }
        if (action === 'create') {
          openCreate();
          return;
        }
        const row = actionButton.closest('tr[data-id]');
        const container = row ? findContainer(row.dataset.id) : null;
        if (container) runAction(container, action, actionButton);
        return;
      }

      const row = event.target.closest('tr[data-id]');
      if (row) {
        const container = findContainer(row.dataset.id);
        if (container) openDetail(container);
      }
    });

    searchEl.addEventListener('input', () => {
      state.query = searchEl.value;
      renderList();
    });

    for (const button of filterButtons) {
      button.addEventListener('click', () => {
        state.filter = button.dataset.filter || 'all';
        updateControls();
        renderList();
      });
    }

    createBtn.addEventListener('click', () => openCreate());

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
