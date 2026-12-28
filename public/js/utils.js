/* 通用工具：格式化、图标、弹层、Toast、确认框 */

const ICON_PATHS = {
  overview:
    '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  container:
    '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  volume:
    '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  network:
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  settings:
    '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  refresh:
    '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"/><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="6.34" y2="17.66"/><line x1="17.66" y1="6.34" x2="19.07" y2="4.93"/>',
  moon:
    '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  menu:
    '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  x:
    '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  plus:
    '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  search:
    '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  trash:
    '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  play: '<path d="M7 4.5v15l11.5-7.5z" fill="currentColor" stroke="currentColor" stroke-width="1.4"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.2" fill="currentColor" stroke="none"/>',
  restart:
    '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  fileText:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>',
  terminal:
    '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  copy:
    '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  alertTriangle:
    '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  alertCircle:
    '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  info:
    '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  chevronRight: '<polyline points="9 18 15 12 9 6"/>',
  chevronDown: '<polyline points="6 9 12 15 18 9"/>',
  chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
  arrowLeft:
    '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  layers:
    '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  database:
    '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  share2:
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  hardDrive:
    '<line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/>',
  cpu:
    '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>',
  activity:
    '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  clock:
    '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  tag:
    '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  cloudDownload:
    '<polyline points="8 17 12 21 16 17"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 15.29"/>',
  power:
    '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/>',
  server:
    '<rect x="2" y="2" width="20" height="8" rx="2" ry="2"/><rect x="2" y="14" width="20" height="8" rx="2" ry="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>',
  shield:
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  inbox:
    '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  externalLink:
    '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  filter:
    '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  folder:
    '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  arrowUp:
    '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
  save:
    '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
};

export function icon(name, size = 18, className = '') {
  const paths = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg class="icon${className ? ` ${className}` : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export function brandMark(size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <rect x="10" y="12" width="7" height="6" rx="1.4" fill="currentColor"/>
    <rect x="18.5" y="12" width="7" height="6" rx="1.4" fill="currentColor"/>
    <rect x="27" y="12" width="7" height="6" rx="1.4" fill="currentColor"/>
    <rect x="18.5" y="5" width="7" height="6" rx="1.4" fill="currentColor"/>
    <rect x="27" y="5" width="7" height="6" rx="1.4" fill="currentColor"/>
    <path d="M7 22h33c.2 9.4-7.2 16-16.4 16C14.2 38 7 31.6 7 22z" fill="currentColor"/>
    <path d="M40 24.4c2.5-.7 4.8-.2 6.2 1.3-1.9.9-4.2.9-6.4 0z" fill="currentColor"/>
  </svg>`;
}

/* ---------------------------------- 格式化 --------------------------------- */

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
}

export function toMillis(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    if (value > 1e14) return value / 1e6;
    if (value > 1e11) return value;
    return value * 1000;
  }
  const text = String(value);
  if (/^\d+$/.test(text)) return toMillis(Number(text));
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function formatDateTime(value, withSeconds = true) {
  const ms = typeof value === 'number' ? value : toMillis(value);
  if (!ms) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  const base = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  return withSeconds ? `${base}:${pad2(date.getSeconds())}` : base;
}

export function formatDate(value) {
  const ms = toMillis(value);
  if (!ms) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function timeAgo(value) {
  const ms = typeof value === 'number' && value < 1e11 ? value * 1000 : toMillis(value);
  if (!ms) return '—';
  const diff = Math.max(0, Date.now() - ms);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 45) return '刚刚';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)} 天前`;
  return formatDate(ms);
}

export function formatDuration(startedAt) {
  const ms = toMillis(startedAt);
  if (!ms || ms < Date.UTC(2000, 0, 1)) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时 ${minutes % 60} 分钟`;
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`;
}

export function formatBytes(bytes) {
  let value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value === 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = index === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[index]}`;
}

export function formatPercent(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${number.toFixed(digits)}%`;
}

export function formatRate(bytesPerSecond) {
  if (
    bytesPerSecond === null ||
    bytesPerSecond === undefined ||
    !Number.isFinite(Number(bytesPerSecond))
  ) {
    return '—';
  }
  return `${formatBytes(Number(bytesPerSecond))}/s`;
}

