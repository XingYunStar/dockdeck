/* 跨页面复用的展示组件 */

import {
  icon,
  esc,
  formatBytes,
  formatDateTime,
  timeAgo,
  eventActionLabel,
  shortId,
} from './utils.js';

export function statCard({ iconName = 'container', tone = 'cyan', label, value, detail, title = '' }) {
  return `<article class="stat-card tone-${esc(tone)}"${title ? ` title="${esc(title)}"` : ''}>
    <span class="stat-icon">${icon(iconName, 22)}</span>
    <span class="stat-content">
      <span class="stat-label">${esc(label)}</span>
      <span class="stat-value">${esc(String(value))}</span>
      <span class="stat-detail">${esc(detail || '')}</span>
    </span>
  </article>`;
}

export function statCardSkeleton() {
  return `<article class="stat-card stat-card-skeleton" aria-hidden="true">
    <span class="skeleton" style="width:44px;height:44px;border-radius:13px;flex:none"></span>
    <span class="stat-content">
      <span class="skeleton" style="width:46px;height:11px"></span>
      <span class="skeleton" style="width:64px;height:26px;margin:6px 0"></span>
      <span class="skeleton" style="width:110px;height:11px"></span>
    </span>
  </article>`;
}

export const STORAGE_SEGMENTS = [
  { key: 'images', label: '镜像层', color: 'var(--accent)' },
  { key: 'containers', label: '容器可写层', color: 'var(--violet)' },
  { key: 'volumes', label: '数据卷', color: 'var(--green)' },
  { key: 'buildCache', label: '构建缓存', color: 'var(--amber)' },
];

export function storageBreakdown(storage = {}) {
  const total =
    Number(storage.total) ||
    STORAGE_SEGMENTS.reduce((sum, segment) => sum + (Number(storage[segment.key]) || 0), 0);

  const segments = STORAGE_SEGMENTS.map((segment) => {
    const value = Number(storage[segment.key]) || 0;
    return {
      ...segment,
      value,
      percent: total > 0 ? (value / total) * 100 : 0,
    };
  });

  const bar = segments
    .filter((segment) => segment.value > 0)
    .map(
      (segment) =>
        `<span style="width:${segment.percent}%;min-width:3px;background:${segment.color}" title="${esc(segment.label)} ${esc(formatBytes(segment.value))}"></span>`,
    )
    .join('');

  const rows = segments
    .map(
      (segment) => `<div class="storage-row">
        <span class="storage-dot" style="--dot:${segment.color}"></span>
        <span class="storage-label">${esc(segment.label)}</span>
        <span class="storage-size">${segment.value > 0 ? esc(formatBytes(segment.value)) : '0 B'}</span>
        <span class="storage-pct">${segment.percent.toFixed(segment.percent >= 10 ? 0 : 1)}%</span>
      </div>`,
    )
    .join('');

  return `<div class="storage-summary">
      <div>
        <div class="storage-caption">总占用</div>
        <div class="storage-total-value">${esc(formatBytes(total))}</div>
      </div>
      <div class="storage-total-meta">镜像层 + 容器可写层 + 数据卷 + 构建缓存</div>
    </div>
    <div class="stack-bar" role="img" aria-label="存储占用构成">${bar || '<span class="stack-empty"></span>'}</div>
    <div class="storage-list">${rows}</div>`;
}

export function engineMeta(info = {}, version = {}, { full = false } = {}) {
  const entries = [
    ['主机名', info.name],
    ['引擎版本', version.version || info.serverVersion],
    ['API 版本', version.apiVersion],
    ['操作系统', info.operatingSystem],
    ['内核版本', info.kernelVersion],
    ['CPU / 内存', info.ncpu ? `${info.ncpu} 核 / ${formatBytes(info.memTotal)}` : ''],
    ['架构', info.architecture ? `${info.architecture} / ${info.osType}` : ''],
    ['存储驱动', info.driver],
  ];

  if (full) {
    entries.push(
      ['Cgroup 版本', info.cgroupVersion],
      ['日志驱动', info.loggingDriver],
      ['隔离模式', info.isolation],
      ['Docker Root', info.dockerRootDir],
      ['Go 版本', version.goVersion],
      ['Git 提交', version.gitCommit ? shortId(version.gitCommit, 12) : ''],
      ['构建时间', version.buildTime ? formatDateTime(version.buildTime) : ''],
    );
  }

  return `<div class="meta-grid">
    ${entries
      .map(([label, value]) => {
        const text = value === null || value === undefined || value === '' ? '—' : String(value);
        return `<div class="meta-item">
          <div class="meta-label">${esc(label)}</div>
          <div class="meta-value" title="${esc(text)}">${esc(text)}</div>
        </div>`;
      })
      .join('')}
  </div>`;
}

