<p align="center">
  <img src="public/favicon.svg" width="64" height="64" alt="DockDeck">
</p>

<h1 align="center">DockDeck</h1>

<p align="center">零依赖的 Docker 可视化控制台 —— 用浏览器管理容器、镜像、数据卷、网络和磁盘空间，查看每个容器的 CPU、内存、网络与磁盘 I/O，并浏览和编辑数据卷及绑定挂载中的文件。</p>

![DockDeck 概览](docs/screenshot-overview.png)

![资源监控](docs/screenshot-resources.png)

<p align="center">
  <img src="docs/screenshot-file-manager.png" width="49%" alt="挂载文件管理">
  <img src="docs/screenshot-file-editor.png" width="49%" alt="文件编辑">
</p>

## 功能

| 页面 | 能力 |
| --- | --- |
| 概览 | 容器 / 镜像 / 卷 / 网络统计、容器状态环形图、内存占用 Top 6、存储占用、引擎信息、最近事件 |
| 资源监控 | 运行中容器的 CPU、内存、网络收发、磁盘读写与 PIDs，支持按资源排序、搜索，小字显示最近采样速率 |
| 容器 | 列表、状态筛选、搜索、启动 / 停止 / 重启 / 恢复 / 删除、CPU / 内存 / 网络 / 磁盘 I/O 详情、实时日志、详情抽屉、非交互式 `exec`；点击数据卷 / 绑定挂载可进入文件管理 |
| 镜像 | 列表、搜索、拉取（分层进度）、查看详情、从镜像创建容器、删除 |
| 数据卷 | 列表、搜索、按使用状态筛选、创建、删除（显示占用大小与挂载点） |
| 网络 | 列表、搜索、创建（支持桥接 / overlay 等及子网、网关）、查看详情与连接容器、删除（内置网络受保护） |
| 系统 | 引擎与存储详情、按需清理停止容器 / 悬空镜像 / 未使用镜像 / 卷 / 网络 / 构建缓存 / 一键安全清理 |

其他：

- 深色 / 浅色主题，自动跟随系统，也可手动切换并记住选择。
- 自动刷新（3 / 5 / 10 / 30 秒或关闭），也可以手动刷新。
- 资源监控页与容器详情抽屉实时展示 CPU、内存、网络和磁盘 I/O；网络 / 磁盘同时显示累计值与相邻采样速率。
- 支持在容器详情中点击数据卷或绑定挂载，浏览目录、查看和编辑文本文件、新建文件 / 文件夹、删除和下载文件（只读挂载自动只读）。
- 响应式布局，手机端使用抽屉式导航。
- 后端零第三方依赖，直接调用 Docker Engine API；不需要安装 Docker CLI 或 Docker SDK。
- 所有页面均在浏览器侧调用同源 API，不依赖 CDN 或外部资源。

## 快速开始

前置条件：

- Node.js >= 20
- 本机正在运行 Docker Engine，且当前用户可访问 Docker Socket（通常为 `/var/run/docker.sock`）
- 如需使用挂载文件管理，DockDeck 进程还需能访问 Docker 数据卷目录（通常为 `/var/lib/docker/volumes`）以及绑定挂载的源目录

```bash
cd docker
node server.js
# 或者
npm start
```

不需要 `npm install`，项目没有第三方依赖。启动后访问：

**http://127.0.0.1:8090**

开发时可以使用 `npm run dev`（基于 Node 的 `--watch` 自动重启）。

### 配置

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8090` | HTTP 监听端口 |
| `HOST` | `127.0.0.1` | HTTP 监听地址；改为 `0.0.0.0` 可供局域网访问 |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker Unix Socket 路径 |
| `DOCKER_HOST` | 空 | 也可设为 `unix:///path/to/docker.sock` 或 `tcp://host:2375` |

示例：

```bash
HOST=0.0.0.0 PORT=9000 node server.js
DOCKER_HOST=tcp://127.0.0.1:2375 node server.js
```

## 使用说明

- 顶栏的“自动刷新”控制当前页面的数据刷新频率；点击右侧刷新按钮可立即刷新。
- 按 `Esc` 关闭最上层的详情抽屉 / 弹窗 / 确认框，点击遮罩也可以关闭。
- **容器**
  - 列表操作按钮依次为：启动/停止（或恢复）、重启、日志、删除。
  - 点击行或名称打开详情抽屉，可查看 CPU / 内存、网络、挂载、环境变量、标签，并执行命令。
  - 详情中的“执行命令”通过 `/bin/sh -c` 执行非交互式命令，最长 30 秒；不是完整 TTY。
  - 日志弹窗先加载最近 300 行，再通过 Server-Sent Events 实时跟随；关闭弹窗即断开日志流。
