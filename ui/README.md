# DeepTest UI

DeepTest 平台控制台，当前提供登录与项目管理（项目 CRUD、成员与角色管理）。

## 技术栈

- Next.js 16 App Router + React 19
- Tailwind CSS 4
- Radix Dialog / Alert Dialog
- Zustand 登录状态
- lucide-react 图标

通用组件位于 `src/components/ui`，沿用 UDocs 控制台的视觉与交互约定。

## 启动

先在 `../platform` 启动平台服务（默认 `http://127.0.0.1:9001/api`），然后：

```bash
pnpm install
pnpm dev
```

打开 `http://127.0.0.1:9000`。开发态自动读取 `.env.development`，由 Next.js 将 `/api` 代理到 `PLATFORM_API_ORIGIN`。需要本机覆盖时再创建 `.env.local`。

## 常用命令

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

## 环境变量

配置文件：

- `.env.development`：`next dev` 使用，包含开发代理配置。
- `.env.production`：`next build` / `next start` 使用，只保留生产实际使用的浏览器 API 地址。
- `.env.local`：本机覆盖，不提交到版本库。

UI 监听端口配置在 `.env.development` / `.env.production` 的 `PORT` 中，由 `scripts/next.mjs` 加载后传给 Next.js。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `9000` | UI 监听端口 |
| `NEXT_PUBLIC_PLATFORM_API_BASE` | `/api` | 浏览器访问的平台 API 基地址 |
| `PLATFORM_API_ORIGIN` | `http://127.0.0.1:9001` | 仅开发态代理目标 |

`NEXT_PUBLIC_PLATFORM_API_BASE` 会在构建时内联到浏览器产物。生产部署时，如果 UI 和 platform 不同源，需要在构建前把 `.env.production` 或 `.env.local` 中的值设置为包含 `/api` 的完整地址，并配置平台 CORS。