export function buildStateCategories(states = {}) {
  const total = Object.values(states).reduce((sum, count) => sum + (Number(count) || 0), 0);
  const categories = [
    { label: '运行中', count: Number(states.running) || 0, color: 'var(--green)' },
    { label: '已停止', count: (Number(states.exited) || 0) + (Number(states.dead) || 0), color: 'var(--gray)' },
    { label: '已暂停', count: Number(states.paused) || 0, color: 'var(--amber)' },
    { label: '创建中', count: Number(states.created) || 0, color: 'var(--blue)' },
    {
      label: '重启中',
      count: (Number(states.restarting) || 0) + (Number(states.removing) || 0),
      color: 'var(--violet)',
    },
  ];
  const known = categories.reduce((sum, category) => sum + category.count, 0);
  if (total > known) categories.push({ label: '其他', count: total - known, color: 'var(--gray)' });
  return { total, categories };
}

export function donutChart(categories = [], total = 0) {
  const visible = categories.filter((category) => category.count > 0);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const arcs = visible
    .map((category) => {
      const fraction = total > 0 ? category.count / total : 0;
      const length = fraction * circumference;
      const gap = visible.length > 1 ? Math.min(4, length * 0.35) : 0;
      const dash = Math.max(0, length - gap);
      const arc = `<circle cx="80" cy="80" r="${radius}" fill="none" stroke="${category.color}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${Math.max(0, circumference - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 80 80)"></circle>`;
      offset += length;
      return arc;
    })
    .join('');

  const legend = visible.length
    ? visible
        .map((category) => {
          const percent = total > 0 ? (category.count / total) * 100 : 0;
          return `<div class="legend-row">
            <span class="legend-dot" style="--dot:${category.color}"></span>
            <span class="legend-label">${esc(category.label)}</span>
            <span class="legend-value">${category.count}</span>
            <span class="legend-pct">${percent.toFixed(0)}%</span>
          </div>`;
        })
        .join('')
    : '<div class="legend-empty">暂无容器</div>';

  return `<div class="donut-flex">
    <div class="donut-wrap">
      <svg viewBox="0 0 160 160" width="172" height="172" role="img" aria-label="容器状态分布">
        <circle cx="80" cy="80" r="${radius}" fill="none" stroke="var(--bar-track)" stroke-width="14"></circle>
        ${arcs}
      </svg>
      <div class="donut-center">
        <div class="donut-total">${total}</div>
        <div class="donut-caption">容器</div>
      </div>
    </div>
    <div class="legend">${legend}</div>
  </div>`;
}

const EVENT_TYPE_CLASSES = {
  container: 'container',
  image: 'image',
  volume: 'volume',
  network: 'network',
  daemon: 'daemon',
};

export function eventList(events = []) {
  if (!events.length) return '<div class="event-empty">最近 30 分钟内没有事件</div>';
  return `<div class="event-list">
    ${events
      .map((event) => {
        const typeClass = EVENT_TYPE_CLASSES[event.type] || 'other';
        return `<div class="event-row">
          <span class="ev-dot is-${typeClass}"></span>
          <span class="ev-text">
            <span class="ev-name" title="${esc(event.name)}">${esc(event.name)}</span>
            <span class="ev-action">${esc(eventActionLabel(event.action))}</span>
          </span>
          <span class="ev-time" title="${esc(formatDateTime(event.time))}">${esc(timeAgo(event.time))}</span>
        </div>`;
      })
      .join('')}
  </div>`;
}

export function emptyState({ iconName = 'inbox', title = '暂无数据', text = '', action = '' }) {
  return `<div class="empty-state">
    <div class="empty-icon">${icon(iconName, 24)}</div>
    <h3>${esc(title)}</h3>
    ${text ? `<p>${esc(text)}</p>` : ''}
    ${action || ''}
  </div>`;
}

export function errorState({ title = '加载失败', message = '', actionLabel = '重试' }) {
  return `<div class="error-state">
    <div class="error-icon">${icon('alertCircle', 24)}</div>
    <h3>${esc(title)}</h3>
    <p>${esc(message)}</p>
    <button type="button" class="btn btn-ghost" data-retry>${icon('refresh', 15)} ${esc(actionLabel)}</button>
  </div>`;
}

export function statCardsPlaceholder() {
  return `<div class="stat-grid">${Array.from({ length: 4 }, statCardSkeleton).join('')}</div>`;
}
