#!/usr/bin/env node
/**
 * DockDeck — 零依赖 Docker 可视化控制台
 *
 * 后端只使用 Node.js 内置模块，直接通过 Docker Engine API 与 Docker 通信。
 * 默认监听 127.0.0.1，请勿在未加防护的情况下暴露到公网。
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 8090;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY_BYTES = 1024 * 1024;
const STATS_CACHE_MS = 4000;
const SSE_HEARTBEAT_MS = 15000;
const EVENT_BUFFER_LIMIT = 200;
const METRICS_CACHE_MS = 1500;
const METRICS_CONCURRENCY = 48;
const STATS_HISTORY_LIMIT = 1000;
const MAX_TEXT_FILE_BYTES = 1024 * 1024;
const MAX_FILE_WRITE_BODY_BYTES = 4 * 1024 * 1024;
const MAX_DIRECTORY_ENTRIES = 2000;

const EVENT_ACTIONS = new Set([
  'start',
  'stop',
  'restart',
  'die',
  'kill',
  'create',
  'destroy',
  'pause',
  'unpause',
  'rename',
  'update',
  'oom',
  'pull',
  'delete',
  'tag',
  'untag',
  'connect',
  'disconnect',
  'prune',
]);

const EVENT_FILTERS = {
  type: ['container', 'image', 'network', 'volume'],
  event: [...EVENT_ACTIONS],
};

const eventBuffer = [];
let eventStream = null;
let eventRetryTimer = null;
let eventCollectorStopped = false;

/* -------------------------------------------------------------------------- */
/* Docker 连接目标                                                             */
/* -------------------------------------------------------------------------- */

function resolveDockerTarget() {
  const dockerHost = process.env.DOCKER_HOST;
  if (dockerHost) {
    if (dockerHost.startsWith('unix://')) {
      return { socketPath: dockerHost.slice('unix://'.length) };
    }
    if (dockerHost.startsWith('tcp://') || dockerHost.startsWith('http://')) {
      const url = new URL(dockerHost.replace(/^tcp:/, 'http:'));
      return {
        host: url.hostname,
        port: Number(url.port) || 2375,
      };
    }
    return { socketPath: dockerHost };
  }
  return { socketPath: process.env.DOCKER_SOCKET || '/var/run/docker.sock' };
}

const dockerTarget = resolveDockerTarget();
const dockerTargetLabel = dockerTarget.socketPath
  ? dockerTarget.socketPath
  : `${dockerTarget.host}:${dockerTarget.port}`;

/* -------------------------------------------------------------------------- */
/* 基础工具                                                                    */
/* -------------------------------------------------------------------------- */

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw httpError('路径参数无效', 400);
  }
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function countBy(items, keyFn) {
  const result = {};
  for (const item of items) {
    const key = keyFn(item) || 'unknown';
    result[key] = (result[key] || 0) + 1;
  }
  return result;
}

function shortId(id, length = 12) {
  const text = String(id || '').replace(/^sha256:/, '');
  return text.slice(0, length);
}

function readAll(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

async function readJsonBody(req, limit = MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError('请求体过大', 413);
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError('请求体不是有效的 JSON', 400);
  }
}

/* -------------------------------------------------------------------------- */
/* Docker Engine API 客户端                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 发起一次 Docker Engine API 请求。
 * @param {string} method HTTP 方法
 * @param {string} apiPath 例如 /containers/json?all=1
 * @param {object} options body / headers / stream / binary / signal / timeoutMs
 */
