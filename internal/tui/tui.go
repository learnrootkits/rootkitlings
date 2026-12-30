package tui

import (
	"fmt"
	"io"
	"os"
)

var useColor = os.Getenv("NO_COLOR") == ""

const (
	reset  = "\033[0m"
	green  = "\033[32m"
	red    = "\033[31m"
	yellow = "\033[33m"
	cyan   = "\033[36m"
	bold   = "\033[1m"
	dim    = "\033[2m"
)

func c(color, s string) string {
	if !useColor {
		return s
	}
	return color + s + reset
}

// Out receives every message.
var Out io.Writer = os.Stdout

// Live, when set, receives progress messages instead of Out.
var Live func(message string)

func Bold(s string) string   { return c(bold, s) }
func Dim(s string) string    { return c(dim, s) }
func Green(s string) string  { return c(green, s) }
func Red(s string) string    { return c(red, s) }
func Yellow(s string) string { return c(yellow, s) }

func Pass(msg string, args ...any) { fmt.Fprintf(Out, "  "+Green("[+]")+" "+msg+"\n", args...) }
func Fail(msg string, args ...any) { fmt.Fprintf(Out, "  "+Red("[-]")+" "+msg+"\n", args...) }
func Warn(msg string, args ...any) { fmt.Fprintf(Out, "  "+Yellow("[!]")+" "+msg+"\n", args...) }

func Detail(msg string, args ...any) { fmt.Fprintf(Out, "      "+Dim(msg)+"\n", args...) }

// Info and Done report progress: a step that starts, and a step that ended.
func Info(msg string, args ...any) { progress(c(cyan, "[*]"), msg, args) }
func Done(msg string, args ...any) { progress(Green("[+]"), msg, args) }

func progress(marker, msg string, args []any) {
	message := fmt.Sprintf(msg, args...)
	if Live != nil {
		Live(message)
		return
	}
	fmt.Fprintf(Out, "  %s %s\n", marker, message)
}

func Fatal(msg string, args ...any) {
	Fail(msg, args...)
	os.Exit(1)
}

func Banner(lines []string) {
	fmt.Fprintln(Out)
	for _, line := range lines {
		fmt.Fprintln(Out, Green(line))
	}
	fmt.Fprintln(Out)
}
