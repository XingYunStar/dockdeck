/* 网络页 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  formatDateTime,
  timeAgo,
  shortId,
  openModal,
  confirmModal,
  setBusy,
} from '../utils.js';
import { emptyState, errorState } from '../widgets.js';

function networkSkeleton() {
  return `<div class="table-card">
    <div class="list-summary"><span class="skeleton" style="width:150px;height:12px"></span></div>
    <div class="skeleton-table">
      ${Array.from(
        { length: 4 },
        () => `<div class="skeleton-table-row">
          <span class="skeleton" style="width:30px;height:30px;border-radius:9px;flex:none"></span>
          <span class="skeleton" style="width:28%;height:13px"></span>
          <span class="skeleton" style="width:18%;height:13px"></span>
          <span class="skeleton" style="width:16%;height:13px"></span>
          <span class="skeleton" style="width:10%;height:13px;margin-left:auto"></span>
        </div>`,
      ).join('')}
    </div>
  </div>`;
}

function containersCell(network) {
  const containers = network.containers || [];
  if (containers.length === 0) return '<span class="muted">无</span>';
  const names = containers.map((container) => container.name).join(', ');
  return `<div class="net-usage">
    <span class="usage-pill is-used" title="${esc(names)}"><span class="usage-dot"></span>${containers.length} 个容器</span>
    <span class="net-usage-names" title="${esc(names)}">${esc(names)}</span>
  </div>`;
}

function rowMarkup(network) {
  const subnet = network.subnet || '';
  const gateway = network.gateway || '';
  const deleteDisabled = network.builtin;
  return `<tr data-id="${esc(network.id)}" class="clickable-row">
    <td>
      <div class="cell-main">
        <span class="mini-tile tone-amber">${icon('network', 17)}</span>
        <span class="cell-name-wrap">
          <button type="button" class="name-btn" data-action="inspect" title="${esc(network.name)}">${esc(network.name)}</button>
          <span class="mono-id">${esc(shortId(network.id, 12))}</span>
        </span>
      </div>
    </td>
    <td>
      <span class="type-chip">${esc(network.driver)}</span>
      <span class="scope-label">${esc(network.scope || 'local')}</span>
      ${network.internal ? '<span class="scope-label">内部</span>' : ''}
    </td>
    <td>
      ${
        subnet
          ? `<div class="mono subnet-text">${esc(subnet)}</div>${gateway ? `<div class="sub-text">网关 ${esc(gateway)}</div>` : ''}`
          : '<span class="muted">—</span>'
      }
    </td>
    <td>${containersCell(network)}</td>
    <td><span title="${esc(formatDateTime(network.created))}">${esc(timeAgo(network.created))}</span></td>
    <td class="cell-actions">
      <div class="row-actions">
        <button type="button" class="icon-btn" data-action="inspect" title="查看详情" aria-label="查看网络详情">${icon('info', 16)}</button>
        <button type="button" class="icon-btn danger-hover" data-action="remove" title="${deleteDisabled ? 'Docker 内置网络不可删除' : '删除网络'}" aria-label="删除网络" ${deleteDisabled ? 'disabled' : ''}>${icon('trash', 16)}</button>
      </div>
    </td>
  </tr>`;
}

function tableMarkup(networks, rows) {
  return `<div class="table-card">
    <div class="list-summary">
      <span>共 ${networks.length} 个网络${rows.length !== networks.length ? ` · 当前显示 ${rows.length} 个` : ''}</span>
      <span class="list-summary-right">Docker 内置网络受保护，不能删除</span>
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>网络</th>
            <th>驱动</th>
            <th>子网 / 网关</th>
            <th>连接的容器</th>
            <th>创建时间</th>
            <th class="th-actions">操作</th>
          </tr>
        </thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
  </div>`;
}

function kvItem(label, value, { mono = false, title = '' } = {}) {
  const text = value === null || value === undefined || value === '' ? '—' : String(value);
  return `<div class="kv-item">
    <div class="kv-label">${esc(label)}</div>
    <div class="kv-value${mono ? ' mono' : ''}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</div>
  </div>`;
}

function openNetworkInspect(network) {
  const containers = network.containers || [];
  const labels = Object.entries(network.labels || {});
  const options = Object.entries(network.options || {});

  const modal = openModal({
    title: '网络详情',
    subtitle: network.name,
    size: 'lg',
    content: `
      <div class="detail-chips">
        <span class="summary-chip">${icon('share2', 13)} ${esc(network.driver)}</span>
        <span class="summary-chip">${icon('network', 13)} ${containers.length} 个容器</span>
        <span class="summary-chip">${icon('clock', 13)} ${esc(formatDateTime(network.created))}</span>
      </div>
      <section class="drawer-section">
        <div class="section-title">${icon('info', 14)} 基本信息</div>
        <div class="kv-grid">
          ${kvItem('网络 ID', shortId(network.id, 24), { title: network.id, mono: true })}
          ${kvItem('名称', network.name)}
          ${kvItem('驱动', network.driver)}
          ${kvItem('范围', network.scope)}
          ${kvItem('子网', network.subnet || '—', { mono: true })}
          ${kvItem('网关', network.gateway || '—', { mono: true })}
          ${kvItem('IP 范围', network.ipRange || '—', { mono: true })}
          ${kvItem('IPv6', network.enableIPv6 ? '已启用' : '未启用')}
          ${kvItem('内部网络', network.internal ? '是' : '否')}
          ${kvItem('内置网络', network.builtin ? '是' : '否')}
        </div>
      </section>
      <section class="drawer-section">
        <div class="section-title">${icon('container', 14)} 连接的容器 (${containers.length})</div>
        ${
          containers.length
            ? `<div class="net-container-list">
                ${containers
                  .map(
                    (container) => `<div class="net-container-row">
                      <span class="net-container-name">${esc(container.name)}</span>
                      <span class="mono">${esc(container.ipv4 || container.ipv6 || '—')}</span>
                    </div>`,
                  )
                  .join('')}
              </div>`
            : '<div class="muted drawer-muted">没有容器连接到该网络</div>'
        }
      </section>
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
      ${
        options.length
          ? `<section class="drawer-section">
            <details class="details">
              <summary><span class="details-caret">${icon('chevronRight', 14)}</span>${icon('settings', 14)} 驱动选项 <span class="summary-count">${options.length}</span></summary>
              <div class="details-body"><pre class="code-box">${esc(options.map(([key, value]) => `${key}=${value}`).join('\n'))}</pre></div>
            </details>
          </section>`
          : ''
      }
    `,
    footer: `<button type="button" class="btn btn-ghost" data-overlay-close>关闭</button>`,
  });
  return modal;
}

function openCreateNetworkModal({ onCreated } = {}) {
  const modal = openModal({
    title: '创建网络',
    subtitle: '为容器创建自定义的隔离网络',
    size: 'lg',
    content: `<form class="form" id="create-network-form" novalidate>
      <div class="form-grid">
        <div class="field">
          <label for="network-name">名称 <span class="req">*</span></label>
          <input class="input" id="network-name" name="name" placeholder="例如 app-net" autocomplete="off" data-autofocus>
        </div>
        <div class="field">
          <label for="network-driver">驱动</label>
          <select class="select" id="network-driver" name="driver">
            <option value="bridge">bridge（桥接）</option>
            <option value="overlay">overlay（覆盖）</option>
            <option value="macvlan">macvlan</option>
            <option value="ipvlan">ipvlan</option>
          </select>
        </div>
        <div class="field">
          <label for="network-subnet">子网</label>
          <input class="input mono" id="network-subnet" name="subnet" placeholder="例如 172.30.0.0/16" autocomplete="off" spellcheck="false">
          <p class="hint">可选，留空由 Docker 自动分配。</p>
        </div>
        <div class="field">
          <label for="network-gateway">网关</label>
          <input class="input mono" id="network-gateway" name="gateway" placeholder="例如 172.30.0.1" autocomplete="off" spellcheck="false">
          <p class="hint">可选，填写网关前需要先填写子网。</p>
        </div>
        <label class="checkbox span-2"><input type="checkbox" name="internal"><span>创建内部网络（不能访问外部网络）</span></label>
      </div>
      <div class="form-error" data-error hidden></div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-overlay-close>取消</button>
        <button type="submit" class="btn btn-primary">${icon('plus', 15)}<span>创建网络</span></button>
      </div>
    </form>`,
  });

  const form = modal.body.querySelector('#create-network-form');
  const errorEl = form.querySelector('[data-error]');
  const submitBtn = form.querySelector('button[type="submit"]');
  let submitting = false;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    errorEl.hidden = true;

    const name = form.elements.name.value.trim();
    if (!name) {
      errorEl.textContent = '请填写网络名称';
      errorEl.hidden = false;
      form.elements.name.focus();
      return;
    }

    submitting = true;
    setBusy(submitBtn, true);
    try {
      await api.createNetwork({
        name,
        driver: form.elements.driver.value,
        subnet: form.elements.subnet.value.trim(),
        gateway: form.elements.gateway.value.trim(),
        internal: form.elements.internal.checked,
      });
      toast(`网络 ${name} 已创建`, 'success');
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
    root.innerHTML = `<div class="networks-page">
      <div class="toolbar">
        <div class="toolbar-left">
          <span class="toolbar-summary" id="networks-summary">正在加载网络…</span>
        </div>
        <div class="toolbar-right">
          <label class="search-box">
            ${icon('search', 16)}
            <input type="search" id="network-search" placeholder="搜索网络名称、子网或容器" autocomplete="off" spellcheck="false" aria-label="搜索网络">
          </label>
          <button type="button" class="btn btn-primary" id="create-network-btn">${icon('plus', 15)}<span>创建网络</span></button>
        </div>
      </div>
      <div id="networks-list"></div>
    </div>`;

    const listEl = root.querySelector('#networks-list');
    const summaryEl = root.querySelector('#networks-summary');
    const searchEl = root.querySelector('#network-search');
    const createBtn = root.querySelector('#create-network-btn');

    const state = { networks: null, error: null, query: '' };
    const pending = new Set();
    let alive = true;

    function updateSummary() {
      if (!state.networks) {
        summaryEl.textContent = '正在加载网络…';
        return;
      }
      const active = state.networks.filter((network) => (network.containers || []).length > 0).length;
      summaryEl.textContent = `共 ${state.networks.length} 个网络 · ${active} 个有容器连接`;
    }

    function filtered() {
      const networks = state.networks || [];
      const query = state.query.trim().toLowerCase();
      if (!query) return networks;
      return networks.filter((network) => {
        const haystack = [
          network.name,
          network.id,
          network.driver,
          network.subnet,
          network.gateway,
          ...(network.containers || []).map((container) => container.name),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      });
    }

    function renderList() {
      if (!state.networks) {
        listEl.innerHTML = state.error
          ? `<div class="table-card">${errorState({
              title: '无法加载网络列表',
              message: friendlyError(state.error),
            })}</div>`
          : networkSkeleton();
        return;
      }
      if (state.networks.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'network',
          title: '没有可用网络',
          text: '创建一个自定义网络来隔离容器流量。',
          action: `<button type="button" class="btn btn-primary" data-action="create">${icon('plus', 15)} 创建网络</button>`,
        })}</div>`;
        return;
      }
      const rows = filtered().map((network) => rowMarkup(network));
      if (rows.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'filter',
          title: '没有匹配的网络',
          text: '尝试更换搜索关键词。',
          action: `<button type="button" class="btn btn-ghost" data-action="reset-filters">${icon('x', 14)} 清除搜索</button>`,
        })}</div>`;
        return;
      }
      listEl.innerHTML = tableMarkup(state.networks, rows);
    }

    async function load({ silent = false } = {}) {
      try {
        const networks = await api.networks();
        if (!alive) return;
        state.networks = networks;
        state.error = null;
        updateSummary();
        renderList();
      } catch (error) {
        if (!alive) return;
        if (!state.networks) {
          state.error = error;
          updateSummary();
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

    function findNetwork(id) {
      return (state.networks || []).find((network) => network.id === id);
    }

    async function removeNetwork(network, button) {
      if (pending.has(network.id)) return;
      const containers = network.containers || [];
      const ok = await confirmModal({
        title: '删除网络',
        message:
          containers.length > 0
            ? `网络 <b>${esc(network.name)}</b> 仍有 ${containers.length} 个容器连接，删除可能失败。<br><span class="confirm-note">请先断开相关容器后再试。</span>`
            : `确定要删除网络 <b>${esc(network.name)}</b> 吗？<br><span class="confirm-note">删除后无法恢复。</span>`,
        confirmText: '删除网络',
        danger: true,
      });
      if (!ok) return;

      pending.add(network.id);
      setBusy(button, true);
      try {
        await api.removeNetwork(network.id);
        toast(`网络 ${network.name} 已删除`, 'success');
      } catch (error) {
        setBusy(button, false);
        toast(`删除失败：${friendlyError(error)}`, 'error');
      } finally {
        pending.delete(network.id);
      }
      refreshAfterChange();
    }

    listEl.addEventListener('click', (event) => {
      const retryButton = event.target.closest('[data-retry]');
      if (retryButton) {
        state.error = null;
        state.networks = null;
        updateSummary();
        renderList();
        load();
        return;
      }

      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        const action = actionButton.dataset.action;
        if (action === 'create') {
          openCreateNetworkModal({ onCreated: refreshAfterChange });
          return;
        }
        if (action === 'reset-filters') {
          state.query = '';
          searchEl.value = '';
          renderList();
          return;
        }
        const row = actionButton.closest('tr[data-id]');
        const network = row ? findNetwork(row.dataset.id) : null;
        if (!network) return;
        if (action === 'inspect') openNetworkInspect(network);
        else if (action === 'remove') removeNetwork(network, actionButton);
        return;
      }

      const row = event.target.closest('tr[data-id]');
      if (row) {
        const network = findNetwork(row.dataset.id);
        if (network) openNetworkInspect(network);
      }
    });

    searchEl.addEventListener('input', () => {
      state.query = searchEl.value;
      renderList();
    });

    createBtn.addEventListener('click', () => {
      openCreateNetworkModal({ onCreated: refreshAfterChange });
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
