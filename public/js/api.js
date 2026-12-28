/* 与 DockDeck 后端交互的 API 封装 */

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const REQUEST_MARKER = { 'X-Requested-With': 'DockDeck' };

async function request(path, options = {}) {
  const { method = 'GET', body, signal } = options;
  const response = await fetch(path, {
    method,
    headers: body !== undefined ? { ...REQUEST_MARKER, ...JSON_HEADERS } : REQUEST_MARKER,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
    cache: 'no-store',
  });

  if (response.status === 204) return null;

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const message =
      (data && typeof data === 'object' && data.error) ||
      (typeof data === 'string' && data) ||
      `请求失败（HTTP ${response.status}）`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return data;
}

function withQuery(path, query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

export const api = {
  health: () => request('/api/health'),
  overview: () => request('/api/overview'),
  stats: () => request('/api/stats'),
  metrics: () => request('/api/metrics'),
  events: (minutes = 30) => request(withQuery('/api/events', { minutes })),

  containers: () => request('/api/containers'),
  container: (id) => request(`/api/containers/${encodeURIComponent(id)}`),
  containerStats: (id) => request(`/api/containers/${encodeURIComponent(id)}/stats`),
  containerLogs: (id, tail = 300) =>
    request(withQuery(`/api/containers/${encodeURIComponent(id)}/logs`, { tail })),
  containerAction: (id, action) =>
    request(`/api/containers/${encodeURIComponent(id)}/${encodeURIComponent(action)}`, {
      method: 'POST',
      body: {},
    }),
  containerExec: (id, cmd) =>
    request(`/api/containers/${encodeURIComponent(id)}/exec`, {
      method: 'POST',
      body: { cmd },
    }),
  createContainer: (payload) =>
    request('/api/containers', { method: 'POST', body: payload }),
  removeContainer: (id, { force = true, volumes = false } = {}) =>
    request(
      withQuery(`/api/containers/${encodeURIComponent(id)}`, {
        force: force ? 1 : 0,
        v: volumes ? 1 : 0,
      }),
      { method: 'DELETE' },
    ),

  images: () => request('/api/images'),
  imageDetail: (id) => request(`/api/images/${encodeURIComponent(id)}`),
  removeImage: (id, { force = false } = {}) =>
    request(withQuery(`/api/images/${encodeURIComponent(id)}`, { force: force ? 1 : 0 }), {
      method: 'DELETE',
    }),

  volumes: () => request('/api/volumes'),
  createVolume: (payload) => request('/api/volumes', { method: 'POST', body: payload }),
  removeVolume: (name, { force = false } = {}) =>
    request(withQuery(`/api/volumes/${encodeURIComponent(name)}`, { force: force ? 1 : 0 }), {
      method: 'DELETE',
    }),

  networks: () => request('/api/networks'),
  createNetwork: (payload) => request('/api/networks', { method: 'POST', body: payload }),
  removeNetwork: (id) =>
    request(`/api/networks/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  volumeFiles: (containerId, { mount, path = '' }) =>
    request(
      withQuery(`/api/containers/${encodeURIComponent(containerId)}/files`, {
        mount,
        path,
      }),
    ),
  volumeFile: (containerId, { mount, path }) =>
    request(
      withQuery(`/api/containers/${encodeURIComponent(containerId)}/files/content`, {
        mount,
        path,
      }),
    ),
  writeVolumeFile: (containerId, payload) =>
    request(`/api/containers/${encodeURIComponent(containerId)}/files/content`, {
      method: 'PUT',
      body: payload,
    }),
  createVolumeDir: (containerId, payload) =>
    request(`/api/containers/${encodeURIComponent(containerId)}/files/mkdir`, {
      method: 'POST',
      body: payload,
    }),
  deleteVolumePath: (containerId, { mount, path }) =>
    request(
      withQuery(`/api/containers/${encodeURIComponent(containerId)}/files`, {
        mount,
        path,
      }),
      { method: 'DELETE' },
    ),
  volumeFileDownloadUrl: (containerId, { mount, path }) =>
    withQuery(`/api/containers/${encodeURIComponent(containerId)}/files/download`, {
      mount,
      path,
    }),

  prune: (type, { all = false } = {}) =>
    request(withQuery(`/api/prune/${encodeURIComponent(type)}`, { all: all ? 1 : 0 }), {
      method: 'POST',
      body: {},
    }),
};

export function logsStreamUrl(id, tail = 0) {
  return withQuery(`/api/containers/${encodeURIComponent(id)}/logs/stream`, { tail });
}

/**
 * 拉取镜像并逐行消费 Docker 的进度事件。
 */
export async function pullImage(name, { onEvent, signal } = {}) {
  const response = await fetch(withQuery('/api/images/pull', { name }), {
    method: 'POST',
    headers: REQUEST_MARKER,
    signal,
    cache: 'no-store',
  });

  if (!response.ok) {
    let message = `拉取失败（HTTP ${response.status}）`;
    try {
      const data = JSON.parse(await response.text());
      if (data?.error) message = data.error;
    } catch {
      /* 保持默认信息 */
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  if (!response.body) throw new Error('浏览器不支持流式响应');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const consumeLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return;
    }
    onEvent?.(event);
    if (event.error) throw new Error(event.error);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex;
      while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        consumeLine(line);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeLine(buffer);
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* 忽略 */
    }
  }
}
