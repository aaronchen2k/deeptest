# DeepTest Platform

`platform` 是 DeepTest 的平台服务端，参照旧 `server-nodejs` 项目的技术选型实现，提供用户管理、登录认证、项目管理与项目成员管理。

## 技术栈

- NestJS 11 + Express
- TypeORM 0.3 + SQLite
- class-validator / class-transformer DTO 校验
- JWT + bcryptjs 认证
- Jest + Supertest 端到端测试
- TypeScript 5 + ts-node / tsc

## 目录结构

```text
platform/
├── src/
│   ├── auth/         # 登录、JWT 校验、角色守卫
│   ├── common/       # 审计实体、异常过滤器、公共装饰器
│   ├── config/       # 环境变量与默认配置
│   ├── projects/     # 项目与项目成员管理
│   ├── users/        # 用户管理
│   ├── app.module.ts
│   └── main.ts
└── test/             # API 端到端测试
```

## 启动

环境要求：Node.js 20+、pnpm 10+。

```bash
cd platform
pnpm install
pnpm dev
```

默认地址为 `http://127.0.0.1:9001/api`，健康检查为 `GET /api/health`。

默认读取 `.env.development`；设置 `NODE_ENV=production` 时读取 `.env.production`。`.env.local` 和真实环境变量可覆盖文件中的值。

首次启动时，如果数据库没有用户，会根据 `PLATFORM_BOOTSTRAP_ADMIN_*` 创建第一个管理员。开发配置已提供默认账号：

```bash
pnpm dev
```

初始化完成后应从环境变量中移除 `PLATFORM_BOOTSTRAP_ADMIN_PASSWORD`，并立即修改管理员密码。生产环境必须设置足够长的 `PLATFORM_JWT_SECRET`。

本机覆盖建议写入 `.env.local`（从 `.env.example` 复制）。

常用命令：

```bash
pnpm dev          # ts-node 热重载启动
pnpm build        # 编译到 dist
pnpm start        # 运行 dist/main.js
pnpm typecheck    # 类型检查
pnpm test         # 端到端测试
```

## 认证

登录接口接受用户名或邮箱：

```bash
curl -X POST http://127.0.0.1:9001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"identifier":"admin","password":"P2ssw0rd"}'
```

响应中的 `accessToken` 通过 Bearer Header 使用：

```http
Authorization: Bearer <accessToken>
```

除 `GET /api/health` 和 `POST /api/auth/login` 外，其余接口均要求登录。`GET /api/auth/me` 返回当前用户信息。

## 用户管理

用户管理接口仅平台管理员可访问；修改密码接口允许管理员重置任意用户密码，也允许用户修改自己的密码。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/users` | 分页查询用户，支持 `keyword`、`role`、`status` |
| `POST` | `/api/users` | 创建用户 |
| `GET` | `/api/users/:id` | 查询用户详情 |
| `PATCH` | `/api/users/:id` | 修改用户名、邮箱、显示名、角色或状态 |
| `PATCH` | `/api/users/:id/password` | 修改或重置密码 |
| `DELETE` | `/api/users/:id` | 软删除用户 |

创建用户示例：

```bash
curl -X POST http://127.0.0.1:9001/api/users \
  -H 'Authorization: Bearer <adminToken>' \
  -H 'Content-Type: application/json' \
  -d '{
    "username": "tester",
    "email": "tester@example.com",
    "displayName": "Tester",
    "password": "TesterPass123!",
    "role": "member"
  }'
```

密码修改请求：

```json
{
  "currentPassword": "OldPass123!",
  "newPassword": "NewPass123!"
}
```

管理员重置其他用户时不需要 `currentPassword`。系统会阻止删除当前登录用户、停用或降级最后一个有效管理员，以及删除仍拥有项目的用户。

## 项目管理

平台管理员可访问全部项目；普通用户只能访问自己创建或作为成员加入的项目。项目负责人和项目管理员可以维护项目及成员。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/projects` | 分页查询当前用户可访问的项目，支持 `keyword`、`status` |
| `POST` | `/api/projects` | 创建项目，当前用户自动成为负责人 |
| `GET` | `/api/projects/:id` | 查询项目详情 |
| `PATCH` | `/api/projects/:id` | 修改项目编码、名称、描述或状态 |
| `DELETE` | `/api/projects/:id` | 软删除项目 |
| `GET` | `/api/projects/:id/members` | 查询项目成员 |
| `POST` | `/api/projects/:id/members` | 添加项目成员 |
| `PATCH` | `/api/projects/:id/members/:userId` | 设置成员为 `admin` 或 `member` |
| `DELETE` | `/api/projects/:id/members/:userId` | 移除项目成员 |

创建项目示例：

```bash
curl -X POST http://127.0.0.1:9001/api/projects \
  -H 'Authorization: Bearer <memberToken>' \
  -H 'Content-Type: application/json' \
  -d '{"code":"alpha-project","name":"Alpha Project","description":"示例项目"}'
```

项目成员角色：

- `owner`：项目负责人，创建项目时自动写入，不能被移除或降级。
- `admin`：可修改项目并管理成员。
- `member`：可查看项目，不能修改项目或成员。

## 接口约定

列表接口统一返回：

```json
{
  "items": [],
  "total": 0,
  "page": 1,
  "pageSize": 20
}
```

资源标识使用数字 ID；时间字段使用 ISO 8601 字符串。用户响应不会包含密码哈希。

错误响应包含稳定错误码和可读消息：

```json
{
  "code": "conflict",
  "message": "用户名已存在"
}
```

常见错误码：`invalid_request`、`unauthorized`、`forbidden`、`not_found`、`conflict`、`internal_error`。

## 数据与配置

开发配置：[`.env.development`](.env.development)，生产配置：[`.env.production`](.env.production)，完整模板：[`.env.example`](.env.example)。

配置加载优先级：真实环境变量 > `.env.local` > `.env.${NODE_ENV}` > `.env`。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PLATFORM_SERVER_HOST` | `127.0.0.1` | 监听地址 |
| `PLATFORM_SERVER_PORT` | `9001` | 监听端口 |
| `PLATFORM_DATABASE_PATH` | `data/platform.sqlite` | SQLite 文件，支持 `~`，`:memory:` 可用于测试 |
| `PLATFORM_JWT_SECRET` | 开发环境内置值 | JWT 签名密钥，生产环境必填 |
| `PLATFORM_JWT_EXPIRES_IN` | `8h` | JWT 有效期 |
| `PLATFORM_CORS_ORIGINS` | 本机 9000 端口 | 逗号分隔的允许来源，留空表示不允许跨域 |
| `PLATFORM_BOOTSTRAP_ADMIN_*` | 见开发配置 | 仅数据库为空时用于创建首个管理员 |

当前沿用旧服务的 TypeORM `synchronize` 模式自动建表。生产部署若引入多版本数据库变更，建议切换为显式 migration。

## 测试

```bash
pnpm test
```

测试使用 SQLite 内存数据库，覆盖登录、权限、用户 CRUD、项目可见性、成员角色、最后管理员保护和项目软删除。
