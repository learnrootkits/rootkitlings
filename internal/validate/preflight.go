package validate

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/learnrootkits/rootkitlings/internal/catalog"
)

// TODO is one unfinished step in a learner file. File is relative to the
// repository.
type TODO struct {
	File   string
	Line   int
	Column int
	Text   string
}

// CheckWorkspace reports unfinished learner work before a command invokes a
// compiler or boots a VM. Reference workspaces do not contain learner TODOs.
func CheckWorkspace(root string, ex *catalog.Exercise) error {
	if ex.Reference {
		return nil
	}
	locations, err := RemainingTODOs(root, ex)
	if err != nil {
		return fmt.Errorf("scan learner TODOs: %w", err)
	}
	if len(locations) == 0 {
		return nil
	}
	return unfinishedError(locations)
}

// RemainingTODOs lists the learner TODOs of ex.
func RemainingTODOs(root string, ex *catalog.Exercise) ([]TODO, error) {
	var locations []TODO
	for _, relative := range ex.EditableFiles {
		path := filepath.Join(ex.Source, relative)
		displayPath, err := filepath.Rel(root, path)
		if err != nil {
			return nil, err
		}
		file, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		scanner := bufio.NewScanner(file)
		for line := 1; scanner.Scan(); line++ {
			sourceLine := scanner.Text()
			text := strings.TrimSpace(sourceLine)
			if strings.Contains(text, "TODO") {
				locations = append(locations, TODO{
					File:   filepath.ToSlash(displayPath),
					Line:   line,
					Column: strings.Index(sourceLine, "TODO") + 1,
					Text:   trimTODO(text),
				})
			}
		}
		scanErr := scanner.Err()
		closeErr := file.Close()
		if scanErr != nil {
			return nil, scanErr
		}
		if closeErr != nil {
			return nil, closeErr
		}
	}
	return locations, nil
}

func trimTODO(text string) string {
	text = strings.TrimSpace(strings.TrimLeft(text, "#/ *"))
	text = strings.TrimSpace(strings.TrimPrefix(text, "TODO:"))
	text = strings.TrimSpace(strings.TrimSuffix(text, "*/"))
	return text
}

func unfinishedError(locations []TODO) error {
	label := "TODO remains"
	if len(locations) != 1 {
		label = "TODOs remain"
	}
	var message strings.Builder
	fmt.Fprintf(&message, "%d unfinished %s", len(locations), label)
	for _, location := range locations {
		fmt.Fprintf(&message, "\n      %s:%d:%d: %s", location.File,
			location.Line, location.Column, location.Text)
	}
	if len(locations) == 1 {
		message.WriteString("\n      complete it before continuing")
	} else {
		message.WriteString("\n      complete them before continuing")
	}
	return fmt.Errorf("%s", message.String())
}
