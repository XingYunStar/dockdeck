/* 概览页 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  friendlyError,
  formatBytes,
  formatPercent,
} from '../utils.js';
import {
  statCard,
  statCardsPlaceholder,
  buildStateCategories,
  donutChart,
  storageBreakdown,
  engineMeta,
  eventList,
  errorState,
  emptyState,
} from '../widgets.js';

function resourceSkeleton() {
  return `<div class="res-skeleton">
    ${Array.from(
      { length: 5 },
      () => `<div class="res-skeleton-row">
        <span class="skeleton" style="width:120px;height:12px"></span>
        <span class="skeleton" style="width:100%;height:7px;border-radius:999px"></span>
        <span class="skeleton" style="width:54px;height:12px"></span>
      </div>`,
    ).join('')}
  </div>`;
}

function donutSkeleton() {
  return `<div class="donut-skeleton">
    <span class="skeleton" style="width:172px;height:172px;border-radius:50%;flex:none"></span>
    <div class="donut-skeleton-lines">
      <span class="skeleton" style="width:100%;height:12px"></span>
      <span class="skeleton" style="width:70%;height:12px"></span>
      <span class="skeleton" style="width:55%;height:12px"></span>
    </div>
  </div>`;
}

function panelSkeleton() {
  return `<div class="panel-skeleton">
    <span class="skeleton" style="width:100%;height:12px"></span>
    <span class="skeleton" style="width:80%;height:12px"></span>
    <span class="skeleton" style="width:60%;height:12px"></span>
    <span class="skeleton" style="width:90%;height:12px"></span>
  </div>`;
}

function eventSkeleton() {
  return `<div class="panel-skeleton">
    <span class="skeleton" style="width:72%;height:12px"></span>
    <span class="skeleton" style="width:88%;height:12px"></span>
    <span class="skeleton" style="width:64%;height:12px"></span>
    <span class="skeleton" style="width:80%;height:12px"></span>
  </div>`;
}

const SHELL = `<div class="overview-page">
  <div id="ov-stats">${statCardsPlaceholder()}</div>
  <div class="overview-grid">
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('activity', 16)} 内存占用 Top 6</h2>
          <p class="panel-desc">运行中容器的内存使用情况</p>
        </div>
        <span class="panel-aside">实时</span>
      </div>
      <div class="panel-body" id="ov-resources">${resourceSkeleton()}</div>
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('container', 16)} 容器状态</h2>
          <p class="panel-desc">按状态统计全部容器</p>
        </div>
      </div>
      <div class="panel-body" id="ov-states">${donutSkeleton()}</div>
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('hardDrive', 16)} 存储占用</h2>
          <p class="panel-desc">Docker 本地磁盘使用情况</p>
        </div>
      </div>
      <div class="panel-body" id="ov-storage">${panelSkeleton()}</div>
    </section>
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('server', 16)} Docker 引擎</h2>
          <p class="panel-desc">当前连接的守护进程</p>
        </div>
      </div>
      <div class="panel-body" id="ov-engine">${panelSkeleton()}</div>
    </section>
    <section class="panel panel-wide">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${icon('clock', 16)} 最近事件</h2>
          <p class="panel-desc">过去 30 分钟的最新事件</p>
        </div>
      </div>
      <div class="panel-body" id="ov-events">${eventSkeleton()}</div>
    </section>
  </div>
</div>`;

function resourceRows(stats) {
  if (!stats.length) {
    return emptyState({
      iconName: 'activity',
      title: '暂无运行中的容器',
      text: '启动容器后，这里会显示内存占用排行。',
    });
  }

  const top = [...stats].sort((a, b) => (b.memoryUsage || 0) - (a.memoryUsage || 0)).slice(0, 6);
  const max = Math.max(...top.map((item) => item.memoryUsage || 0), 1);

  return `<div class="res-list">
      ${top
        .map((item) => {
          const width = Math.max(2, Math.min(100, ((item.memoryUsage || 0) / max) * 100));
          return `<div class="res-row">
            <div class="res-name-wrap">
              <div class="res-name" title="${esc(item.name)}">${esc(item.name)}</div>
              <div class="res-sub">${item.unavailable ? '统计不可用' : `${esc(formatPercent(item.memoryPercent, 1))} 内存上限`}</div>
            </div>
            <div class="res-bar"><span style="width:${width.toFixed(1)}%"></span></div>
            <div class="res-value">${item.unavailable ? '—' : esc(formatBytes(item.memoryUsage))}</div>
          </div>`;
        })
        .join('')}
    </div>
    <div class="panel-note">共 ${stats.length} 个运行中容器，按内存使用排序${stats.length > 6 ? '，仅显示前 6 名' : ''}。 <a class="text-link" href="#/resources">查看资源监控 ${icon('chevronRight', 12)}</a></div>`;
}

export default {
  mount(root, ctx) {
    let alive = true;
    let els = null;
    let overviewSeq = 0;
    let statsSeq = 0;
    let eventsSeq = 0;
    let hasOverview = false;

    function ensureShell() {
      if (els && root.contains(els.stats)) return;
      root.innerHTML = SHELL;
      els = {
        stats: root.querySelector('#ov-stats'),
        resources: root.querySelector('#ov-resources'),
        states: root.querySelector('#ov-states'),
        storage: root.querySelector('#ov-storage'),
        engine: root.querySelector('#ov-engine'),
        events: root.querySelector('#ov-events'),
      };
    }

    function showFatal(error) {
      els = null;
      root.innerHTML = `<div class="overview-page"><div class="panel">${errorState({
        title: '无法加载概览',
        message: friendlyError(error),
      })}</div></div>`;
      root.querySelector('[data-retry]')?.addEventListener('click', () => {
        ensureShell();
        load();
      });
    }

    function renderOverview(data) {
      const states = data.states || {};
      const running = states.running || 0;
      const paused = states.paused || 0;
      const stopped = (states.exited || 0) + (states.dead || 0);
      const details = [`${running} 运行中`];
      if (stopped) details.push(`${stopped} 已停止`);
      if (paused) details.push(`${paused} 已暂停`);

      els.stats.innerHTML = `<div class="stat-grid">${[
        statCard({
          iconName: 'container',
          tone: 'cyan',
          label: '容器',
          value: data.counts.containers,
          detail: data.counts.containers ? details.join(' · ') : '暂无容器',
        }),
        statCard({
          iconName: 'image',
          tone: 'violet',
          label: '镜像',
          value: data.counts.images,
          detail: `镜像层占用 ${formatBytes(data.storage.images)}`,
        }),
        statCard({
          iconName: 'volume',
          tone: 'green',
          label: '数据卷',
          value: data.counts.volumes,
          detail: `占用 ${formatBytes(data.storage.volumes)}`,
        }),
        statCard({
          iconName: 'network',
          tone: 'amber',
          label: '网络',
          value: data.counts.networks,
          detail: `${data.counts.activeNetworks || 0} 个有容器连接`,
        }),
      ].join('')}</div>`;

      const { total, categories } = buildStateCategories(states);
      els.states.innerHTML = donutChart(categories, total);
      els.storage.innerHTML = storageBreakdown(data.storage);
      els.engine.innerHTML = engineMeta(data.info, data.version, { full: false });
    }

    async function loadStats(token) {
      const localSeq = ++statsSeq;
      try {
        const stats = await api.stats();
        if (!alive || token !== overviewSeq || localSeq !== statsSeq || !els) return;
        els.resources.innerHTML = resourceRows(stats);
      } catch (error) {
        if (!alive || token !== overviewSeq || localSeq !== statsSeq || !els) return;
        els.resources.innerHTML = `<div class="panel-message is-error">${icon('alertCircle', 15)} 统计不可用：${esc(friendlyError(error))}</div>`;
      }
    }

    async function loadEvents(token) {
      const localSeq = ++eventsSeq;
      try {
        const data = await api.events(30);
        if (!alive || token !== overviewSeq || localSeq !== eventsSeq || !els) return;
        els.events.innerHTML = eventList(data.events || []);
      } catch (error) {
        if (!alive || token !== overviewSeq || localSeq !== eventsSeq || !els) return;
        els.events.innerHTML = `<div class="panel-message is-error">${icon('alertCircle', 15)} 事件加载失败：${esc(friendlyError(error))}</div>`;
      }
    }

    async function load({ silent = false } = {}) {
      const token = ++overviewSeq;
      try {
        const data = await api.overview();
        if (!alive || token !== overviewSeq) return;
        ensureShell();
        hasOverview = true;
        renderOverview(data);
        ctx.setSubtitle?.(`${data.info.name} · Docker ${data.version.version}`);
        loadStats(token);
        loadEvents(token);
      } catch (error) {
        if (!alive || token !== overviewSeq) return;
        if (!hasOverview) showFatal(error);
        else if (!silent) toast(`刷新失败：${friendlyError(error)}`, 'error');
      }
    }

    ensureShell();
    load();

    return {
      refresh: (options) => load({ silent: true, ...options }),
      cleanup: () => {
        alive = false;
        overviewSeq += 1;
        statsSeq += 1;
        eventsSeq += 1;
      },
    };
  },
};