export function usageLevel(percent) {
  const value = Number(percent) || 0;
  if (value >= 90) return 'is-danger';
  if (value >= 70) return 'is-warn';
  return '';
}

export function shortId(id, length = 12) {
  return String(id || '')
    .replace(/^sha256:/, '')
    .slice(0, length);
}

export function stripAnsi(text) {
  return String(text || '').replace(
    // eslint-disable-next-line no-control-regex
    /\u001b\[[0-9;?]*[ -/]*[@-~]/g,
    '',
  );
}

export function splitImageRef(ref) {
  const text = String(ref || '');
  if (!text) return { repo: '', tag: '' };
  const atIndex = text.indexOf('@');
  if (atIndex > 0) {
    return { repo: text.slice(0, atIndex), tag: text.slice(atIndex + 1) };
  }
  const lastSlash = text.lastIndexOf('/');
  const lastColon = text.lastIndexOf(':');
  if (lastColon > lastSlash) {
    return { repo: text.slice(0, lastColon), tag: text.slice(lastColon + 1) };
  }
  return { repo: text, tag: '' };
}

/* ---------------------------------- 语义映射 -------------------------------- */

const STATE_LABELS = {
  running: '运行中',
  exited: '已停止',
  paused: '已暂停',
  created: '已创建',
  restarting: '重启中',
  removing: '移除中',
  dead: '已终止',
  unknown: '未知',
};

const STATE_CLASSES = ['running', 'exited', 'paused', 'created', 'restarting', 'removing', 'dead'];

export function stateLabel(state) {
  return STATE_LABELS[state] || STATE_LABELS.unknown;
}

export function stateClass(state) {
  return STATE_CLASSES.includes(state) ? state : 'unknown';
}

export function statusPill(state) {
  const cls = stateClass(state);
  return `<span class="pill state-${cls}"><span class="pill-dot"></span>${esc(stateLabel(state))}</span>`;
}

export function stateAction(state) {
  if (state === 'running') return { action: 'stop', icon: 'stop', label: '停止' };
  if (state === 'paused') return { action: 'unpause', icon: 'play', label: '恢复' };
  return { action: 'start', icon: 'play', label: '启动' };
}

export function friendlyError(error) {
  const text = String(error?.message || error || '未知错误');
  const rules = [
    [/No such container/i, '容器不存在或已被删除'],
    [/No such image/i, '镜像不存在'],
    [/No such volume/i, '数据卷不存在'],
    [/No such network/i, '网络不存在'],
    [/image is being used by stopped container|image is being used by running container|is already in use by container/i, '镜像仍被容器使用，请先删除相关容器'],
    [/has active endpoints/i, '网络仍有活动端点，请先断开连接'],
    [/volume is in use/i, '数据卷正在被容器使用，无法删除'],
    [/Conflict\. The container name|container name .* already in use/i, '容器名称已被占用'],
    [/port is already allocated/i, '端口已被占用'],
    [/invalid reference format/i, '镜像名称格式不正确'],
    [/not a valid repository\/tag|invalid tag/i, '镜像名称或标签格式不正确'],
    [/Cannot connect to the Docker daemon|无法连接 Docker 引擎/i, '无法连接 Docker 引擎'],
    [/network .* not found/i, '网络不存在'],
    [/invalid volume specification/i, '数据卷配置无效'],
    [/permission denied|没有访问 Docker Socket 的权限/i, '没有访问 Docker Socket 的权限'],
    [/context deadline exceeded|Docker 请求超时/i, 'Docker 请求超时'],
  ];
  for (const [pattern, message] of rules) {
    if (pattern.test(text)) return message;
  }
  return text;
}

const EVENT_ACTION_LABELS = {
  start: '已启动',
  stop: '已停止',
  die: '已退出',
  kill: '已终止',
  create: '已创建',
  destroy: '已删除',
  pause: '已暂停',
  unpause: '已恢复',
  restart: '已重启',
  rename: '已重命名',
  update: '已更新',
  oom: '内存溢出',
  connect: '已连接网络',
  disconnect: '已断开网络',
  pull: '已拉取',
  delete: '已删除',
  tag: '已打标签',
  untag: '已移除标签',
  mount: '已挂载',
  unmount: '已卸载',
  'archive-path': '导出了文件',
  'extract-to-dir': '解压了文件',
  copy: '复制了文件',
  prune: '已清理',
};

export function eventActionLabel(action) {
  const text = String(action || '');
  return EVENT_ACTION_LABELS[text] || text || '发生变更';
}

/* ---------------------------------- 小交互 --------------------------------- */

export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 使用下方降级方案 */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function setBusy(element, busy) {
  if (!element) return;
  if (busy) {
    element.dataset.wasDisabled = element.disabled ? '1' : '';
    element.classList.add('is-busy');
    element.disabled = true;
  } else {
    element.classList.remove('is-busy');
    element.disabled = element.dataset.wasDisabled === '1';
    delete element.dataset.wasDisabled;
  }
}

/* ---------------------------------- Toast ---------------------------------- */

export function toast(message, type = 'info', duration = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return () => {};
  const element = document.createElement('div');
  element.className = `toast toast-${type}`;
  const iconName =
    type === 'success' ? 'check' : type === 'error' ? 'alertCircle' : type === 'warning' ? 'alertTriangle' : 'info';
  element.innerHTML = `<span class="toast-icon">${icon(iconName, 17)}</span><span class="toast-msg">${esc(message)}</span><button type="button" class="toast-close" aria-label="关闭">${icon('x', 13)}</button>`;
  root.appendChild(element);
  while (root.children.length > 5) root.firstElementChild.remove();

  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    element.classList.add('is-leaving');
    setTimeout(() => element.remove(), 180);
  };
  element.querySelector('.toast-close')?.addEventListener('click', remove);
  const timer = setTimeout(remove, type === 'error' ? Math.max(duration, 6000) : duration);
  element.addEventListener('mouseenter', () => clearTimeout(timer), { once: true });
  return remove;
}

