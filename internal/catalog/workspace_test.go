package catalog

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// A learner builds only workspace.files and changes only workspace.editable.
// The solution must therefore need nothing else.
func TestSolutionsNeedOnlyTheLearnerWorkspace(t *testing.T) {
	cat, err := Load(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	for _, ex := range cat.Exercises {
		if ex.Solution == "" {
			continue
		}
		err := filepath.WalkDir(ex.Solution, func(path string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() {
				return err
			}
			name, err := filepath.Rel(ex.Solution, path)
			if err != nil {
				return err
			}
			if !slices.Contains(ex.WorkspaceFiles, name) {
				t.Errorf("%s: solution uses %s, which workspace.files does not list", ex.Code, name)
				return nil
			}
			if slices.Contains(ex.EditableFiles, name) {
				return nil
			}
			want, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			got, err := os.ReadFile(filepath.Join(ex.Source, name))
			if err != nil {
				return err
			}
			if !bytes.Equal(got, want) {
				t.Errorf("%s: supplied file %s differs from the solution", ex.Code, name)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
