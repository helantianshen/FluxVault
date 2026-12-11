package file

import (
	"bytes"
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"

	"fluxvault/server-go/internal/fault"

	_ "golang.org/x/image/bmp"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const maxPreviewPixels = 12 << 20

// resizePreview 先限制解码尺寸，再等比缩小；有透明通道时保留透明度。
func hasAlphaTransparency(img *image.NRGBA) bool {
	pix := img.Pix
	for i := 3; i < len(pix); i += 4 {
		if pix[i] < 255 {
			return true
		}
	}
	return false
}

func resizePreview(data []byte, contentType string, edge int) ([]byte, string, error) {
	// AVIF / SVG / ICO 交由浏览器原生解码；GIF 详情图保留原始动画
	switch {
	case contentType == "image/avif", contentType == "image/svg+xml", contentType == "image/x-icon":
		return data, contentType, nil
	case contentType == "image/gif" && edge > 200:
		return data, contentType, nil
	}
	unavailable := fault.New("preview_unavailable", "无法生成缩略预览，请下载原图查看")
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width < 1 || config.Height < 1 {
		return nil, "", unavailable
	}
	if config.Width > 8192 || config.Height > 8192 || config.Width > maxPreviewPixels/config.Height {
		return nil, "", fault.New("preview_unavailable", "图片像素超出缩略预览上限，请下载原图查看")
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", unavailable
	}
	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if width != config.Width || height != config.Height {
		return nil, "", unavailable
	}
	longest := max(width, height)
	if longest > edge {
		width = max(1, width*edge/longest)
		height = max(1, height*edge/longest)
	}
	dst := image.NewNRGBA(image.Rect(0, 0, width, height))
	draw.ApproxBiLinear.Scale(dst, dst.Bounds(), src, bounds, draw.Src, nil)
	var out bytes.Buffer
	outputType := "image/png"
	if contentType == "image/jpeg" || !hasAlphaTransparency(dst) {
		outputType = "image/jpeg"
		quality := 80
		if edge <= 200 {
			quality = 75
		}
		err = jpeg.Encode(&out, dst, &jpeg.Options{Quality: quality})
	} else {
		encoder := png.Encoder{CompressionLevel: png.BestSpeed}
		err = encoder.Encode(&out, dst)
	}
	if err != nil {
		return nil, "", unavailable
	}
	return out.Bytes(), outputType, nil
}
