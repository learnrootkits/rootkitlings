package main

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/learnrootkits/rootkitlings/internal/build"
	"github.com/learnrootkits/rootkitlings/internal/catalog"
	"github.com/learnrootkits/rootkitlings/internal/tui"
	"github.com/learnrootkits/rootkitlings/internal/validate"
)

const (
	barWidth  = 24
	ruleWidth = 56
)

// screen is what watch shows for one exercise.
type screen struct {
	ex          *catalog.Exercise
	path        string // where the instructions are
	done, total int
	elapsed     time.Duration
	headline    string
	body        string
	passed      bool
}

func rule() string { return "  " + tui.Dim(strings.Repeat("─", ruleWidth)) + "\n" }

// header is also shown alone, while the check runs.
func (s screen) header() string {
	filled := barWidth * s.done / s.total
	checked := ""
	if s.elapsed != 0 {
		checked = fmt.Sprintf("   checked in %.1f s", s.elapsed.Seconds())
	}
	return fmt.Sprintf("\n  %s  %s%s  %d/%d\n\n  %s\n  %s\n%s\n",
		tui.Bold("rootkitlings"),
		tui.Green(strings.Repeat("━", filled)), tui.Dim(strings.Repeat("─", barWidth-filled)),
		s.done, s.total,
		tui.Bold(s.ex.Code+"  "+s.ex.Title),
		tui.Dim(s.path+checked),
		rule())
}

func (s screen) String() string {
	keys := [][2]string{{"save", "check"}, {"r", "check again"}, {"l", "list"}, {"d", "read"}, {"q", "quit"}}
	if s.passed {
		keys[0] = [2]string{"n", "next"}
	}
	var footer []string
	for _, key := range keys {
		footer = append(footer, tui.Bold(key[0])+" "+tui.Dim(key[1]))
	}
	return s.header() + "  " + s.headline + "\n\n" + s.body + "\n" + rule() +
		"  " + strings.Join(footer, "   ") + "\n"
}

// verdict explains the result of a check. TODOs are work to do, not mistakes.
func verdict(directory string, todos []validate.TODO, err error) (headline, body string) {
	var broken *build.CompileError
	switch {
	case errors.As(err, &broken):
		headline = tui.Red("[-] Does not compile")
		body = indent(broken.Output)
	case errors.Is(err, validate.ErrChecks):
		headline = tui.Red("[-] Not yet")
	case err != nil && (len(todos) == 0 || !errors.Is(err, build.ErrNoModule)):
		headline = tui.Red("[-] Could not check")
		body = indent(err.Error())
	case len(todos) != 0:
		headline = tui.Yellow("[ ] Your turn")
	default:
		headline = tui.Green("[+] Exercise passed")
	}
	if len(todos) != 0 && body != "" {
		body += "\n"
	}
	for _, todo := range todos {
		file := strings.TrimPrefix(todo.File, directory+"/")
		body += fmt.Sprintf("  %s   %s\n", tui.Dim(fmt.Sprintf("%s:%d", file, todo.Line)), todo.Text)
	}
	return headline, body
}

func indent(text string) string {
	return "  " + strings.ReplaceAll(strings.TrimSpace(text), "\n", "\n  ") + "\n"
}
