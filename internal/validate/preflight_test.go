package validate

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/learnrootkits/rootkitlings/internal/catalog"
)

func TestRemainingTODOsScansOnlyEditableFiles(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "main.c"),
		[]byte("ok\n// TODO: implement control\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "README.md"),
		[]byte("TODO: documentation example\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	ex := &catalog.Exercise{Source: root, EditableFiles: []string{"main.c"}}
	got, err := RemainingTODOs(root, ex)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].File != "main.c" || got[0].Line != 2 ||
		got[0].Column != 4 || got[0].Text != "implement control" {
		t.Fatalf("RemainingTODOs() = %#v", got)
	}
}

func TestUnfinishedErrorUsesCompilerDiagnosticFormat(t *testing.T) {
	err := unfinishedError([]TODO{{
		File: "exercises/L04/interface/proc.c", Line: 27, Column: 5,
		Text: "implement control",
	}})
	want := "exercises/L04/interface/proc.c:27:5: implement control"
	if !strings.Contains(err.Error(), want) {
		t.Fatalf("unfinishedError() = %q, want line %q", err, want)
	}
	if strings.Contains(err.Error(), ": TODO:") {
		t.Fatalf("unfinishedError() repeats TODO marker: %q", err)
	}
}
