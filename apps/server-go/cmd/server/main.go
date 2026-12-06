// 服务命令入口：解析配置位置并调用应用生命周期

// fluxvault-server 启动本地 Native 双 API 服务
package main

import (
	"flag"
	"log/slog"
	"os"

	"fluxvault/server-go/internal/app"
	"fluxvault/server-go/internal/config"
)

func run() error {
	path := flag.String("config", "", "YAML 配置路径")
	check := flag.Bool("check-config", false, "校验配置并退出")
	showAdmin := flag.Bool("show-admin", false, "显示初始管理员用户名")
	resetAdmin := flag.Bool("reset-admin-password", false, "从标准输入读取新管理员密码")
	listKeys := flag.Bool("list-api-keys", false, "列出 API Key 的前缀和状态")
	flag.Parse()
	c, err := config.Load(*path)
	if err != nil {
		return err
	}
	if *check {
		return nil
	}
	if *resetAdmin {
		return app.ManageAdministrator(c, os.Stdin, false)
	}
	if *showAdmin {
		return app.ManageAdministrator(c, nil, false)
	}
	if *listKeys {
		return app.ManageAdministrator(c, nil, true)
	}
	return app.Run(c)
}

func main() {
	if err := run(); err != nil {
		slog.Error("服务启动或运行失败", "error", err)
		os.Exit(1)
	}
}
