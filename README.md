# CFRS

移动端优先的播客、电台与 RSS 目录。收录 50 档播客、50 路电台和 16 个中英文 RSS 订阅源。音频直接从节目方加载。收藏和播客进度保存在当前浏览器。

公共页眉的「墨水屏」按钮适用于所有栏目、内容详情、收藏和底部播放器。主题选择由浏览器记住，切换时可继续收听当前节目。RSS 使用系统字体，以单列展示文章标题和摘要。

[Cloudflare Pages 验收预览](https://preview.shengbo-listen.pages.dev/)

## 本地运行

使用 Node.js 22 或更新的 LTS 版本。

```sh
npm ci
npm run check
npm run build
npm run preview
```

Cloudflare Pages 的 Direct Upload 可以接收 `dist` 文件夹或静态 ZIP。已创建 Direct Upload 项目时，可以用 Wrangler 发布验收分支。

```sh
npx wrangler pages deploy dist --project-name shengbo-listen --branch preview
```

## 自动发布到 Cloudflare Pages

推送或合并到 `main` 后，GitHub Actions 会刷新播客和 RSS，校验并构建 `dist`。打开生产开关后，工作流通过 Wrangler 发布有变化的产物。推送、定时任务和手动运行共用生产队列。上传前，工作流会核对构建提交是否仍是远端 `main` 的最新提交。

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 配置以下项目。

| 类型 | 名称 | 值 |
| --- | --- | --- |
| Variable | `PAGES_PROJECT` | `shengbo-listen` |
| Variable | `PAGES_URL` | 实际生产站的 HTTPS 根地址，例如 `https://shengbo-listen.pages.dev` |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Pages 项目所在的 Cloudflare Account ID |
| Variable | `PAGES_RELEASE_ENABLED` | 验收时为 `false`，确认上线后改为 `true` |
| Secret | `CLOUDFLARE_API_TOKEN` | 仅授权给目标账号的 Cloudflare Pages Edit API Token |

1. 确认 Cloudflare Pages 的生产分支为 `main`。如果项目已有其他生产分支，将工作流中 Wrangler 的 `--branch` 改成实际分支名。
2. 对尚在验收的站点，将 `PAGES_RELEASE_ENABLED` 设为 `false` 后合入工作流，确认 Actions 构建成功且跳过上传。
3. 开启生产发布后，推送一次会改变站点产物的提交，或从 `main` 手动运行 **Refresh and deploy**。线上缺少构建清单时，当前产物视为有变化。
4. 在 Cloudflare 的 **Deployments** 核对生产部署及提交 SHA，再检查生产首页和 `/build-manifest.json`。

需要回滚时，先将 `PAGES_RELEASE_ENABLED` 改为 `false`，取消正在运行或排队的发布任务，再在 Cloudflare **Deployments** 选择上一条成功的生产部署并回滚。修复合入 `main` 后，重新打开开关并从 `main` 手动运行工作流。

## 节目和自动更新

`content/catalog.json` 是节目来源清单。播客和电台中英文各 25 个。中文播客包含 6 档喜剧和 10 档知识内容，电台包含 8 路古典、8 路爵士与 14 路流行及独立音乐台。

```sh
npm run refresh                  # 更新所有播客
npm run refresh -- xiexing      # 只刷新指定 ID
npm run check && npm run build
```

每档播客生成至多 20 集滚动数据。RSS 或首批音频校验失败时优先保留线上快照，然后使用源码携带的基线。构建校验条目数、分类配额、源格式和单集数据。页面会在播放失败时提供重试与节目原始站点。

播客在北京时间每天 06:17 定时刷新。

## RSS 订阅

「RSS」栏目支持按科技、新闻、数码、AI 和语言筛选，也可以搜索源名称。从源详情可复制订阅地址、访问官网或打开原文。收藏的订阅源会显示在「收藏」里。

```sh
npm run refresh:rss             # 更新所有订阅源
npm run refresh:rss -- qbitai   # 只刷新量子位
```

`content/rss.json` 维护订阅源清单。`public/rss/` 携带每源最多 20 篇文章的静态快照，浏览器按需从本站加载。GitHub Actions 在北京时间 00:17、06:17、12:17 和 18:17 定时刷新 RSS。

源失效时依次使用线上和本地快照。只刷新 RSS 的生产发布会沿用 `PAGES_URL` 上的播客快照。若有播客快照无法读取或未通过校验，工作流会跳过本次生产部署并记录原因。

## 大陆 CDN 测速

默认从 Pages 同源加载 hls.js。只有三网测试通过且资源与锁定的 npm 发布包匹配时，才启用外部 CDN。测量时分别在对应大陆网络下运行，并使用要发布的站点地址。

```sh
node scripts/cdn-probe.mjs sample telecom https://shengbo-listen.pages.dev telecom.json
node scripts/cdn-probe.mjs sample unicom https://shengbo-listen.pages.dev unicom.json
node scripts/cdn-probe.mjs sample mobile https://shengbo-listen.pages.dev mobile.json
node scripts/cdn-probe.mjs select telecom.json unicom.json mobile.json
npm run build
```

测速每家 10 次，每轮新建连接。各运营商需至少 9 次在 2 秒内完整下载，且通过跨域与官方文件 SHA-384 校验。合格候选按 P95 选择。运行时在 CDN 超时、跨域或 SRI 失败时切到同版本的 Pages 副本。播放 MP3/AAC 时页面无需加载 hls.js。

## 来源调整

以下候选的 RSS 或直播在当前测试网络无法验证，通过同类条目补足名额。

| 原候选 | 实际目录 |
|---|---|
| 基本无害 | 三言两语｜脱口秀演员闲谈录 |
| 知行小酒馆 | 搞钱女孩 |
| 岩中花述 | 展开讲讲 |
| 天真不天真 | 世界莫名其妙物语 |
| 霓达播客 | 天才捕手FM |
| KFM98.1 | 安徽音乐广播 |
| 经典947 | 香港电台第四台 |
| 动感101 | 重庆音乐广播 |
| Love Radio 103.7 | 云南音乐广播 |
| 湖南音乐之声 | 贵州音乐广播 |
| 上海新闻广播 | 北京新闻广播 FM94.5 |

上线前在大陆家庭宽带和手机流量上验证 Pages 页面、全部节目源与浏览器播放。iPhone Safari 和 Android Chrome 各检查播客拖动、切台、断线重连、收藏和续听，电台连续收听 30 秒。当前公开网络探测与浏览器测试仅作为预验收记录。

### 本次预验收

- 现有播客各有一条以上通过 HTTPS 音频 Range 探测，播放信息已生成静态快照。
- 最终 50 路电台的主播放源分别通过了 30 秒非静音解码探测。测试网络出口在新加坡。
- 手机尺寸 Chrome 测试覆盖组合筛选、收藏、播客拖动与续听、倍速、切台及重连。另验证 CDN 阻断、2 秒超时和 SRI 不匹配时的同源 HLS 回退，以及原生 HLS 失败后切到 hls.js 的播放流程。
- 大陆三网、两端真机与生产发布仍在验收阶段。GitHub 工作流配置随源码提供。