function dockerRequest(method, apiPath, options = {}) {
  const { body, headers = {}, stream = false, binary = false, signal, timeoutMs } = options;

  return new Promise((resolve, reject) => {
    let payload;
    if (body !== undefined) {
      payload = Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body);
    }

    const requestHeaders = { ...headers };
    if (payload !== undefined) {
      requestHeaders['Content-Type'] = 'application/json';
      requestHeaders['Content-Length'] = Buffer.byteLength(payload);
    } else if (!['GET', 'HEAD', 'DELETE'].includes(method)) {
      requestHeaders['Content-Length'] = 0;
    }

    const requestOptions = {
      ...dockerTarget,
      method,
      path: apiPath,
      headers: requestHeaders,
    };
    if (signal) requestOptions.signal = signal;
    if (timeoutMs) requestOptions.signal = requestOptions.signal || AbortSignal.timeout(timeoutMs);

    const req = http.request(requestOptions, (res) => {
      if (res.statusCode >= 400) {
        readAll(res)
          .then((buffer) => {
            let message = buffer.toString('utf8');
            try {
              const parsed = JSON.parse(message);
              if (parsed && parsed.message) message = parsed.message;
            } catch {
              /* 保留原始消息 */
            }
            const error = new Error(message || `Docker API 返回 ${res.statusCode}`);
            error.status = res.statusCode;
            reject(error);
          })
          .catch(reject);
        return;
      }

      if (stream) {
        resolve(res);
        return;
      }

      readAll(res)
        .then((buffer) => {
          if (binary) {
            resolve(buffer);
            return;
          }
          const text = buffer.toString('utf8');
          if (!text) {
            resolve(null);
            return;
          }
          const contentType = String(res.headers['content-type'] || '');
          if (contentType.includes('json')) {
            try {
              resolve(JSON.parse(text));
              return;
            } catch {
              /* 继续按文本返回 */
            }
          }
          resolve(text);
        })
        .catch(reject);
    });

    req.on('error', (error) => {
      if (error.name === 'AbortError') {
        const timeoutError = new Error('Docker 请求超时');
        timeoutError.status = 504;
        reject(timeoutError);
        return;
      }
      if (error.name === 'TimeoutError') {
        const timeoutError = new Error('Docker 请求超时');
        timeoutError.status = 504;
        reject(timeoutError);
        return;
      }
      if (['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EACCES', 'EPERM'].includes(error.code)) {
        const message =
          error.code === 'EACCES' || error.code === 'EPERM'
            ? '没有访问 Docker Socket 的权限'
            : '无法连接 Docker 引擎';
        const connectionError = new Error(`${message}（${error.code}）`);
        connectionError.status = 503;
        reject(connectionError);
        return;
      }
      reject(error);
    });

    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function dockerJSON(method, apiPath, body, options = {}) {
  return dockerRequest(method, apiPath, { ...options, body });
}

/* -------------------------------------------------------------------------- */
/* 日志流：Docker 多路复用帧解码                                                */
/* -------------------------------------------------------------------------- */

function createLogDemuxer(onText) {
  let buffer = Buffer.alloc(0);
  let mode = null; // 'multiplex' | 'raw'
  const decoder = new TextDecoder('utf-8');

  return {
    push(chunk) {
      buffer = buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([buffer, chunk]);

      if (mode === null) {
        if (buffer.length < 8) return;
        const first = buffer[0];
        const plausibleHeader =
          first <= 2 &&
          buffer[1] === 0 &&
          buffer[2] === 0 &&
          buffer[3] === 0 &&
          buffer.readUInt32BE(4) <= 64 * 1024 * 1024;
        mode = plausibleHeader ? 'multiplex' : 'raw';
      }

      if (mode === 'raw') {
        const text = decoder.decode(buffer, { stream: true });
        buffer = Buffer.alloc(0);
        if (text) onText(text);
        return;
      }

      while (buffer.length >= 8) {
        const size = buffer.readUInt32BE(4);
        if (size > 64 * 1024 * 1024) {
          // 异常帧：回退为原始文本，避免卡死
          mode = 'raw';
          const text = decoder.decode(buffer, { stream: true });
          buffer = Buffer.alloc(0);
          if (text) onText(text);
          return;
        }
        if (buffer.length < 8 + size) break;
        const payload = buffer.subarray(8, 8 + size);
        buffer = buffer.subarray(8 + size);
        const text = decoder.decode(payload, { stream: true });
        if (text) onText(text);
      }
    },
    flush() {
      const rest = decoder.decode();
      if (rest) onText(rest);
    },
  };
}

function demuxBuffer(buffer) {
  if (!buffer || buffer.length === 0) return '';
  let output = '';
  const demuxer = createLogDemuxer((text) => {
    output += text;
  });
  demuxer.push(buffer);
  demuxer.flush();
  return output;
}

/* -------------------------------------------------------------------------- */
/* Docker 数据整形                                                             */
/* -------------------------------------------------------------------------- */

function calculateMemory(memoryStats = {}) {
  const stats = memoryStats.stats || {};
  const rawUsage = Number(memoryStats.usage) || 0;
  let usage = rawUsage;
  if (typeof stats.total_inactive_file === 'number' && stats.total_inactive_file < rawUsage) {
    usage = rawUsage - stats.total_inactive_file;
  } else if (typeof stats.inactive_file === 'number' && stats.inactive_file < rawUsage) {
    usage = rawUsage - stats.inactive_file;
  }
  return {
    usage: Math.max(0, usage),
    limit: Number(memoryStats.limit) || 0,
  };
}

function calculateCpu(stats = {}) {
  const cpu = stats.cpu_stats || {};
  const preCpu = stats.precpu_stats || {};
  const cpuDelta =
    Number(cpu.cpu_usage?.total_usage || 0) - Number(preCpu.cpu_usage?.total_usage || 0);
  const systemDelta =
    Number(cpu.system_cpu_usage || 0) - Number(preCpu.system_cpu_usage || 0);
  const onlineCpus =
    Number(cpu.online_cpus) || (Array.isArray(cpu.cpu_usage?.percpu_usage) ? cpu.cpu_usage.percpu_usage.length : 0) || 1;
  if (systemDelta > 0 && cpuDelta > 0) {
    return (cpuDelta / systemDelta) * onlineCpus * 100;
  }
  return 0;
}

function summarizeStorage(df = {}) {
  const sum = (items, selector) =>
    (items || []).reduce((total, item) => total + (Number(selector(item)) || 0), 0);

  const storage = {
    images: Number(df.LayersSize) || 0,
    containers: sum(df.Containers, (container) => container.SizeRw),
    volumes: sum(df.Volumes, (volume) => volume.UsageData?.Size),
    buildCache: sum(df.BuildCache, (entry) => entry.Size),
  };
  storage.total = storage.images + storage.containers + storage.volumes + storage.buildCache;
  return storage;
}

function pickInfo(info = {}) {
  return {
    name: info.Name || 'docker',
    serverVersion: info.ServerVersion || '',
    operatingSystem: info.OperatingSystem || '',
    osType: info.OSType || '',
    architecture: info.Architecture || '',
    ncpu: info.NCPU || 0,
    memTotal: info.MemTotal || 0,
    driver: info.Driver || '',
    cgroupVersion: info.CgroupVersion || '',
    kernelVersion: info.KernelVersion || '',
    dockerRootDir: info.DockerRootDir || '',
    isolation: info.Isolation || '',
    loggingDriver: info.LoggingDriver || '',
    warnings: Array.isArray(info.Warnings) ? info.Warnings : [],
  };
}

function pickVersion(version = {}) {
  return {
    version: version.Version || '',
    apiVersion: version.ApiVersion || '',
    minApiVersion: version.MinAPIVersion || '',
    os: version.Os || '',
    arch: version.Arch || '',
    goVersion: version.GoVersion || '',
    gitCommit: version.GitCommit || '',
    buildTime: version.BuildTime || '',
  };
}

/* -------------------------------------------------------------------------- */
/* 请求参数解析：创建容器                                                       */
/* -------------------------------------------------------------------------- */

function shellSplit(input) {
  const tokens = [];
  let current = '';
  let quote = null;
  let escaped = false;

  for (const char of String(input)) {
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }
  if (quote) throw httpError('启动命令中的引号未闭合', 400);
  if (current) tokens.push(current);
  return tokens;
}

function parseEnvText(text) {
  const env = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index <= 0) throw httpError(`环境变量格式应为 KEY=VALUE：${line}`, 400);
    env.push(line);
  }
  return env;
}

function parsePortsText(text) {
  const exposedPorts = {};
  const portBindings = {};

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    let spec = line;
    let protocol = 'tcp';
    const slash = spec.lastIndexOf('/');
    if (slash > 0) {
      protocol = spec.slice(slash + 1).toLowerCase();
      spec = spec.slice(0, slash);
    }
    if (!['tcp', 'udp', 'sctp'].includes(protocol)) {
      throw httpError(`端口协议无效：${line}`, 400);
    }

    let hostIp = '';
    let hostPort = '';
    let containerPort;

    if (spec.startsWith('[')) {
      const match = spec.match(/^\[([^\]]+)\]:(\d*):(\d+)$/);
      if (!match) throw httpError(`端口映射格式无效：${line}`, 400);
      hostIp = match[1];
      hostPort = match[2];
      containerPort = match[3];
    } else {
      const parts = spec.split(':');
      if (parts.length === 1) {
        containerPort = parts[0];
      } else if (parts.length === 2) {
        [hostPort, containerPort] = parts;
      } else if (parts.length === 3) {
        [hostIp, hostPort, containerPort] = parts;
      } else {
        throw httpError(`端口映射格式无效：${line}`, 400);
      }
    }

    const containerNumber = Number(containerPort);
    if (!Number.isInteger(containerNumber) || containerNumber < 1 || containerNumber > 65535) {
      throw httpError(`容器端口无效：${line}`, 400);
    }
    if (hostPort !== '') {
      const hostNumber = Number(hostPort);
      if (!Number.isInteger(hostNumber) || hostNumber < 1 || hostNumber > 65535) {
        throw httpError(`宿主机端口无效：${line}`, 400);
      }
    }

    const key = `${containerNumber}/${protocol}`;
    exposedPorts[key] = {};
    if (spec.split(':').length >= 2 || spec.startsWith('[')) {
      portBindings[key] = portBindings[key] || [];
      portBindings[key].push({
        ...(hostIp ? { HostIp: hostIp } : {}),
        HostPort: hostPort === '' ? '' : String(hostPort),
      });
    }
  }

  return { exposedPorts, portBindings };
}

function parseBindsText(text) {
  const binds = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(':');
    if (parts.length < 2) {
      throw httpError(`数据卷格式应为 源:目标[:ro]：${line}`, 400);
    }
    const source = parts[0].trim();
    const destination = parts[1].trim();
    const mode = parts.slice(2).join(':').trim();
    if (!source || !destination) {
      throw httpError(`数据卷格式应为 源:目标[:ro]：${line}`, 400);
    }
    if (source.startsWith('.') || source.startsWith('~')) {
      throw httpError('宿主机路径请使用绝对路径，或使用命名卷', 400);
    }
    if (!destination.startsWith('/')) {
      throw httpError(`容器内路径必须为绝对路径：${line}`, 400);
    }
    binds.push(`${source}:${destination}${mode ? `:${mode}` : ''}`);
  }
  return binds;
}

/* -------------------------------------------------------------------------- */
/* Docker 业务操作                                                             */
/* -------------------------------------------------------------------------- */