/* ---------------------------------- 弹层 ----------------------------------- */

const overlayStack = [];
let overlayKeysBound = false;
let activeDrawer = null;

function ensureOverlayKeys() {
  if (overlayKeysBound) return;
  overlayKeysBound = true;
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const top = overlayStack[overlayStack.length - 1];
    if (!top || top.dismissible === false) return;
    event.preventDefault();
    top.close();
  });
}

function trapFocus(event) {
  if (event.key !== 'Tab') return;
  const overlay = event.currentTarget;
  const focusable = Array.from(
    overlay.querySelectorAll(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null || element === document.activeElement);
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function focusFirst(overlay) {
  const target =
    overlay.querySelector('[data-autofocus]') ||
    overlay.querySelector(
      '.modal-body input:not([type="hidden"]):not([disabled]), .modal-body textarea:not([disabled]), .modal-body select:not([disabled])',
    ) ||
    overlay.querySelector('.modal-foot .btn:not([disabled])') ||
    overlay.querySelector('button:not([disabled])');
  target?.focus({ preventScroll: true });
}

export function openModal(options = {}) {
  ensureOverlayKeys();
  const {
    title = '',
    subtitle = '',
    content = '',
    size = 'md',
    footer = '',
    className = '',
    bodyClass = '',
    onClose = null,
    dismissible = true,
  } = options;

  const root = document.getElementById('modal-root');
  const previousFocus = document.activeElement;
  const overlay = document.createElement('div');
  overlay.className = 'overlay modal-overlay';
  overlay.innerHTML = `
    <div class="modal modal-${esc(size)} ${esc(className)}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div class="modal-titles">
          <h2>${esc(title)}</h2>
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-overlay-close aria-label="关闭">${icon('x', 18)}</button>
      </div>
      <div class="modal-body ${esc(bodyClass)}">${content}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
  root.appendChild(overlay);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.remove('is-open');
    overlay.classList.add('is-closing');
    const index = overlayStack.findIndex((entry) => entry.el === overlay);
    if (index >= 0) overlayStack.splice(index, 1);
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus({ preventScroll: true });
    }
    if (onClose) onClose();
    setTimeout(() => overlay.remove(), 170);
  };

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay && dismissible) close();
  });
  overlay.addEventListener('keydown', trapFocus);
  overlay.querySelectorAll('[data-overlay-close]').forEach((button) => {
    button.addEventListener('click', close);
  });
  overlayStack.push({ el: overlay, close, dismissible });

  requestAnimationFrame(() => {
    requestAnimationFrame(() => overlay.classList.add('is-open'));
  });
  requestAnimationFrame(() => focusFirst(overlay));

  return {
    el: overlay,
    body: overlay.querySelector('.modal-body'),
    foot: overlay.querySelector('.modal-foot'),
    close,
    isClosed: () => closed,
  };
}

export function openDrawer(options = {}) {
  ensureOverlayKeys();
  const { title = '', subtitle = '', content = '', onClose = null } = options;
  if (activeDrawer) activeDrawer.close();

  const root = document.getElementById('drawer-root');
  const previousFocus = document.activeElement;
  const overlay = document.createElement('div');
  overlay.className = 'overlay drawer-overlay';
  overlay.innerHTML = `
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="drawer-head">
        <div class="drawer-head-main">
          <div class="drawer-title">${esc(title)}</div>
          <div class="drawer-sub">${subtitle}</div>
        </div>
        <button type="button" class="icon-btn" data-overlay-close aria-label="关闭">${icon('x', 18)}</button>
      </div>
      <div class="drawer-body">${content}</div>
    </aside>`;
  root.appendChild(overlay);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.remove('is-open');
    overlay.classList.add('is-closing');
    const index = overlayStack.findIndex((entry) => entry.el === overlay);
    if (index >= 0) overlayStack.splice(index, 1);
    if (activeDrawer && activeDrawer.overlay === overlay) activeDrawer = null;
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus({ preventScroll: true });
    }
    if (onClose) onClose();
    setTimeout(() => overlay.remove(), 220);
  };

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener('keydown', trapFocus);
  overlay.querySelectorAll('[data-overlay-close]').forEach((button) => {
    button.addEventListener('click', close);
  });
  overlayStack.push({ el: overlay, close, dismissible: true });
  activeDrawer = { overlay, close };

  requestAnimationFrame(() => {
    requestAnimationFrame(() => overlay.classList.add('is-open'));
  });
  requestAnimationFrame(() => overlay.querySelector('.drawer-head .icon-btn')?.focus({ preventScroll: true }));

  return {
    el: overlay,
    body: overlay.querySelector('.drawer-body'),
    titleEl: overlay.querySelector('.drawer-title'),
    subtitleEl: overlay.querySelector('.drawer-sub'),
    close,
    isClosed: () => closed,
  };
}

export function closeAllOverlays() {
  for (const entry of [...overlayStack]) entry.close();
}

export function confirmModal(options = {}) {
  const {
    title = '确认操作',
    message = '',
    confirmText = '确认',
    cancelText = '取消',
    danger = false,
  } = options;

  return new Promise((resolve) => {
    let settled = false;
    const modal = openModal({
      title,
      size: 'sm',
      content: `<div class="confirm-body">
        <span class="confirm-icon ${danger ? 'is-danger' : ''}">${icon(danger ? 'alertTriangle' : 'info', 22)}</span>
        <div class="confirm-text">${message}</div>
      </div>`,
      footer: `<button type="button" class="btn btn-ghost" data-cancel>${esc(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmText)}</button>`,
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });

    modal.el.querySelector('[data-cancel]')?.addEventListener('click', () => modal.close());
    modal.el.querySelector('[data-confirm]')?.addEventListener('click', () => {
      if (settled) return;
      settled = true;
      resolve(true);
      modal.close();
    });
    modal.el.querySelector('[data-cancel]')?.focus({ preventScroll: true });
  });
}

/* ---------------------------------- 骨架屏 --------------------------------- */

export function skeletonLine(width = '100%', height = 12) {
  return `<div class="skeleton" style="width:${width};height:${height}px"></div>`;
}

export function skeletonBlock(height = 80) {
  return `<div class="skeleton" style="width:100%;height:${height}px"></div>`;
}
