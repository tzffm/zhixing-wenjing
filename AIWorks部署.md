# 部署知行问径

公开版 1.0.3 使用 AI Works 静态托管。本仓库同时提供可运行的 Node 源码。[正式体验](https://9i4abmrxoz8m.aiworks.site/) · [知乎 AI Works 项目页](https://www.zhihu.com/project/detail/60755)

## 发布 AI Works 静态版

1. 下载仓库里的部署包，保留 ZIP 及其顶层目录 `zhixing-demo/`。其中包含前端、视频、PDF 和平台生成的部署描述。[下载 1.0.3 部署包](deploy/zhixing-demo.zip)
2. 在自己的 AI Works 项目中选择源码部署，上传该 ZIP。平台按包内配置使用 Node 20，运行 `npm ci`、`npm run build:track`，并托管生成的 `dist/`。查看构建和审核结果后，取得正式体验地址。
3. 在未登录的手机浏览器打开正式地址，搜索「为什么读完一本书，合上就记不住？」并点开知乎原回答。再访问同一域名的 `/intro.html` 和 `/proposal.pdf`，核对视频与说明书。作者专用的预览地址会要求登录。

静态版支持内置资料、通过 Exa 检索知乎公开网页、记录行动和继续追问。联网补查会将检索词发送给 Exa。

## 部署带后端的 Node 版

将仓库里的 `package.json`、`server.mjs`、`agent.mjs` 和 `dist/` 部署到支持 Node.js 20+ 的主机，启动命令为 `npm start`。默认监听 `0.0.0.0:3000`，可用 `HOST`、`PORT` 调整。基础运行无需安装依赖。

按需要在主机的服务端环境中设置以下变量。

| 能力 | 服务端变量 | 用途 |
| --- | --- | --- |
| 知乎站内搜索 | `ZHIHU_ACCESS_SECRET` | 使用知乎开放平台搜索凭据查询原文。 |
| 知乎登录 | `ZHIHU_OAUTH_APP_ID`、`ZHIHU_OAUTH_APP_KEY`、`ZHIHU_REDIRECT_URI` | 在知乎侧登记同一回调地址，格式为实际 HTTPS 域名加 `/auth/zhihu/callback`。登录入口是 `/auth/zhihu`。 |
| 模型辅助检索 | `MODEL_BASE_URL`、`MODEL_NAME`、`MODEL_API_KEY` | 配合站内搜索，向兼容 Chat Completions 的 HTTPS 端点发送查询和候选摘要，用于改写检索词与排序。 |

密钥由 Node 进程读取。在主机上重启服务，访问 `/api/status` 可核对哪些能力已配置。登录会话与服务端查询缓存保存在进程内存中，重启后会清空。[源码首页](README.md) · [知乎开放平台个人中心](https://developer.zhihu.com/profile)
