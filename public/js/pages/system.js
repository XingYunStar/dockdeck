/* 系统页：引擎信息、存储、清理 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  formatBytes,
  confirmModal,
  setBusy,
} from '../utils.js';
import { storageBreakdown, engineMeta, errorState } from '../widgets.js';

const PRUNE_ACTIONS = [
  {
    key: 'containers',
    type: 'containers',
    all: false,
    iconName: 'container',
    tone: 'cyan',
    title: '停止的容器',
    desc: '删除所有已停止的容器，运行中的容器不受影响。',
    button: '清理容器',
    danger: false,
  },
  {
    key: 'dangling-images',
    type: 'images',
    all: false,
    iconName: 'image',
    tone: 'violet',
    title: '悬空镜像',
    desc: '删除没有标签、且不再被其他镜像引用的镜像层。',
    button: '清理悬空镜像',
    danger: false,
  },
  {
    key: 'unused-images',
    type: 'images',
    all: true,
    iconName: 'layers',
    tone: 'violet',
    title: '未使用的镜像',
    desc: '删除所有未被容器使用的镜像，包括带标签的镜像。',
    button: '清理未使用镜像',
    danger: true,
  },
  {
    key: 'volumes',
    type: 'volumes',
    all: true,
    iconName: 'volume',
    tone: 'green',
    title: '未使用的数据卷',
    desc: '删除所有未被容器使用的本地卷，包括命名卷。卷中的数据会永久丢失。',
    button: '清理未使用卷',
    danger: true,
  },
  {
    key: 'networks',
    type: 'networks',
    all: false,
    iconName: 'network',
    tone: 'amber',
    title: '未使用的网络',
    desc: '删除没有容器连接的自定义网络，Docker 内置网络不会被删除。',
    button: '清理未使用网络',
    danger: false,
  },
  {
    key: 'build',
    type: 'build',
    all: false,
    iconName: 'hardDrive',
    tone: 'blue',
    title: '构建缓存',
    desc: '删除 BuildKit 构建过程中产生的缓存数据。',
    button: '清理构建缓存',
    danger: false,
  },
  {
    key: 'system',
    type: 'system',
    all: false,
    iconName: 'shield',
    tone: 'gray',
    title: '一键安全清理',
    desc: '清理停止的容器、悬空镜像、未使用网络和构建缓存；保留数据卷与带标签的未使用镜像。',
    button: '一键清理',
    danger: false,
  },
];

function cardsMarkup() {
  return PRUNE_ACTIONS.map(
    (action) => `<article class="prune-card">
      <div class="prune-card-head">
        <span class="prune-icon tone-${action.tone}">${icon(action.iconName, 18)}</span>
        <h3>${esc(action.title)}</h3>
      </div>
      <p class="prune-desc">${esc(action.desc)}</p>
      <button type="button" class="btn btn-ghost btn-sm ${action.danger ? 'danger-ghost' : ''}" data-prune="${esc(action.key)}">
        ${icon('trash', 14)}<span>${esc(action.button)}</span>
      </button>
    </article>`,
  ).join('');
}

const SHELL = `<div class="system-page">
  <div class="system-grid">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('server', 16)} Docker 引擎</h2>
          <p class="panel-desc">守护进程与运行环境</p>
        </div>
      </div>
      <div class="panel-body" id="system-engine">
        <div class="panel-skeleton">
          <span class="skeleton" style="width:100%;height:12px"></span>
          <span class="skeleton" style="width:80%;height:12px"></span>
          <span class="skeleton" style="width:90%;height:12px"></span>
          <span class="skeleton" style="width:70%;height:12px"></span>
        </div>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('hardDrive', 16)} 存储占用</h2>
          <p class="panel-desc">Docker 本地磁盘使用情况</p>
        </div>
      </div>
      <div class="panel-body" id="system-storage">
        <div class="panel-skeleton">
          <span class="skeleton" style="width:100%;height:12px"></span>
          <span class="skeleton" style="width:82%;height:12px"></span>
          <span class="skeleton" style="width:64%;height:12px"></span>
          <span class="skeleton" style="width:76%;height:12px"></span>
        </div>
      </div>
    </section>
    <section class="panel panel-wide">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('trash', 16)} 清理空间</h2>
          <p class="panel-desc">删除未使用的 Docker 资源以释放磁盘空间，这些操作不可恢复</p>
        </div>
      </div>
      <div class="panel-body">
        <div class="prune-grid">${cardsMarkup()}</div>
        <div id="prune-result"></div>
      </div>
    </section>
  </div>
</div>`;

function summarizePruneResult(result = {}) {
  const parts = [];
  if (Array.isArray(result.ContainersDeleted) && result.ContainersDeleted.length) {
    parts.push(`删除容器 ${result.ContainersDeleted.length} 个`);
  }
  if (Array.isArray(result.ImagesDeleted) && result.ImagesDeleted.length) {
    const imageIds = result.ImagesDeleted.map((entry) => entry?.Deleted).filter(Boolean);
    if (imageIds.length) parts.push(`删除镜像 ${new Set(imageIds).size} 个`);
    else parts.push(`删除镜像记录 ${result.ImagesDeleted.length} 条`);
  }
  if (Array.isArray(result.NetworksDeleted) && result.NetworksDeleted.length) {
    parts.push(`删除网络 ${result.NetworksDeleted.length} 个`);
  }
  if (Array.isArray(result.VolumesDeleted) && result.VolumesDeleted.length) {
    parts.push(`删除数据卷 ${result.VolumesDeleted.length} 个`);
  }
  if (Array.isArray(result.CachesDeleted) && result.CachesDeleted.length) {
    parts.push(`删除缓存记录 ${result.CachesDeleted.length} 条`);
  }
  if (parts.length === 0) parts.push('没有可清理的内容');
  const reclaimed = Number(result.SpaceReclaimed) || 0;
  return { parts, reclaimed };
}

export default {
  mount(root, ctx) {
    let alive = true;
    let els = null;
    let seq = 0;
    let hasData = false;
    let pruning = false;

    function ensureShell() {
      if (els && root.contains(els.engine)) return;
      root.innerHTML = SHELL;
      els = {
        engine: root.querySelector('#system-engine'),
        storage: root.querySelector('#system-storage'),
        pruneResult: root.querySelector('#prune-result'),
      };
      root.querySelector('.prune-grid')?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-prune]');
        if (!button) return;
        const action = PRUNE_ACTIONS.find((item) => item.key === button.dataset.prune);
        if (action) runPrune(action, button);
      });
    }

    function showFatal(error) {
      els = null;
      root.innerHTML = `<div class="system-page"><div class="panel">${errorState({
        title: '无法加载系统信息',
        message: friendlyError(error),
      })}</div></div>`;
      root.querySelector('[data-retry]')?.addEventListener('click', () => {
        ensureShell();
        load();
      });
    }

    function render(data) {
      const warnings = data.info.warnings || [];
      els.engine.innerHTML = `${
        warnings.length
          ? warnings
              .map((warning) => `<div class="inline-warning">${icon('alertTriangle', 15)}<span>${esc(warning)}</span></div>`)
              .join('')
          : ''
      }${engineMeta(data.info, data.version, { full: true })}`;
      els.storage.innerHTML = storageBreakdown(data.storage);
    }

    async function load({ silent = false } = {}) {
      const token = ++seq;
      try {
        const data = await api.overview();
        if (!alive || token !== seq) return;
        ensureShell();
        hasData = true;
        render(data);
        ctx.setSubtitle?.(`${data.info.name} · Docker ${data.version.version}`);
      } catch (error) {
        if (!alive || token !== seq) return;
        if (!hasData) showFatal(error);
        else if (!silent) toast(`刷新失败：${friendlyError(error)}`, 'error');
      }
    }

    async function runPrune(action, button) {
      if (pruning) return;
      const ok = await confirmModal({
        title: `清理${action.title}`,
        message: `${esc(action.desc)}<br><span class="confirm-note is-warn">此操作不可恢复，确定要继续吗？</span>`,
        confirmText: action.button,
        danger: action.danger,
      });
      if (!ok) return;

      pruning = true;
      setBusy(button, true);
      try {
        const result = await api.prune(action.type, { all: action.all });
        const summary = summarizePruneResult(result);
        if (els?.pruneResult) {
          els.pruneResult.innerHTML = `<div class="prune-result">
            <div class="prune-result-head">
              <span class="prune-result-icon">${icon('check', 16)}</span>
              <span>清理完成 · ${esc(action.title)}</span>
              <span class="prune-result-time">刚刚</span>
            </div>
            <div class="prune-result-body">
              <div class="prune-result-items">
                ${summary.parts.map((part) => `<span class="result-chip">${esc(part)}</span>`).join('')}
              </div>
              <div class="prune-result-reclaimed">${icon('hardDrive', 14)} 释放空间 <strong>${esc(formatBytes(summary.reclaimed))}</strong></div>
            </div>
          </div>`;
        }
        toast(`清理完成，释放 ${formatBytes(summary.reclaimed)}`, 'success');
        load({ silent: true });
        ctx.refreshHealth?.();
      } catch (error) {
        toast(`清理失败：${friendlyError(error)}`, 'error');
      } finally {
        pruning = false;
        if (alive) setBusy(button, false);
      }
    }

    ensureShell();

    load();

    return {
      refresh: (options = {}) => load(options),
      cleanup: () => {
        alive = false;
        seq += 1;
      },
    };
  },
};
