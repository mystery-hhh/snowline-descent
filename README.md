# SNOWLINE / 雪线速降

- **模板名称**：SNOWLINE（雪线速降）
- **分类**：3D 竞速场景 / 互动游戏演示
- **用途**：一个可直接运行的 WebGL 高山单板速降 demo，包含 2.06 公里雪道、二十四道旗门、跳台空翻、滑水终点与计分系统。适合作为 3D 互动落地页、竞速游戏原型或 Remix 素材。
- **技术栈**：React 19 + TypeScript + Vite 7 + Three.js 0.180

---

## 运行与构建

需要 Node.js ≥ 22.12.0。

```bash
# 安装依赖
npm install

# 开发服务器（含 HMR）
npm run dev
# 默认监听 http://127.0.0.1:5193/

# 类型检查
npm run build
# 等价于 tsc --noEmit && vite build

# 仅构建静态产物到 dist/
npx vite build

# 预览生产构建
npm run preview
```

构建产物在 `dist/` 目录，可直接部署到任意静态托管服务。项目已设置 `base: './'`，资源使用相对路径。

---

## 已有功能

- **完整 3D 场景**：程序化地形、山脉环、树林、云体、跳台、旗门与终点水池。
- **核心玩法**：键盘 ← → 转向、空格起跳、双击空格空翻、按住空格滑水；移动端支持触屏转向/起跳。
- **物理与计分**：固定步长物理、三段难度（初/中/高级道）、连击倍率、冰晶收集、小乌龟障碍、跳台/滑水/终点评分。
- **HUI 界面**：透明玻璃态 HUD、暂停面板、结算卡片、设置按钮（音效、减弱动态）。
- **首页交互**：橙色「开始速降」贴纸按钮，桌面 hover 撕落动画；无背板品牌标识；响应式布局。
- **无障碍**：按钮具备正确 aria 属性，支持键盘 Tab / Enter 操作，尊重系统减弱动态偏好。
- **质量分级**：桌面与移动自动切换渲染质量（DPR、粒子数、阴影分辨率）。

---

## 项目结构

```
.
├── index.html              # 入口 HTML
├── package.json            # 依赖与脚本
├── tsconfig.json           # TypeScript 配置
├── vite.config.ts          # Vite 配置（base: './'）
├── LICENSE                 # 项目许可证
├── licenses/               # 第三方与素材许可证
│   └── THIRD-PARTY-NOTICES.txt
├── public/                 # 静态资源（构建时直接复制）
│   ├── fonts/              # Lilita One 显示字体
│   └── models/             # 原创 GLB 模型
├── src/
│   ├── config.ts           # 品牌、文案、配色、物理、关卡等集中配置
│   ├── main.tsx            # React 应用入口
│   ├── model-preview.ts    # 模型预览辅助
│   ├── game/               # 核心玩法逻辑
│   ├── scene/              # Three.js 场景、模型、材质、天空
│   └── ui/                 # React 组件与样式
├── scripts/                # 浏览器验证脚本（CDP）
├── tests/                  # 单元测试
└── dist/                   # 构建产物（运行 npm run build 后生成）
```

---

## 外部依赖

运行时：

- `react` 19.1.1
- `react-dom` 19.1.1
- `three` 0.180.0

开发时：

- `vite` 7.1.7
- `@vitejs/plugin-react` 5.0.4
- `typescript` 5.9.2
- `tsx` 4.20.6

完整列表见 `package.json`。所有依赖均可通过 `npm install` 获取。

---

## 素材来源与授权

- **3D 模型**（`public/models/*.glb`）：本项目原创，包含骑手、雪板、山脉、云、树、岩石、旗帜。未使用第三方模型。
- **字体**（`public/fonts/lilita-one.ttf`）：Lilita One，SIL Open Font License 1.1，完整授权见 `public/fonts/OFL.txt`。
- **代码与着色器**：原创，MIT 许可证见 `LICENSE`。
- **无外部图片/音频临时链接**：所有素材均内置在项目内，无需网络资源即可运行。

详见 `licenses/THIRD-PARTY-NOTICES.txt`。

---

## 如何 Remix / 替换内容

几乎所有可替换内容都集中在 `src/config.ts`：

| 内容 | 位置 |
|---|---|
| 品牌名称、标题、副标题、标语 | `CONFIG.brand` |
| 全部界面文案 | `CONFIG.text` |
| 光照、天空、雪、树木、UI 配色 | `CONFIG.colors`、`CONFIG.lighting` |
| 赛道长度、阶段划分、难度倍率 | `CONFIG.course`、`CONFIG.stages` |
| 物理参数（速度、转向、跳跃） | `CONFIG.physics` |
| 跳台与滑水参数 | `CONFIG.kicker`、`CONFIG.water` |
| 得分规则 | `CONFIG.scoring`、`CONFIG.combo` |
| 画质分级 | `CONFIG.quality` |

**步骤示例**：

1. 打开 `src/config.ts`。
2. 修改 `CONFIG.brand.headline` 改变首页大标题；修改 `CONFIG.text.start` 改变开始按钮文字。
3. 调整 `CONFIG.colors.skyTop` / `CONFIG.colors.snow` 等即可改变整体色调。
4. 替换 `public/models/*.glb` 即可更换 3D 角色或场景元素（需保持模型命名与结构一致，或同步修改 `src/scene/` 中的加载代码）。
5. 重新运行 `npm run dev` 或 `npm run build`。

**注意**：本项目使用 WebGL 2 与程序化生成逻辑，替换 3D 模型时建议保留原有动画 clip 名称与骨骼结构，或同步更新 `src/scene/` 中的动画绑定。

---

## 浏览器验证

项目提供基于 Chrome DevTools Protocol 的验证脚本，用于在真实浏览器中检查首页布局、贴纸动画、键盘/触屏交互与多视口适配。

```bash
# 需先启动开发服务器，并指定 CDP 端口
CDP_PORT=9479 npx tsx scripts/verify-browser.mjs sticker
CDP_PORT=9479 npx tsx scripts/verify-browser.mjs cover
```

单元测试：

```bash
npm test
```

---

## 封面截图

下图来自实际运行的开发服务器（桌面端 1440×900），非生成效果图：

![封面截图](./cover.png)
