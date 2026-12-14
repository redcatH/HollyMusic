**English** · [简体中文](#中文)

# Security policy

## Report a vulnerability privately

[Report a vulnerability privately on GitHub](https://github.com/redcatH/HollyMusic/security/advisories/new). Keep vulnerabilities out of public issues, PRs and group messages.

Include the affected version or commit, deployment method, impact and minimal steps using test data. Redact credentials, cookies, subscription URLs, signed media links and personal information. Coordinate disclosure with maintainers so operators can update.

## Running a server

Set the administrator password on a trusted network. Use HTTPS for remote access and a separate `SETUP_TOKEN` for public setup. Keep secrets and backups private. Review third-party scripts and subscription updates before enabling them. If a secret leaks, revoke or replace it and check affected accounts.

## 中文

请通过 [GitHub 私密漏洞报告](https://github.com/redcatH/HollyMusic/security/advisories/new) 提交。请勿在公开 Issue、PR 或群聊中发布漏洞细节。

请提供受影响的版本或提交、部署方式、影响范围和使用测试数据的最小复现步骤。隐去账号凭据、Cookie、订阅地址、带签名的媒体链接和个人信息。公开前请与维护者协调，给部署者留出升级时间。

首次设置管理员密码时请使用可信网络。远程访问使用 HTTPS，公网初始化另设独立的 `SETUP_TOKEN`。妥善保管密钥和备份，启用第三方脚本及订阅更新前先检查内容。发现密钥泄露后请撤销或更换，并检查受影响的账号。
