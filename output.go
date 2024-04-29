package main

import (
	"log"

	//"go.bug.st/serial"

	"github.com/jezek/xgb/xproto"

	"github.com/jezek/xgbutil"
	"github.com/jezek/xgbutil/xevent"
	"github.com/jezek/xgbutil/xgraphics"
)

func main() {

	// mode := &serial.Mode{
	// 	BaudRate: 115200,
	// }
	// port, err := serial.Open("/dev/ttyAMA3", mode)
	// if err != nil {
	// 	log.Fatal(err)
	// }

	X, err := xgbutil.NewConnDisplay(":0")
	if err != nil {
		log.Fatal(err)
	}

	r, err := xproto.GetImage(X.Conn(), 0, 0, 0, 0, 0, 0, 0).Reply()

	if err != nil {
		log.Fatal(err)
	}

	data := r.Data

	// Use the "NewDrawable" constructor to create an xgraphics.Image value
	// from a drawable. (Usually this is done with pixmaps, but drawables
	// can also be windows.)
	ximg, err := xgraphics.NewDrawable(X, xproto.Drawable(X.RootWin()))
	if err != nil {
		log.Fatal(err)
	}

	// Shows the screenshot in a window.
	ximg.XShowExtra("Screenshot", true)

	//	If you'd like to save it as a png, use:
	err = ximg.SavePng("screenshot.png")
	if err != nil {
		log.Fatal(err)
	}

	xevent.Main(X)

	// n, err := port.Write([]byte("10,20,30\n\r"))
	// if err != nil {
	// 	log.Fatal(err)
	// }
	// fmt.Printf("Sent %v bytes\n", n)

	// buff := make([]byte, 100)
	// for {
	// 	n, err := port.Read(buff)
	// 	if err != nil {
	// 		log.Fatal(err)
	// 		break
	// 	}
	// 	if n == 0 {
	// 		fmt.Println("\nEOF")
	// 		break
	// 	}
	// 	fmt.Printf("%v", string(buff[:n]))
	// }

}
