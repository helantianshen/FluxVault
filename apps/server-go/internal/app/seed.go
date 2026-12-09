// 演示种子：建立本地 mock 文件和可排查的失败状态

package app

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"strings"
	"time"

	"fluxvault/server-go/internal/modules/file"
	"fluxvault/server-go/internal/modules/identity"
)

func makeSamplePNG(c1, c2 color.RGBA) []byte {
	img := image.NewRGBA(image.Rect(0, 0, 120, 80))
	for y := 0; y < 80; y++ {
		for x := 0; x < 120; x++ {
			t := float64(x+y) / 200.0
			r := uint8(float64(c1.R)*(1-t) + float64(c2.R)*t)
			g := uint8(float64(c1.G)*(1-t) + float64(c2.G)*t)
			b := uint8(float64(c1.B)*(1-t) + float64(c2.B)*t)
			img.SetRGBA(x, y, color.RGBA{R: r, G: g, B: b, A: 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// seedFiles 通过业务服务建立正文，并显式构造 pending/deleting 演示元数据
func seedFiles(ctx context.Context, service *file.Service, repo file.Repository) error {
	for _, imgSeed := range []struct {
		name, instance, visibility string
		c1, c2                     color.RGBA
	}{
		{"测试图片_海蓝渐变.png", "s3-main", "public", color.RGBA{34, 139, 230, 255}, color.RGBA{121, 80, 242, 255}},
		{"测试图片_翠绿图标.png", "tg-archive", "public", color.RGBA{18, 184, 134, 255}, color.RGBA{34, 139, 230, 255}},
		{"测试图片_晚霞封面.png", "s3-main", "public", color.RGBA{250, 82, 82, 255}, color.RGBA{253, 126, 20, 255}},
	} {
		data := makeSamplePNG(imgSeed.c1, imgSeed.c2)
		if _, err := service.Upload(ctx, identity.Principal{Admin: true}, file.UploadInput{
			Name: imgSeed.name, InstanceID: imgSeed.instance, Visibility: imgSeed.visibility,
			ContentType: "image/png", Body: bytes.NewReader(data),
		}); err != nil {
			return err
		}
	}
	for _, seed := range []struct{ name, instance, visibility, content string }{
		{"欢迎使用 FluxVault.txt", "s3-main", "public", "FluxVault mock environment. No cloud services are connected.\n"},
		{"版本说明.md", "gh-release", "public", "# FluxVault Mock\n\nGo 与 Worker 使用相同接口契约。\n"},
		{"归档清单.json", "tg-archive", "private", "{\"environment\":\"mock\",\"files\":[]}\n"},
		{"删除重试示例.txt", "s3-main", "private", "这是用于查看 deleting 状态的本地演示记录。\n"},
	} {
		f, err := service.Upload(ctx, identity.Principal{Admin: true}, file.UploadInput{
			Name: seed.name, InstanceID: seed.instance, Visibility: seed.visibility,
			ContentType: "text/plain", Body: strings.NewReader(seed.content),
		})
		if err != nil {
			return err
		}
		if seed.name == "删除重试示例.txt" {
			if _, err = repo.BeginDelete(ctx, f.ID); err != nil {
				return err
			}
			if err = repo.RecordFailure(ctx, f.ID, "storage_failure"); err != nil {
				return err
			}
		}
	}
	now := time.Now().UTC()
	return repo.CreateFile(ctx, file.File{
		ID: "mock-pending-upload", Name: "待确认上传示例.txt", ContentType: "text/plain",
		InstanceID: "s3-main", OwnerID: "system", Visibility: "private", State: "pending",
		LastError: "storage_failure", CreatedAt: now, UpdatedAt: now,
	})
}
