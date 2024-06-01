package main

import (
	"encoding/json"
	"image"
	"image/color"
	"io"
	"log"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/jezek/xgb/xproto"
	"github.com/jezek/xgbutil"
	"go.bug.st/serial"
)

const WIDTH = 120
const HEIGHT = 28
const DEF_FRAME_MS = 30
const DEF_THRESHOLD = 128

type Message struct {
	Cmd  string
	Data string
}

func cmdIn(X *xgbutil.XUtil, chFrame_ms chan<- time.Duration,
	chThreshold chan<- uint8,
	chXDrawable chan<- xproto.Drawable) {
	var msgIn Message

	dec := json.NewDecoder(os.Stdin)

	for {
		err := dec.Decode(&msgIn)
		if err == io.EOF {
			log.Println(msgIn)
			return
		}
		if err != nil {
			log.Println("Warn: ", err)
			go cmdIn(X, chFrame_ms, chThreshold, chXDrawable)
			return
		}
		if msgIn.Cmd == "frame_ms" {
			i, err := strconv.ParseUint(msgIn.Data, 10, 64)
			if err != nil {
				log.Println("Warn:", err)
			} else {
				chFrame_ms <- time.Duration(i)
			}
		} else if msgIn.Cmd == "xid" {
			i, err := strconv.ParseUint(msgIn.Data, 0, 32)
			if err != nil {
				log.Println("Warn:", err)
			} else {
				chXDrawable <- getDrawable(X, uint32(i))
			}
		} else if msgIn.Cmd == "threshold" {
			i, err := strconv.ParseUint(msgIn.Data, 10, 8)
			if err != nil {
				log.Println("Warn:", err)
			} else {
				chThreshold <- uint8(i)
			}
		}
	}
}

func main() {

	var threshold uint8 = 128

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

	var xdrawable xproto.Drawable = getDrawable(X, 0)

	cFrame_ms := make(chan time.Duration, 10)
	cThreshold := make(chan uint8, 10)
	cXDrawable := make(chan xproto.Drawable, 10)

	go cmdIn(X, cFrame_ms, cThreshold, cXDrawable)

	ticker := time.NewTicker(DEF_FRAME_MS * time.Millisecond)
	quitChannel := make(chan os.Signal, 1)
	signal.Notify(quitChannel, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		log.Println("pid-output running")
		for {
			select {
			case <-ticker.C:

				for len(cFrame_ms) > 0 {
					frame_ms := <-cFrame_ms
					ticker.Reset(frame_ms * time.Millisecond)
					log.Println("Set frame duration:", frame_ms)
				}
				for len(cThreshold) > 0 {
					threshold = <-cThreshold
					log.Println("Set threshold:", threshold)
				}
				for len(cXDrawable) > 0 {
					xdrawable = <-cXDrawable
					log.Println("Set XWindow:", xdrawable)
				}

				r, err := xproto.GetImage(X.Conn(), xproto.ImageFormatZPixmap, xdrawable, 0, 0, WIDTH, HEIGHT, 0xffffffff).Reply()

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
							log.Println("Warn: Pixel is not in RGBA")
						}
						if yval.Y > threshold {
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
			case <-quitChannel:
				ticker.Stop()
				return
			}
		}
	}()
	<-quitChannel
}

func getDrawable(X *xgbutil.XUtil, xid uint32) xproto.Drawable {
	if xid > 0 {
		return xproto.Drawable(xid)
	} else {
		return xproto.Drawable(X.RootWin())
	}
}
