package main

import (
	"log"
	"time"

	"go.bug.st/serial"

	"github.com/jezek/xgb/xproto"

	"image"
	"image/color"

	"github.com/jezek/xgbutil"
)

const WIDTH = 120
const HEIGHT = 28

func main() {

	mode := &serial.Mode{
		BaudRate: 1000000,
	}
	port, err := serial.Open("/dev/ttyAMA3", mode)
	if err != nil {
		log.Fatal(err)
	}

	X, err := xgbutil.NewConnDisplay(":0")
	if err != nil {
		log.Fatal(err)
	}

	for range time.Tick(30 * time.Millisecond) {
		r, err := xproto.GetImage(X.Conn(), xproto.ImageFormatZPixmap, xproto.Drawable(X.RootWin()), 300, 300, WIDTH, HEIGHT, 0xffffffff).Reply()

		if err != nil {
			log.Fatal(err)
		}

		img := image.NewRGBA(image.Rect(0, 0, WIDTH-1, HEIGHT-1))
		img.Pix = r.Data
		img.Stride = 480

		var thisByte byte = 0
		var allBytes [WIDTH * HEIGHT / 8]byte

		i := 0 // Bit counter
		j := 0 // Byte counter

		for y := 0; y < HEIGHT; y++ {
			for x := WIDTH - 1; x >= 0; x-- {
				pixel := img.At(x, y)
				grey := color.GrayModel.Convert(pixel)
				yval, ok := grey.(color.Gray)
				if !ok {
					log.Fatalln("Pixel is not in RGBA")
				}
				if yval.Y > 99 {
					thisByte++
				}
				if i < 7 {
					thisByte <<= 1
					i++
				} else {
					allBytes[j] = thisByte
					thisByte = 0
					i = 0
					j++
				}
			}
		}

		n, err := port.Write(allBytes[:])
		if err != nil {
			log.Fatal(err)
		}
		_ = n
		//	log.Printf("Sent %v bytes\n", n)

	}

}