- **挂载文件管理（数据卷 / 绑定挂载）**
  - 在容器详情抽屉的“挂载”区域，点击数据卷 / 绑定挂载行或“文件”按钮即可进入文件管理。
  - 支持 Docker `volume` 与 `bind` 两种挂载；`tmpfs` 等特殊挂载暂不支持，bind 挂载的源路径必须是目录。
  - 支持浏览目录、查看和编辑 UTF-8 文本文件（最大 1 MiB）、新建文件 / 文件夹、删除和下载。
  - 二进制文件和超过 1 MiB 的文件不支持在线编辑，但可以下载查看。
  - 只读挂载会自动切换为只读模式，禁止新建、修改和删除。
  - 有未保存修改时，按 `Esc`、返回或关闭会提示确认；保存后立即写入卷内文件。
  - 文件列表最多展示前 2000 项（按目录优先排序），符号链接和特殊文件不支持在线打开；修改文件后是否立即被应用读取取决于容器内程序。
  - 容器停止后仍可浏览其挂载文件，只要容器本身仍存在。该功能依赖 DockDeck 对宿主机数据卷 / 绑定挂载目录的访问权限。
- **创建容器**
  - 镜像必须已在本地；如果不存在，请先去“镜像”页面拉取（或直接使用已有镜像的标签）。
  - 端口映射每行一条：`8080:80`、`127.0.0.1:8080:80`、`8080:80/udp`。
  - 数据卷每行一条：`/host/data:/data` 或 `my-volume:/data:ro`。宿主机路径必须是绝对路径。
  - 环境变量每行一条：`KEY=VALUE`。
  - 启动命令支持单引号、双引号和反斜杠转义；留空使用镜像默认命令。
- **资源监控**
  - 列出所有运行中的容器；CPU 100% 代表 1 个 CPU 核心，多核容器可以超过 100%。
  - 网络和磁盘 I/O 的主数值是容器启动以来的累计值，右侧小字是最近一次采样速率；首次打开时速率可能暂时显示 `—`。
  - 支持按 CPU、内存、网络速率、磁盘速率或名称排序，以及按名称 / ID 搜索；点击行可打开容器详情。
  - 容器详情抽屉中的资源指标每 2.5 秒自动刷新，关闭抽屉后停止轮询。
- **镜像**
  - 拉取镜像时如果不写标签，默认拉取 `latest`；进度按镜像层统计。
  - 使用中的镜像可以查看使用的容器数量；删除失败时 Docker 的错误会显示在通知中。
- **数据卷 / 网络**
  - 数据卷大小来自 Docker 的 `system df`；使用中的卷或网络需要先处理相关容器。
  - `bridge`、`host`、`none`、`ingress` 等内置网络不可删除。
- **清理**
  - 所有清理操作都有确认步骤，并展示删除数量与释放空间。
  - “清理未使用镜像”和“清理未使用卷”会删除带标签 / 命名的闲置资源，已有红色提示；请确认后再执行。
  - “一键安全清理”等价于清理停止的容器、悬空镜像、未使用网络和构建缓存，不删除数据卷与带标签的未使用镜像。

## 用 Docker 运行

直接构建并运行：

```bash
docker build -t dockdeck .
docker run -d --name dockdeck --restart unless-stopped \
  -p 127.0.0.1:8090:8090 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /var/lib/docker/volumes:/var/lib/docker/volumes \
  dockdeck
```

或者使用 Compose：

```bash
docker compose up -d --build
```

镜像内通过 `HOST=0.0.0.0` 监听，Compose 将端口发布到宿主机 `127.0.0.1:8090`。容器需要挂载 Docker Socket 才能管理宿主机的 Docker；容器内进程默认以 root 运行以便访问 Socket。挂载文件管理另外需要挂载 `/var/lib/docker/volumes`，让容器内能访问数据卷的宿主路径；如果 Docker 使用自定义 `data-root`，请改为实际的数据卷目录。绑定挂载的源目录也需要以相同绝对路径挂载进 DockDeck 容器，例如在 `docker run` 中增加 `-v /srv/app-data:/srv/app-data`。

如果使用远程 Docker 主机，宿主机路径在 DockDeck 所在机器上不可见，文件管理将不可用。

## 安全提示

> Docker Socket 的访问权限基本等同于宿主机 root 权限，请把 DockDeck 当作管理员工具对待。

- 默认只监听 `127.0.0.1`。不要在没有额外防护的情况下改成 `0.0.0.0` 并暴露到公网。
- 本应用**没有内置登录或鉴权**。需要远程访问时，请使用防火墙、VPN、SSH 隧道或带认证的反向代理（并启用 HTTPS）。
- 通过 `DOCKER_HOST` 使用 TCP 连接时，本项目没有实现 TLS；不要把未加密的 Docker TCP 端口暴露到不可信网络。
- 挂载文件管理可以直接读写数据卷和绑定挂载内的文件；请确认你信任所有能访问本控制台的人，并为这些宿主目录设置合适的权限。
- 清理、删除等破坏性操作均会二次确认，但确认后不可恢复。

## 项目结构

