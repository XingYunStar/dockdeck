/* 挂载文件管理弹层（数据卷 / 绑定挂载）：浏览、查看、编辑、创建、删除与下载 */

import { api } from '../api.js';
import {
  icon,
  esc,
  toast,
  openModal,
  confirmModal,
  setBusy,
  friendlyError,
  formatBytes,
  formatDateTime,
  timeAgo,
} from '../utils.js';

const MAX_NAME_BYTES = 255;

function joinPath(base, name) {
  return base ? `${base}/${name}` : name;
}

function parentPath(value) {
  const parts = String(value || '').split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

function validateEntryName(value) {
  const name = String(value || '').trim();
  if (!name) return '请填写名称';
  if (name === '.' || name === '..') return '名称无效';
  if (name.includes('/') || name.includes('\\')) return '名称不能包含 / 或 \\';
  if (name.includes('\0')) return '名称包含非法字符';
  if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) return '名称过长';
  return '';
}

function promptEntryName({ title, label, confirmText, placeholder }) {
  return new Promise((resolve) => {
    let settled = false;
    let modal = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    modal = openModal({
      title,
      size: 'sm',
      content: `<form class="form" id="fm-name-form" novalidate>
        <div class="field">
          <label for="fm-name-input">${esc(label)}</label>
          <input class="input" id="fm-name-input" name="name" placeholder="${esc(placeholder)}" maxlength="255" autocomplete="off" data-autofocus>
        </div>
        <div class="form-error" data-error hidden></div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" data-overlay-close>取消</button>
          <button type="submit" class="btn btn-primary">${icon('plus', 15)}<span>${esc(confirmText)}</span></button>
        </div>
      </form>`,
      onClose: () => finish(null),
    });

    const form = modal.body.querySelector('#fm-name-form');
    const input = form.querySelector('#fm-name-input');
    const errorEl = form.querySelector('[data-error]');

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = input.value.trim();
      const error = validateEntryName(name);
      if (error) {
        errorEl.textContent = error;
        errorEl.hidden = false;
        input.focus();
        return;
      }
      finish(name);
      modal.close();
    });
  });
}

function entryIcon(entry) {
  if (entry.type === 'directory') return 'folder';
  if (entry.type === 'symlink') return 'externalLink';
  if (entry.type === 'other') return 'info';
  return 'fileText';
}

