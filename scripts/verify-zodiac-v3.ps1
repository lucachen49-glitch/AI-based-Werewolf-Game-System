param(
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$')][string]$Run,
 [string]$Manifest,
 [ValidateRange(1,1000)][int]$Latest,
 [ValidateSet('baseline','capture','import','privacy','director','audio','behavior','studio','delivery','all')][string]$Scope='all',
 [string]$SkillScripts=(Join-Path $HOME '.codex/skills/wolf-video-cut/scripts')
)
$ErrorActionPreference='Stop'
if (($Manifest -and $Latest) -or (!$Manifest -and !$Latest)) { throw '指定 Manifest 或 Latest 其中一个入口' }
Push-Location (Join-Path $PSScriptRoot '..')
try {
 $env:WOLF_CUT_SCRIPTS=$SkillScripts
 $env:PYTHONUTF8='1'
 $env:PYTHONDONTWRITEBYTECODE='1'
 $python='output/edit-tools/Scripts/python.exe'
 if (!(Test-Path -LiteralPath $python)) { $python='python' }
 $arguments=@('-X','utf8','-B','scripts/zodiac-v3.py','--run',$Run,'--scope',$Scope)
 if ($Manifest) { $arguments+=@('--manifest',$Manifest) } else { $arguments+=@('--latest',"$Latest") }
 & $python @arguments
 $code=$LASTEXITCODE
} finally { Pop-Location }
exit $code
