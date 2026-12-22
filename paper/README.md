# Paper: Where to Put the Human

Workshop-length preprint built from this repository's results.

- `approval-budgets-agent-worms.pdf`: the compiled paper (7 pages, built with Tectonic 0.17).
- `main.tex`, `refs.bib`: LaTeX source. Also builds with `tectonic main.tex`. Compile with `pdflatex main && bibtex main && pdflatex main && pdflatex main`, or upload both files to Overleaf. Figures are drawn with pgfplots from the committed numbers, so there are no image files.
- Set `\anon` to 1 in `main.tex` for a double-blind submission.
- Every number traces to a file in `results/`:
  - Section 3: `results/network.md`, `results/network-experiments.md` (E3, E4).
  - Section 4: `results/network-experiments.md` (E1).
  - Sections 5 and 6: `results/llm-transmission.md`, `results/llm-transmission-qwen2.5-7b.md`.
