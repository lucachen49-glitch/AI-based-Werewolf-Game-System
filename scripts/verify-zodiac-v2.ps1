param(
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$')][string]$Run,
 [ValidateSet('baseline','capture','import','privacy','director','audio','behavior','studio','delivery','all')][string]$Scope='all',
 [string]$SkillScripts=(Join-Path $HOME '.codex/skills/wolf-video-cut/scripts')
)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
 $env:WOLF_CUT_SCRIPTS=$SkillScripts
 $env:PYTHONUTF8='1'
 $env:PYTHONDONTWRITEBYTECODE='1'
 $python='output/edit-tools/Scripts/python.exe'
 if (!(Test-Path $python)) { $python='python' }
 & $python -X utf8 -B scripts/zodiac-v2.py $Run $Scope
 $code=$LASTEXITCODE
} finally {Pop-Location}
exit $code
