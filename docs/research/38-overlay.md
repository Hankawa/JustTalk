# 38 · 在其他窗口上看通话字幕（Windows 0.6.32）

从 0.6.33 起，在通话工具栏点击「悬浮字幕」或按 Ctrl + Shift + F9。设置 → 语言可调节，通话外可预览。未指定显示器时跟随主窗口。快捷键只在通话中注册，被占用时仍可用界面按钮。仅译文模式等译文，未翻译的发言不显示。想同时听懂同语言的朋友就用双语。

- 阅读当前通话的 Line，排除自己、屏蔽和频道隐藏的人以及非语音事件。只读最近 12 条的变化，保留两条可见发言，按 key 更新草稿、修订和译文，随文本长度停留约 4.5–12 秒。播音状态变化不续期。长句优先显示末尾，完整内容留在通话时间线。悬浮窗不接收语音或身份密钥，不触发推理或传输。
- 只在有内容或预览时首次创建独立的沙箱窗口。只用 textContent 写入，隐藏时清空，关闭功能、通话结束或主页面退出时销毁。通过 Windows 内容保护请求排除录屏，不能保证所有录屏工具都会遵守。依据 [Electron 鼠标穿透](https://www.electronjs.org/docs/latest/tutorial/custom-window-interactions)、[全局快捷键](https://www.electronjs.org/docs/latest/api/global-shortcut)。
- 优先窗口化、无边框窗口。不向游戏注入代码。独占全屏可能遮住字幕，参见 [Microsoft 对全屏模式的说明](https://devblogs.microsoft.com/directx/demystifying-full-screen-optimizations/)。不提供头显内图层。
- 测试方法：单元测试覆盖时间、过滤和模式。test/e2e/overlay.mjs 用独立数据目录、无模型、关闭 GPU 加速的 Electron 实例和虚构对话，检查预览、置顶、Windows 穿透标志、焦点、最小化后的字幕修订、两位说话人、透明度、长句和快捷键注册与释放。快捷键回调通过 IPC 模拟，未向用户桌面发送按键或鼠标事件。尚未实测 VRChat、游戏帧率、混合 DPI 切屏或独占全屏。
