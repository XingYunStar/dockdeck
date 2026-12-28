/* DockDeck 前端入口：壳层、路由、主题、自动刷新 */

import { api } from './api.js';
import { icon, brandMark, closeAllOverlays, friendlyError, toast } from './utils.js';
import { errorState } from './widgets.js';
import overviewPage from './pages/overview.js';
import resourcesPage from './pages/resources.js';
import containersPage from './pages/containers.js';
import imagesPage from './pages/images.js';
import volumesPage from './pages/volumes.js';
import networksPage from './pages/networks.js';
import systemPage from './pages/system.js';

const ROUTES = [
  {
    name: 'overview',
    label: '概览',
    iconName: 'overview',
    title: '概览',
    subtitle: 'Docker 引擎与资源使用情况',
    page: overviewPage,
  },
  {
    name: 'resources',
    label: '资源',
    iconName: 'activity',
    title: '资源监控',
    subtitle: '运行中容器的 CPU、内存、网络与磁盘 I/O',
    page: resourcesPage,
  },
  {
    name: 'containers',
    label: '容器',
    iconName: 'container',
    title: '容器',
    subtitle: '查看、启动、停止与管理所有容器',
    page: containersPage,
    badge: true,
  },
  {
    name: 'images',
    label: '镜像',
    iconName: 'image',
    title: '镜像',
    subtitle: '拉取、检查与删除本地镜像',
    page: imagesPage,
    badge: true,
  },
  {
    name: 'volumes',
    label: '数据卷',
    iconName: 'volume',
    title: '数据卷',
    subtitle: '管理容器的持久化数据',
    page: volumesPage,
    badge: true,
  },
  {
    name: 'networks',
    label: '网络',
    iconName: 'network',
    title: '网络',
    subtitle: '管理容器网络与连接',
    page: networksPage,
    badge: true,
  },
  {
    name: 'system',
    label: '系统',
    iconName: 'settings',
    title: '系统',
    subtitle: '引擎信息、存储与资源清理',
    page: systemPage,
    divider: true,
  },
];

function readStorage(key, fallback = null) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 忽略存储限制 */
  }
}

function renderShell() {
  const navHtml = ROUTES.map((route) => {
    const badge = route.badge
      ? `<span class="nav-badge" id="badge-${route.name}" hidden></span>`
      : '';
    return `${route.divider ? '<div class="nav-divider"></div>' : ''}
      <a class="nav-link" data-route="${route.name}" href="#/${route.name}">
        <span class="nav-icon">${icon(route.iconName, 19)}</span>
        <span class="nav-label">${route.label}</span>
        ${badge}
      </a>`;
  }).join('');

  return `<div class="app">
    <aside class="sidebar" id="sidebar" aria-label="侧边导航">
      <div class="brand">
        <span class="brand-tile">${brandMark(24)}</span>
        <span class="brand-text">
          <span class="brand-name">DockDeck</span>
          <span class="brand-sub">Docker 控制台</span>
        </span>
        <button type="button" class="icon-btn nav-close" id="nav-close" aria-label="关闭导航">${icon('x', 18)}</button>
      </div>
      <nav class="nav" aria-label="主导航">${navHtml}</nav>
      <div class="sidebar-foot">
        <button type="button" class="engine-card" id="engine-card" title="查看系统信息">
          <span class="engine-top">
            <span class="status-dot is-loading" id="engine-dot"></span>
            <span class="engine-label">Docker 引擎</span>
            <span class="engine-arrow">${icon('chevronRight', 14)}</span>
          </span>
          <span class="engine-version" id="engine-version">正在连接…</span>
          <span class="engine-meta" id="engine-meta">—</span>
        </button>
        <div class="sidebar-note">${icon('shield', 13)}<span>请勿将控制台直接暴露到公网</span></div>
      </div>
    </aside>
    <div class="nav-backdrop" id="nav-backdrop"></div>
    <div class="main">
      <header class="topbar">
        <button type="button" class="icon-btn nav-toggle" id="nav-toggle" aria-label="打开导航" aria-expanded="false">${icon('menu', 20)}</button>
        <div class="topbar-heading">
          <h1 id="page-title">概览</h1>
          <p class="page-subtitle" id="page-subtitle">Docker 引擎与资源使用情况</p>
        </div>
        <div class="topbar-actions">
          <label class="refresh-control" title="自动刷新间隔">
            ${icon('refresh', 14)}
            <span class="refresh-label">自动刷新</span>
            <select id="refresh-select" aria-label="自动刷新间隔">
              <option value="0">关闭</option>
              <option value="3">3 秒</option>
              <option value="5">5 秒</option>
              <option value="10">10 秒</option>
              <option value="30">30 秒</option>
            </select>
          </label>
          <button type="button" class="icon-btn" id="refresh-btn" title="立即刷新" aria-label="立即刷新">${icon('refresh', 18)}</button>
          <button type="button" class="icon-btn" id="theme-btn" title="切换主题" aria-label="切换主题"></button>
        </div>
      </header>
      <main class="page-root" id="page-root" tabindex="-1"></main>
    </div>
  </div>`;
}

