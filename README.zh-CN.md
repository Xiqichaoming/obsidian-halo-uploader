# Obsidian Halo Uploader 插件

此插件基于插件(https://github.com/halo-dev/halo)开发（可以让你将 Obsidian 文档发布到 [Halo]）
我们加入了自动上传图片的功能，需要令牌提供附件管理的权限

[English](./README.md)

## 新增功能

内置“自动上传图片并替换链接”能力：

- 发布前自动上传正文中的本地图片，并将链接替换为 Halo 站点可访问地址
- 支持语法：Markdown 内联、HTML <img>、Obsidian Wikilink、Markdown 引用式图片
- 可选：将 Wikilink 转为 Markdown 图片，便于 markdown-it 渲染
- 支持跨会话缓存（按 路径|大小|修改时间），避免重复上传未变化图片
- 失败策略：上传失败时可选择跳过继续或中止发布
- 针对 Halo 返回结构的鲁棒解析（accessUrls、links、annotations storage.halo.run/uri 等），并将相对路径归一为绝对地址
- 设置更简洁：移除了假上传（dry-run）与存储策略（policyName）输入，默认使用服务器的存储策略

---
以下为原插件说明

## 预览

![settings](./images/settings-zh.png)

![commands](./images/commands-zh.png)

## 使用

1. 在 Obsidian 的社区插件市场中搜索 **Halo**。
2. 点击 **安装**。
3. 进入设置 -> 社区插件 -> Halo。
   - 若需自动处理图片，请开启“自动上传本地图片”
   - 可选：开启跨会话缓存、启用 Wikilink → Markdown 转换、调整允许的扩展名与大小限制
4. 创建一个新站点：
   1. 站点名称：站点的名称，可选。
   2. 站点 URL：站点的 URL，例如 `https://example.com`。
   3. 个人访问令牌：
      你的 Halo 站点的个人访问令牌，需要具有 `文章管理` 权限。

      ![PAT](./images/pat-zh.png)

      有关个人访问令牌的更多信息，请参阅：[个人令牌](https://docs.halo.run/user-guide/user-center#%E4%B8%AA%E4%BA%BA%E4%BB%A4%E7%89%8C)
   4. 设置为默认：将该站点设置为默认站点。

5. 打开要发布的笔记，并运行命令。
6. 所有可用的命令：
   - **Halo: 发布到 Halo**：将当前笔记发布到 Halo。
   - **Halo: 发布到 Halo（使用默认配置）**：将当前文档发布到默认站点。
   - **Halo: 从 Halo 拉取文档**：从 Halo 拉取文章到 Obsidian。
   - **Halo: 从 Halo 更新内容**：从 Halo 更新当前文档的内容。

发布时将弹出统计 Notice，展示图片处理概览（总数/已解析/已上传/缓存命中/失败/已替换）。

## 开发

1. [创建一个新的 Obsidian 仓库](https://help.obsidian.md/Getting+started/Create+a+vault)用于开发。
2. 将此仓库克隆到新创建的文库的 **plugins 文件夹** 中。

   ```bash
   cd path/to/vault/.obsidian/plugins

   git clone <https://github.com/ruibaby/obsidian-halo>
   ```

3. 安装依赖

   ```bash
   cd obsidian-halo

   npm install
   ```

4. 构建插件

   ```bash
   npm run dev
   ```

5. 重新加载 Obsidian 并在设置中启用插件。

## 致谢

- [obsidian-wordpress](https://github.com/devbean/obsidian-wordpress): 最初的想法来源于这个仓库。

## TODO

- [x] 国际化
- [x] 上传图片
- [x] 发布此插件到 Obsidian 社区
