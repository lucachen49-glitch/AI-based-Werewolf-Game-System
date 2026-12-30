param(
    [Parameter(Mandatory=$true)][ValidateSet('0','A','B','C','D','E','F','final')][string]$Stage,
    [string]$Run='run1',
    [string]$SkillScripts=$env:WOLF_CUT_SCRIPTS,
    [string]$Python=''
)
$scriptDirectory=Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location (Join-Path $scriptDirectory '..')
if (-not $Python) { $Python=Join-Path (Get-Location) 'output/edit-tools/Scripts/python.exe' }
if (-not $SkillScripts) { $SkillScripts=Join-Path $HOME '.codex/skills/wolf-video-cut/scripts' }
$SkillScripts=(Resolve-Path -LiteralPath $SkillScripts).Path
$env:WOLF_CUT_SCRIPTS=$SkillScripts
$env:PYTHONUTF8='1'
$directory=Join-Path (Get-Location) "output/zodiac-review/$Stage/$Run"
New-Item -ItemType Directory -Force -Path $directory | Out-Null
$results=[ordered]@{}
function Invoke-ZodiacCheck {
    param([string]$Name,[scriptblock]$Command)
    & $Command *> (Join-Path $directory "$Name.log")
    $code=$LASTEXITCODE
    $results[$Name]=$code
    Write-Output "$Name exit=$code"
    Get-Content -LiteralPath (Join-Path $directory "$Name.log") -Encoding utf8 -Tail 11
}
Invoke-ZodiacCheck 'recording' { node --test recording-manifest.test.cjs recording.test.cjs app-recording.test.cjs app-portrait.test.cjs }
Invoke-ZodiacCheck 'behaviors' { node --test engine.test.cjs zodiac.test.cjs app-agent.test.cjs speech-facts.test.cjs log-optimization.test.cjs }
Invoke-ZodiacCheck 'voices' { node --test voice.test.cjs app-audio.test.cjs app-vote.test.cjs studio.test.cjs }
Invoke-ZodiacCheck 'cover' { node --test (Join-Path $SkillScripts 'test_generate_cover.cjs') }
Invoke-ZodiacCheck 'python' { & $Python -X utf8 -B -m unittest discover -s test-support/wolf-video-cut -p 'test_*.py' -v }
Invoke-ZodiacCheck 'full' { npm.cmd test }
Invoke-ZodiacCheck 'lint' { npm.cmd run lint }
Invoke-ZodiacCheck 'diff' { git diff --check }
$results | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $directory 'results.json') -Encoding utf8
if (@($results.Values | Where-Object { $_ -ne 0 }).Count) { exit 1 }
exit 0

