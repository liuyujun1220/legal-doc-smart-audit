# 多人共享部署说明

让多人通过同一网址使用「法律文书智能审校」，且审校、联网检索等功能均可用。

---

## 方案二：GitHub + Vercel（推荐，获得 https 网址，多人直接打开即用）

项目已按 Vercel 部署配置好，你只需把代码推到 GitHub，再在 Vercel 里「从 GitHub 导入」即可自动构建并得到一个 **https 开头的网址**，分享给同事即可使用，审校与联网检索均可用。

### 第一步：把代码放到 GitHub

1. 打开 [https://github.com/new](https://github.com/new)，新建一个仓库（例如名字填 `legal-doc-smart-audit`），**不要**勾选「Add a README」，建好后记下仓库地址（如 `https://github.com/你的用户名/legal-doc-smart-audit`）。
2. 在本机**项目文件夹**里打开终端（或 Cursor 的终端），依次执行（把下面的仓库地址换成你自己的）：

```bash
cd /Users/liuyujun/Downloads/legal-doc-smart-audit
git init
git add .
git commit -m "init: 法律文书智能审校"
git branch -M main
git remote add origin https://github.com/你的用户名/legal-doc-smart-audit.git
git push -u origin main
```

- 若提示要登录 GitHub，按提示在浏览器完成登录或使用 Personal Access Token。
- 若本机从没配置过 git，可先执行：  
  `git config --global user.email "你的邮箱"`  
  `git config --global user.name "你的名字"`

### 第二步：在 Vercel 里部署

1. 打开 [https://vercel.com](https://vercel.com)，用 GitHub 账号登录。
2. 点击 **Add New… → Project**，在列表里找到刚推送的 **legal-doc-smart-audit**（或你的仓库名），点 **Import**。
3. **不要改**「Build Command」和「Output Directory」（已用项目里的 `vercel.json` 配置好），直接点 **Deploy**。
4. 等一两分钟，部署完成后会给你一个地址，形如：  
   **`https://legal-doc-smart-audit-xxx.vercel.app`**

把这个地址发给同事，大家用浏览器打开即可使用；每人首次使用前在页面「设置与模型」里填自己的**阿里云通义 API Key** 和（若用联网检索）**阿里云 IQS API Key** 即可，密钥只存在各自浏览器里。

---

## 方案一：在一台可被大家访问的电脑/服务器上部署

建议选一台**公司内网里大家都能访问到的电脑**（或内网服务器），在该机器上执行：

### 1. 安装依赖并构建

```bash
cd /path/to/legal-doc-smart-audit
npm install
npm run build
```

### 2. 启动服务

```bash
npm start
```

终端会显示类似：

- 本机访问: `http://localhost:3000`
- 局域网访问: `http://<本机IP>:3000`

### 3. 把网址分享给同事

- **同一台电脑**：浏览器打开 `http://localhost:3000`
- **其他电脑（同一内网）**：浏览器打开 `http://<部署机IP>:3000`  
  例如部署机 IP 为 `192.168.1.100`，则访问 `http://192.168.1.100:3000`

查看本机 IP（部署机）：

- Windows: 命令行执行 `ipconfig`，看「IPv4 地址」
- Mac: 系统设置 → 网络 → 本机 IP，或终端执行 `ifconfig | grep "inet "`

---

## 二、保证所有功能有效

- **审校（通义）**：每人浏览器里会直连阿里云。需保证**每台访问该网址的电脑**所在网络能访问 `dashscope.aliyuncs.com`（或你选的区域域名）。若公司有出站白名单，请把对应阿里云域名加入白名单。
- **联网检索**：已通过本部署服务做代理，只要**部署这台机器**能访问 `cloud-iqs.aliyuncs.com` 即可，其他同事通过你分享的网址访问时，联网检索会经该机转发，无需每台电脑单独开通。
- **API Key**：每人首次打开页面后，在「设置与模型」里填写自己的**阿里云通义 API Key** 和（若用联网检索）**阿里云 IQS API Key**，密钥仅保存在各自浏览器中，不会上传到服务器。

---

## 三、可选：改端口或长期后台运行

- **改端口**：启动前设置环境变量，例如  
  `PORT=8080 npm start`  
  则访问地址为 `http://<IP>:8080`。
- **长期后台运行**（部署机不关）：
  - Windows：可用 NSSM 等将 `node server.mjs` 注册为服务；
  - Mac/Linux：可用 `nohup npm start &` 或 systemd 等做成服务。

按上述步骤部署后，把 `http://<部署机IP>:3000` 发给同事即可多人使用，并保证审校与联网检索均可用。