export function openVolumeFileManager({ containerId, containerName, mount }) {
  const mountPath = mount.Destination;
  let alive = true;
  let listSeq = 0;
  let fileSeq = 0;

  const state = {
    path: '',
    entries: [],
    truncated: false,
    listLoading: true,
    listError: null,
    view: 'list',
    file: null,
    readOnly: mount.RW === false,
  };

  const mountTypeLabel = mount.Type === 'bind' ? '绑定挂载' : '数据卷';
  const subtitle = `${containerName || '容器'} · ${mountTypeLabel} · 挂载于 ${mountPath}${mount.RW === false ? ' · 只读' : ''}`;
  const modal = openModal({
    title: '挂载文件管理',
    subtitle,
    size: 'xl',
    className: 'modal-files',
    bodyClass: 'files-modal-body',
    dismissible: false,
    content: `<div class="file-manager" id="file-manager">
      <div class="fm-toolbar" id="fm-toolbar"></div>
      <div class="fm-content" id="fm-content">
        <div class="fm-loading"><span class="fm-spinner"></span><span>正在读取目录…</span></div>
      </div>
    </div>`,
    onClose: () => {
      alive = false;
      cleanup();
    },
  });

  const toolbarEl = modal.body.querySelector('#fm-toolbar');
  const contentEl = modal.body.querySelector('#fm-content');

  function cleanup() {
    document.removeEventListener('keydown', onDocumentKeydown, true);
  }

  function isDirty() {
    return Boolean(
      state.view === 'editor' &&
      state.file &&
      state.file.editable &&
      !state.file.loading &&
      !state.file.error &&
      state.file.content !== state.file.original,
    );
  }

  async function closeManager() {
    if (isDirty()) {
      const ok = await confirmModal({
        title: '放弃未保存的修改？',
        message: `文件 <b>${esc(state.file.name)}</b> 有未保存的修改。`,
        confirmText: '放弃修改',
        cancelText: '继续编辑',
        danger: true,
      });
      if (!ok) return;
    }
    modal.close();
  }

  function onDocumentKeydown(event) {
    if (event.key !== 'Escape') return;
    const overlays = Array.from(document.querySelectorAll('.overlay.is-open'));
    if (overlays[overlays.length - 1] !== modal.el) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    if (isDirty()) {
      toast('文件有未保存的修改，请先保存或放弃修改', 'info');
      return;
    }
    modal.close();
  }

  function updateEditorIndicators() {
    const dirty = isDirty();
    const dirtyEl = toolbarEl.querySelector('#fm-dirty');
    if (dirtyEl) dirtyEl.hidden = !dirty;
    const saveBtn = toolbarEl.querySelector('#fm-save-btn');
    if (saveBtn) saveBtn.disabled = !dirty;
    const metaEl = contentEl.querySelector('#fm-editor-meta');
    if (metaEl && state.file && !state.file.loading && !state.file.error) {
      metaEl.textContent = `${state.file.path} · ${formatBytes(state.file.size)} · ${state.file.readOnly ? '只读挂载' : 'UTF-8'} · ${formatDateTime(state.file.mtimeMs)}`;
    }
  }

  function breadcrumbMarkup() {
    const parts = state.path ? state.path.split('/') : [];
    const crumbs = [
      `<button type="button" class="fm-crumb${parts.length === 0 ? ' is-current' : ''}" data-fm-action="navigate" data-path="" data-autofocus>卷根</button>`,
    ];
    let prefix = '';
    parts.forEach((part, index) => {
      prefix = prefix ? `${prefix}/${part}` : part;
      const current = index === parts.length - 1;
      crumbs.push(`<span class="fm-crumb-sep">${icon('chevronRight', 12)}</span>`);
      crumbs.push(
        `<button type="button" class="fm-crumb${current ? ' is-current' : ''}" data-fm-action="navigate" data-path="${esc(prefix)}">${esc(part)}</button>`,
      );
    });
    return `<div class="fm-breadcrumb">${crumbs.join('')}</div>`;
  }

  function renderToolbar() {
    if (state.view === 'list') {
      toolbarEl.innerHTML = `
        <div class="fm-toolbar-left">
          <button type="button" class="icon-btn" data-fm-action="up" title="上级目录" aria-label="上级目录" ${state.path ? '' : 'disabled'}>${icon('arrowUp', 17)}</button>
          ${breadcrumbMarkup()}
          ${state.readOnly ? '<span class="fm-readonly-badge">只读</span>' : ''}
        </div>
        <div class="fm-toolbar-right">
          ${
            state.readOnly
              ? ''
              : `<button type="button" class="btn btn-ghost btn-sm" data-fm-action="new-file">${icon('plus', 14)}<span>新建文件</span></button>
                 <button type="button" class="btn btn-ghost btn-sm" data-fm-action="new-dir">${icon('folder', 14)}<span>新建文件夹</span></button>`
          }
          <button type="button" class="icon-btn" data-fm-action="refresh" title="刷新" aria-label="刷新">${icon('refresh', 16)}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-fm-action="close">${icon('x', 14)}<span>关闭</span></button>
        </div>`;
      return;
    }

    const file = state.file || {};
    const editable = Boolean(file.editable && !file.loading && !file.error);
    toolbarEl.innerHTML = `
      <div class="fm-toolbar-left">
        <button type="button" class="btn btn-ghost btn-sm" data-fm-action="back">${icon('arrowLeft', 14)}<span>返回</span></button>
        <div class="fm-file-label" title="${esc(file.path || '')}">
          ${icon('fileText', 14)}<span>${esc(file.name || '')}</span>
        </div>
        ${
          editable
            ? '<span class="fm-dirty" id="fm-dirty" hidden>未保存</span>'
            : file.loading || file.error
              ? ''
              : '<span class="fm-readonly-badge">只读</span>'
        }
      </div>
      <div class="fm-toolbar-right">
        ${
          editable
            ? `<button type="button" class="btn btn-primary btn-sm" data-fm-action="save" id="fm-save-btn" ${isDirty() ? '' : 'disabled'}>${icon('save', 14)}<span>保存</span></button>`
            : ''
        }
        ${
          file.loading || file.error
            ? ''
            : `<button type="button" class="btn btn-ghost btn-sm" data-fm-action="download">${icon('download', 14)}<span>下载</span></button>`
        }
        <button type="button" class="btn btn-ghost btn-sm" data-fm-action="close">${icon('x', 14)}<span>关闭</span></button>
      </div>`;
  }

  function fileRowMarkup(entry, index) {
    const openable = entry.type === 'directory' || entry.type === 'file';
    const nameMarkup = openable
      ? `<button type="button" class="fm-entry-name" data-fm-action="open-entry" data-index="${index}" title="${esc(entry.name)}"><span class="fm-entry-icon${entry.type === 'directory' ? ' is-dir' : ''}">${icon(entryIcon(entry), 16)}</span><span class="fm-entry-name-text">${esc(entry.name)}</span></button>`
      : `<span class="fm-entry-name is-disabled" title="${esc(entry.name)}"><span class="fm-entry-icon">${icon(entryIcon(entry), 16)}</span><span class="fm-entry-name-text">${esc(entry.name)}</span></span>`;
    const size = entry.type === 'file' ? formatBytes(entry.size) : '—';
    const modified = entry.mtimeMs ? timeAgo(entry.mtimeMs) : '—';
    const modifiedTitle = entry.mtimeMs ? formatDateTime(entry.mtimeMs) : '';
    return `<tr class="fm-row${openable ? ' fm-row-openable' : ''}" data-fm-entry="${index}">
      <td>${nameMarkup}</td>
      <td class="fm-meta">${esc(size)}</td>
      <td class="fm-meta" title="${esc(modifiedTitle)}">${esc(modified)}</td>
      <td class="fm-row-actions">
        ${
          state.readOnly
            ? ''
            : `<button type="button" class="icon-btn danger-hover" data-fm-action="delete-entry" data-index="${index}" title="删除" aria-label="删除">${icon('trash', 15)}</button>`
        }
      </td>
    </tr>`;
  }

  function renderEditorContent(file) {
    if (file.loading) {
      return '<div class="fm-loading"><span class="fm-spinner"></span><span>正在读取文件…</span></div>';
    }
    if (file.error) {
      return `<div class="fm-state">
        <div class="fm-state-icon is-danger">${icon('alertCircle', 24)}</div>
        <h3>无法读取文件</h3>
        <p>${esc(friendlyError(file.error))}</p>
        <button type="button" class="btn btn-ghost" data-fm-action="reload-file">${icon('refresh', 15)} 重试</button>
      </div>`;
    }
    if (file.binary || file.tooLarge) {
      const title = file.binary ? '二进制文件' : '文件过大';
      const text = file.binary
        ? '这个文件包含二进制内容，无法在线预览或编辑。'
        : '文件超过 1 MiB 的在线编辑限制，可以下载后查看。';
      return `<div class="fm-state">
        <div class="fm-state-icon">${icon('fileText', 24)}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(text)}</p>
        <div class="fm-state-actions">
          <button type="button" class="btn btn-ghost" data-fm-action="back">${icon('arrowLeft', 14)} 返回列表</button>
          <button type="button" class="btn btn-primary" data-fm-action="download">${icon('download', 14)} 下载文件</button>
        </div>
      </div>`;
    }
    return `<div class="fm-editor-wrap">
      <div class="fm-editor-meta" id="fm-editor-meta"></div>
      <textarea class="fm-editor" id="fm-editor" wrap="off" spellcheck="false" ${file.editable ? '' : 'readonly'}></textarea>
    </div>`;
  }

  function renderContent() {
    if (state.view === 'editor') {
      contentEl.innerHTML = renderEditorContent(state.file || {});
      const editor = contentEl.querySelector('#fm-editor');
      if (editor) {
        editor.value = state.file?.content ?? '';
        updateEditorIndicators();
      }
      return;
    }

    if (state.listLoading) {
      contentEl.innerHTML = '<div class="fm-loading"><span class="fm-spinner"></span><span>正在读取目录…</span></div>';
      return;
    }
    if (state.listError) {
      contentEl.innerHTML = `<div class="fm-state">
        <div class="fm-state-icon is-danger">${icon('alertCircle', 24)}</div>
        <h3>无法读取目录</h3>
        <p>${esc(friendlyError(state.listError))}</p>
        <button type="button" class="btn btn-ghost" data-fm-action="refresh">${icon('refresh', 15)} 重试</button>
      </div>`;
      return;
    }
    if (state.entries.length === 0) {
      contentEl.innerHTML = `<div class="fm-state">
        <div class="fm-state-icon">${icon('folder', 24)}</div>
        <h3>此目录为空</h3>
        <p>${state.path ? '这个文件夹里还没有文件。' : '这个数据卷目前是空的。'}</p>
        ${
          state.readOnly
            ? ''
            : `<button type="button" class="btn btn-ghost" data-fm-action="new-file">${icon('plus', 15)} 新建文件</button>`
        }
      </div>`;
      return;
    }

    contentEl.innerHTML = `<div class="fm-list-wrap">
      <table class="fm-table">
        <thead>
          <tr>
            <th>名称</th>
            <th>大小</th>
            <th>修改时间</th>
            <th></th>
          </tr>
        </thead>
        <tbody>${state.entries.map(fileRowMarkup).join('')}</tbody>
      </table>
      ${
        state.truncated
          ? '<div class="fm-list-note">目录项较多，仅显示前 2000 项。</div>'
          : ''
      }
    </div>`;
  }

  function render() {
    renderToolbar();
    renderContent();
  }

  async function loadList() {
    if (!alive) return;
    const seq = ++listSeq;
    state.listLoading = true;
    state.listError = null;
    render();
    try {
      const data = await api.volumeFiles(containerId, { mount: mountPath, path: state.path });
      if (!alive || seq !== listSeq) return;
      state.entries = Array.isArray(data.entries) ? data.entries : [];
      state.truncated = Boolean(data.truncated);
      state.readOnly = Boolean(data.mount?.readOnly);
      state.path = data.path || state.path;
      state.listLoading = false;
      if (state.view === 'list') render();
    } catch (error) {
      if (!alive || seq !== listSeq) return;
      state.listLoading = false;
      state.listError = error;
      if (state.view === 'list') render();
    }
  }

  async function navigate(nextPath) {
    state.path = nextPath;
    state.view = 'list';
    state.file = null;
    fileSeq += 1;
    await loadList();
  }

  async function openFile(filePath) {
    const name = filePath.split('/').pop() || filePath;
    const seq = ++fileSeq;
    state.view = 'editor';
    state.file = { path: filePath, name, loading: true };
    render();

    try {
      const data = await api.volumeFile(containerId, { mount: mountPath, path: filePath });
      if (!alive || seq !== fileSeq || state.view !== 'editor') return;
      state.readOnly = Boolean(data.readOnly);
      state.file = {
        ...data,
        loading: false,
        error: null,
        content: data.content ?? '',
        original: data.content ?? '',
      };
      render();
    } catch (error) {
      if (!alive || seq !== fileSeq || state.view !== 'editor') return;
      state.file = {
        path: filePath,
        name,
        loading: false,
        error,
        editable: false,
      };
      render();
    }
  }

  async function openEntry(entry) {
    if (!entry) return;
    if (entry.type === 'directory') {
      await navigate(joinPath(state.path, entry.name));
      return;
    }
    if (entry.type === 'file') {
      await openFile(joinPath(state.path, entry.name));
      return;
    }
    toast('符号链接或特殊文件暂不支持在线查看', 'info');
  }

  async function backToList() {
    if (isDirty()) {
      const ok = await confirmModal({
        title: '放弃未保存的修改？',
        message: `文件 <b>${esc(state.file.name)}</b> 有未保存的修改。`,
        confirmText: '放弃修改',
        cancelText: '继续编辑',
        danger: true,
      });
      if (!ok) return;
    }
    state.view = 'list';
    state.file = null;
    fileSeq += 1;
    render();
    await loadList();
  }

  async function saveFile(button) {
    const file = state.file;
    if (!file || file.loading || file.error || !file.editable) return;
    if (file.content === file.original) {
      toast('文件没有修改', 'info');
      return;
    }

    setBusy(button, true);
    try {
      const result = await api.writeVolumeFile(containerId, {
        mount: mountPath,
        path: file.path,
        content: file.content,
      });
      if (!alive) return;
      file.original = file.content;
      file.size = result.size ?? file.size;
      file.mtimeMs = result.mtimeMs ?? file.mtimeMs;
      updateEditorIndicators();
      toast(`已保存 ${file.name}`, 'success');
    } catch (error) {
      toast(`保存失败：${friendlyError(error)}`, 'error');
    } finally {
      if (alive) {
        setBusy(button, false);
        updateEditorIndicators();
      }
    }
  }

  async function deleteEntry(entry, button) {
    if (!entry) return;
    const fullPath = joinPath(state.path, entry.name);
    const isDirectory = entry.type === 'directory';
    const ok = await confirmModal({
      title: isDirectory ? '删除文件夹' : '删除文件',
      message: `确定要删除 <b>${esc(fullPath)}</b> 吗？${
        isDirectory
          ? '<br><span class="confirm-note is-warn">文件夹内的所有文件都会被永久删除。</span>'
          : '<br><span class="confirm-note">该操作不可恢复。</span>'
      }`,
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;

    setBusy(button, true);
    try {
      await api.deleteVolumePath(containerId, { mount: mountPath, path: fullPath });
      toast(`${isDirectory ? '文件夹' : '文件'}已删除`, 'success');
      await loadList();
    } catch (error) {
      setBusy(button, false);
      toast(`删除失败：${friendlyError(error)}`, 'error');
    }
  }

  async function downloadCurrentFile(button) {
    const file = state.file;
    if (!file || file.loading || file.error) return;
    setBusy(button, true);
    try {
      const response = await fetch(
        api.volumeFileDownloadUrl(containerId, { mount: mountPath, path: file.path }),
        { cache: 'no-store' },
      );
      if (!response.ok) {
        let message = `下载失败（HTTP ${response.status}）`;
        try {
          const data = await response.json();
          if (data?.error) message = data.error;
        } catch {
          /* 保持默认错误 */
        }
        throw new Error(message);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name || 'download';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      toast(friendlyError(error), 'error');
    } finally {
      if (alive) setBusy(button, false);
    }
  }

  async function createFile(name) {
    const targetPath = joinPath(state.path, name);
    try {
      await api.writeVolumeFile(containerId, {
        mount: mountPath,
        path: targetPath,
        content: '',
        createOnly: true,
      });
      toast(`文件 ${name} 已创建`, 'success');
      await loadList();
      await openFile(targetPath);
    } catch (error) {
      toast(`创建失败：${friendlyError(error)}`, 'error');
    }
  }

  async function createDirectory(name) {
    try {
      await api.createVolumeDir(containerId, {
        mount: mountPath,
        path: joinPath(state.path, name),
      });
      toast(`文件夹 ${name} 已创建`, 'success');
      await loadList();
    } catch (error) {
      toast(`创建失败：${friendlyError(error)}`, 'error');
    }
  }

  async function handleAction(action, element) {
    switch (action) {
      case 'close':
        await closeManager();
        break;
      case 'back':
        await backToList();
        break;
      case 'up':
        if (state.path) await navigate(parentPath(state.path));
        break;
      case 'navigate':
        await navigate(element.dataset.path || '');
        break;
      case 'refresh':
        await loadList();
        break;
      case 'open-entry': {
        const entry = state.entries[Number(element.dataset.index)];
        await openEntry(entry);
        break;
      }
      case 'delete-entry': {
        const entry = state.entries[Number(element.dataset.index)];
        await deleteEntry(entry, element);
        break;
      }
      case 'new-file': {
        if (state.readOnly) return;
        const name = await promptEntryName({
          title: '新建文件',
          label: '文件名',
          confirmText: '创建',
          placeholder: '例如 config.json',
        });
        if (name) await createFile(name);
        break;
      }
      case 'new-dir': {
        if (state.readOnly) return;
        const name = await promptEntryName({
          title: '新建文件夹',
          label: '文件夹名称',
          confirmText: '创建',
          placeholder: '例如 logs',
        });
        if (name) await createDirectory(name);
        break;
      }
      case 'save':
        await saveFile(element);
        break;
      case 'reload-file':
        if (state.file?.path) await openFile(state.file.path);
        break;
      case 'download':
        await downloadCurrentFile(element);
        break;
      default:
        break;
    }
  }

  modal.body.addEventListener('click', async (event) => {
    const actionElement = event.target.closest('[data-fm-action]');
    if (actionElement) {
      event.preventDefault();
      await handleAction(actionElement.dataset.fmAction, actionElement);
      return;
    }

    const row = event.target.closest('tr[data-fm-entry]');
    if (row && state.view === 'list') {
      const entry = state.entries[Number(row.dataset.fmEntry)];
      await openEntry(entry);
    }
  });

  modal.body.addEventListener('input', (event) => {
    if (event.target.matches('#fm-editor') && state.file?.editable) {
      state.file.content = event.target.value;
      updateEditorIndicators();
    }
  });

  document.addEventListener('keydown', onDocumentKeydown, true);

  render();
  loadList();
}
