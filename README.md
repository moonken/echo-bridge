# 声桥 · Echo Bridge

中英双向对讲与字幕工具。先点「准备对讲」，再按住说话、松手翻译。也支持点按录音、文字试译、字幕 TXT 导出，以及适合跟读的慢速朗读。桌面有连续听译模式。

## 使用与隐私

无需账户。语音识别依赖浏览器和麦克风授权，部分浏览器使用在线语音识别服务。文字翻译优先使用浏览器内置模型；不支持时，打开页面会自动下载当前方向的 [中文→英文](https://huggingface.co/Xenova/opus-mt-zh-en) 或 [英文→中文](https://huggingface.co/Xenova/opus-mt-en-zh) 语言包，模型配置从 [HF-Mirror 社区镜像](https://beta.hf-mirror.com/) 获取，模型大文件由 [HF-Mirror 下载镜像](https://hf-mirror.net/) 直接提供；不回退原站，也不跟随模型请求的跳转。下载期间进度可见，只能取消；下载完成后在浏览器本机运行。本站不接收或存储语音和字幕。首次下载建议用 Wi-Fi。

## 本地运行

用 HTTP 静态服务器打开仓库根目录，例如 `python3 -m http.server 8000`，然后打开 `http://localhost:8000`。线上麦克风需要 HTTPS。GitHub Pages 可直接从 `main` 的根目录发布这四个运行文件，无需构建。
