$ErrorActionPreference = "Stop"
& node.exe (Join-Path $PSScriptRoot "src/tuning.mjs") @args
exit $LASTEXITCODE
