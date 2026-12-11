package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
	"runtime"
)

// trayIcon draws the dark-green radar icon at runtime, so no binary asset is needed.
// Windows wants .ico data; PNG-in-ICO works on Vista and later.
func trayIcon() []byte {
	const size = 32
	p := renderRadar(size)
	if runtime.GOOS == "windows" {
		return wrapICO(p, size)
	}
	return p
}

func renderRadar(size int) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	const ss = 4 // 4x4 supersampling for smooth edges
	c := float64(size) / 2
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var r, g, b, a float64
			for sy := 0; sy < ss; sy++ {
				for sx := 0; sx < ss; sx++ {
					px := float64(x) + (float64(sx)+0.5)/ss
					py := float64(y) + (float64(sy)+0.5)/ss
					cr, cg, cb, ca := radarPixel(px-c, py-c, c)
					r += cr * ca
					g += cg * ca
					b += cb * ca
					a += ca
				}
			}
			if a == 0 {
				continue
			}
			img.SetNRGBA(x, y, color.NRGBA{
				R: uint8(r/a*255 + 0.5),
				G: uint8(g/a*255 + 0.5),
				B: uint8(b/a*255 + 0.5),
				A: uint8(a/(ss*ss)*255 + 0.5),
			})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func mix(a, b, t float64) float64 { return a + (b-a)*t }

// radarPixel returns straight (non-premultiplied) RGBA in 0..1 for an offset from the centre.
func radarPixel(dx, dy, rad float64) (r, g, b, a float64) {
	d := math.Hypot(dx, dy)
	if d > rad-0.5 {
		return 0, 0, 0, 0
	}
	r, g, b, a = 4.0/255, 20.0/255, 11.0/255, 1               // #04140B disc
	line := func() { r, g, b = 20.0/255, 82.0/255, 50.0/255 } // #145232
	for _, rr := range []float64{rad * 0.30, rad * 0.62, rad * 0.92} {
		if math.Abs(d-rr) < 0.55 {
			line()
		}
	}
	if math.Abs(dx) < 0.4 || math.Abs(dy) < 0.4 {
		line()
	}
	// sweep: leading edge at 110 degrees (clockwise from up), glow trailing behind it
	ang := math.Atan2(dx, -dy)
	lo, hi := 20*math.Pi/180, 110*math.Pi/180
	if ang >= lo && ang <= hi {
		t := (ang - lo) / (hi - lo)
		k := t * 0.7
		r, g, b = mix(r, 34.0/255, k), mix(g, 197.0/255, k), mix(b, 94.0/255, k) // #22C55E
		if hi-ang < 0.07 {
			r, g, b = 34.0/255, 197.0/255, 94.0/255
		}
	}
	// blip
	bd, ba := rad*0.62, 70*math.Pi/180
	if math.Hypot(dx-bd*math.Sin(ba), dy+bd*math.Cos(ba)) < 2.2 {
		r, g, b = 74.0/255, 222.0/255, 128.0/255 // #4ADE80
	}
	return r, g, b, a
}

func wrapICO(pngData []byte, size int) []byte {
	var b bytes.Buffer
	b.Write([]byte{0, 0, 1, 0, 1, 0})                     // reserved, type = icon, 1 image
	b.Write([]byte{byte(size), byte(size), 0, 0})         // width, height, palette, reserved
	_ = binary.Write(&b, binary.LittleEndian, uint16(1))  // colour planes
	_ = binary.Write(&b, binary.LittleEndian, uint16(32)) // bits per pixel
	_ = binary.Write(&b, binary.LittleEndian, uint32(len(pngData)))
	_ = binary.Write(&b, binary.LittleEndian, uint32(22)) // data offset
	b.Write(pngData)
	return b.Bytes()
}
