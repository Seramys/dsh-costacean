<#
.SYNOPSIS
  Build dsh-costacean and install it into a DSH profile.

.DESCRIPTION
  Packs the package and hands the tarball to `dsh plugin --profile <profile> add`,
  which installs it as a profile dependency and appends it to
  `dsh.profile.bundles`. Restart DSH afterwards for the plugin to mount.

  Run from anywhere; the script builds in its own package directory. Every step
  is fatal on failure: a missing profile manifest or a bundle that did not land
  in `dsh.profile.bundles` is an error, never a silent success.

.PARAMETER Profile
  DSH profile to install into. Defaults to `web`.

.PARAMETER Dsh
  Command used to reach the DSH CLI, as a command plus arguments. Defaults to
  `npx`, `@deepseek-ai/dsh@latest`. A single string (`-Dsh 'dsh'` or
  `-Dsh 'npx @deepseek-ai/dsh@0.2.2-rc.5'`) is split on whitespace. A bare
  `npx @deepseek-ai/dsh` can fail with `ETARGET` on registries whose mirror has
  not mirrored the `latest` tag; pin a version when that happens.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/install.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Profile desktop -Dsh dsh

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Dsh 'npx @deepseek-ai/dsh@0.2.2-rc.5'
#>
param(
  [string]$Profile = 'web',
  [string[]]$Dsh = @('npx', '@deepseek-ai/dsh@latest')
)

$ErrorActionPreference = 'Stop'

# Accept the one-string form (`-Dsh 'npx @deepseek-ai/dsh@latest'`): PowerShell
# binds it as a one-element array, and `&` would look for a command whose name
# contains the space. Splitting trims the edges too: a leading space would
# otherwise make an empty first element, and a trailing one would pass npx an
# empty argument.
if ($Dsh.Count -eq 1 -and $Dsh[0] -match '\s') {
  $Dsh = @($Dsh[0] -split '\s+' | Where-Object { $_ -ne '' })
}
if ($Dsh.Count -eq 0 -or [string]::IsNullOrWhiteSpace($Dsh[0])) {
  throw '-Dsh must name the DSH CLI command'
}
$DshExe = $Dsh[0]
$DshPrefix = @()
if ($Dsh.Count -gt 1) { $DshPrefix = $Dsh[1..($Dsh.Count - 1)] }

$Root = Split-Path $PSScriptRoot -Parent
Push-Location $Root
try {
  Write-Host '==> Building dsh-costacean'
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
  npm run build:types
  if ($LASTEXITCODE -ne 0) { throw 'type declaration build failed' }

  Write-Host '==> Packing'
  # prepack prints its own build log, so the JSON document is not the whole
  # output; take the final top-level array (npm writes it last). npm logs to
  # stderr, which `2>&1` turns into ErrorRecords — Continue for this one call so
  # `$ErrorActionPreference = 'Stop'` does not treat a progress line as fatal.
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $packOutput = (& npm pack --json --loglevel error 2>&1) -join "`n"
    $packExit = $LASTEXITCODE
  }
  finally {
    $ErrorActionPreference = $prevEap
  }
  if ($packExit -ne 0) { throw "npm pack failed (exit $packExit)`n$packOutput" }
  $match = [regex]::Match($packOutput, '(?s)\[\s*\{\s*"id".*$')
  if (-not $match.Success) { throw "could not parse npm pack --json output:`n$packOutput" }
  $packed = $match.Value | ConvertFrom-Json
  $TgzName = $packed[0].filename
  if ([string]::IsNullOrWhiteSpace($TgzName)) { throw "npm pack reported no filename:`n$packOutput" }
  $Tgz = Join-Path $Root $TgzName
  if (-not (Test-Path $Tgz)) { throw "packed tarball not found: $Tgz" }

  Write-Host "==> Installing $Tgz into profile '$Profile'"
  # The CLI forwards its arguments to pnpm inside the profile; an absolute path
  # needs no anchoring.
  & $DshExe @DshPrefix plugin --profile $Profile add $Tgz
  if ($LASTEXITCODE -ne 0) { throw "dsh plugin add failed (exit $LASTEXITCODE)" }

  # No `if (Test-Path ...)` guard: a missing manifest means the install did not
  # happen where we expect, which is a failure, not a reason to skip the check.
  $Manifest = Join-Path (Join-Path $HOME '.dsh/profiles') "$Profile/package.json"
  if (-not (Test-Path $Manifest)) { throw "profile manifest not found: $Manifest" }
  $Bundles = (Get-Content $Manifest -Raw | ConvertFrom-Json).dsh.profile.bundles
  if ($Bundles -notcontains 'dsh-costacean') {
    throw "dsh-costacean missing from dsh.profile.bundles in $Manifest (found: $($Bundles -join ', '))"
  }
  Write-Host "==> dsh.profile.bundles now contains dsh-costacean: $($Bundles -join ', ')"

  Write-Host '==> Restart DSH (or `dsh web`) to mount the plugin.'
}
finally {
  Pop-Location
}
