# Evaluates every run of the planning ablation with evaluate_plan.py and summarizes it.
# Each run is judged against the method graph it was planned on (results/<run>/graph_snapshot
# when present, else the working tree).
#   pwsh experiments/ablation/evaluate_all.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
foreach ($run in Get-ChildItem (Join-Path $here 'results') -Directory) {
  $snap = Join-Path $run.FullName 'graph_snapshot/compute/graph'
  $g = if (Test-Path $snap) { @('--graph', $snap) } else { @() }
  $gw = Get-ChildItem $run.FullName -Filter 'graphwide_?of?.jsonl' | ForEach-Object { $_.FullName }
  if (-not $gw) { continue }
  python (Join-Path $here 'evaluate_plan.py') @gw @g
  if (Test-Path (Join-Path $run.FullName 'cases.jsonl')) { python (Join-Path $here 'evaluate_plan.py') (Join-Path $run.FullName 'cases.jsonl') --cases (Join-Path $here 'cases') @g }
  if (Test-Path (Join-Path $run.FullName 'cases_heldout.jsonl')) { python (Join-Path $here 'evaluate_plan.py') (Join-Path $run.FullName 'cases_heldout.jsonl') --cases (Join-Path $here 'cases_heldout') @g }
  $sw = Join-Path $run.FullName 'sweep'
  if (Test-Path $sw) { $files = Get-ChildItem $sw -Filter '*_?of?.jsonl' | ForEach-Object { $_.FullName }; if ($files) { python (Join-Path $here 'evaluate_plan.py') @files @g } }
  python (Join-Path $here 'analyze.py') $run.FullName
}