async function getHealth() {
  const [version, containers, images, volumes, networks] = await Promise.all([
    dockerJSON('GET', '/version'),
    dockerJSON('GET', '/containers/json?all=1'),
    dockerJSON('GET', '/images/json'),
    dockerJSON('GET', '/volumes'),
    dockerJSON('GET', '/networks'),
  ]);

  return {
    ok: true,
    version: version.Version || '',
    apiVersion: version.ApiVersion || '',
    counts: {
      containers: {
        total: containers.length,
        byState: countBy(containers, (container) => container.State),
      },
      images: images.length,
      volumes: (volumes.Volumes || []).length,
      networks: networks.length,
    },
    checkedAt: Date.now(),
  };
}

async function getOverview() {
  const [info, version, containers, images, volumes, networks, df] = await Promise.all([
    dockerJSON('GET', '/info'),
    dockerJSON('GET', '/version'),
    dockerJSON('GET', '/containers/json?all=1'),
    dockerJSON('GET', '/images/json'),
    dockerJSON('GET', '/volumes'),
    dockerJSON('GET', '/networks'),
    dockerJSON('GET', '/system/df'),
  ]);

  const states = countBy(containers, (container) => container.State);
  const volumeList = volumes.Volumes || [];
  const activeNetworks = new Set(
    containers.flatMap((container) => Object.keys(container.NetworkSettings?.Networks || {})),
  ).size;

  return {
    info: pickInfo(info),
    version: pickVersion(version),
    states,
    counts: {
      containers: containers.length,
      images: images.length,
      volumes: volumeList.length,
      networks: networks.length,
      activeNetworks,
    },
    storage: summarizeStorage(df),
  };
}

const statsCache = { at: 0, data: [] };
const metricsCache = { at: 0, data: null };
let metricsPromise = null;
const statsCounterHistory = new Map();

