"""Result tracking and CI-summary rendering for the marketplace quality gate.

Extracted from scripts/validate_marketplace.py (see issue #670).
"""
import json

# Prefix for the machine-readable CI summary line (see Results.summary_line()).
# Grep this marker in CI logs to get a structured pass/fail count without
# parsing the free-text ERROR/WARN/OK lines or invoking --json mode.
SUMMARY_PREFIX = "MARKETPLACE_QUALITY_SUMMARY:"

# The render-boundary escaping rule for markdown artifacts (issue #1178).
# Check messages interpolate PR-controlled strings - file paths from the
# tree, registry ids, theme filenames - and summary_md() writes them into
# the run's $GITHUB_STEP_SUMMARY (marketplace-quality.yml, every PR) and
# the auto-qa issue bodies. Unescaped, a name carrying a backtick breaks
# out of any inline-code span, a pipe splits a table row, and bracketed
# link syntax renders live. The entity table and the backslash-first,
# pipe-last ordering mirror the landed bash helpers this class already
# fixed elsewhere (kubestellar/homebrew-tap scripts/lib_emit_summary.sh
# md_escape_field, kubestellar/console scripts/lib_md_escape.sh, and this
# repository's own scripts/startup_failure_patrol.sh md_escape_field).
_MD_ESCAPE_ENTITIES = (
    ("\\", "\\\\"),   # first: GFM reads `\x` as an escape for x, so a raw
                      # backslash before the pipe rule's `\|` output would
                      # render as backslash + UNescaped pipe and split a
                      # table cell (the kubestellar/console-kb #2637 bug).
    ("&", "&amp;"),
    ("<", "&lt;"),
    (">", "&gt;"),
    ("`", "&#96;"),
    ("[", "&#91;"),
    ("]", "&#93;"),
    ("|", "\\|"),     # last: cell cannot split once brackets/angles are inert.
)


def _md_escape(value):
    """Render ``value`` as inert markdown content (issue #1178).

    Entities render as the literal characters on GitHub, so a reader still
    sees the original path or id; the markdown metacharacters themselves
    cannot break out of a code span, split a table row, or plant live
    link syntax. Benign strings (no metacharacters) pass through
    byte-identical, which the regression tests pin.
    """
    for old, new in _MD_ESCAPE_ENTITIES:
        value = value.replace(old, new)
    return value


class Results:
    def __init__(self):
        self.errors = []
        self.warnings = []
        self.info = []
        self.passes = []
        # Bounded set of named section timings (e.g. "static", "cross-repo",
        # "nightly"). Section names are fixed constants defined in main(),
        # never derived from file paths or user input, so this list stays
        # small regardless of registry size.
        self.timings = []

    def error(self, category, msg):
        self.errors.append((category, msg))

    def warn(self, category, msg):
        self.warnings.append((category, msg))

    def note(self, category, msg):
        self.info.append((category, msg))

    def ok(self, category, msg):
        self.passes.append((category, msg))

    def record_timing(self, section, seconds):
        self.timings.append((section, seconds))

    @property
    def total_duration(self):
        return sum(seconds for _, seconds in self.timings)

    @property
    def exit_code(self):
        if self.errors:
            return 1
        if self.warnings:
            return 2
        return 0

    def summary_md(self):
        lines = []
        total = len(self.errors) + len(self.warnings) + len(self.passes)
        lines.append(f"### Marketplace Quality: {len(self.errors)} error(s), "
                     f"{len(self.warnings)} warning(s), {len(self.passes)} passed")
        lines.append("")
        if self.errors:
            lines.append("#### Errors")
            for cat, msg in self.errors:
                lines.append(f"- **[{_md_escape(cat)}]** {_md_escape(msg)}")
            lines.append("")
        if self.warnings:
            lines.append("#### Warnings")
            for cat, msg in self.warnings:
                lines.append(f"- **[{_md_escape(cat)}]** {_md_escape(msg)}")
            lines.append("")
        if self.info:
            lines.append("#### Info")
            for cat, msg in self.info:
                lines.append(f"- **[{_md_escape(cat)}]** {_md_escape(msg)}")
            lines.append("")
        if self.timings:
            lines.append("#### Timing")
            for section, seconds in self.timings:
                lines.append(f"- `{section}`: {seconds:.2f}s")
            lines.append(f"- **total**: {self.total_duration:.2f}s")
            lines.append("")
        return "\n".join(lines)

    def _counts(self):
        """Bounded counts/status backing summary_line()'s JSON record.
        Only fixed counts/enums go here (no free-text error/warning
        messages), so callers that add fields (e.g. summary_line()'s
        "mode") can spread this dict and still get a fixed-size record
        regardless of registry size or failure volume.
        """
        return {
            "error_count": len(self.errors),
            "warning_count": len(self.warnings),
            "info_count": len(self.info),
            "pass_count": len(self.passes),
            "total_duration_seconds": round(self.total_duration, 3),
            "exit_code": self.exit_code,
        }

    def print_summary(self):
        for cat, msg in self.errors:
            print(f"  ERROR [{cat}] {msg}")
        for cat, msg in self.warnings:
            print(f"  WARN  [{cat}] {msg}")
        for cat, msg in self.info:
            print(f"  INFO  [{cat}] {msg}")
        for cat, msg in self.passes:
            print(f"  OK    [{cat}] {msg}")
        print()
        print(f"Result: {len(self.errors)} error(s), {len(self.warnings)} warning(s), "
              f"{len(self.passes)} passed")
        if self.timings:
            timing_str = ", ".join(f"{s}={t:.2f}s" for s, t in self.timings)
            print(f"Timing: {timing_str}, total={self.total_duration:.2f}s")
        # NOTE: no machine-readable record here. The single
        # MARKETPLACE_QUALITY_SUMMARY line is printed once per run by the
        # CLI via summary_line() (which adds `mode`); print_summary()
        # used to print its own mode-less copy underneath it, so every
        # non-json run emitted two records with different key sets
        # (issue #1132). Keep it that way: exactly one record per run.

    def to_json(self):
        return {
            "errors": [{"category": c, "message": m} for c, m in self.errors],
            "warnings": [{"category": c, "message": m} for c, m in self.warnings],
            "info": [{"category": c, "message": m} for c, m in self.info],
            "passes": [{"category": c, "message": m} for c, m in self.passes],
            "timings": [{"section": s, "seconds": round(t, 3)} for s, t in self.timings],
            "total_duration_seconds": round(self.total_duration, 3),
            "exit_code": self.exit_code,
        }

    def summary_line(self, mode):
        """Return a single-line, bounded, machine-readable summary for CI-log
        observability. Fields are fixed counts/enums only (no free-text
        messages), so the line stays grep-able and constant-size regardless
        of registry size. Stdout-only — no exporter, no external data flow.
        """
        summary = {"mode": mode, **self._counts()}
        return f"{SUMMARY_PREFIX} {json.dumps(summary, sort_keys=True)}"
