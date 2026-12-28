/* 数据卷页 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  formatBytes,
  formatDateTime,
  timeAgo,
  openModal,
  confirmModal,
  setBusy,
} from '../utils.js';
import { emptyState, errorState } from '../widgets.js';

function volumeSkeleton() {
  return `<div class="table-card">
    <div class="list-summary"><span class="skeleton" style="width:150px;height:12px"></span></div>
    <div class="skeleton-table">
      ${Array.from(
        { length: 5 },
        () => `<div class="skeleton-table-row">
          <span class="skeleton" style="width:30px;height:30px;border-radius:9px;flex:none"></span>
          <span class="skeleton" style="width:32%;height:13px"></span>
          <span class="skeleton" style="width:12%;height:13px"></span>
          <span class="skeleton" style="width:10%;height:13px"></span>
          <span class="skeleton" style="width:10%;height:13px;margin-left:auto"></span>
        </div>`,
      ).join('')}
    </div>
  </div>`;
}

function rowMarkup(volume) {
  const used = volume.UsedBy || [];
  return `<tr data-name="${esc(volume.Name)}">
    <td>
      <div class="cell-main">
        <span class="mini-tile tone-green">${icon('volume', 17)}</span>
        <span class="cell-name-wrap">
          <span class="name-text" title="${esc(volume.Name)}">${esc(volume.Name)}</span>
          <span class="mono-id" title="${esc(volume.Mountpoint || '')}">${esc(volume.Mountpoint || '—')}</span>
        </span>
      </div>
    </td>
    <td><span class="type-chip">${esc(volume.Driver || 'local')}</span></td>
    <td>${volume.Size === null || volume.Size === undefined ? '<span class="muted">—</span>' : esc(formatBytes(volume.Size))}</td>
    <td>${
      used.length
        ? `<span class="usage-pill is-used" title="${esc(used.join('\n'))}"><span class="usage-dot"></span>${used.length} 个容器</span>`
        : '<span class="usage-pill"><span class="usage-dot"></span>未使用</span>'
    }</td>
    <td><span title="${esc(formatDateTime(volume.CreatedAt))}">${esc(timeAgo(volume.CreatedAt))}</span></td>
    <td class="cell-actions">
      <div class="row-actions">
        <button type="button" class="icon-btn danger-hover" data-action="remove" title="删除数据卷" aria-label="删除数据卷">${icon('trash', 16)}</button>
      </div>
    </td>
  </tr>`;
}

function tableMarkup(volumes, rows) {
  return `<div class="table-card">
    <div class="list-summary">
      <span>共 ${volumes.length} 个数据卷${rows.length !== volumes.length ? ` · 当前显示 ${rows.length} 个` : ''}</span>
      <span class="list-summary-right">使用中的卷需要先移除相关容器</span>
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>名称 / 挂载点</th>
            <th>驱动</th>
            <th>大小</th>
            <th>使用中</th>
            <th>创建时间</th>
            <th class="th-actions">操作</th>
          </tr>
        </thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
  </div>`;
}

function openCreateVolumeModal({ onCreated } = {}) {
  const modal = openModal({
    title: '创建数据卷',
    subtitle: '创建一个可在容器间复用的数据卷',
    size: 'md',
    content: `<form class="form" id="create-volume-form" novalidate>
      <div class="field">
        <label for="volume-name">名称 <span class="req">*</span></label>
        <input class="input" id="volume-name" name="name" placeholder="例如 app-data" autocomplete="off" data-autofocus>
        <p class="hint">名称在 Docker 中必须唯一。</p>
      </div>
      <div class="field">
        <label for="volume-driver">驱动</label>
        <input class="input" id="volume-driver" name="driver" value="local" list="volume-driver-list" autocomplete="off">
        <datalist id="volume-driver-list"><option value="local"></option></datalist>
        <p class="hint">通常使用 local，也可以填写已安装的卷插件驱动。</p>
      </div>
      <div class="form-error" data-error hidden></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-overlay-close>取消</button>
        <button type="submit" class="btn btn-primary">${icon('plus', 15)}<span>创建数据卷</span></button>
      </div>
    </form>`,
  });

  const form = modal.body.querySelector('#create-volume-form');
  const errorEl = form.querySelector('[data-error]');
  const submitBtn = form.querySelector('button[type="submit"]');
  let submitting = false;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    const name = form.elements.name.value.trim();
    if (!name) {
      errorEl.textContent = '请填写数据卷名称';
      errorEl.hidden = false;
      form.elements.name.focus();
      return;
    }
    errorEl.hidden = true;
    submitting = true;
    setBusy(submitBtn, true);
    try {
      await api.createVolume({ name, driver: form.elements.driver.value.trim() || 'local' });
      toast(`数据卷 ${name} 已创建`, 'success');
      modal.close();
      onCreated?.();
    } catch (error) {
      submitting = false;
      setBusy(submitBtn, false);
      errorEl.textContent = friendlyError(error);
      errorEl.hidden = false;
      errorEl.scrollIntoView({ block: 'nearest' });
    }
  });
}

export default {
  mount(root, ctx) {
    root.innerHTML = `<div class="volumes-page">
      <div class="toolbar">
        <div class="segmented" id="volume-filters" role="group" aria-label="按使用状态筛选">
          <button type="button" class="seg-btn is-active" data-filter="all">全部 <span class="seg-count" data-count="all">—</span></button>
          <button type="button" class="seg-btn" data-filter="used">使用中 <span class="seg-count" data-count="used">—</span></button>
          <button type="button" class="seg-btn" data-filter="unused">未使用 <span class="seg-count" data-count="unused">—</span></button>
        </div>
        <div class="toolbar-right">
          <label class="search-box">
            ${icon('search', 16)}
            <input type="search" id="volume-search" placeholder="搜索名称、挂载点或容器" autocomplete="off" spellcheck="false" aria-label="搜索数据卷">
          </label>
          <button type="button" class="btn btn-primary" id="create-volume-btn">${icon('plus', 15)}<span>创建数据卷</span></button>
        </div>
      </div>
      <div id="volumes-list"></div>
    </div>`;

    const listEl = root.querySelector('#volumes-list');
    const searchEl = root.querySelector('#volume-search');
    const createBtn = root.querySelector('#create-volume-btn');
    const filterButtons = Array.from(root.querySelectorAll('#volume-filters [data-filter]'));

    const state = { volumes: null, error: null, filter: 'all', query: '' };
    const pending = new Set();
    let alive = true;

    function counts() {
      const volumes = state.volumes || [];
      const used = volumes.filter((volume) => (volume.UsedBy || []).length > 0).length;
      return { all: volumes.length, used, unused: volumes.length - used };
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
      const volumes = state.volumes || [];
      const query = state.query.trim().toLowerCase();
      return volumes.filter((volume) => {
        const used = (volume.UsedBy || []).length > 0;
        if (state.filter === 'used' && !used) return false;
        if (state.filter === 'unused' && used) return false;
        if (!query) return true;
        const haystack = [
          volume.Name,
          volume.Driver,
          volume.Mountpoint,
          ...(volume.UsedBy || []),
          JSON.stringify(volume.Labels || {}),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      });
    }

    function renderList() {
      if (!state.volumes) {
        listEl.innerHTML = state.error
          ? `<div class="table-card">${errorState({
              title: '无法加载数据卷',
              message: friendlyError(state.error),
            })}</div>`
          : volumeSkeleton();
        return;
      }
      if (state.volumes.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'volume',
          title: '还没有数据卷',
          text: '创建一个数据卷，让容器数据在重建后依然保留。',
          action: `<button type="button" class="btn btn-primary" data-action="create">${icon('plus', 15)} 创建数据卷</button>`,
        })}</div>`;
        return;
      }
      const rows = filtered().map((volume) => rowMarkup(volume));
      if (rows.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'filter',
          title: '没有匹配的数据卷',
          text: '尝试更换筛选条件或搜索关键词。',
          action: `<button type="button" class="btn btn-ghost" data-action="reset-filters">${icon('x', 14)} 清除筛选</button>`,
        })}</div>`;
        return;
      }
      listEl.innerHTML = tableMarkup(state.volumes, rows);
    }

    async function load({ silent = false } = {}) {
      try {
        const volumes = await api.volumes();
        if (!alive) return;
        state.volumes = volumes;
        state.error = null;
        updateControls();
        renderList();
      } catch (error) {
        if (!alive) return;
        if (!state.volumes) {
          state.error = error;
          renderList();
        } else if (!silent) {
          toast(`刷新失败：${friendlyError(error)}`, 'error');
        }
      }
    }

    function refreshAfterChange() {
      load({ silent: true });
      ctx.refreshHealth?.();
    }

    async function removeVolume(volume, button) {
      if (pending.has(volume.Name)) return;
      const used = volume.UsedBy || [];
      const ok = await confirmModal({
        title: '删除数据卷',
        message: used.length
          ? `数据卷 <b>${esc(volume.Name)}</b> 正被 ${used.length} 个容器使用，删除可能失败。<br><span class="confirm-note">请先停止并删除相关容器后再试。</span>`
          : `确定要删除数据卷 <b>${esc(volume.Name)}</b> 吗？<br><span class="confirm-note">卷中的数据将被永久删除，无法恢复。</span>`,
        confirmText: '删除数据卷',
        danger: true,
      });
      if (!ok) return;

      pending.add(volume.Name);
      setBusy(button, true);
      try {
        await api.removeVolume(volume.Name);
        toast(`数据卷 ${volume.Name} 已删除`, 'success');
      } catch (error) {
        setBusy(button, false);
        toast(`删除失败：${friendlyError(error)}`, 'error');
      } finally {
        pending.delete(volume.Name);
      }
      refreshAfterChange();
    }

    listEl.addEventListener('click', (event) => {
      const retryButton = event.target.closest('[data-retry]');
      if (retryButton) {
        state.error = null;
        state.volumes = null;
        updateControls();
        renderList();
        load();
        return;
      }
      const actionButton = event.target.closest('[data-action]');
      if (!actionButton) return;
      const action = actionButton.dataset.action;
      if (action === 'create') {
        openCreateVolumeModal({ onCreated: refreshAfterChange });
        return;
      }
      if (action === 'reset-filters') {
        state.filter = 'all';
        state.query = '';
        searchEl.value = '';
        updateControls();
        renderList();
        return;
      }
      const row = actionButton.closest('tr[data-name]');
      const volume = row ? (state.volumes || []).find((item) => item.Name === row.dataset.name) : null;
      if (volume && action === 'remove') removeVolume(volume, actionButton);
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

    createBtn.addEventListener('click', () => {
      openCreateVolumeModal({ onCreated: refreshAfterChange });
    });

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
