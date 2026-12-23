# Papers

## One Bit of Memory: When Should an AI Agent Ask Before a "Read-Only" Action?

- `one-bit.pdf`: the compiled paper. Source: `one-bit.tex`, `refs.bib`, `numbers.tex`.
- `numbers.tex` holds every measured number and is generated: `node paper/numbers.mjs`. Do not edit it by hand.
- Build: `tectonic one-bit.tex`. Set `\anon` to 1 for a double-blind submission.
- Not peer reviewed. The survey labels were made by an AI assistant and need an independent check before submission.

## Where to Put the Human (earlier paper, on agent worms)

Workshop-length preprint built from this repository's results.

- `approval-budgets-agent-worms.pdf`: the compiled paper (7 pages, built with Tectonic 0.17).
- `main.tex`, `refs.bib`: LaTeX source. Also builds with `tectonic main.tex`. Compile with `pdflatex main && bibtex main && pdflatex main && pdflatex main`, or upload both files to Overleaf. Figures are drawn with pgfplots from the committed numbers, so there are no image files.
- Set `\anon` to 1 in `main.tex` for a double-blind submission.
- Every number traces to a file in `results/`:
  - Section 3: `results/network.md`, `results/network-experiments.md` (E3, E4).
  - Section 4: `results/network-experiments.md` (E1).
  - Sections 5 and 6: `results/llm-transmission.md`, `results/llm-transmission-qwen2.5-7b.md`.
