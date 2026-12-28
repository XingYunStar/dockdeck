/* 镜像页 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  formatBytes,
  formatDateTime,
  timeAgo,
  shortId,
  splitImageRef,
  confirmModal,
} from '../utils.js';
import { emptyState, errorState } from '../widgets.js';
import { openCreateContainerModal } from '../dialogs/containers.js';
import { openPullImageModal, openImageInspectModal } from '../dialogs/images.js';

function imageInfo(image) {
  const tags = (image.RepoTags || []).filter((tag) => tag && tag !== '<none>:<none>');
  const first = tags[0] || '';
  const parsed = splitImageRef(first);
  const repo = tags.length ? parsed.repo || first : '悬空镜像';
  const tagLabels = tags.map((tag) => {
    const parts = splitImageRef(tag);
    return parts.repo === parsed.repo ? parts.tag || 'latest' : tag;
  });
  return { tags, repo, tagLabels, createRef: first || image.Id, title: first || `悬空镜像 ${shortId(image.Id)}` };
}

function cardMarkup(image) {
  const info = imageInfo(image);
  const used = image.UsedBy || [];
  const usage = used.length
    ? `<span class="usage-pill is-used" title="${esc(used.join('\n'))}"><span class="usage-dot"></span>使用中 · ${used.length} 个容器</span>`
    : '<span class="usage-pill"><span class="usage-dot"></span>未使用</span>';

  const tagsMarkup = info.tagLabels.length
    ? info.tagLabels.slice(0, 3).map((label) => `<span class="tag-chip">${esc(label)}</span>`).join('') +
      (info.tagLabels.length > 3 ? `<span class="tag-chip is-more">+${info.tagLabels.length - 3}</span>` : '')
    : '<span class="tag-chip is-dangling">悬空</span>';

  return `<article class="image-card" data-id="${esc(image.Id)}">
    <div class="image-card-head">
      <span class="image-icon">${icon('image', 20)}</span>
      <div class="image-title-wrap">
        <div class="image-repo" title="${esc(info.repo)}">${esc(info.repo)}</div>
        <div class="tag-list">${tagsMarkup}</div>
      </div>
    </div>
    <div class="image-meta">
      <span>${icon('hardDrive', 13)} ${esc(formatBytes(image.Size))}</span>
      <span class="meta-sep">·</span>
      <span title="${esc(formatDateTime(image.Created))}">${esc(timeAgo(image.Created))}</span>
      <span class="meta-sep">·</span>
      <span class="mono">${esc(shortId(image.Id, 12))}</span>
    </div>
    <div class="image-usage-row">${usage}</div>
    <div class="image-card-foot">
      <button type="button" class="btn btn-primary btn-sm" data-action="run">${icon('plus', 14)}<span>创建容器</span></button>
      <div class="card-foot-right">
        <button type="button" class="icon-btn" data-action="inspect" title="查看详情" aria-label="查看镜像详情">${icon('info', 16)}</button>
        <button type="button" class="icon-btn danger-hover" data-action="remove" title="删除镜像" aria-label="删除镜像">${icon('trash', 16)}</button>
      </div>
    </div>
  </article>`;
}

function gridSkeleton() {
  return `<div class="image-grid">
    ${Array.from(
      { length: 6 },
      () => `<div class="image-card image-card-skeleton" aria-hidden="true">
        <div class="image-card-head">
          <span class="skeleton" style="width:40px;height:40px;border-radius:12px;flex:none"></span>
          <div class="image-title-wrap">
            <span class="skeleton" style="width:70%;height:15px"></span>
            <span class="skeleton" style="width:36%;height:18px;border-radius:6px;margin-top:8px"></span>
          </div>
        </div>
        <span class="skeleton" style="width:80%;height:12px"></span>
        <span class="skeleton" style="width:42%;height:20px;border-radius:999px"></span>
        <div class="image-card-foot">
          <span class="skeleton" style="width:88px;height:30px;border-radius:9px"></span>
          <span class="skeleton" style="width:64px;height:30px;border-radius:9px"></span>
        </div>
      </div>`,
    ).join('')}
  </div>`;
}

export default {
  mount(root, ctx) {
    root.innerHTML = `<div class="images-page">
      <div class="toolbar">
        <div class="toolbar-left">
          <span class="toolbar-summary" id="images-summary">正在加载镜像…</span>
        </div>
        <div class="toolbar-right">
          <label class="search-box">
            ${icon('search', 16)}
            <input type="search" id="image-search" placeholder="搜索镜像名称、标签或 ID" autocomplete="off" spellcheck="false" aria-label="搜索镜像">
          </label>
          <button type="button" class="btn btn-primary" id="pull-image-btn">${icon('cloudDownload', 15)}<span>拉取镜像</span></button>
        </div>
      </div>
      <div id="images-list"></div>
    </div>`;

    const listEl = root.querySelector('#images-list');
    const summaryEl = root.querySelector('#images-summary');
    const searchEl = root.querySelector('#image-search');
    const pullBtn = root.querySelector('#pull-image-btn');

    const state = { images: null, error: null, query: '' };
    let alive = true;

    function filtered() {
      const images = state.images || [];
      const query = state.query.trim().toLowerCase();
      if (!query) return images;
      return images.filter((image) => {
        const haystack = [
          ...(image.RepoTags || []),
          ...(image.RepoDigests || []),
          image.Id,
          JSON.stringify(image.Labels || {}),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      });
    }

    function updateSummary() {
      if (!state.images) {
        summaryEl.textContent = '正在加载镜像…';
        return;
      }
      const usedCount = state.images.filter((image) => (image.UsedBy || []).length > 0).length;
      summaryEl.textContent = `共 ${state.images.length} 个镜像 · ${usedCount} 个正在使用`;
    }

    function renderList() {
      if (!state.images) {
        listEl.innerHTML = state.error
          ? `<div class="table-card">${errorState({
              title: '无法加载镜像列表',
              message: friendlyError(state.error),
            })}</div>`
          : gridSkeleton();
        return;
      }

      if (state.images.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'image',
          title: '还没有镜像',
          text: '从镜像仓库拉取一个镜像，或在本地构建后开始使用。',
          action: `<button type="button" class="btn btn-primary" data-action="pull">${icon('cloudDownload', 15)} 拉取镜像</button>`,
        })}</div>`;
        return;
      }

      const rows = filtered();
      if (rows.length === 0) {
        listEl.innerHTML = `<div class="table-card">${emptyState({
          iconName: 'filter',
          title: '没有匹配的镜像',
          text: '尝试更换搜索关键词。',
          action: `<button type="button" class="btn btn-ghost" data-action="reset-filters">${icon('x', 14)} 清除搜索</button>`,
        })}</div>`;
        return;
      }

      listEl.innerHTML = `<div class="image-grid">${rows.map(cardMarkup).join('')}</div>`;
    }

    async function load({ silent = false } = {}) {
      try {
        const images = await api.images();
        if (!alive) return;
        state.images = images;
        state.error = null;
        updateSummary();
        renderList();
      } catch (error) {
        if (!alive) return;
        if (!state.images) {
          state.error = error;
          updateSummary();
          renderList();
        } else if (!silent) {
          toast(`刷新失败：${friendlyError(error)}`, 'error');
        }
      }
    }

    function findImage(id) {
      return (state.images || []).find((image) => image.Id === id);
    }

    function refreshAfterChange() {
      load({ silent: true });
      ctx.refreshHealth?.();
    }

    function openCreateFor(image) {
      openCreateContainerModal({
        image: imageInfo(image).createRef,
        onCreated: refreshAfterChange,
      });
    }

    function openInspect(image) {
      openImageInspectModal(image, { onCreated: refreshAfterChange });
    }

    function openPull() {
      openPullImageModal({ onPulled: refreshAfterChange });
    }

    async function removeImage(image, button) {
      const info = imageInfo(image);
      const used = image.UsedBy || [];
      const usedNote = used.length
        ? `<br><span class="confirm-note is-warn">该镜像正被 ${used.length} 个容器使用，删除可能会失败。</span>`
        : '';
      const ok = await confirmModal({
        title: '删除镜像',
        message: `确定要删除镜像 <b>${esc(info.title)}</b> 吗？<br><span class="confirm-note">镜像删除后需要重新拉取才能使用。</span>${usedNote}`,
        confirmText: '删除镜像',
        danger: true,
      });
      if (!ok) return;

      button.disabled = true;
      button.classList.add('is-busy');
      try {
        await api.removeImage(image.Id);
        toast(`镜像 ${info.repo} 已删除`, 'success');
        refreshAfterChange();
      } catch (error) {
        button.disabled = false;
        button.classList.remove('is-busy');
        toast(`删除失败：${friendlyError(error)}`, 'error');
      }
    }

    listEl.addEventListener('click', async (event) => {
      const retryButton = event.target.closest('[data-retry]');
      if (retryButton) {
        state.error = null;
        state.images = null;
        updateSummary();
        renderList();
        load();
        return;
      }

      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        const action = actionButton.dataset.action;
        if (action === 'pull') {
          openPull();
          return;
        }
        if (action === 'reset-filters') {
          state.query = '';
          searchEl.value = '';
          renderList();
          return;
        }
        const card = actionButton.closest('.image-card[data-id]');
        const image = card ? findImage(card.dataset.id) : null;
        if (!image) return;
        if (action === 'run') {
          openCreateFor(image);
        } else if (action === 'inspect') {
          openInspect(image);
        } else if (action === 'remove') {
          await removeImage(image, actionButton);
        }
        return;
      }

      const card = event.target.closest('.image-card[data-id]');
      if (card) {
        const image = findImage(card.dataset.id);
        if (image) openInspect(image);
      }
    });

    searchEl.addEventListener('input', () => {
      state.query = searchEl.value;
      renderList();
    });

    pullBtn.addEventListener('click', openPull);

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