async function getStats() {
  if (Date.now() - statsCache.at < STATS_CACHE_MS) return statsCache.data;

  const containers = await dockerJSON('GET', '/containers/json?all=0');
  const results = new Array(containers.length);
  let cursor = 0;

  async function worker() {
    while (cursor < containers.length) {
      const index = cursor;
      cursor += 1;
      const container = containers[index];
      const name = (container.Names?.[0] || shortId(container.Id)).replace(/^\//, '');
      try {
        const stats = await dockerJSON(
          'GET',
          `/containers/${encodeURIComponent(container.Id)}/stats?stream=false&one-shot=true`,
        );
        const memory = calculateMemory(stats.memory_stats);
        results[index] = {
          id: container.Id,
          name,
          memoryUsage: memory.usage,
          memoryLimit: memory.limit,
          memoryPercent: memory.limit > 0 ? (memory.usage / memory.limit) * 100 : 0,
        };
      } catch {
        results[index] = {
          id: container.Id,
          name,
          memoryUsage: 0,
          memoryLimit: 0,
          memoryPercent: 0,
          unavailable: true,
        };
      }
    }
  }

  const workerCount = Math.min(8, Math.max(1, containers.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  statsCache.at = Date.now();
  statsCache.data = results;
  return results;
}

function extractNetworkStats(networks) {
  let rxBytes = 0;
  let txBytes = 0;
  let rxPackets = 0;
  let txPackets = 0;
  for (const network of Object.values(networks || {})) {
    rxBytes += Number(network?.rx_bytes) || 0;
    txBytes += Number(network?.tx_bytes) || 0;
    rxPackets += Number(network?.rx_packets) || 0;
    txPackets += Number(network?.tx_packets) || 0;
  }
  return { rxBytes, txBytes, rxPackets, txPackets };
}

function extractBlockIoStats(blkioStats) {
  let readBytes = 0;
  let writeBytes = 0;
  for (const entry of blkioStats?.io_service_bytes_recursive || []) {
    const operation = String(entry.op || '').toLowerCase();
    const value = Number(entry.value) || 0;
    if (operation === 'read') readBytes += value;
    else if (operation === 'write') writeBytes += value;
  }
  return { readBytes, writeBytes };
}

/**
 * 由相邻两次 stats 采样计算网络与块设备 I/O 速率。
 * Docker 的 stats 接口返回的是累计值，前端需要“当前使用情况”时使用速率。
 */
function updateStatsRates(id, snapshot) {
  const previous = statsCounterHistory.get(id);
  let rates = null;

  if (previous) {
    const seconds = (snapshot.at - previous.at) / 1000;
    if (seconds > 0.05) {
      const rate = (current, before) => {
        const delta = current - before;
        return delta > 0 ? delta / seconds : 0;
      };
      rates = {
        networkRxBytesPerSec: rate(snapshot.networkRx, previous.networkRx),
        networkTxBytesPerSec: rate(snapshot.networkTx, previous.networkTx),
        blockReadBytesPerSec: rate(snapshot.blockRead, previous.blockRead),
        blockWriteBytesPerSec: rate(snapshot.blockWrite, previous.blockWrite),
        windowSeconds: seconds,
      };
    }
  }

  statsCounterHistory.set(id, snapshot);
  if (statsCounterHistory.size > STATS_HISTORY_LIMIT) {
    const cutoff = snapshot.at - 60 * 60 * 1000;
    for (const [key, value] of statsCounterHistory) {
      if (value.at < cutoff) statsCounterHistory.delete(key);
    }
    while (statsCounterHistory.size > STATS_HISTORY_LIMIT) {
      statsCounterHistory.delete(statsCounterHistory.keys().next().value);
    }
  }

  return rates;
}

async function getContainerStats(id) {
  const encoded = encodeURIComponent(id);
  const stats = await dockerJSON(
    'GET',
    `/containers/${encoded}/stats?stream=false`,
    undefined,
    { timeoutMs: 10000 },
  );
  const sampledAt = Date.now();
  const memory = calculateMemory(stats.memory_stats);
  const pids = Number(stats.pids_stats?.current);
  const network = extractNetworkStats(stats.networks);
  const blockIo = extractBlockIoStats(stats.blkio_stats);
  const rates = updateStatsRates(id, {
    at: sampledAt,
    networkRx: network.rxBytes,
    networkTx: network.txBytes,
    blockRead: blockIo.readBytes,
    blockWrite: blockIo.writeBytes,
  });

  return {
    cpuPercent: calculateCpu(stats),
    memoryUsage: memory.usage,
    memoryLimit: memory.limit,
    memoryPercent: memory.limit > 0 ? (memory.usage / memory.limit) * 100 : 0,
    pids: Number.isFinite(pids) ? pids : null,
    network,
    blockIo,
    rates,
    sampledAt,
  };
}

async function collectMetrics() {
  const containers = await dockerJSON('GET', '/containers/json?all=0');
  const results = new Array(containers.length);
  let cursor = 0;

  async function worker() {
    while (cursor < containers.length) {
      const index = cursor;
      cursor += 1;
      const container = containers[index];
      const name = (container.Names?.[0] || shortId(container.Id)).replace(/^\//, '');
      const state = container.State || 'running';
      try {
        const stats = await getContainerStats(container.Id);
        results[index] = {
          id: container.Id,
          name,
          state,
          ...stats,
        };
      } catch {
        results[index] = {
          id: container.Id,
          name,
          state,
          unavailable: true,
        };
      }
    }
  }

  const workerCount = Math.min(METRICS_CONCURRENCY, Math.max(1, containers.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { containers: results, sampledAt: Date.now() };
}

async function getMetrics() {
  if (metricsCache.data && Date.now() - metricsCache.at < METRICS_CACHE_MS) {
    return metricsCache.data;
  }
  if (metricsPromise) return metricsPromise;

  metricsPromise = collectMetrics()
    .then((data) => {
      metricsCache.at = Date.now();
      metricsCache.data = data;
      return data;
    })
    .finally(() => {
      metricsPromise = null;
    });
  return metricsPromise;
}

function invalidateMetricsCache() {
  metricsCache.at = 0;
}

function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const action = String(raw.Action || '');
  if (!EVENT_ACTIONS.has(action)) return null;
  const attributes = raw.Actor?.Attributes || {};
  const actorId = raw.Actor?.ID || '';
  const name =
    attributes.name ||
    attributes.image ||
    attributes.container ||
    attributes.volume ||
    attributes.network ||
    (actorId ? shortId(actorId) : '—');
  const time =
    Number(raw.time ?? raw.Time ?? 0) ||
    Math.floor(Number(raw.timeNano ?? raw.TimeNano ?? 0) / 1e9);
  return {
    type: raw.Type || 'unknown',
    action,
    name,
    id: actorId,
    time,
  };
}

function pushEvent(event) {
  if (!event) return;
  eventBuffer.push(event);
  if (eventBuffer.length > EVENT_BUFFER_LIMIT) {
    eventBuffer.splice(0, eventBuffer.length - EVENT_BUFFER_LIMIT);
  }
}

/**
 * 启动时从 Docker 的事件缓冲中读取最近 30 分钟，作为初始数据。
 * Docker 的缓冲在高频事件下会被挤压，因此后续依赖后台的常驻事件流。
 */
async function seedEvents() {
  const until = Math.floor(Date.now() / 1000);
  const since = until - 30 * 60;
  const query = new URLSearchParams({
    since: String(since),
    until: String(until),
    filters: JSON.stringify(EVENT_FILTERS),
  });
  const buffer = await dockerRequest('GET', `/events?${query.toString()}`, {
    binary: true,
    timeoutMs: 8000,
  });

  for (const line of buffer.toString('utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      pushEvent(normalizeEvent(JSON.parse(trimmed)));
    } catch {
      /* 忽略不完整的事件行 */
    }
  }
}

async function startEventCollector() {
  if (eventStream || eventCollectorStopped) return;

  let upstream;
  try {
    const query = new URLSearchParams({ filters: JSON.stringify(EVENT_FILTERS) });
    upstream = await dockerRequest('GET', `/events?${query.toString()}`, { stream: true });
  } catch {
    scheduleEventReconnect();
    return;
  }

  eventStream = upstream;
  const decoder = new TextDecoder('utf-8');
  let textBuffer = '';
  let closed = false;

  const handleClose = () => {
    if (closed) return;
    closed = true;
    if (eventStream === upstream) eventStream = null;
    if (!eventCollectorStopped) scheduleEventReconnect();
  };

  upstream.on('data', (chunk) => {
    textBuffer += decoder.decode(chunk, { stream: true });
    let newlineIndex;
    while ((newlineIndex = textBuffer.indexOf('\n')) >= 0) {
      const line = textBuffer.slice(0, newlineIndex).trim();
      textBuffer = textBuffer.slice(newlineIndex + 1);
      if (!line) continue;
      try {
        pushEvent(normalizeEvent(JSON.parse(line)));
      } catch {
        /* 忽略不完整的事件行 */
      }
    }
  });
  upstream.on('end', handleClose);
  upstream.on('error', handleClose);
  upstream.on('close', handleClose);
}

function scheduleEventReconnect() {
  if (eventCollectorStopped || eventRetryTimer) return;
  eventRetryTimer = setTimeout(() => {
    eventRetryTimer = null;
    startEventCollector();
  }, 3000);
  eventRetryTimer.unref?.();
}

function stopEventCollector() {
  eventCollectorStopped = true;
  if (eventRetryTimer) {
    clearTimeout(eventRetryTimer);
    eventRetryTimer = null;
  }
  if (eventStream) {
    eventStream.destroy();
    eventStream = null;
  }
}

function getEvents(searchParams) {
  const minutes = clampInt(searchParams.get('minutes'), 1, 1440, 30);
  const cutoff = Date.now() - minutes * 60 * 1000;
  return eventBuffer
    .filter((event) => event.time * 1000 >= cutoff)
    .slice(-12)
    .reverse();
}

async function getContainers() {
  const containers = await dockerJSON('GET', '/containers/json?all=1');
  return containers.map((container) => ({
    ...container,
    Name: (container.Names?.[0] || '').replace(/^\//, ''),
  }));
}

async function createContainer(body) {
  const image = String(body.image || '').trim();
  if (!image) throw httpError('请填写镜像名称', 400);

  const name = String(body.name || '').trim();
  if (name && !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name)) {
    throw httpError('容器名称只能包含字母、数字、_、.、-，且需以字母或数字开头', 400);
  }

  const restartPolicy = String(body.restartPolicy || 'no').trim() || 'no';
  if (!['no', 'on-failure', 'always', 'unless-stopped'].includes(restartPolicy)) {
    throw httpError('无效的重启策略', 400);
  }

  let cmd = [];
  if (Array.isArray(body.cmd)) {
    cmd = body.cmd.map(String);
  } else {
    const rawCmd = String(body.cmd || '').trim();
    if (rawCmd) cmd = shellSplit(rawCmd);
  }

  const env = parseEnvText(body.env);
  const { exposedPorts, portBindings } = parsePortsText(body.ports);
  const binds = parseBindsText(body.volumes);

  const payload = {
    Image: image,
    HostConfig: {
      RestartPolicy: { Name: restartPolicy },
    },
  };
  if (cmd.length) payload.Cmd = cmd;
  if (env.length) payload.Env = env;
  if (Object.keys(exposedPorts).length) payload.ExposedPorts = exposedPorts;
  if (Object.keys(portBindings).length) payload.HostConfig.PortBindings = portBindings;
  if (binds.length) payload.HostConfig.Binds = binds;

  const query = name ? `?name=${encodeURIComponent(name)}` : '';
  const created = await dockerJSON('POST', `/containers/create${query}`, payload);

  let started = false;
  let warning = null;
  if (body.start !== false) {
    try {
      await dockerJSON('POST', `/containers/${encodeURIComponent(created.Id)}/start`);
      started = true;
    } catch (error) {
      warning = `容器已创建，但启动失败：${error.message}`;
    }
  }

  invalidateMetricsCache();
  return {
    id: created.Id,
    name,
    started,
    warning,
    warnings: created.Warnings || [],
  };
}

async function containerAction(id, action) {
  const encoded = encodeURIComponent(id);
  const allowed = ['start', 'stop', 'restart', 'kill', 'pause', 'unpause'];
  if (!allowed.includes(action)) throw httpError('不支持的容器操作', 404);
  const query = action === 'stop' || action === 'restart' ? '?t=10' : '';
  await dockerJSON('POST', `/containers/${encoded}/${action}${query}`);
  invalidateMetricsCache();
  return { ok: true };
}

async function removeContainer(id, searchParams) {
  const force = searchParams.get('force') === '1';
  const volumes = searchParams.get('v') === '1';
  await dockerJSON(
    'DELETE',
    `/containers/${encodeURIComponent(id)}?force=${force ? 1 : 0}&v=${volumes ? 1 : 0}`,
  );
  statsCounterHistory.delete(id);
  invalidateMetricsCache();
  return { ok: true };
}

async function getContainerLogs(id, tail) {
  const encoded = encodeURIComponent(id);
  const buffer = await dockerRequest(
    'GET',
    `/containers/${encoded}/logs?stdout=1&stderr=1&tail=${clampInt(tail, 1, 5000, 300)}&timestamps=1`,
    { binary: true },
  );
  return { logs: demuxBuffer(buffer) };
}

async function execInContainer(id, body) {
  let cmd;
  if (Array.isArray(body.cmd)) {
    cmd = body.cmd.map(String);
  } else if (typeof body.cmd === 'string' && body.cmd.trim()) {
    cmd = ['/bin/sh', '-c', body.cmd];
  } else {
    throw httpError('请输入要执行的命令', 400);
  }

  const created = await dockerJSON('POST', `/containers/${encodeURIComponent(id)}/exec`, {
    AttachStdout: true,
    AttachStderr: true,
    Tty: false,
    Cmd: cmd,
  });

  let outputBuffer;
  try {
    outputBuffer = await dockerRequest(
      'POST',
      `/exec/${encodeURIComponent(created.Id)}/start`,
      {
        body: { Detach: false, Tty: false },
        binary: true,
        timeoutMs: 30000,
      },
    );
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      throw httpError('命令执行超时（30 秒）', 504);
    }
    throw error;
  }

  let exitCode = null;
  try {
    const info = await dockerJSON('GET', `/exec/${encodeURIComponent(created.Id)}/json`);
    exitCode = info?.ExitCode ?? null;
  } catch {
    /* 退出码不是必须的 */
  }

  return { output: demuxBuffer(outputBuffer), exitCode };
}

async function getImages() {
  const [images, containers] = await Promise.all([
    dockerJSON('GET', '/images/json'),
    dockerJSON('GET', '/containers/json?all=1'),
  ]);

  const usedBy = new Map();
  for (const container of containers) {
    const names = (container.Names || []).map((name) => name.replace(/^\//, ''));
    const list = usedBy.get(container.ImageID) || [];
    list.push(...(names.length ? names : [shortId(container.Id)]));
    usedBy.set(container.ImageID, list);
  }

  return images.map((image) => ({
    ...image,
    UsedBy: usedBy.get(image.Id) || [],
  }));
}

async function removeImage(id, searchParams) {
  const force = searchParams.get('force') === '1' ? 1 : 0;
  await dockerJSON('DELETE', `/images/${encodeURIComponent(id)}?force=${force}`);
  return { ok: true };
}

async function handleImagePull(req, res, url) {
  const rawName = String(url.searchParams.get('name') || '').trim();
  if (!rawName) throw httpError('请填写镜像名称', 400);
  if (/[\s"'`;|&$<>]/.test(rawName)) throw httpError('镜像名称包含非法字符', 400);

  let fromImage = rawName;
  let tag = '';
  const atIndex = rawName.indexOf('@');
  if (atIndex > 0) {
    // 直接让 Docker 解析 repo@digest 形式的引用。
    fromImage = rawName;
  } else {
    const lastSlash = rawName.lastIndexOf('/');
    const lastColon = rawName.lastIndexOf(':');
    if (lastColon > lastSlash) {
      fromImage = rawName.slice(0, lastColon);
      tag = rawName.slice(lastColon + 1);
    } else {
      tag = 'latest';
    }
  }

  const query = new URLSearchParams({ fromImage });
  if (tag) query.set('tag', tag);

  const upstream = await dockerRequest('POST', `/images/create?${query.toString()}`, {
    stream: true,
  });

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  res.flushHeaders?.();

  let finished = false;
  const finish = () => {
    finished = true;
    try {
      if (!res.writableEnded) res.end();
    } catch {
      /* 连接可能已经断开 */
    }
  };

  upstream.on('data', (chunk) => {
    if (finished || res.writableEnded) return;
    res.write(chunk);
  });
  upstream.on('end', finish);
  upstream.on('error', (error) => {
    if (finished) return;
    if (!res.writableEnded) {
      res.write(`${JSON.stringify({ error: error.message || '拉取中断' })}\n`);
    }
    finish();
  });
  res.on('close', () => {
    if (!finished) {
      finished = true;
      upstream.destroy();
    }
  });
  req.on('aborted', () => {
    if (!finished) {
      finished = true;
      upstream.destroy();
    }
  });
}

async function getVolumes() {
  const [volumesResponse, containers, df] = await Promise.all([
    dockerJSON('GET', '/volumes'),
    dockerJSON('GET', '/containers/json?all=1'),
    dockerJSON('GET', '/system/df').catch(() => null),
  ]);

  const usedBy = new Map();
  for (const container of containers) {
    const containerName = (container.Names?.[0] || shortId(container.Id)).replace(/^\//, '');
    for (const mount of container.Mounts || []) {
      if (mount.Type !== 'volume' || !mount.Name) continue;
      const list = usedBy.get(mount.Name) || [];
      list.push(containerName);
      usedBy.set(mount.Name, list);
    }
  }

  const usage = new Map();
  for (const volume of df?.Volumes || []) {
    usage.set(volume.Name, {
      size: Number(volume.UsageData?.Size) || 0,
      refs: Number(volume.UsageData?.RefCount) || 0,
    });
  }

  return (volumesResponse.Volumes || []).map((volume) => ({
    ...volume,
    UsedBy: usedBy.get(volume.Name) || [],
    Size: usage.has(volume.Name) ? usage.get(volume.Name).size : null,
    RefCount: usage.has(volume.Name) ? usage.get(volume.Name).refs : null,
  }));
}

async function createVolume(body) {
  const name = String(body.name || '').trim();
  if (!name) throw httpError('请填写数据卷名称', 400);
  const driver = String(body.driver || 'local').trim() || 'local';
  const volume = await dockerJSON('POST', '/volumes/create', { Name: name, Driver: driver });
  return volume;
}

async function removeVolume(name, searchParams) {
  const force = searchParams.get('force') === '1' ? 1 : 0;
  await dockerJSON('DELETE', `/volumes/${encodeURIComponent(name)}?force=${force}`);
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* 容器数据卷文件管理                                                          */
/* -------------------------------------------------------------------------- */

function mapFsError(error) {
  if (error?.status) return error;
  const code = error?.code;
  if (code === 'ENOENT') return httpError('文件或目录不存在', 404);
  if (code === 'EACCES' || code === 'EPERM') return httpError('没有权限访问该文件', 403);
  if (code === 'EEXIST') return httpError('目标已存在', 409);
  if (code === 'ENOTDIR' || code === 'EISDIR') return httpError('路径类型不匹配', 400);
  if (code === 'ENAMETOOLONG') return httpError('文件名过长', 400);
  if (code === 'ENOSPC') return httpError('磁盘空间不足', 507);
  return httpError(error?.message || '文件操作失败', 500);
}

function normalizeVolumePath(input) {
  const raw = String(input ?? '');
  if (raw.includes('\0')) throw httpError('路径包含非法字符', 400);
  if (raw.includes('\\')) throw httpError('路径格式无效', 400);
  if (raw.startsWith('/')) throw httpError('路径必须是相对路径', 400);
  const segments = raw.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw httpError('路径不允许包含 . 或 ..', 400);
  }
  return segments;
}

/**
 * 解析容器上的挂载点。只接受 Inspect 结果中真实存在的 volume / bind 类型挂载，
 * 而不是客户端直接传入的宿主机路径，避免任意路径读取。
 */
async function getVolumeAccess(containerId, mountDestination) {
  const destination = String(mountDestination || '');
  if (!destination.startsWith('/')) throw httpError('缺少挂载路径', 400);
  const wanted = path.posix.normalize(destination);
  const inspect = await dockerJSON('GET', `/containers/${encodeURIComponent(containerId)}/json`);
  const mount = (inspect.Mounts || []).find(
    (item) =>
      (item.Type === 'volume' || item.Type === 'bind') &&
      path.posix.normalize(item.Destination || '') === wanted,
  );
  if (!mount) throw httpError('该挂载点不是此容器的数据卷或绑定挂载', 404);
  if (!mount.Source) throw httpError('该挂载点没有可访问的宿主路径', 400);

  let root;
  let info;
  try {
    root = await fsp.realpath(mount.Source);
    info = await fsp.stat(root);
  } catch {
    throw httpError(
      '无法访问挂载源目录。请确认 DockDeck 能访问宿主机上的数据卷或绑定挂载路径（容器部署时需挂载对应目录）',
      503,
    );
  }
  if (!info.isDirectory()) {
    throw httpError('只能管理目录类型的数据卷或绑定挂载', 400);
  }

  return {
    inspect,
    mount,
    root,
    readOnly: mount.RW === false,
  };
}

function volumeCandidate(root, segments) {
  const candidate = segments.length ? path.join(root, ...segments) : root;
  if (candidate !== root && !candidate.startsWith(root + path.sep)) {
    throw httpError('路径越界', 403);
  }
  return candidate;
}

async function volumeRealPath(root, candidate) {
  let real;
  try {
    real = await fsp.realpath(candidate);
  } catch (error) {
    throw mapFsError(error);
  }
  if (real !== root && !real.startsWith(root + path.sep)) {
    throw httpError('路径越界', 403);
  }
  return real;
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  const workerCount = Math.min(limit, Math.max(1, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function listVolumeFiles(containerId, searchParams) {
  const access = await getVolumeAccess(containerId, searchParams.get('mount'));
  const segments = normalizeVolumePath(searchParams.get('path') || '');
  const candidate = volumeCandidate(access.root, segments);
  const directory = await volumeRealPath(access.root, candidate);

  let directoryStat;
  try {
    directoryStat = await fsp.stat(directory);
  } catch (error) {
    throw mapFsError(error);
  }
  if (!directoryStat.isDirectory()) throw httpError('目标不是目录', 400);

  let dirents;
  try {
    dirents = await fsp.readdir(directory, { withFileTypes: true });
  } catch (error) {
    throw mapFsError(error);
  }

  const order = { directory: 0, file: 1, symlink: 2, other: 3 };
  const prepared = dirents
    .map((entry) => ({
      name: entry.name,
      type: entry.isDirectory()
        ? 'directory'
        : entry.isFile()
          ? 'file'
          : entry.isSymbolicLink()
            ? 'symlink'
            : 'other',
    }))
    .sort(
      (a, b) =>
        order[a.type] - order[b.type] ||
        a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }),
    );

  const limited = prepared.slice(0, MAX_DIRECTORY_ENTRIES);
  const entries = await mapLimit(limited, 48, async (entry) => {
    let stat = null;
    try {
      stat = await fsp.lstat(path.join(directory, entry.name));
    } catch {
      stat = null;
    }
    return {
      name: entry.name,
      type: entry.type,
      size: entry.type === 'file' ? (stat?.size ?? null) : null,
      mtimeMs: stat?.mtimeMs ?? null,
    };
  });

  return {
    path: segments.join('/'),
    mount: {
      destination: access.mount.Destination,
      name: access.mount.Name || '',
      readOnly: access.readOnly,
    },
    entries,
    truncated: prepared.length > MAX_DIRECTORY_ENTRIES,
  };
}

async function readVolumeFile(containerId, searchParams) {
  const access = await getVolumeAccess(containerId, searchParams.get('mount'));
  const segments = normalizeVolumePath(searchParams.get('path') || '');
  if (segments.length === 0) throw httpError('请选择文件', 400);
  const candidate = volumeCandidate(access.root, segments);
  const filePath = await volumeRealPath(access.root, candidate);

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch (error) {
    throw mapFsError(error);
  }
  if (!stat.isFile()) throw httpError('目标不是普通文件', 400);

  const name = segments[segments.length - 1];
  const base = {
    path: segments.join('/'),
    name,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    readOnly: access.readOnly,
  };

  if (stat.size > MAX_TEXT_FILE_BYTES) {
    return { ...base, binary: false, tooLarge: true, editable: false };
  }

  let buffer;
  try {
    buffer = await fsp.readFile(filePath);
  } catch (error) {
    throw mapFsError(error);
  }
  let binary = buffer.includes(0);
  let content = '';
  if (!binary) {
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      binary = true;
    }
  }

  return {
    ...base,
    binary,
    tooLarge: false,
    editable: !binary && !access.readOnly,
    content: binary ? undefined : content,
  };
}

async function writeVolumeFile(containerId, body) {
  const access = await getVolumeAccess(containerId, body.mount);
  if (access.readOnly) throw httpError('该挂载以只读方式挂载', 403);
  const segments = normalizeVolumePath(body.path || '');
  if (segments.length === 0) throw httpError('请填写文件名', 400);
  if (typeof body.content !== 'string') throw httpError('文件内容格式无效', 400);

  const contentBuffer = Buffer.from(body.content, 'utf8');
  if (contentBuffer.byteLength > MAX_TEXT_FILE_BYTES) {
    throw httpError('文件内容超过 1 MiB 的在线编辑限制', 413);
  }

  const name = segments.pop();
  const parentCandidate = volumeCandidate(access.root, segments);
  const parentPath = await volumeRealPath(access.root, parentCandidate);
  let parentStat;
  try {
    parentStat = await fsp.stat(parentPath);
  } catch (error) {
    throw mapFsError(error);
  }
  if (!parentStat.isDirectory()) throw httpError('目标目录不存在', 404);

  const target = path.join(parentPath, name);
  let existing = null;
  try {
    existing = await fsp.lstat(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw mapFsError(error);
  }
  if (existing) {
    if (body.createOnly) throw httpError('文件已存在', 409);
    if (existing.isSymbolicLink()) throw httpError('不支持修改符号链接文件', 400);
    if (!existing.isFile()) throw httpError('目标不是普通文件', 400);
  }

  try {
    await fsp.writeFile(target, contentBuffer);
  } catch (error) {
    throw mapFsError(error);
  }

  let stat = null;
  try {
    stat = await fsp.stat(target);
  } catch {
    stat = null;
  }

  return {
    path: segments.concat(name).join('/'),
    name,
    size: contentBuffer.byteLength,
    mtimeMs: stat?.mtimeMs ?? null,
  };
}

async function createVolumeDir(containerId, body) {
  const access = await getVolumeAccess(containerId, body.mount);
  if (access.readOnly) throw httpError('该挂载以只读方式挂载', 403);
  const segments = normalizeVolumePath(body.path || '');
  if (segments.length === 0) throw httpError('请填写文件夹名称', 400);
  const name = segments.pop();
  const parentCandidate = volumeCandidate(access.root, segments);
  const parentPath = await volumeRealPath(access.root, parentCandidate);

  let parentStat;
  try {
    parentStat = await fsp.stat(parentPath);
  } catch (error) {
    throw mapFsError(error);
  }
  if (!parentStat.isDirectory()) throw httpError('目标目录不存在', 404);

  const target = path.join(parentPath, name);
  try {
    await fsp.mkdir(target);
  } catch (error) {
    if (error.code === 'EEXIST') throw httpError('文件夹已存在', 409);
    throw mapFsError(error);
  }
  return { path: segments.concat(name).join('/'), name };
}

async function deleteVolumePath(containerId, searchParams) {
  const access = await getVolumeAccess(containerId, searchParams.get('mount'));
  if (access.readOnly) throw httpError('该挂载以只读方式挂载', 403);
  const segments = normalizeVolumePath(searchParams.get('path') || '');
  if (segments.length === 0) throw httpError('不能删除数据卷根目录', 400);

  const name = segments.pop();
  const parentCandidate = volumeCandidate(access.root, segments);
  const parentPath = await volumeRealPath(access.root, parentCandidate);
  let parentStat;
  try {
    parentStat = await fsp.stat(parentPath);
  } catch (error) {
    throw mapFsError(error);
  }
  if (!parentStat.isDirectory()) throw httpError('父目录不存在', 404);

  const target = path.join(parentPath, name);
  let stat;
  try {
    stat = await fsp.lstat(target);
  } catch (error) {
    throw mapFsError(error);
  }

  try {
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      await fsp.rm(target, { recursive: true, force: false });
    } else {
      await fsp.unlink(target);
    }
  } catch (error) {
    throw mapFsError(error);
  }

  return { ok: true, path: segments.concat(name).join('/') };
}

async function downloadVolumeFile(res, containerId, searchParams) {
  const access = await getVolumeAccess(containerId, searchParams.get('mount'));
  const segments = normalizeVolumePath(searchParams.get('path') || '');
  if (segments.length === 0) throw httpError('请选择文件', 400);
  const candidate = volumeCandidate(access.root, segments);
  const filePath = await volumeRealPath(access.root, candidate);

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch (error) {
    throw mapFsError(error);
  }
  if (!stat.isFile()) throw httpError('目标不是普通文件', 400);

  const name = segments[segments.length - 1];
  const asciiName = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'download';
  const encodedName = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': stat.size,
    'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

async function getNetworks() {
  const [networks, containers] = await Promise.all([
    dockerJSON('GET', '/networks'),
    dockerJSON('GET', '/containers/json?all=1'),
  ]);

  const connectionsByNetwork = new Map();
  for (const container of containers) {
    const name = (container.Names?.[0] || shortId(container.Id)).replace(/^\//, '');
    for (const [networkName, endpoint] of Object.entries(container.NetworkSettings?.Networks || {})) {
      const list = connectionsByNetwork.get(networkName) || [];
      list.push({
        id: container.Id,
        name,
        ipv4: endpoint.IPAddress || '',
        ipv6: endpoint.GlobalIPv6Address || '',
        mac: endpoint.MacAddress || '',
      });
      connectionsByNetwork.set(networkName, list);
    }
  }

  return networks.map((network) => {
    const ipamConfig = network.IPAM?.Config?.[0] || {};
    const fromContainers = connectionsByNetwork.get(network.Name) || [];
    const listed = Object.entries(network.Containers || {}).map(([id, container]) => ({
      id,
      name: container.Name,
      ipv4: container.IPv4Address || '',
      ipv6: container.IPv6Address || '',
      mac: container.MacAddress || '',
    }));
    const merged = new Map();
    for (const item of [...listed, ...fromContainers]) {
      if (!merged.has(item.id)) merged.set(item.id, item);
    }

    return {
      id: network.Id,
      name: network.Name,
      driver: network.Driver,
      scope: network.Scope,
      internal: Boolean(network.Internal),
      ingress: Boolean(network.Ingress),
      enableIPv6: Boolean(network.EnableIPv6),
      created: network.Created,
      subnet: ipamConfig.Subnet || '',
      gateway: ipamConfig.Gateway || '',
      ipRange: ipamConfig.IPRange || '',
      containers: [...merged.values()],
      labels: network.Labels || {},
      options: network.Options || {},
      builtin: ['bridge', 'host', 'none', 'ingress'].includes(network.Name),
    };
  });
}

async function createNetwork(body) {
  const name = String(body.name || '').trim();
  if (!name) throw httpError('请填写网络名称', 400);
  const driver = String(body.driver || 'bridge').trim() || 'bridge';
  const subnet = String(body.subnet || '').trim();
  const gateway = String(body.gateway || '').trim();
  const internal = Boolean(body.internal);

  const payload = {
    Name: name,
    Driver: driver,
    CheckDuplicate: true,
    Internal: internal,
  };

  if (subnet) {
    payload.IPAM = {
      Driver: 'default',
      Config: [{ Subnet: subnet, ...(gateway ? { Gateway: gateway } : {}) }],
    };
  } else if (gateway) {
    throw httpError('填写网关前需要先填写子网', 400);
  }

  return dockerJSON('POST', '/networks/create', payload);
}

async function removeNetwork(id) {
  await dockerJSON('DELETE', `/networks/${encodeURIComponent(id)}`);
  return { ok: true };
}

async function prune(type, searchParams) {
  const routes = {
    containers: '/containers/prune',
    images: '/images/prune',
    volumes: '/volumes/prune',
    networks: '/networks/prune',
    build: '/build/prune',
    system: '/system/prune',
  };
  if (!Object.hasOwn(routes, type)) throw httpError('未知的清理类型', 404);

  const all = searchParams.get('all') === '1';
  let query = '';
  if (type === 'images') {
    const filters = { dangling: [all ? 'false' : 'true'] };
    query = `?filters=${encodeURIComponent(JSON.stringify(filters))}`;
  } else if (type === 'volumes' && all) {
    const filters = { all: ['true'] };
    query = `?filters=${encodeURIComponent(JSON.stringify(filters))}`;
  }

  const result = await dockerJSON('POST', `${routes[type]}${query}`);
  return result || {};
}

/* -------------------------------------------------------------------------- */
/* 流式接口                                                                    */
/* -------------------------------------------------------------------------- */

async function handleLogStream(req, res, id, url) {
  const tail = clampInt(url.searchParams.get('tail'), 0, 5000, 200);
  const upstream = await dockerRequest(
    'GET',
    `/containers/${encodeURIComponent(id)}/logs?stdout=1&stderr=1&follow=1&tail=${tail}&timestamps=1`,
    { stream: true },
  );

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  let finished = false;
  const finish = (eventName, payload) => {
    if (finished) return;
    finished = true;
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload || {})}\n\n`);
      res.end();
    } catch {
      /* 连接已断开 */
    }
    clearInterval(heartbeat);
  };

  const demuxer = createLogDemuxer((text) => {
    if (finished) return;
    try {
      res.write(`data: ${JSON.stringify({ text })}\n\n`);
    } catch {
      /* 连接已断开 */
    }
  });

  const heartbeat = setInterval(() => {
    if (finished) return;
    try {
      res.write(': ping\n\n');
    } catch {
      /* 连接已断开 */
    }
  }, SSE_HEARTBEAT_MS);

  upstream.on('data', (chunk) => {
    if (!finished) demuxer.push(chunk);
  });
  upstream.on('end', () => {
    if (finished) return;
    demuxer.flush();
    finish('end', {});
  });
  upstream.on('error', (error) => {
    if (finished) return;
    finish('error', { error: error.message || '日志流中断' });
  });

  const cleanup = () => {
    if (finished) return;
    finished = true;
    clearInterval(heartbeat);
    upstream.destroy();
  };
  res.on('close', cleanup);
  req.on('aborted', cleanup);
}

/* -------------------------------------------------------------------------- */
/* HTTP 路由                                                                   */
/* -------------------------------------------------------------------------- */

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

async function handleApi(req, res, method, url) {
  const pathname = url.pathname;

  try {
    // 简单的跨站请求防护：浏览器跨站表单无法设置自定义请求头，
    // 跨站 fetch 则会先触发 CORS 预检（本服务不返回 CORS 允许头）。
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      if (req.headers['x-requested-with'] !== 'DockDeck') {
        return sendJson(res, 403, { error: '缺少跨站请求防护头' });
      }
    }

    if (pathname === '/api/health' && method === 'GET') {
      try {
        return sendJson(res, 200, await getHealth());
      } catch (error) {
        return sendJson(res, error.status || 503, {
          ok: false,
          error: error.message || '无法连接 Docker 引擎',
          checkedAt: Date.now(),
        });
      }
    }

    if (pathname === '/api/overview' && method === 'GET') {
      return sendJson(res, 200, await getOverview());
    }

    if (pathname === '/api/stats' && method === 'GET') {
      return sendJson(res, 200, await getStats());
    }

    if (pathname === '/api/metrics' && method === 'GET') {
      return sendJson(res, 200, await getMetrics());
    }

    if (pathname === '/api/events' && method === 'GET') {
      return sendJson(res, 200, { events: getEvents(url.searchParams) });
    }

    if (pathname === '/api/containers') {
      if (method === 'GET') return sendJson(res, 200, await getContainers());
      if (method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 201, await createContainer(body));
      }
      throw httpError('不支持的请求方法', 405);
    }

    if (pathname.startsWith('/api/containers/')) {
      const parts = pathname
        .slice('/api/containers/'.length)
        .split('/')
        .filter(Boolean);
      const id = decodeSegment(parts[0] || '');
      const action = parts[1] ? decodeSegment(parts[1]) : null;
      const extra = parts[2] ? decodeSegment(parts[2]) : null;

      if (!id) throw httpError('缺少容器 ID', 400);

      if (!action) {
        if (method === 'GET') {
          return sendJson(
            res,
            200,
            await dockerJSON('GET', `/containers/${encodeURIComponent(id)}/json`),
          );
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, await removeContainer(id, url.searchParams));
        }
        throw httpError('不支持的请求方法', 405);
      }

      if (action === 'stats' && method === 'GET') {
        return sendJson(res, 200, await getContainerStats(id));
      }

      if (action === 'logs' && extra === 'stream' && method === 'GET') {
        await handleLogStream(req, res, id, url);
        return;
      }

      if (action === 'logs' && method === 'GET') {
        return sendJson(res, 200, await getContainerLogs(id, url.searchParams.get('tail')));
      }

      if (action === 'exec' && method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await execInContainer(id, body));
      }

      if (action === 'files') {
        if (!extra) {
          if (method === 'GET') {
            return sendJson(res, 200, await listVolumeFiles(id, url.searchParams));
          }
          if (method === 'DELETE') {
            return sendJson(res, 200, await deleteVolumePath(id, url.searchParams));
          }
          throw httpError('不支持的请求方法', 405);
        }

        if (extra === 'content') {
          if (method === 'GET') {
            return sendJson(res, 200, await readVolumeFile(id, url.searchParams));
          }
          if (method === 'PUT') {
            const body = await readJsonBody(req, MAX_FILE_WRITE_BODY_BYTES);
            return sendJson(res, 200, await writeVolumeFile(id, body));
          }
          throw httpError('不支持的请求方法', 405);
        }

        if (extra === 'mkdir') {
          if (method !== 'POST') throw httpError('不支持的请求方法', 405);
          const body = await readJsonBody(req);
          return sendJson(res, 200, await createVolumeDir(id, body));
        }

        if (extra === 'download') {
          if (method !== 'GET') throw httpError('不支持的请求方法', 405);
          await downloadVolumeFile(res, id, url.searchParams);
          return;
        }

        throw httpError('接口不存在', 404);
      }

      if (method === 'POST') {
        return sendJson(res, 200, await containerAction(id, action));
      }

      throw httpError('不支持的请求方法', 405);
    }

    if (pathname === '/api/images') {
      if (method !== 'GET') throw httpError('不支持的请求方法', 405);
      return sendJson(res, 200, await getImages());
    }

    if (pathname === '/api/images/pull') {
      if (method !== 'POST') throw httpError('不支持的请求方法', 405);
      await handleImagePull(req, res, url);
      return;
    }

    if (pathname.startsWith('/api/images/')) {
      const id = decodeSegment(pathname.slice('/api/images/'.length));
      if (!id) throw httpError('缺少镜像 ID', 400);
      if (method === 'GET') {
        return sendJson(res, 200, await dockerJSON('GET', `/images/${encodeURIComponent(id)}/json`));
      }
      if (method === 'DELETE') {
        return sendJson(res, 200, await removeImage(id, url.searchParams));
      }
      throw httpError('不支持的请求方法', 405);
    }

    if (pathname === '/api/volumes') {
      if (method === 'GET') return sendJson(res, 200, await getVolumes());
      if (method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 201, await createVolume(body));
      }
      throw httpError('不支持的请求方法', 405);
    }

    if (pathname.startsWith('/api/volumes/')) {
      const name = decodeSegment(pathname.slice('/api/volumes/'.length));
      if (!name) throw httpError('缺少数据卷名称', 400);
      if (method === 'DELETE') {
        return sendJson(res, 200, await removeVolume(name, url.searchParams));
      }
      throw httpError('不支持的请求方法', 405);
    }

    if (pathname === '/api/networks') {
      if (method === 'GET') return sendJson(res, 200, await getNetworks());
      if (method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 201, await createNetwork(body));
      }
      throw httpError('不支持的请求方法', 405);
    }

    if (pathname.startsWith('/api/networks/')) {
      const id = decodeSegment(pathname.slice('/api/networks/'.length));
      if (!id) throw httpError('缺少网络 ID', 400);
      if (method === 'DELETE') {
        return sendJson(res, 200, await removeNetwork(id));
      }
      throw httpError('不支持的请求方法', 405);
    }

    if (pathname.startsWith('/api/prune/')) {
      if (method !== 'POST') throw httpError('不支持的请求方法', 405);
      const type = decodeSegment(pathname.slice('/api/prune/'.length));
      return sendJson(res, 200, await prune(type, url.searchParams));
    }

    throw httpError('接口不存在', 404);
  } catch (error) {
    if (res.headersSent) {
      try {
        res.end();
      } catch {
        /* 忽略 */
      }
      return;
    }
    const status = Number(error.status) || 500;
    if (status >= 500) console.error(`[api] ${method} ${pathname}: ${error.message}`);
    sendJson(res, status, { error: error.message || '服务器内部错误' });
  }
}

/* -------------------------------------------------------------------------- */
/* 静态资源                                                                    */
/* -------------------------------------------------------------------------- */

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

async function serveStatic(req, res, pathname, method) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, 'Bad Request');
  }
  if (decoded === '/' || decoded === '') decoded = '/index.html';

  const filePath = path.resolve(PUBLIC_DIR, `.${decoded}`);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return sendText(res, 403, 'Forbidden');
  }

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return sendText(res, 404, 'Not Found');
  }
  if (!stat.isFile()) return sendText(res, 404, 'Not Found');

  const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/* -------------------------------------------------------------------------- */
/* HTTP 服务                                                                   */
/* -------------------------------------------------------------------------- */

async function handleRequest(req, res) {
  const method = req.method || 'GET';
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendText(res, 400, 'Bad Request');
  }

  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');

  if (url.pathname.startsWith('/api/')) {
    await handleApi(req, res, method, url);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    return sendText(res, 405, 'Method Not Allowed');
  }

  await serveStatic(req, res, url.pathname, method);
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    if (res.headersSent) {
      try {
        res.destroy();
      } catch {
        /* 忽略 */
      }
      return;
    }
    console.error('[server]', error);
    sendJson(res, Number(error.status) || 500, { error: error.message || '服务器内部错误' });
  });
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用，请通过 PORT 环境变量指定其他端口。`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
  console.log('');
  console.log('  DockDeck · Docker 可视化控制台');
  console.log(`  地址:   http://${displayHost}:${PORT}`);
  console.log(`  监听:   ${HOST}:${PORT}`);
  console.log(`  Docker: ${dockerTargetLabel}`);
  console.log('');

  seedEvents()
    .catch(() => {})
    .finally(() => {
      startEventCollector().catch(() => {});
    });
});

function shutdown() {
  stopEventCollector();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
