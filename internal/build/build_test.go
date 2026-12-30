package build

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/learnrootkits/rootkitlings/internal/catalog"
)

func TestEmbeddedToolchains(t *testing.T) {
	for _, id := range []string{"course", "deployment"} {
		tc, err := loadToolchain(id)
		if err != nil {
			t.Fatalf("load %s toolchain: %v", id, err)
		}
		if tc.Kernel == "" || tc.Image == "" {
			t.Fatalf("%s toolchain is incomplete: %#v", id, tc)
		}
		if !strings.Contains(tc.Base, "@sha256:") {
			t.Fatalf("%s base image is not digest-pinned: %q", id, tc.Base)
		}
	}
}

func TestCapturedArgumentsRemovesBuildOutputs(t *testing.T) {
	output := `gcc -I/usr/src/linux/include -Wp,-MMD,/src/.main.o.d -c -o /src/main.o /src/main.c`
	arguments, err := capturedArguments(output)
	if err != nil {
		t.Fatal(err)
	}
	joined := strings.Join(arguments, " ")
	if strings.Contains(joined, "/src/main") || strings.Contains(joined, "-MMD") {
		t.Fatalf("build-only arguments remain: %v", arguments)
	}
}

func TestCourseCSourcesIncludesWorkspaceAndSolutionOnly(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{
		"exercises/L00/main.c",
		"exercises/L00/.rklings/solution/core/main.c",
		"exercises/L00/.rklings/checks/helper.c",
	} {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, nil, 0644); err != nil {
			t.Fatal(err)
		}
	}
	sources, err := courseCSources(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(sources) != 2 {
		t.Fatalf("got %d sources, want 2: %v", len(sources), sources)
	}
}

func TestStageWorkspaceCopiesOnlyDeclaredFiles(t *testing.T) {
	source := t.TempDir()
	destination := t.TempDir()
	for name, content := range map[string]string{
		"core/main.c":                "learner",
		".rklings/solution/main.c":   "solution",
		".rklings/checks/validation": "check",
	} {
		path := filepath.Join(source, name)
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	exercise := &catalog.Exercise{
		Source:         source,
		WorkspaceFiles: []string{"core/main.c"},
	}
	if err := stageWorkspace(destination, exercise); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(destination, "core", "main.c")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(destination, ".rklings")); !os.IsNotExist(err) {
		t.Fatalf("hidden internals leaked into build stage: %v", err)
	}
}

func TestFilesBelowRebasesNestedWorkspace(t *testing.T) {
	got := filesBelow([]string{"kernel/Kbuild", "agent/main.go", "README.md"}, "agent")
	if len(got) != 1 || got[0] != "main.go" {
		t.Fatalf("filesBelow() = %v, want [main.go]", got)
	}
}

func TestEmbeddedContainerfileUsesDeclaredInputs(t *testing.T) {
	data, err := containerAssets.ReadFile("container/Containerfile")
	if err != nil {
		t.Fatal(err)
	}
	content := string(data)
	for _, input := range []string{"ARG BASE", "ARG KERNEL", "ARG SOURCES"} {
		if !strings.Contains(content, input) {
			t.Errorf("Containerfile is missing %q", input)
		}
	}
}

func TestPublishArtifactReplacesAtomically(t *testing.T) {
	dir := t.TempDir()
	source := filepath.Join(dir, "source")
	destination := filepath.Join(dir, "artifact")
	if err := os.WriteFile(source, []byte("complete"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(destination, []byte("old"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := publishArtifact(source, destination); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(destination)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "complete" {
		t.Fatalf("published %q, want complete", got)
	}
}

func TestStageReferenceReplacesOnlyEditableFiles(t *testing.T) {
	source, destination := t.TempDir(), t.TempDir()
	solution := filepath.Join(source, ".rklings", "solution")
	for path, content := range map[string]string{
		filepath.Join(source, "agent", "main.go"):    "starter",
		filepath.Join(source, "agent", "go.mod"):     "supplied",
		filepath.Join(solution, "agent", "main.go"):  "solved",
		filepath.Join(solution, "agent", "go.mod"):   "drifted",
		filepath.Join(solution, "agent", "extra.go"): "undeclared",
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	exercise := &catalog.Exercise{
		Source: source, Solution: solution,
		WorkspaceFiles: []string{"agent/main.go", "agent/go.mod"},
		EditableFiles:  []string{"agent/main.go"},
	}
	if err := stageWorkspace(destination, below(exercise.WithReference(), "agent")); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"main.go": "solved", "go.mod": "supplied"} {
		if got, err := os.ReadFile(filepath.Join(destination, name)); err != nil || string(got) != want {
			t.Errorf("%s = %q, %v, want %q", name, got, err, want)
		}
	}
	if _, err := os.Stat(filepath.Join(destination, "extra.go")); !os.IsNotExist(err) {
		t.Errorf("undeclared solution file was staged: %v", err)
	}
}

func TestDiagnosticsKeepsOnlyUsefulLines(t *testing.T) {
	output := `make: Entering directory '/usr/src/linux-headers-7.0.0-38-generic'
make[1]: Entering directory '/src'
warning: the compiler differs from the one used to build the kernel
  The kernel was built by: gcc 15
  You are using:           gcc 15
warning: pahole version differs from the one used to build the kernel
  The kernel was built with: 131
  You are using:             0
  CC [M]  core/main.o
core/main.c:23:1: error: expected ';' at end of input
   23 | broken
      | ^~~~~~
make[3]: *** [Makefile:289: core/main.o] Error 1
/src/Kbuild:4: *** unknown RKLINGS_FAIL_POINT.  Stop.
make: Leaving directory '/usr/src/linux-headers-7.0.0-38-generic'
`
	want := `core/main.c:23:1: error: expected ';' at end of input
   23 | broken
      | ^~~~~~
/src/Kbuild:4: *** unknown RKLINGS_FAIL_POINT.  Stop.`
	if got := diagnostics([]byte(output)); got != want {
		t.Errorf("diagnostics() =\n%s\nwant\n%s", got, want)
	}
	if got := diagnostics([]byte("make: *** no rule\n")); got != "make: *** no rule" {
		t.Errorf("diagnostics() hid the only output: %q", got)
	}
}

func TestBuildServerSkipsExercisesWithoutOne(t *testing.T) {
	source := t.TempDir()
	if err := os.WriteFile(filepath.Join(source, "main.go"), []byte("not go"), 0644); err != nil {
		t.Fatal(err)
	}
	path, err := BuildServer(&catalog.Exercise{Source: source, ServeKind: "lab"}, &catalog.Catalog{})
	if path != "" || err != nil {
		t.Fatalf("BuildServer() = %q, %v, want no server", path, err)
	}
}