function boot() {
  const app = document.getElementById('app');
  if (!app) return;
  app.innerHTML = renderShell();

  const sidebar = document.getElementById('sidebar');
  const navBackdrop = document.getElementById('nav-backdrop');
  const navToggle = document.getElementById('nav-toggle');
  const navClose = document.getElementById('nav-close');
  const pageTitle = document.getElementById('page-title');
  const pageSubtitle = document.getElementById('page-subtitle');
  const pageRoot = document.getElementById('page-root');
  const refreshSelect = document.getElementById('refresh-select');
  const refreshBtn = document.getElementById('refresh-btn');
  const themeBtn = document.getElementById('theme-btn');
  const engineCard = document.getElementById('engine-card');
  const engineDot = document.getElementById('engine-dot');
  const engineVersion = document.getElementById('engine-version');
  const engineMeta = document.getElementById('engine-meta');

  let currentRoute = null;
  let currentPage = null;
  let refreshTimer = null;
  let healthInFlight = false;

  /* ------------------------------ 主题 ------------------------------ */

  function applyTheme(theme) {
    const value = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = value;
    writeStorage('dockdeck-theme', value);
    themeBtn.innerHTML = icon(value === 'dark' ? 'sun' : 'moon', 18);
    const label = value === 'dark' ? '切换到浅色模式' : '切换到深色模式';
    themeBtn.title = label;
    themeBtn.setAttribute('aria-label', label);
  }

  applyTheme(document.documentElement.dataset.theme || readStorage('dockdeck-theme', 'dark'));
  themeBtn.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  });

  /* --------------------------- 刷新间隔 --------------------------- */

  const storedInterval = readStorage('dockdeck-refresh', '5');
  if (Array.from(refreshSelect.options).some((option) => option.value === storedInterval)) {
    refreshSelect.value = storedInterval;
  } else {
    refreshSelect.value = '5';
  }

  /* --------------------------- 移动端导航 -------------------------- */

  function closeMobileNav() {
    sidebar.classList.remove('is-open');
    navBackdrop.classList.remove('is-open');
    navToggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('nav-open');
  }

  function openMobileNav() {
    sidebar.classList.add('is-open');
    navBackdrop.classList.add('is-open');
    navToggle.setAttribute('aria-expanded', 'true');
    document.body.classList.add('nav-open');
  }

  navToggle.addEventListener('click', () => {
    if (sidebar.classList.contains('is-open')) closeMobileNav();
    else openMobileNav();
  });
  navBackdrop.addEventListener('click', closeMobileNav);
  navClose.addEventListener('click', closeMobileNav);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebar.classList.contains('is-open')) closeMobileNav();
  });
  sidebar.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', closeMobileNav);
  });

  /* ----------------------------- 路由 ----------------------------- */

  function resolveRoute() {
    const raw = location.hash.replace(/^#\/?/, '').split('?')[0] || 'overview';
    return ROUTES.find((route) => route.name === raw) || ROUTES[0];
  }

  function setActiveNav(route) {
    sidebar.querySelectorAll('.nav-link').forEach((link) => {
      const active = link.dataset.route === route.name;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function scheduleRefresh() {
    clearInterval(refreshTimer);
    const seconds = Number(refreshSelect.value) || 0;
    if (seconds <= 0) return;
    refreshTimer = setInterval(async () => {
      if (document.hidden) return;
      if (!currentPage || typeof currentPage.refresh !== 'function') return;
      try {
        await currentPage.refresh({ silent: true });
      } catch {
        /* 页面内部已处理错误 */
      }
    }, seconds * 1000);
  }

  function navigate(name) {
    const target = ROUTES.find((route) => route.name === name);
    if (target) location.hash = `#/${target.name}`;
  }

  function handleRoute() {
    const route = resolveRoute();
    const requested = location.hash.replace(/^#\/?/, '').split('?')[0];
    if (requested !== route.name) {
      history.replaceState(null, '', `#/${route.name}`);
    }

    closeAllOverlays();
    if (currentPage && typeof currentPage.cleanup === 'function') {
      currentPage.cleanup();
    }
    clearInterval(refreshTimer);
    currentPage = null;
    currentRoute = route;

    setActiveNav(route);
    pageTitle.textContent = route.title;
    pageSubtitle.textContent = route.subtitle;
    document.title = `${route.title} · DockDeck`;
    pageRoot.innerHTML = '';
    window.scrollTo(0, 0);
    closeMobileNav();

    const ctx = {
      refreshHealth: () => refreshHealth(),
      setSubtitle: (text) => {
        pageSubtitle.textContent = text;
      },
      navigate,
    };

    try {
      currentPage = route.page.mount(pageRoot, ctx) || null;
    } catch (error) {
      console.error(error);
      pageRoot.innerHTML = `<div class="panel">${errorState({
        title: '页面加载失败',
        message: friendlyError(error),
      })}</div>`;
      pageRoot.querySelector('[data-retry]')?.addEventListener('click', handleRoute);
    }

    scheduleRefresh();
  }

  /* --------------------------- 手动刷新 --------------------------- */

  async function manualRefresh() {
    if (!currentPage || typeof currentPage.refresh !== 'function') return;
    if (refreshBtn.classList.contains('is-spinning')) return;
    refreshBtn.classList.add('is-spinning');
    try {
      await currentPage.refresh({ silent: false });
      await refreshHealth();
    } catch (error) {
      toast(`刷新失败：${friendlyError(error)}`, 'error');
    } finally {
      refreshBtn.classList.remove('is-spinning');
    }
  }

  refreshBtn.addEventListener('click', manualRefresh);
  refreshSelect.addEventListener('change', () => {
    writeStorage('dockdeck-refresh', refreshSelect.value);
    scheduleRefresh();
  });

  /* ------------------------- 引擎连接状态 ------------------------- */

  function setEngineState(state, message = '') {
    engineDot.className = `status-dot is-${state}`;
    if (state === 'ok') {
      engineVersion.textContent = message;
      engineCard.title = '查看系统信息';
      engineCard.removeAttribute('data-error');
    } else if (state === 'down') {
      engineVersion.textContent = '无法连接 Docker';
      engineMeta.textContent = message || '请检查 Docker 服务是否运行';
      engineCard.title = message || '无法连接 Docker 引擎';
      engineCard.dataset.error = '1';
    } else {
      engineVersion.textContent = '正在连接…';
      engineMeta.textContent = '—';
    }
  }

  function updateBadges(counts) {
    const values = {
      containers: counts.containers?.total ?? 0,
      images: counts.images ?? 0,
      volumes: counts.volumes ?? 0,
      networks: counts.networks ?? 0,
    };
    for (const [name, value] of Object.entries(values)) {
      const badge = document.getElementById(`badge-${name}`);
      if (!badge) continue;
      badge.textContent = String(value);
      badge.hidden = false;
    }
    const running = counts.containers?.byState?.running ?? 0;
    engineMeta.textContent = `${running} 运行中 · ${values.images} 镜像`;
  }

  async function refreshHealth() {
    if (healthInFlight) return;
    healthInFlight = true;
    try {
      const health = await api.health();
      setEngineState('ok', `Docker ${health.version || ''}`.trim());
      updateBadges(health.counts);
    } catch (error) {
      setEngineState('down', friendlyError(error));
    } finally {
      healthInFlight = false;
    }
  }

  engineCard.addEventListener('click', () => navigate('system'));

  window.addEventListener('hashchange', handleRoute);
  setInterval(refreshHealth, 15000);

  refreshHealth();
  handleRoute();
}

boot();