```text
.
├── server.js                 # Node HTTP 服务 + Docker Engine API 封装 / 事件采集
├── public/
│   ├── index.html
│   ├── favicon.svg
│   ├── css/
│   │   └── style.css         # 主题变量、组件、响应式样式
│   └── js/
│       ├── app.js            # 路由、壳层、自动刷新、健康检查
│       ├── api.js            # 前端 API 封装与流式拉取
│       ├── utils.js          # 图标、格式化、弹层、Toast、确认框
│       ├── widgets.js        # 概览 / 系统页复用组件
│       ├── pages/            # overview / resources / containers / images / volumes / networks / system
│       └── dialogs/          # 容器、镜像、挂载文件管理弹层
├── docs/                     # 文档截图
├── Dockerfile
└── compose.yaml
```

后端在启动时会从 Docker 读取最近 30 分钟内的生命周期事件，并保持一个带过滤条件的事件流连接（只关注 start / stop / create / destroy / pull 等动作，排除大量 `exec_*` 噪声）。事件保存在内存环形缓冲区中，因此概览页的“最近事件”在高频 exec 环境下也能稳定显示，同时避免前端反复向 Docker 查询事件。

## 主要 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 引擎状态与资源计数（侧边栏、轮询） |
| `GET` | `/api/overview` | 概览聚合数据 |
| `GET` | `/api/stats` | 运行中容器内存占用 |
| `GET` | `/api/metrics` | 所有运行中容器的 CPU、内存、网络、磁盘 I/O、PIDs 与速率（资源监控页） |
| `GET` | `/api/events?minutes=30` | 最近的生命周期事件 |
| `GET` / `POST` | `/api/containers` | 列表 / 创建容器 |
| `GET` / `DELETE` | `/api/containers/:id` | 详情 / 删除容器 |
| `GET` | `/api/containers/:id/stats` | 容器 CPU、内存、网络、磁盘 I/O、PIDs 与速率 |
| `GET` | `/api/containers/:id/logs` | 日志快照 |
| `GET` | `/api/containers/:id/logs/stream` | 实时日志（SSE） |
| `POST` | `/api/containers/:id/:action` | 容器状态操作：`start` / `stop` / `restart` / `kill` / `pause` / `unpause` |
| `POST` | `/api/containers/:id/exec` | 执行非交互式命令 |
| `GET` | `/api/containers/:id/files?mount=/data&path=dir` | 列出数据卷 / 绑定挂载目录 |
| `GET` | `/api/containers/:id/files/content?mount=/data&path=dir/file` | 读取文本文件 |
| `PUT` | `/api/containers/:id/files/content` | 写入 / 覆盖文件（也可用 `createOnly` 新建） |
| `POST` | `/api/containers/:id/files/mkdir` | 新建文件夹 |
| `DELETE` | `/api/containers/:id/files?mount=/data&path=dir/file` | 删除文件或文件夹 |
| `GET` | `/api/containers/:id/files/download?mount=/data&path=dir/file` | 下载文件 |
| `GET` | `/api/images` | 镜像列表（附带使用容器） |
| `POST` | `/api/images/pull?name=nginx` | 拉取镜像（NDJSON 进度流） |
| `GET` / `DELETE` | `/api/images/:id` | 镜像详情 / 删除 |
| `GET` / `POST` | `/api/volumes` | 卷列表 / 创建 |
| `DELETE` | `/api/volumes/:name` | 删除卷 |
| `GET` / `POST` | `/api/networks` | 网络列表 / 创建 |
| `DELETE` | `/api/networks/:id` | 删除网络 |
| `POST` | `/api/prune/:type` | 清理资源，`type` 为 `containers`、`images`、`volumes`、`networks`、`build`、`system` |

> 出于跨站请求伪造（CSRF）防护，所有修改类 API（`POST` / `PUT` / `DELETE`）都需要带上自定义请求头 `X-Requested-With: DockDeck`。页面内的请求会自动携带；如果用脚本直接调用 API，请自行添加该请求头。

## 已知限制

- 只管理当前连接的一个 Docker Engine；不支持 Swarm、Kubernetes、Compose 编排或镜像构建。
- 不支持完整交互式终端（TTY），`exec` 只适合执行一次性命令。
- 没有用户体系和权限隔离，请用本机访问或外层代理鉴权。
- 资源监控基于 Docker 的 `stats` 接口；容器很多时，一次全量采集可能需要数秒，建议适当调大自动刷新间隔。
- 网络 / 磁盘 I/O 的速率由相邻两次采样计算，容器重启后累计计数会重置。
- 挂载文件管理依赖宿主机上的数据卷 / 绑定挂载路径；使用 Docker 运行时需要挂载 `/var/lib/docker/volumes`，绑定挂载还需要挂载对应源目录；远程 Docker 主机或非本地卷驱动暂不支持。
- 文件管理仅支持文本文件（UTF-8、最大 1 MiB）在线编辑；二进制文件、超大文件只支持下载；列表最多展示前 2000 项，符号链接和特殊文件不能在线打开；不支持上传、重命名、单文件 bind、tmpfs 等特殊挂载。
- 事件缓冲区只保存在内存中，重启服务后会重新从 Docker 读取最近 30 分钟内可用的事件；不会持久化历史日志。
- 数据刷新间隔由前端 `setInterval` 控制；页面在后台时暂停自动刷新。

## License

MIT
