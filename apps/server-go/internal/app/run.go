// 应用生命周期：双监听器启动、信号退出和临时资源释放

package app

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"fluxvault/server-go/internal/config"
	"fluxvault/server-go/internal/server"

	"github.com/gin-gonic/gin"
)

// Run 启动选定模式的服务，任一监听失败或收到信号时关闭所有已创建资源
func Run(c config.Config) error {
	gin.SetMode(gin.ReleaseMode)
	factory := Mock
	if c.Mode != "mock" {
		factory = Persistent
	}
	routes, cleanup, err := factory(c)
	if err != nil {
		return err
	}
	defer cleanup()
	// 两个监听器均创建成功后才开始服务，后续失败会关闭已创建监听器
	public, err := net.Listen("tcp", c.PublicAddress)
	if err != nil {
		return err
	}
	defer public.Close()
	servers := server.NewServers(routes, c.TransferTimeout())
	listeners := []net.Listener{public}
	if c.PublicAddress == c.AdminAddress {
		servers[0].Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/admin/v1/") {
				routes.Admin.ServeHTTP(w, r)
			} else {
				routes.Public.ServeHTTP(w, r)
			}
		})
		servers = servers[:1]
	} else {
		admin, err := net.Listen("tcp", c.AdminAddress)
		if err != nil {
			return err
		}
		defer admin.Close()
		listeners = append(listeners, admin)
	}

	// 退出信号和任一服务异常都会进入同一关闭流程
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errs := make(chan error, 2)
	for i, listener := range listeners {
		go func() { errs <- servers[i].Serve(listener) }()
	}
	slog.Info("FluxVault 已启动", "mode", c.Mode, "public", c.PublicAddress, "admin", c.AdminAddress)
	select {
	case <-ctx.Done():
	case err = <-errs:
	}
	// 给进行中的请求五秒退出时间，超时后强制关闭连接
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, s := range servers {
		if e := s.Shutdown(shutdown); e != nil {
			_ = s.Close()
		}
	}
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
